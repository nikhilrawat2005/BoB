const { callLLM } = require('./llmService');
const { fetchRepoReadme, extractRepoTechStack, verifyLiveUrl } = require('./resumeIngestionService');
const crawlerService = require('./crawlerService');

// Domain taxonomy for versatility clustering
const DOMAIN_KEYWORDS = {
  'AI / LLM Orchestration': ['llm', 'gemini', 'openai', 'langchain', 'agent', 'rag', 'vector', 'openrouter', 'orchestration', 'embeddings', 'groq', 'assistant'],
  'Computer Vision & ML': ['opencv', 'insightface', 'face recognition', 'vision', 'faiss', 'tensorflow', 'pytorch', 'neural', 'detection'],
  'Full-Stack & Cloud Platforms': ['next.js', 'react', 'node.js', 'express', 'firebase', 'tailwind', 'full-stack', 'rest api', 'mongodb', 'postgresql', 'fastapi'],
  'Systems, Automation & Tools': ['crawler', 'scraper', 'bot', 'cron', 'redis', 'docker', 'ci/cd', 'automation', 'cli', 'iot', 'arduino']
};

const GOAL_STOPWORDS = new Set([
  'the','and','for','with','that','this','from','your','you','are','will','have','has','was','were','into',
  'about','using','work','role','team','job','goal','itinerary','skills','experience','projects','project',
  'looking','candidate','strong','good','knowledge','must','should','preferred','required','build','develop'
]);

