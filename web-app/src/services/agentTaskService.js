/**
 * Autonomous Beast Task & Scraper Engine
 * --------------------------------------
 * Triggered directly from Bob Chat (/api/chat) when Master asks for:
 *   - Local business / lead lists (cafes, agencies, gyms, phone numbers, emails)
 *   - Deep multi-source web scraping & competitor research
 *   - GitHub repo discovery & technical planning
 *   - Multi-step background tasks producing real .xlsx + .pdf deliverables in File Vault
 */

const crypto = require('crypto');
const fetch = require('node-fetch');
const cheerio = require('cheerio');
const { db } = require('../config/firebase');
const { callLLM } = require('./llmService');
const webSearch = require('./webSearchService');
const crawler = require('./crawlerService');
const repoService = require('./repoService');
const documentGenerator = require('./documentGenerator');
const fileService = require('./fileService');
const memory = require('./memoryService');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_AGENT_WORKFLOW = process.env.GITHUB_AGENT_WORKFLOW || 'agent-task.yml';

function taskCol(userId) {
  if (!db) throw new Error('Firestore not initialized');
  return db.collection('users').doc(userId).collection('agentTasks');
}

/**
 * Fast regex + heuristic intent detector for Beast Tasks in /api/chat.
 * Supports explicit `/task <prompt>` (or `/beast <prompt>`) slash command for 100% deterministic trigger.
 * Returns { matched: boolean, mode: 'leads'|'repos'|'research'|'planning'|'competitors', forced?: boolean, cleanPrompt: string }
 */
function detectBeastTaskIntent(message) {
  const trimmed = String(message || '').trim();
  const isSlashTask = /^\/(?:task|beast)\b/i.test(trimmed);
  const cleanPrompt = isSlashTask ? trimmed.replace(/^\/(?:task|beast)\s*/i, '').trim() : trimmed;
  const m = cleanPrompt.toLowerCase();

  if (m.length < 5) return { matched: false, mode: null, cleanPrompt };

  const hasPlaceLeadPattern =
    /\b(near|nearby|paas|around|in\s+[a-z]{3,})\b/i.test(m) &&
    /\b(cafe|cafes|coffee|restaurant|restaurants|gym|gyms|hotel|hotels|shop|shops|agency|agencies|company|companies|clinic|clinics|school|schools|list|numbers?|contacts?)\b/i.test(m);

  if (!isSlashTask) {
    if (m.length < 10) return { matched: false, mode: null, cleanPrompt };
    const hasExplicitBackgroundCue =
      /\b(note down|note kar|task le|background me|beast|scrape|scrapper|scraper|lead|leads|phone number|contact list|directory)\b/i.test(m);
    const hasHeavyDeliverable =
      /\b(excel|xlsx|spreadsheet|csv|pdf|report|list ready|sheet ready|research kar|plan ready|make a plan|prepare a plan|plan bana|roadmap|deep research|research report)\b/i.test(m) &&
      /\b(find|search|dhund|dhoondh|nikal|scrape|list|collect|top \d+|repos?|github|competitors?|leads?|cafes?|planning|plan|research)\b/i.test(m);

    if (!hasExplicitBackgroundCue && !hasPlaceLeadPattern && !hasHeavyDeliverable) {
      return { matched: false, mode: null, cleanPrompt };
    }
  }

  let mode = 'research';
  if (/\b(competitor|competitors|seo|geo|domain age|rival|rivals)\b/i.test(m)) {
    mode = 'competitors';
  } else if (hasPlaceLeadPattern || /\b(cafe|cafes|restaurant|gym|hotel|phone|lead|leads|nearby|near me)\b/i.test(m)) {
    mode = 'leads';
  } else if (/\b(repo|repos|github|open source|library|libraries)\b/i.test(m)) {
    mode = 'repos';
  } else if (/\b(plan|planning|roadmap|strategy|architecture|launch)\b/i.test(m)) {
    mode = 'planning';
  }

  return { matched: true, mode, forced: isSlashTask, cleanPrompt };
}

/**
 * Detect `/dump` or `/morning` brain-dump command.
 */
function detectBrainDumpIntent(message) {
  const trimmed = String(message || '').trim();
  if (!/^\/(?:dump|morning)\b/i.test(trimmed)) {
    return { matched: false, cleanDump: '' };
  }
  const cleanDump = trimmed.replace(/^\/(?:dump|morning)\s*/i, '').trim();
  return { matched: cleanDump.length >= 8, cleanDump };
}

/**
 * Decode a messy morning brain-dump into clean, independent single-topic tasks.
 */
async function splitBrainDumpIntoTasks(cleanDump) {
  try {
    const res = await callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: 'Return strict valid JSON only. No markdown fences.' },
        {
          role: 'user',
          content: `Decode the user's morning brain-dump into distinct, single-topic autonomous research/planning tasks.
Group related points together; keep unrelated topics (e.g., Client SEO/GEO work vs College work vs Trip planning vs Coding) strictly separate.

BRAIN DUMP:
${cleanDump}

Return STRICT JSON:
{
  "tasks": [
    {
      "title": "Concise 4-7 word task title",
      "category": "Client | College | Personal | Trip | Startup | Tech | General",
      "mode": "competitors | leads | repos | planning | research",
      "sessionTitle": "Emoji + short chat title (max 38 chars)",
      "prompt": "Clear, self-contained single-topic prompt preserving all URLs, locations, and goals for this item"
    }
  ]
}`,
        },
      ],
      temperature: 0.1,
      max_tokens: 1400,
    });

    const cleaned = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(cleaned.slice(s, e + 1));
      if (Array.isArray(parsed.tasks) && parsed.tasks.length > 0) {
        return parsed.tasks.slice(0, 8).map((t, idx) => ({
          title: String(t.title || `Task ${idx + 1}`).slice(0, 80),
          category: String(t.category || 'General').slice(0, 30),
          mode: ['competitors', 'leads', 'repos', 'planning', 'research'].includes(t.mode) ? t.mode : 'research',
          sessionTitle: String(t.sessionTitle || `📌 ${t.title || `Task ${idx + 1}`}`).slice(0, 48),
          prompt: String(t.prompt || cleanDump).trim(),
        }));
      }
    }
  } catch (err) {
    console.warn('[agentTask] splitBrainDumpIntoTasks fallback:', err.message);
  }

  return [{
    title: cleanDump.slice(0, 60),
    category: 'General',
    mode: detectBeastTaskIntent(`/task ${cleanDump}`).mode || 'research',
    sessionTitle: `📌 ${cleanDump.slice(0, 34)}`,
    prompt: cleanDump,
  }];
}

