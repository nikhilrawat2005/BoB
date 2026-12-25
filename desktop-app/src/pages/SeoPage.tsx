import React, { useEffect, useState } from 'react';
import {
  Bot,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiCall } from '../lib/api';

interface SeoPageProps {
  userEmail: string | null;
  defaultWorkspace: string;
  onSendToAgy: (prompt: string, workspaceDir: string) => void;
  onOpenAuth: () => void;
}

interface SeoIssue {
  title?: string;
  text?: string;
  severity?: string;
  category?: string;
  detail?: string;
}

interface ScreamingFrogTab {
  tab: string;
  checks: Array<{
    label: string;
    count: number;
    severity: string;
    samples?: string[];
  }>;
}

interface CrawledPageRow {
  url: string;
  path?: string;
  title?: string;
  titlePx?: number;
  h1?: string;
  h2Count?: number;
  metaDesc?: string;
  metaDescPx?: number;
  wordCount?: number;
  status?: number;
  incomingLinks?: number;
  isOrphan?: boolean;
  hasCanonical?: boolean;
  noindex?: boolean;
  urlFlags?: string[];
}

interface SeoSite {
  id: string;
  url: string;
  lastScore?: number;
  score?: number;
  pagesFound?: number;
  crawledPages?: CrawledPageRow[];
  audit?: {
    score?: number;
    breakdown?: {
      technical?: number;
      onpage?: number;
      content?: number;
      links?: number;
    };
    issues?: SeoIssue[];
    screamingFrogMatrix?: ScreamingFrogTab[];
    summary?: string;
  };
}

