/**
 * Reel Enrichment Service
 * -----------------------
 * Combines Reel caption + audio transcript + frame OCR notes,
 * extracts structured takeaways/code, resolves unlinked tools via web search,
 * and enriches mentioned GitHub repos (repoService) & websites (crawlerService).
 */

const repoService = require('./repoService');
const webSearchService = require('./webSearchService');
const crawlerService = require('./crawlerService');
const { callReelLLM } = require('./reelKeyRouter');

function parseJsonSafe(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const SKIP_DOMAINS = [
  'instagram.com',
  'instagr.am',
  'cdninstagram.com',
  'fbcdn.net',
  'facebook.com',
  'l.instagram.com',
  'support.google.com',
  'drive.google.com',
  'accounts.google.com',
  'en.wikipedia.org',
  'wikipedia.org',
  'youtube.com',
  'youtu.be',
  'reddit.com',
  'quora.com',
  'pinterest.com',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'linkedin.com',
  'cheaperthandirt.com',
  'amazon.com',
  'amazon.in',
  'ebay.com',
  'walmart.com',
  'aliexpress.com',
  'etsy.com',
  'temu.com',
  'flipkart.com',
];

function isUsefulExternalUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (SKIP_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return false;
    if (host === 'google.com' && (u.pathname.startsWith('/drive') || u.pathname.startsWith('/search'))) return false;
    if (/\/forum\/|\/threads?\//i.test(u.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

const QUERY_STOPWORDS = new Set(['the', 'and', 'for', 'with', 'app', 'tool', 'tools', 'github', 'docs', 'official', 'free', 'open', 'source', 'guide', 'multi', 'agent', 'development']);

function extractQueryTokens(query) {
  return String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !QUERY_STOPWORDS.has(t));
}

function matchesQueryRelevance(queryTokens, textBlob) {
  if (!queryTokens.length) return true;
  const hay = String(textBlob || '').toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(hay)) {
      hits++;
    }
  }
  if (queryTokens.length >= 2) {
    return hits >= 2 || (hits === 1 && queryTokens.some((t) => t.length >= 6 && new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay)));
  }
  return hits >= 1;
}

/**
 * Extract explicit HTTP(S) URLs and GitHub owner/repo pairs from combined text.
 */
function extractExplicitLinks(text) {
  const rawText = String(text || '');
  const repos = repoService.extractRepoUrls(rawText);
  const urlMatches = rawText.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [];
  const seenUrls = new Set();
  const urls = [];

  for (const raw of urlMatches) {
    const clean = raw.replace(/[.,;:!?]+$/, '');
    if (!isUsefulExternalUrl(clean)) continue;
    // Skip GitHub repo URLs from generic web crawl list (handled by repoService)
    if (/^https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(clean)) continue;
    if (!seenUrls.has(clean)) {
      seenUrls.add(clean);
      urls.push(clean);
    }
  }

  return {
    explicitRepos: repos.slice(0, 4),
    explicitUrls: urls.slice(0, 4),
  };
}

/**
 * Use LLM to distill raw multimodal outputs (caption + transcript + frame OCR)
 * into clean structured technical notes and unlinked entity names to search.
 */
