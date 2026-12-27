import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  OllamaChatRequest,
  OllamaModelInfo,
  OllamaStatus,
  OllamaStreamEvent,
  VsCodeStatus,
} from './types';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const activeControllers = new Map<string, AbortController>();

function normalizeBaseUrl(url?: string): string {
  return String(url || DEFAULT_OLLAMA_URL).trim().replace(/\/+$/, '') || DEFAULT_OLLAMA_URL;
}

function runCli(
  command: string,
  args: string[],
  timeoutMs = 8000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
    const child = spawn(command, args, { windowsHide: true, shell: useShell });
    let stdout = '';
    let stderr = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill(); } catch {}
      resolve({ ok: false, stdout, stderr: stderr || 'Timeout' });
    }, timeoutMs);

    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: e.message });
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr });
    });
  });
}

function resolveOllamaExe(): string {
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    const candidate = path.join(localApp, 'Programs', 'Ollama', 'ollama.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'ollama';
}

function resolveCodeCmd(): string {
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    const candidate = path.join(localApp, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'code';
}

export async function getOllamaStatus(baseUrlRaw?: string): Promise<OllamaStatus> {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const exe = resolveOllamaExe();
  const verRes = await runCli(exe, ['--version'], 4000);
  const installed = verRes.ok || fs.existsSync(exe);
  const version = (verRes.stdout || verRes.stderr || '').trim().replace(/^ollama version is\s*/i, '');

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(`${baseUrl}/api/tags`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) {
      return {
        installed,
        running: false,
        version,
        baseUrl,
        models: [],
        error: `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      models?: Array<{ name?: string; size?: number; modified_at?: string }>;
    };
    const models: OllamaModelInfo[] = (data.models || []).map((m) => ({
      name: String(m.name || ''),
      sizeBytes: Number(m.size || 0),
      modifiedAt: m.modified_at,
    }));
    return {
      installed: true,
      running: true,
      version,
      baseUrl,
      models,
    };
  } catch (err) {
    return {
      installed,
      running: false,
      version,
      baseUrl,
      models: [],
      error: err instanceof Error ? err.message : 'Ollama server not running',
    };
  }
}

export async function startOllamaDaemon(baseUrlRaw?: string): Promise<OllamaStatus> {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const pre = await getOllamaStatus(baseUrl);
  if (pre.running) return pre;

  const exe = resolveOllamaExe();
  try {
    const child = spawn(exe, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // ignore spawn error; status check below reports state
  }

  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const st = await getOllamaStatus(baseUrl);
    if (st.running) return st;
  }
  return getOllamaStatus(baseUrl);
}

export async function pullOllamaModel(
  model: string,
  baseUrlRaw?: string,
  onProgress?: (msg: string) => void,
): Promise<{ ok: boolean; error?: string }> {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const cleanModel = String(model || '').trim();
  if (!cleanModel) return { ok: false, error: 'Model name is required.' };

  try {
    const res = await fetch(`${baseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cleanModel, stream: true }),
    });
    if (!res.ok || !res.body) {
      return { ok: false, error: `Ollama pull failed (HTTP ${res.status})` };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const obj = JSON.parse(trimmed) as { status?: string; total?: number; completed?: number; error?: string };
          if (obj.error) return { ok: false, error: obj.error };
          if (obj.status) {
            const pct =
              obj.total && obj.completed
                ? ` (${Math.round((obj.completed / obj.total) * 100)}%)`
                : '';
            onProgress?.(`${obj.status}${pct}`);
          }
        } catch {
          // ignore partial JSON line
        }
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Pull failed' };
  }
}

function buildLocalWorkspaceSnapshot(workspaceDir?: string): string {
  if (!workspaceDir || !fs.existsSync(workspaceDir)) return '';
  try {
    const abs = path.resolve(workspaceDir);
    const entries = fs
      .readdirSync(abs, { withFileTypes: true })
      .filter((e) => !['node_modules', '.git', 'dist', 'build', '.next', 'release'].includes(e.name))
      .slice(0, 40)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));

    const parts = [`Active Local Workspace: ${abs}`, `Top-level entries: ${entries.join(', ')}`];
    for (const keyFile of ['package.json', 'README.md']) {
      const fp = path.join(abs, keyFile);
      if (fs.existsSync(fp)) {
        const content = fs.readFileSync(fp, 'utf8').slice(0, 2500);
        parts.push(`\n--- ${keyFile} ---\n${content}`);
      }
    }
    return parts.join('\n');
  } catch {
    return '';
  }
}

export function abortOllamaChat(runId: string): boolean {
  const ctrl = activeControllers.get(runId);
  if (!ctrl) return false;
  ctrl.abort();
  activeControllers.delete(runId);
  return true;
}

export function abortAllOllamaChats() {
  for (const ctrl of activeControllers.values()) {
    ctrl.abort();
  }
  activeControllers.clear();
}

