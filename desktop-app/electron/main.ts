import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { abortAllAgyRuns, abortAgyRun, checkAgyStatus, runAgyPrompt } from './agy-bridge';
import { proxyBackendApi } from './backend-client';
import { DesktopStore } from './settings-store';
import { runTasteBuilderAudit } from './taste-runner';
import type {
  AgyPromptRequest,
  ApiProxyRequest,
  ChatSessionMeta,
  DesktopSettings,
  TasteRunOptions,
} from './types';

let mainWindow: BrowserWindow | null = null;
let store: DesktopStore;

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
      sandbox: false,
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
    const res = await dialog.showOpenDialog(mainWindow!, {
      defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      await shell.openPath(path.resolve(targetPath));
    }
  });

  ipcMain.handle('fs:readImageDataUrl', async (_e, filePath: string) => {
    try {
      const resolved = path.resolve(filePath);
      if (!fs.existsSync(resolved)) return null;
      const ext = path.extname(resolved).toLowerCase().replace('.', '') || 'png';
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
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
      mainWindow?.webContents.send('agy:stream', ev);
    });
    return { runId };
  });

  ipcMain.handle('agy:abort', (_e, runId: string) => abortAgyRun(runId));

  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle('sessions:upsert', (_e, session: ChatSessionMeta) => store.upsertSession(session));
  ipcMain.handle('sessions:delete', (_e, id: string) => store.deleteSession(id));

  ipcMain.handle('taste:run', (_e, opts: TasteRunOptions) => {
    const s = store.getSettings();
    return runTasteBuilderAudit(opts, s.tasteBuilderPath, (line) => {
      mainWindow?.webContents.send('taste:log', line);
    });
  });

  ipcMain.handle('backend:request', (_e, req: ApiProxyRequest) => {
    const s = store.getSettings();
    return proxyBackendApi(s.backendUrl, req);
  });

  ipcMain.handle('seo:openScreamingFrog', async (_e, targetUrl: string) => {
    const candidates = [
      'C:\\Program Files (x86)\\Screaming Frog SEO Spider\\ScreamingFrogSEOSpider.exe',
      'C:\\Program Files\\Screaming Frog SEO Spider\\ScreamingFrogSEOSpider.exe',
    ];
    const exe = candidates.find((p) => fs.existsSync(p));
    if (!exe) {
      return { launched: false, error: 'Screaming Frog SEO Spider not found on this PC.' };
    }
    try {
      const child = spawn(exe, ['--crawl', targetUrl], {
        detached: true,
        stdio: 'ignore',
      });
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
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