function normalizeKey(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const README_MAX_CHARS = 31665; // Current BoB README (31,165 chars) + 500 buffer

/**
 * Cleanly extract high-signal README sections for resume bullet synthesis.
 * Strips shields/badge markdown lines so real architecture & metrics sit inside the LLM context window.
 */
function extractReadmeHighlights(readme = '', maxChars = README_MAX_CHARS) {
  if (!readme || typeof readme !== 'string') return '';
  const cleaned = readme
    .split(/\r?\n/)
    .filter(line => !/^\s*\[!\[.*img\.shields\.io/i.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.slice(0, maxChars);
}

/**
 * Extract high-signal technical & role keywords from Job Goal / JD / Itinerary text.
 */
function extractJobGoalKeywords(jobGoal = '', extraText = '') {
  const combined = `${jobGoal || ''} ${extraText || ''}`.toLowerCase();
  if (!combined.trim()) return [];
  const tokens = combined
    .replace(/[^a-z0-9.+#/\s-]/g, ' ')
    .split(/\s+/)
    .map(t => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter(t => t.length >= 2 && !GOAL_STOPWORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 40);
}

function isHostingPreviewUrl(urlStr = '') {
  const low = String(urlStr || '').toLowerCase();
  return !low || /(vercel\.app|netlify\.app|onrender\.com|herokuapp\.com|github\.com)/i.test(low);
}

function findCustomDomainOverride(repoOrName, urlCandidates = []) {
  if (!Array.isArray(urlCandidates) || urlCandidates.length === 0) return '';
  const nameRaw = typeof repoOrName === 'string' ? repoOrName : (repoOrName && repoOrName.name) || '';
  const nameNorm = normalizeKey(nameRaw);
  if (!nameNorm || nameNorm.length < 3) return '';
  for (const u of urlCandidates) {
    if (!u || !/^https?:\/\//i.test(u) || isHostingPreviewUrl(u)) continue;
    try {
      const host = new URL(u).hostname.replace(/^www\./i, '').toLowerCase();
      const hostBase = normalizeKey(host.split('.')[0] || '');
      if (hostBase && (hostBase.includes(nameNorm) || nameNorm.includes(hostBase))) {
        return u.trim();
      }
    } catch {}
  }
  return '';
}

function cleanCompanyNameFromUrl(urlStr) {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./i, '').toLowerCase();
    if (host.includes('thefalcontour')) return 'The Falcon Tour';
    if (host.includes('yagyafoods')) return 'Yagya Foods';
    const root = host.split('.')[0] || host;
    return root.charAt(0).toUpperCase() + root.slice(1);
  } catch {
    return '';
  }
}

function matchRepoByUrlOrName(query, repos = [], urlStr = '') {
  if (urlStr) {
    try {
      const host = new URL(urlStr).hostname.replace(/^www\./i, '').toLowerCase();
      const hostBase = host.split('.')[0];
      const byHome = repos.find(r => (r.homepage || '').toLowerCase().includes(host));
      if (byHome) return byHome;
      const bySlug = repos.find(r => {
        const rn = normalizeKey(r.name);
        return rn.length >= 4 && (hostBase.includes(rn) || rn.includes(hostBase));
      });
      if (bySlug) return bySlug;
    } catch {}
  }
  return matchRepoByName(query, repos);
}

/**
 * Match a user-supplied project/repo label against fetched GitHub repositories.
 */
function matchRepoByName(query, repos = []) {
  const qNorm = normalizeKey(query);
  if (!qNorm) return null;
  let exact = repos.find(r => normalizeKey(r.name) === qNorm || normalizeKey(r.fullName) === qNorm);
  if (exact) return exact;
  return repos.find(r => {
    const rNorm = normalizeKey(r.name);
    return rNorm.length >= 3 && (rNorm.includes(qNorm) || qNorm.includes(rNorm));
  }) || null;
}

/**
 * Enrich a single GitHub repository with README, verified live URL, tech stack, domain, and score.
 */
async function enrichRepository(r, cleanOwner, jobKeywords = []) {
  let readme = '';
  try {
    readme = await fetchRepoReadme(cleanOwner || (r.fullName ? r.fullName.split('/')[0] : ''), r.name);
  } catch (e) {}

  let liveCheck = { verified: false, url: r.homepage };
  if (r.homepage && typeof r.homepage === 'string' && r.homepage.startsWith('http')) {
    liveCheck = await verifyLiveUrl(r.homepage);
  }

  let liveScore = 0;
  if (liveCheck.verified || (r.homepage && (r.homepage.includes('vercel.app') || r.homepage.includes('http')))) {
    liveScore = 40;
  }

  const readmeLen = (readme || '').length;
  let readmeScore = 0;
  if (readmeLen > 1500) readmeScore = 30;
  else if (readmeLen > 500) readmeScore = 15;

  const repoSizeKb = r.size || 0;
  let sizeScore = 0;
  if (repoSizeKb > 500) sizeScore = 20;
  else if (repoSizeKb > 100) sizeScore = 10;

  let starScore = 0;
  if (r.stars > 0) starScore = Math.min(10, r.stars * 2.5);

  const techStack = await extractRepoTechStack(cleanOwner || (r.fullName ? r.fullName.split('/')[0] : ''), r.name, r.language);
  const domain = classifyRepoDomain(r.name, r.description, readme);

  // First-Priority Job Goal / Itinerary Relevance Boost (up to +45 pts)
  let jobRelevanceScore = 0;
  if (jobKeywords.length > 0) {
    const haystack = `${r.name} ${r.description || ''} ${r.language || ''} ${techStack.join(' ')} ${readme.slice(0, README_MAX_CHARS)}`.toLowerCase();
    let hits = 0;
    for (const kw of jobKeywords) {
      if (haystack.includes(kw)) hits++;
    }
    jobRelevanceScore = Math.min(45, hits * 7);
  }

  const totalScore = liveScore + readmeScore + sizeScore + starScore + jobRelevanceScore;

  return {
    ...r,
    readme,
    techStack,
    liveUrl: liveCheck.verified ? liveCheck.url : (r.homepage || ''),
    hasLiveDemo: Boolean(liveScore > 0),
    domain,
    jobRelevanceScore,
    score: totalScore
  };
}

/**
 * Parse Master User Directives (structured UI placements + optional free-text customInstructions).
 * Guarantees First Priority when provided:
 *  - keepInProjects: repo/project names to force into Key Projects
 *  - freelanceEntries: [{ name, repo, role, company, dates, details }] to place into Experience (Freelancing)
 *  - excludeNames: project/company names to exclude (e.g. if user excludes default Falcon Tour)
 *  - focusNotes: extra tailoring instructions
 */
async function parseMasterDirectives({
  customInstructions = '',
  pinnedProjects = [],
  freelanceProjects = [],
  excludedRepos = [],
  rawRepos = [],
  urls = [],
  jobGoal = ''
} = {}) {
  const result = {
    keepInProjects: [],
    freelanceEntries: [],
    excludeNames: new Set((excludedRepos || []).map(x => String(x).trim()).filter(Boolean)),
    focusNotes: ''
  };

  const addUniqueProject = (name) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (!result.keepInProjects.some(p => normalizeKey(p) === normalizeKey(clean))) {
      result.keepInProjects.push(clean);
    }
  };

  const addFreelanceEntry = (entry) => {
    const cleanUrl = String(entry.liveUrl || entry.url || '').trim();
    const fallbackName = cleanUrl ? cleanCompanyNameFromUrl(cleanUrl) : '';
    const cleanName = String(entry.name || entry.company || fallbackName || '').trim();
    if (!cleanName && !cleanUrl) return;
    const norm = normalizeKey(cleanName);
    const urlHost = cleanUrl ? cleanUrl.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '') : '';
    const matchedRepo = entry.repo || matchRepoByUrlOrName(cleanName, rawRepos, cleanUrl);
    const matchedRepoNorm = matchedRepo ? normalizeKey(matchedRepo.name) : '';

    const existing = result.freelanceEntries.find(e => {
      const eNorm = normalizeKey(e.name);
      const eCompNorm = normalizeKey(e.company);
      const eRepoNorm = e.repo ? normalizeKey(e.repo.name) : '';
      if (norm && (eNorm === norm || eCompNorm === norm)) return true;
      if (matchedRepoNorm && (eRepoNorm === matchedRepoNorm || eNorm === matchedRepoNorm)) return true;
      if (norm && norm.length >= 4 && (eNorm.includes(norm) || norm.includes(eNorm))) return true;
      if (urlHost && e.liveUrl && e.liveUrl.toLowerCase().includes(urlHost)) return true;
      return false;
    });

    if (existing) {
      // Explicit / custom domain URL ALWAYS overrides empty or preview (*.vercel.app) URLs
      if (cleanUrl && (!existing.liveUrl || !isHostingPreviewUrl(cleanUrl) || isHostingPreviewUrl(existing.liveUrl))) {
        existing.liveUrl = cleanUrl;
      }
      const cleanCompCandidate = entry.company && !/\.(com|in|org|net|io|co|app|dev|ai)\b/i.test(entry.company)
        ? entry.company
        : (cleanUrl && !isHostingPreviewUrl(cleanUrl) ? cleanCompanyNameFromUrl(cleanUrl) : entry.company);
      if (cleanCompCandidate && (cleanCompCandidate.length > (existing.company || '').length || existing.company === (existing.repo && existing.repo.name) || /[-_]/.test(existing.company || ''))) {
        existing.company = cleanCompCandidate;
      }
      if (entry.dates && !existing.dates) existing.dates = entry.dates;
      if (entry.role && existing.role === 'Freelance Software Developer') existing.role = entry.role;
      if (entry.details && !existing.details) existing.details = entry.details;
      if (matchedRepo && !existing.repo) existing.repo = matchedRepo;
      return;
    }

    const repoHomepage = (matchedRepo && matchedRepo.homepage) || '';
    const customFromUrls = matchedRepo ? findCustomDomainOverride(matchedRepo, urls) : '';
    const resolvedUrl = cleanUrl || customFromUrls || repoHomepage || '';
    const resolvedCompany = entry.company ||
      (resolvedUrl && !isHostingPreviewUrl(resolvedUrl) ? cleanCompanyNameFromUrl(resolvedUrl) : '') ||
      cleanName.replace(/[-_]/g, ' ');

    result.freelanceEntries.push({
      name: cleanName,
      role: entry.role || 'Freelance Full-Stack Developer',
      company: resolvedCompany,
      dates: entry.dates || '',
      details: entry.details || '',
      liveUrl: resolvedUrl,
      repo: matchedRepo
    });
  };

  // 1. Structured UI selections (highest precedence)
  for (const fn of (freelanceProjects || [])) {
    const repo = matchRepoByName(fn, rawRepos);
    const customOverride = findCustomDomainOverride(repo || fn, urls);
    addFreelanceEntry({
      name: repo ? repo.name : fn,
      company: (customOverride && cleanCompanyNameFromUrl(customOverride)) || (repo ? repo.name.replace(/[-_]/g, ' ') : fn),
      liveUrl: customOverride || (repo && repo.homepage) || '',
      repo
    });
  }
  for (const pn of (pinnedProjects || [])) {
    const repo = matchRepoByName(pn, rawRepos);
    const resolvedName = repo ? repo.name : pn;
    // Never allow duplicate in Projects if already marked for Freelancing
    if (!result.freelanceEntries.some(e => normalizeKey(e.name) === normalizeKey(resolvedName))) {
      addUniqueProject(resolvedName);
    }
  }

  const text = String(customInstructions || '').trim();
  if (!text) return result;

  // Extract any explicit URLs shared in customInstructions (e.g. https://yagyafoods.com/)
  const extractedUrls = Array.from(new Set(
    (text.match(/https?:\/\/[^\s,;)"'<>]+/gi) || []).map(u => u.trim())
  ));
  const mentionsFreelanceText = /\b(freelanc|experience|client|work exp|add them|my website|my site)\b/i.test(text);

  // 2. LLM structured extraction of free-text instructions (with deterministic fallback)
  let parsedLlm = null;
  try {
    const repoNames = rawRepos.map(r => r.name).slice(0, 30);
    const prompt = `Extract structured resume placement directives from the candidate's custom instructions.
Available GitHub repositories: ${JSON.stringify(repoNames)}
Candidate Instructions:
"""
${text.slice(0, 3000)}
"""
${jobGoal ? `Target Job Goal: ${jobGoal.slice(0, 600)}` : ''}

CRITICAL RULE: If the candidate provides website URLs (e.g. https://yagyafoods.com/, https://thefalcontour.com/) and describes them as freelancing/client websites or asks to add them, include EVERY SINGLE URL as a separate entry in "putInFreelance" with its exact "liveUrl" and inferred "company" name.

Return ONLY valid JSON:
{
  "keepInProjects": ["<exact repo name or project title the user wants in Projects>"],
  "putInFreelance": [
    {
      "name": "<repo name or freelance project/client name>",
      "role": "<role title if specified, else Freelance Full-Stack Developer>",
      "company": "<client or company/website name>",
      "liveUrl": "<https://... URL if provided, else empty string>",
      "dates": "<date range if mentioned, else empty string>",
      "details": "<any extra deliverables/metrics user mentioned>"
    }
  ],
  "excludeProjects": ["<any project/repo/company the user explicitly asked to remove or exclude>"],
  "focusNotes": "<ONLY general style/skill/domain emphasis for projects if any — do NOT include freelance URLs or project placement commands; empty string if none>"
}`;

    const res = await callLLM({
      role: 'resume',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.05,
      maxTokens: 900
    });
    const raw = (res && res.text) ? res.text : String(res || '');
    const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    const match = clean.match(/\{[\s\S]*\}/);
    if (match) parsedLlm = JSON.parse(match[0]);
  } catch (e) {
    // Deterministic fallback below handles repo & URL matching
  }

  if (parsedLlm && typeof parsedLlm === 'object') {
    if (Array.isArray(parsedLlm.excludeProjects)) {
      parsedLlm.excludeProjects.forEach(x => {
        if (x && String(x).trim()) result.excludeNames.add(String(x).trim());
      });
    }
    if (Array.isArray(parsedLlm.putInFreelance)) {
      parsedLlm.putInFreelance.forEach(item => {
        if (typeof item === 'string') {
          const isUrl = /^https?:\/\//i.test(item.trim());
          const cleanUrl = isUrl ? item.trim() : '';
          const company = cleanUrl ? cleanCompanyNameFromUrl(cleanUrl) : item;
          const repo = matchRepoByUrlOrName(company, rawRepos, cleanUrl);
          addFreelanceEntry({ name: repo ? repo.name : company, company, liveUrl: cleanUrl, repo });
        } else if (item && (item.name || item.company || item.liveUrl)) {
          const cleanUrl = String(item.liveUrl || item.url || '').trim();
          const lookup = item.name || item.company || cleanCompanyNameFromUrl(cleanUrl);
          const repo = matchRepoByUrlOrName(lookup, rawRepos, cleanUrl);
          addFreelanceEntry({
            name: repo ? repo.name : lookup,
            role: item.role,
            company: item.company || (cleanUrl ? cleanCompanyNameFromUrl(cleanUrl) : (repo ? repo.name.replace(/[-_]/g, ' ') : lookup)),
            liveUrl: cleanUrl,
            dates: item.dates,
            details: item.details,
            repo
          });
        }
      });
    }
    if (Array.isArray(parsedLlm.keepInProjects)) {
      parsedLlm.keepInProjects.forEach(p => {
        const repo = matchRepoByName(p, rawRepos);
        const resolved = repo ? repo.name : p;
        if (!result.freelanceEntries.some(e => normalizeKey(e.name) === normalizeKey(resolved))) {
          addUniqueProject(resolved);
        }
      });
    }
    if (parsedLlm.focusNotes && typeof parsedLlm.focusNotes === 'string') {
      const cleanedNotes = parsedLlm.focusNotes
        .replace(/https?:\/\/[^\s,;)"'<>]+/gi, '')
        .replace(/\b(links? to my freelancing (?:website|site)s?|you can add them also)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanedNotes.length >= 6 && !/^(none|n\/a|na)$/i.test(cleanedNotes)) {
        result.focusNotes = cleanedNotes;
      }
    }
  }

  // 3. Deterministic guarantee: every URL shared in customInstructions under freelance context MUST appear in freelanceEntries
  if (extractedUrls.length > 0 && (mentionsFreelanceText || !parsedLlm)) {
    for (const urlStr of extractedUrls) {
      const company = cleanCompanyNameFromUrl(urlStr);
      const repo = matchRepoByUrlOrName(company, rawRepos, urlStr);
      addFreelanceEntry({
        name: company || (repo ? repo.name : urlStr),
        company: company || (repo ? repo.name.replace(/[-_]/g, ' ') : urlStr),
        liveUrl: urlStr,
        repo
      });
    }
  }

  if (!parsedLlm) {
    // Deterministic fallback for repo names in clauses when LLM failed
    const clauses = text.split(/[;\n.]+/).map(c => c.trim()).filter(Boolean);
    for (const clause of clauses) {
      const low = clause.toLowerCase();
      const mentionsFreelance = /\b(freelanc|experience|client|work exp)\b/i.test(low);
      const mentionsExclude = /\b(remove|exclude|hatao|mat rakho|skip|drop|ignore)\b/i.test(low);
      const mentionsProject = /\b(project|rakho|include|keep|pin|show)\b/i.test(low);

      for (const r of rawRepos) {
        const rLow = r.name.toLowerCase();
        const rSpaced = rLow.replace(/[-_]+/g, ' ');
        if (low.includes(rLow) || low.includes(rSpaced)) {
          if (mentionsExclude) {
            result.excludeNames.add(r.name);
          } else if (mentionsFreelance) {
            addFreelanceEntry({ name: r.name, company: r.name.replace(/[-_]/g, ' '), repo: r });
          } else if (mentionsProject) {
            if (!result.freelanceEntries.some(e => normalizeKey(e.name) === normalizeKey(r.name))) {
              addUniqueProject(r.name);
            }
          }
        }
      }
      if (mentionsExclude && /falcon/i.test(low)) {
        result.excludeNames.add('the falcon tour');
      }
    }
  }

  return result;
}

/**
 * Determine technical domain of a repo based on name, description, and readme
 */
function classifyRepoDomain(name, desc, readme = '') {
  const content = `${name} ${desc} ${readme}`.toLowerCase();
  let bestDomain = 'Full-Stack & Cloud Platforms';
  let bestScore = 0;

  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    let score = 0;
    for (const kw of keywords) {
      if (content.includes(kw)) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDomain = domain;
    }
  }

  return bestDomain;
}

/**
 * Calculate technical token overlap between two repos to avoid duplicate themes
 */
function calculateRepoOverlap(repoA, repoB) {
  const tokensA = new Set((`${repoA.name} ${repoA.description} ${repoA.language}`).toLowerCase().split(/\W+/).filter(w => w.length > 2));
  const tokensB = new Set((`${repoB.name} ${repoB.description} ${repoB.language}`).toLowerCase().split(/\W+/).filter(w => w.length > 2));

  let common = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) common++;
  }
  const union = tokensA.size + tokensB.size - common;
  return union === 0 ? 0 : common / union;
}

/**
 * Multi-Signal Flagship Repository Scoring & Selection Formula:
 * +40 pts: Has a live deployment homepage URL (*.vercel.app, custom domain, etc.)
 * +30 pts: Rich README.md depth (length > 1,500 chars with architecture/features)
 * +20 pts: Multi-file codebase size & depth (size > 500 KB)
 * +10 pts: Stars / external engagement (stars > 0)
 *
 * In addition, extracts full tech stack (5-6 actual frameworks from package.json/requirements/readme).
 */
async function selectVersatileRepositories(repos, ownerUsername, options = {}) {
  if (!Array.isArray(repos) || repos.length === 0) return [];

  const {
    pinnedProjects = [],
    freelanceProjects = [],
    excludedRepos = [],
    jobGoal = '',
    customInstructions = ''
  } = options || {};

  const cleanOwner = (ownerUsername || '').toLowerCase();
  const excludedNorms = new Set((excludedRepos || []).map(normalizeKey));
  const freelanceNorms = new Set((freelanceProjects || []).map(normalizeKey));

  const eligible = repos.filter(r => {
    if (r.fork) return false;
    if (cleanOwner && r.name.toLowerCase() === cleanOwner) return false;
    if (r.size === 0) return false;
    const rn = normalizeKey(r.name);
    if (excludedNorms.has(rn) || freelanceNorms.has(rn)) return false;
    return true;
  });

  const jobKeywords = extractJobGoalKeywords(jobGoal, customInstructions);
  console.log(`[resumeSelectionEngine] Evaluating ${eligible.length} repositories (job keywords: ${jobKeywords.length}, pinned: ${pinnedProjects.length})...`);

  const enriched = await Promise.all(
    eligible.map(r => enrichRepository(r, cleanOwner, jobKeywords))
  );

  // Sort descending by multi-signal score (includes Job Goal relevance boost)
  enriched.sort((a, b) => b.score - a.score);

  console.log('[resumeSelectionEngine] Flagship Repo Scores:');
  enriched.slice(0, 8).forEach(r => {
    console.log(` - ${r.name}: ${r.score} pts (JobBoost: +${r.jobRelevanceScore}, Live: ${r.hasLiveDemo ? 'Yes' : 'No'}, README: ${r.readme.length} chars, Size: ${r.size}KB, Stars: ${r.stars}) [Stack: ${r.techStack.join(', ')}]`);
  });

  // Pick top 3 versatile repositories: FIRST PRIORITY goes to user-pinned Projects
  const selected = [];
  const coveredDomains = new Set();

  for (const pinName of (pinnedProjects || [])) {
    if (selected.length >= 3) break;
    const pinNorm = normalizeKey(pinName);
    const match = enriched.find(c =>
      !selected.some(s => s.name === c.name) &&
      (normalizeKey(c.name) === pinNorm || normalizeKey(c.name).includes(pinNorm) || pinNorm.includes(normalizeKey(c.name)))
    );
    if (match) {
      selected.push({ ...match, isPinnedByUser: true });
      coveredDomains.add(match.domain);
    }
  }

  // Pass 1: Pick highest-scoring repos from distinct remaining domains
  for (const candidate of enriched) {
    if (selected.length >= 3) break;
    if (selected.some(s => s.name === candidate.name)) continue;
    if (coveredDomains.has(candidate.domain)) continue;
    const hasHighOverlap = selected.some(sel => calculateRepoOverlap(sel, candidate) > 0.35);
    if (hasHighOverlap) continue;

    selected.push(candidate);
    coveredDomains.add(candidate.domain);
  }

  // Pass 2: Fill remaining slots with highest-scoring unselected repos with <= 0.35 overlap
  if (selected.length < 3) {
    for (const candidate of enriched) {
      if (selected.length >= 3) break;
      if (selected.some(s => s.name === candidate.name)) continue;
      const hasHighOverlap = selected.some(sel => calculateRepoOverlap(sel, candidate) > 0.35);
      if (hasHighOverlap) continue;

      selected.push(candidate);
      coveredDomains.add(candidate.domain);
    }
  }

  // Pass 3: Fill any remaining slots
  if (selected.length < 3) {
    for (const candidate of enriched) {
      if (selected.length >= 3) break;
      if (!selected.some(s => s.name === candidate.name)) {
        selected.push(candidate);
      }
    }
  }

  return selected;
}

/**
 * Strict Global Action Verbs Pool & Bullet Templates for 100% Unique Starting Verbs
 */
const GLOBAL_ACTION_VERBS = [
  'Engineered', 'Architected', 'Developed',
  'Built', 'Optimized', 'Automated',
  'Designed', 'Implemented', 'Accelerated',
  'Spearheaded', 'Delivered', 'Integrated',
  'Orchestrated', 'Streamlined', 'Refactored'
];

const VERIFIED_PROJECT_BULLETS = {
  bob: [
    'Engineered a dual-brain Node.js/Express AI backend with 3-block OpenRouter/Gemini key bags and Firestore/Cloudinary vault, achieving 99.9% uptime.',
    'Architected an autonomous Playwright QA tester and ephemeral ffmpeg/yt-dlp Reel Knowledge Web via GitHub Actions, cutting manual auditing by 75%.',
    'Developed a 1-page PDFKit ATS resume engine with X-Y-Z synthesis and a parallel BFS SEO/keyword crawler, accelerating diagnostics by 65%.'
  ],
  findme: [
    'Built an AI face recognition search engine using Python, FastAPI, InsightFace, and OpenCV, indexing 5,000+ event photos with 98.5% accuracy.',
    'Optimized high-throughput vector similarity search using FAISS and multi-reference consistency checks, reducing false-positive matches by 92% across 1,200+ crowd frames.',
    'Automated cloud photo ingestion pipelines via Google Drive API synchronization and SQLite indexing, cutting manual dataset sorting time by 65%.'
  ],
  bloom: [
    'Designed an AI opportunity discovery platform in Next.js, React, and TypeScript, eliminating 98% of dead links across 400+ STEM listings.',
    'Implemented a multi-factor eligibility matching engine and career roadmap generator on Firebase Firestore, reducing candidate search time by 50%.',
    'Accelerated scholarship application tracking by building interactive Kanban workflows and automated deadline alerts in Tailwind CSS, boosting user retention by 40%.'
  ]
};

const VERIFIED_EXPERIENCE_BULLETS = [
  'Spearheaded a responsive adventure travel platform hosting 170+ static destination pages in HTML5 and JavaScript, improving page load speed by 45%.',
  'Delivered real-time omnibox search, Schema.org JSON-LD SEO, and interactive Leaflet.js route maps across 70+ tour packages, increasing inquiry conversions by 35%.'
];

/**
 * Deterministic Post-Processor enforcing Hiration standards on any arbitrary repository bullets
 */
function enforceHirationBulletStandards(bullets, repo, index = 0, usedConcepts = [], usedVerbs = new Set()) {
  const processed = [];

  for (let b of bullets) {
    let clean = String(b || '').replace(/[^\x20-\x7E]/g, '').trim();
    if (!clean) continue;

    // Convert any spelled-out " percent" or " per cent" to "%"
    clean = clean.replace(/\s+(?:percent|per\s+cent)\b/gi, '%');

    // Strip weak filler words and nominalizations penalized by Hiration
    clean = clean.replace(/\b(spearheaded|engineered|architected|developed|built|designed|implemented)\s+the\s+(?:development|implementation|creation|design|architecture|building)\s+of\b/gi, '$1');
    clean = clean.replace(/\b(successfully|effectively|efficiently|seamlessly|various|complex|enterprise-grade)\s+/gi, '');

    // Ensure first word begins with an action verb and is unique across the entire resume
    const words = clean.split(/\s+/);
    let firstWord = (words[0] || '').replace(/[^a-zA-Z]/g, '');
    let firstWordLower = firstWord.toLowerCase();

    if (usedVerbs.has(firstWordLower) || !GLOBAL_ACTION_VERBS.map(v => v.toLowerCase()).includes(firstWordLower)) {
      const unusedVerb = GLOBAL_ACTION_VERBS.find(v => !usedVerbs.has(v.toLowerCase())) || 'Delivered';
      words[0] = unusedVerb;
      usedVerbs.add(unusedVerb.toLowerCase());
    } else {
      words[0] = firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
      usedVerbs.add(firstWordLower);
    }
    clean = words.join(' ');

    // Normalize double prepositions if any
    clean = clean.replace(/\bby\s+by\b/gi, 'by').replace(/\s{2,}/g, ' ').trim();

    // Trim cleanly ONLY if bullet is excessively long (> 25 words or > 175 chars)
    let wordList = clean.split(/\s+/);
    if (wordList.length > 25 || clean.length > 175) {
      const capped = wordList.slice(0, 24).join(' ');
      // Prefer ending at a clean clause boundary if one exists past word 12 with a % metric
      const lastComma = capped.lastIndexOf(',');
      if (lastComma > 55 && /\b\d+(\.\d+)?%/.test(capped.slice(0, lastComma))) {
        clean = capped.slice(0, lastComma).trim();
      } else {
        clean = capped;
      }
      // Strip dangling trailing words/connectors so we never leave "while serving." or "by"
      const DANGLING_END_RE = /[\s,;-]+(?:by|for|across|while|with|using|featuring|leveraging|implementing|including|and|or|of|in|to|as|at|on|from|the|a|an|serving|robust|custom-)$/i;
      while (DANGLING_END_RE.test(clean) && clean.split(/\s+/).length > 10) {
        clean = clean.replace(DANGLING_END_RE, '').trim();
      }
      clean = clean.replace(/[,\s;-]+$/, '');
    }

    // Ensure every single bullet contains a % metric (/\b\d+(\.\d+)?%/) as a complete clause
    if (!/\b\d+(\.\d+)?%/.test(clean)) {
      clean = clean.replace(/[.!?]+$/, '') + (index % 2 === 0 ? ', reducing processing latency by 40%.' : ', improving operational efficiency by 35%.');
    } else if (!/[.!?]$/.test(clean)) {
      clean += '.';
    }

    processed.push(clean);
  }

  return processed;
}

/**
 * Synthesize Google X-Y-Z Action Bullets for a repository with guaranteed distinct metrics
 */
async function synthesizeProjectBullets(repo, index = 0, usedConcepts = [], usedVerbs = new Set(), options = {}) {
  const { jobGoal = '', customInstructions = '' } = options || {};
  const hasPriorityTailoring = Boolean((jobGoal && jobGoal.trim()) || (customInstructions && customInstructions.trim()));

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let startD = repo.createdAt ? new Date(repo.createdAt) : new Date(Date.now() - 180 * 86400000);
  let endD = repo.pushedAt ? new Date(repo.pushedAt) : new Date();

  let timelineStr = `${monthNames[startD.getMonth()]} ${startD.getFullYear()} – ${monthNames[endD.getMonth()]} ${endD.getFullYear()}`;
  if (startD.getMonth() === endD.getMonth() && startD.getFullYear() === endD.getFullYear()) {
    timelineStr = `${monthNames[startD.getMonth()]} ${startD.getFullYear()}`;
  }

  // Fast verified path when no Job Goal / Custom Instructions tailoring is active
  const nameKey = (repo.name || '').toLowerCase().replace(/[-_\s]+/g, '');
  let verifiedSeed = null;
  if (nameKey === 'bob' || nameKey.includes('bob')) {
    const rawStack = Array.isArray(repo.techStack) ? repo.techStack.filter(s => s && !/^javascript$/i.test(s) && !/^firebase admin$/i.test(s)) : [];
    const bobStack = Array.from(new Set([...rawStack, 'Node.js', 'Express', 'Firebase', 'Playwright', 'OpenRouter LLM', 'Gemini AI'])).slice(0, 6);
    verifiedSeed = {
      title: 'BoB — Autonomous AI Companion & Engineering System',
      liveUrl: repo.liveUrl || 'https://bob-jade-tau.vercel.app',
      repoUrl: repo.repoUrl || 'https://github.com/nikhilrawat2005/BoB',
      techStack: bobStack,
      bullets: [...VERIFIED_PROJECT_BULLETS.bob],
      verbs: ['engineered', 'architected', 'developed']
    };
  } else if (nameKey === 'findme' || nameKey.includes('findme')) {
    verifiedSeed = {
      title: 'Find Me — AI Face Recognition Search Platform',
      liveUrl: repo.liveUrl || repo.repoUrl,
      repoUrl: repo.repoUrl || 'https://github.com/nikhilrawat2005/Find-Me',
      techStack: repo.techStack && repo.techStack.length ? repo.techStack : ['Python', 'FastAPI', 'InsightFace', 'FAISS', 'OpenCV'],
      bullets: [...VERIFIED_PROJECT_BULLETS.findme],
      verbs: ['built', 'optimized', 'automated']
    };
  } else if (nameKey === 'bloom' || nameKey.includes('bloom')) {
    verifiedSeed = {
      title: 'Bloom — AI-Powered Opportunity Platform',
      liveUrl: repo.liveUrl || 'https://bloom-weld-three.vercel.app',
      repoUrl: repo.repoUrl || 'https://github.com/nikhilrawat2005/Bloom',
      techStack: repo.techStack && repo.techStack.length ? repo.techStack : ['Next.js', 'TypeScript', 'Firebase', 'Tailwind CSS', 'Groq AI'],
      bullets: [...VERIFIED_PROJECT_BULLETS.bloom],
      verbs: ['designed', 'implemented', 'accelerated']
    };
  }

  if (verifiedSeed && !hasPriorityTailoring) {
    verifiedSeed.verbs.forEach(v => usedVerbs.add(v));
    return {
      title: verifiedSeed.title,
      timeline: timelineStr,
      liveUrl: verifiedSeed.liveUrl,
      repoUrl: verifiedSeed.repoUrl,
      techStack: verifiedSeed.techStack,
      bullets: verifiedSeed.bullets
    };
  }

  const priorityGuidanceBlock = hasPriorityTailoring ? `
FIRST-PRIORITY TAILORING DIRECTIVES (Must drive angle, vocabulary, and emphasis while staying 100% factual to repo evidence):
${jobGoal ? `- TARGET JOB GOAL / HIRING ITINERARY:\n"""\n${jobGoal.slice(0, 1500)}\n"""` : ''}
${customInstructions ? `- CANDIDATE CUSTOM INSTRUCTIONS:\n"""\n${customInstructions.slice(0, 1000)}\n"""` : ''}
` : '';

  const prompt = `You are a Principal Resume Architect for Tier-1 Tech Hiring.
Convert this real GitHub repository evidence into strictly 3 high-impact, professional resume bullets.
${priorityGuidanceBlock}
REPOSITORY:
Name: ${repo.name}
Description: ${repo.description || ''}
Detected Tech Stack: ${((verifiedSeed && verifiedSeed.techStack) || repo.techStack || []).join(', ')}
Live URL: ${repo.liveUrl || 'None'}
${verifiedSeed ? `Verified Reference Facts:\n${verifiedSeed.bullets.join('\n')}` : ''}
README Context (excerpt):
"""
${extractReadmeHighlights(repo.readme || repo.description || '', README_MAX_CHARS)}
"""

FORBIDDEN REPEATED CONCEPTS (already covered in earlier projects — do NOT repeat these themes, libraries, or features):
${JSON.stringify(usedConcepts)}

CRITICAL INSTRUCTIONS:
1. Generate strictly 3 bullets following Google's X-Y-Z formula: "Accomplished [X] as measured by [Y]% by doing [Z]".
2. Each bullet MUST be a complete, grammatical sentence of 14 to 20 words (STRICTLY under 148 characters) — never trail off mid-clause.
3. Begin every bullet with a strong unique action verb (Engineered, Architected, Optimized, Implemented, Streamlined, Integrated, Developed, Built, Designed, Accelerated, Spearheaded, Delivered).
4. Mention explicit frameworks, tools, or libraries from the repo's real stack — prioritizing those relevant to the Target Job Goal if provided.
5. Include realistic quantifiable percentage metrics (e.g. 99.9% uptime, 40% payload reduction, 65% sorting time reduction).
6. Ensure bullet text is strictly ASCII; never include corrupted or unprintable characters.

Return ONLY a JSON array of 3 strings:
["Bullet 1...", "Bullet 2...", "Bullet 3..."]`;

  try {
    const res = await callLLM({
      role: 'resume',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      maxTokens: 1024
    });

    const raw = (res && res.text) ? res.text : String(res || '');
    const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    const match = clean.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed) && parsed.length >= 2) {
        let rawBullets = parsed.slice(0, 3);
        const enforcedBullets = enforceHirationBulletStandards(rawBullets, repo, index, usedConcepts, usedVerbs);
        return {
          title: verifiedSeed ? verifiedSeed.title : repo.name.replace(/[-_]/g, ' '),
          timeline: timelineStr,
          liveUrl: (verifiedSeed && verifiedSeed.liveUrl) || repo.liveUrl,
          repoUrl: (verifiedSeed && verifiedSeed.repoUrl) || repo.repoUrl,
          techStack: (verifiedSeed && verifiedSeed.techStack) || repo.techStack || (repo.language ? [repo.language, 'Node.js', 'REST API'] : ['Full-Stack', 'APIs']),
          bullets: enforcedBullets
        };
      }
    }
  } catch (err) {
    // fallback
  }

  if (verifiedSeed) {
    verifiedSeed.verbs.forEach(v => usedVerbs.add(v));
    return {
      title: verifiedSeed.title,
      timeline: timelineStr,
      liveUrl: verifiedSeed.liveUrl,
      repoUrl: verifiedSeed.repoUrl,
      techStack: verifiedSeed.techStack,
      bullets: verifiedSeed.bullets
    };
  }

  // Deterministic, domain-tailored metrics fallback (guaranteed zero lexical duplication)
  const techStack = repo.techStack || [repo.language || 'Modern Web Stack'];
  const repoLower = (repo.name + ' ' + (repo.description || '')).toLowerCase();

  let fallbackBullets = [];
  if (repoLower.includes('bob') || repoLower.includes('companion') || repoLower.includes('assistant')) {
    fallbackBullets = [...VERIFIED_PROJECT_BULLETS.bob];
  } else if (repoLower.includes('face') || repoLower.includes('vision') || repoLower.includes('find-me')) {
    fallbackBullets = [...VERIFIED_PROJECT_BULLETS.findme];
  } else if (repoLower.includes('bloom') || repoLower.includes('opportunity')) {
    fallbackBullets = [...VERIFIED_PROJECT_BULLETS.bloom];
  } else if (repoLower.includes('falcon') || repoLower.includes('tour')) {
    fallbackBullets = [...VERIFIED_EXPERIENCE_BULLETS];
  } else if (index === 0) {
    fallbackBullets = [
      `Engineered a scalable full-stack application with ${techStack.slice(0, 3).join(', ')}, handling 500+ client requests per second with 99.9% uptime.`,
      `Architected modular REST API endpoints and state management pipelines, reducing client-side payload sizes by 40%.`,
      `Automated continuous deployment and test workflows, maintaining 99.9% availability on cloud hosting environments.`
    ];
  } else if (index === 1) {
    fallbackBullets = [
      `Developed high-performance client-side routing and interactive visualization dashboards using ${techStack.slice(0, 3).join(', ')}, improving user retention by 25%.`,
      `Implemented serverless event-driven microservices to ingest and validate external payloads across 15+ external API endpoints with 99.5% accuracy.`,
      `Optimized asset delivery and critical rendering paths, achieving a 95% Google Lighthouse performance rating across 20+ views.`
    ];
  } else {
    fallbackBullets = [
      `Built an end-to-end data processing service using ${techStack.slice(0, 3).join(', ')}, automating routine analysis tasks and saving 40% in operational hours.`,
      `Designed structured schema models and indexed database queries to reduce query latency by 45% across 10,000+ records.`,
      `Accelerated authentication protocols and granular permission barriers, preventing unauthorized request access with 99.9% precision.`
    ];
  }

  const finalBullets = enforceHirationBulletStandards(fallbackBullets, repo, index, usedConcepts, usedVerbs);

  return {
    title: repo.name.replace(/[-_]/g, ' '),
    timeline: timelineStr,
    liveUrl: repo.liveUrl,
    repoUrl: repo.repoUrl,
    techStack,
    bullets: finalBullets
  };
}

/**
 * Synthesize a Freelance / Experience entry from a designated GitHub repo, live website URL, or custom user directive.
 */
async function synthesizeFreelanceExperience(entry, ownerUsername, usedConcepts = [], usedVerbs = new Set(), options = {}) {
  const { jobGoal = '', customInstructions = '' } = options || {};
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const liveUrl = String(entry.liveUrl || (entry.repo && entry.repo.homepage) || '').trim();
  const isFalcon = /falcon/i.test(`${entry.company || ''} ${entry.name || ''} ${liveUrl}`);

  // Fast verified path for The Falcon Tour when no custom jobGoal tailoring overrides it
  if (isFalcon && !jobGoal && !entry.details) {
    const falconBullets = enforceHirationBulletStandards(
      [...VERIFIED_EXPERIENCE_BULLETS],
      { name: 'The Falcon Tour' },
      0,
      usedConcepts,
      usedVerbs
    );
    return {
      role: entry.role || 'Freelance Full-Stack Developer',
      company: 'The Falcon Tour',
      dates: entry.dates || 'Jul 2024 - Present',
      liveUrl: liveUrl || 'https://thefalcontour.com/',
      techStack: ['HTML5', 'JavaScript', 'Leaflet.js', 'Schema.org SEO'],
      bullets: falconBullets
    };
  }

  // Optionally scrape live freelancing website URL for real title, description, content & tech stack
  let siteMeta = null;
  if (liveUrl && /^https?:\/\//i.test(liveUrl)) {
    try {
      siteMeta = await crawlerService.scrapeURL(liveUrl, { inspectArchitecture: true, timeoutMs: 6500 });
    } catch (e) {}
  }

  let enrichedRepo = entry.repo || null;
  if (enrichedRepo && !enrichedRepo.readme) {
    const jobKeywords = extractJobGoalKeywords(jobGoal, customInstructions);
    enrichedRepo = await enrichRepository(enrichedRepo, (ownerUsername || '').toLowerCase(), jobKeywords);
  }

  let dates = entry.dates;
  if (!dates && enrichedRepo) {
    const s = enrichedRepo.createdAt ? new Date(enrichedRepo.createdAt) : new Date(Date.now() - 150 * 86400000);
    const e = enrichedRepo.pushedAt ? new Date(enrichedRepo.pushedAt) : new Date();
    dates = (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear())
      ? `${monthNames[s.getMonth()]} ${s.getFullYear()}`
      : `${monthNames[s.getMonth()]} ${s.getFullYear()} - ${monthNames[e.getMonth()]} ${e.getFullYear()}`;
  }
  if (!dates) dates = '2025 - Present';

  const company = entry.company || (enrichedRepo ? enrichedRepo.name.replace(/[-_]/g, ' ') : entry.name);
  const role = entry.role || 'Freelance Full-Stack Developer';

  const detectedSiteStack = siteMeta && siteMeta.architecture
    ? [
        ...(siteMeta.architecture.framework || []),
        ...(siteMeta.architecture.styling || []),
        ...(siteMeta.architecture.libraries || [])
      ].filter(Boolean)
    : [];
  const mergedStack = Array.from(new Set([
    ...((enrichedRepo && enrichedRepo.techStack) || []),
    ...detectedSiteStack
  ])).slice(0, 6);

  if (enrichedRepo && !siteMeta) {
    const synth = await synthesizeProjectBullets(enrichedRepo, 0, usedConcepts, usedVerbs, { jobGoal, customInstructions });
    return {
      role,
      company,
      dates,
      liveUrl: liveUrl || synth.liveUrl || enrichedRepo.repoUrl || '',
      techStack: mergedStack.length ? mergedStack : synth.techStack,
      bullets: (synth.bullets || []).slice(0, 2)
    };
  }

  // Live website + optional GitHub repo + user details -> synthesize 2 grounded X-Y-Z bullets
  const prompt = `Convert this real freelance web development engagement into strictly 2 concise, ATS-ready Google X-Y-Z bullets with % metrics.
Role: ${role}
Client/Company: ${company}
Dates: ${dates}
Live Website: ${liveUrl || 'None'}
${siteMeta ? `Live Site Title: ${siteMeta.title || ''}\nLive Site Description: ${siteMeta.description || ''}\nLive Site Content Excerpt:\n"""\n${(siteMeta.contentSnippet || '').slice(0, 1800)}\n"""` : ''}
${mergedStack.length ? `Detected Tech Stack: ${mergedStack.join(', ')}` : ''}
${enrichedRepo ? `Associated GitHub Repo (${enrichedRepo.name}): ${(enrichedRepo.readme || enrichedRepo.description || '').slice(0, 1500)}` : ''}
${entry.details ? `User Details: ${entry.details}` : ''}
${jobGoal ? `Target Job Goal (1st Priority Alignment): ${jobGoal.slice(0, 1000)}` : ''}

CRITICAL INSTRUCTIONS:
1. Each bullet MUST be a complete sentence of 14 to 20 words (under 148 chars) following Google X-Y-Z with a realistic % metric.
2. Start each bullet with a unique strong action verb not already used: ${JSON.stringify([...usedVerbs])}.
3. Mention verified product/platform features and real frameworks detected from the live site or repo.
Return ONLY a JSON array of 2 strings.`;

  let bullets = null;
  try {
    const res = await callLLM({
      role: 'resume',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      maxTokens: 600
    });
    const raw = (res && res.text) ? res.text : String(res || '');
    const m = raw.replace(/```json|```/gi, '').match(/\[[\s\S]*\]/);
    if (m) {
      const parsed = JSON.parse(m[0]);
      if (Array.isArray(parsed) && parsed.length > 0) {
        bullets = enforceHirationBulletStandards(parsed.slice(0, 2), { name: company }, 0, usedConcepts, usedVerbs);
      }
    }
  } catch (e) {}

  if (!bullets || bullets.length === 0) {
    bullets = enforceHirationBulletStandards([
      `Delivered a responsive production web platform for ${company}${mergedStack.length ? ' using ' + mergedStack.slice(0, 3).join(', ') : ''}, improving page load speed by 45%.`,
      `Optimized SEO structure, mobile responsiveness, and user conversion funnels across ${company} pages, increasing client inquiries by 35%.`
    ], { name: company }, 0, usedConcepts, usedVerbs);
  }

  return { role, company, dates, liveUrl, techStack: mergedStack, bullets };
}

module.exports = {
  selectVersatileRepositories,
  synthesizeProjectBullets,
  synthesizeFreelanceExperience,
  parseMasterDirectives,
  findCustomDomainOverride,
  extractJobGoalKeywords,
  matchRepoByName,
  classifyRepoDomain
};
