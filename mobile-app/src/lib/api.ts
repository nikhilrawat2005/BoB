import { getAuth } from 'firebase/auth';
import { BACKEND_URL } from './constants';

const REQUEST_TIMEOUT_MS = 30000;

async function parseSafeResponseBody(res: Response): Promise<any> {
  if (res.status === 204) return {};
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// Central authedFetch attached with fresh Firebase ID Token
export async function authedFetch(path: string, options: RequestInit = {}) {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('You are not logged in. Please sign in to continue.');

  const token = await user.getIdToken();

  const res = await fetchWithTimeout(`${BACKEND_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  const body = await parseSafeResponseBody(res);
  if (!res.ok) {
    const fallbackMsg =
      typeof body?.raw === 'string' && body.raw.trim()
        ? body.raw.trim().slice(0, 200)
        : `Request failed (${res.status})`;
    throw new Error(body?.error || body?.message || fallbackMsg);
  }
  return body;
}

/**
 * Shared multipart/form-data request helper with Firebase Bearer auth.
 * Leaves Content-Type unset so React Native sets the multipart boundary automatically.
 */
export async function authedMultipartFetch(path: string, formData: FormData, method: 'POST' | 'PUT' = 'POST') {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('You are not logged in. Please sign in to continue.');

  const token = await user.getIdToken();
  const res = await fetchWithTimeout(`${BACKEND_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const body = await parseSafeResponseBody(res);
  if (!res.ok) {
    const fallbackMsg =
      typeof body?.raw === 'string' && body.raw.trim()
        ? body.raw.trim().slice(0, 200)
        : `Upload failed (${res.status})`;
    throw new Error(body?.error || body?.message || fallbackMsg);
  }
  return body;
}

// ─────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────
export type Session = {
  id: string;
  title?: string;
  type?: string;
  updatedAt?: number;
  createdAt?: number;
};

export type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string | number;
  createdAt?: number;
  sender?: string;
};

export type MemoryFact = {
  id: string;
  text: string;
  category?: string;
  sourceTitle?: string;
  sourceType?: string;
  createdAt?: number;
  updatedAt?: number;
};

export type HackathonItem = {
  id: string;
  title: string;
  status: string;
  statusColor?: string;
  tracking?: boolean;
  participating?: boolean;
  pastParticipation?: boolean;
  endDate?: string;
  source?: string;
  link?: string;
  description?: string;
  prize?: string;
  mode?: string;
  rules?: string[];
};

export type DiscoveredHackathon = {
  id: string;
  title: string;
  platform: 'devpost' | 'unstop' | 'devfolio';
  link: string;
  summary: string;
  whatToBuild?: string;
  prize?: string;
  prizeBasis?: string;
  hasCertificates?: boolean;
  certificatesInfo?: string;
  fee?: string;
  mode?: string;
  location?: string;
  seatsStatus?: string;
  tags?: string[];
  teamSize?: string;
  eligibility?: string;
  registrationDeadline?: number | null;
  startDate?: number | null;
  endDate?: number | null;
  discoveredAt?: number;
  status: 'new' | 'saved' | 'dismissed';
  savedHackathonId?: string | null;
};

export type DiscoveryMeta = {
  enabled?: boolean;
  lastRunAt?: number;
  nextRunAt?: number;
  seenLinks?: string[];
};

export type StalkerProfile = {
  id: string;
  name: string;
  status: string;
  link?: string;
  headline?: string;
  profileData?: {
    summary?: string[];
    headline?: string;
    tech?: string[];
    experience?: any[];
    links?: string[];
  };
};

export type RoutineItem = {
  id: string;
  title: string;
  workspace: string;
  active: boolean;
  intervalHours?: number;
  nextRunAt?: number;
  lastRunAt?: number;
  prompt?: string;
};

export type FileRecord = {
  id: string;
  filename: string;
  originalName?: string;
  sizeBytes?: number;
  url?: string;
  mime?: string;
  textExtracted?: boolean;
  extractedText?: string;
  createdAt?: number;
};

export type KeyItem = {
  index: number;
  keySuffix: string;
  status: 'active' | 'exhausted' | 'rate_limited';
  tokensUsed?: number;
  tokensLimit?: number;
};

export type GeminiKeyItem = {
  index: number;
  keySuffix: string;
  status: 'active' | 'rate_limited' | 'exhausted';
  requestsToday?: number;
  dailyLimit?: number;
  lastUsedAt?: number | null;
  lastError?: string | null;
};

export type QueueKeyItem = {
  keyId: string;
  last4: string;
  status: 'active' | 'cooldown' | 'exhausted';
  tokensUsed?: number;
  lastBalance?: number;
  cooldownUntil?: number;
};

export type KeyBagData = {
  name: string;
  totalKeys: number;
  activeCount: number;
  queueACount: number;
  queueBCount: number;
  queueA: QueueKeyItem[];
  queueB: QueueKeyItem[];
  keys?: any[];
};

export type KeysHealthResponse = {
  keys: KeyItem[];
  activeCount: number;
  exhaustedCount: number;
  bobBag?: KeyBagData;
  builderBag?: KeyBagData;
  geminiBag?: {
    name?: string;
    keys: GeminiKeyItem[];
    totalKeys: number;
    activeCount: number;
    rateLimitedCount: number;
    exhaustedCount: number;
    totalRequestsToday: number;
    dailyCapacity: number;
    queueACount?: number;
    queueBCount?: number;
  };
  openRouter?: {
    keys: KeyItem[];
    activeCount: number;
    exhaustedCount: number;
    totalKeys: number;
    maxTokensPerKey?: number;
  };
  gemini?: {
    keys: GeminiKeyItem[];
    totalKeys: number;
    activeCount: number;
    rateLimitedCount: number;
    exhaustedCount: number;
    totalRequestsToday: number;
    dailyCapacity: number;
  };
};

export type SeoIssue = {
  category: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  text: string;
  fix?: string;
  keyword?: string;
};

export type SeoSignals = {
  ttfbMs?: number;
  loadMs?: number;
  htmlBytes?: number;
  title?: string;
  metaDescription?: string;
  canonical?: string;
  ogTitle?: string;
  ogImage?: string;
  noindex?: boolean;
  viewport?: string;
  lang?: string;
  hasFavicon?: boolean;
  h1Count?: number;
  h1Texts?: string[];
  h2Count?: number;
  h3Count?: number;
  headingSkipped?: boolean;
  scriptSrcCount?: number;
  blockingScripts?: number;
  cssLinkCount?: number;
  imgCount?: number;
  lazyImages?: number;
  altCoverage?: number;
  imageFormats?: { webp?: number; avif?: number; svg?: number; png?: number; jpg?: number; other?: number };
  nextGenCoverage?: number;
  missingDimensionsCount?: number;
  h1TypoFound?: boolean;
  h1TypoText?: string;
  isOgImageSmallOrLogo?: boolean;
  faqOpportunity?: boolean;
  reviewOpportunity?: boolean;
  hsts?: string | boolean;
  csp?: string | boolean;
  xFrame?: string;
  permissionsPolicy?: boolean;
  http3Supported?: boolean;
  semanticCount?: number;
  semanticTags?: string[];
  hreflangCount?: number;
  hasSchema?: boolean;
  schemaTypes?: string[];
  twitterCard?: string;
  totalDomNodes?: number;
  maxDomDepth?: number;
  domBloated?: boolean;
  readability?: string;
  avgWordsPerSentence?: number;
  wordCount?: number;
  sitemapUrls?: number;
  sitemapLastmod?: number;
  robotsExists?: boolean;
  sitemapFound?: boolean;
  perfScore?: number;
  lcp?: number | string;
  fcp?: number | string;
  cls?: number | string;
  tbt?: number | string;
  pageSpeedFetched?: boolean;
};

export type SeoCrawledPage = {
  url: string;
  path?: string;
  title?: string;
  h1?: string;
  metaDesc?: string;
  wordCount?: number;
  status?: number;
  incomingLinks?: number;
  isOrphan?: boolean;
  hasCanonical?: boolean;
  blockingScripts?: number;
  semanticCount?: number;
};

export type SeoRecommendation = {
  priority: string;
  issue: string;
  fix: string;
};

export type SeoSite = {
  id: string;
  url: string;
  domain: string;
  createdAt: number;
  updatedAt?: number;
  lastScore?: number | null;
  auditedAt?: number;
  chatSessionId?: string | null;
  audit?: {
    score: number;
    breakdown: { technical: number; onpage: number; content: number; links: number };
    issues: SeoIssue[];
    signals: SeoSignals;
    summary?: string;
    recommendations?: SeoRecommendation[];
    pageSpeed?: {
      perfScore?: number;
      lcp?: number;
      fcp?: number;
      cls?: number;
      tbt?: number;
      fetched?: boolean;
      strategy?: string;
    };
    aiActionPlan?: {
      text: string;
      generatedAt?: number;
      model?: string;
    };
    auditedAt?: number;
    pagesFound?: number;
    keywordChecks?: { keyword: string; found: boolean }[];
  };
  crawledPages?: SeoCrawledPage[];
  broken?: { url: string; status: number; from: string }[];
  history?: { score: number; date: number }[];
  actionPlan?: string;
  keywords?: string[];
  reAuditEnabled?: boolean;
  reAuditIntervalHours?: number;
};

// ─────────────────────────────────────────────────────────
// CHAT & SESSIONS
// ─────────────────────────────────────────────────────────

// Session types that live in their own isolated workspace screens and must
// never leak into the main chat list. Mirrors the web app's renderSessions().
const ISOLATED_SESSION_TYPES = ['hackathon', 'stalker', 'seo'];

// Legacy sessions predate the `type` field, so titles are also checked for the
// workspace emoji prefixes the web app uses (hackathons, stalker, seo).
const ISOLATED_TITLE_PREFIXES = ['🏆', '🕵️', '🔎', '🔍'];

/**
 * True when a session belongs to an isolated workspace (Hackathons, Stalker, SEO)
 * rather than the main Bob / Builder chat list.
 */
export function isIsolatedSession(s: Session): boolean {
  if (s.type && ISOLATED_SESSION_TYPES.includes(s.type)) return true;
  const title = (s.title || '').trimStart();
  return ISOLATED_TITLE_PREFIXES.some((prefix) => Boolean(prefix) && title.startsWith(prefix));
}

/**
 * Returns ONLY pure Bob chats / Builder projects, newest first.
 * Hackathon and Stalker sessions are stripped out here so every caller
 * gets an already-isolated list.
 */
export async function listSessions(persona: 'bob' | 'builder' = 'bob'): Promise<Session[]> {
  const url = persona === 'builder' ? '/api/builder/sessions' : '/api/sessions';
  const data = await authedFetch(url);
  const sessions: Session[] = data.sessions || [];
  return sessions
    .filter((s) => !isIsolatedSession(s))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * The inverse of listSessions: only sessions belonging to one isolated
 * workspace type. Used by the Hackathons / Stalker screens when they
 * need the chat threads attached to a workspace.
 */
export async function listIsolatedSessions(
  type: 'hackathon' | 'stalker'
): Promise<Session[]> {
  const data = await authedFetch('/api/sessions');
  const sessions: Session[] = data.sessions || [];
  return sessions
    .filter((s) => s.type === type)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function createSession(title?: string, persona: 'bob' | 'builder' = 'bob'): Promise<Session> {
  if (persona === 'builder') {
    // Builder sessions are created on the first POST /api/builder/chat turn
    return { id: '', title: title || 'New Architecture Spec' };
  }
  const data = await authedFetch('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export async function deleteSession(sessionId: string, persona: 'bob' | 'builder' = 'bob'): Promise<{ success: boolean }> {
  const url = persona === 'builder' ? `/api/builder/sessions/${sessionId}` : `/api/sessions/${sessionId}`;
  return authedFetch(url, { method: 'DELETE' });
}

export async function updateSessionTitle(sessionId: string, title: string, persona: 'bob' | 'builder' = 'bob') {
  const url = persona === 'builder' ? `/api/builder/sessions/${sessionId}` : `/api/sessions/${sessionId}`;
  return authedFetch(url, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
}

export async function getMessages(sessionId: string, persona: 'bob' | 'builder' = 'bob'): Promise<Message[]> {
  const url = persona === 'builder' ? `/api/builder/sessions/${sessionId}/messages` : `/api/sessions/${sessionId}/messages`;
  const data = await authedFetch(url);
  return data.messages || [];
}

export async function sendMessage(
  sessionId: string | undefined,
  message: string,
  model?: string,
  persona: 'bob' | 'builder' = 'bob'
): Promise<{
  reply: string;
  model: string;
  sessionId?: string;
  title?: string;
  updatedTitle?: string;
  scheduledTasks?: any[];
  batchQueued?: { batchId: string; count: number };
  taskQueued?: { taskId: string; mode: string };
}> {
  const url = persona === 'builder' ? '/api/builder/chat' : '/api/chat';
  return authedFetch(url, {
    method: 'POST',
    body: JSON.stringify({
      ...(sessionId ? { sessionId } : {}),
      message,
      model,
    }),
  });
}

export async function listAgentTasks(): Promise<any[]> {
  const data = await authedFetch('/api/agent-tasks');
  return data.tasks || [];
}

// ─────────────────────────────────────────────────────────
// HQ DASHBOARD SUMMARY
// ─────────────────────────────────────────────────────────
export async function getHQSummary(fresh = false) {
  const data = await authedFetch(`/api/hq/summary${fresh ? '?fresh=true' : ''}`);
  return data.cards;
}

// ─────────────────────────────────────────────────────────
// MEMORY HUB
// ─────────────────────────────────────────────────────────
export async function getUnifiedMemoryHub() {
  return authedFetch('/api/memory/unified');
}

export async function listFacts(): Promise<MemoryFact[]> {
  const data = await authedFetch('/api/memory/facts');
  return data.facts || [];
}

export async function addFact(text: string, category?: string) {
  return authedFetch('/api/memory/facts', {
    method: 'POST',
    body: JSON.stringify({ text, category }),
  });
}

export async function deleteFact(factId: string) {
  return authedFetch(`/api/memory/facts/${factId}`, {
    method: 'DELETE',
  });
}

export async function refreshMemoryConsolidation() {
  return authedFetch('/api/memory/refresh', {
    method: 'POST',
  });
}

export async function listSessionSummaries(sessionId: string) {
  const data = await authedFetch(`/api/memory/sessions/${sessionId}/summaries`);
  return data.summaries || [];
}

// ─────────────────────────────────────────────────────────
// HACKATHONS WORKSPACE
// ─────────────────────────────────────────────────────────
export async function listHackathons(): Promise<HackathonItem[]> {
  const data = await authedFetch('/api/hackathons');
  return data.hackathons || [];
}

export async function addHackathon(hackathonData: Partial<HackathonItem>) {
  return authedFetch('/api/hackathons', {
    method: 'POST',
    body: JSON.stringify(hackathonData),
  });
}

export async function deleteHackathon(id: string) {
  return authedFetch(`/api/hackathons/${id}`, {
    method: 'DELETE',
  });
}

export async function parseHackathonInfo(rawText: string) {
  return authedFetch('/api/hackathons/parse', {
    method: 'POST',
    body: JSON.stringify({ rawText }),
  });
}

// ─────────────────────────────────────────────────────────
// STALKING WORKSPACE
// ─────────────────────────────────────────────────────────
export async function listStalkerProfiles(): Promise<StalkerProfile[]> {
  const data = await authedFetch('/api/stalking');
  return data.profiles || [];
}

export async function addStalkerProfile(name: string, link: string) {
  return authedFetch('/api/stalking', {
    method: 'POST',
    body: JSON.stringify({ name, link }),
  });
}

export async function deleteStalkerProfile(id: string) {
  return authedFetch(`/api/stalking/${id}`, {
    method: 'DELETE',
  });
}

// ─────────────────────────────────────────────────────────
// FILE VAULT & STORAGE
// ─────────────────────────────────────────────────────────
export async function listFiles(): Promise<{ files: FileRecord[]; totalBytes: number }> {
  return authedFetch('/api/files');
}

export async function deleteFile(fileId: string) {
  return authedFetch(`/api/files/${fileId}`, {
    method: 'DELETE',
  });
}

export async function generateFile(format: string, filename: string, spec: any) {
  return authedFetch('/api/files/generate', {
    method: 'POST',
    body: JSON.stringify({ format, filename, spec }),
  });
}

// ─────────────────────────────────────────────────────────
// ROUTINES ENGINE
// ─────────────────────────────────────────────────────────
export async function listRoutines(): Promise<RoutineItem[]> {
  const data = await authedFetch('/api/routines');
  return data.routines || [];
}

export async function toggleRoutine(id: string, active: boolean) {
  return authedFetch(`/api/routines/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ active }),
  });
}

export async function createRoutine(routine: { title: string; prompt: string; intervalHours: number; workspace?: string }) {
  return authedFetch('/api/routines', {
    method: 'POST',
    body: JSON.stringify(routine),
  });
}

export async function deleteRoutine(id: string) {
  return authedFetch(`/api/routines/${id}`, {
    method: 'DELETE',
  });
}

// ─────────────────────────────────────────────────────────
// LIVE PULSE (Weather, News, Stocks)
// ─────────────────────────────────────────────────────────
export async function getLivePulse(city?: string) {
  const query = city ? `?city=${encodeURIComponent(city)}` : '';
  return authedFetch(`/api/live/pulse${query}`);
}

// ─────────────────────────────────────────────────────────
// HACKATHON DISCOVERY (Live Pulse — Discovery Radar)
// ─────────────────────────────────────────────────────────

/** Fetch active discovered hackathon cards + meta info */
export async function getHackathonDiscovery(): Promise<{ items: DiscoveredHackathon[]; meta: DiscoveryMeta }> {
  return authedFetch('/api/live/hackathon-discovery');
}

/** Manually trigger a new discovery scrape run */
export async function triggerHackathonDiscovery(): Promise<{ added?: number; skipped?: boolean; nextRunAt?: number }> {
  return authedFetch('/api/live/hackathon-discovery/run', { method: 'POST' });
}

/** Save a discovered hackathon to the Hackathons list */
export async function saveDiscoveredHackathon(id: string, participating = false): Promise<HackathonItem> {
  const data = await authedFetch(`/api/live/hackathon-discovery/${id}/save`, {
    method: 'POST',
    body: JSON.stringify({ participating }),
  });
  return data.hackathon;
}

/** Dismiss a discovered hackathon (never show again) */
export async function dismissDiscoveredHackathon(id: string): Promise<void> {
  await authedFetch(`/api/live/hackathon-discovery/${id}/dismiss`, { method: 'POST' });
}

/** Pause or resume the auto-discovery engine */
export async function toggleHackathonDiscovery(enable: boolean): Promise<{ enabled: boolean }> {
  return authedFetch('/api/live/hackathon-discovery/toggle', {
    method: 'POST',
    body: JSON.stringify({ enable }),
  });
}

// ─────────────────────────────────────────────────────────
// KEYS LIMIT HEALTH
// ─────────────────────────────────────────────────────────
export async function getKeysHealth(): Promise<KeysHealthResponse> {
  return authedFetch('/api/keys');
}

// ─────────────────────────────────────────────────────────
// SEO STUDIO (Audits, Scores, Issues & Action Plans)
// ─────────────────────────────────────────────────────────
export async function listSeoSites(): Promise<SeoSite[]> {
  const data = await authedFetch('/api/seo');
  return data.sites || [];
}

export async function createSeoAudit(url: string): Promise<SeoSite> {
  const data = await authedFetch('/api/seo', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return data.site;
}

export async function getSeoSite(siteId: string): Promise<SeoSite> {
  const data = await authedFetch(`/api/seo/${siteId}`);
  return data.site;
}

export async function reAuditSeoSite(siteId: string): Promise<SeoSite> {
  const data = await authedFetch(`/api/seo/${siteId}/analyze`, {
    method: 'POST',
  });
  return data.site;
}

export async function deleteSeoSite(siteId: string): Promise<{ success: boolean }> {
  return authedFetch(`/api/seo/${siteId}`, {
    method: 'DELETE',
  });
}

export async function generateSeoActionPlan(siteId: string, force = false): Promise<{ plan: string }> {
  const data = await authedFetch(`/api/seo/${siteId}/actionplan`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
  const raw = data?.plan;
  const text =
    typeof raw === 'string'
      ? raw
      : typeof raw?.plan === 'string'
        ? raw.plan
        : typeof raw?.plan?.text === 'string'
          ? raw.plan.text
          : typeof raw?.text === 'string'
            ? raw.text
            : '';
  return { plan: text };
}

export async function getSeoFixPlan(siteId: string): Promise<{ plan: any }> {
  return authedFetch(`/api/seo/${siteId}/fixplan`);
}

export async function getSeoReport(siteId: string): Promise<{ html: string }> {
  return authedFetch(`/api/seo/${siteId}/report`);
}

export async function getSeoKeywords(siteId: string): Promise<string[]> {
  const data = await authedFetch(`/api/seo/${siteId}/keywords`);
  return data.keywords || [];
}

export async function addSeoKeyword(siteId: string, keyword: string): Promise<string[]> {
  const data = await authedFetch(`/api/seo/${siteId}/keywords`, {
    method: 'POST',
    body: JSON.stringify({ keyword }),
  });
  return data.keywords || [];
}

export async function deleteSeoKeyword(siteId: string, keyword: string): Promise<string[]> {
  const data = await authedFetch(`/api/seo/${siteId}/keywords/${encodeURIComponent(keyword)}`, {
    method: 'DELETE',
  });
  return data.keywords || [];
}

export async function getSeoChat(siteId: string): Promise<Message[]> {
  const data = await authedFetch(`/api/seo/${siteId}/chat`);
  return data.messages || [];
}

export async function sendSeoChatMessage(siteId: string, message: string): Promise<{ reply: string; sessionId?: string }> {
  return authedFetch(`/api/seo/${siteId}/chat`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export async function updateSeoSiteSettings(siteId: string, settings: { reAuditEnabled?: boolean; reAuditIntervalHours?: number }): Promise<SeoSite> {
  const data = await authedFetch(`/api/seo/${siteId}`, {
    method: 'PATCH',
    body: JSON.stringify(settings),
  });
  return data.site;
}

// ─────────────────────────────────────────────────────────
// KEYWORD RESEARCH (AI-powered SERP ranking tracker)
// ─────────────────────────────────────────────────────────
export async function getKeywordData(siteId: string): Promise<any> {
  const data = await authedFetch(`/api/keywords/${siteId}`);
  return data.keywordData || null;
}

export async function runKeywordResearch(siteId: string, opts?: object): Promise<any> {
  const data = await authedFetch(`/api/keywords/${siteId}/research`, {
    method: 'POST',
    body: JSON.stringify(opts || {}),
  });
  return data.keywordData || null;
}

export async function refreshKeywordRankings(siteId: string): Promise<any> {
  const data = await authedFetch(`/api/keywords/${siteId}/refresh-rankings`, {
    method: 'POST',
  });
  return data.keywordData || null;
}

// ─────────────────────────────────────────────────────────
// RESUME BUILDER (Synced with bob-backend/src/routes/resume.js)
// ─────────────────────────────────────────────────────────
export type ResumeSmartLink = {
  label: string;
  url: string;
};

export type ResumeGitHubProject = {
  name: string;
  fullName?: string;
  description?: string;
  stars?: number;
  forks?: number;
  language?: string;
  homepage?: string;
  repoUrl?: string;
  isExcluded?: boolean;
  pushedAt?: string;
};

export type ResumeDocumentRecord = {
  id: string;
  title?: string;
  docType?: string;
  tier?: number;
  originalName: string;
  url?: string;
  fileHash?: string;
  sizeBytes?: number;
  extractedInfo?: any;
  createdAt?: number;
};

export type ResumeProfile = {
  userId?: string;
  profileId: string;
  candidateName?: string;
  email?: string;
  phone?: string;
  location?: string;
  githubUsername?: string;
  customInstructions?: string;
  jobGoal?: string;
  resumeNotes?: string;
  smartLinks: ResumeSmartLink[];
  documents: ResumeDocumentRecord[];
  githubProjects: ResumeGitHubProject[];
  excludedRepos: string[];
  updatedAt?: number;
};

export type ResumeAuditBreakdownItem = {
  score: number;
  max: number;
  deductions?: { points: number; reason: string }[];
  verdict?: string;
};

export type ResumeAuditReport = {
  success?: boolean;
  filename?: string;
  pageCount?: number;
  overallAtsScore: number;
  targetScore?: number;
  isAtsCompliant?: boolean;
  performanceTier: string;
  scoreBreakdown?: Record<string, ResumeAuditBreakdownItem>;
  deterministicIssues?: Array<{
    section?: string;
    severity?: string;
    rule?: string;
    deduction?: number;
    gap_message?: string;
    action_fix?: string;
    detail?: string;
  }>;
  positivePoints?: Array<string | { section?: string; badge?: string; detail: string }>;
  sectionsAudited?: Array<{
    sectionName: string;
    status?: string;
    plusPoints?: string[];
    mistakesAndGaps?: string[];
    actionableAdvice?: string;
  }>;
  bulletPointAudits?: Array<{
    originalBullet: string;
    critique?: string;
    optimizedRewrite: string;
  }>;
  unverifiableMetrics?: Array<{ metric: string; concern: string }>;
  structureClassificationIssues?: Array<{
    item: string;
    currentSection: string;
    suggestedSection: string;
    reason: string;
  }>;
  missingKeywordsAnalysis?: {
    detectedDomain?: string;
    presentKeywords?: string[];
    recommendedKeywordsToInject?: string[];
  };
  executiveSummary?: {
    oneLineVerdict?: string;
    top3PrioritiesToReach75Plus?: string[];
  };
};

export type ResumeAuditHistoryMeta = {
  scoreDelta?: number;
  previousScore?: number | null;
  previousDate?: string | null;
  savedAt?: string;
};

export type ResumeAuditHistoryItem = {
  id: string;
  filename?: string;
  overallAtsScore: number;
  targetScore?: number;
  performanceTier?: string;
  scoreDelta?: number;
  executiveSummary?: { oneLineVerdict?: string };
  createdAt?: string;
  timestamp?: number;
};

export type ResumeBuildResponse = {
  success: boolean;
  filename: string;
  pdfBase64: string;
  downloadUrl?: string;
  report: ResumeAuditReport;
  resumeSpec: any;
  historyMeta?: ResumeAuditHistoryMeta | null;
  history?: ResumeAuditHistoryItem[];
};

export type ResumeAuditResponse = {
  success: boolean;
  report: ResumeAuditReport;
  historyMeta?: ResumeAuditHistoryMeta | null;
  history?: ResumeAuditHistoryItem[];
};

export async function getResumeProfile(profileId = 'master'): Promise<ResumeProfile | null> {
  const data = await authedFetch(`/api/resume/profile?profileId=${encodeURIComponent(profileId)}`);
  return data.profile || null;
}

export async function saveResumeProfile(
  profile: Partial<ResumeProfile>,
  profileId = 'master'
): Promise<ResumeProfile | null> {
  const data = await authedFetch(`/api/resume/profile?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({ ...profile, profileId }),
  });
  return data.profile || null;
}

export async function saveResumeLinks(
  links: { label?: string; url: string }[],
  profileId = 'master'
): Promise<ResumeSmartLink[]> {
  const data = await authedFetch(`/api/resume/links?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({ links, profileId }),
  });
  return data.smartLinks || [];
}

export async function deleteResumeLink(url: string, profileId = 'master'): Promise<ResumeSmartLink[]> {
  const data = await authedFetch(`/api/resume/links?profileId=${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ url, profileId }),
  });
  return data.smartLinks || [];
}

export async function syncResumeGitHub(
  username: string,
  profileId = 'master'
): Promise<{ githubUsername: string; repos: ResumeGitHubProject[]; total: number; excludedCount: number }> {
  return authedFetch(`/api/resume/github/sync?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({ username, profileId }),
  });
}

export async function toggleResumeRepo(
  repoName: string,
  exclude: boolean,
  profileId = 'master'
): Promise<{
  repoName: string;
  isExcluded: boolean;
  excludedRepos: string[];
  githubProjects: ResumeGitHubProject[];
}> {
  return authedFetch(`/api/resume/github/repo-toggle?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({ repoName, exclude, profileId }),
  });
}

export async function resetResumeRepos(
  profileId = 'master'
): Promise<{ success: boolean; githubProjects: ResumeGitHubProject[] }> {
  return authedFetch(`/api/resume/github/reset?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
  });
}

export async function uploadResumeDocuments(
  files: { uri: string; name: string; mimeType?: string }[],
  profileId = 'master'
): Promise<{ success: boolean; added: ResumeDocumentRecord[]; documents: ResumeDocumentRecord[] }> {
  const formData = new FormData();
  files.forEach((f) => {
    formData.append('files', {
      uri: f.uri,
      name: f.name,
      type: f.mimeType || 'application/pdf',
    } as any);
  });
  formData.append('profileId', profileId);
  return authedMultipartFetch(`/api/resume/document/upload?profileId=${encodeURIComponent(profileId)}`, formData);
}

export async function deleteResumeDocument(
  docId: string,
  profileId = 'master'
): Promise<{ success: boolean; removedId: string; remaining: number; documents: ResumeDocumentRecord[] }> {
  return authedFetch(
    `/api/resume/document/${encodeURIComponent(docId)}?profileId=${encodeURIComponent(profileId)}`,
    { method: 'DELETE' }
  );
}

export async function buildAutonomousResume(opts: {
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  githubUsername?: string;
  urls?: string[];
  documents?: { uri: string; name: string; mimeType?: string }[];
  profileId?: string;
}): Promise<ResumeBuildResponse> {
  const profileId = opts.profileId || 'master';
  if (opts.documents && opts.documents.length > 0) {
    const formData = new FormData();
    if (opts.name) formData.append('name', opts.name);
    if (opts.email) formData.append('email', opts.email);
    if (opts.phone) formData.append('phone', opts.phone);
    if (opts.location) formData.append('location', opts.location);
    if (opts.githubUsername) formData.append('githubUsername', opts.githubUsername);
    formData.append('urls', JSON.stringify(opts.urls || []));
    formData.append('profileId', profileId);
    opts.documents.forEach((f) => {
      formData.append('documents', {
        uri: f.uri,
        name: f.name,
        type: f.mimeType || 'application/pdf',
      } as any);
    });
    return authedMultipartFetch(`/api/resume/build?profileId=${encodeURIComponent(profileId)}`, formData);
  }

  return authedFetch(`/api/resume/build?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({
      name: opts.name,
      email: opts.email,
      phone: opts.phone,
      location: opts.location,
      githubUsername: opts.githubUsername,
      urls: opts.urls || [],
      profileId,
    }),
  });
}

export async function auditResumeFile(file: {
  uri: string;
  name: string;
  mimeType?: string;
}): Promise<ResumeAuditResponse> {
  const formData = new FormData();
  formData.append('resume', {
    uri: file.uri,
    name: file.name,
    type: file.mimeType || 'application/pdf',
  } as any);
  return authedMultipartFetch('/api/resume/audit', formData);
}

export async function getResumeAuditHistory(): Promise<ResumeAuditHistoryItem[]> {
  const data = await authedFetch('/api/resume/history');
  return data.history || [];
}

export async function auditResumeText(payload: {
  text: string;
  filename?: string;
  pageCount?: number;
}): Promise<{
  success: boolean;
  deterministicScore: number;
  deterministicIssues: any[];
  positivePoints: any[];
}> {
  return authedFetch('/api/resume/audit-text', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ─────────────────────────────────────────────────────────
// REEL KNOWLEDGE WEB
// ─────────────────────────────────────────────────────────
export type ReelWebCodeSnippet = {
  label?: string;
  language?: string;
  code: string;
};

export type ReelWebResource = {
  type?: string;
  title?: string;
  url: string;
  summary?: string;
  stars?: number;
  language?: string;
};

export type ReelWebNode = {
  id: string;
  label: string;
  slug?: string;
  domain: string;
  isDomainHub?: boolean;
  isHub?: boolean;
  aliases?: string[];
  summary?: string;
  keyConcepts?: string[];
  actionableSteps?: string[];
  codeSnippets?: ReelWebCodeSnippet[];
  resources?: ReelWebResource[];
  sourceIds?: string[];
  reelCount?: number;
  studyStatus?: 'new' | 'studying' | 'applied';
  userNotes?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ReelWebEdge = {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relation: string;
  reason?: string;
  weight?: number;
  updatedAt?: string;
};

export type ReelWebSource = {
  id: string;
  url: string;
  shortcode?: string;
  title?: string;
  author?: string;
  caption?: string;
  transcript?: string;
  frameNotes?: string;
  summary?: string;
  keyTakeaways?: string[];
  codeSnippets?: ReelWebCodeSnippet[];
  mentionedTools?: string[];
  externalResources?: ReelWebResource[];
  linkedNodeIds?: string[];
  extractMethod?: string;
  frameCount?: number;
  mediaDeleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type ReelWebJob = {
  id: string;
  jobId?: string;
  url: string;
  shortcode?: string;
  title?: string;
  status: string;
  stepMessage?: string;
  error?: string;
  linkedNodeIds?: string[];
  sourceId?: string;
  skippedDuplicate?: boolean;
  reason?: 'already_in_queue' | 'already_mapped' | string;
  fallbackPreview?: { context?: string; thumbnailUrl?: string } | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ReelWebGraphResponse = {
  nodes: ReelWebNode[];
  edges: ReelWebEdge[];
  sources: ReelWebSource[];
  jobs: ReelWebJob[];
  stats: {
    nodesCount: number;
    edgesCount: number;
    linksCount?: number;
    reposCount?: number;
    reelsCount: number;
    usedReelsCount?: number;
    totalReelsProcessed?: number;
    activeJobsCount?: number;
    domainCounts?: Record<string, number>;
  };
};

export type ReelWebNodeNeighbor = {
  id: string;
  label: string;
  domain: string;
  reelCount?: number;
  relation: string;
  direction?: 'in' | 'out';
  reason?: string;
};

export type ReelWebNodeDetail = {
  node: ReelWebNode;
  neighbors: ReelWebNodeNeighbor[];
  sources: ReelWebSource[];
};

const MAX_REEL_MP4_BYTES = 4.5 * 1024 * 1024;

export async function getReelWebGraph(): Promise<ReelWebGraphResponse> {
  return authedFetch('/api/reel-web/graph');
}

export type ReelDirectIngestResult = {
  type: 'github' | 'website';
  repo?: string;
  host?: string;
  url: string;
  status: 'added' | 'duplicate' | 'error';
  skippedDuplicate?: boolean;
  reason?: string;
  sourceId?: string;
  matchedNodeId?: string;
  matchedNodeLabel?: string;
  primaryNodeId?: string | null;
  primaryNodeLabel?: string;
  title?: string;
  message?: string;
  error?: string;
};

export async function ingestReelUrls(
  urls: string | string[],
  force = false
): Promise<{
  jobs: ReelWebJob[];
  repoResults?: ReelDirectIngestResult[];
  websiteResults?: ReelDirectIngestResult[];
}> {
  return authedFetch('/api/reel-web/ingest', {
    method: 'POST',
    body: JSON.stringify({ urls, force }),
  });
}

export async function uploadReelMp4Fallback(
  file: { uri: string; name: string; mimeType?: string; size?: number | null },
  opts: { url?: string; jobId?: string } = {}
): Promise<any> {
  if (typeof file.size === 'number' && file.size > MAX_REEL_MP4_BYTES) {
    throw new Error('MP4 must be <= 4.5 MB for direct upload fallback.');
  }
  const formData = new FormData();
  formData.append('video', {
    uri: file.uri,
    name: file.name || 'reel.mp4',
    type: file.mimeType || 'video/mp4',
  } as any);
  if (opts.url) formData.append('url', opts.url);
  if (opts.jobId) formData.append('jobId', opts.jobId);
  return authedMultipartFetch('/api/reel-web/upload-fallback', formData);
}

export async function triggerReelMetadataFallback(jobId: string): Promise<any> {
  return authedFetch(`/api/reel-web/jobs/${encodeURIComponent(jobId)}/metadata-fallback`, {
    method: 'POST',
  });
}

export async function listReelJobs(): Promise<ReelWebJob[]> {
  const data = await authedFetch('/api/reel-web/jobs');
  return data.jobs || [];
}

export async function pumpReelQueue(): Promise<any> {
  return authedFetch('/api/reel-web/pump', { method: 'POST' });
}

export async function deleteReelJob(jobId: string): Promise<{ deleted: boolean; jobId: string }> {
  return authedFetch(`/api/reel-web/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
}

export async function getReelNodeDetail(nodeId: string): Promise<ReelWebNodeDetail> {
  return authedFetch(`/api/reel-web/nodes/${encodeURIComponent(nodeId)}`);
}

export async function updateReelNode(
  nodeId: string,
  patch: { studyStatus?: 'new' | 'studying' | 'applied'; userNotes?: string; label?: string }
): Promise<{ node: ReelWebNode }> {
  return authedFetch(`/api/reel-web/nodes/${encodeURIComponent(nodeId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function askReelNode(
  nodeId: string,
  question: string
): Promise<{ answer: string; model?: string }> {
  return authedFetch(`/api/reel-web/nodes/${encodeURIComponent(nodeId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export async function askAcrossReelWeb(
  question: string,
  history: { role: 'user' | 'assistant'; content: string }[] = []
): Promise<{
  answer: string;
  usedNodes: { id: string; label: string; domain: string; reelCount?: number }[];
  model?: string | null;
}> {
  return authedFetch('/api/reel-web/ask-all', {
    method: 'POST',
    body: JSON.stringify({ question, history }),
  });
}

export async function deleteReelNode(nodeId: string): Promise<{ deleted: boolean; nodeId: string }> {
  return authedFetch(`/api/reel-web/nodes/${encodeURIComponent(nodeId)}`, {
    method: 'DELETE',
  });
}

export async function resetReelWebGraph(): Promise<{ reset: boolean; sourceIds: string[] }> {
  return authedFetch('/api/reel-web/reset-graph', { method: 'POST' });
}

export async function reprocessReelSource(sourceId: string): Promise<any> {
  return authedFetch(`/api/reel-web/sources/${encodeURIComponent(sourceId)}/reprocess`, {
    method: 'POST',
  });
}

export async function deleteReelSource(
  sourceId: string
): Promise<{ deleted: boolean; sourceId: string }> {
  return authedFetch(`/api/reel-web/sources/${encodeURIComponent(sourceId)}`, {
    method: 'DELETE',
  });
}

// ─────────────────────────────────────────────────────────
// DEEP RESEARCH & STUDY NOTES
// ─────────────────────────────────────────────────────────
export async function crawlResearchUrl(url: string): Promise<{ url: string; title: string; headings: string[]; analysis: string }> {
  return authedFetch('/api/research/crawl', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function generateStudyNotes(topic: string): Promise<{ topic: string; report: string }> {
  return authedFetch('/api/research/study-notes', {
    method: 'POST',
    body: JSON.stringify({ topic }),
  });
}

// ─────────────────────────────────────────────────────────
// BOB THE BUILDER — FULL API
// ─────────────────────────────────────────────────────────
export type BuilderSession = {
  id: string;
  title?: string;
  projectType?: string;
  createdAt?: number;
  updatedAt?: number;
};

export type BuilderMessage = {
  role: 'user' | 'assistant';
  content: string;
  sender?: string;
  createdAt?: number;
};

export type BuilderProject = {
  id: string;
  name?: string;
  type?: string;
  files?: { name: string; lang: string; content: string; mime: string }[];
  createdAt?: number;
  updatedAt?: number;
};

export async function listBuilderSessions(): Promise<BuilderSession[]> {
  const data = await authedFetch('/api/builder/sessions');
  return data.sessions || [];
}

export async function deleteBuilderSession(sessionId: string): Promise<void> {
  return authedFetch(`/api/builder/sessions/${sessionId}`, { method: 'DELETE' });
}

export async function getBuilderMessages(sessionId: string): Promise<{ messages: BuilderMessage[]; notes: string[]; project: BuilderProject | null }> {
  return authedFetch(`/api/builder/sessions/${sessionId}/messages`);
}

export async function sendBuilderMessage(message: string, sessionId?: string): Promise<{
  reply: string;
  sessionId: string;
  title: string;
  projectType?: string;
  notesSaved?: number;
  projectSaved?: boolean;
  taskStarted?: boolean;
  model?: string;
}> {
  return authedFetch('/api/builder/chat', {
    method: 'POST',
    body: JSON.stringify({ message, sessionId }),
  });
}

export async function listBuilderProjects(): Promise<BuilderProject[]> {
  const data = await authedFetch('/api/builder/projects');
  return data.projects || [];
}
