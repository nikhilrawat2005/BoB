import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Clapperboard,
  Eye,
  Film,
  Heart,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Youtube,
} from 'lucide-react';
import { apiCall } from '../lib/api';

interface YouTubeStudioPageProps {
  userEmail: string | null;
  defaultWorkspace: string;
  onOpenAuth: () => void;
  onSendToAgy: (prompt: string, workspaceDir: string) => void;
}

interface StudioOverview {
  serverIstLabel?: string;
  loop?: {
    enabled?: boolean;
    isPaused?: boolean;
    cookiesExpired?: boolean;
    nextActionLabel?: string;
    lastError?: string | null;
  };
  channel?: {
    connected?: boolean;
    channelTitle?: string;
    subscriberCount?: number;
  };
  stats?: {
    videosCollected?: number;
    clipsReady?: number;
    clipsUploaded?: number;
    clipsFailed?: number;
    totalClips?: number;
    views?: number;
    likes?: number;
    comments?: number;
    engagement?: number;
    avgScore?: number | null;
  };
  quota?: {
    dailyUploadLimit?: number;
    uploadsToday?: number;
  };
  pipeline?: Array<{ key: string; label: string; count: number }>;
  recentVideos?: Array<{
    videoId: string;
    title?: string;
    channelTitle?: string;
    status?: string;
    clipCount?: number;
    error?: string | null;
  }>;
  recentClips?: Array<{
    jobId: string;
    title?: string;
    status?: string;
    clipVideoUrl?: string;
    youtubeVideoId?: string;
    youtubeUrl?: string;
    hashtags?: string[];
    searchQueries?: string[];
    views?: number;
    audit?: { views?: number };
    error?: string | null;
  }>;
}

interface BragJob {
  id?: string;
  jobId?: string;
  url?: string;
  status?: string;
  format?: string;
  tone?: string;
  videoUrl?: string;
  createdAt?: string;
  startedAt?: string;
  error?: string;
}

