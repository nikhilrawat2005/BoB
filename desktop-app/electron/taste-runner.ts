import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  FrontendPlanOptions,
  FrontendPlanResult,
  TasteFinding,
  TasteInitResult,
  TasteReport,
  TasteRunOptions,
} from './types';

interface ActiveTasteRun {
  child: ChildProcess;
  aborted: boolean;
}

const activeTasteRuns = new Set<ActiveTasteRun>();

export function abortAllTasteRuns() {
  for (const run of activeTasteRuns) {
    run.aborted = true;
    try {
      if (process.platform === 'win32' && run.child.pid) {
        const killer = spawn('taskkill', ['/PID', String(run.child.pid), '/T', '/F'], {
          windowsHide: true,
        });
        killer.on('error', () => {});
      } else {
        run.child.kill('SIGTERM');
      }
    } catch {
      // ignore cleanup error
    }
  }
  activeTasteRuns.clear();
}

function resolveTasteCli(customPath?: string): string {
  if (customPath && fs.existsSync(customPath)) return customPath;
  const candidate = path.resolve(
    process.env.USERPROFILE || '',
    'OneDrive',
    'Desktop',
    'Nikhil PROJECT',
    'frontend-taste-stack',
    'bin',
    'taste-beast.mjs',
  );
  if (fs.existsSync(candidate)) return candidate;
  throw new Error(
    'Taste-Builder CLI not found. Set its path to frontend-taste-stack/bin/taste-beast.mjs in Settings.',
  );
}

function normalizeTasteReport(raw: unknown, targetDir: string): TasteReport {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const nestedSections = ['security', 'frontend', 'buildAssets', 'browser'] as const;
  const collected: unknown[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (items: unknown[]) => {
    for (const item of items) {
      if (item && typeof item === 'object') {
        const f = item as Record<string, unknown>;
        const dedupKey = `${f.id ?? ''}|${f.rule ?? ''}|${f.title ?? f.message ?? ''}|${f.file ?? ''}|${f.line ?? ''}`;
        if (dedupKey !== '||||') {
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);
        }
      }
      collected.push(item);
    }
  };

  if (Array.isArray(obj.findings)) {
    pushUnique(obj.findings);
  }
  for (const secKey of nestedSections) {
    const sec = obj[secKey];
    if (sec && typeof sec === 'object') {
      const secObj = sec as Record<string, unknown>;
      if (Array.isArray(secObj.findings)) pushUnique(secObj.findings);
      if (Array.isArray(secObj.allFindings)) pushUnique(secObj.allFindings);
      if (Array.isArray(secObj.issues)) pushUnique(secObj.issues);
    }
  }

  const findings: TasteFinding[] = collected.map((item, idx) => {
    const f = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      id: String(f.id || `finding-${idx + 1}`),
      title: String(f.title || f.rule || f.message || 'Finding'),
      severity: String(f.severity || 'medium').toLowerCase(),
      category: String(f.category || f.engine || f.source || 'audit'),
      file: f.file ? String(f.file) : undefined,
      line: typeof f.line === 'number' ? f.line : undefined,
      description: f.description
        ? String(f.description)
        : f.evidence
          ? String(f.evidence)
          : f.detail
            ? String(f.detail)
            : undefined,
      remediation: f.remediation
        ? String(f.remediation)
        : f.fix
          ? String(f.fix)
          : undefined,
      source: f.source ? String(f.source) : undefined,
    };
  });

  const rawScores = (obj.scores && typeof obj.scores === 'object' ? obj.scores : {}) as Record<
    string,
    unknown
  >;
  const numericScores: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawScores)) {
    if (typeof v === 'number' && k !== 'overallScore') {
      numericScores[k.replace(/Score$/, '')] = v;
    }
  }

  const overall =
    typeof obj.overallScore === 'number'
      ? obj.overallScore
      : typeof rawScores.overallScore === 'number'
        ? rawScores.overallScore
        : typeof obj.score === 'number'
          ? obj.score
          : undefined;

  // Read any persisted screenshot artifacts if created on disk
  const screenshots: TasteReport['screenshots'] = [];
  for (const dirName of ['.taste-audit', 'taste-audit']) {
    const auditDir = path.join(targetDir, dirName);
    if (!fs.existsSync(auditDir)) continue;
    const walkScreens = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkScreens(full);
        else if (/\.(png|jpg|jpeg|webp)$/i.test(entry.name)) {
          screenshots.push({
            viewport: entry.name.replace(/\.(png|jpg|jpeg|webp)$/i, ''),
            path: full,
          });
        }
      }
    };
    try {
      walkScreens(auditDir);
    } catch {
      // ignore unreadable screenshot folders
    }
  }

  return {
    runAt: new Date().toISOString(),
    targetDir,
    overallScore: overall,
    scores: numericScores,
    findings,
    screenshots,
    summary: obj.summary ? String(obj.summary) : undefined,
    raw: obj,
  };
}

