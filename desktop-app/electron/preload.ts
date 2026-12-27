import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgyPromptRequest,
  AgyStreamEvent,
  ApiProxyRequest,
  ApiProxyResponse,
  ChatSessionMeta,
  DesktopSettings,
  ExposureAuditResult,
  FrontendPlanOptions,
  FrontendPlanResult,
  OllamaChatRequest,
  OllamaStatus,
  OllamaStreamEvent,
  PentagiStatus,
  TasteInitResult,
  TasteReport,
  TasteRunOptions,
  VsCodeStatus,
} from './types';

export const desktopApi = {
  getSettings: (): Promise<DesktopSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<DesktopSettings>): Promise<DesktopSettings> =>
    ipcRenderer.invoke('settings:save', patch),

  pickFolder: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:pickFolder', defaultPath),
  openPathInExplorer: (targetPath: string): Promise<void> =>
    ipcRenderer.invoke('shell:openPath', targetPath),
  readImageDataUrl: (filePath: string): Promise<string | null> =>
    ipcRenderer.invoke('fs:readImageDataUrl', filePath),

  // AGY CLI
  getAgyStatus: (): Promise<{ available: boolean; version: string; error?: string }> =>
    ipcRenderer.invoke('agy:status'),
  sendAgyPrompt: (req: AgyPromptRequest): Promise<{ runId: string }> =>
    ipcRenderer.invoke('agy:prompt', req),
  abortAgyRun: (runId: string): Promise<boolean> => ipcRenderer.invoke('agy:abort', runId),
  onAgyStream: (cb: (ev: AgyStreamEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgyStreamEvent) => cb(payload);
    ipcRenderer.on('agy:stream', handler);
    return () => ipcRenderer.removeListener('agy:stream', handler);
  },

  // Sessions
  listSessions: (): Promise<ChatSessionMeta[]> => ipcRenderer.invoke('sessions:list'),
  upsertSession: (session: ChatSessionMeta): Promise<ChatSessionMeta[]> =>
    ipcRenderer.invoke('sessions:upsert', session),
  deleteSession: (id: string): Promise<ChatSessionMeta[]> =>
    ipcRenderer.invoke('sessions:delete', id),

  // Taste-Builder & Frontend Builder
  runTasteAudit: (opts: TasteRunOptions): Promise<TasteReport> =>
    ipcRenderer.invoke('taste:run', opts),
  runFrontendPlan: (opts: FrontendPlanOptions): Promise<FrontendPlanResult> =>
    ipcRenderer.invoke('taste:plan', opts),
  initTasteStack: (targetDir: string): Promise<TasteInitResult> =>
    ipcRenderer.invoke('taste:init', targetDir),
  onTasteLog: (cb: (line: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, line: string) => cb(line);
    ipcRenderer.on('taste:log', handler);
    return () => ipcRenderer.removeListener('taste:log', handler);
  },

  // Shared web-app / Bob backend API proxy
  apiRequest: <T = unknown>(req: ApiProxyRequest): Promise<ApiProxyResponse<T>> =>
    ipcRenderer.invoke('backend:request', req),

  // Ollama & VS Code Offline Bridge
  getOllamaStatus: (): Promise<OllamaStatus> => ipcRenderer.invoke('ollama:status'),
  startOllama: (): Promise<OllamaStatus> => ipcRenderer.invoke('ollama:start'),
  pullOllamaModel: (model: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ollama:pull', model),
  onOllamaPullProgress: (cb: (msg: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, msg: string) => cb(msg);
    ipcRenderer.on('ollama:pullProgress', handler);
    return () => ipcRenderer.removeListener('ollama:pullProgress', handler);
  },
  sendOllamaChat: (req: OllamaChatRequest): Promise<{ runId: string }> =>
    ipcRenderer.invoke('ollama:chat', req),
  abortOllamaChat: (runId: string): Promise<boolean> => ipcRenderer.invoke('ollama:abort', runId),
  onOllamaStream: (cb: (ev: OllamaStreamEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, ev: OllamaStreamEvent) => cb(ev);
    ipcRenderer.on('ollama:stream', handler);
    return () => ipcRenderer.removeListener('ollama:stream', handler);
  },
  getVsCodeStatus: (): Promise<VsCodeStatus> => ipcRenderer.invoke('vscode:status'),
  openInVsCode: (targetDir: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('vscode:open', targetDir),
  syncOllamaToVsCode: (payload: {
    model: string;
    workspaceDir?: string;
  }): Promise<{ ok: boolean; filesWritten: string[]; error?: string }> =>
    ipcRenderer.invoke('vscode:syncOllama', payload),

  // Security Lab (Exposure/Google Dork + PentAGI Docker)
  runExposureCheck: (url: string): Promise<ExposureAuditResult> =>
    ipcRenderer.invoke('security:exposureCheck', url),
  getPentagiStatus: (): Promise<PentagiStatus> => ipcRenderer.invoke('pentagi:status'),
  launchDockerDesktop: (): Promise<PentagiStatus> => ipcRenderer.invoke('pentagi:launchDocker'),
  startPentagi: (): Promise<PentagiStatus> => ipcRenderer.invoke('pentagi:start'),
  stopPentagi: (): Promise<PentagiStatus> => ipcRenderer.invoke('pentagi:stop'),

  // Screaming Frog desktop launcher (optional local tool)
  openInScreamingFrog: (
    url: string,
  ): Promise<{ launched: boolean; exe?: string; error?: string }> =>
    ipcRenderer.invoke('seo:openScreamingFrog', url),
};

contextBridge.exposeInMainWorld('bobDesktop', desktopApi);