export const YouTubeStudioPage: React.FC<YouTubeStudioPageProps> = ({
  userEmail,
  defaultWorkspace,
  onOpenAuth,
  onSendToAgy,
}) => {
  const [subTab, setSubTab] = useState<'automation' | 'videomaker'>('automation');
  const [overview, setOverview] = useState<StudioOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Video Maker (Brag) state
  const [bragJobs, setBragJobs] = useState<BragJob[]>([]);
  const [bragUrl, setBragUrl] = useState('');
  const [bragBrief, setBragBrief] = useState('');
  const [bragFormat, setBragFormat] = useState<'landscape' | 'portrait'>('landscape');
  const [bragTone, setBragTone] = useState('cinematic');
  const [bragDuration, setBragDuration] = useState(20);
  const [bragBusy, setBragBusy] = useState(false);

  const loadOverview = async () => {
    if (!userEmail) return;
    setLoading(true);
    const res = await apiCall<StudioOverview>('/api/studio/overview');
    setLoading(false);
    if (res.ok && res.data) {
      setOverview(res.data);
    } else if (res.error) {
      setBanner({ type: 'err', text: res.error });
    }
  };

  const loadBragJobs = async () => {
    if (!userEmail) return;
    const res = await apiCall<{ jobs: BragJob[] }>('/api/brag');
    if (res.ok && Array.isArray(res.data?.jobs)) {
      setBragJobs(res.data.jobs);
    } else if (!res.ok && res.error) {
      setBanner({ type: 'err', text: res.error });
    }
  };

  useEffect(() => {
    void loadOverview();
    void loadBragJobs();
  }, [userEmail]);

  const runStudioAction = async (
    key: string,
    path: string,
    body?: Record<string, unknown>,
    successMsg?: string,
  ) => {
    setBusyAction(key);
    setBanner(null);
    const res = await apiCall<{ message?: string; reason?: string }>(path, {
      method: 'POST',
      body,
    });
    setBusyAction(null);
    if (!res.ok) {
      setBanner({ type: 'err', text: res.error || `${key} failed` });
    } else {
      setBanner({
        type: 'ok',
        text: res.data?.message || res.data?.reason || successMsg || 'Completed',
      });
    }
    await loadOverview();
  };

  const handleGenerateBrief = async () => {
    setBragBusy(true);
    const res = await apiCall<{ brief?: string }>('/api/brag/master-prompt', {
      method: 'POST',
      body: {
        description: bragBrief,
        url: bragUrl,
        tone: bragTone,
        format: bragFormat,
        durationSec: bragDuration,
      },
    });
    setBragBusy(false);
    if (res.ok && res.data?.brief) {
      setBragBrief(res.data.brief);
    } else if (res.error) {
      setBanner({ type: 'err', text: res.error });
    }
  };

  const handleCreateVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bragUrl.trim()) return;
    setBragBusy(true);
    setBanner(null);
    const res = await apiCall('/api/brag', {
      method: 'POST',
      body: {
        url: bragUrl.trim(),
        customPrompt: bragBrief.trim() || undefined,
        tone: bragTone,
        format: bragFormat,
        duration: bragDuration,
      },
    });
    setBragBusy(false);
    if (!res.ok) {
      setBanner({ type: 'err', text: res.error || 'Failed to queue video render' });
    } else {
      setBanner({ type: 'ok', text: 'Video render job queued.' });
      await loadBragJobs();
    }
  };

  if (!userEmail) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-xl surface-card text-center space-y-3">
          <div
            className="w-10 h-10 rounded-lg border flex items-center justify-center mx-auto"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--accent)',
            }}
          >
            <Youtube size={18} />
          </div>
          <h2 className="text-base font-semibold">Connect Firebase for YouTube Studio</h2>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Sign in with your Bob account to access the 3-step Shorts pipeline, live audit views, and Brag video studio.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="studio-btn-primary mx-auto"
          >
            Connect Firebase
          </button>
        </div>
      </div>
    );
  }

  const stats = overview?.stats || {};
  const quota = overview?.quota || {};
  const loopEnabled = Boolean(overview?.loop?.enabled);
  const uploadsToday = quota.uploadsToday ?? 0;
  const dailyUploadLimit = quota.dailyUploadLimit ?? 6;
  const quotaPct = Math.min(100, Math.round((uploadsToday / Math.max(1, dailyUploadLimit)) * 100));

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Studio Bar */}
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
              <Youtube size={18} />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                YouTube Automation &amp; Video Studio
              </h1>
              <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {overview?.serverIstLabel ? `Server IST: ${overview.serverIstLabel}` : 'Synced Studio'}
                {overview?.channel?.connected && overview.channel.channelTitle
                  ? ` · Channel: ${overview.channel.channelTitle}`
                  : ' · Channel not connected'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-lg border p-0.5 gap-0.5"
              style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => setSubTab('automation')}
                className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors duration-150"
                style={{
                  backgroundColor: subTab === 'automation' ? 'var(--bg-elevated)' : 'transparent',
                  color: subTab === 'automation' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Automation &amp; Audit
              </button>
              <button
                type="button"
                onClick={() => setSubTab('videomaker')}
                className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors duration-150"
                style={{
                  backgroundColor: subTab === 'videomaker' ? 'var(--bg-elevated)' : 'transparent',
                  color: subTab === 'videomaker' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Video Maker
              </button>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runStudioAction(
                  'audit',
                  '/api/clips/audit',
                  undefined,
                  'YouTube analytics & niche weights refreshed.',
                )
              }
              className="studio-btn-secondary px-2.5 py-1.5 text-xs disabled:opacity-50"
              title="Refresh YouTube views, likes, comments & niche weights"
            >
              <TrendingUp size={13} />
              <span>{busyAction === 'audit' ? 'Auditing...' : 'Refresh Analytics'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadOverview();
                void loadBragJobs();
              }}
              className="p-2 rounded-lg border transition-colors duration-150 hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title="Refresh Studio"
              aria-label="Refresh Studio"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {banner && (
          <div
            className="px-3.5 py-2.5 rounded-xl border text-xs"
            style={{
              backgroundColor:
                banner.type === 'err' ? 'var(--status-err-soft)' : 'var(--status-ok-soft)',
              borderColor: banner.type === 'err' ? 'var(--status-err)' : 'var(--status-ok)',
              color: banner.type === 'err' ? 'var(--status-err)' : 'var(--status-ok)',
            }}
          >
            {banner.text}
          </div>
        )}

        {subTab === 'automation' ? (
          <>
            {/* The 3 Main Studio Action Buttons + Loop Control */}
            <div className="surface-card p-5 rounded-xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <Activity size={14} style={{ color: loopEnabled ? 'var(--status-ok)' : 'var(--text-muted)' }} />
                  <span className="font-medium">
                    Daily Loop:{' '}
                    <span
                      className="font-mono px-1.5 py-0.5 rounded text-[11px]"
                      style={{
                        color: loopEnabled ? 'var(--status-ok)' : 'var(--text-muted)',
                        backgroundColor: loopEnabled ? 'var(--status-ok-soft)' : 'var(--bg-elevated)',
                      }}
                    >
                      {loopEnabled ? 'ACTIVE' : 'PAUSED'}
                    </span>
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    · {overview?.loop?.nextActionLabel || 'Manual trigger ready'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {overview?.loop?.cookiesExpired && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runStudioAction(
                          'cookies',
                          '/api/studio/cookies-refreshed',
                          undefined,
                          'Cookies marked refreshed & loop resumed.',
                        )
                      }
                      className="studio-btn-primary px-2.5 py-1.5 text-xs disabled:opacity-50"
                    >
                      Cookies Refreshed
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction === 'loop'}
                    onClick={() =>
                      void runStudioAction(
                        'loop',
                        loopEnabled ? '/api/studio/loop/pause' : '/api/studio/loop/start',
                      )
                    }
                    className="studio-btn-secondary disabled:opacity-50"
                  >
                    {loopEnabled ? <Pause size={13} /> : <Play size={13} />}
                    <span>{loopEnabled ? 'Pause Daily Loop' : 'Start Daily Loop'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runStudioAction('collect', '/api/studio/collect', undefined, 'Links collected.')
                  }
                  aria-label="Step 1: Collect Links"
                  className="p-4 rounded-xl border text-left transition-colors duration-150 hover:border-[var(--border-strong)] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--surface-highlight)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono" style={{ color: 'var(--accent-dim)' }}>
                      STEP 01
                    </span>
                    <Link2 size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'collect' ? 'Collecting Links...' : '1. Collect Links'}
                  </div>
                  <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {stats.videosCollected ?? 0} videos collected in queue
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runStudioAction(
                      'generate',
                      '/api/studio/generate-clips',
                      { limit: 2 },
                      'Clip generation started.',
                    )
                  }
                  aria-label="Step 2: Generate Clips"
                  className="p-4 rounded-xl border text-left transition-colors duration-150 hover:border-[var(--border-strong)] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--surface-highlight)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono" style={{ color: 'var(--accent-dim)' }}>
                      STEP 02
                    </span>
                    <Scissors size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'generate' ? 'Generating Clips...' : '2. Generate Clips'}
                  </div>
                  <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {stats.totalClips ?? 0} total clips tracked
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runStudioAction(
                      'upload',
                      '/api/studio/upload-next',
                      undefined,
                      'Upload triggered.',
                    )
                  }
                  aria-label="Step 3: Upload One Clip"
                  className="p-4 rounded-xl border text-left transition-colors duration-150 hover:border-[var(--border-strong)] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--surface-highlight)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono" style={{ color: 'var(--accent-dim)' }}>
                      STEP 03
                    </span>
                    <Upload size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'upload' ? 'Uploading Clip...' : '3. Upload One Clip'}
                  </div>
                  <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {stats.clipsReady ?? 0} ready · {uploadsToday}/{dailyUploadLimit} uploaded today
                  </div>
                </button>
              </div>
            </div>

            {/* 4 Audit & Performance KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div className="surface-card p-4 rounded-xl">
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Ready Reels / Clips</span>
                  <Film size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.clipsReady ?? 0}
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {uploadsToday}/{dailyUploadLimit} uploaded today · {stats.clipsFailed ?? 0} failed
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${quotaPct}%`,
                      backgroundColor: quotaPct >= 90 ? 'var(--status-warn)' : 'var(--accent)',
                    }}
                  />
                </div>
              </div>

              <div className="surface-card p-4 rounded-xl">
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Total Views</span>
                  <Eye size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {(stats.views ?? 0).toLocaleString()}
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {stats.likes ?? 0} likes · {stats.comments ?? 0} comments
                </div>
              </div>

              <div className="surface-card p-4 rounded-xl">
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Engagement Rate</span>
                  <Heart size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.engagement ?? 0}%
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {(overview?.channel?.subscriberCount ?? 0).toLocaleString()} subscribers
                </div>
              </div>

              <div className="surface-card p-4 rounded-xl">
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Avg Audit Score</span>
                  <TrendingUp size={14} style={{ color: 'var(--accent)' }} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.avgScore ?? '-'}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Niche optimization active
                </div>
              </div>
            </div>

            {/* Pipeline Summary */}
            {overview?.pipeline && (
              <div className="surface-card p-4 rounded-xl">
                <h2 className="text-xs font-semibold tracking-tight mb-3" style={{ color: 'var(--text-secondary)' }}>
                  Live System Pipeline
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  {overview.pipeline.map((step) => (
                    <div
                      key={step.key}
                      className="p-3 rounded-lg border text-center"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="text-lg font-semibold tabular-nums">{step.count}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {step.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Video Queue & Active Clips */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="surface-card p-4 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    Video Queue ({overview?.recentVideos?.length ?? 0})
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      void runStudioAction(
                        'cleanup',
                        '/api/studio/videos/cleanup-errors',
                        undefined,
                        'Cleared error videos.',
                      )
                    }
                    className="studio-btn-secondary px-2.5 py-1 text-[11px]"
                  >
                    <Trash2 size={12} />
                    <span>Clear Errors</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(overview?.recentVideos || []).map((v) => (
                    <div
                      key={v.videoId}
                      className="p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{v.title || v.videoId}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {v.channelTitle || 'YouTube'} · {v.clipCount ?? 0} clips
                        </div>
                      </div>
                      <span
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded border shrink-0"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        {v.status || 'queued'}
                      </span>
                    </div>
                  ))}
                  {(!overview?.recentVideos || overview.recentVideos.length === 0) && (
                    <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                      No videos in queue yet. Click Collect Links.
                    </div>
                  )}
                </div>
              </div>

              <div className="surface-card p-4 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">
                    Ready &amp; Today Clips ({overview?.recentClips?.length ?? 0})
                  </h2>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runStudioAction(
                        'cleanup-clips',
                        '/api/clips/cleanup-errors',
                        undefined,
                        'Cleared failed clips.',
                      )
                    }
                    className="studio-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                    <span>Clear Failed</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(overview?.recentClips || []).map((c) => {
                    const clipViews = c.audit?.views ?? c.views;
                    return (
                      <div
                        key={c.jobId}
                        className="p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">{c.title || c.jobId}</div>
                          <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            Status: {c.status}
                            {typeof clipViews === 'number' ? ` · ${clipViews} views` : ''}
                          </div>
                          {Array.isArray(c.hashtags) && c.hashtags.length > 0 && (
                            <div className="text-[10px] truncate mt-0.5 font-mono" style={{ color: 'var(--accent-dim)' }}>
                              {c.hashtags.slice(0, 5).join(' ')}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!c.youtubeVideoId && c.status !== 'error' && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                void runStudioAction(
                                  `seo-${c.jobId}`,
                                  `/api/clips/${encodeURIComponent(c.jobId)}/refresh-seo`,
                                  undefined,
                                  'Refreshed title, caption & hashtags from live search.',
                                )
                              }
                              className="studio-btn-secondary px-2 py-1 text-[11px] disabled:opacity-50"
                              title="Optimize title, caption & hashtags using live YouTube search"
                            >
                              {busyAction === `seo-${c.jobId}` ? 'SEO...' : 'SEO'}
                            </button>
                          )}
                          {c.status === 'rendered' && c.clipVideoUrl && !c.youtubeVideoId && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                void runStudioAction(
                                  `upload-${c.jobId}`,
                                  `/api/clips/${encodeURIComponent(c.jobId)}/upload`,
                                  undefined,
                                  'Clip uploaded to YouTube.',
                                )
                              }
                              className="studio-btn-primary px-2 py-1 text-[11px] disabled:opacity-50"
                            >
                              {busyAction === `upload-${c.jobId}` ? 'Uploading...' : 'Upload'}
                            </button>
                          )}
                          {c.youtubeUrl && (
                            <a
                              href={c.youtubeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="studio-btn-secondary px-2 py-1 text-[11px]"
                            >
                              YouTube
                            </a>
                          )}
                          {c.status === 'error' && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                void runStudioAction(
                                  `retry-${c.jobId}`,
                                  `/api/studio/clips/${encodeURIComponent(c.jobId)}/retry`,
                                )
                              }
                              className="studio-btn-secondary px-2 py-1 text-[11px] disabled:opacity-50"
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {(!overview?.recentClips || overview.recentClips.length === 0) && (
                    <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                      No clips queued yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Video Making Studio (Brag) */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleCreateVideo}
              className="surface-card p-5 rounded-xl space-y-4"
            >
              <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <Clapperboard size={16} style={{ color: 'var(--accent)' }} />
                <h2 className="text-sm font-semibold">Create Launch / Promo Video</h2>
              </div>

              <div>
                <label htmlFor="brag-target-url" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Target Website or Repo URL
                </label>
                <input
                  id="brag-target-url"
                  type="url"
                  required
                  value={bragUrl}
                  onChange={(e) => setBragUrl(e.target.value)}
                  placeholder="https://your-project.com"
                  className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="brag-format" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Format
                  </label>
                  <select
                    id="brag-format"
                    value={bragFormat}
                    onChange={(e) => setBragFormat(e.target.value as 'landscape' | 'portrait')}
                    className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="landscape">16:9 Landscape</option>
                    <option value="portrait">9:16 Vertical Short</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="brag-tone" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Tone
                  </label>
                  <select
                    id="brag-tone"
                    value={bragTone}
                    onChange={(e) => setBragTone(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="cinematic">Cinematic</option>
                    <option value="default">Default</option>
                    <option value="polished">Polished</option>
                    <option value="yc-parody">YC Parody</option>
                    <option value="chaotic">Chaotic</option>
                    <option value="deadpan">Deadpan</option>
                    <option value="app-store">App Store</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="brag-duration" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    Duration (sec)
                  </label>
                  <input
                    id="brag-duration"
                    type="number"
                    min={15}
                    max={60}
                    value={bragDuration}
                    onChange={(e) => setBragDuration(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="brag-brief" className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Director Brief (optional)
                  </label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={bragBusy}
                      onClick={handleGenerateBrief}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border transition-colors duration-150 hover:border-[var(--border-strong)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Sparkles size={11} style={{ color: 'var(--accent)' }} />
                      <span>Auto-Brief</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSendToAgy(
                          `Write a crisp ${bragDuration}s storyboard & Hyperframes script for ${bragUrl || 'our current workspace project'} (${bragFormat}, ${bragTone} tone).`,
                          defaultWorkspace,
                        )
                      }
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border transition-colors duration-150 hover:border-[var(--border-strong)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Bot size={11} style={{ color: 'var(--accent)' }} />
                      <span>Draft in AGY</span>
                    </button>
                  </div>
                </div>
                <textarea
                  id="brag-brief"
                  rows={5}
                  value={bragBrief}
                  onChange={(e) => setBragBrief(e.target.value)}
                  placeholder="Describe scenes, key product highlights, or paste AGY storyboard..."
                  className="w-full px-3 py-2 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] resize-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={bragBusy}
                className="w-full studio-btn-primary py-2 disabled:opacity-50"
              >
                {bragBusy ? 'Queueing Render...' : 'Render Launch Video'}
              </button>
            </form>

            <div className="surface-card p-5 rounded-xl space-y-3">
              <h2 className="text-sm font-semibold border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                Recent Video Renders ({bragJobs.length})
              </h2>
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {bragJobs.map((job, idx) => {
                  const jid = job.jobId || job.id || job.url || String(idx);
                  return (
                    <div
                      key={jid}
                      className="p-3 rounded-lg border text-xs space-y-1.5"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono truncate">{job.url || jid}</span>
                        <span
                          className="font-mono text-[10px] px-1.5 py-0.5 rounded border shrink-0"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          {job.status || 'pending'}
                        </span>
                      </div>
                      {job.videoUrl && (
                        <a
                          href={job.videoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline text-[11px] inline-block"
                          style={{ color: 'var(--accent-2)' }}
                        >
                          Open Rendered Video
                        </a>
                      )}
                      {job.error && (
                        <div className="text-[11px]" style={{ color: 'var(--status-err)' }}>
                          {job.error}
                        </div>
                      )}
                    </div>
                  );
                })}
                {bragJobs.length === 0 && (
                  <div className="text-xs py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    No rendered launch videos yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
