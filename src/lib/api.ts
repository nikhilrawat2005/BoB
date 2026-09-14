import { getAuth } from 'firebase/auth';
import { BACKEND_URL } from './constants';

// Central authedFetch attached with fresh Firebase ID Token
export async function authedFetch(path: string, options: RequestInit = {}) {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('You are not logged in. Please sign in to continue.');

  const token = await user.getIdToken();

  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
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
const ISOLATED_SESSION_TYPES = ['hackathon', 'stalker'];

// Legacy sessions predate the `type` field, so titles are also checked for the
// workspace emoji prefixes the web app uses (🏆 hackathons, 🕵️ stalker).
const ISOLATED_TITLE_PREFIXES = ['🏆', '🕵️', '🕵'];

/**
 * True when a session belongs to an isolated workspace (Hackathons, Stalker)
 * rather than the main Bob / Builder chat list.
 */
export function isIsolatedSession(s: Session): boolean {
  if (s.type && ISOLATED_SESSION_TYPES.includes(s.type)) return true;
  const title = (s.title || '').trimStart();
  return ISOLATED_TITLE_PREFIXES.some((prefix) => title.startsWith(prefix));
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
  const url = persona === 'builder' ? '/api/builder/sessions' : '/api/sessions';
  const data = await authedFetch(url, {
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
  sessionId: string,
  message: string,
  model?: string,
  persona: 'bob' | 'builder' = 'bob'
): Promise<{ reply: string; model: string; updatedTitle?: string; scheduledTasks?: any[] }> {
  const url = persona === 'builder' ? '/api/builder/chat' : '/api/chat';
  return authedFetch(url, {
    method: 'POST',
    body: JSON.stringify({ sessionId, message, model }),
  });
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
  return authedFetch('/api/memory');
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
    body: JSON.stringify({ text: rawText }),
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
  return authedFetch(`/api/routines/${id}/toggle`, {
    method: 'POST',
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
  return data;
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
// RESUME BUILDER
// ─────────────────────────────────────────────────────────
export async function getResumeProfiles(): Promise<any[]> {
  const data = await authedFetch('/api/resume/profiles');
  return data.profiles || [];
}

export async function getResumeProfile(profileId = 'master'): Promise<any> {
  const data = await authedFetch(`/api/resume/profile?profileId=${profileId}`);
  return data.profile || null;
}

export async function saveResumeProfile(profile: object, profileId = 'master'): Promise<any> {
  const data = await authedFetch(`/api/resume/profile?profileId=${profileId}`, {
    method: 'POST',
    body: JSON.stringify(profile),
  });
  return data.profile || null;
}

/** Save github username + smart links + resume notes to profile (no file sync) */
export async function saveLinksAndNotes(opts: {
  githubUsername?: string;
  smartLinks?: { label: string; url: string }[];
  resumeNotes?: string;
  profileId?: string;
}): Promise<any> {
  const profileId = opts.profileId || 'master';
  return authedFetch(`/api/resume/profile?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({
      profileId,
      githubUsername: opts.githubUsername || null,
      smartLinks: opts.smartLinks || [],
      resumeNotes: opts.resumeNotes || '',
    }),
  });
}

export async function analyzeResumeATS(jobDescription: string, profileId = 'master'): Promise<any> {
  return authedFetch('/api/resume/analyze', {
    method: 'POST',
    body: JSON.stringify({ jobDescription, profileId }),
  });
}

export async function buildResume(jobDescription: string, opts?: object): Promise<any> {
  return authedFetch('/api/resume/build', {
    method: 'POST',
    body: JSON.stringify({ jobDescription, ...(opts || {}) }),
  });
}

/**
 * Generate a full ATS resume — uses the web app's correct /api/resume/generate endpoint.
 * Persists all data first (github, links, notes) then generates.
 */
export async function generateResumeFull(opts: {
  targetJobDescription?: string;
  resumeNotes?: string;
  profileId?: string;
}): Promise<any> {
  const profileId = opts.profileId || 'master';
  return authedFetch(`/api/resume/generate?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({
      targetJobDescription: opts.targetJobDescription || '',
      resumeNotes: opts.resumeNotes || '',
      profileId,
    }),
  });
}

/** Sync smart links (LeetCode, CodeChef, Portfolio, etc.) — same as web's Sync button */
export async function syncSmartLinks(opts: {
  links: { label: string; url: string }[];
  profileId?: string;
}): Promise<any> {
  const profileId = opts.profileId || 'master';
  return authedFetch(`/api/resume/sync/coding?profileId=${encodeURIComponent(profileId)}`, {
    method: 'POST',
    body: JSON.stringify({ links: opts.links, profileId }),
  });
}

/** Audit the freshly generated resume (no file upload needed) */
export async function auditGeneratedResume(opts: {
  resumeData: object;
  targetJobDescription?: string;
}): Promise<any> {
  return authedFetch('/api/resume/analyze-generated', {
    method: 'POST',
    body: JSON.stringify({
      resumeData: opts.resumeData,
      targetJobDescription: opts.targetJobDescription || '',
    }),
  });
}

export async function syncResumeGitHub(username: string, profileId = 'master'): Promise<any> {
  return authedFetch('/api/resume/sync/github', {
    method: 'POST',
    body: JSON.stringify({ username, profileId }),
  });
}

/**
 * Upload the base resume PDF.
 * Pass a file object with { uri, name, type } (from expo-document-picker).
 */
export async function uploadBaseResumePDF(
  file: { uri: string; name: string; mimeType?: string },
  profileId = 'master'
): Promise<any> {
  const auth = (await import('firebase/auth')).getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not logged in');
  const token = await user.getIdToken();

  const { BACKEND_URL } = await import('./constants');
  const formData = new FormData();
  formData.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/pdf' } as any);
  formData.append('profileId', profileId);

  const res = await fetch(
    `${BACKEND_URL}/api/resume/upload/base?profileId=${encodeURIComponent(profileId)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    }
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Upload failed (${res.status})`);
  return body;
}

/**
 * Upload certificates/marksheets batch.
 * Pass array of file objects { uri, name, mimeType } from expo-document-picker.
 */
export async function uploadDocuments(
  files: { uri: string; name: string; mimeType?: string }[],
  profileId = 'master'
): Promise<any> {
  const auth = (await import('firebase/auth')).getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not logged in');
  const token = await user.getIdToken();

  const { BACKEND_URL } = await import('./constants');
  const formData = new FormData();
  files.forEach(f =>
    formData.append('files', { uri: f.uri, name: f.name, type: f.mimeType || 'application/pdf' } as any)
  );
  formData.append('profileId', profileId);

  const res = await fetch(
    `${BACKEND_URL}/api/resume/upload/documents?profileId=${encodeURIComponent(profileId)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    }
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Upload failed (${res.status})`);
  return body;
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
