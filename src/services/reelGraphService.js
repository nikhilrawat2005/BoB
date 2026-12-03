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
const { callLLM } = require('./llmService');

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

function dedupeStrings(arr = [], limit = 24) {
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
      if (out.length >= limit) break;
    }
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

function dedupeResources(existing = [], incoming = [], limit = 20) {
  const map = new Map();
  for (const r of [...existing, ...incoming]) {
    if (!r || !r.url) continue;
    const key = String(r.url).trim().toLowerCase();
    map.set(key, { ...map.get(key), ...r });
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
async function planGraphMerge(existingNodes, { structured, externalResources, author, caption }) {
  const nodeIndex = existingNodes.slice(0, 120).map((n) => ({
    id: n.id,
    label: n.label,
    domain: n.domain,
    aliases: (n.aliases || []).slice(0, 5),
  }));

  const prompt = `You are the Knowledge Graph Architect for an Obsidian-style personal learning "Reel Web" Mind Map.
Map this newly ingested Reel into existing nodes whenever they match conceptually (e.g., if "Frontend", "Resume", "Books", or "React" already exists, REUSE its exact existingNodeId!). Create new category/topic nodes organically based on whatever the reel is ACTUALLY about — there are NO predefined domains. Any topic (Frontend, Backend, Resume & ATS, Books & Reading, System Design, Marketing, Productivity, AI Agents, etc.) is valid.

EXISTING NODES IN GRAPH:
${JSON.stringify(nodeIndex)}

NEW REEL KNOWLEDGE:
Title: ${structured.title}
Creator: ${author ? '@' + author : 'unknown'}
Overview: ${structured.summary}
Detailed Guide: ${String(structured.detailedGuide || '').slice(0, 3000)}
All Key Takeaways (${(structured.keyTakeaways || []).length}): ${JSON.stringify(structured.keyTakeaways)}
Tools Mentioned: ${JSON.stringify(structured.mentionedTools)}
Code Snippets: ${JSON.stringify(structured.codeSnippets)}
Enriched Repos/Websites: ${JSON.stringify(externalResources.map((r) => ({ title: r.title, url: r.url, summary: r.summary })))}
Caption Excerpt: ${String(caption || '').slice(0, 1200)}

Return STRICT JSON:
{
  "parentDomainNode": {
    "existingNodeId": "existing id or null",
    "label": "Organic primary category hub e.g. Frontend, Resume & Career, Books, AI Agents, Backend",
    "domain": "clean short category name matching the hub e.g. frontend, resume, books, ai-agents",
    "studyNotes": "Rich Markdown guide for this hub incorporating this reel's concrete substance (not just a 1-line placeholder)"
  },
  "topicNodes": [
    {
      "existingNodeId": "existing id or null",
      "label": "Specific focused sub-topic taught in this reel (e.g. Website Polish Checklist, GSAP, ATS Keywords, Atomic Habits)",
      "domain": "matching category slug",
      "aliases": ["alternate names"],
      "keyConcepts": ["all concrete takeaways/checklist points relevant to this node (preserve every numbered tip!)"],
      "actionableSteps": ["practical action steps"],
      "studyNotes": "Systematic Markdown study guide for this topic organized with ### subheadings and full details from this reel"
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
- Do NOT predefine or force tech categories if the reel is about Books, Resumes, Career, Finance, or Design — invent the cleanest natural category.
- Do NOT create a separate node for a tool merely mentioned in passing (for example, if a reel says "20 things to tell Claude to fix your website", the subject is Website Polish / Frontend QA, NOT Claude!). Only create nodes for topics/tools the reel substantially teaches.
- Create 1 parentDomainNode + 1 to 3 focused topicNodes (or 0 topicNodes if the reel is purely about the parent node itself).
- Create AT MOST ONE edge between any pair of nodes (never emit duplicate edges like A->B part_of AND A->B uses).
- Preserve EVERY concrete takeaway/checklist item across the nodes so nothing gets lost in vague summaries.`;

  try {
    const res = await callLLM({
      role: 'review',
      messages: [
        { role: 'system', content: 'Return valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.15,
      max_tokens: 3800,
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
      studyNotes: structured.detailedGuide || structured.summary || '',
    },
    topicNodes: [
      {
        existingNodeId: null,
        label: structured.title.slice(0, 44) || 'Saved Reel Topic',
        domain: fallbackDomain,
        aliases: structured.mentionedTools || [],
        keyConcepts: structured.keyTakeaways || [],
        actionableSteps: [],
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
- Group related points cleanly under ### Markdown subheadings (e.g. ### Responsive & Mobile Fixes, ### SEO & Metadata, ### Performance).
- Remove only exact duplicates while merging complementary details.

Return JSON: { "mergedSummary": "Updated systematic Markdown Master Study Guide" }`;

    const res = await callLLM({
      role: 'research',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.15,
      max_tokens: 3200,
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

  // Source ID deterministic by shortcode so reprocessing updates cleanly
  const sourceKey = rawReel.shortcode || crypto.createHash('sha1').update(rawReel.url || String(Date.now())).digest('hex').slice(0, 12);
  const sourceId = `reel_${sourceKey}`;

  // Load existing nodes
  const existingSnap = await cols.nodes.get();
  const existingNodes = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const byId = new Map(existingNodes.map((n) => [n.id, n]));
  const bySlug = new Map(existingNodes.map((n) => [n.slug || slugifyTopic(n.label), n]));

  const plan = await planGraphMerge(existingNodes, {
    structured,
    externalResources,
    author: rawReel.author,
    caption: rawReel.caption,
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

  const parentSpec = {
    existingNodeId: plan.parentDomainNode?.existingNodeId || null,
    label: String(plan.parentDomainNode?.label || 'General').trim().slice(0, 60),
    domain: normalizeDomain(plan.parentDomainNode?.domain || plan.parentDomainNode?.label),
    isParentDomain: true,
    keyConcepts: structured.keyTakeaways || [],
    actionableSteps: [],
    studyNotes: String(plan.parentDomainNode?.studyNotes || structured.detailedGuide || structured.summary || ''),
  };
  upsertSpecs.push(parentSpec);

  for (const t of (plan.topicNodes || []).slice(0, 4)) {
    if (!t || !t.label) continue;
    if (slugifyTopic(t.label) === slugifyTopic(parentSpec.label)) continue;
    upsertSpecs.push({
      existingNodeId: t.existingNodeId || null,
      label: String(t.label).trim().slice(0, 64),
      domain: normalizeDomain(t.domain || parentSpec.domain),
      aliases: Array.isArray(t.aliases) ? t.aliases : [],
      keyConcepts: Array.isArray(t.keyConcepts) && t.keyConcepts.length ? t.keyConcepts : (structured.keyTakeaways || []),
      actionableSteps: Array.isArray(t.actionableSteps) ? t.actionableSteps : [],
      studyNotes: String(t.studyNotes || structured.detailedGuide || structured.summary || ''),
      isParentDomain: false,
    });
  }

  const batch = db.batch();
  const linkedNodeIds = [];
  const affectedNodesForResponse = [];

  for (const spec of upsertSpecs) {
    const existing = resolveTargetNode(spec);
    const slug = slugifyTopic(spec.label);
    const nodeId = existing ? existing.id : `node_${slug}`;
    const nodeRef = cols.nodes.doc(nodeId);

    const mergedSummary = existing
      ? await synthesizeMergedNodeSummary(existing, spec.studyNotes, structured.title)
      : (spec.studyNotes || structured.detailedGuide || structured.summary);

    const prevSources = Array.isArray(existing?.sourceIds) ? existing.sourceIds : [];
    const nextSources = prevSources.includes(sourceId) ? prevSources : [...prevSources, sourceId];

    const updatedDoc = {
      label: existing?.label || spec.label,
      slug,
      domain: existing?.domain || spec.domain,
      isDomainHub: Boolean(existing?.isDomainHub || spec.isParentDomain),
      aliases: dedupeStrings([...(existing?.aliases || []), ...(spec.aliases || [])], 14),
      summary: mergedSummary,
      keyConcepts: dedupeStrings([...(existing?.keyConcepts || []), ...(spec.keyConcepts || []), ...(structured.keyTakeaways || [])], 45),
      actionableSteps: dedupeStrings([...(existing?.actionableSteps || []), ...(spec.actionableSteps || [])], 30),
      codeSnippets: dedupeCodeSnippets(existing?.codeSnippets || [], structured.codeSnippets || [], 20),
      resources: dedupeResources(existing?.resources || [], externalResources, 24),
      sourceIds: nextSources,
      reelCount: nextSources.length,
      studyStatus: existing?.studyStatus || 'new',
      userNotes: existing?.userNotes || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    batch.set(nodeRef, updatedDoc, { merge: true });
    linkedNodeIds.push(nodeId);
    affectedNodesForResponse.push({ id: nodeId, ...updatedDoc });
    labelToNodeId.set(spec.label.toLowerCase(), nodeId);
    labelToNodeId.set(slug, nodeId);
  }

  // Resolve and upsert edges — strictly max 1 edge per undirected node pair (no duplicate parallel edges)
  const existingEdgesSnap = await cols.edges.get();
  const existingEdgeByPair = new Map();
  existingEdgesSnap.docs.forEach((d) => {
    const data = d.data();
    if (!data?.fromNodeId || !data?.toNodeId) return;
    const pairKey = [data.fromNodeId, data.toNodeId].sort().join('::');
    if (!existingEdgeByPair.has(pairKey)) {
      existingEdgeByPair.set(pairKey, { docId: d.id, data });
    }
  });

  const edgesToApply = [...(plan.edges || [])];
  const parentId = labelToNodeId.get(parentSpec.label.toLowerCase());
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
    const fromId = labelToNodeId.get(String(e.fromLabel).toLowerCase()) || labelToNodeId.get(slugifyTopic(e.fromLabel));
    const toId = labelToNodeId.get(String(e.toLabel).toLowerCase()) || labelToNodeId.get(slugifyTopic(e.toLabel)) || parentId;
    if (!fromId || !toId || fromId === toId) continue;

    const pairKey = [fromId, toId].sort().join('::');
    if (seenBatchPairs.has(pairKey)) continue;
    seenBatchPairs.add(pairKey);

    const existingPair = existingEdgeByPair.get(pairKey);
    const relation = VALID_RELATIONS.has(e.relation) ? e.relation : 'related_to';
    const edgeId = existingPair ? existingPair.docId : `${fromId}__${toId}`;
    const edgeRef = cols.edges.doc(edgeId);
    batch.set(edgeRef, {
      fromNodeId: existingPair ? existingPair.data.fromNodeId : fromId,
      toNodeId: existingPair ? existingPair.data.toNodeId : toId,
      relation: existingPair ? existingPair.data.relation : relation,
      reason: String(e.reason || existingPair?.data?.reason || '').slice(0, 80),
      weight: (existingPair?.data?.weight || 0) + 1,
      updatedAt: now,
    }, { merge: true });
  }

  // Persist ReelSource (zero video/audio binaries — text & references only)
  const sourceDoc = {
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
    linkedNodeIds: [...new Set(linkedNodeIds)],
    extractMethod: rawReel.extractMethod || 'worker',
    frameCount: Number(rawReel.frameCount) || 0,
    mediaDeleted: true,
    createdAt: now,
    updatedAt: now,
  };
  batch.set(cols.sources.doc(sourceId), sourceDoc, { merge: true });

  await batch.commit();

  return {
    sourceId,
    source: { id: sourceId, ...sourceDoc },
    linkedNodeIds: [...new Set(linkedNodeIds)],
    affectedNodes: affectedNodesForResponse,
  };
}

async function getGraph(userId) {
  const cols = userCols(userId);
  const [nodesSnap, edgesSnap, sourcesSnap, jobsSnap] = await Promise.all([
    cols.nodes.get(),
    cols.edges.get(),
    cols.sources.orderBy('createdAt', 'desc').limit(100).get().catch(() => cols.sources.get()),
    cols.jobs.get(),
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
  const sources = sourcesSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        url: data.url,
        shortcode: data.shortcode,
        title: data.title,
        author: data.author,
        summary: data.summary,
        linkedNodeIds: (data.linkedNodeIds || []).filter((nid) => nodeIdSet.has(nid)),
        externalResources: data.externalResources || [],
        createdAt: data.createdAt,
      };
    })
    .filter((s) => s.linkedNodeIds.length > 0);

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

  return {
    nodes,
    edges,
    sources,
    jobs,
    stats: {
      nodesCount: nodes.length,
      edgesCount: edges.length,
      reelsCount: sources.length,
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

  const allNodesMap = new Map(nodesSnap.docs.map((d) => [d.id, { id: d.id, label: d.data().label, domain: d.data().domain, reelCount: d.data().reelCount || 0 }]));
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

  const res = await callLLM({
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
  });

  return { answer: res.text, model: res.model };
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
    const [nodesSnap, edgesSnap, sourcesSnap, jobsSnap] = await Promise.all([
      cols.nodes.get(),
      cols.edges.get(),
      cols.sources.get(),
      cols.jobs.orderBy('createdAt', 'desc').limit(10).get().catch(() => cols.jobs.get()),
    ]);

    const nodes = nodesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const jobs = jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const processingCount = jobs.filter((j) =>
      ['queued', 'booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)
    ).length;

    const topNodes = [...nodes]
      .sort((a, b) => (b.reelCount || 0) - (a.reelCount || 0))
      .slice(0, 3)
      .map((n) => ({
        id: n.id,
        label: n.label,
        domain: n.domain,
        reelCount: n.reelCount || 0,
      }));

    return {
      nodesCount: nodes.length,
      edgesCount: edgesSnap.size,
      reelsCount: sourcesSnap.size,
      processingCount,
      topNodes,
    };
  } catch (err) {
    console.warn('[reelGraph] getSummaryForHQ error:', err.message);
    return { nodesCount: 0, edgesCount: 0, reelsCount: 0, processingCount: 0, topNodes: [] };
  }
}

module.exports = {
  slugifyTopic,
  normalizeDomain,
  mergeReelIntoGraph,
  getGraph,
  getNodeDetail,
  updateNode,
  askNodeQuestion,
  deleteNode,
  deleteSource,
  getSummaryForHQ,
};
