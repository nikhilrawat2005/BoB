import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  FolderOpen,
  Play,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { TasteFinding, TasteReport } from '../../electron/types';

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
                Taste-Builder Security &amp; UI/UX Lab
              </h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Red-team SAST/AST/DAST/IDOR checks, Anti-Slop TasteSkill, WebGL inspection, and multi-device Playwright QA.
              </p>
            </div>
          </div>
        </div>

        {/* Runner Configuration Card */}
        <div className="surface-card p-5 rounded-xl space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="taste-target-dir" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Target Project Folder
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
                Live URL (optional for DAST &amp; Playwright)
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
                <span>Auto-start Dev Server (--live)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={screenshots}
                  onChange={(e) => setScreenshots(e.target.checked)}
                />
                <span>Capture Device Screenshots</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={fixSafe} onChange={(e) => setFixSafe(e.target.checked)} />
                <span>Apply Safe Fixes (--fix-safe)</span>
              </label>
            </div>

            <button
              type="button"
              disabled={running || !targetDir.trim()}
              onClick={handleRun}
              className="studio-btn-primary disabled:opacity-50"
            >
              <Play size={13} />
              <span>{running ? 'Running Audit...' : 'Run Taste-Builder Audit'}</span>
            </button>
          </div>
        </div>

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
