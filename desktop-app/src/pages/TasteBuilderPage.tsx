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

  const sortedFindings = [...(report?.findings || [])]
    .filter((f) => severityFilter === 'all' || f.severity === severityFilter)
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));

  const severityColor = (sev: string) => {
    if (sev === 'critical' || sev === 'high') return 'var(--status-err)';
    if (sev === 'medium') return 'var(--status-warn)';
    return 'var(--text-secondary)';
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <ShieldCheck size={18} style={{ color: 'var(--accent)' }} />
              <span>Taste-Builder Security &amp; UI/UX Lab</span>
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Red-team SAST/AST/DAST/IDOR checks, Anti-Slop TasteSkill, WebGL inspection, and multi-device Playwright QA.
            </p>
          </div>
        </div>

        {/* Runner Configuration Card */}
        <div
          className="p-4 rounded-lg border space-y-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Target Project Folder
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-md border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={handlePickDir}
                  className="px-2.5 py-1.5 rounded-md border text-xs flex items-center gap-1"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <FolderOpen size={14} />
                  <span>Browse</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Live URL (optional for DAST &amp; Playwright)
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="http://localhost:3000"
                className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-4 text-xs">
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
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Play size={13} />
              <span>{running ? 'Running Audit…' : 'Run Taste-Builder Audit'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            className="p-3 rounded-lg border text-xs flex items-center gap-2"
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

        {/* Scorecards */}
        {report && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div
                className="p-3.5 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Overall Score
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">
                  {report.overallScore ?? '—'}
                </div>
              </div>
              {Object.entries(report.scores || {})
                .slice(0, 4)
                .map(([key, val]) => (
                  <div
                    key={key}
                    className="p-3.5 rounded-lg border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[11px] capitalize" style={{ color: 'var(--text-muted)' }}>
                      {key}
                    </div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums">{val}</div>
                  </div>
                ))}
            </div>

            {/* Sub-tabs */}
            <div className="flex items-center justify-between gap-3 border-b pb-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('findings')}
                  className="px-3 py-1 rounded text-xs font-medium border"
                  style={{
                    backgroundColor:
                      activeSubTab === 'findings' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor:
                      activeSubTab === 'findings' ? 'var(--border-strong)' : 'transparent',
                  }}
                >
                  Findings ({report.findings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('screenshots')}
                  className="px-3 py-1 rounded text-xs font-medium border flex items-center gap-1"
                  style={{
                    backgroundColor:
                      activeSubTab === 'screenshots' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor:
                      activeSubTab === 'screenshots' ? 'var(--border-strong)' : 'transparent',
                  }}
                >
                  <Camera size={12} />
                  <span>Screenshots ({report.screenshots?.length || 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('logs')}
                  className="px-3 py-1 rounded text-xs font-medium border flex items-center gap-1"
                  style={{
                    backgroundColor: activeSubTab === 'logs' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: activeSubTab === 'logs' ? 'var(--border-strong)' : 'transparent',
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
                  className="px-2 py-1 rounded border text-xs outline-none"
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
              <div className="space-y-2">
                {sortedFindings.length === 0 ? (
                  <div
                    className="p-5 rounded-lg border text-xs text-center"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    No findings in this filter. Your project passed cleanly.
                  </div>
                ) : (
                  sortedFindings.map((f, idx) => (
                    <div
                      key={f.id || idx}
                      className="p-4 rounded-lg border flex items-start justify-between gap-4"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-[11px] font-mono uppercase font-semibold"
                            style={{ color: severityColor(f.severity) }}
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
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {f.description}
                          </p>
                        )}
                        {f.remediation && (
                          <p className="text-xs flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                            <Wrench size={11} />
                            <span>{f.remediation}</span>
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleFixFindingWithAgy(f)}
                        className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-strong)',
                        }}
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
                  <div
                    key={s.path}
                    className="rounded-lg border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="px-3 py-2 border-b text-xs font-mono flex items-center justify-between"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <span>{s.viewport}</span>
                      <button
                        type="button"
                        onClick={() => void window.bobDesktop.openPathInExplorer(s.path)}
                        className="underline text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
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
                        Loading screenshot…
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {activeSubTab === 'logs' && (
              <pre
                className="p-4 rounded-lg border text-xs font-mono overflow-x-auto max-h-96"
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
