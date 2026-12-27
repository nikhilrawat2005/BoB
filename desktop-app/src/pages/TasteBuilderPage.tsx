import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  ExternalLink,
  FolderOpen,
  Globe,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  ExposureAuditResult,
  PentagiStatus,
  TasteFinding,
  TasteReport,
} from '../../electron/types';

interface TasteBuilderPageProps {
  defaultWorkspace: string;
  onSendToAgy: (prompt: string, workspaceDir: string) => void;
}

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const scoreAccent = (score?: number) => {
  if (typeof score !== 'number') return 'var(--accent)';
  if (score >= 85) return 'var(--status-ok)';
  if (score >= 65) return 'var(--status-warn)';
  return 'var(--status-err)';
};

export const TasteBuilderPage: React.FC<TasteBuilderPageProps> = ({
  defaultWorkspace,
  onSendToAgy,
}) => {
  const [testerMode, setTesterMode] = useState<'local' | 'url'>('local');
  const [targetDir, setTargetDir] = useState(defaultWorkspace);
  const [url, setUrl] = useState('');
  const [live, setLive] = useState(false);
  const [screenshots, setScreenshots] = useState(false);
  const [fixSafe, setFixSafe] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [report, setReport] = useState<TasteReport | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [activeSubTab, setActiveSubTab] = useState<'findings' | 'screenshots' | 'logs'>('findings');
  const [screenPreviews, setScreenPreviews] = useState<Record<string, string>>({});

  const [exposureLoading, setExposureLoading] = useState(false);
  const [exposureResult, setExposureResult] = useState<ExposureAuditResult | null>(null);
  const [pentagi, setPentagi] = useState<PentagiStatus | null>(null);
  const [pentagiBusy, setPentagiBusy] = useState(false);

  const refreshPentagi = async () => {
    try {
      const st = await window.bobDesktop.getPentagiStatus();
      setPentagi(st);
    } catch {
      // ignore initial status errors
    }
  };

  useEffect(() => {
    void refreshPentagi();
  }, []);

  useEffect(() => {
    setTargetDir(defaultWorkspace);
  }, [defaultWorkspace]);

  useEffect(() => {
    const unsub = window.bobDesktop.onTasteLog((line) => {
      setLogs((prev) => [...prev.slice(-150), line]);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const screens = report?.screenshots;
    if (!screens?.length) {
      setScreenPreviews({});
      return;
    }
    screens.forEach((s) => {
      if (!screenPreviews[s.path]) {
        void window.bobDesktop.readImageDataUrl(s.path).then((dataUrl) => {
          if (!cancelled && dataUrl) {
            setScreenPreviews((prev) => ({ ...prev, [s.path]: dataUrl }));
          }
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [report?.screenshots]);

  useEffect(() => {
    return () => {
      setScreenPreviews({});
    };
  }, []);

  const handlePickDir = async () => {
    const dir = await window.bobDesktop.pickFolder(targetDir);
    if (dir) setTargetDir(dir);
  };

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    setLogs([]);
    setScreenPreviews({});
    try {
      const res = await window.bobDesktop.runTasteAudit({
        targetDir,
        url: url.trim() || undefined,
        live,
        screenshots,
        fixSafe,
      });
      setReport(res);
      setActiveSubTab('findings');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Taste-Builder audit failed');
    } finally {
      setRunning(false);
    }
  };

  const handleFixFindingWithAgy = (finding: TasteFinding) => {
    const location = finding.file
      ? `${finding.file}${finding.line ? `:${finding.line}` : ''}`
      : 'project files';
    const prompt = [
      `Fix this Taste-Builder ${finding.severity.toUpperCase()} issue in ${location}:`,
      `Title: ${finding.title}`,
      finding.description ? `Details: ${finding.description}` : '',
      finding.remediation ? `Guidance: ${finding.remediation}` : '',
      'Inspect the affected files, apply a clean fix without breaking existing behavior, and explain what changed.',
    ]
      .filter(Boolean)
      .join('\n');
    onSendToAgy(prompt, targetDir);
  };

  const handleRunExposure = async () => {
    const clean = url.trim();
    if (!clean) {
      setError('Enter a live URL (e.g. https://example.com) for Exposure & Google Dork audit.');
      return;
    }
    setExposureLoading(true);
    setError(null);
    try {
      const res = await window.bobDesktop.runExposureCheck(clean);
      setExposureResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Exposure check failed');
    } finally {
      setExposureLoading(false);
    }
  };

  const handleStartPentagi = async () => {
    setPentagiBusy(true);
    setError(null);
    try {
      const st = await window.bobDesktop.startPentagi();
      setPentagi(st);
      if (st.error) setError(st.error);
    } finally {
      setPentagiBusy(false);
    }
  };

  const handleStopPentagi = async () => {
    setPentagiBusy(true);
    setError(null);
    try {
      const st = await window.bobDesktop.stopPentagi();
      setPentagi(st);
      if (st.error) setError(st.error);
    } finally {
      setPentagiBusy(false);
    }
  };

  const allFindings = report?.findings || [];
  const sevCounts = {
    critical: allFindings.filter((f) => f.severity === 'critical').length,
    high: allFindings.filter((f) => f.severity === 'high').length,
    medium: allFindings.filter((f) => f.severity === 'medium').length,
    low: allFindings.filter((f) => f.severity === 'low').length,
  };

  const sortedFindings = [...allFindings]
    .filter((f) => severityFilter === 'all' || f.severity === severityFilter)
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));

  const severityColor = (sev: string) => {
    if (sev === 'critical' || sev === 'high') return 'var(--status-err)';
    if (sev === 'medium') return 'var(--status-warn)';
    return 'var(--text-secondary)';
  };

  const severityBg = (sev: string) => {
    if (sev === 'critical' || sev === 'high') return 'var(--status-err-soft)';
    if (sev === 'medium') return 'var(--status-warn-soft)';
    return 'var(--bg-elevated)';
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
              }}
            >
              <ShieldCheck size={18} />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                Website Tester &amp; Deep Security Lab
              </h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Test local laptop projects or external live URLs with Taste-Builder, Exposure/Google Dorking, and on-demand PentAGI Docker.
              </p>
            </div>
          </div>

          <div
            className="inline-flex p-0.5 rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setTesterMode('local')}
              className="px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: testerMode === 'local' ? 'var(--accent-soft)' : 'transparent',
                color: testerMode === 'local' ? 'var(--accent-dim)' : 'var(--text-secondary)',
              }}
            >
              <FolderOpen size={13} />
              <span>Local Project</span>
            </button>
            <button
              type="button"
              onClick={() => setTesterMode('url')}
              className="px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: testerMode === 'url' ? 'var(--accent-soft)' : 'transparent',
                color: testerMode === 'url' ? 'var(--accent-dim)' : 'var(--text-secondary)',
              }}
            >
              <Globe size={13} />
              <span>External Live URL &amp; Security Lab</span>
            </button>
          </div>
        </div>

        {/* Runner Configuration Card */}
        <div className="surface-card p-5 rounded-xl space-y-4">
          {testerMode === 'local' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="taste-target-dir" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Local Project Folder
                </label>
                <div className="flex gap-2">
                  <input
                    id="taste-target-dir"
                    type="text"
                    value={targetDir}
                    onChange={(e) => setTargetDir(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handlePickDir}
                    className="studio-btn-secondary"
                  >
                    <FolderOpen size={14} />
                    <span>Browse</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="taste-live-url" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Optional Local Dev URL (for DAST &amp; Playwright)
                </label>
                <input
                  id="taste-live-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://localhost:3000"
                  className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="taste-live-url" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Target Live Website / Staging URL
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="taste-live-url"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://your-site.vercel.app"
                    className="flex-1 min-w-[240px] px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={exposureLoading || !url.trim()}
                    onClick={() => void handleRunExposure()}
                    className="studio-btn-primary disabled:opacity-50"
                  >
                    <Search size={13} />
                    <span>{exposureLoading ? 'Scanning...' : 'Exposure & Google Dork Check'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {testerMode === 'local' && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
                  <span>Auto-start Dev Server (--live)</span>
                </label>
              )}
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={screenshots}
                  onChange={(e) => setScreenshots(e.target.checked)}
                />
                <span>Capture Device Screenshots</span>
              </label>
              {testerMode === 'local' && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={fixSafe} onChange={(e) => setFixSafe(e.target.checked)} />
                  <span>Apply Safe Fixes (--fix-safe)</span>
                </label>
              )}
            </div>

            <button
              type="button"
              disabled={running || !targetDir.trim()}
              onClick={handleRun}
              className="studio-btn-secondary disabled:opacity-50"
            >
              <Play size={13} />
              <span>{running ? 'Running Audit...' : 'Run Taste-Builder Audit'}</span>
            </button>
          </div>
        </div>

        {/* External Exposure & Google Dork Results */}
        {testerMode === 'url' && exposureResult && (
          <div className="surface-card p-5 rounded-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <ShieldAlert size={14} style={{ color: 'var(--accent)' }} />
                <span>Public Exposure Audit ({exposureResult.host})</span>
              </div>
              <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                {exposureResult.checks.length} checks
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {exposureResult.checks.map((chk, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg border text-xs space-y-1"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor:
                      chk.status === 'critical'
                        ? 'var(--status-err)'
                        : chk.status === 'warn'
                          ? 'var(--status-warn)'
                          : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {chk.label}
                    </span>
                    <span
                      className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded"
                      style={{
                        color:
                          chk.status === 'critical'
                            ? 'var(--status-err)'
                            : chk.status === 'warn'
                              ? 'var(--status-warn)'
                              : 'var(--status-ok)',
                      }}
                    >
                      {chk.status}
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {chk.detail}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Google Dork Leak Queries (1-Click Search)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {exposureResult.dorks.map((d, idx) => (
                  <a
                    key={idx}
                    href={d.searchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs hover:border-[var(--border-strong)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-medium">{d.label}</div>
                      <div className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                        {d.query}
                      </div>
                    </div>
                    <ExternalLink size={12} className="shrink-0" style={{ color: 'var(--accent)' }} />
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* On-Demand PentAGI Docker Security Lab */}
        {testerMode === 'url' && (
          <div className="surface-card p-5 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    PentAGI Autonomous Pen-Test Lab (Docker)
                  </span>
                  <span
                    className="text-[10px] font-mono px-2 py-0.5 rounded-full border"
                    style={{
                      backgroundColor: pentagi?.running ? 'rgba(34,197,94,0.12)' : 'rgba(148,163,184,0.12)',
                      borderColor: pentagi?.running ? 'rgba(34,197,94,0.35)' : 'var(--border-subtle)',
                      color: pentagi?.running ? '#86efac' : 'var(--text-muted)',
                    }}
                  >
                    {pentagi?.running
                      ? `RUNNING (${pentagi.containers.length})`
                      : pentagi?.dockerRunning
                        ? 'STOPPED (0 RAM USED)'
                        : 'DOCKER OFFLINE'}
                  </span>
                </div>
                <p className="text-[11px] mt-0.5 font-mono" style={{ color: 'var(--text-muted)' }}>
                  {pentagi?.labDir || 'pentagi-lab'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshPentagi()}
                  className="studio-btn-secondary"
                  title="Refresh Docker status"
                >
                  <RefreshCw size={12} />
                </button>
                {pentagi?.running ? (
                  <>
                    <a
                      href={pentagi.uiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="studio-btn-primary"
                    >
                      <ExternalLink size={12} />
                      <span>Open PentAGI UI</span>
                    </a>
                    <button
                      type="button"
                      disabled={pentagiBusy}
                      onClick={() => void handleStopPentagi()}
                      className="studio-btn-secondary disabled:opacity-50"
                    >
                      <Square size={12} />
                      <span>{pentagiBusy ? 'Stopping...' : 'Stop PentAGI'}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={pentagiBusy || !pentagi?.labExists}
                    onClick={() => void handleStartPentagi()}
                    className="studio-btn-primary disabled:opacity-50"
                  >
                    <Play size={12} />
                    <span>
                      {pentagiBusy
                        ? (pentagi?.dockerRunning ? 'Starting PentAGI...' : 'Opening Docker & PentAGI...')
                        : (pentagi?.dockerRunning ? 'Start PentAGI' : 'Start Docker & PentAGI')}
                    </span>
                  </button>
                )}
              </div>
            </div>
            {!pentagi?.dockerRunning && (
              <div
                className="p-2.5 rounded-lg border text-xs flex items-center gap-2"
                style={{
                  backgroundColor: 'var(--status-warn-soft)',
                  borderColor: 'var(--status-warn)',
                  color: 'var(--status-warn)',
                }}
              >
                <AlertTriangle size={13} />
                <span>
                  Docker Desktop abhi band hai. &ldquo;Start Docker &amp; PentAGI&rdquo; dabane par Bob khud Docker Desktop open karke PentAGI start kar dega.
                </span>
              </div>
            )}
            {pentagi?.error && (
              <div className="text-[11px]" style={{ color: 'var(--status-warn)' }}>
                {pentagi.error}
              </div>
            )}
          </div>
        )}

        {error && (
          <div
            className="p-3.5 rounded-xl border text-xs flex items-center gap-2"
            style={{
              backgroundColor: 'var(--status-err-soft)',
              borderColor: 'var(--status-err)',
              color: 'var(--status-err)',
            }}
          >
            <AlertTriangle size={14} />
            <span>{error}</span>
          </div>
        )}

        {!report && !running && (
          <div className="surface-card p-8 rounded-xl text-center space-y-2">
            <ShieldCheck size={22} className="mx-auto" style={{ color: 'var(--accent)' }} />
            <div className="text-sm font-medium">Ready for multi-engine security &amp; taste inspection</div>
            <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
              Select a workspace directory above and run Taste-Builder to compute security, taste, and responsive scores with actionable AGY fix tasks.
            </p>
          </div>
        )}

        {/* Scorecards & Severity Distribution */}
        {report && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="surface-card p-4 rounded-xl">
                <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Overall Score
                </div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                  {report.overallScore ?? '-'}
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, report.overallScore ?? 0))}%`,
                      backgroundColor: scoreAccent(report.overallScore),
                    }}
                  />
                </div>
              </div>
              {Object.entries(report.scores || {})
                .slice(0, 4)
                .map(([key, val]) => (
                  <div key={key} className="surface-card p-4 rounded-xl">
                    <div className="text-[11px] font-medium capitalize" style={{ color: 'var(--text-muted)' }}>
                      {key}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">{val}</div>
                    <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, Number(val) || 0))}%`,
                          backgroundColor: scoreAccent(Number(val)),
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>

            {/* Severity Distribution Bar */}
            <div className="surface-card px-4 py-3 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Severity Distribution
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--status-err-soft)', color: 'var(--status-err)' }}>
                  CRITICAL: {sevCounts.critical}
                </span>
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--status-err-soft)', color: 'var(--status-err)' }}>
                  HIGH: {sevCounts.high}
                </span>
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--status-warn-soft)', color: 'var(--status-warn)' }}>
                  MEDIUM: {sevCounts.medium}
                </span>
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                  LOW: {sevCounts.low}
                </span>
              </div>
            </div>

            {/* Segmented Sub-tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex rounded-lg border p-0.5 gap-0.5"
                style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => setActiveSubTab('findings')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors duration-150"
                  style={{
                    backgroundColor: activeSubTab === 'findings' ? 'var(--bg-elevated)' : 'transparent',
                    color: activeSubTab === 'findings' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Findings ({report.findings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('screenshots')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors duration-150"
                  style={{
                    backgroundColor: activeSubTab === 'screenshots' ? 'var(--bg-elevated)' : 'transparent',
                    color: activeSubTab === 'screenshots' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Camera size={12} />
                  <span>Screenshots ({report.screenshots?.length || 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('logs')}
                  className="px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors duration-150"
                  style={{
                    backgroundColor: activeSubTab === 'logs' ? 'var(--bg-elevated)' : 'transparent',
                    color: activeSubTab === 'logs' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Terminal size={12} />
                  <span>Console Log</span>
                </button>
              </div>

              {activeSubTab === 'findings' && (
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                  aria-label="Filter findings by severity"
                  className="px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">All Severities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              )}
            </div>

            {activeSubTab === 'findings' && (
              <div className="space-y-2.5">
                {sortedFindings.length === 0 ? (
                  <div className="surface-card p-6 rounded-xl text-xs text-center" style={{ color: 'var(--text-secondary)' }}>
                    No findings in this filter. Your project passed cleanly.
                  </div>
                ) : (
                  sortedFindings.map((f, idx) => (
                    <div
                      key={f.id || idx}
                      className="surface-card p-4 rounded-xl flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase font-semibold"
                            style={{
                              color: severityColor(f.severity),
                              backgroundColor: severityBg(f.severity),
                            }}
                          >
                            {f.severity}
                          </span>
                          {f.category && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {f.category}
                            </span>
                          )}
                          <h3 className="text-sm font-medium">{f.title}</h3>
                        </div>
                        {f.file && (
                          <div className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                            {f.file}
                            {f.line ? `:${f.line}` : ''}
                          </div>
                        )}
                        {f.description && (
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {f.description}
                          </p>
                        )}
                        {f.remediation && (
                          <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                            <Wrench size={11} className="shrink-0" />
                            <span>{f.remediation}</span>
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleFixFindingWithAgy(f)}
                        className="shrink-0 studio-btn-secondary"
                      >
                        <Bot size={13} style={{ color: 'var(--accent)' }} />
                        <span>Fix with AGY</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSubTab === 'screenshots' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(report.screenshots || []).map((s) => (
                  <div key={s.path} className="surface-card rounded-xl overflow-hidden">
                    <div
                      className="px-3.5 py-2.5 border-b text-xs font-mono flex items-center justify-between"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <span>{s.viewport}</span>
                      <button
                        type="button"
                        onClick={() => void window.bobDesktop.openPathInExplorer(s.path)}
                        className="underline text-[11px]"
                        style={{ color: 'var(--accent-2)' }}
                      >
                        Open File
                      </button>
                    </div>
                    {screenPreviews[s.path] ? (
                      <img
                        src={screenPreviews[s.path]}
                        alt={s.viewport}
                        className="w-full h-auto block"
                      />
                    ) : (
                      <div className="p-6 text-xs" style={{ color: 'var(--text-muted)' }}>
                        Loading screenshot...
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {activeSubTab === 'logs' && (
              <pre
                className="p-4 rounded-xl border text-xs font-mono overflow-x-auto max-h-96"
                style={{
                  backgroundColor: 'var(--bg-rail)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {logs.join('') || 'No log output recorded.'}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
};
