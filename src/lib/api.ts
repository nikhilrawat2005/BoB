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

export type KeysHealthResponse = {
  keys: KeyItem[];
  activeCount: number;
  exhaustedCount: number;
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
};

export type SeoSignals = {
  ttfbMs?: number;
  loadMs?: number;
  htmlBytes?: number;
  imgCount?: number;
  nextGenCoverage?: number;
  imageFormats?: { webp: number; avif: number; svg: number; png: number; jpg: number; other: number };
  h1TypoFound?: boolean;
  h1TypoText?: string;
  isOgImageSmallOrLogo?: boolean;
  faqOpportunity?: boolean;
  reviewOpportunity?: boolean;
  hsts?: boolean;
  csp?: boolean;
  xFrame?: string;
  permissionsPolicy?: boolean;
  http3Supported?: boolean;
  domNodes?: number;
  renderBlockingScripts?: number;
};

export type SeoSite = {
  id: string;
  url: string;
  domain: string;
  createdAt: number;
  lastAuditedAt?: number;
  audit?: {
    score: number;
    breakdown: { technical: number; onpage: number; content: number; links: number };
    issues: SeoIssue[];
    signals: SeoSignals;
    summary?: string;
  };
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
const ISOLATED_SESSION_TYPES = ['hackathon', 'stalker', 'vault'];

// Legacy sessions predate the `type` field, so titles are also checked for the
// workspace emoji prefixes the web app uses (🏆 hackathons, 🕵️ stalker).
const ISOLATED_TITLE_PREFIXES = ['🏆', '🕵️', '🕵'];

/**
 * True when a session belongs to an isolated workspace (Hackathons, Stalker,
 * Secret Vault) rather than the main Bob / Builder chat list.
 */
export function isIsolatedSession(s: Session): boolean {
  if (s.type && ISOLATED_SESSION_TYPES.includes(s.type)) return true;
  const title = (s.title || '').trimStart();
  return ISOLATED_TITLE_PREFIXES.some((prefix) => title.startsWith(prefix));
}

/**
 * Returns ONLY pure Bob chats / Builder projects, newest first.
 * Hackathon, Stalker and Vault sessions are stripped out here so every caller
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
 * workspace type. Used by the Hackathons / Stalker / Vault screens when they
 * need the chat threads attached to a workspace.
 */
export async function listIsolatedSessions(
  type: 'hackathon' | 'stalker' | 'vault'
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
export async function getHQSummary() {
  const data = await authedFetch('/api/hq/summary');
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
// KEYS LIMIT HEALTH
// ─────────────────────────────────────────────────────────
export async function getKeysHealth(): Promise<KeysHealthResponse> {
  return authedFetch('/api/keys');
}

// ─────────────────────────────────────────────────────────
// SECRET VAULT (Passcode Protected)
// ─────────────────────────────────────────────────────────
export async function verifyVaultPIN(pin: string): Promise<{ success: boolean; token?: string }> {
  return authedFetch('/api/secret/verify', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export async function listSecretNotes() {
  const data = await authedFetch('/api/secret/notes');
  return data.notes || [];
}

export async function addSecretNote(noteText: string) {
  return authedFetch('/api/secret/notes', {
    method: 'POST',
    body: JSON.stringify({ noteText }),
  });
}

export async function getVaultMessages(): Promise<Message[]> {
  const data = await authedFetch('/api/secret/messages');
  return data.messages || [];
}

export async function sendVaultMessage(content: string): Promise<{ reply: string }> {
  return authedFetch('/api/secret/chat', {
    method: 'POST',
    body: JSON.stringify({ message: content }),
  });
}

export async function clearVaultMessages() {
  return authedFetch('/api/secret/messages', {
    method: 'DELETE',
  });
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
  return authedFetch(`/api/seo/${siteId}/actionplan`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export async function getSeoFixPlan(siteId: string): Promise<{ plan: any }> {
  return authedFetch(`/api/seo/${siteId}/fixplan`);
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
