export type ThemeMode = 'dark' | 'light';

export type AgyExecutionMode = 'plan' | 'accept-edits' | 'auto';
export type AgyEffort = 'low' | 'medium' | 'high' | 'xhigh';

export type NavTab =
  | 'home'
  | 'builder'
  | 'taste'
  | 'seo'
  | 'chat'
  | 'ollama'
  | 'youtube'
  | 'settings';

export interface DesktopSettings {
  backendUrl: string;
  tasteBuilderPath: string;
  agyExecutable: string;
  defaultWorkspace: string;
  theme: ThemeMode;
  agyMode: AgyExecutionMode;
  agyEffort: AgyEffort;
  agyModel: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  lastEmail?: string;
}

export interface ChatSessionMeta {
  id: string;
  title: string;
  kind: 'chat' | 'builder' | 'taste-fix';
  workspaceDir: string;
  agyConversationId?: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  mode?: AgyExecutionMode;
  toolEvents?: string[];
  error?: boolean;
}

export interface AgyPromptRequest {
  sessionId: string;
  prompt: string;
  workspaceDir?: string;
  mode?: AgyExecutionMode;
  effort?: AgyEffort;
  model?: string;
  agyConversationId?: string;
  kind?: 'chat' | 'builder' | 'taste-fix';
}

export interface AgyStreamEvent {
  runId: string;
  sessionId: string;
  type: 'start' | 'delta' | 'tool' | 'conversation' | 'done' | 'error';
  text?: string;
  toolName?: string;
  agyConversationId?: string;
  exitCode?: number;
  error?: string;
}

export interface TasteRunOptions {
  targetDir: string;
  url?: string;
  live?: boolean;
  screenshots?: boolean;
  fixSafe?: boolean;
  dryRun?: boolean;
}

export interface TasteFinding {
  id?: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info' | string;
  category?: string;
  file?: string;
  line?: number;
  description?: string;
  remediation?: string;
  source?: string;
}

export interface TasteReport {
  runAt: string;
  targetDir: string;
  overallScore?: number;
  scores?: Record<string, number>;
  findings: TasteFinding[];
  screenshots?: Array<{ viewport: string; path: string; url?: string }>;
  summary?: string;
  raw?: unknown;
}

export type Motion3DTier = 'auto' | 'static' | 'react-bits' | 'vanta' | 'r3f';

export interface FrontendPlanOptions {
  targetDir: string;
  brief?: string;
  motionTier?: Motion3DTier;
}

export interface FrontendPlanResult {
  runAt: string;
  targetDir: string;
  niche?: string;
  dials?: Record<string, number>;
  designMdPreset?: string;
  tier3d?: string;
  storyboard?: string[];
  avoid?: string;
  summary?: string;
  raw?: unknown;
}

export interface TasteInitResult {
  ok: boolean;
  targetDir: string;
  output: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  modifiedAt?: string;
}

export interface OllamaStatus {
  installed: boolean;
  running: boolean;
  version: string;
  baseUrl: string;
  models: OllamaModelInfo[];
  error?: string;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OllamaChatRequest {
  model: string;
  messages: OllamaChatMessage[];
  workspaceDir?: string;
  includeContext?: boolean;
}

export interface OllamaStreamEvent {
  runId: string;
  type: 'start' | 'delta' | 'done' | 'error';
  text?: string;
  error?: string;
}

export interface VsCodeStatus {
  installed: boolean;
  version: string;
  extensions: string[];
  hasRooCode: boolean;
  hasContinue: boolean;
}

export interface ExposureCheckItem {
  label: string;
  target: string;
  status: 'ok' | 'warn' | 'critical';
  detail: string;
}

export interface GoogleDorkQuery {
  label: string;
  query: string;
  searchUrl: string;
}

export interface ExposureAuditResult {
  url: string;
  host: string;
  checkedAt: string;
  checks: ExposureCheckItem[];
  dorks: GoogleDorkQuery[];
}

export interface PentagiStatus {
  labExists: boolean;
  labDir: string;
  dockerRunning: boolean;
  running: boolean;
  containers: string[];
  uiUrl: string;
  error?: string;
}

export interface ApiProxyRequest {
  path: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string;
}

export interface ApiProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  error?: string;
}
