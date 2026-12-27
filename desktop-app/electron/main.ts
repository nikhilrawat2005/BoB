import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abortAllAgyRuns, abortAgyRun, checkAgyStatus, runAgyPrompt } from './agy-bridge';
import { proxyBackendApi } from './backend-client';
import { DesktopStore } from './settings-store';
import {
  abortAllTasteRuns,
  initTasteStackInProject,
  runFrontendTastePlan,
  runTasteBuilderAudit,
} from './taste-runner';
import {
  abortAllOllamaChats,
  abortOllamaChat,
  getOllamaStatus,
  getVsCodeStatus,
  openFolderInVsCode,
  pullOllamaModel,
  startOllamaChat,
  startOllamaDaemon,
  syncOllamaConfigToVsCode,
} from './ollama-bridge';
import {
  getPentagiStatus,
  launchDockerDesktop,
  runExposureAndDorkCheck,
  startPentagiLab,
  stopPentagiLab,
} from './security-lab';
import type {
  AgyPromptRequest,
  ApiProxyRequest,
  ChatSessionMeta,
  DesktopSettings,
  FrontendPlanOptions,
  OllamaChatRequest,
  TasteRunOptions,
} from './types';

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const BLOCKED_OPEN_EXTS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.msi',
  '.msp',
  '.com',
  '.scr',
  '.pif',
  '.hta',
  '.cpl',
  '.lnk',
]);

let mainWindow: BrowserWindow | null = null;
let store: DesktopStore;
let lastTasteTargetDir: string | null = null;
const pickedFolders = new Set<string>();

