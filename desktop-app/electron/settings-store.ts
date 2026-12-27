import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChatSessionMeta, DesktopSettings } from './types';

const DEFAULT_TASTE_PATH = path.join(
  os.homedir(),
  'OneDrive',
  'Desktop',
  'Nikhil PROJECT',
  'frontend-taste-stack',
  'bin',
  'taste-beast.mjs',
);

function resolveDefaultWorkspace(): string {
  if (app?.isPackaged) {
    try {
      return app.getPath('documents') || os.homedir();
    } catch {
      return os.homedir();
    }
  }
  return path.resolve(__dirname, '..', '..');
}

function getBaseDefaultSettings(): DesktopSettings {
  return {
    backendUrl: 'https://bob-jade-tau.vercel.app',
    tasteBuilderPath: fs.existsSync(DEFAULT_TASTE_PATH) ? DEFAULT_TASTE_PATH : '',
    agyExecutable: 'agy',
    defaultWorkspace: resolveDefaultWorkspace(),
    theme: 'dark',
    agyMode: 'accept-edits',
    agyEffort: 'medium',
    agyModel: '',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'qwen2.5-coder:7b',
    lastEmail: '',
  };
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown) {
  ensureDir(path.dirname(filePath));
  const unique = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}`;
  const tmp = `${filePath}.${unique}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export class DesktopStore {
  private readonly settingsPath: string;
  private readonly sessionsPath: string;

  constructor(userDataDir: string) {
    ensureDir(userDataDir);
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.sessionsPath = path.join(userDataDir, 'sessions.json');
  }

  getSettings(): DesktopSettings {
    const saved = readJsonSafe<Partial<DesktopSettings>>(this.settingsPath, {});
    return { ...getBaseDefaultSettings(), ...saved };
  }

  saveSettings(patch: Partial<DesktopSettings>): DesktopSettings {
    const merged = { ...this.getSettings(), ...patch };
    writeJsonAtomic(this.settingsPath, merged);
    return merged;
  }

  listSessions(): ChatSessionMeta[] {
    const list = readJsonSafe<ChatSessionMeta[]>(this.sessionsPath, []);
    return Array.isArray(list) ? list : [];
  }

  upsertSession(session: ChatSessionMeta): ChatSessionMeta[] {
    const current = this.listSessions();
    const idx = current.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      current[idx] = session;
    } else {
      current.unshift(session);
    }
    const sorted = [...current].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    writeJsonAtomic(this.sessionsPath, sorted);
    return sorted;
  }

  deleteSession(sessionId: string): ChatSessionMeta[] {
    const next = this.listSessions().filter((s) => s.id !== sessionId);
    writeJsonAtomic(this.sessionsPath, next);
    return next;
  }
}
