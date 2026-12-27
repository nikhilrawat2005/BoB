/**
 * Reel Knowledge Graph Service ("The Reel Web")
 * ---------------------------------------------
 * Incrementally maps extracted Reel knowledge & external resources into a
 * persistent, interconnected Topic Mind Map stored in Firestore:
 *   users/{userId}/reelNodes/{nodeId}
 *   users/{userId}/reelEdges/{edgeId}
 *   users/{userId}/reelSources/{sourceId}
 */

const crypto = require('crypto');
const { db } = require('../config/firebase');
const { strongModelName } = require('./llmService');
const { callReelLLM } = require('./reelKeyRouter');

const VALID_RELATIONS = new Set([
  'part_of',
  'uses',
  'integrates_with',
  'alternative_to',
  'builds_on',
  'related_to',
]);

function slugifyTopic(label) {
  return String(label || 'topic')
    .toLowerCase()
    .trim()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'topic';
}

/**
 * Open dynamic category normalization — NO hardcoded topic limits.
 * Any natural topic (Frontend, Resume, Books, System Design, Productivity, AI Agents, etc.)
 * gets a clean canonical slug while preserving user/LLM creativity.
 */
function normalizeDomain(domain) {
  const raw = String(domain || '').trim();
  if (!raw) return 'general';
  return slugifyTopic(raw).slice(0, 36) || 'general';
}

function parseJsonSafe(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

const DEDUPE_STOPWORDS = new Set([
  'a', 'an', 'the', 'to', 'for', 'in', 'on', 'of', 'your', 'you', 'use', 'using',
  'check', 'test', 'testing', 'find', 'ensure', 'verify', 'can', 'be', 'is', 'are',
  'and', 'or', 'with', 'from', 'into', 'via', 'as', 'that', 'this', 'like', 'e.g',
]);

function semanticTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9/\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !DEDUPE_STOPWORDS.has(w));
}

function isNearDuplicate(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return false;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap++;
  }
  const minSize = Math.min(setA.size, setB.size);
  return minSize > 0 && (overlap / minSize) >= 0.58;
}