/**
 * Free RDAP Domain Age + Wayback Machine history + SEO/GEO signal audit for any URL.
 */
async function auditDomainSignals(rawUrl) {
  let normalizedUrl = String(rawUrl || '').trim();
  if (!normalizedUrl) return null;
  if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = `https://${normalizedUrl}`;

  let hostname = '';
  let origin = '';
  try {
    const u = new URL(normalizedUrl);
    hostname = u.hostname.replace(/^www\./i, '');
    origin = u.origin;
  } catch {
    return null;
  }

  const ua = 'Bob-Autonomous-Agent/1.0 (seo-geo-auditor)';
  const fetchWithTimeout = async (url, ms = 7000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      return await fetch(url, { headers: { 'User-Agent': ua }, signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
  };

  const [rdapRes, wbRes, htmlRes, robotsRes, sitemapRes, llmsRes] = await Promise.allSettled([
    fetchWithTimeout(`https://rdap.org/domain/${encodeURIComponent(hostname)}`, 7000).then((r) => (r.ok ? r.json() : null)),
    fetchWithTimeout(`https://archive.org/cdx/search/cdx?url=${encodeURIComponent(hostname)}&output=json&limit=25&fl=timestamp,statuscode&collapse=timestamp:6`, 7000).then((r) => (r.ok ? r.json() : null)),
    fetchWithTimeout(normalizedUrl, 8000).then(async (r) => ({ status: r.status, html: r.ok ? await r.text() : '' })),
    fetchWithTimeout(`${origin}/robots.txt`, 4500).then((r) => r.ok),
    fetchWithTimeout(`${origin}/sitemap.xml`, 4500).then((r) => r.ok),
    fetchWithTimeout(`${origin}/llms.txt`, 4500).then((r) => r.ok),
  ]);

  let registeredAt = null;
  let domainAgeDays = null;
  if (rdapRes.status === 'fulfilled' && rdapRes.value?.events) {
    const reg = rdapRes.value.events.find((e) => e.eventAction === 'registration');
    if (reg?.eventDate) {
      registeredAt = reg.eventDate.slice(0, 10);
      const diffMs = Date.now() - new Date(reg.eventDate).getTime();
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        domainAgeDays = Math.floor(diffMs / 86400000);
      }
    }
  }

  let firstArchivedYear = null;
  let waybackSnapshots = 0;
  if (wbRes.status === 'fulfilled' && Array.isArray(wbRes.value) && wbRes.value.length > 1) {
    waybackSnapshots = wbRes.value.length - 1;
    const firstTs = String(wbRes.value[1]?.[0] || '');
    if (firstTs.length >= 4) firstArchivedYear = firstTs.slice(0, 4);
  }

  let httpStatus = null;
  let title = '';
  let metaDescription = '';
  let h1Count = 0;
  let bodyTextLen = 0;
  let canonical = '';
  const jsonLdTypes = [];

  if (htmlRes.status === 'fulfilled' && htmlRes.value) {
    httpStatus = htmlRes.value.status;
    const html = htmlRes.value.html || '';
    if (html) {
      const $ = cheerio.load(html);
      title = $('title').first().text().trim().slice(0, 140);
      metaDescription = ($('meta[name="description"]').attr('content') || '').trim().slice(0, 220);
      h1Count = $('h1').length;
      canonical = ($('link[rel="canonical"]').attr('href') || '').trim();
      $('script[type="application/ld+json"]').each((_, el) => {
        try {
          const obj = JSON.parse($(el).html() || '{}');
          const t = obj['@type'] || (Array.isArray(obj['@graph']) ? obj['@graph'].map((g) => g['@type']).filter(Boolean).join(', ') : '');
          if (t) jsonLdTypes.push(String(t));
        } catch {}
      });
      $('script, style, noscript').remove();
      bodyTextLen = $('body').text().replace(/\s+/g, ' ').trim().length;
    }
  }

  return {
    domain: hostname,
    url: normalizedUrl,
    registeredAt,
    domainAgeDays,
    domainAgeLabel: domainAgeDays === null ? 'unknown' : (domainAgeDays >= 365 ? `${(domainAgeDays / 365).toFixed(1)} yrs` : `${domainAgeDays} days`),
    firstArchivedYear,
    waybackSnapshots,
    httpStatus,
    likelyClientRenderedSpa: httpStatus === 200 && bodyTextLen < 120,
    bodyTextLen,
    title,
    metaDescription,
    h1Count,
    hasCanonical: Boolean(canonical),
    jsonLdTypes,
    hasRobots: robotsRes.status === 'fulfilled' ? Boolean(robotsRes.value) : false,
    hasSitemap: sitemapRes.status === 'fulfilled' ? Boolean(sitemapRes.value) : false,
    hasLlmsTxt: llmsRes.status === 'fulfilled' ? Boolean(llmsRes.value) : false,
  };
}

/**
 * Extract phone numbers and emails from scraped page text.
 */
function extractContactsFromText(text) {
  const raw = String(text || '');
  const phones = new Set();
  const emails = new Set();

  const phoneRe = /(?:\+91[\s-]?)?(?:0?\d{2,4}[\s-]?)?\d{3,5}[\s-]?\d{4,6}/g;
  let pm;
  while ((pm = phoneRe.exec(raw)) !== null) {
    const clean = pm[0].replace(/\s+/g, ' ').trim();
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13) {
      phones.add(clean);
      if (phones.size >= 4) break;
    }
  }

  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  let em;
  while ((em = emailRe.exec(raw)) !== null) {
    const e = em[0].toLowerCase();
    if (!/(example\.com|sentry|webpack|@2x|\.png|\.jpg)/.test(e)) {
      emails.add(e);
      if (emails.size >= 3) break;
    }
  }

  return {
    phones: Array.from(phones),
    emails: Array.from(emails),
  };
}