function resolveCanonical(targetPath: string): string {
  const abs = path.resolve(targetPath);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

function isPathInside(candidate: string, root: string): boolean {
  const normCand = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
  const rel = path.relative(normRoot, normCand);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function getAllowedImageRoots(): string[] {
  const roots = [os.tmpdir()];
  const s = store?.getSettings();
  if (s?.defaultWorkspace) roots.push(s.defaultWorkspace);
  if (lastTasteTargetDir) roots.push(lastTasteTargetDir);
  for (const dir of pickedFolders) roots.push(dir);
  return roots.map(resolveCanonical);
}

function getAllowedOpenRoots(): string[] {
  const roots = [...getAllowedImageRoots(), app.getPath('userData')];
  try {
    roots.push(app.getPath('documents'));
  } catch {
    // ignore if documents unavailable
  }
  return roots.map(resolveCanonical);
}

function sendToMainWindow(channel: string, payload: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0b0d10',
    title: 'Bob Studio - Desktop Workstation',
    icon: path.join(__dirname, '..', app.isPackaged ? 'dist' : 'public', 'logo.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Restrict external links to OS browser cleanly
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5179');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:save', (_e, patch: Partial<DesktopSettings>) => store.saveSettings(patch));

  ipcMain.handle('dialog:pickFolder', async (_e, defaultPath?: string) => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    pickedFolders.add(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    if (!targetPath || typeof targetPath !== 'string') return;
    const resolved = resolveCanonical(targetPath);
    if (!fs.existsSync(resolved)) return;
    const ext = path.extname(resolved).toLowerCase();
    if (BLOCKED_OPEN_EXTS.has(ext)) return;
    const allowed = getAllowedOpenRoots().some((root) => isPathInside(resolved, root));
    if (!allowed) return;
    await shell.openPath(resolved);
  });

  ipcMain.handle('fs:readImageDataUrl', async (_e, filePath: string) => {
    try {
      if (!filePath || typeof filePath !== 'string') return null;
      const resolved = resolveCanonical(filePath);
      const ext = path.extname(resolved).toLowerCase();
      const mime = ALLOWED_IMAGE_MIME[ext];
      if (!mime) return null;
      const allowed = getAllowedImageRoots().some((root) => isPathInside(resolved, root));
      if (!allowed) return null;
      if (!fs.existsSync(resolved)) return null;
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) return null;
      const buf = fs.readFileSync(resolved);
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  });

  ipcMain.handle('agy:status', () => {
    const s = store.getSettings();
    return checkAgyStatus(s.agyExecutable);
  });

  ipcMain.handle('agy:prompt', (_e, req: AgyPromptRequest) => {
    const s = store.getSettings();
    const { runId } = runAgyPrompt(req, s.agyExecutable, (ev) => {
      sendToMainWindow('agy:stream', ev);
    });
    return { runId };
  });

  ipcMain.handle('agy:abort', (_e, runId: string) => abortAgyRun(runId));

  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle('sessions:upsert', (_e, session: ChatSessionMeta) => store.upsertSession(session));
  ipcMain.handle('sessions:delete', (_e, id: string) => store.deleteSession(id));

  ipcMain.handle('taste:run', (_e, opts: TasteRunOptions) => {
    const s = store.getSettings();
    if (opts?.targetDir) {
      lastTasteTargetDir = path.resolve(opts.targetDir);
    }
    return runTasteBuilderAudit(opts, s.tasteBuilderPath, (line) => {
      sendToMainWindow('taste:log', line);
    });
  });

  ipcMain.handle('taste:plan', (_e, opts: FrontendPlanOptions) => {
    const s = store.getSettings();
    if (opts?.targetDir) {
      lastTasteTargetDir = path.resolve(opts.targetDir);
    }
    return runFrontendTastePlan(opts, s.tasteBuilderPath, (line) => {
      sendToMainWindow('taste:log', line);
    });
  });

  ipcMain.handle('taste:init', (_e, targetDir: string) => {
    const s = store.getSettings();
    if (targetDir) {
      lastTasteTargetDir = path.resolve(targetDir);
    }
    return initTasteStackInProject(targetDir, s.tasteBuilderPath, (line) => {
      sendToMainWindow('taste:log', line);
    });
  });

  // Ollama & VS Code Offline Bridge
  ipcMain.handle('ollama:status', () => {
    const s = store.getSettings();
    return getOllamaStatus(s.ollamaBaseUrl);
  });

  ipcMain.handle('ollama:start', () => {
    const s = store.getSettings();
    return startOllamaDaemon(s.ollamaBaseUrl);
  });

  ipcMain.handle('ollama:pull', (_e, model: string) => {
    const s = store.getSettings();
    return pullOllamaModel(model, s.ollamaBaseUrl, (msg) => {
      sendToMainWindow('ollama:pullProgress', msg);
    });
  });

  ipcMain.handle('ollama:chat', (_e, req: OllamaChatRequest) => {
    const s = store.getSettings();
    return startOllamaChat(req, s.ollamaBaseUrl, (ev) => {
      sendToMainWindow('ollama:stream', ev);
    });
  });

  ipcMain.handle('ollama:abort', (_e, runId: string) => abortOllamaChat(runId));

  ipcMain.handle('vscode:status', () => getVsCodeStatus());

  ipcMain.handle('vscode:open', (_e, targetDir: string) => openFolderInVsCode(targetDir));

  ipcMain.handle('vscode:syncOllama', (_e, payload: { model: string; workspaceDir?: string }) => {
    const s = store.getSettings();
    return syncOllamaConfigToVsCode(payload.model, s.ollamaBaseUrl, payload.workspaceDir);
  });

  // Security Lab (Exposure/Google Dork + PentAGI Docker)
  ipcMain.handle('security:exposureCheck', (_e, url: string) => runExposureAndDorkCheck(url));
  ipcMain.handle('pentagi:status', () => getPentagiStatus());
  ipcMain.handle('pentagi:launchDocker', () => launchDockerDesktop());
  ipcMain.handle('pentagi:start', () => startPentagiLab());
  ipcMain.handle('pentagi:stop', () => stopPentagiLab());

  ipcMain.handle('backend:request', (_e, req: ApiProxyRequest) => {
    const s = store.getSettings();
    return proxyBackendApi(s.backendUrl, req);
  });

  ipcMain.handle('seo:openScreamingFrog', async (_e, targetUrl: string) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(String(targetUrl || '').trim());
    } catch {
      return { launched: false, error: 'Invalid URL provided.' };
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return { launched: false, error: 'Only http:// and https:// URLs are supported.' };
    }

    const candidates = [
      'C:\\Program Files (x86)\\Screaming Frog SEO Spider\\ScreamingFrogSEOSpider.exe',
      'C:\\Program Files\\Screaming Frog SEO Spider\\ScreamingFrogSEOSpider.exe',
    ];
    const exe = candidates.find((p) => fs.existsSync(p));
    if (!exe) {
      return { launched: false, error: 'Screaming Frog SEO Spider not found on this PC.' };
    }
    try {
      const child = spawn(exe, ['--crawl', parsedUrl.toString()], {
        detached: true,
        stdio: 'ignore',
      });
      child.on('error', () => {});
      child.unref();
      return { launched: true, exe };
    } catch (err) {
      return { launched: false, error: err instanceof Error ? err.message : 'Launch failed' };
    }
  });
}

app.whenReady().then(() => {
  store = new DesktopStore(app.getPath('userData'));
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  abortAllAgyRuns();
  abortAllTasteRuns();
  abortAllOllamaChats();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
