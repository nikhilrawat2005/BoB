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
  try {
    const res = await callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: 'Return strict JSON only.' },
        {
          role: 'user',
          content: `Plan research/scraping queries for this user request.
Mode: ${mode}
Request: ${prompt}

Return JSON:
{
  "title": "Short 4-7 word task title",
  "area": "City/neighborhood name if local places query, else empty string",
  "webQueries": ["2 to 4 crisp search queries to find real pages, directories, contacts, or insights"],
  "repoQuery": "GitHub search query if repos needed, else empty string"
}`,
        },
      ],
      temperature: 0.1,
      max_tokens: 450,
    });
    const cleaned = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s !== -1 && e > s) {
      return JSON.parse(cleaned.slice(s, e + 1));
    }
  } catch (err) {
    console.warn('[agentTask] planBeastSearch fallback:', err.message);
  }
  return {
    title: prompt.slice(0, 50),
    area: '',
    webQueries: [prompt.slice(0, 120)],
    repoQuery: mode === 'repos' ? prompt.slice(0, 80) : '',
  };
}

/**
 * Scrape all sources for a task (no LLM or Cloudinary keys required; runs cleanly in GitHub Actions).
 */
async function scrapeCollectedData(prompt, mode, plan = null) {
  const resolvedPlan = plan || {
    title: prompt.slice(0, 50),
    area: /\b(?:near|in|around|paas)\b/i.test(prompt)
      ? prompt.replace(/.*?\b(?:near|in|around|paas)\b\s+/i, '').split(/[.,;!?]/)[0].trim()
      : '',
    webQueries: [prompt.slice(0, 120)],
    repoQuery: mode === 'repos' ? prompt.slice(0, 80) : '',
  };

  const collected = { places: [], webPages: [], repos: [] };

  if (resolvedPlan.area || mode === 'leads') {
    const area = resolvedPlan.area || prompt.replace(/.*?\b(?:near|in|around|paas)\b\s+/i, '').split(/[.,;!?]/)[0].trim();
    collected.places = await searchLocalPlacesOSM(area, prompt);
  }

  const searchHits = [];
  const seenUrls = new Set();
  for (const q of (resolvedPlan.webQueries || []).slice(0, 3)) {
    const sRes = await webSearch.searchWeb(q, 6).catch(() => ({ results: [] }));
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

  for (const cr of crawlResults) {
    if (cr.status === 'fulfilled' && cr.value) collected.webPages.push(cr.value);
  }

  if (resolvedPlan.repoQuery || mode === 'repos') {
    const sr = await repoService.searchRepos(resolvedPlan.repoQuery || prompt, 6).catch(() => ({ items: [] }));
    collected.repos = (sr.items || []).map((r) => ({
      fullName: r.fullName,
      url: r.url,
      stars: r.stars,
      language: r.language,
      description: r.description,
    }));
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

  await ref.update({ stepMessage: 'Synthesizing findings & generating Excel + PDF...', updatedAt: new Date().toISOString() });

  const synthPrompt = `You are Bob's Autonomous Research & Lead Generation Engine.
Synthesize the REAL scraped data below into:
1. A clean, concise Markdown summary for Master Nikhil (never invent phone numbers, emails, or URLs not present in the scraped data!).
2. A structured Excel (.xlsx) table spec with crisp columns and ALL verified rows.
3. A structured PDF (.pdf) executive report spec (with sections covering Overview, Key Findings / Top Picks, and Action Plan).

USER REQUEST: ${task.prompt}
TASK MODE: ${task.mode}

SCRAPED OSM PLACES (${(collected.places || []).length}):
${JSON.stringify(collected.places || []).slice(0, 7000)}

SCRAPED WEB PAGES (${(collected.webPages || []).length}):
${JSON.stringify(collected.webPages || []).slice(0, 7000)}

GITHUB REPOS (${(collected.repos || []).length}):
${JSON.stringify(collected.repos || []).slice(0, 2500)}

Return STRICT JSON:
{
  "title": "Descriptive Report Title",
  "chatSummary": "Clean Markdown summary of key results + actionable next steps (include top 5-8 highlights directly)",
  "xlsx": {
    "filename": "clean-slug.xlsx",
    "sheets": [{ "name": "Results", "headers": ["Name", "Details", "Phone", "Email", "Website/URL"], "rows": [["..."]] }]
  },
  "pdf": {
    "filename": "clean-slug.pdf",
    "title": "Report Title",
    "sections": [{ "heading": "Section Heading", "body": "Clean narrative and bullet points" }]
  }
}`;

  const llmRes = await callLLM({
    role: 'research',
    messages: [
      { role: 'system', content: 'Return strict valid JSON only. Never fabricate phone numbers or URLs.' },
      { role: 'user', content: synthPrompt },
    ],
    temperature: 0.15,
    max_tokens: 3500,
  });

  const cleaned = String(llmRes.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const sIdx = cleaned.indexOf('{');
  const eIdx = cleaned.lastIndexOf('}');
  let synthesized = null;
  if (sIdx !== -1 && eIdx > sIdx) {
    try { synthesized = JSON.parse(cleaned.slice(sIdx, eIdx + 1)); } catch {}
  }

  if (!synthesized) {
    const fallbackRows = [
      ...(collected.places || []).map((p) => [p.name, p.address, p.phone || '—', p.email || '—', p.website || '—']),
      ...(collected.webPages || []).map((w) => [w.title, w.snippet, (w.phones || []).join(', ') || '—', (w.emails || []).join(', ') || '—', w.url]),
      ...(collected.repos || []).map((r) => [r.fullName, r.description, `${r.stars}★`, r.language || '—', r.url]),
    ];
    synthesized = {
      title: plan?.title || 'Autonomous Research Report',
      chatSummary: `Collected **${(collected.places || []).length}** local places, **${(collected.webPages || []).length}** web pages, and **${(collected.repos || []).length}** repositories.`,
      xlsx: {
        filename: `bob-${taskId}.xlsx`,
        sheets: [{ name: 'Results', headers: ['Name', 'Details', 'Contact/Metric', 'Extra', 'URL'], rows: fallbackRows.slice(0, 60) }],
      },
      pdf: {
        filename: `bob-${taskId}.pdf`,
        title: plan?.title || 'Autonomous Research Report',
        sections: [
          { heading: 'Summary', body: `Task: ${task.prompt}\nPlaces: ${(collected.places || []).length}, Pages: ${(collected.webPages || []).length}, Repos: ${(collected.repos || []).length}.` },
        ],
      },
    };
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
        .map((f) => `- **${f.format.toUpperCase()}**: [${f.originalName}](${f.url})`)
        .join('\n')}`
    : '';

  const finalReply = `**Task Completed: ${synthesized.title || plan?.title}**\n\n${synthesized.chatSummary || ''}${fileLinksMd}`;

  if (task.sessionId) {
    await memory.addMessage(userId, task.sessionId, 'assistant', finalReply);
  }

  await db.collection('users').doc(userId).collection('notifications').add({
    type: 'agent_task_done',
    title: `Task Ready: ${synthesized.title || plan?.title}`,
    body: finalReply.slice(0, 300),
    taskId,
    sessionId: task.sessionId || null,
    read: false,
    createdAt: Date.now(),
  });

  await ref.update({
    status: 'done',
    title: synthesized.title || plan?.title,
    stepMessage: 'Completed — Excel & PDF saved to File Vault and posted to chat.',
    generatedFiles: generatedFiles.map((f) => ({ id: f.id, format: f.format, name: f.originalName, url: f.url })),
    finishedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  return { ok: true, taskId, generatedFiles };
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
    stepMessage: 'Planning multi-tool search & scraping...',
    updatedAt: new Date().toISOString(),
  });

  try {
    const plan = await planBeastSearch(task.prompt, task.mode);
    await ref.update({ stepMessage: 'Scraping local places, web contacts & repos...', updatedAt: new Date().toISOString() });
    const { collected } = await scrapeCollectedData(task.prompt, task.mode, plan);
    return await finalizeScrapedTask(userId, taskId, { plan, collected });
  } catch (err) {
    await ref.update({
      status: 'error',
      error: err.message,
      stepMessage: `Failed: ${err.message}`,
      updatedAt: new Date().toISOString(),
    });
    if (task.sessionId) {
      await memory.addMessage(
        userId,
        task.sessionId,
        'assistant',
        `Background task failed (${err.message}). Please retry or refine your query.`,
      ).catch(() => {});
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

async function listTasks(userId, limit = 20) {
  const snap = await taskCol(userId).orderBy('createdAt', 'desc').limit(limit).get().catch(() => taskCol(userId).limit(limit).get());
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

module.exports = {
  detectBeastTaskIntent,
  enqueueBeastTask,
  executeBeastTask,
  planBeastSearch,
  scrapeCollectedData,
  finalizeScrapedTask,
  taskCol,
  listTasks,
};