export function startOllamaChat(
  req: OllamaChatRequest,
  baseUrlRaw: string | undefined,
  onEvent: (ev: OllamaStreamEvent) => void,
): { runId: string } {
  const runId = crypto.randomUUID();
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const ctrl = new AbortController();
  activeControllers.set(runId, ctrl);

  void (async () => {
    onEvent({ runId, type: 'start' });
    try {
      const systemLines = [
        'You are Bob Offline (powered by local Ollama). Be concise, accurate, and practical.',
      ];
      if (req.includeContext && req.workspaceDir) {
        const snap = buildLocalWorkspaceSnapshot(req.workspaceDir);
        if (snap) systemLines.push(`\nWorkspace Context:\n${snap}`);
      }

      const messages = [
        { role: 'system' as const, content: systemLines.join('\n') },
        ...req.messages.filter((m) => m.role !== 'system'),
      ];

      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: req.model,
          messages,
          stream: true,
        }),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        onEvent({
          runId,
          type: 'error',
          error: errText || `Ollama returned HTTP ${res.status}`,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const obj = JSON.parse(trimmed) as {
              message?: { content?: string };
              done?: boolean;
              error?: string;
            };
            if (obj.error) {
              onEvent({ runId, type: 'error', error: obj.error });
              return;
            }
            if (obj.message?.content) {
              onEvent({ runId, type: 'delta', text: obj.message.content });
            }
          } catch {
            // ignore partial JSON line
          }
        }
      }
      onEvent({ runId, type: 'done' });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        onEvent({ runId, type: 'done' });
      } else {
        onEvent({
          runId,
          type: 'error',
          error: err instanceof Error ? err.message : 'Ollama chat failed',
        });
      }
    } finally {
      activeControllers.delete(runId);
    }
  })();

  return { runId };
}

export async function getVsCodeStatus(): Promise<VsCodeStatus> {
  const codeCmd = resolveCodeCmd();
  const ver = await runCli(codeCmd, ['--version'], 4000);
  if (!ver.ok) {
    return {
      installed: false,
      version: '',
      extensions: [],
      hasRooCode: false,
      hasContinue: false,
    };
  }
  const extRes = await runCli(codeCmd, ['--list-extensions'], 6000);
  const extensions = extRes.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lower = extensions.map((e) => e.toLowerCase());
  return {
    installed: true,
    version: ver.stdout.split(/\r?\n/)[0] || '',
    extensions,
    hasRooCode: lower.some((e) => e.includes('roo-cline') || e.includes('roo-code')),
    hasContinue: lower.some((e) => e.includes('continue.continue')),
  };
}

export async function openFolderInVsCode(targetDir: string): Promise<{ ok: boolean; error?: string }> {
  const abs = path.resolve(targetDir);
  if (!fs.existsSync(abs)) {
    return { ok: false, error: `Folder not found: ${abs}` };
  }
  const codeCmd = resolveCodeCmd();
  const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(codeCmd);
  try {
    const child = spawn(codeCmd, [abs], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: useShell,
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to launch VS Code' };
  }
}

export async function syncOllamaConfigToVsCode(
  model: string,
  baseUrlRaw?: string,
  workspaceDir?: string,
): Promise<{ ok: boolean; filesWritten: string[]; error?: string }> {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const cleanModel = String(model || 'qwen2.5-coder:7b').trim();
  const filesWritten: string[] = [];

  try {
    // 1. Write Continue local config (~/.continue/config.json) if user uses Continue
    const homeDir = process.env.USERPROFILE || process.env.HOME || '';
    if (homeDir) {
      const contDir = path.join(homeDir, '.continue');
      const contFile = path.join(contDir, 'config.json');
      if (!fs.existsSync(contFile)) {
        fs.mkdirSync(contDir, { recursive: true });
        fs.writeFileSync(
          contFile,
          JSON.stringify(
            {
              models: [
                {
                  title: `Ollama (${cleanModel})`,
                  provider: 'ollama',
                  model: cleanModel,
                  apiBase: baseUrl,
                },
              ],
            },
            null,
            2,
          ),
          'utf8',
        );
        filesWritten.push(contFile);
      }
    }

    // 2. Write workspace-level VS Code Roo/Ollama preset (.vscode/bob-ollama.json) if workspace exists
    if (workspaceDir && fs.existsSync(workspaceDir)) {
      const vsDir = path.join(path.resolve(workspaceDir), '.vscode');
      fs.mkdirSync(vsDir, { recursive: true });
      const presetFile = path.join(vsDir, 'bob-ollama.json');
      fs.writeFileSync(
        presetFile,
        JSON.stringify(
          {
            provider: 'ollama',
            ollamaBaseUrl: baseUrl,
            model: cleanModel,
            offlineReady: true,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
        'utf8',
      );
      filesWritten.push(presetFile);
    }

    return { ok: true, filesWritten };
  } catch (err) {
    return {
      ok: false,
      filesWritten,
      error: err instanceof Error ? err.message : 'Failed to sync VS Code config',
    };
  }
}