async function structureReelExtraction({ url, author, caption, transcript, frameAnalyses }) {
  const frameText = Array.isArray(frameAnalyses)
    ? frameAnalyses.map((f, idx) => `[Frame Batch ${idx + 1}]:\n${typeof f === 'string' ? f : JSON.stringify(f)}`).join('\n\n')
    : String(frameAnalyses || '');

  const combinedInput = [
    `Reel URL: ${url}`,
    author ? `Creator: @${author}` : '',
    caption ? `Caption:\n${caption.slice(0, 6000)}` : '',
    transcript ? `Audio Transcript:\n${transcript.slice(0, 9000)}` : '',
    frameText ? `Visual Frame OCR & Notes:\n${frameText.slice(0, 9000)}` : '',
  ].filter(Boolean).join('\n\n---\n\n');

  const prompt = `You are a Principal Knowledge Extractor. Analyze this Instagram Reel's caption, spoken transcript (may contain Hinglish + English), and frame OCR notes. It could be about software engineering, frontend, backend, AI, resumes, books, productivity, design, or any other learning domain.

Return STRICT JSON with this schema:
{
  "title": "Concise 4-8 word descriptive title for this reel",
  "summary": "Clear 2-4 sentence overview of what the reel teaches",
  "detailedGuide": "Clean structured Markdown written primarily in natural, easy-to-read explanatory paragraphs under meaningful ### subheadings. Use bullet/numbered lists ONLY when the reel genuinely teaches a multi-item checklist, enumeration, or sequential steps — do NOT turn regular prose into forced bullets.",
  "keyTakeaways": ["ONLY include crisp standalone checklist items or concrete rules when the reel actually lists distinct tips/steps (empty [] if paragraphs in detailedGuide already tell the whole story cleanly; never repeat sentences already in detailedGuide unless it is a genuine actionable checklist!)"],
  "codeSnippets": [{ "label": "snippet name or command", "language": "bash|js|ts|css|py|json|text", "code": "exact code or command" }],
  "mentionedTools": ["primary tools/libraries/books/frameworks actually taught or used centrally"],
  "searchQueries": ["top 0-3 specific GitHub repos, books, or tools that were central to the reel AND genuinely need lookup (skip famous generic mentions like ChatGPT/Claude/Instagram/Google unless the reel is specifically about a feature/repo of theirs)"]
}

Rules:
- Voice STT often mishears Hinglish/English tech words phonetically (e.g., "chat dab" = ChatDev, "code geeks" = CodeGeeX, "white-coded" = vibe-coded, "ENDB" = .env, "krockbot" = Grok). ALWAYS cross-check Visual Frame OCR & Caption to repair tool/repo spellings!
- Prefer natural, readable paragraphs over unnecessary bullet lists. Only extract numbered checklist items verbatim when the reel actually gives a checklist/list (e.g., 14 security checks or 20 polish items).
- Never emit duplicate or paraphrased items inside keyTakeaways.
- Keep searchQueries crisp and properly spelled (e.g. "ChatDev", "CodeGeeX", "DeepSeek V3", "PentAGI").
- Only include code/commands actually seen in frames or spoken accurately.
- Do not invent URLs that were not present.

INPUT:
${combinedInput}`;

  try {
    const res = await callReelLLM('extract', {
      role: 'research',
      messages: [
        { role: 'system', content: 'Return valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.15,
      max_tokens: 4000,
      timeoutMs: 18000,
    });
    const parsed = parseJsonSafe(res.text);
    if (parsed && parsed.title) {
      return {
        title: String(parsed.title).slice(0, 140),
        summary: String(parsed.summary || '').slice(0, 1500),
        detailedGuide: String(parsed.detailedGuide || parsed.summary || '').slice(0, 6000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways.slice(0, 35).map(String) : [],
        codeSnippets: Array.isArray(parsed.codeSnippets) ? parsed.codeSnippets.slice(0, 10) : [],
        mentionedTools: Array.isArray(parsed.mentionedTools) ? parsed.mentionedTools.slice(0, 15).map(String) : [],
        searchQueries: Array.isArray(parsed.searchQueries) ? parsed.searchQueries.slice(0, 3).map(String) : [],
      };
    }
  } catch (err) {
    console.warn('[reelEnrichment] structureReelExtraction LLM warning:', err.message);
  }

  return {
    title: caption ? caption.slice(0, 80) : 'Reel Insights',
    summary: (transcript || caption || frameText || 'Extracted reel knowledge').slice(0, 600),
    detailedGuide: (caption || transcript || frameText || '').slice(0, 3000),
    keyTakeaways: [],
    codeSnippets: [],
    mentionedTools: [],
    searchQueries: [],
  };
}

/**
 * Summarize a scraped webpage safely.
 */
async function summarizeWebsite(scraped) {
  try {
    const prompt = `Summarize this webpage in 2-3 concise technical sentences for a developer study mind map. Highlight what the tool/site does and key stack/usage.
Title: ${scraped.title}
URL: ${scraped.url}
Description: ${scraped.description}
Snippet: ${(scraped.contentSnippet || '').slice(0, 2200)}

Return JSON: { "summary": "...", "tags": ["tag1", "tag2"] }`;

    const res = await callReelLLM('enrich', {
      role: 'research',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      max_tokens: 450,
      timeoutMs: 10000,
    });
    const parsed = parseJsonSafe(res.text);
    return (parsed && parsed.summary) || scraped.description || (scraped.contentSnippet || '').slice(0, 240);
  } catch {
    return scraped.description || (scraped.contentSnippet || '').slice(0, 240);
  }
}

/**
 * Summarize an analyzed GitHub repository (from repoService.analyzeRepo).
 */
async function summarizeRepo(repoAnalysis) {
  const { repo, filesRead = [] } = repoAnalysis;
  const readme = filesRead.find((f) => /readme/i.test(f.path));
  const pkg = filesRead.find((f) => /package\.json|pyproject\.toml|requirements\.txt/i.test(f.path));

  try {
    const prompt = `Summarize this GitHub repository for a developer study knowledge base.
Repo: ${repo.fullName} (⭐ ${repo.stars}, ${repo.language || 'n/a'})
Description: ${repo.description || ''}
README excerpt: ${(readme?.content || '').slice(0, 2500)}
Manifest excerpt: ${(pkg?.content || '').slice(0, 800)}

Return JSON: { "summary": "2-3 sentence summary of purpose & architecture", "setupHint": "install/usage command if clear, else empty string" }`;

    const res = await callReelLLM('enrich', {
      role: 'research',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      max_tokens: 450,
      timeoutMs: 10000,
    });
    const parsed = parseJsonSafe(res.text);
    return {
      summary: (parsed && parsed.summary) || repo.description || `${repo.fullName} repository`,
      setupHint: (parsed && parsed.setupHint) || '',
    };
  } catch {
    return {
      summary: repo.description || `${repo.fullName} (${repo.language || 'code'})`,
      setupHint: '',
    };
  }
}

/**
 * Full enrichment pipeline: explicit repos/sites + web search for unlinked tools.
 */
async function enrichReelResources({ caption = '', transcript = '', frameAnalyses = [], url = '', author = '' }) {
  const structured = await structureReelExtraction({ url, author, caption, transcript, frameAnalyses });
  const rawBlob = [
    caption,
    transcript,
    Array.isArray(frameAnalyses) ? frameAnalyses.join('\n') : String(frameAnalyses || ''),
    structured.codeSnippets.map((c) => `${c.label} ${c.code}`).join('\n'),
  ].join('\n');

  const { explicitRepos, explicitUrls } = extractExplicitLinks(rawBlob);

  // Resolve unlinked tool/repo mentions via webSearchService with strict relevance checks
  const discoveredRepoCandidates = explicitRepos.map((r) => ({ ...r, queryTokens: [r.repo.toLowerCase(), r.owner.toLowerCase()] }));
  const discoveredSiteCandidates = explicitUrls.map((u) => ({ url: u, queryTokens: [] }));
  const seenRepoKeys = new Set(discoveredRepoCandidates.map((r) => `${r.owner}/${r.repo}`.toLowerCase()));
  const seenSiteHosts = new Set(discoveredSiteCandidates.map((s) => {
    try { return new URL(s.url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return s.url; }
  }));

  if (structured.searchQueries.length > 0) {
    const queries = structured.searchQueries.slice(0, 3);
    const searchTasks = queries.map((q) =>
      Promise.race([
        webSearchService.searchWeb(`${q} github OR official`, { count: 4 }),
        new Promise((resolve) => setTimeout(() => resolve({ results: [] }), 5500)),
      ])
        .then((sr) => ({ query: q, results: sr?.results || [] }))
        .catch(() => ({ query: q, results: [] }))
    );
    const searchResults = await Promise.all(searchTasks);
    for (const sr of searchResults) {
      const qTokens = extractQueryTokens(sr.query);
      let pickedRepoForQuery = false;
      let pickedSiteForQuery = false;

      for (const item of sr.results) {
        const itemBlob = `${item.title || ''} ${item.url || ''} ${item.snippet || ''}`;
        if (!matchesQueryRelevance(qTokens, itemBlob)) continue;

        const ghMatches = repoService.extractRepoUrls(item.url || '');
        if (ghMatches.length > 0 && !pickedRepoForQuery) {
          const r = ghMatches[0];
          const key = `${r.owner}/${r.repo}`.toLowerCase();
          if (!seenRepoKeys.has(key) && discoveredRepoCandidates.length < 4) {
            seenRepoKeys.add(key);
            discoveredRepoCandidates.push({ ...r, queryTokens: qTokens });
            pickedRepoForQuery = true;
          }
        } else if (!pickedSiteForQuery && item.url && isUsefulExternalUrl(item.url)) {
          let host = item.url;
          try { host = new URL(item.url).hostname.replace(/^www\./, '').toLowerCase(); } catch {}
          if (!seenSiteHosts.has(host) && discoveredSiteCandidates.length < 4) {
            seenSiteHosts.add(host);
            discoveredSiteCandidates.push({ url: item.url, queryTokens: qTokens });
            pickedSiteForQuery = true;
          }
        }
      }
    }
  }

  // Enrich up to 3 GitHub repos and up to 3 websites in parallel (with post-scrape relevance verification)
  const repoPromises = discoveredRepoCandidates.slice(0, 3).map(async (r) => {
    const analysis = await repoService.analyzeRepo(`https://github.com/${r.owner}/${r.repo}`);
    if (analysis.status !== 'ok') return null;
    const sum = await summarizeRepo(analysis);
    return {
      type: 'github',
      title: analysis.repo.fullName,
      url: `https://github.com/${analysis.repo.fullName}`,
      stars: analysis.repo.stars || 0,
      language: analysis.repo.language || '',
      summary: sum.summary,
      setupHint: sum.setupHint,
    };
  });

  const sitePromises = discoveredSiteCandidates.slice(0, 3).map(async (entry) => {
    try {
      const siteUrl = entry.url || entry;
      const qTokens = entry.queryTokens || [];
      await crawlerService.validatePublicUrl(siteUrl);
      const scraped = await crawlerService.scrapeURL(siteUrl, 4500);
      const scrapedBlob = `${scraped.title || ''} ${scraped.description || ''} ${(scraped.contentSnippet || '').slice(0, 600)}`;
      if (qTokens.length > 0 && !matchesQueryRelevance(qTokens, scrapedBlob)) {
        console.log(`[reelEnrichment] Dropped off-topic site "${scraped.title}" (${siteUrl}) for tokens [${qTokens.join(', ')}]`);
        return null;
      }
      const summary = await summarizeWebsite(scraped);
      return {
        type: 'website',
        title: scraped.title || new URL(siteUrl).hostname,
        url: scraped.url,
        summary,
      };
    } catch {
      return null;
    }
  });

  const [repoSettled, siteSettled] = await Promise.all([
    Promise.allSettled(repoPromises),
    Promise.allSettled(sitePromises),
  ]);

  const externalResources = [
    ...repoSettled.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value),
    ...siteSettled.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value),
  ];

  return {
    structured,
    externalResources,
  };
}

module.exports = {
  extractExplicitLinks,
  extractQueryTokens,
  matchesQueryRelevance,
  structureReelExtraction,
  enrichReelResources,
  isUsefulExternalUrl,
};