function dedupeStrings(arr = [], limit = 30) {
  const out = [];
  const exactSeen = new Set();
  const tokenLists = [];
  for (const item of arr) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (exactSeen.has(key)) continue;
    const toks = semanticTokens(clean);
    if (toks.length >= 3 && tokenLists.some((prev) => isNearDuplicate(prev, toks))) {
      continue;
    }
    exactSeen.add(key);
    tokenLists.push(toks);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

function dedupeCodeSnippets(existing = [], incoming = [], limit = 14) {
  const out = [];
  const seen = new Set();
  for (const sn of [...existing, ...incoming]) {
    if (!sn || !sn.code) continue;
    const key = String(sn.code).trim().slice(0, 120).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push({
        label: String(sn.label || 'Snippet').slice(0, 100),
        language: String(sn.language || 'text').slice(0, 20),
        code: String(sn.code).slice(0, 2500),
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}

function normalizeResourceKey(urlStr) {
  const raw = String(urlStr || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const cleanPath = u.pathname.replace(/\/+$/, '');
    if (host === 'github.com') {
      const m = cleanPath.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/)?$/i);
      if (m) {
        return `github:${m[1].toLowerCase()}/${m[2].toLowerCase()}`;
      }
    }
    const params = new URLSearchParams(u.search);
    for (const key of Array.from(params.keys())) {
      if (/^(utm_|ref$|fbclid$|igshid$|source$)/i.test(key)) {
        params.delete(key);
      }
    }
    const qs = params.toString();
    return `${host}${cleanPath.toLowerCase()}${qs ? `?${qs}` : ''}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

function isGithubResource(r) {
  if (!r) return false;
  if (r.type === 'github') return true;
  return /^https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(String(r.url || ''));
}

function mergeResourceMeta(prev, next) {
  if (!prev) return next;
  const pickSummary = String(next.summary || '').trim().length > String(prev.summary || '').trim().length
    ? next.summary
    : (prev.summary || next.summary || '');
  const pickTitle = (next.title && !/^https?:\/\//i.test(next.title))
    ? next.title
    : (prev.title || next.title || prev.url);
  return {
    ...prev,
    ...next,
    type: isGithubResource(next) || isGithubResource(prev) ? 'github' : (next.type || prev.type || 'website'),
    title: pickTitle,
    summary: pickSummary,
    stars: Number(next.stars) || Number(prev.stars) || 0,
    language: next.language || prev.language || '',
    setupHint: next.setupHint || prev.setupHint || '',
  };
}

function dedupeResources(existing = [], incoming = [], limit = 20) {
  const map = new Map();
  for (const r of [...existing, ...incoming]) {
    if (!r || !r.url) continue;
    const key = normalizeResourceKey(r.url);
    if (!key) continue;
    map.set(key, mergeResourceMeta(map.get(key), r));
  }
  return Array.from(map.values()).slice(0, limit);
}

function userCols(userId) {
  if (!db) throw new Error('Firestore not initialized');
  const base = db.collection('users').doc(userId);
  return {
    nodes: base.collection('reelNodes'),
    edges: base.collection('reelEdges'),
    sources: base.collection('reelSources'),
    jobs: base.collection('reelJobs'),
  };
}

/**
 * Plan node mapping & cross-links against existing Mind Map nodes using LLM.
 */
async function planGraphMerge(existingNodes, { structured, externalResources, author, caption, sourceType = 'reel' }) {
  const nodeIndex = existingNodes.slice(0, 120).map((n) => ({
    id: n.id,
    label: n.label,
    domain: n.domain,
    aliases: (n.aliases || []).slice(0, 5),
  }));

  const isRepoSource = sourceType === 'github';
  const isWebsiteSource = sourceType === 'website';
  const sourceLabel = isRepoSource ? 'GitHub Repository' : (isWebsiteSource ? 'Website / Article' : 'Reel');

  const prompt = `You are the Knowledge Graph Architect for an Obsidian-style personal learning "Reel Web" Mind Map.
Map this newly ingested ${sourceLabel} into existing nodes whenever they match conceptually (e.g., if "Frontend", "Resume", "Books", "AI Agents", or "React" already exists, REUSE its exact existingNodeId!). Create new category/topic nodes organically based on whatever the ${sourceLabel.toLowerCase()} is ACTUALLY about — there are NO predefined domains.

CRITICAL DATA ISOLATION RULE:
If a ${sourceLabel.toLowerCase()} introduces 2 or 3 distinct tools/topics (e.g. "DeepSeek V3", "CodeGeeX", and "ChatDev"), DO NOT copy the same points, code, or links into all 3 nodes!
Each node must ONLY get:
1) A brief 1-sentence context of the ${sourceLabel.toLowerCase()}, PLUS
2) The specific insights, takeaways, steps, code snippets, and GitHub/website URLs that belong EXCLUSIVELY to THAT node!

EXISTING NODES IN GRAPH:
${JSON.stringify(nodeIndex)}

NEW ${sourceLabel.toUpperCase()} KNOWLEDGE:
Title: ${structured.title}
${isRepoSource || isWebsiteSource ? 'Source' : 'Creator'}: ${author ? (isRepoSource || isWebsiteSource ? author : '@' + author) : 'unknown'}
Overview: ${structured.summary}
Detailed Guide: ${String(structured.detailedGuide || '').slice(0, 3500)}
All Key Takeaways (${(structured.keyTakeaways || []).length}): ${JSON.stringify(structured.keyTakeaways)}
Tools Mentioned: ${JSON.stringify(structured.mentionedTools)}
Code Snippets: ${JSON.stringify(structured.codeSnippets)}
Enriched Repos/Websites: ${JSON.stringify(externalResources.map((r) => ({ title: r.title, url: r.url, summary: r.summary })))}
${isRepoSource ? 'Repository Context Excerpt' : (isWebsiteSource ? 'Page Content Excerpt' : 'Caption Excerpt')}: ${String(caption || '').slice(0, 1200)}

Return STRICT JSON:
{
  "parentDomainNode": {
    "existingNodeId": "existing id or null",
    "label": "Organic primary category hub e.g. Frontend, Resume & Career, Books, AI & Developer Tools",
    "domain": "clean short category slug e.g. frontend, resume, books, ai-tools",
    "keyConcepts": ["high-level hub insights (if topicNodes are created, keep hub concise & distinct from child nodes; if topicNodes is empty, put all reel takeaways here)"],
    "relevantResourceUrls": ["only URLs belonging directly to the hub itself or general reel resources"],
    "studyNotes": "Concise hub overview + synthesis (if topicNodes exist, summarize how those tools/topics fit together in this domain without duplicating every child node bullet verbatim)"
  },
  "topicNodes": [
    {
      "existingNodeId": "existing id or null",
      "label": "Specific focused sub-topic/tool taught in this reel (e.g. DeepSeek V3, CodeGeeX, Website Polish Checklist)",
      "domain": "matching category slug",
      "aliases": ["alternate names"],
      "keyConcepts": ["ONLY if this node genuinely has a concrete checklist or distinct action rules (leave [] if studyNotes paragraphs already explain it cleanly!)"],
      "actionableSteps": ["ONLY concrete next steps to try/install/verify (leave [] if none needed)"],
      "codeSnippets": [{ "label": "snippet", "language": "bash|js|py|text", "code": "ONLY code/commands for THIS node" }],
      "relevantResourceUrls": ["ONLY exact URLs from Enriched Repos/Websites that belong to THIS node"],
      "studyNotes": "1-sentence reel context + clear, natural Markdown paragraphs explaining THIS node cleanly (use headings & paragraphs by default; only use bullet lists where genuinely needed)"
    }
  ],
  "edges": [
    {
      "fromLabel": "Source node label",
      "toLabel": "Target node label",
      "relation": "part_of|uses|integrates_with|alternative_to|builds_on|related_to",
      "reason": "short 3-6 word link reason"
    }
  ]
}

Critical Rules:
- Strictly isolate Hub vs Child Sub-Nodes:
  * If topicNodes is non-empty, keep parentDomainNode as a concise DOMAIN OVERVIEW & CLUSTER INDEX (max 3-5 high-level themes; NEVER copy all detailed child checklist points/code into the hub!).
  * Put detailed checklists, step-by-step instructions, code snippets, and tool-specific repos ONLY inside their dedicated child topicNode!
- Strictly isolate Sibling Sub-Nodes: never put CodeGeeX's repo or takeaways inside DeepSeek V3's node, and vice versa!
- NEVER hijack an unrelated existing sub-node! ONLY reuse an existing sub-node (existingNodeId) if the new reel is primarily teaching THAT EXACT SAME tool or topic (e.g. another PentAGI reel -> PentAGI; another DeepSeek reel -> DeepSeek). If a reel introduces a NEW distinct tool like PentAGI, ALWAYS set existingNodeId: null to create a dedicated "PentAGI" node under the hub, and connect it via edges to related nodes like ChatDev or Vibe Coded App Security Checklist!
- Create 1 parentDomainNode + 1 to 3 focused topicNodes (or 0 topicNodes if the reel teaches one single cohesive topic better kept on the hub).
- Do NOT create a separate node for a tool merely mentioned in passing.
- Create AT MOST ONE edge between any pair of nodes.`;

  try {
    const res = await callReelLLM('plan', {
      role: 'research',
      messages: [
        { role: 'system', content: 'Return valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.15,
      max_tokens: 2600,
      timeoutMs: 22000,
    });
    const parsed = parseJsonSafe(res.text);
    if (parsed && parsed.parentDomainNode && Array.isArray(parsed.topicNodes)) {
      return parsed;
    }
  } catch (err) {
    console.warn('[reelGraph] planGraphMerge LLM warning:', err.message);
  }

  // Deterministic fallback if LLM JSON fails
  const fallbackDomain = normalizeDomain(structured.mentionedTools?.[0] || 'general');
  const domainTitle = fallbackDomain.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    parentDomainNode: {
      existingNodeId: null,
      label: domainTitle,
      domain: fallbackDomain,
      keyConcepts: [],
      relevantResourceUrls: [],
      studyNotes: `Overview of **${structured.title}**: ${structured.summary}`,
    },
    topicNodes: [
      {
        existingNodeId: null,
        label: structured.title.slice(0, 44) || 'Saved Reel Topic',
        domain: fallbackDomain,
        aliases: structured.mentionedTools || [],
        keyConcepts: structured.keyTakeaways || [],
        actionableSteps: [],
        codeSnippets: structured.codeSnippets || [],
        relevantResourceUrls: externalResources.map((r) => r.url),
        studyNotes: structured.detailedGuide || structured.summary || '',
      },
    ],
    edges: [
      {
        fromLabel: structured.title.slice(0, 44) || 'Saved Reel Topic',
        toLabel: domainTitle,
        relation: 'part_of',
        reason: 'Primary category',
      },
    ],
  };
}

/**
 * Incrementally merge an existing node's study guide with new reel notes systematically.
 * Keeps structured Markdown subheadings so multi-reel knowledge stays organized and study-ready.
 */
async function synthesizeMergedNodeSummary(existingNode, incomingNotes, incomingTitle) {
  const prevSummary = String(existingNode.summary || '').trim();
  const nextNotes = String(incomingNotes || '').trim();
  if (!prevSummary) return nextNotes;
  if (!nextNotes) return prevSummary;

  try {
    const prompt = `You are maintaining a long-term developer/learner Knowledge Base node.
Systematically combine the NEW REEL INSIGHTS into the EXISTING MASTER STUDY GUIDE so that as multiple reels accumulate under "${existingNode.label}", everything stays cleanly organized by sub-topic rather than becoming messy or losing earlier points.

TOPIC: ${existingNode.label}

EXISTING MASTER STUDY GUIDE:
${prevSummary.slice(0, 5000)}

NEW REEL INSIGHTS (from "${incomingTitle}"):
${nextNotes.slice(0, 4000)}

Instructions:
- Keep ALL valuable facts, checklists, numbers, commands, and tips from BOTH the existing guide and the new reel.
- Write cleanly in well-structured Markdown paragraphs under ### subheadings by default; use bullet/numbered lists only for genuine checklists or sequential steps.
- Remove exact or paraphrased duplicates while merging complementary details.

Return JSON: { "mergedSummary": "Updated systematic Markdown Master Study Guide" }`;

    const res = await callReelLLM('merge', {
      role: 'research',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.15,
      max_tokens: 2200,
      timeoutMs: 18000,
    });
    const parsed = parseJsonSafe(res.text);
    if (parsed && parsed.mergedSummary) {
      return String(parsed.mergedSummary).slice(0, 12000);
    }
  } catch (err) {
    console.warn('[reelGraph] synthesizeMergedNodeSummary fallback append:', err.message);
  }

  return `${prevSummary}\n\n### ${incomingTitle}\n${nextNotes}`.slice(0, 12000);
}

/**
 * Main Graph Merge Entrypoint: saves ReelSource, upserts ReelNodes & ReelEdges atomically.
 */
async function mergeReelIntoGraph(userId, rawReel, enrichedData) {
  const cols = userCols(userId);
  const { structured, externalResources = [] } = enrichedData;
  const now = new Date().toISOString();

  // Source ID deterministic by shortcode (or explicit sourceId for GitHub repos) so reprocessing updates cleanly
  const sourceKey = rawReel.shortcode || crypto.createHash('sha1').update(rawReel.url || String(Date.now())).digest('hex').slice(0, 12);
  const sourceId = rawReel.sourceId || `reel_${sourceKey}`;
  const sourceType = rawReel.sourceType || (String(sourceId).startsWith('gh_') ? 'github' : (String(sourceId).startsWith('web_') ? 'website' : 'reel'));

  // Load existing nodes + archived/used topic exclusions
  const [existingSnap, archiveDocSnap] = await Promise.all([
    cols.nodes.get(),
    cols.sources.doc('archived_used_resources').get().catch(() => null),
  ]);
  const existingNodes = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const archiveData = archiveDocSnap && archiveDocSnap.exists ? (archiveDocSnap.data() || {}) : {};
  const excludedNodeIds = new Set(archiveData.excludedNodeIds || []);
  const excludedSlugs = new Set(archiveData.excludedSlugs || []);
  const isExcludedTopic = (spec) => {
    const slug = slugifyTopic(spec?.label);
    const nid = spec?.existingNodeId || `node_${slug}`;
    return excludedNodeIds.has(nid) || excludedSlugs.has(slug);
  };
  const byId = new Map(existingNodes.map((n) => [n.id, n]));
  const bySlug = new Map(existingNodes.map((n) => [n.slug || slugifyTopic(n.label), n]));

  const plan = await planGraphMerge(existingNodes, {
    structured,
    externalResources,
    author: rawReel.author,
    caption: rawReel.caption,
    sourceType,
  });

  // Resolve or create parent domain node + topic nodes
  const resolveTargetNode = (spec) => {
    if (spec.existingNodeId && byId.has(spec.existingNodeId)) {
      return byId.get(spec.existingNodeId);
    }
    const slug = slugifyTopic(spec.label);
    if (bySlug.has(slug)) {
      return bySlug.get(slug);
    }
    return null;
  };

  const upsertSpecs = [];
  const labelToNodeId = new Map();

  // Pre-seed label lookup with existing nodes for cross-edges
  for (const n of existingNodes) {
    labelToNodeId.set(String(n.label || '').toLowerCase(), n.id);
    labelToNodeId.set(String(n.slug || '').toLowerCase(), n.id);
  }

  const topicList = (plan.topicNodes || [])
    .slice(0, 4)
    .filter((t) => t && t.label && slugifyTopic(t.label) !== slugifyTopic(plan.parentDomainNode?.label || 'General'))
    .filter((t) => !isExcludedTopic(t));
  const hasChildTopics = topicList.length > 0;

  const parentSpec = {
    existingNodeId: plan.parentDomainNode?.existingNodeId || null,
    label: String(plan.parentDomainNode?.label || 'General').trim().slice(0, 60),
    domain: normalizeDomain(plan.parentDomainNode?.domain || plan.parentDomainNode?.label),
    isParentDomain: true,
    aliases: [],
    keyConcepts: hasChildTopics
      ? (Array.isArray(plan.parentDomainNode?.keyConcepts) ? plan.parentDomainNode.keyConcepts.slice(0, 5) : [])
      : (Array.isArray(plan.parentDomainNode?.keyConcepts) && plan.parentDomainNode.keyConcepts.length
          ? plan.parentDomainNode.keyConcepts
          : (structured.keyTakeaways || [])),
    actionableSteps: hasChildTopics ? [] : (plan.parentDomainNode?.actionableSteps || []),
    codeSnippets: hasChildTopics ? [] : (structured.codeSnippets || []),
    relevantResourceUrls: Array.isArray(plan.parentDomainNode?.relevantResourceUrls)
      ? plan.parentDomainNode.relevantResourceUrls
      : (hasChildTopics ? [] : externalResources.map((r) => r.url)),
    studyNotes: String(plan.parentDomainNode?.studyNotes || (hasChildTopics
      ? `**${structured.title}:** ${structured.summary}\n\nSub-topics: ${topicList.map((t) => t.label).join(', ')}.`
      : (structured.detailedGuide || structured.summary || ''))),
  };
  if (!isExcludedTopic(parentSpec)) {
    upsertSpecs.push(parentSpec);
  }

  for (const t of topicList) {
    upsertSpecs.push({
      existingNodeId: t.existingNodeId || null,
      label: String(t.label).trim().slice(0, 64),
      domain: normalizeDomain(t.domain || parentSpec.domain),
      aliases: Array.isArray(t.aliases) ? t.aliases : [],
      keyConcepts: Array.isArray(t.keyConcepts) ? t.keyConcepts : [],
      actionableSteps: Array.isArray(t.actionableSteps) ? t.actionableSteps : [],
      codeSnippets: Array.isArray(t.codeSnippets) ? t.codeSnippets : [],
      relevantResourceUrls: Array.isArray(t.relevantResourceUrls) ? t.relevantResourceUrls : null,
      studyNotes: String(t.studyNotes || ''),
      isParentDomain: false,
    });
  }

  // Helper: filter externalResources strictly to what belongs to this specific node
  const selectNodeResources = (spec) => {
    if (!externalResources.length) return [];
    if (Array.isArray(spec.relevantResourceUrls)) {
      const wanted = new Set(spec.relevantResourceUrls.map((u) => normalizeResourceKey(u)).filter(Boolean));
      return externalResources.filter((r) => wanted.has(normalizeResourceKey(r.url)));
    }
    // Fallback heuristic if LLM omitted relevantResourceUrls: match node label/aliases against resource title/url/summary
    const needles = [spec.label, ...(spec.aliases || [])]
      .map((s) => String(s || '').toLowerCase().trim())
      .filter((s) => s.length >= 3);
    const matched = externalResources.filter((r) => {
      const hay = `${r.title || ''} ${r.url || ''} ${r.summary || ''}`.toLowerCase();
      return needles.some((n) => hay.includes(n));
    });
    return matched.length ? matched : (spec.isParentDomain && !hasChildTopics ? externalResources : []);
  };

  const resolvedSpecs = await Promise.all(
    upsertSpecs.map(async (spec) => {
      const existing = resolveTargetNode(spec);
      const slug = slugifyTopic(spec.label);
      const nodeId = existing ? existing.id : `node_${slug}`;
      const nodeNoteSeed =
        spec.studyNotes ||
        (hasChildTopics
          ? `Overview for **${structured.title}**: ${structured.summary}`
          : (structured.detailedGuide || structured.summary));
      const mergedSummary = existing
        ? await synthesizeMergedNodeSummary(existing, nodeNoteSeed, structured.title)
        : nodeNoteSeed;
      return { spec, existing, slug, nodeId, mergedSummary, nodeNoteSeed };
    })
  );

  // Persist ReelSource (zero video/audio binaries — text & references only)
  const sourceBaseDoc = {
    sourceType,
    url: rawReel.url,
    shortcode: sourceKey,
    author: rawReel.author || '',
    caption: String(rawReel.caption || '').slice(0, 3000),
    transcript: String(rawReel.transcript || '').slice(0, 8000),
    frameNotes: Array.isArray(rawReel.frameAnalyses) ? rawReel.frameAnalyses.join('\n\n').slice(0, 8000) : String(rawReel.frameAnalyses || '').slice(0, 8000),
    title: structured.title,
    summary: structured.summary,
    keyTakeaways: structured.keyTakeaways || [],
    codeSnippets: structured.codeSnippets || [],
    mentionedTools: structured.mentionedTools || [],
    externalResources,
    extractMethod: rawReel.extractMethod || 'worker',
    frameCount: Number(rawReel.frameCount) || 0,
    mediaDeleted: true,
    createdAt: now,
    updatedAt: now,
  };

  return await db.runTransaction(async (tx) => {
    const [txNodesSnap, txEdgesSnap] = await Promise.all([
      tx.get(cols.nodes),
      tx.get(cols.edges),
    ]);

    const txExistingNodes = txNodesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const txById = new Map(txExistingNodes.map((n) => [n.id, n]));
    const txBySlug = new Map(txExistingNodes.map((n) => [n.slug || slugifyTopic(n.label), n]));

    const txLabelToNodeId = new Map();
    for (const n of txExistingNodes) {
      txLabelToNodeId.set(String(n.label || '').toLowerCase(), n.id);
      txLabelToNodeId.set(String(n.slug || '').toLowerCase(), n.id);
    }

    const claimedResourceOwner = new Map();
    for (const n of txExistingNodes) {
      for (const r of (n.resources || [])) {
        const k = normalizeResourceKey(r?.url);
        if (k && !claimedResourceOwner.has(k)) {
          claimedResourceOwner.set(k, n.id);
        }
      }
    }

    const txResolvedSpecs = resolvedSpecs.map((item) => {
      const latestExisting =
        (item.spec.existingNodeId && txById.get(item.spec.existingNodeId)) ||
        txById.get(item.nodeId) ||
        txBySlug.get(item.slug) ||
        null;
      const nodeId = latestExisting ? latestExisting.id : item.nodeId;
      let mergedSummary = item.mergedSummary;
      if (latestExisting && (!item.existing || latestExisting.updatedAt !== item.existing.updatedAt)) {
        const prevSummary = String(latestExisting.summary || '').trim();
        mergedSummary = prevSummary
          ? `${prevSummary}\n\n### ${structured.title}\n${item.nodeNoteSeed}`.slice(0, 12000)
          : item.nodeNoteSeed;
      }
      return { ...item, existing: latestExisting, nodeId, mergedSummary };
    });

    // Claim resources for child topic nodes BEFORE parent hub so specific tools own their links/repos
    const claimOrder = [
      ...txResolvedSpecs.filter((item) => !item.spec.isParentDomain),
      ...txResolvedSpecs.filter((item) => item.spec.isParentDomain),
    ];
    const assignedResourcesByNodeId = new Map();
    for (const { spec, existing, nodeId } of claimOrder) {
      const candidates = dedupeResources(existing?.resources || [], selectNodeResources(spec), 20);
      const exclusive = [];
      for (const r of candidates) {
        const k = normalizeResourceKey(r.url);
        if (!k) continue;
        const owner = claimedResourceOwner.get(k);
        if (owner && owner !== nodeId) continue;
        claimedResourceOwner.set(k, nodeId);
        exclusive.push(r);
      }
      assignedResourcesByNodeId.set(nodeId, exclusive);
    }

    const linkedNodeIds = [];
    const affectedNodesForResponse = [];

    for (const { spec, existing, slug, nodeId, mergedSummary } of txResolvedSpecs) {
      const nodeRef = cols.nodes.doc(nodeId);
      const prevSources = Array.isArray(existing?.sourceIds) ? existing.sourceIds : [];
      const nextSources = prevSources.includes(sourceId) ? prevSources : [...prevSources, sourceId];
      const nodeResources = assignedResourcesByNodeId.get(nodeId) || [];

      const updatedDoc = {
        label: existing?.label || spec.label,
        slug,
        domain: existing?.domain || spec.domain,
        isDomainHub: Boolean(existing?.isDomainHub || spec.isParentDomain),
        aliases: dedupeStrings([...(existing?.aliases || []), ...(spec.aliases || [])], 14),
        summary: mergedSummary,
        keyConcepts: dedupeStrings([...(existing?.keyConcepts || []), ...(spec.keyConcepts || [])], spec.isParentDomain && hasChildTopics ? 8 : 35),
        actionableSteps: dedupeStrings([...(existing?.actionableSteps || []), ...(spec.actionableSteps || [])], 25),
        codeSnippets: dedupeCodeSnippets(existing?.codeSnippets || [], spec.codeSnippets || [], 20),
        resources: dedupeResources(existing?.resources || [], nodeResources, 20),
        sourceIds: nextSources,
        reelCount: nextSources.length,
        studyStatus: existing?.studyStatus || 'new',
        userNotes: existing?.userNotes || '',
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      tx.set(nodeRef, updatedDoc, { merge: true });
      linkedNodeIds.push(nodeId);
      affectedNodesForResponse.push({ id: nodeId, ...updatedDoc });
      txLabelToNodeId.set(spec.label.toLowerCase(), nodeId);
      txLabelToNodeId.set(slug, nodeId);
    }

    // Resolve and upsert edges — strictly max 1 edge per undirected node pair (no duplicate parallel edges)
    const existingEdgeByPair = new Map();
    txEdgesSnap.docs.forEach((d) => {
      const data = d.data();
      if (!data?.fromNodeId || !data?.toNodeId) return;
      const pairKey = [data.fromNodeId, data.toNodeId].sort().join('::');
      if (!existingEdgeByPair.has(pairKey)) {
        existingEdgeByPair.set(pairKey, { docId: d.id, data });
      }
    });

    const edgesToApply = [...(plan.edges || [])];
    const parentId = txLabelToNodeId.get(parentSpec.label.toLowerCase());
    for (const spec of upsertSpecs) {
      if (!spec.isParentDomain) {
        edgesToApply.push({
          fromLabel: spec.label,
          toLabel: parentSpec.label,
          relation: 'part_of',
          reason: 'Topic cluster',
        });
      }
    }

    const seenBatchPairs = new Set();
    for (const e of edgesToApply) {
      if (!e || !e.fromLabel || !e.toLabel) continue;
      const fromId = txLabelToNodeId.get(String(e.fromLabel).toLowerCase()) || txLabelToNodeId.get(slugifyTopic(e.fromLabel));
      const toId = txLabelToNodeId.get(String(e.toLabel).toLowerCase()) || txLabelToNodeId.get(slugifyTopic(e.toLabel)) || parentId;
      if (!fromId || !toId || fromId === toId) continue;

      const pairKey = [fromId, toId].sort().join('::');
      if (seenBatchPairs.has(pairKey)) continue;
      seenBatchPairs.add(pairKey);

      const existingPair = existingEdgeByPair.get(pairKey);
      const relation = VALID_RELATIONS.has(e.relation) ? e.relation : 'related_to';
      const edgeId = existingPair ? existingPair.docId : `${fromId}__${toId}`;
      const edgeRef = cols.edges.doc(edgeId);
      tx.set(edgeRef, {
        fromNodeId: existingPair ? existingPair.data.fromNodeId : fromId,
        toNodeId: existingPair ? existingPair.data.toNodeId : toId,
        relation: existingPair ? existingPair.data.relation : relation,
        reason: String(e.reason || existingPair?.data?.reason || '').slice(0, 80),
        weight: (existingPair?.data?.weight || 0) + 1,
        updatedAt: now,
      }, { merge: true });
    }

    const sourceDoc = {
      ...sourceBaseDoc,
      linkedNodeIds: [...new Set(linkedNodeIds)],
    };
    tx.set(cols.sources.doc(sourceId), sourceDoc, { merge: true });

    return {
      sourceId,
      source: { id: sourceId, ...sourceDoc },
      linkedNodeIds: [...new Set(linkedNodeIds)],
      affectedNodes: affectedNodesForResponse,
    };
  });
}

async function getGraph(userId) {
  const cols = userCols(userId);
  const [nodesSnap, edgesSnap, sourcesSnap, jobsSnap, archiveDocSnap] = await Promise.all([
    cols.nodes.get(),
    cols.edges.get(),
    cols.sources.orderBy('createdAt', 'desc').limit(100).get().catch(() => cols.sources.get()),
    cols.jobs.get(),
    cols.sources.doc('archived_used_resources').get().catch(() => null),
  ]);

  const nodes = nodesSnap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));

  const edges = edgesSnap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const archiveData = archiveDocSnap && archiveDocSnap.exists ? (archiveDocSnap.data() || {}) : {};
  const allSourcesMapped = sourcesSnap.docs
    .filter((d) => d.id !== 'archived_used_resources' && d.data()?.sourceType !== 'archive')
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        sourceType: data.sourceType || (String(d.id).startsWith('gh_') ? 'github' : (String(d.id).startsWith('web_') ? 'website' : 'reel')),
        url: data.url,
        shortcode: data.shortcode,
        title: data.title,
        author: data.author,
        summary: data.summary,
        linkedNodeIds: (data.linkedNodeIds || []).filter((nid) => nodeIdSet.has(nid)),
        externalResources: data.externalResources || [],
        createdAt: data.createdAt,
      };
    });
  const sources = allSourcesMapped.filter((s) => s.linkedNodeIds.length > 0);

  const activeStatuses = new Set(['booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging']);
  const jobs = jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  jobs.sort((a, b) => {
    const rank = (j) => (activeStatuses.has(j.status) ? 0 : (j.status === 'queued' ? 1 : 2));
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 1) return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
  });

  const domainCounts = {};
  for (const n of nodes) {
    const dom = n.domain || 'tools';
    domainCounts[dom] = (domainCounts[dom] || 0) + 1;
  }

  // Enforce unique link/repo ownership across nodes (child topic nodes take precedence over hubs)
  // and build a deduplicated catalog of all links & repos with short descriptions.
  const catalogMap = new Map();
  const seenKeyOwner = new Set();
  const orderedNodes = [
    ...nodes.filter((n) => !n.isDomainHub),
    ...nodes.filter((n) => n.isDomainHub),
  ];
  for (const n of orderedNodes) {
    const uniqueNodeResources = [];
    for (const r of (n.resources || [])) {
      const k = normalizeResourceKey(r?.url);
      if (!k || seenKeyOwner.has(k)) continue;
      seenKeyOwner.add(k);
      uniqueNodeResources.push(r);
      const merged = mergeResourceMeta(catalogMap.get(k), {
        ...r,
        nodeId: n.id,
        nodeLabel: n.label,
        domain: n.domain || 'general',
      });
      catalogMap.set(k, merged);
    }
    n.resources = uniqueNodeResources;
  }

  // Include any source-level externalResources (including archived/used sources so repos & links are never lost)
  const nodeLabelById = new Map(nodes.map((n) => [n.id, n]));
  const catalogSourceDocs = [
    ...allSourcesMapped,
    ...(archiveDocSnap && archiveDocSnap.exists ? [{ id: archiveDocSnap.id, title: archiveData.title || 'Used Knowledge Archive', externalResources: archiveData.externalResources || [], linkedNodeIds: [] }] : []),
  ];
  for (const s of catalogSourceDocs) {
    const firstNode = nodeLabelById.get((s.linkedNodeIds || [])[0]);
    for (const r of (s.externalResources || [])) {
      const k = normalizeResourceKey(r?.url);
      if (!k) continue;
      if (catalogMap.has(k)) {
        // Enrich summary/stars if source copy has fuller metadata, without creating duplicates
        const existingItem = catalogMap.get(k);
        catalogMap.set(k, {
          ...mergeResourceMeta(existingItem, r),
          nodeId: existingItem.nodeId,
          nodeLabel: existingItem.nodeLabel,
          domain: existingItem.domain,
        });
        continue;
      }
      catalogMap.set(k, {
        ...r,
        type: isGithubResource(r) ? 'github' : (r.type || 'website'),
        nodeId: firstNode ? firstNode.id : null,
        nodeLabel: firstNode ? firstNode.label : (s.title || s.shortcode || 'Saved Reel'),
        domain: firstNode ? (firstNode.domain || 'general') : 'general',
      });
    }
  }

  const allCatalogItems = Array.from(catalogMap.values());
  const repos = allCatalogItems.filter((r) => isGithubResource(r));
  const links = allCatalogItems.filter((r) => !isGithubResource(r));

  const activeReelsCount = sources.length;
  const usedReelsCount = Number(
    archiveData.usedReelsCount != null
      ? archiveData.usedReelsCount
      : (Array.isArray(archiveData.usedShortcodes) ? archiveData.usedShortcodes.length : 0)
  ) || 0;
  const totalReelsProcessed = activeReelsCount + usedReelsCount;

  return {
    nodes,
    edges,
    sources,
    jobs,
    resourcesCatalog: {
      links,
      repos,
    },
    stats: {
      nodesCount: nodes.length,
      edgesCount: edges.length,
      linksCount: links.length,
      reposCount: repos.length,
      reelsCount: activeReelsCount,
      usedReelsCount,
      totalReelsProcessed,
      activeJobsCount: jobs.filter((j) => ['queued', 'booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)).length,
      domainCounts,
    },
  };
}

async function getNodeDetail(userId, nodeId) {
  const cols = userCols(userId);
  const nodeDoc = await cols.nodes.doc(nodeId).get();
  if (!nodeDoc.exists) return null;
  const node = { id: nodeDoc.id, ...nodeDoc.data() };

  const [edgesSnap, nodesSnap] = await Promise.all([
    cols.edges.get(),
    cols.nodes.get(),
  ]);

  const allNodesRaw = nodesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const allNodesMap = new Map(allNodesRaw.map((n) => [n.id, { id: n.id, label: n.label, domain: n.domain, reelCount: n.reelCount || 0 }]));
  const claimedByOther = new Map();
  const orderedForClaim = [
    ...allNodesRaw.filter((n) => !n.isDomainHub),
    ...allNodesRaw.filter((n) => n.isDomainHub),
  ];
  for (const n of orderedForClaim) {
    for (const r of (n.resources || [])) {
      const k = normalizeResourceKey(r?.url);
      if (k && !claimedByOther.has(k)) claimedByOther.set(k, n.id);
    }
  }
  node.resources = dedupeResources([], (node.resources || []).filter((r) => {
    const k = normalizeResourceKey(r?.url);
    return k && (!claimedByOther.has(k) || claimedByOther.get(k) === nodeId);
  }), 20);
  const neighborsMap = new Map();
  for (const eDoc of edgesSnap.docs) {
    const e = eDoc.data();
    if (e.fromNodeId === nodeId && allNodesMap.has(e.toNodeId) && !neighborsMap.has(e.toNodeId)) {
      neighborsMap.set(e.toNodeId, { ...allNodesMap.get(e.toNodeId), relation: e.relation, direction: 'out', reason: e.reason });
    } else if (e.toNodeId === nodeId && allNodesMap.has(e.fromNodeId) && !neighborsMap.has(e.fromNodeId)) {
      neighborsMap.set(e.fromNodeId, { ...allNodesMap.get(e.fromNodeId), relation: e.relation, direction: 'in', reason: e.reason });
    }
  }
  const neighbors = Array.from(neighborsMap.values());

  const sourceDocs = await Promise.all(
    (node.sourceIds || []).slice(0, 20).map((sid) => cols.sources.doc(sid).get().catch(() => null))
  );
  const sources = sourceDocs
    .filter((s) => s && s.exists)
    .map((s) => ({ id: s.id, ...s.data() }));

  return { node, neighbors, sources };
}

async function updateNode(userId, nodeId, patch = {}) {
  const cols = userCols(userId);
  const ref = cols.nodes.doc(nodeId);
  const snap = await ref.get();
  if (!snap.exists) return null;

  const updates = { updatedAt: new Date().toISOString() };
  if (patch.studyStatus && ['new', 'studying', 'applied'].includes(patch.studyStatus)) {
    updates.studyStatus = patch.studyStatus;
  }
  if (typeof patch.userNotes === 'string') {
    updates.userNotes = patch.userNotes.slice(0, 10000);
  }
  if (typeof patch.label === 'string' && patch.label.trim()) {
    updates.label = patch.label.trim().slice(0, 64);
  }

  await ref.update(updates);
  const updated = await ref.get();
  return { id: updated.id, ...updated.data() };
}

function unwrapChatMarkdown(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return '';
  const cleaned = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const obj = JSON.parse(cleaned);
      const inner = obj && (obj.response || obj.answer || obj.reply || obj.markdown || obj.content || obj.text);
      if (typeof inner === 'string' && inner.trim()) {
        return inner.trim();
      }
    } catch {
      // Not valid JSON wrapper — return original text as-is
    }
  }
  return txt;
}