/**
 * Map natural place category words to OpenStreetMap amenity/shop/leisure tags.
 */
function inferOsmFilter(query) {
  const q = String(query || '').toLowerCase();
  if (/dentist|dental|orthodont/.test(q)) return '["amenity"~"dentist|clinic"]';
  if (/cafe|coffee|bakery/.test(q)) return '["amenity"~"cafe|coffee_shop"]';
  if (/restaurant|food|dhaba|bistro|eatery/.test(q)) return '["amenity"~"restaurant|fast_food|cafe"]';
  if (/gym|fitness/.test(q)) return '["leisure"~"fitness_centre|sports_centre"]';
  if (/hotel|hostel|stay|resort/.test(q)) return '["tourism"~"hotel|hostel|guest_house"]';
  if (/hospital|clinic|doctor|pharmacy/.test(q)) return '["amenity"~"hospital|clinic|doctors|pharmacy"]';
  if (/school|college|coaching|institute/.test(q)) return '["amenity"~"school|college|university"]';
  if (/salon|spa|barber/.test(q)) return '["shop"~"hairdresser|beauty"]';
  return '["amenity"~"cafe|restaurant|fast_food|clinic|bank|pharmacy"]';
}

/**
 * Query OpenStreetMap Nominatim + Overpass API (100% free, no API key)
 * to discover real local places with addresses, phone numbers, websites, and hours.
 */
