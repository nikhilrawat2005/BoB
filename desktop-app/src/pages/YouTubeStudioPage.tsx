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
        <div
          className="max-w-md w-full p-6 rounded-lg border text-center space-y-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Youtube size={24} className="mx-auto" style={{ color: 'var(--accent)' }} />
          <h2 className="text-base font-semibold">Connect Firebase for YouTube Studio</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Sign in with your Bob account to access the 3-step Shorts pipeline, live audit views, and Brag video studio.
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

  const stats = overview?.stats || {};
  const quota = overview?.quota || {};
  const loopEnabled = Boolean(overview?.loop?.enabled);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Studio Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Youtube size={18} style={{ color: 'var(--accent)' }} />
              <span>YouTube Automation &amp; Video Studio</span>
            </h1>
            <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {overview?.serverIstLabel ? `Server IST: ${overview.serverIstLabel}` : 'Synced Studio'}
              {overview?.channel?.connected && overview.channel.channelTitle
                ? ` · Channel: ${overview.channel.channelTitle}`
                : ' · Channel not connected'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex rounded-md border p-0.5"
              style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => setSubTab('automation')}
                className="px-3 py-1 rounded text-xs font-medium"
                style={{
                  backgroundColor:
                    subTab === 'automation' ? 'var(--bg-elevated)' : 'transparent',
                }}
              >
                Automation &amp; Audit
              </button>
              <button
                type="button"
                onClick={() => setSubTab('videomaker')}
                className="px-3 py-1 rounded text-xs font-medium"
                style={{
                  backgroundColor:
                    subTab === 'videomaker' ? 'var(--bg-elevated)' : 'transparent',
                }}
              >
                Video Maker
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                void loadOverview();
                void loadBragJobs();
              }}
              className="p-1.5 rounded-md border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
              title="Refresh Studio"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {banner && (
          <div
            className="px-3.5 py-2.5 rounded-lg border text-xs"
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
            <div
              className="p-4 rounded-lg border space-y-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <Activity size={14} style={{ color: loopEnabled ? 'var(--status-ok)' : 'var(--text-muted)' }} />
                  <span className="font-medium">
                    Daily Loop: {loopEnabled ? 'ACTIVE' : 'PAUSED'}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    · {overview?.loop?.nextActionLabel || 'Manual trigger ready'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={busyAction === 'loop'}
                  onClick={() =>
                    void runStudioAction(
                      'loop',
                      loopEnabled ? '/api/studio/loop/pause' : '/api/studio/loop/start',
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  {loopEnabled ? <Pause size={13} /> : <Play size={13} />}
                  <span>{loopEnabled ? 'Pause Daily Loop' : 'Start Daily Loop'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runStudioAction('collect', '/api/studio/collect', undefined, 'Links collected.')
                  }
                  className="p-4 rounded-lg border text-left transition-colors duration-150 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono" style={{ color: 'var(--accent)' }}>
                      STEP 01
                    </span>
                    <Link2 size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'collect' ? 'Collecting Links…' : '1. Collect Links'}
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
                  className="p-4 rounded-lg border text-left transition-colors duration-150 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono" style={{ color: 'var(--accent)' }}>
                      STEP 02
                    </span>
                    <Scissors size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'generate' ? 'Generating Clips…' : '2. Generate Clips'}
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
                  className="p-4 rounded-lg border text-left transition-colors duration-150 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono" style={{ color: 'var(--accent)' }}>
                      STEP 03
                    </span>
                    <Upload size={15} style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="text-sm font-semibold">
                    {busyAction === 'upload' ? 'Uploading Clip…' : '3. Upload One Clip'}
                  </div>
                  <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {stats.clipsReady ?? 0} ready · {quota.uploadsToday ?? 0}/
                    {quota.dailyUploadLimit ?? 6} uploaded today
                  </div>
                </button>
              </div>
            </div>

            {/* 4 Audit & Performance KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div
                className="p-4 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Ready Reels / Clips</span>
                  <Film size={14} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.clipsReady ?? 0}
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {quota.uploadsToday ?? 0} uploaded today · {stats.clipsFailed ?? 0} failed
                </div>
              </div>

              <div
                className="p-4 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Total Views</span>
                  <Eye size={14} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {(stats.views ?? 0).toLocaleString()}
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {stats.likes ?? 0} likes · {stats.comments ?? 0} comments
                </div>
              </div>

              <div
                className="p-4 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Engagement Rate</span>
                  <Heart size={14} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.engagement ?? 0}%
                </div>
                <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {(overview?.channel?.subscriberCount ?? 0).toLocaleString()} subscribers
                </div>
              </div>

              <div
                className="p-4 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Avg Audit Score</span>
                  <TrendingUp size={14} />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {stats.avgScore ?? '—'}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Niche optimization active
                </div>
              </div>
            </div>

            {/* Pipeline Summary */}
            {overview?.pipeline && (
              <div
                className="p-4 rounded-lg border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <h2 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                  Live System Pipeline
                </h2>
                <div className="grid grid-cols-5 gap-2">
                  {overview.pipeline.map((step) => (
                    <div
                      key={step.key}
                      className="p-3 rounded border text-center"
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
              <div
                className="p-4 rounded-lg border space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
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
                    className="flex items-center gap-1 text-xs px-2 py-1 rounded border"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Trash2 size={12} />
                    <span>Clear Errors</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(overview?.recentVideos || []).map((v) => (
                    <div
                      key={v.videoId}
                      className="p-2.5 rounded border text-xs flex items-center justify-between gap-2"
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
                      <span className="font-mono text-[11px] shrink-0">{v.status || 'queued'}</span>
                    </div>
                  ))}
                  {(!overview?.recentVideos || overview.recentVideos.length === 0) && (
                    <div className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>
                      No videos in queue yet. Click Collect Links.
                    </div>
                  )}
                </div>
              </div>

              <div
                className="p-4 rounded-lg border space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <h2 className="text-sm font-semibold">
                  Ready &amp; Today Clips ({overview?.recentClips?.length ?? 0})
                </h2>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(overview?.recentClips || []).map((c) => {
                    const clipViews = c.audit?.views ?? c.views;
                    return (
                    <div
                      key={c.jobId}
                      className="p-2.5 rounded border text-xs flex items-center justify-between gap-2"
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
                      </div>

                      {c.status === 'error' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runStudioAction(
                              `retry-${c.jobId}`,
                              `/api/studio/clips/${c.jobId}/retry`,
                            )
                          }
                          className="px-2 py-1 rounded border text-[11px]"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          Retry
                        </button>
                      )}
                    </div>
                    );
                  })}
                  {(!overview?.recentClips || overview.recentClips.length === 0) && (
                    <div className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>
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
              className="p-5 rounded-lg border space-y-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2">
                <Clapperboard size={16} style={{ color: 'var(--accent)' }} />
                <h2 className="text-sm font-semibold">Create Launch / Promo Video</h2>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Target Website or Repo URL</label>
                <input
                  type="url"
                  required
                  value={bragUrl}
                  onChange={(e) => setBragUrl(e.target.value)}
                  placeholder="https://your-project.com"
                  className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1">Format</label>
                  <select
                    value={bragFormat}
                    onChange={(e) => setBragFormat(e.target.value as 'landscape' | 'portrait')}
                    className="w-full px-2 py-1.5 rounded border text-xs outline-none"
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
                  <label className="block text-xs font-medium mb-1">Tone</label>
                  <select
                    value={bragTone}
                    onChange={(e) => setBragTone(e.target.value)}
                    className="w-full px-2 py-1.5 rounded border text-xs outline-none"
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
                  <label className="block text-xs font-medium mb-1">Duration (sec)</label>
                  <input
                    type="number"
                    min={15}
                    max={60}
                    value={bragDuration}
                    onChange={(e) => setBragDuration(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded border text-xs font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium">Director Brief (optional)</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={bragBusy}
                      onClick={handleGenerateBrief}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Sparkles size={11} />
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
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Bot size={11} />
                      <span>Draft in AGY</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={bragBrief}
                  onChange={(e) => setBragBrief(e.target.value)}
                  placeholder="Describe scenes, key product highlights, or paste AGY storyboard…"
                  className="w-full px-3 py-2 rounded border text-xs outline-none resize-none"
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
                className="w-full py-2 rounded-md text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {bragBusy ? 'Queueing Render…' : 'Render Launch Video'}
              </button>
            </form>

            <div
              className="p-5 rounded-lg border space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <h2 className="text-sm font-semibold">Recent Video Renders ({bragJobs.length})</h2>
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {bragJobs.map((job, idx) => {
                  const jid = job.jobId || job.id || job.url || String(idx);
                  return (
                  <div
                    key={jid}
                    className="p-3 rounded border text-xs space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono truncate">{job.url || jid}</span>
                      <span className="font-mono text-[11px]">{job.status || 'pending'}</span>
                    </div>
                    {job.videoUrl && (
                      <a
                        href={job.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[11px] inline-block"
                        style={{ color: 'var(--accent)' }}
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
                  <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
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
