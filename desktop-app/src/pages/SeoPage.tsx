import React, { useEffect, useState } from 'react';
import { Bot, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiCall } from '../lib/api';

interface SeoPageProps {
  userEmail: string | null;
  defaultWorkspace: string;
  onSendToAgy: (prompt: string, workspaceDir: string) => void;
  onOpenAuth: () => void;
}

interface SeoSite {
  id: string;
  url: string;
  score?: number;
  audit?: {
    score?: number;
    issues?: Array<{ title?: string; severity?: string; detail?: string }>;
    recommendations?: string[];
  };
  updatedAt?: string;
}

export const SeoPage: React.FC<SeoPageProps> = ({
  userEmail,
  defaultWorkspace,
  onSendToAgy,
  onOpenAuth,
}) => {
  const [sites, setSites] = useState<SeoSite[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    if (!selectedId && list.length > 0) setSelectedId(list[0].id);
  };

  useEffect(() => {
    void loadSites();
  }, [userEmail]);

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
    if (res.data?.site?.id) setSelectedId(res.data.site.id);
  };

  const handleReAudit = async (id: string) => {
    setBusyId(id);
    await apiCall(`/api/seo/${id}/analyze`, { method: 'POST' });
    setBusyId(null);
    await loadSites();
  };

  const handleDelete = async (id: string) => {
    await apiCall(`/api/seo/${id}`, { method: 'DELETE' });
    if (selectedId === id) setSelectedId(null);
    await loadSites();
  };

  const activeSite = sites.find((s) => s.id === selectedId) || null;
  const issues = activeSite?.audit?.issues || [];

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
            Sign in with your Bob account so your audited sites and keyword rankings stay synced across Web, Mobile, and Desktop.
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
              const score = site.audit?.score ?? site.score;
              const selected = site.id === selectedId;
              return (
                <div
                  key={site.id}
                  onClick={() => setSelectedId(site.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedId(site.id)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs"
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: selected ? 'var(--border-subtle)' : 'transparent',
                  }}
                >
                  <span className="truncate font-mono">{site.url}</span>
                  <span className="tabular-nums font-semibold shrink-0">
                    {score ?? '—'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Audit Report */}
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
            Select or add a website to view its SEO audit.
          </div>
        ) : (
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold font-mono">{activeSite.url}</h1>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  SEO Score:{' '}
                  <strong className="tabular-nums">
                    {activeSite.audit?.score ?? activeSite.score ?? '—'}/100
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSendToAgy(
                      `Analyze and fix the SEO issues for ${activeSite.url}:\n${JSON.stringify(issues.slice(0, 12), null, 2)}`,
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

            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Issues ({issues.length})
              </h2>
              {issues.map((issue, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-lg border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="text-sm font-medium">{issue.title || 'SEO Issue'}</div>
                  {issue.detail && (
                    <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                      {issue.detail}
                    </div>
                  )}
                </div>
              ))}
              {issues.length === 0 && (
                <div
                  className="p-4 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  No technical SEO issues reported on the latest scan.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