async function searchLocalPlacesOSM(areaQuery, fullPrompt) {
  if (!areaQuery) return [];
  const ua = 'Bob-Autonomous-Agent/1.0 (personal-research)';

  try {
    const nomCtrl = new AbortController();
    const nomT = setTimeout(() => nomCtrl.abort(), 10000);
    const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(areaQuery)}&format=json&limit=1`;
    const nomRes = await fetch(nomUrl, { headers: { 'User-Agent': ua }, signal: nomCtrl.signal });
    clearTimeout(nomT);
    if (!nomRes.ok) return [];
    const nomData = await nomRes.json();
    if (!Array.isArray(nomData) || !nomData[0]) return [];

    const lat = Number(nomData[0].lat);
    const lon = Number(nomData[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];

    const osmTag = inferOsmFilter(fullPrompt);
    const overpassQuery = `[out:json][timeout:20];(node${osmTag}(around:4500,${lat},${lon});way${osmTag}(around:4500,${lat},${lon}););out center tags 35;`;

    const ovCtrl = new AbortController();
    const ovT = setTimeout(() => ovCtrl.abort(), 22000);
    const ovRes = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': ua },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: ovCtrl.signal,
    });
    clearTimeout(ovT);
    if (!ovRes.ok) return [];
    const ovJson = await ovRes.json();

    const places = [];
    const seenNames = new Set();
    for (const el of (ovJson.elements || [])) {
      const tags = el.tags || {};
      const name = String(tags.name || '').trim();
      if (!name || seenNames.has(name.toLowerCase())) continue;
      seenNames.add(name.toLowerCase());

      const addrParts = [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:suburb'] || tags['addr:neighbourhood'],
        tags['addr:city'],
      ].filter(Boolean);

      places.push({
        name,
        category: tags.amenity || tags.shop || tags.leisure || tags.tourism || 'place',
        phone: tags['contact:phone'] || tags.phone || '',
        email: tags['contact:email'] || tags.email || '',
        website: tags['contact:website'] || tags.website || '',
        address: tags['addr:full'] || addrParts.join(', ') || areaQuery,
        openingHours: tags.opening_hours || '',
      });
      if (places.length >= 25) break;
    }
    return places;
  } catch (err) {
    console.warn('[agentTask] OSM search warning:', err.message);
    return [];
  }
}

/**
 * Use LLM to extract clean search queries + area/location from user prompt.
 */
async function planBeastSearch(prompt, mode) {
  const inlineUrls = Array.from(new Set(String(prompt || '').match(/https?:\/\/[^\s)]+/gi) || []));
  try {
    const res = await callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: 'Return strict JSON only.' },
        {
          role: 'user',
          content: `Act as a Senior Strategic Planner. Before researching, think like a consultant and define what must be investigated for this user request.
Mode: ${mode}
Request: ${prompt}

Return JSON:
{
  "title": "Short 4-7 word task title",
  "planningQuestions": ["3 to 5 deep strategic questions we must answer (e.g. easy wins vs tough rivals, constraints, alternatives, timeline)"],
  "comparisonCriteria": ["3 to 5 criteria for comparing options/competitors"],
  "targetUrls": ["Any URLs mentioned or primary domain to audit"],
  "area": "City/neighborhood name if local places query, else empty string",
  "webQueries": ["3 to 4 crisp search queries to find real competitors, directories, contacts, pricing, or insights"],
  "repoQuery": "GitHub search query if repos needed, else empty string"
}`,
        },
      ],
      temperature: 0.1,
      max_tokens: 650,
    });
    const cleaned = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(cleaned.slice(s, e + 1));
      parsed.targetUrls = Array.from(new Set([...(parsed.targetUrls || []), ...inlineUrls]));
      return parsed;
    }
  } catch (err) {
    console.warn('[agentTask] planBeastSearch fallback:', err.message);
  }
  return {
    title: prompt.slice(0, 50),
    planningQuestions: ['What are the top real options/competitors?', 'Which path gives the fastest easy win?', 'What is the step-by-step execution roadmap?'],
    comparisonCriteria: ['Difficulty / Competition', 'Cost / Effort', 'Time to Impact'],
    targetUrls: inlineUrls,
    area: '',
    webQueries: [prompt.slice(0, 120)],
    repoQuery: mode === 'repos' ? prompt.slice(0, 80) : '',
  };
}

/**
 * Scrape all sources for a task (no LLM or Cloudinary keys required; runs cleanly in GitHub Actions).
 */
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

async function fetchWithAgentReach(url, timeoutMs = 18000) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;
  let channel = null;
  if (/(?:youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts\/)/i.test(cleanUrl)) {
    channel = 'youtube';
  } else if (/(?:\/rss(?:\.xml)?|\/feed(?:\.xml)?|atom\.xml|\.rss)(?:$|\?)/i.test(cleanUrl)) {
    channel = 'rss';
  }
  if (!channel) return null;

  const bin = process.env.AGENT_REACH_BIN || 'agent-reach';
  try {
    const args = ['get', channel, cleanUrl, '--limit', '5', '--json'];
    const { stdout } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    const parsed = JSON.parse(String(stdout || '{}'));
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    if (!items.length) return null;
    const combined = items
      .map((it) => `${it.title || ''}: ${it.text || ''}`.trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, 1200);
    return {
      title: items[0].title || `${channel.toUpperCase()}: ${cleanUrl}`,
      url: cleanUrl,
      snippet: combined,
      phones: [],
      emails: [],
      engine: 'agent-reach',
    };
  } catch {
    return null;
  }
}

async function scrapeCollectedData(prompt, mode, plan = null) {
  const resolvedPlan = plan || {
    title: prompt.slice(0, 50),
    area: /\b(?:near|in|around|paas)\b/i.test(prompt)
      ? prompt.replace(/.*?\b(?:near|in|around|paas)\b\s+/i, '').split(/[.,;!?]/)[0].trim()
      : '',
    webQueries: [prompt.slice(0, 120)],
    repoQuery: mode === 'repos' ? prompt.slice(0, 80) : '',
  };

  const collected = { places: [], webPages: [], repos: [], domainAudits: [] };

  if (resolvedPlan.area || mode === 'leads') {
    const area = resolvedPlan.area || prompt.replace(/.*?\b(?:near|in|around|paas)\b\s+/i, '').split(/[.,;!?]/)[0].trim();
    collected.places = await searchLocalPlacesOSM(area, prompt);
  }

  // For competitor mode with a target URL, inspect the target site first so we search by its REAL industry
  const targetUrls = Array.isArray(resolvedPlan.targetUrls) ? resolvedPlan.targetUrls : [];
  let targetSiteProfile = null;
  if (mode === 'competitors' && targetUrls.length > 0) {
    try {
      const targetUrl = targetUrls[0];
      const targetHost = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
      const brandStem = targetHost.split('.')[0].toLowerCase();
      const targetPage = await crawler.scrapeURL(targetUrl, 9000);
      let rawIndustry = `${targetPage.title || ''} ${targetPage.description || ''} ${targetPage.contentSnippet || ''}`;
      if (rawIndustry.replace(/[^a-zA-Z]/g, '').length < 40) {
        const siteRes = await webSearch.searchWeb(`site:${targetHost} OR "${targetHost}"`, 4).catch(() => ({ results: [] }));
        rawIndustry += ' ' + (siteRes.results || []).map((r) => `${r.title || ''} ${r.snippet || ''}`).join(' ');
      }
      targetSiteProfile = {
        url: targetUrl,
        title: targetPage.title || '',
        description: targetPage.description || '',
        snippet: rawIndustry.slice(0, 400),
      };
      const stopWords = new Set([
        'home', 'welcome', 'official', 'website', 'global', 'about', 'services', 'solutions',
        'https', 'http', 'www', 'private', 'limited', 'ltd', 'inc', 'corp', 'llc', 'company',
        'group', 'international', 'enterprises', brandStem,
      ]);
      const industryWords = Array.from(new Set(
        rawIndustry
          .replace(/https?:\/\/\S+/g, ' ')
          .replace(/[^a-zA-Z\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => {
            const lw = w.toLowerCase();
            return w.length > 3 && !stopWords.has(lw) && !lw.includes(brandStem) && !brandStem.includes(lw);
          })
      )).slice(0, 5);
      if (industryWords.length >= 2) {
        resolvedPlan.webQueries = [
          `${industryWords.join(' ')} competitors companies`,
          `top ${industryWords.slice(0, 4).join(' ')} consulting firms`,
          ...(resolvedPlan.webQueries || []),
        ].slice(0, 4);
      }
    } catch {}
  }

  const searchHits = [];
  const seenUrls = new Set();
  for (const q of (resolvedPlan.webQueries || []).slice(0, 4)) {
    const sRes = await webSearch.searchWeb(q, 8).catch(() => ({ results: [] }));
    for (const r of (sRes.results || [])) {
      if (r.url && !seenUrls.has(r.url)) {
        seenUrls.add(r.url);
        searchHits.push(r);
      }
    }
  }

  const urlsToCrawl = [
    ...collected.places.filter((p) => p.website).slice(0, 8).map((p) => ({ url: p.website, place: p })),
    ...searchHits.slice(0, 10).map((h) => ({ url: h.url, hit: h })),
  ];

  const crawlResults = await Promise.allSettled(
    urlsToCrawl.map(async (item) => {
      const page = await crawler.scrapeURL(item.url, 9000);
      const contacts = extractContactsFromText(`${page.contentSnippet || ''} ${page.description || ''}`);
      if (item.place) {
        if (!item.place.phone && contacts.phones.length) item.place.phone = contacts.phones[0];
        if (!item.place.email && contacts.emails.length) item.place.email = contacts.emails[0];
      }
      return {
        title: page.title || item.hit?.title || item.url,
        url: item.url,
        snippet: (page.description || item.hit?.snippet || page.contentSnippet || '').slice(0, 450),
        phones: contacts.phones,
        emails: contacts.emails,
      };
    }),
  );

  const promptUrls = String(prompt || '').match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const agentReachCandidates = Array.from(
    new Set([
      ...promptUrls,
      ...targetUrls,
      ...searchHits.map((h) => h.url).filter(Boolean),
    ])
  ).filter((u) => /(?:youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts\/|\/rss|\/feed|\.rss|atom\.xml)/i.test(u)).slice(0, 4);

  if (agentReachCandidates.length > 0) {
    const arResults = await Promise.allSettled(agentReachCandidates.map((u) => fetchWithAgentReach(u)));
    for (const ar of arResults) {
      if (ar.status === 'fulfilled' && ar.value) collected.webPages.push(ar.value);
    }
  }

  for (const cr of crawlResults) {
    if (cr.status === 'fulfilled' && cr.value) collected.webPages.push(cr.value);
  }

  if (resolvedPlan.repoQuery || mode === 'repos') {
    const primaryQ = resolvedPlan.repoQuery || prompt;
    const sr = await repoService.searchRepos(primaryQ, 15).catch(() => ({ items: [] }));
    let items = sr.items || [];
    if (items.length < 6) {
      const fallbackQ = String(prompt || '')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !/^(find|top|open|source|github|repositories|repos|with|stars|and|tech|stack|comparison|for|the)$/i.test(w))
        .slice(0, 4)
        .join(' ');
      if (fallbackQ) {
        const sr2 = await repoService.searchRepos(fallbackQ, 15).catch(() => ({ items: [] }));
        const seen = new Set(items.map((r) => r.fullName));
        for (const r of (sr2.items || [])) {
          if (!seen.has(r.fullName)) {
            seen.add(r.fullName);
            items.push(r);
          }
        }
      }
    }
    collected.repos = items.slice(0, 15).map((r) => ({
      fullName: r.fullName,
      url: r.url,
      stars: r.stars,
      language: r.language,
      description: r.description,
    }));
  }

  // Only run RDAP/Wayback/SEO-GEO domain audits when relevant (competitors mode or explicit target URLs),
  // and exclude generic dictionary/search/social/directory sites.
  const AUDIT_EXCLUDED_HOSTS = [
    'vocabulary.com', 'cambridge.org', 'dictionary.com', 'merriam-webster.com',
    'wikipedia.org', 'startpage.com', 'google.com', 'bing.com',
    'duckduckgo.com', 'youtube.com', 'reddit.com', 'quora.com',
    'linkedin.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com',
    'zoominfo.com', 'gartner.com', 'g2.com', 'capterra.com', 'trustpilot.com',
    'glassdoor.com', 'indeed.com', 'crunchbase.com', 'clutch.co', 'goodfirms.co',
    'companieshouse.gov.uk', 'service.gov.uk', 'openai.com', 'chatgpt.com',
    'myntra.com', 'amazon.com', 'flipkart.com',
  ];
  const isExcludedAuditHost = (host) => AUDIT_EXCLUDED_HOSTS.some((ex) => host === ex || host.endsWith(`.${ex}`));
  const shouldAuditDomains = mode === 'competitors' || targetUrls.length > 0;
  const seenAuditHosts = new Set();
  const candidateAuditUrls = shouldAuditDomains
    ? Array.from(new Set([
        ...targetUrls,
        ...searchHits.slice(0, 12).map((h) => h.url),
      ]))
        .filter((u) => {
          try {
            const host = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
            if (seenAuditHosts.has(host)) return false;
            const isExplicit = targetUrls.some((tu) => tu.includes(host));
            if (!isExplicit && isExcludedAuditHost(host)) {
              return false;
            }
            seenAuditHosts.add(host);
            return true;
          } catch {
            return false;
          }
        })
        .slice(0, 7)
    : [];

  if (candidateAuditUrls.length) {
    const auditResults = await Promise.allSettled(
      candidateAuditUrls.map((u) => auditDomainSignals(u)),
    );
    for (const ar of auditResults) {
      if (ar.status === 'fulfilled' && ar.value) {
        collected.domainAudits.push(ar.value);
      }
    }
  }

  return { plan: resolvedPlan, collected };
}

/**
 * Synthesize scraped data into Excel + PDF deliverables and post back to chat.
 */
async function finalizeScrapedTask(userId, taskId, { plan, collected }) {
  const ref = taskCol(userId).doc(taskId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Agent task not found');
  const task = snap.data();

  await ref.update({ progress: 75, stepMessage: 'Pass 1/2: Deep strategy, research & full comparison...', updatedAt: new Date().toISOString() });

  const parseJsonLoose = (rawText) => {
    const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const sIdx = cleaned.indexOf('{');
    const eIdx = cleaned.lastIndexOf('}');
    if (sIdx !== -1 && eIdx > sIdx) {
      try { return JSON.parse(cleaned.slice(sIdx, eIdx + 1)); } catch {}
    }
    return null;
  };

  const pass1Prompt = `You are Bob's 3-Stage Autonomous Strategy Team (Planner + Deep Researcher + Solution Architect).
Take your time and produce an exhaustive, consultant-grade report from the REAL scraped data below (never invent phone numbers, emails, domain ages, or URLs not present in the scraped data!).

CRITICAL QUALITY RULES:
1. If the user asked for a specific count (e.g. "20 channels", "10 competitors", "10 clinics", "10 repos"), you MUST include ALL requested items in \`step2_comparison\` as a complete Markdown table — NEVER collapse into 3-5 items or generic placeholders.
2. For competitor analysis: ONLY include real competitors in the SAME industry as the client site. Reject unrelated brand-name homonyms and generic directories.
3. For planning/itinerary tasks: include full day-by-day breakdowns, itemized budget estimates, permits, risks, and actionable checklists in \`step2_comparison\` and \`step3_roadmap\`.
4. Never cite irrelevant domain audits (like dictionary sites) for non-SEO tasks.

USER REQUEST: ${task.prompt}
TASK MODE: ${task.mode}
PLANNER QUESTIONS: ${JSON.stringify(plan?.planningQuestions || [])}
COMPARISON CRITERIA: ${JSON.stringify(plan?.comparisonCriteria || [])}

DOMAIN / RDAP / WAYBACK / SEO-GEO AUDITS (${(collected.domainAudits || []).length}):
${JSON.stringify(collected.domainAudits || []).slice(0, 6500)}

SCRAPED OSM PLACES (${(collected.places || []).length}):
${JSON.stringify(collected.places || []).slice(0, 7500)}

SCRAPED WEB PAGES (${(collected.webPages || []).length}):
${JSON.stringify(collected.webPages || []).slice(0, 8500)}

GITHUB REPOS (${(collected.repos || []).length}):
${JSON.stringify(collected.repos || []).slice(0, 4500)}

Return STRICT JSON:
{
  "title": "Descriptive Report Title",
  "step1_plan": "Detailed Markdown: Strategic Plan, Scope & thorough Answers to all planning questions",
  "step2_comparison": "Detailed Markdown: Deep Research Findings, Full Data/Comparison Table(s), Budget/Specs/Metrics",
  "step3_roadmap": "Detailed Markdown: Step-by-step Execution Roadmap (Week 1 / Day-by-Day, Month 1, Quarter 1, Checklists)"
}`;

  const pass1Res = await callLLM({
    role: 'research',
    messages: [
      { role: 'system', content: 'Return strict valid JSON only. Be thorough and exhaustive. Never fabricate phone numbers, domain ages, or URLs.' },
      { role: 'user', content: pass1Prompt },
    ],
    temperature: 0.15,
    max_tokens: 4500,
  });

  let synthesized = parseJsonLoose(pass1Res.text) || {
    title: plan?.title || 'Autonomous Research Report',
    step1_plan: `Task: ${task.prompt}`,
    step2_comparison: '',
    step3_roadmap: '',
  };

  await ref.update({ progress: 88, stepMessage: 'Pass 2/2: Building multi-sheet Excel workbook & detailed PDF...', updatedAt: new Date().toISOString() });

  const pass2Prompt = `You are Bob's Executive Document Architect.
Convert the complete strategy report AND raw scraped data below into a RICH, multi-sheet Excel workbook (.xlsx) and a comprehensive PDF report (.pdf).

EXCEL QUALITY RULES (DO NOT MAKE THIN 3-ROW SHEETS!):
- Create **3 to 4 meaningful sheets** tailored to the task:
  - For Trips/Planning: "Itinerary_Day_by_Day" (every single day with route, distance, stay, highlights), "Budget_Breakdown" (itemized costs), "Permits_&_Checklist" (every permit, gear, medical item), "Route_Comparison".
  - For Leads: "Verified_Leads" (ALL scraped businesses with Name, Address, Phone, Email, Website, Category), "Outreach_Roadmap".
  - For GitHub Repos: "Top_Repositories" (ALL repos with Name, URL, Stars, Language, RAG/Voice Stack, Use Case), "Architecture_&_Roadmap".
  - For SEO/Competitors: "Competitor_Audits" (domain, age, SEO/GEO gaps, priority), "Keyword_&_Content_Plan", "Execution_Roadmap".
- Populate EVERY sheet with rich, specific rows (10-30 rows where data exists). Never use "..." placeholders.

PDF QUALITY RULES:
- Include 4 to 6 thorough sections covering Executive Summary, Strategic Analysis, Full Data/Itinerary/Comparison Details, and Execution Checklist/Roadmap.

USER REQUEST: ${task.prompt}
REPORT TITLE: ${synthesized.title}

STEP 1 (PLAN):
${String(synthesized.step1_plan || '').slice(0, 4500)}

STEP 2 (RESEARCH & COMPARISON):
${String(synthesized.step2_comparison || '').slice(0, 6500)}

STEP 3 (ROADMAP):
${String(synthesized.step3_roadmap || '').slice(0, 4500)}

RAW SCRAPED PLACES/REPOS SUMMARY:
${JSON.stringify({ places: (collected.places || []).slice(0, 25), repos: (collected.repos || []).slice(0, 15), domainAudits: collected.domainAudits || [] }).slice(0, 5500)}

Return STRICT JSON:
{
  "xlsx": {
    "filename": "clean-slug.xlsx",
    "sheets": [
      { "name": "Sheet1", "headers": ["Col1", "Col2"], "rows": [["val1", "val2"]] }
    ]
  },
  "pdf": {
    "filename": "clean-slug.pdf",
    "title": "${String(synthesized.title || 'Report').replace(/"/g, '')}",
    "sections": [
      { "heading": "1. Executive Summary & Strategic Scope", "body": "..." }
    ]
  }
}`;

  const pass2Res = await callLLM({
    role: 'research',
    messages: [
      { role: 'system', content: 'Return strict valid JSON only. Produce rich multi-sheet Excel specs and detailed PDF sections.' },
      { role: 'user', content: pass2Prompt },
    ],
    temperature: 0.15,
    max_tokens: 4500,
  });

  const docsSpec = parseJsonLoose(pass2Res.text);
  if (docsSpec?.xlsx) synthesized.xlsx = docsSpec.xlsx;
  if (docsSpec?.pdf) synthesized.pdf = docsSpec.pdf;

  const hasRealXlsxData = (spec) =>
    spec &&
    Array.isArray(spec.sheets) &&
    spec.sheets.some((sh) => Array.isArray(sh.rows) && sh.rows.some((r) => (Array.isArray(r) ? r.some((c) => String(c || '').trim() && c !== '...') : r && typeof r === 'object' && Object.keys(r).length > 0)));

  if (!hasRealXlsxData(synthesized.xlsx)) {
    const fallbackSheets = [];
    // Parse Markdown table rows from step2_comparison if present
    const tableLines = String(synthesized.step2_comparison || '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('|') && !/^\|?[\s:-]+\|/.test(l));
    if (tableLines.length >= 2) {
      const splitRow = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitRow(tableLines[0]);
      const rows = tableLines.slice(1).map(splitRow).filter((r) => r.some(Boolean));
      if (rows.length > 0) fallbackSheets.push({ name: 'Comparison', headers, rows });
    }
    const rawRows = [
      ...(collected.places || []).map((p) => [p.name, p.address, p.phone || '—', p.email || '—', p.website || '—']),
      ...(collected.repos || []).map((r) => [r.fullName, r.description, `${r.stars}★`, r.language || '—', r.url]),
      ...(collected.webPages || []).map((w) => [w.title, w.snippet, (w.phones || []).join(', ') || '—', (w.emails || []).join(', ') || '—', w.url]),
    ];
    if (rawRows.length > 0) {
      fallbackSheets.push({ name: 'Scraped_Data', headers: ['Name / Title', 'Details', 'Metric / Phone', 'Extra / Email', 'URL'], rows: rawRows.slice(0, 60) });
    }
    if (fallbackSheets.length > 0) {
      synthesized.xlsx = { filename: synthesized.xlsx?.filename || `bob-${taskId}.xlsx`, sheets: fallbackSheets };
    }
  }

  const generatedFiles = [];
  if (synthesized.xlsx && Array.isArray(synthesized.xlsx.sheets) && synthesized.xlsx.sheets.length) {
    try {
      const xlsxBuf = await documentGenerator.generateXlsx({ format: 'xlsx', ...synthesized.xlsx });
      const savedXlsx = await fileService.saveGeneratedFile(
        userId,
        xlsxBuf,
        synthesized.xlsx.filename || `bob-${taskId}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        { source: 'agent-task', category: task.mode },
      );
      generatedFiles.push({ format: 'xlsx', ...savedXlsx });
    } catch (e) {
      console.warn('[agentTask] XLSX generation warning:', e.message);
    }
  }

  if (synthesized.pdf && Array.isArray(synthesized.pdf.sections) && synthesized.pdf.sections.length) {
    try {
      const pdfBuf = await documentGenerator.generatePdf({ format: 'pdf', ...synthesized.pdf });
      const savedPdf = await fileService.saveGeneratedFile(
        userId,
        pdfBuf,
        synthesized.pdf.filename || `bob-${taskId}.pdf`,
        'application/pdf',
        { source: 'agent-task', category: task.mode },
      );
      generatedFiles.push({ format: 'pdf', ...savedPdf });
    } catch (e) {
      console.warn('[agentTask] PDF generation warning:', e.message);
    }
  }

  const fileLinksMd = generatedFiles.length
    ? `\n\n### Deliverables Saved to File Vault\n${generatedFiles
        .map((f) => `- **${f.format.toUpperCase()}**: [${f.originalName}](/api/files/${f.id}/download)`)
        .join('\n')}`
    : '';

  const step1Body = synthesized.step1_plan || synthesized.chatSummary || `Plan ready for: ${task.prompt}`;
  const step2Body = synthesized.step2_comparison || '';
  const step3Body = `${synthesized.step3_roadmap || ''}${fileLinksMd}`.trim();
  const title = synthesized.title || task.title || plan?.title || 'Autonomous Research Report';

  let targetSessionId = task.deliveredSessionId || task.sessionId || null;
  if (task.deliverToNewSession && !task.deliveredSessionId) {
    const createdSession = await memory.createSession(
      userId,
      task.sessionTitle || `📌 ${title.slice(0, 42)}`,
      'chat',
    );
    targetSessionId = createdSession.id;
    await memory.addMessage(userId, targetSessionId, 'user', task.prompt);
  }

  if (targetSessionId) {
    if (step2Body || synthesized.step3_roadmap) {
      await memory.addMessage(userId, targetSessionId, 'assistant', `### Step 1/3 — Planner & Strategy Scope (${title})\n\n${step1Body}`);
      if (step2Body) {
        await memory.addMessage(userId, targetSessionId, 'assistant', `### Step 2/3 — Research, Audits & Comparison\n\n${step2Body}`);
      }
      await memory.addMessage(userId, targetSessionId, 'assistant', `### Step 3/3 — Solution Roadmap & Deliverables\n\n${step3Body || fileLinksMd}`);
    } else {
      await memory.addMessage(userId, targetSessionId, 'assistant', `**Task Completed: ${title}**\n\n${step1Body}${fileLinksMd}`);
    }
  }

  if (task.deliverToNewSession && task.sessionId && targetSessionId && task.sessionId !== targetSessionId) {
    const batchTag = task.batchTotal ? ` (${(task.batchIndex || 0) + 1}/${task.batchTotal})` : '';
    await memory.addMessage(
      userId,
      task.sessionId,
      'assistant',
      `✅ **Task Ready${batchTag}:** **${task.sessionTitle || title}**\nIski dedicated chat create ho gayi hai jahan step-by-step plan, comparison, roadmap aur Excel/PDF links ready hain.`,
    );
  }

  await db.collection('users').doc(userId).collection('notifications').add({
    type: 'agent_task_done',
    title: `Task Ready: ${title}`,
    body: step1Body.slice(0, 300),
    taskId,
    sessionId: targetSessionId,
    read: false,
    createdAt: Date.now(),
  });

  await ref.update({
    status: 'done',
    progress: 100,
    title,
    deliveredSessionId: targetSessionId,
    stepMessage: 'Completed — step-by-step output + Excel/PDF saved to File Vault and posted to chat.',
    generatedFiles: generatedFiles.map((f) => ({ id: f.id, format: f.format, name: f.originalName, url: f.url })),
    finishedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  if (task.batchId) {
    await dispatchNextWaitingTaskInBatch(userId, task.batchId).catch((err) => {
      console.warn('[agentTask] dispatchNextWaitingTaskInBatch warning:', err.message);
    });
  }

  return { ok: true, taskId, deliveredSessionId: targetSessionId, generatedFiles };
}

/**
 * Core execution pipeline (runs locally in-process when GitHub Actions isn't used).
 */
async function executeBeastTask(userId, taskId) {
  const ref = taskCol(userId).doc(taskId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Agent task not found');
  const task = snap.data();

  await ref.update({
    status: 'running',
    progress: 35,
    stepMessage: 'Planning multi-tool search & scraping...',
    updatedAt: new Date().toISOString(),
  });

  try {
    const plan = await planBeastSearch(task.prompt, task.mode);
    await ref.update({ progress: 55, stepMessage: 'Scraping local places, web contacts & repos...', updatedAt: new Date().toISOString() });
    const { collected } = await scrapeCollectedData(task.prompt, task.mode, plan);
    return await finalizeScrapedTask(userId, taskId, { plan, collected });
  } catch (err) {
    await ref.update({
      status: 'error',
      progress: 100,
      error: err.message,
      stepMessage: `Failed: ${err.message}`,
      updatedAt: new Date().toISOString(),
    });
    if (task.sessionId) {
      await memory.addMessage(
        userId,
        task.sessionId,
        'assistant',
        `Background task failed (${err.message}). Moving to next queued task if any.`,
      ).catch(() => {});
    }
    if (task.batchId) {
      await dispatchNextWaitingTaskInBatch(userId, task.batchId).catch(() => {});
    }
    throw err;
  }
}

async function dispatchGitHubAgentWorker({ taskId, userId, callbackUrl }) {
  if (!GITHUB_TOKEN) return { ok: false, error: 'GITHUB_TOKEN not configured' };
  const endpoint = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_AGENT_WORKFLOW}/dispatches`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'Bob-Backend-AgentTask',
    },
    body: JSON.stringify({
      ref: GITHUB_BRANCH,
      inputs: { taskId, userId, callbackUrl },
    }),
  });
  return res.status === 204 || res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
}

async function enqueueBeastTask(userId, { prompt, sessionId, mode, baseUrl }) {
  const taskId = `at_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const callbackUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/api/agent-tasks/webhook` : '';

  const record = {
    taskId,
    userId,
    sessionId: sessionId || null,
    prompt: String(prompt || '').trim(),
    mode: mode || 'research',
    status: 'queued',
    progress: 15,
    stepMessage: 'Task noted — dispatching autonomous scraper & report worker...',
    callbackUrl,
    createdAt: now,
    updatedAt: now,
  };

  await taskCol(userId).doc(taskId).set(record);

  const dispatched = await dispatchGitHubAgentWorker({ taskId, userId, callbackUrl }).catch(() => ({ ok: false }));
  if (!dispatched.ok) {
    // Run asynchronously in-process when local or GITHUB_TOKEN unavailable
    setImmediate(() => {
      executeBeastTask(userId, taskId).catch((err) => {
        console.error(`[agentTask] In-process task ${taskId} failed:`, err.message);
      });
    });
  }

  return record;
}

/**
 * Trigger the next waiting task in a sequential `/dump` batch (turn-by-turn).
 */
async function dispatchNextWaitingTaskInBatch(userId, batchId) {
  if (!batchId) return null;
  const snap = await taskCol(userId).where('batchId', '==', batchId).get();
  const waiting = snap.docs
    .map((d) => d.data())
    .filter((t) => t.status === 'waiting_turn')
    .sort((a, b) => (a.batchIndex || 0) - (b.batchIndex || 0));

  if (!waiting.length) return null;
  const nextTask = waiting[0];
  await taskCol(userId).doc(nextTask.taskId).update({
    status: 'queued',
    progress: 20,
    stepMessage: 'Turn started — dispatching autonomous worker...',
    updatedAt: new Date().toISOString(),
  });

  const dispatched = await dispatchGitHubAgentWorker({
    taskId: nextTask.taskId,
    userId,
    callbackUrl: nextTask.callbackUrl,
  }).catch(() => ({ ok: false }));

  if (!dispatched.ok) {
    setImmediate(() => {
      executeBeastTask(userId, nextTask.taskId).catch((err) => {
        console.error(`[agentTask] Batch in-process task ${nextTask.taskId} failed:`, err.message);
      });
    });
  }
  return nextTask;
}

/**
 * Enqueue a decoded `/dump` batch so tasks run strictly turn-by-turn (one completes -> next starts)
 * and each delivers its step-by-step output into its own dedicated chat session.
 */
async function enqueueBrainDumpBatch(userId, { tasks, sourceSessionId, baseUrl }) {
  const batchId = `batch_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const callbackUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/api/agent-tasks/webhook` : '';
  const now = new Date().toISOString();
  const records = [];

  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    const taskId = `at_${Date.now()}_${i}_${crypto.randomBytes(2).toString('hex')}`;
    const sessionTitle = t.sessionTitle || `📌 ${t.title}`;
    let dedicatedSessionId = null;
    try {
      const createdSession = await memory.createSession(userId, sessionTitle, 'chat');
      dedicatedSessionId = createdSession?.id || null;
      if (dedicatedSessionId) {
        await memory.addMessage(userId, dedicatedSessionId, 'user', t.prompt);
      }
    } catch (sessErr) {
      console.warn('[agentTask] Could not pre-create dedicated session:', sessErr.message);
    }

    const record = {
      taskId,
      userId,
      sessionId: sourceSessionId || null,
      deliverToNewSession: true,
      deliveredSessionId: dedicatedSessionId,
      sessionTitle,
      title: t.title,
      category: t.category || 'General',
      batchId,
      batchIndex: i,
      batchTotal: tasks.length,
      prompt: t.prompt,
      mode: t.mode || 'research',
      status: i === 0 ? 'queued' : 'waiting_turn',
      progress: i === 0 ? 15 : 5,
      stepMessage: i === 0 ? 'Turn 1 started — dispatching worker...' : `Waiting turn (${i + 1}/${tasks.length})...`,
      callbackUrl,
      createdAt: now,
      updatedAt: now,
    };
    await taskCol(userId).doc(taskId).set(record);
    records.push(record);
  }

  if (records.length > 0) {
    const first = records[0];
    const dispatched = await dispatchGitHubAgentWorker({
      taskId: first.taskId,
      userId,
      callbackUrl,
    }).catch(() => ({ ok: false }));
    if (!dispatched.ok) {
      setImmediate(() => {
        executeBeastTask(userId, first.taskId).catch((err) => {
          console.error(`[agentTask] First batch task ${first.taskId} failed:`, err.message);
        });
      });
    }
  }

  return { batchId, tasks: records };
}

async function listTasks(userId, limit = 20) {
  const snap = await taskCol(userId).orderBy('createdAt', 'desc').limit(limit).get().catch(() => taskCol(userId).limit(limit).get());
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

module.exports = {
  detectBeastTaskIntent,
  detectBrainDumpIntent,
  splitBrainDumpIntoTasks,
  auditDomainSignals,
  enqueueBeastTask,
  enqueueBrainDumpBatch,
  dispatchNextWaitingTaskInBatch,
  executeBeastTask,
  planBeastSearch,
  scrapeCollectedData,
  finalizeScrapedTask,
  taskCol,
  listTasks,
};