export const SeoPage: React.FC<SeoPageProps> = ({
  userEmail,
  defaultWorkspace,
  onSendToAgy,
  onOpenAuth,
}) => {
  const [sites, setSites] = useState<SeoSite[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSite, setActiveSite] = useState<SeoSite | null>(null);
  const [newUrl, setNewUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingSite, setLoadingSite] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sfNotice, setSfNotice] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'issues' | 'matrix' | 'pages'>('issues');
  const [sevFilter, setSevFilter] = useState<string>('all');

  const loadSiteDetails = async (id: string) => {
    setLoadingSite(true);
    const res = await apiCall<{ site: SeoSite }>(`/api/seo/${id}`);
    setLoadingSite(false);
    if (res.ok && res.data?.site) {
      setActiveSite(res.data.site);
    }
  };

  const loadSites = async () => {
    if (!userEmail) return;
    setLoading(true);
    setError(null);
    const res = await apiCall<{ sites: SeoSite[] }>('/api/seo');
    setLoading(false);
    if (!res.ok) {
      setError(res.error || 'Failed to load SEO sites');
      return;
    }
    const list = res.data?.sites || [];
    setSites(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
      void loadSiteDetails(list[0].id);
    } else if (selectedId) {
      void loadSiteDetails(selectedId);
    }
  };

  useEffect(() => {
    void loadSites();
  }, [userEmail]);

  const handleSelectSite = (id: string) => {
    setSelectedId(id);
    setSfNotice(null);
    void loadSiteDetails(id);
  };

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setBusyId('new');
    setError(null);
    const res = await apiCall<{ site: SeoSite }>('/api/seo', {
      method: 'POST',
      body: { url: newUrl.trim() },
    });
    setBusyId(null);
    if (!res.ok) {
      setError(res.error || 'Failed to audit URL');
      return;
    }
    setNewUrl('');
    await loadSites();
    if (res.data?.site?.id) {
      setSelectedId(res.data.site.id);
      setActiveSite(res.data.site);
    }
  };

  const handleReAudit = async (id: string) => {
    setBusyId(id);
    setError(null);
    const res = await apiCall<{ site: SeoSite }>(`/api/seo/${id}/analyze`, { method: 'POST' });
    setBusyId(null);
    if (res.ok && res.data?.site) {
      setActiveSite(res.data.site);
    }
    await loadSites();
  };

  const handleDelete = async (id: string) => {
    await apiCall(`/api/seo/${id}`, { method: 'DELETE' });
    if (selectedId === id) {
      setSelectedId(null);
      setActiveSite(null);
    }
    await loadSites();
  };

  const handleExportCsv = () => {
    if (!activeSite) return;
    const rows = activeSite.crawledPages || [];
    const header = [
      'URL',
      'Status',
      'Title',
      'Title Length',
      'Title Pixel Width',
      'Meta Description',
      'Meta Desc Length',
      'Meta Desc Pixel Width',
      'H1',
      'H2 Count',
      'Word Count',
      'Inlinks',
      'Canonical',
      'Noindex',
      'URL Flags',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      header.map(esc).join(','),
      ...rows.map((r) =>
        [
          r.url,
          r.status ?? '',
          r.title ?? '',
          (r.title || '').length,
          r.titlePx ?? '',
          r.metaDesc ?? '',
          (r.metaDesc || '').length,
          r.metaDescPx ?? '',
          r.h1 ?? '',
          r.h2Count ?? 0,
          r.wordCount ?? 0,
          r.incomingLinks ?? 0,
          r.hasCanonical ? 'Yes' : 'No',
          r.noindex ? 'Noindex' : 'Indexable',
          (r.urlFlags || []).join('; '),
        ]
          .map(esc)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `seo-crawl-${activeSite.id}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleOpenScreamingFrog = async () => {
    if (!activeSite?.url) return;
    const res = await window.bobDesktop.openInScreamingFrog(activeSite.url);
    setSfNotice(
      res.launched
        ? `Launched Screaming Frog SEO Spider crawling ${activeSite.url}`
        : res.error || 'Could not launch Screaming Frog',
    );
  };

  if (!userEmail) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div
          className="max-w-md w-full p-6 rounded-lg border text-center space-y-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Search size={24} className="mx-auto" style={{ color: 'var(--accent)' }} />
          <h2 className="text-base font-semibold">Connect Firebase for SEO Diagnostics</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Sign in with your Bob account so your audited sites, Screaming-Frog-grade checks, and fixes stay synced.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 rounded-md text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Connect Firebase
          </button>
        </div>
      </div>
    );
  }

  const issues = (activeSite?.audit?.issues || []).filter(
    (i) => sevFilter === 'all' || String(i.severity || '').toLowerCase() === sevFilter,
  );
  const matrix = activeSite?.audit?.screamingFrogMatrix || [];
  const pages = activeSite?.crawledPages || [];
  const breakdown = activeSite?.audit?.breakdown;

  const sevColor = (sev?: string) => {
    const s = String(sev || '').toLowerCase();
    if (s === 'high' || s === 'critical') return 'var(--status-err)';
    if (s === 'medium') return 'var(--status-warn)';
    return 'var(--text-secondary)';
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Site List */}
      <div
        className="w-72 border-r flex flex-col shrink-0"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
      >
        <form
          onSubmit={handleAddSite}
          className="p-3 border-b space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-xs font-semibold">Tracked Sites ({sites.length})</div>
          <div className="flex gap-1.5">
            <input
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 px-2.5 py-1.5 rounded border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={busyId === 'new'}
              className="px-2.5 py-1.5 rounded text-xs font-medium text-white flex items-center gap-1"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus size={13} />
              <span>Audit</span>
            </button>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loading ? (
            <div className="p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              Loading sites…
            </div>
          ) : (
            sites.map((site) => {
              const score = site.lastScore ?? site.audit?.score ?? site.score;
              const selected = site.id === selectedId;
              return (
                <div
                  key={site.id}
                  onClick={() => handleSelectSite(site.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleSelectSite(site.id)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs"
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: selected ? 'var(--border-subtle)' : 'transparent',
                  }}
                >
                  <span className="truncate font-mono">{site.url}</span>
                  <span className="tabular-nums font-semibold shrink-0">{score ?? '-'}</span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Audit Workspace */}
      <div className="flex-1 overflow-y-auto p-6">
        {error && (
          <div
            className="mb-4 p-3 rounded border text-xs"
            style={{
              backgroundColor: 'var(--status-err-soft)',
              borderColor: 'var(--status-err)',
              color: 'var(--status-err)',
            }}
          >
            {error}
          </div>
        )}

        {!activeSite ? (
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {loadingSite ? 'Loading audit data…' : 'Select or add a website to view its SEO audit.'}
          </div>
        ) : (
          <div className="max-w-5xl mx-auto space-y-5">
            {/* Header + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold font-mono">{activeSite.url}</h1>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Overall Score: <strong>{activeSite.audit?.score ?? activeSite.lastScore ?? '-'}/100</strong>
                  {' · '}Crawled Pages: <strong>{pages.length}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <Download size={13} />
                    <span>Export CSV</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenScreamingFrog}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <ExternalLink size={13} />
                  <span>Open in Screaming Frog</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendToAgy(
                      `Fix the highest-impact technical SEO & Screaming Frog audit findings for ${activeSite.url}:\n${JSON.stringify((activeSite.audit?.issues || []).slice(0, 15), null, 2)}`,
                      defaultWorkspace,
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <Bot size={13} style={{ color: 'var(--accent)' }} />
                  <span>Fix in AGY</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === activeSite.id}
                  onClick={() => void handleReAudit(activeSite.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <RefreshCw size={13} className={busyId === activeSite.id ? 'animate-spin' : ''} />
                  <span>Re-Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(activeSite.id)}
                  className="p-1.5 rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--status-err)',
                  }}
                  title="Delete site"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {sfNotice && (
              <div
                className="px-3 py-2 rounded border text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {sfNotice}
              </div>
            )}

            {/* Pillar Breakdown Cards */}
            {breakdown && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(
                  [
                    ['Technical', breakdown.technical],
                    ['On-Page', breakdown.onpage],
                    ['Content', breakdown.content],
                    ['Links', breakdown.links],
                  ] as const
                ).map(([label, val]) => (
                  <div
                    key={label}
                    className="p-3.5 rounded-lg border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {label}
                    </div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">{val ?? '-'}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Sub-Tabs */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('issues')}
                  className="px-3 py-1 rounded text-xs font-medium border"
                  style={{
                    backgroundColor: activeSubTab === 'issues' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: activeSubTab === 'issues' ? 'var(--border-strong)' : 'transparent',
                  }}
                >
                  Issues ({activeSite.audit?.issues?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('matrix')}
                  className="px-3 py-1 rounded text-xs font-medium border"
                  style={{
                    backgroundColor: activeSubTab === 'matrix' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: activeSubTab === 'matrix' ? 'var(--border-strong)' : 'transparent',
                  }}
                >
                  Screaming Frog Matrix ({matrix.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('pages')}
                  className="px-3 py-1 rounded text-xs font-medium border"
                  style={{
                    backgroundColor: activeSubTab === 'pages' ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: activeSubTab === 'pages' ? 'var(--border-strong)' : 'transparent',
                  }}
                >
                  Crawled Pages ({pages.length})
                </button>
              </div>

              {activeSubTab === 'issues' && (
                <select
                  value={sevFilter}
                  onChange={(e) => setSevFilter(e.target.value)}
                  className="px-2 py-1 rounded border text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">All Severities</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              )}
            </div>

            {/* Issues List */}
            {activeSubTab === 'issues' && (
              <div className="space-y-2">
                {issues.map((issue, idx) => {
                  const headline = issue.text || issue.title || 'SEO Issue';
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-lg border flex items-start justify-between gap-4"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-[11px] font-mono uppercase font-semibold"
                            style={{ color: sevColor(issue.severity) }}
                          >
                            {issue.severity || 'info'}
                          </span>
                          {issue.category && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {issue.category}
                            </span>
                          )}
                        </div>
                        <div className="text-sm">{headline}</div>
                        {issue.detail && (
                          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {issue.detail}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onSendToAgy(
                            `Fix this SEO issue on ${activeSite.url}: ${headline}`,
                            defaultWorkspace,
                          )
                        }
                        className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded border text-xs"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <Bot size={12} style={{ color: 'var(--accent)' }} />
                        <span>Fix</span>
                      </button>
                    </div>
                  );
                })}
                {issues.length === 0 && (
                  <div
                    className="p-4 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    No issues found in this filter.
                  </div>
                )}
              </div>
            )}

            {/* Screaming Frog Tab Matrix */}
            {activeSubTab === 'matrix' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {matrix.length === 0 ? (
                  <div
                    className="p-4 rounded-lg border text-xs col-span-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Click <strong>Re-Audit</strong> on this site to populate the full Screaming Frog multi-tab crawl matrix.
                  </div>
                ) : (
                  matrix.map((group) => (
                    <div
                      key={group.tab}
                      className="p-4 rounded-lg border space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        {group.tab}
                      </h3>
                      <div className="space-y-1.5">
                        {group.checks.map((chk) => (
                          <div key={chk.label} className="text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span>{chk.label}</span>
                              <span
                                className="font-mono tabular-nums font-semibold"
                                style={{
                                  color: chk.count > 0 ? sevColor(chk.severity) : 'var(--status-ok)',
                                }}
                              >
                                {chk.count}
                              </span>
                            </div>
                            {chk.samples && chk.samples.length > 0 && chk.count > 0 && (
                              <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                                {chk.samples.join(', ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Crawled Pages Table */}
            {activeSubTab === 'pages' && (
              <div
                className="rounded-lg border overflow-x-auto"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="p-2.5 font-medium">Status</th>
                      <th className="p-2.5 font-medium">Path</th>
                      <th className="p-2.5 font-medium">Title (px)</th>
                      <th className="p-2.5 font-medium">Words</th>
                      <th className="p-2.5 font-medium">Inlinks</th>
                      <th className="p-2.5 font-medium">Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pages.map((p) => (
                      <tr key={p.url} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="p-2.5 font-mono tabular-nums">{p.status ?? '-'}</td>
                        <td className="p-2.5 font-mono max-w-[220px] truncate" title={p.url}>
                          {p.path || p.url}
                        </td>
                        <td className="p-2.5 max-w-[240px] truncate">
                          {p.title || '-'}
                          {p.titlePx ? (
                            <span className="ml-1 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              ({p.titlePx}px)
                            </span>
                          ) : null}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums">{p.wordCount ?? 0}</td>
                        <td className="p-2.5 font-mono tabular-nums">{p.incomingLinks ?? 0}</td>
                        <td className="p-2.5 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {[
                            p.noindex ? 'noindex' : '',
                            !p.hasCanonical ? 'no-canonical' : '',
                            p.isOrphan ? 'orphan' : '',
                            ...(p.urlFlags || []),
                          ]
                            .filter(Boolean)
                            .join(', ') || 'ok'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