async function askNodeQuestion(userId, nodeId, question) {
  const detail = await getNodeDetail(userId, nodeId);
  if (!detail) throw new Error('Mind map node not found');

  const { node, neighbors, sources } = detail;
  const context = [
    `TOPIC NODE: ${node.label} (Domain: ${node.domain})`,
    `STUDY GUIDE:\n${node.summary || ''}`,
    node.keyConcepts?.length ? `KEY CONCEPTS:\n- ${node.keyConcepts.join('\n- ')}` : '',
    node.actionableSteps?.length ? `ACTIONABLE STEPS:\n- ${node.actionableSteps.join('\n- ')}` : '',
    node.codeSnippets?.length ? `CODE SNIPPETS:\n${node.codeSnippets.map((c) => `${c.label} (${c.language}):\n${c.code}`).join('\n\n')}` : '',
    node.resources?.length ? `REPOS & WEBSITES:\n${node.resources.map((r) => `- ${r.title} (${r.url}): ${r.summary}`).join('\n')}` : '',
    neighbors.length ? `CONNECTED TOPICS: ${neighbors.map((n) => `${n.label} [${n.relation}]`).join(', ')}` : '',
    sources.length ? `SOURCE REELS COUNT: ${sources.length}` : '',
  ].filter(Boolean).join('\n\n');

  const res = await callReelLLM('chat', {
    role: 'chat',
    messages: [
      {
        role: 'system',
        content: 'You are Bob, Master Nikhil\'s personal study mentor. Answer concisely in clear Hinglish/English using the node\'s saved knowledge and practical engineering examples. Use clean Markdown.',
      },
      {
        role: 'user',
        content: `Based on this Mind Map node:\n\n${context}\n\nUSER QUESTION:\n${question}`,
      },
    ],
    temperature: 0.3,
    max_tokens: 1800,
    jsonMode: false,
  });

  return { answer: unwrapChatMarkdown(res.text), model: res.model };
}