export async function runTasteBuilderAudit(
  options: TasteRunOptions,
  tasteCliPath: string,
  onLog?: (line: string) => void,
): Promise<TasteReport> {
  const cli = resolveTasteCli(tasteCliPath);
  const targetDir = path.resolve(options.targetDir);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Target project folder does not exist: ${targetDir}`);
  }

  const args = [cli, 'audit', targetDir, '--json', '--no-npm-audit'];
  if (options.url) args.push('--url', options.url);
  if (options.live) args.push('--live');
  if (options.screenshots) args.push('--screenshots');
  if (options.fixSafe) args.push('--fix-safe');
  if (options.dryRun) args.push('--dry-run');

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: targetDir,
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FORCE_COLOR: '0' },
    });

    const runEntry: ActiveTasteRun = { child, aborted: false };
    activeTasteRuns.add(runEntry);

    let stdout = '';
    let stderr = '';
    let settled = false;

    child.stdout.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      stdout += str;
      onLog?.(str);
    });

    child.stderr.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      stderr += str;
      onLog?.(str);
    });

    child.on('error', (err) => {
      activeTasteRuns.delete(runEntry);
      if (settled) return;
      settled = true;
      if (runEntry.aborted) {
        reject(new Error('Taste-Builder audit aborted.'));
        return;
      }
      reject(err);
    });
    child.on('close', (code) => {
      activeTasteRuns.delete(runEntry);
      if (settled) return;
      settled = true;

      if (runEntry.aborted) {
        reject(new Error('Taste-Builder audit aborted.'));
        return;
      }
      // Look for JSON payload either in stdout or taste-audit/report.json
      const trimmed = stdout.trim();
      let parsed: unknown = null;

      const jsonStart = trimmed.indexOf('{');
      const jsonEnd = trimmed.lastIndexOf('}');
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        try {
          parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1));
        } catch {
          parsed = null;
        }
      }

      if (!parsed) {
        for (const relPath of ['.taste-audit/AUDIT_REPORT.json', 'taste-audit/report.json']) {
          const diskReport = path.join(targetDir, relPath);
          if (fs.existsSync(diskReport)) {
            try {
              parsed = JSON.parse(fs.readFileSync(diskReport, 'utf8'));
              break;
            } catch {
              parsed = null;
            }
          }
        }
      }

      if (parsed) {
        resolve(normalizeTasteReport(parsed, targetDir));
        return;
      }

      if (code !== 0) {
        reject(new Error(stderr.trim() || `Taste-Builder exited with code ${code}`));
        return;
      }

      resolve({
        runAt: new Date().toISOString(),
        targetDir,
        findings: [],
        summary: trimmed || 'Audit completed.',
      });
    });
  });
}

function runTasteCliCommand(
  args: string[],
  cwd: string,
  onLog?: (line: string) => void,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FORCE_COLOR: '0' },
    });
    const runEntry: ActiveTasteRun = { child, aborted: false };
    activeTasteRuns.add(runEntry);

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      stdout += str;
      onLog?.(str);
    });
    child.stderr.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      stderr += str;
      onLog?.(str);
    });
    child.on('error', (err) => {
      activeTasteRuns.delete(runEntry);
      if (runEntry.aborted) reject(new Error('Taste-Builder task aborted.'));
      else reject(err);
    });
    child.on('close', (code) => {
      activeTasteRuns.delete(runEntry);
      if (runEntry.aborted) {
        reject(new Error('Taste-Builder task aborted.'));
        return;
      }
      resolve({ code, stdout, stderr });
    });
  });
}

export async function runFrontendTastePlan(
  options: FrontendPlanOptions,
  customCliPath?: string,
  onLog?: (line: string) => void,
): Promise<FrontendPlanResult> {
  const cli = resolveTasteCli(customCliPath);
  const targetDir = path.resolve(options.targetDir);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Target project folder does not exist: ${targetDir}`);
  }

  const { code, stdout, stderr } = await runTasteCliCommand(
    [cli, 'plan', targetDir, '--json', '--no-npm-audit'],
    targetDir,
    onLog,
  );

  const trimmed = stdout.trim();
  let parsed: Record<string, unknown> | null = null;
  const s = trimmed.indexOf('{');
  const e = trimmed.lastIndexOf('}');
  if (s >= 0 && e > s) {
    try {
      parsed = JSON.parse(trimmed.slice(s, e + 1)) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!parsed && code !== 0) {
    throw new Error(stderr.trim() || `Taste-Builder plan exited with code ${code}`);
  }

  const planObj = (
    parsed?.plan && typeof parsed.plan === 'object'
      ? parsed.plan
      : parsed?.projectPlan && typeof parsed.projectPlan === 'object'
        ? parsed.projectPlan
        : parsed || {}
  ) as Record<string, unknown>;

  const dials =
    planObj.dials && typeof planObj.dials === 'object'
      ? (planObj.dials as Record<string, number>)
      : undefined;

  return {
    runAt: new Date().toISOString(),
    targetDir,
    niche: planObj.niche ? String(planObj.niche) : undefined,
    dials,
    designMdPreset: planObj.designMdPreset ? String(planObj.designMdPreset) : undefined,
    tier3d: planObj.tier3d ? String(planObj.tier3d) : undefined,
    storyboard: Array.isArray(planObj.storyboard) ? planObj.storyboard.map(String) : undefined,
    avoid: planObj.avoid ? String(planObj.avoid) : undefined,
    summary: parsed?.summary ? String(parsed.summary) : trimmed.slice(0, 600),
    raw: parsed || trimmed,
  };
}

export async function initTasteStackInProject(
  targetDirRaw: string,
  customCliPath?: string,
  onLog?: (line: string) => void,
): Promise<TasteInitResult> {
  const cli = resolveTasteCli(customCliPath);
  const targetDir = path.resolve(targetDirRaw);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Target project folder does not exist: ${targetDir}`);
  }

  const { code, stdout, stderr } = await runTasteCliCommand(
    [cli, 'init', targetDir, '--scaffold-rules'],
    targetDir,
    onLog,
  );

  if (code !== 0) {
    throw new Error(stderr.trim() || stdout.trim() || `Init exited with code ${code}`);
  }
  return {
    ok: true,
    targetDir,
    output: stdout.trim() || 'Taste-Builder rules scaffolded successfully.',
  };
}
