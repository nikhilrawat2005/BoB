import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgyPromptRequest,
  AgyStreamEvent,
  ApiProxyRequest,
  ApiProxyResponse,
  ChatSessionMeta,
  DesktopSettings,
  FrontendPlanOptions,
  FrontendPlanResult,
  TasteInitResult,
  TasteReport,
  TasteRunOptions,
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

  // Screaming Frog desktop launcher (optional local tool)
  openInScreamingFrog: (
    url: string,
  ): Promise<{ launched: boolean; exe?: string; error?: string }> =>
    ipcRenderer.invoke('seo:openScreamingFrog', url),
};

contextBridge.exposeInMainWorld('bobDesktop', desktopApi);