/**
 * Grand Cross-Node Mentor Chat:
 * Searches across ALL Mind Map nodes, retrieves ONLY the nodes relevant to the user's
 * problem, and synthesizes a surgical, well-structured solution with exact GitHub repos & links.
 */
async function askAcrossGraph(userId, question, history = []) {
  const cols = userCols(userId);
  const [nodesSnap, edgesSnap, sourcesSnap] = await Promise.all([
    cols.nodes.get(),
    cols.edges.get(),
    cols.sources.get(),
  ]);

  const allNodes = nodesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (allNodes.length === 0) {
    return {
      answer: 'Abhi tumhare Mind Map me koi nodes nahi hain. Pehle koi Instagram tech reel add karo, phir main sab nodes me se search karke answer dunga!',
      usedNodes: [],
      model: null,
    };
  }

  const sourcesById = new Map(sourcesSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
  const edges = edgesSnap.docs.map((d) => d.data());

  // 1. Lightweight keyword + semantic relevance ranking across all nodes
  const qTokens = String(question || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scored = allNodes.map((n) => {
    const hay = `${n.label} ${n.domain} ${(n.aliases || []).join(' ')} ${(n.keyConcepts || []).join(' ')} ${(n.resources || []).map((r) => `${r.title} ${r.url}`).join(' ')} ${String(n.summary || '').slice(0, 600)}`.toLowerCase();
    let score = 0;
    for (const tok of qTokens) {
      if (hay.includes(tok)) score += 1;
      if (String(n.label || '').toLowerCase().includes(tok)) score += 3;
    }
    return { node: n, score };
  });
  scored.sort((a, b) => b.score - a.score);

  let selectedIds = scored.filter((s) => s.score > 0).slice(0, 6).map((s) => s.node.id);

  // If graph is larger or semantic terms didn't exact-match, use a fast LLM selector over node index
  if (allNodes.length > 3) {
    try {
      const compactIndex = allNodes.slice(0, 120).map((n) => ({
        id: n.id,
        label: n.label,
        domain: n.domain,
        preview: String(n.summary || '').slice(0, 180),
        tools: (n.resources || []).map((r) => r.title).slice(0, 4),
      }));
      const pickRes = await callReelLLM('chat', {
        role: 'research',
        messages: [
          { role: 'system', content: 'Select only the Mind Map node IDs relevant to the user question. Return strict JSON: { "nodeIds": ["id1", "id2"] }' },
          { role: 'user', content: `QUESTION: ${question}\n\nMIND MAP NODES:\n${JSON.stringify(compactIndex)}` },
        ],
        temperature: 0.05,
        max_tokens: 400,
        jsonMode: true,
      });
      const picked = parseJsonSafe(pickRes.text);
      if (picked && Array.isArray(picked.nodeIds) && picked.nodeIds.length > 0) {
        const validSet = new Set(allNodes.map((n) => n.id));
        const llmIds = picked.nodeIds.filter((id) => validSet.has(id));
        if (llmIds.length > 0) {
          selectedIds = Array.from(new Set([...llmIds, ...selectedIds])).slice(0, 6);
        }
      }
    } catch (e) {
      console.warn('[reelGraph] askAcrossGraph node selector fallback:', e.message);
    }
  }

  if (selectedIds.length === 0) {
    selectedIds = scored.slice(0, 5).map((s) => s.node.id);
  }

  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const selectedNodes = selectedIds.map((id) => nodeMap.get(id)).filter(Boolean);

  // Build focused context from selected nodes only
  const contextBlocks = selectedNodes.map((n) => {
    const linkedEdges = edges
      .filter((e) => e.fromNodeId === n.id || e.toNodeId === n.id)
      .map((e) => {
        const otherId = e.fromNodeId === n.id ? e.toNodeId : e.fromNodeId;
        const other = nodeMap.get(otherId);
        return other ? `${other.label} (${e.relation})` : null;
      })
      .filter(Boolean);

    const reelLinks = (n.sourceIds || [])
      .map((sid) => sourcesById.get(sid))
      .filter(Boolean)
      .slice(0, 4)
      .map((s) => `[${s.title || s.shortcode}](${s.url})`);

    return [
      `=== NODE: ${n.label} (Category: ${n.domain}) ===`,
      `Summary:\n${String(n.summary || '').slice(0, 2600)}`,
      n.keyConcepts?.length ? `Key Points:\n- ${n.keyConcepts.slice(0, 20).join('\n- ')}` : '',
      n.actionableSteps?.length ? `Actionable Steps:\n- ${n.actionableSteps.slice(0, 12).join('\n- ')}` : '',
      n.codeSnippets?.length ? `Code/Commands:\n${n.codeSnippets.slice(0, 5).map((c) => `${c.label} (${c.language}):\n\`\`\`${c.language}\n${c.code}\n\`\`\``).join('\n')}` : '',
      n.resources?.length ? `Repos & Websites:\n${n.resources.map((r) => `- [${r.title || r.url}](${r.url})${r.stars ? ` (★ ${r.stars})` : ''}: ${r.summary || ''}`).join('\n')}` : '',
      linkedEdges.length ? `Connected Topics: ${linkedEdges.join(', ')}` : '',
      reelLinks.length ? `Source Reels: ${reelLinks.join(' | ')}` : '',
    ].filter(Boolean).join('\n\n');
  }).join('\n\n────────────────────────\n\n');

  const trimmedHistory = Array.isArray(history)
    ? history.slice(-6).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
        .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1200) }))
    : [];

  const res = await callReelLLM('chat', {
    role: 'chat',
    model: strongModelName(),
    messages: [
      {
        role: 'system',
        content: `You are Bob's Grand Mind-Map Mentor. Master Nikhil is asking a specific question/problem, and you have retrieved ONLY the relevant Mind Map nodes from his saved tech & learning reels.

STRICT RESPONSE RULES:
1. Answer ONLY what solves the user's specific problem — DO NOT dump unrelated points or full reel transcripts that aren't needed for this question.
2. Combine knowledge seamlessly across all relevant nodes in clean, structured Markdown (headings, numbered action plan, code/CLI snippets where helpful).
3. Include exact clickable Markdown links for every relevant GitHub repo, website, and source reel from the retrieved nodes — NEVER invent or guess URLs not present in the context.
4. Reply in clear, natural Hinglish/English.`,
      },
      ...trimmedHistory,
      {
        role: 'user',
        content: `RETRIEVED MIND MAP NODES (${selectedNodes.length}):\n\n${contextBlocks}\n\nUSER PROBLEM / QUESTION:\n${question}`,
      },
    ],
    temperature: 0.25,
    max_tokens: 3200,
    jsonMode: false,
  });

  return {
    answer: unwrapChatMarkdown(res.text),
    usedNodes: selectedNodes.map((n) => ({
      id: n.id,
      label: n.label,
      domain: n.domain,
      reelCount: n.reelCount || 0,
    })),
    model: res.model,
  };
}

async function deleteNode(userId, nodeId) {
  const cols = userCols(userId);
  const nodeSnap = await cols.nodes.doc(nodeId).get();
  const batch = db.batch();
  batch.delete(cols.nodes.doc(nodeId));

  const edgesSnap = await cols.edges.get();
  edgesSnap.docs.forEach((doc) => {
    const e = doc.data();
    if (e.fromNodeId === nodeId || e.toNodeId === nodeId) {
      batch.delete(doc.ref);
    }
  });

  // Clean up source references; delete orphaned sources that no longer link to any node
  const sourceIds = nodeSnap.exists ? (nodeSnap.data()?.sourceIds || []) : [];
  for (const sid of sourceIds) {
    const sRef = cols.sources.doc(sid);
    const sSnap = await sRef.get().catch(() => null);
    if (sSnap && sSnap.exists) {
      const remaining = (sSnap.data()?.linkedNodeIds || []).filter((nid) => nid !== nodeId);
      if (remaining.length === 0) {
        batch.delete(sRef);
      } else {
        batch.update(sRef, { linkedNodeIds: remaining, updatedAt: new Date().toISOString() });
      }
    }
  }

  await batch.commit();
  return { deleted: true, nodeId };
}

async function deleteSource(userId, sourceId) {
  const cols = userCols(userId);
  const sourceSnap = await cols.sources.doc(sourceId).get();
  const batch = db.batch();
  batch.delete(cols.sources.doc(sourceId));

  if (sourceSnap.exists) {
    const linked = sourceSnap.data()?.linkedNodeIds || [];
    for (const nid of linked) {
      const nSnap = await cols.nodes.doc(nid).get().catch(() => null);
      if (nSnap && nSnap.exists) {
        const nextSources = (nSnap.data().sourceIds || []).filter((s) => s !== sourceId);
        batch.update(nSnap.ref, {
          sourceIds: nextSources,
          reelCount: nextSources.length,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  await batch.commit();
  return { deleted: true, sourceId };
}

async function getSummaryForHQ(userId) {
  try {
    const cols = userCols(userId);
    const countOf = async (colRef) => {
      if (typeof colRef.count === 'function') {
        const agg = await colRef.count().get();
        return Number(agg.data()?.count || 0);
      }
      const snap = await colRef.get();
      return snap.size;
    };

    const [nodesCount, edgesCount, reelsCount, topNodesSnap, jobsSnap] = await Promise.all([
      countOf(cols.nodes),
      countOf(cols.edges),
      countOf(cols.sources),
      cols.nodes.orderBy('reelCount', 'desc').limit(3).get().catch(() => cols.nodes.limit(3).get()),
      cols.jobs.orderBy('createdAt', 'desc').limit(10).get().catch(() => cols.jobs.limit(10).get()),
    ]);

    const jobs = jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const processingCount = jobs.filter((j) =>
      ['queued', 'booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)
    ).length;

    const topNodes = topNodesSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.reelCount || 0) - (a.reelCount || 0))
      .slice(0, 3)
      .map((n) => ({
        id: n.id,
        label: n.label,
        domain: n.domain,
        reelCount: n.reelCount || 0,
      }));

    return {
      nodesCount,
      edgesCount,
      reelsCount,
      processingCount,
      topNodes,
    };
  } catch (err) {
    console.warn('[reelGraph] getSummaryForHQ error:', err.message);
    return { nodesCount: 0, edgesCount: 0, reelsCount: 0, processingCount: 0, topNodes: [] };
  }
}

async function commitBatchOps(ops = [], chunkSize = 450) {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = db.batch();
    const chunk = ops.slice(i, i + chunkSize);
    for (const applyOp of chunk) applyOp(batch);
    await batch.commit();
  }
}

/**
 * Wipe all nodes & edges while keeping saved reelSources intact so the graph can
 * be cleanly rebuilt with improved isolation/filtering without re-scraping Instagram.
 */
async function resetGraphKeepSources(userId) {
  const cols = userCols(userId);
  const [nodesSnap, edgesSnap, sourcesSnap] = await Promise.all([
    cols.nodes.get(),
    cols.edges.get(),
    cols.sources.orderBy('createdAt', 'asc').get().catch(() => cols.sources.get()),
  ]);

  const ops = [
    ...nodesSnap.docs.map((d) => (b) => b.delete(d.ref)),
    ...edgesSnap.docs.map((d) => (b) => b.delete(d.ref)),
    ...sourcesSnap.docs
      .filter((d) => d.id !== 'archived_used_resources' && d.data()?.sourceType !== 'archive')
      .map((d) => (b) => b.update(d.ref, { linkedNodeIds: [] })),
  ];
  await commitBatchOps(ops, 450);

  return {
    reset: true,
    sourceIds: sourcesSnap.docs
      .filter((d) => d.id !== 'archived_used_resources' && d.data()?.sourceType !== 'archive' && !d.data()?.excludeFromRebuild)
      .map((d) => d.id),
  };
}

/**
 * Reprocess an already-saved reelSource using its stored caption, transcript, and frameNotes
 * (zero Instagram network calls) so cleaned enrichment & strict node isolation apply.
 */
async function reprocessSavedSource(userId, sourceId, enrichFn) {
  const cols = userCols(userId);
  const snap = await cols.sources.doc(sourceId).get();
  if (!snap.exists) throw new Error('Saved reel source not found');
  const s = snap.data();
  if (sourceId === 'archived_used_resources' || s.sourceType === 'archive') {
    return { sourceId, skippedArchive: true, linkedNodeIds: [] };
  }

  const frameAnalyses = s.frameNotes ? [s.frameNotes] : [];
  const enriched = await enrichFn({
    url: s.url,
    author: s.author || '',
    caption: s.caption || '',
    transcript: s.transcript || '',
    frameAnalyses,
  });

  return await mergeReelIntoGraph(userId, {
    sourceId,
    sourceType: s.sourceType || (String(sourceId).startsWith('gh_') ? 'github' : (String(sourceId).startsWith('web_') ? 'website' : 'reel')),
    url: s.url,
    shortcode: s.shortcode,
    author: s.author || '',
    caption: s.caption || '',
    transcript: s.transcript || '',
    frameAnalyses,
    extractMethod: s.extractMethod || 'reprocessed',
    frameCount: s.frameCount || 0,
  }, enriched);
}

/**
 * Distributed batch reprocess:
 * Phase 1 fans out enrichment (extract + webSearch + repo/site summarize) across
 * ALL active keys in parallel (one worker per key).
 * Phase 2 merges enriched results into Firestore sequentially so shared hub/topic
 * nodes never race, while each plan/merge LLM call rotates turn-by-turn across keys.
 */
async function reprocessBatchSources(userId, sourceIds = [], enrichFn, { concurrency = 4 } = {}) {
  const cols = userCols(userId);
  const cleanIds = [...new Set((sourceIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (cleanIds.length === 0) {
    return { processedCount: 0, failedCount: 0, results: [], failures: [] };
  }

  // Load source docs in parallel
  const snaps = await Promise.all(cleanIds.map((id) => cols.sources.doc(id).get().catch((err) => ({ exists: false, id, _err: err }))));
  const validSources = [];
  const failures = [];

  for (let i = 0; i < cleanIds.length; i++) {
    const id = cleanIds[i];
    const snap = snaps[i];
    if (!snap || !snap.exists) {
      failures.push({ sourceId: id, error: snap?._err?.message || 'Saved reel source not found' });
      continue;
    }
    validSources.push({ id, data: snap.data() });
  }

  // Phase 1: Distribute enrichment across all active keys in parallel
  const workerCount = Math.max(1, Math.min(validSources.length, Math.max(2, Number(concurrency) || 4)));
  const enrichedEntries = new Array(validSources.length);
  let cursor = 0;

  const enrichWorker = async () => {
    while (cursor < validSources.length) {
      const idx = cursor++;
      const { id, data: s } = validSources[idx];
      const frameAnalyses = s.frameNotes ? [s.frameNotes] : [];
      try {
        const enriched = await enrichFn({
          url: s.url,
          author: s.author || '',
          caption: s.caption || '',
          transcript: s.transcript || '',
          frameAnalyses,
        });
        enrichedEntries[idx] = { id, s, frameAnalyses, enriched, error: null };
      } catch (err) {
        enrichedEntries[idx] = { id, s, frameAnalyses, enriched: null, error: err.message || 'Enrichment failed' };
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => enrichWorker()));

  // Phase 2: Merge sequentially into graph (prevents shared node overwrite races;
  // each plan & merge LLM call inside still rotates turn-by-turn across all keys)
  const results = [];
  for (const entry of enrichedEntries) {
    if (!entry) continue;
    if (entry.error || !entry.enriched) {
      failures.push({ sourceId: entry.id, error: entry.error || 'Enrichment returned empty' });
      continue;
    }
    try {
      const merged = await mergeReelIntoGraph(userId, {
        sourceId: entry.id,
        sourceType: entry.s.sourceType || (String(entry.id).startsWith('gh_') ? 'github' : (String(entry.id).startsWith('web_') ? 'website' : 'reel')),
        url: entry.s.url,
        shortcode: entry.s.shortcode,
        author: entry.s.author || '',
        caption: entry.s.caption || '',
        transcript: entry.s.transcript || '',
        frameAnalyses: entry.frameAnalyses,
        extractMethod: entry.s.extractMethod || 'reprocessed',
        frameCount: entry.s.frameCount || 0,
      }, entry.enriched);
      results.push({ sourceId: entry.id, linkedNodeIds: merged.linkedNodeIds });
    } catch (err) {
      failures.push({ sourceId: entry.id, error: err.message || 'Graph merge failed' });
    }
  }

  return {
    processedCount: results.length,
    failedCount: failures.length,
    results,
    failures,
  };
}

async function findExistingResourceInGraph(userId, { targetKey, sourceId, fallbackTitle, fallbackUrl }) {
  const cols = userCols(userId);
  if (!targetKey) return { exists: false };

  const [nodesSnap, sourcesSnap] = await Promise.all([
    cols.nodes.get(),
    cols.sources.get(),
  ]);

  const liveNodes = nodesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const liveNodeMap = new Map(liveNodes.map((n) => [n.id, n]));

  // 1. Check live nodes first (prefer non-hub child topic node over hub)
  const orderedNodes = [
    ...liveNodes.filter((n) => !n.isDomainHub),
    ...liveNodes.filter((n) => n.isDomainHub),
  ];
  for (const node of orderedNodes) {
    for (const r of (node.resources || [])) {
      if (normalizeResourceKey(r?.url) === targetKey) {
        return {
          exists: true,
          reason: 'already_in_node',
          sourceId,
          matchedNodeId: node.id,
          matchedNodeLabel: node.label,
          domain: node.domain || 'general',
          title: r.title || fallbackTitle,
          url: r.url || fallbackUrl,
        };
      }
    }
  }

  // 2. Check reelSources (standalone source or source externalResources)
  for (const doc of sourcesSnap.docs) {
    const data = doc.data() || {};
    const isMatch =
      (sourceId && doc.id === sourceId) ||
      normalizeResourceKey(data.url) === targetKey ||
      (data.externalResources || []).some((r) => normalizeResourceKey(r?.url) === targetKey);
    if (!isMatch) continue;

    const liveLinked = (data.linkedNodeIds || []).map((nid) => liveNodeMap.get(nid)).filter(Boolean);
    if (liveLinked.length > 0) {
      const primary = liveLinked.find((n) => !n.isDomainHub) || liveLinked[0];
      return {
        exists: true,
        reason: 'already_in_sources',
        sourceId: doc.id,
        matchedNodeId: primary.id,
        matchedNodeLabel: primary.label,
        domain: primary.domain || 'general',
        title: data.title || fallbackTitle,
        url: data.url || fallbackUrl,
      };
    }

    if (sourceId && doc.id === sourceId) {
      await cols.sources.doc(doc.id).delete().catch(() => {});
    }
  }

  return { exists: false, sourceId, targetKey };
}

/**
 * Check if a GitHub repository (owner/repo) is already present in the user's Mind Map.
 */
async function findExistingGithubRepoInGraph(userId, owner, repo) {
  const cleanOwner = String(owner || '').trim().toLowerCase();
  const cleanRepo = String(repo || '').trim().replace(/\.git$/i, '').toLowerCase();
  if (!cleanOwner || !cleanRepo) return { exists: false };

  const targetKey = `github:${cleanOwner}/${cleanRepo}`;
  const sourceId = `gh_${cleanOwner.replace(/[^a-z0-9._-]/g, '_')}__${cleanRepo.replace(/[^a-z0-9._-]/g, '_')}`;
  return findExistingResourceInGraph(userId, {
    targetKey,
    sourceId,
    fallbackTitle: `${owner}/${repo}`,
    fallbackUrl: `https://github.com/${owner}/${repo}`,
  });
}

/**
 * Check if a Website URL is already present in the user's Mind Map.
 */
async function findExistingWebsiteInGraph(userId, urlStr) {
  const targetKey = normalizeResourceKey(urlStr);
  if (!targetKey) return { exists: false };
  const sourceId = `web_${crypto.createHash('sha1').update(targetKey).digest('hex').slice(0, 14)}`;
  return findExistingResourceInGraph(userId, {
    targetKey,
    sourceId,
    fallbackTitle: urlStr,
    fallbackUrl: urlStr,
  });
}

module.exports = {
  slugifyTopic,
  normalizeDomain,
  normalizeResourceKey,
  isGithubResource,
  unwrapChatMarkdown,
  dedupeStrings,
  dedupeResources,
  findExistingGithubRepoInGraph,
  findExistingWebsiteInGraph,
  mergeReelIntoGraph,
  getGraph,
  getNodeDetail,
  updateNode,
  askNodeQuestion,
  askAcrossGraph,
  deleteNode,
  deleteSource,
  resetGraphKeepSources,
  reprocessSavedSource,
  reprocessBatchSources,
  getSummaryForHQ,
};
