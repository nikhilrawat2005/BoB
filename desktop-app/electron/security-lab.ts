import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ExposureAuditResult,
  ExposureCheckItem,
  GoogleDorkQuery,
  PentagiStatus,
} from './types';

const DEFAULT_PENTAGI_DIR = path.join(
  os.homedir(),
  'OneDrive',
  'Desktop',
  'not open daily',
  'install',
  'pentagi-lab',
);

const PENTAGI_UI_URL = 'https://localhost:8443';

function runCmd(
  command: string,
  args: string[],
  cwd?: string,
  timeoutMs = 15000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: cwd && fs.existsSync(cwd) ? cwd : undefined,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill(); } catch {}
      resolve({ ok: false, stdout, stderr: stderr || 'Command timed out' });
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

async function probePath(url: string): Promise<{ status: number; bodySnippet: string; headers: Headers | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Bob-Studio-Security-Audit/1.0' },
    });
    const text = await res.text().catch(() => '');
    return { status: res.status, bodySnippet: text.slice(0, 600), headers: res.headers };
  } catch {
    return { status: 0, bodySnippet: '', headers: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function runExposureAndDorkCheck(rawUrl: string): Promise<ExposureAuditResult> {
  const trimmed = String(rawUrl || '').trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const origin = parsed.origin;
  const host = parsed.hostname.replace(/^www\./i, '');
  const checks: ExposureCheckItem[] = [];

  // 1. Security Headers Check on root URL
  const rootRes = await probePath(origin);
  if (rootRes.status === 0 || !rootRes.headers) {
    checks.push({
      label: 'Reachability',
      target: origin,
      status: 'warn',
      detail: 'Could not reach target URL within 5s timeout.',
    });
  } else {
    const h = rootRes.headers;
    const missingHeaders = [
      !h.get('content-security-policy') && 'Content-Security-Policy',
      !h.get('x-frame-options') && 'X-Frame-Options',
      !h.get('x-content-type-options') && 'X-Content-Type-Options',
      parsed.protocol === 'https:' && !h.get('strict-transport-security') && 'Strict-Transport-Security',
    ].filter(Boolean) as string[];

    checks.push({
      label: 'Security Headers',
      target: origin,
      status: missingHeaders.length >= 3 ? 'warn' : 'ok',
      detail: missingHeaders.length
        ? `Missing: ${missingHeaders.join(', ')}`
        : 'Core security headers present.',
    });
  }

  // 2. Sensitive Public Path Probes (non-destructive)
  const sensitiveProbes = [
    { label: 'Exposed .env', path: '/.env', signature: /(?:API_KEY|SECRET|PASSWORD|TOKEN|DATABASE_URL)=/i },
    { label: 'Exposed .git/config', path: '/.git/config', signature: /\[core\]|\[remote\s+"origin"\]/i },
    { label: 'Exposed package.json', path: '/package.json', signature: /"dependencies"\s*:/i },
    { label: 'Robots.txt', path: '/robots.txt', signature: /user-agent:/i },
    { label: 'Sitemap.xml', path: '/sitemap.xml', signature: /<urlset|<sitemapindex/i },
  ];

  const probeResults = await Promise.all(
    sensitiveProbes.map(async (p) => {
      const r = await probePath(`${origin}${p.path}`);
      return { ...p, ...r };
    }),
  );

  for (const r of probeResults) {
    if (r.path === '/robots.txt' || r.path === '/sitemap.xml') {
      const ok = r.status === 200 && r.signature.test(r.bodySnippet);
      checks.push({
        label: r.label,
        target: `${origin}${r.path}`,
        status: ok ? 'ok' : 'warn',
        detail: ok ? 'Found (HTTP 200)' : `Not found or empty (HTTP ${r.status || 'err'})`,
      });
      continue;
    }

    const leaked = r.status === 200 && r.signature.test(r.bodySnippet);
    checks.push({
      label: r.label,
      target: `${origin}${r.path}`,
      status: leaked ? 'critical' : 'ok',
      detail: leaked
        ? `CRITICAL: ${r.path} appears publicly readable (HTTP 200)!`
        : `Protected (HTTP ${r.status || 'blocked'})`,
    });
  }

  // 3. Google Dork Audit Queries
  const dorkSpecs = [
    {
      label: 'Exposed Secrets & Configs',
      query: `site:${host} ext:env OR ext:sql OR ext:bak OR ext:log OR ext:yml`,
    },
    {
      label: 'Admin & Login Panels',
      query: `site:${host} inurl:admin OR inurl:login OR inurl:dashboard`,
    },
    {
      label: 'Open Directory Listings',
      query: `site:${host} intitle:"index of" OR "parent directory"`,
    },
    {
      label: 'API & Debug Endpoints',
      query: `site:${host} inurl:api OR inurl:swagger OR inurl:graphql`,
    },
  ];

  const dorks: GoogleDorkQuery[] = dorkSpecs.map((d) => ({
    label: d.label,
    query: d.query,
    searchUrl: `https://www.google.com/search?q=${encodeURIComponent(d.query)}`,
  }));

  return {
    url: origin,
    host,
    checkedAt: new Date().toISOString(),
    checks,
    dorks,
  };
}

export async function getPentagiStatus(labDir = DEFAULT_PENTAGI_DIR): Promise<PentagiStatus> {
  const labExists = fs.existsSync(path.join(labDir, 'docker-compose.yml'));
  const dockerCheck = await runCmd('docker', ['info', '--format', '{{.ServerVersion}}'], labDir, 6000);
  if (!dockerCheck.ok) {
    return {
      labExists,
      labDir,
      dockerRunning: false,
      running: false,
      containers: [],
      uiUrl: PENTAGI_UI_URL,
      error: 'Docker Desktop is not running. Start Docker Desktop first.',
    };
  }

  if (!labExists) {
    return {
      labExists: false,
      labDir,
      dockerRunning: true,
      running: false,
      containers: [],
      uiUrl: PENTAGI_UI_URL,
      error: `PentAGI docker-compose.yml not found in ${labDir}`,
    };
  }

  const ps = await runCmd(
    'docker',
    ['compose', 'ps', '--status', 'running', '--format', '{{.Name}}'],
    labDir,
    8000,
  );
  const containers = ps.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    labExists: true,
    labDir,
    dockerRunning: true,
    running: containers.length > 0,
    containers,
    uiUrl: PENTAGI_UI_URL,
  };
}

function resolveDockerDesktopExe(): string | null {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DockerDesktop', 'Docker Desktop.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

export async function launchDockerDesktop(labDir = DEFAULT_PENTAGI_DIR): Promise<PentagiStatus> {
  const current = await getPentagiStatus(labDir);
  if (current.dockerRunning) return current;

  const exe = resolveDockerDesktopExe();
  if (!exe) {
    return {
      ...current,
      error: 'Docker Desktop executable not found. Please open Docker Desktop manually.',
    };
  }

  try {
    const child = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
  } catch (err) {
    return {
      ...current,
      error: err instanceof Error ? err.message : 'Failed to launch Docker Desktop.',
    };
  }

  // Wait up to 24s for Docker daemon to become ready
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const st = await getPentagiStatus(labDir);
    if (st.dockerRunning) return st;
  }

  const finalSt = await getPentagiStatus(labDir);
  if (!finalSt.dockerRunning) {
    return {
      ...finalSt,
      error: 'Docker Desktop launched and is still starting up (~15-30s). Click Refresh or Start PentAGI again.',
    };
  }
  return finalSt;
}

export async function startPentagiLab(labDir = DEFAULT_PENTAGI_DIR): Promise<PentagiStatus> {
  let pre = await getPentagiStatus(labDir);
  if (!pre.labExists) return pre;
  if (!pre.dockerRunning) {
    pre = await launchDockerDesktop(labDir);
    if (!pre.dockerRunning) return pre;
  }
  if (pre.running) return pre;

  const up = await runCmd('docker', ['compose', 'up', '-d'], labDir, 180000);
  const post = await getPentagiStatus(labDir);
  if (!up.ok && !post.running) {
    return { ...post, error: up.stderr.trim() || up.stdout.trim() || 'Failed to start PentAGI' };
  }
  return post;
}

export async function stopPentagiLab(labDir = DEFAULT_PENTAGI_DIR): Promise<PentagiStatus> {
  const pre = await getPentagiStatus(labDir);
  if (!pre.dockerRunning || !pre.labExists) return pre;

  const down = await runCmd('docker', ['compose', 'down'], labDir, 60000);
  const post = await getPentagiStatus(labDir);
  if (!down.ok) {
    return { ...post, error: down.stderr.trim() || down.stdout.trim() || 'Failed to stop PentAGI' };
  }
  return post;
}
