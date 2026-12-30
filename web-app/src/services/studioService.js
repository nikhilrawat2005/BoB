const { db } = require('../config/firebase');
const clipService = require('./clipService');
const youtubeTrendingService = require('./youtubeTrendingService');
const youtubeUploadService = require('./youtubeUploadService');
const youtubeAuditService = require('./youtubeAuditService');
const youtubeService = require('./youtubeService');

const IST_OFFSET_MS = 330 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const READY_REPLENISH_THRESHOLD = 2;

const DEFAULT_STUDIO_SETTINGS = Object.freeze({
  dailyVideoLimit: 10,
  maxClipsPerVideo: 5,
  dailyUploadLimit: 6,
  uploadStartHourIst: 12,
  uploadGapMinutes: 120,
  privacyStatus: 'public',
  timezone: 'Asia/Kolkata',
  loopEnabled: false,
});

const DEFAULT_LOOP_STATE = Object.freeze({
  enabled: false,
  status: 'idle',
  step: 'idle',
  stepLabel: 'Loop is off',
  nextActionAt: null,
  nextActionLabel: 'Turn the loop on',
  pausedAt: null,
  pausedFromStatus: null,
  startedAt: null,
  runId: null,
  runDate: null,
  batchSeq: 1,
  batchId: null,
  collectedCount: 0,
  generatedCount: 0,
  uploadedCount: 0,
  failedCount: 0,
  collectEmptyCount: 0,
  collectAttempts: 0,
  lastCollectAt: null,
  lastGenerateAt: null,
  lastUploadAt: null,
  lastTickAt: null,
  lastError: null,
  lockUntil: null,
  cookiesExpired: false,
  cookiesExpiredAt: null,
  cookiesRefreshedAt: null,
  uploadBlockedUntil: null,
  uploadBlockedReason: null,
});

function isCookieExpiryError(msg = '') {
  return /not a bot|sign in to confirm|Refresh YT_COOKIES_B64|YT_COOKIES_B64|cookies are no longer valid|cookies.*(expired|rotated)|login required|use --cookies/i.test(String(msg || ''));
}

function isUploadBlocked(state, nowMs = Date.now()) {
  return Number(state?.uploadBlockedUntil || 0) > nowMs;
}

function computeUploadLimitCooldownUntil(nowMs = Date.now(), msg = '') {
  const isQuota = /quotaExceeded/i.test(String(msg || ''));
  if (isQuota) {
    // YouTube API quota resets around midnight Pacific (~13:30 IST); wait at least 4h or until next 13:35 IST.
    const today1335 = istStartOfDay(new Date(nowMs), 13, 35);
    const target = today1335 > (nowMs + 2 * 60 * MINUTE_MS)
      ? today1335
      : nextIstDayStart(new Date(nowMs), 13, 35);
    return Math.max(nowMs + 4 * 60 * MINUTE_MS, target);
  }
  // uploadLimitExceeded is a rolling 24h channel cap — check again after 6 hours instead of every 3 min.
  return nowMs + 6 * 60 * MINUTE_MS;
}

const TICK_LOCKS = new Set();
const STALE_CLIP_JOB_MS = 25 * MINUTE_MS;
const OVERVIEW_CACHE_TTL_MS = 20 * 1000;
const TICK_BUDGET_MS = 48 * 1000;
const overviewCache = new Map(); // userId -> { data, ts }

function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function invalidateOverviewCache(userId) {
  if (userId) overviewCache.delete(userId);
}

async function recoverStaleClipJobs(userId, jobs = []) {
  const nowMs = Date.now();
  let recovered = 0;
  for (const job of jobs) {
    if (job.status === 'uploading' && !job.youtubeVideoId) {
      const upHeartbeatMs = toMs(job.updatedAt || job.startedAt || job.createdAt);
      if (upHeartbeatMs && (nowMs - upHeartbeatMs) > 10 * MINUTE_MS) {
        if (job.clipVideoUrl) {
          job.status = 'rendered';
          job.error = null;
          job.progress = { phase: 5, label: 'Upload timed out — clip preserved in ready queue', done: 5, total: 5 };
          if (db && userId && job.jobId) {
            await db.collection('users').doc(userId).collection('clipJobs').doc(job.jobId).set({
              status: 'rendered',
              error: null,
              updatedAt: new Date(nowMs).toISOString(),
              progress: job.progress,
            }, { merge: true }).catch(() => {});
          }
        } else {
          const msg = 'Upload timed out (>10m) — click Retry to re-render.';
          job.status = 'error';
          job.error = msg;
          await clipService.markClipJobStaleError(userId, job.jobId, msg).catch(() => {});
        }
        recovered += 1;
      }
      continue;
    }
    if (!['queued', 'running', 'rendering'].includes(job.status)) continue;
    const heartbeatMs = toMs(job.updatedAt || job.startedAt || job.createdAt);
    if (!heartbeatMs || (nowMs - heartbeatMs) <= STALE_CLIP_JOB_MS) continue;
    const phase = job.progress?.phase ?? '?';
    const msg = `Render worker timed out (>25m, stuck at Phase ${phase}) — click Retry to re-run.`;
    job.status = 'error';
    job.error = msg;
    job.finishedAt = new Date(nowMs).toISOString();
    job.progress = { phase: 0, label: msg, done: 0, total: 5 };
    await clipService.markClipJobStaleError(userId, job.jobId, msg).catch(() => {});
    recovered += 1;
  }
  return recovered;
}

function requireDb() {
  if (!db) throw new Error('Firestore is not configured on this server.');
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function istParts(date = new Date()) {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function istDateKey(date = new Date()) {
  const p = istParts(date);
  return `${p.year}-${pad(p.month + 1)}-${pad(p.day)}`;
}

function istStartOfDay(date = new Date(), hour = 0, minute = 0) {
  const p = istParts(date);
  return Date.UTC(p.year, p.month, p.day, hour, minute, 0, 0) - IST_OFFSET_MS;
}

function nextIstDayStart(date = new Date(), hour = 0, minute = 0) {
  return istStartOfDay(new Date(date.getTime() + 24 * 60 * MINUTE_MS), hour, minute);
}

function formatIstTime(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms) + IST_OFFSET_MS);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function formatIstDateTime(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms) + IST_OFFSET_MS);
  return `${pad(d.getUTCDate())} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} IST`;
}

function toMs(value) {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function sanitizeSettings(raw = {}) {
  return {
    dailyVideoLimit: clampInt(raw.dailyVideoLimit, 1, 10, DEFAULT_STUDIO_SETTINGS.dailyVideoLimit),
    maxClipsPerVideo: clampInt(raw.maxClipsPerVideo, 1, 5, DEFAULT_STUDIO_SETTINGS.maxClipsPerVideo),
    dailyUploadLimit: clampInt(raw.dailyUploadLimit, 1, 6, DEFAULT_STUDIO_SETTINGS.dailyUploadLimit),
    uploadStartHourIst: clampInt(raw.uploadStartHourIst, 0, 22, DEFAULT_STUDIO_SETTINGS.uploadStartHourIst),
    uploadGapMinutes: clampInt(raw.uploadGapMinutes, 10, 180, DEFAULT_STUDIO_SETTINGS.uploadGapMinutes),
    privacyStatus: ['public', 'unlisted', 'private'].includes(raw.privacyStatus)
      ? raw.privacyStatus
      : DEFAULT_STUDIO_SETTINGS.privacyStatus,
    timezone: 'Asia/Kolkata',
    loopEnabled: Boolean(raw.loopEnabled),
  };
}

function ensureRunState(state, dateKey = istDateKey()) {
  if (state.runDate === dateKey && state.runId) {
    return {
      ...state,
      batchSeq: Number(state.batchSeq || 1),
      batchId: state.batchId || state.runId,
    };
  }
  const paused = state.status === 'paused';
  const cookiesExpired = Boolean(state.cookiesExpired);
  const uploadBlockedActive = Number(state.uploadBlockedUntil || 0) > Date.now();
  const runId = `run_${dateKey}`;
  return {
    ...state,
    runId,
    runDate: dateKey,
    batchSeq: 1,
    batchId: runId,
    collectedCount: 0,
    generatedCount: 0,
    uploadedCount: 0,
    failedCount: 0,
    collectEmptyCount: 0,
    collectAttempts: 0,
    lastCollectAt: null,
    lastGenerateAt: null,
    lastUploadAt: null,
    lastError: (cookiesExpired || uploadBlockedActive) ? state.lastError : null,
    cookiesExpired,
    cookiesExpiredAt: state.cookiesExpiredAt || null,
    uploadBlockedUntil: uploadBlockedActive ? Number(state.uploadBlockedUntil) : null,
    uploadBlockedReason: uploadBlockedActive ? (state.uploadBlockedReason || null) : null,
    status: paused ? 'paused' : (state.enabled ? (cookiesExpired ? 'waiting' : (uploadBlockedActive ? 'completed_today' : 'collecting')) : 'idle'),
    step: paused ? 'paused' : (state.enabled ? (cookiesExpired ? 'waiting' : (uploadBlockedActive ? 'completed_today' : 'collecting')) : 'idle'),
    stepLabel: paused
      ? state.stepLabel
      : (state.enabled
        ? (cookiesExpired
          ? 'YouTube cookies expired — refresh YT_COOKIES_B64 in Bob HQ & GitHub Secrets'
          : (uploadBlockedActive
            ? `YouTube 24h upload limit cooldown active — resuming at ${formatIstDateTime(state.uploadBlockedUntil)}`
            : 'New day — collecting fresh links'))
        : 'Loop is off'),
    nextActionAt: state.enabled ? (uploadBlockedActive ? Number(state.uploadBlockedUntil) : Date.now()) : null,
    nextActionLabel: state.enabled
      ? (cookiesExpired
        ? 'Checking upload queue'
        : (uploadBlockedActive ? `Retry upload ${formatIstDateTime(state.uploadBlockedUntil)}` : 'Starting now'))
      : 'Turn the loop on',
  };
}

function loopRef(userId) {
  return db.collection('studioLoops').doc(userId);
}

function userRef(userId) {
  return db.collection('users').doc(userId);
}

function videosRef(userId) {
  return userRef(userId).collection('studioVideos');
}

function settingsRef(userId) {
  return userRef(userId).collection('studioSettings').doc('config');
}

function runRef(userId, runId) {
  return userRef(userId).collection('studioRuns').doc(runId);
}

async function getStudioSettings(userId) {
  requireDb();
  const snap = await settingsRef(userId).get();
  const data = snap.exists ? snap.data() : {};
  return { ...sanitizeSettings(data), userId, updatedAt: data.updatedAt || null };
}

async function saveStudioSettings(userId, updates = {}) {
  requireDb();
  const current = await getStudioSettings(userId);
  const next = sanitizeSettings({ ...current, ...updates });
  await settingsRef(userId).set({ ...next, userId, updatedAt: new Date().toISOString() }, { merge: true });

  // Keep the legacy clip settings in sync for manual clip creation and the old
  // Automate panel. The Studio still owns its own limits.
  try {
    await clipService.saveUserClipSettings(userId, {
      dailyCount: next.dailyVideoLimit,
      privacyStatus: next.privacyStatus,
      scheduleStartHourIst: next.uploadStartHourIst,
    });
  } catch (err) {
    console.warn('[studio] legacy settings sync warn:', err.message);
  }

  return { ...next, userId };
}

async function getLoopState(userId) {
  requireDb();
  const snap = await loopRef(userId).get();
  return {
    ...DEFAULT_LOOP_STATE,
    ...(snap.exists ? snap.data() : {}),
    userId,
  };
}

async function saveLoopState(state, opts = {}) {
  requireDb();
  const snap = await loopRef(state.userId).get();
  const latest = snap.exists ? snap.data() : null;
  const latestPaused = latest?.status === 'paused' && latest?.enabled === false;
  const incomingPaused = state.status === 'paused' || state.enabled === false;

  // A tick may be in flight when the user taps Pause. Work already in progress
  // can finish, but its stale state must never switch the loop back on.
  let next = state;
  if (latestPaused && !incomingPaused && !opts.allowResume) {
    next = {
      ...state,
      enabled: false,
      status: 'paused',
      step: 'paused',
      stepLabel: latest.stepLabel || state.stepLabel || 'Paused',
      pausedAt: latest.pausedAt || state.pausedAt || null,
      pausedFromStatus: latest.pausedFromStatus || state.pausedFromStatus || null,
      nextActionAt: latest.nextActionAt ?? state.nextActionAt ?? null,
      nextActionLabel: latest.nextActionLabel || 'Resume to continue from this point',
    };
  }

  const clean = {
    ...next,
    userId: state.userId,
    updatedAt: new Date().toISOString(),
  };
  delete clean.lockUntil;
  await loopRef(state.userId).set(clean, { merge: true });
  return clean;
}

async function listStudioVideos(userId, limit = 100) {
  requireDb();
  const snap = await videosRef(userId).orderBy('collectedAt', 'desc').limit(limit).get();
  return snap.docs.map((d) => ({ videoId: d.id, ...d.data() }));
}

function activeBatchIdFor(state) {
  return state?.batchId || state?.runId;
}

async function listTodayVideos(userId, runId) {
  const all = await listStudioVideos(userId, 100);
  return all.filter((v) => v.runId === runId);
}

async function listBatchVideos(userId, state) {
  const batchId = activeBatchIdFor(state);
  const all = await listStudioVideos(userId, 100);
  return all.filter((v) => (v.batchId || v.runId) === batchId);
}

function startNextReplenishBatch(state, reasonLabel, delayMs = 5000) {
  if (state.cookiesExpired) {
    state.status = 'waiting';
    state.step = 'waiting';
    state.stepLabel = 'YouTube cookies expired — clip making paused · refresh YT_COOKIES_B64';
    state.nextActionAt = Date.now() + 15 * MINUTE_MS;
    state.nextActionLabel = 'Clip making paused until cookies refreshed';
    return;
  }
  const nextSeq = Number(state.batchSeq || 1) + 1;
  state.batchSeq = nextSeq;
  state.batchId = `${state.runId}_b${nextSeq}`;
  state.collectAttempts = 0;
  state.collectEmptyCount = 0;
  state.status = 'collecting';
  state.step = 'collecting';
  state.stepLabel = reasonLabel;
  state.nextActionAt = Date.now() + delayMs;
  state.nextActionLabel = 'Replenishing video links';
  state.lastError = null;
}

async function upsertRun(userId, state, extra = {}) {
  requireDb();
  const now = new Date().toISOString();
  await runRef(userId, state.runId).set({
    runId: state.runId,
    date: state.runDate,
    status: state.status,
    videosCollected: Number(extra.videosCollected || 0),
    clipsGenerated: Number(extra.clipsGenerated || 0),
    uploadsToday: Number(extra.uploadsToday || 0),
    lastError: state.lastError || null,
    updatedAt: now,
    ...extra,
  }, { merge: true });
}

async function acquireLoopLock(userId, ttlMs = 4 * MINUTE_MS) {
  requireDb();
  return db.runTransaction(async (tx) => {
    const ref = loopRef(userId);
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : {};
    const lockUntil = toMs(data.lockUntil);
    if (lockUntil > Date.now()) return false;
    tx.set(ref, { lockUntil: new Date(Date.now() + ttlMs).toISOString() }, { merge: true });
    return true;
  });
}

async function releaseLoopLock(userId) {
  try {
    await loopRef(userId).set({ lockUntil: null }, { merge: true });
  } catch (_) {
    // A released lock is best-effort; the TTL will expire anyway.
  }
}

async function collectVideos(userId, opts = {}) {
  const settings = opts.settings || await getStudioSettings(userId);
  let state = ensureRunState(await getLoopState(userId), istDateKey());
  if (state.cookiesExpired && !opts.ignoreCookiesExpired) {
    const existing = await listBatchVideos(userId, state);
    return {
      added: [],
      videos: existing,
      remaining: Math.max(0, settings.dailyVideoLimit - existing.length),
      pausedForCookies: true,
      message: 'YouTube cookies expired — refresh YT_COOKIES_B64 & click Mark Refreshed to resume link collection.',
    };
  }
  const batchId = activeBatchIdFor(state);

  const existing = await listBatchVideos(userId, state);
  const remaining = Math.max(0, settings.dailyVideoLimit - existing.length);
  if (remaining === 0) {
    state = {
      ...state,
      collectedCount: existing.length,
      lastCollectAt: state.lastCollectAt || new Date().toISOString(),
    };
    await saveLoopState(state);
    return { added: [], videos: existing, remaining: 0, message: 'Daily video limit already collected.' };
  }

  const requestCount = Math.min(10, remaining + Math.min(4, remaining));
  const found = await youtubeTrendingService.findDailyTrendingVideos(userId, { count: requestCount });
  const allRecentVideos = await listStudioVideos(userId, 500);
  const existingIds = new Set(allRecentVideos.map((v) => v.videoId));
  const recentJobs = await clipService.listClipJobs(userId, 500);
  const jobVideoIds = new Set(recentJobs.map((j) => j.videoId || j.sourceVideoId).filter(Boolean));

  const batch = db.batch();
  const added = [];
  for (const v of (found.videos || [])) {
    if (added.length >= remaining) break;
    if (!v.videoId || existingIds.has(v.videoId) || jobVideoIds.has(v.videoId)) continue;
    const now = new Date().toISOString();
    const doc = {
      videoId: v.videoId,
      url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
      title: v.title || `YouTube Video (${v.videoId})`,
      channelTitle: v.channelTitle || '',
      durationSec: Number(v.durationSec || 0),
      viewCount: Number(v.viewCount || 0),
      likeCount: Number(v.likeCount || 0),
      caption: v.caption || null,
      tags: Array.isArray(v.tags) ? v.tags.slice(0, 15) : [],
      niche: v.niche || 'general',
      status: 'collected',
      runId: state.runId,
      batchId,
      runDate: state.runDate,
      clipCount: 0,
      clipJobIds: [],
      error: null,
      collectedAt: now,
      updatedAt: now,
    };
    batch.set(videosRef(userId).doc(v.videoId), doc, { merge: true });
    added.push(doc);
  }
  if (added.length > 0) await batch.commit();

  const videos = await listBatchVideos(userId, state);
  const nowIso = new Date().toISOString();
  state = {
    ...state,
    collectedCount: videos.length,
    lastCollectAt: nowIso,
    nextActionAt: Date.now() + 3000,
    nextActionLabel: 'Starting clip generation',
    lastError: null,
  };
  if (state.enabled && videos.length >= settings.dailyVideoLimit) {
    state.status = 'generating';
    state.step = 'generating';
    state.stepLabel = 'Videos collected — generating clips';
  }
  await saveLoopState(state);
  await upsertRun(userId, state, {
    videosCollected: videos.length,
    startedAt: state.startedAt || nowIso,
  });

  return {
    added,
    videos,
    remaining: Math.max(0, settings.dailyVideoLimit - videos.length),
    totalCandidates: found.totalCandidates || 0,
  };
}

async function generateClips(userId, baseUrl, opts = {}) {
  invalidateOverviewCache(userId);
  const settings = opts.settings || await getStudioSettings(userId);
  let state = ensureRunState(await getLoopState(userId), istDateKey());
  if (state.cookiesExpired && !opts.ignoreCookiesExpired) {
    const videos = await listBatchVideos(userId, state);
    return {
      processed: 0,
      created: 0,
      jobs: [],
      skipped: [],
      errors: [],
      pending: 0,
      videos,
      pausedForCookies: true,
      message: 'YouTube cookies expired — refresh YT_COOKIES_B64 & click Mark Refreshed to resume clip making.',
    };
  }
  const batchId = activeBatchIdFor(state);
  const videos = await listBatchVideos(userId, state);
  const jobs = await clipService.listClipJobs(userId, 300);
  await recoverStaleClipJobs(userId, jobs);
  const activeCount = jobs.filter((j) => ['queued', 'running', 'rendering'].includes(j.status)).length;
  const jobsByVideo = new Map();
  for (const job of jobs) {
    const id = job.videoId || job.sourceVideoId;
    if (!id) continue;
    if (!jobsByVideo.has(id)) jobsByVideo.set(id, []);
    jobsByVideo.get(id).push(job);
  }

  // Reconcile video docs that already have clip jobs so Studio status reflects
  // current job outcomes (e.g. all failed -> 'error', or recovered -> 'clips_ready').
  for (const video of videos) {
    const existing = jobsByVideo.get(video.videoId) || [];
    if (existing.length === 0) continue;
    const active = existing.filter((j) => j.status !== 'error');
    const firstError = existing.find((j) => j.status === 'error');
    const desiredStatus = active.length > 0 ? 'clips_ready' : 'error';
    const desiredError = active.length > 0 ? null : (firstError?.error || video.error || 'Clip jobs failed.');
    if (video.status === desiredStatus && (video.error || null) === desiredError && Number(video.clipCount || 0) === existing.length) {
      continue;
    }
    await videosRef(userId).doc(video.videoId).set({
      status: desiredStatus,
      clipCount: existing.length,
      clipJobIds: existing.map((j) => j.jobId).filter(Boolean),
      error: desiredError,
      updatedAt: new Date().toISOString(),
      generatedAt: active.length > 0 ? (video.generatedAt || new Date().toISOString()) : null,
    }, { merge: true });
  }

  const pending = videos.filter((v) => {
    if (!['collected', 'clipping'].includes(v.status)) return false;
    const existing = jobsByVideo.get(v.videoId) || [];
    if (existing.length > 0) return false;
    return true;
  });

  if (activeCount >= 5 && pending.length > 0 && !opts.force) {
    return {
      processed: 0,
      created: 0,
      jobs: [],
      skipped: [],
      errors: [],
      pending: pending.length,
      videos,
      throttled: true,
    };
  }

  const limit = Math.max(1, Math.min(5, Number(opts.limit) || 1));
  const selected = pending.slice(0, limit);
  const createdJobs = [];
  const skipped = [];
  const errors = [];
  const deadlineMs = Number(opts.deadlineMs || 0);

  for (const video of selected) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs - 3000) {
      break;
    }
    const nowIso = new Date().toISOString();
    await videosRef(userId).doc(video.videoId).set({
      status: 'clipping',
      updatedAt: nowIso,
      error: null,
    }, { merge: true });

    const transcriptRes = await youtubeService.fetchTimestampedTranscriptDetailed(video.videoId, { attempts: 1, timeoutMs: 7000 });
    const segments = transcriptRes.segments || [];

    if (segments.length === 0) {
      if (transcriptRes.permanentNoCaptions && video.caption !== 'true') {
        const reason = transcriptRes.reason || 'No captions/transcript available for this video.';
        await videosRef(userId).doc(video.videoId).set({
          status: 'skipped',
          error: reason,
          updatedAt: new Date().toISOString(),
        }, { merge: true });
        skipped.push({ videoId: video.videoId, title: video.title, reason });
        continue;
      }

      // Transcript fetch was blocked/unavailable on the backend IP (e.g. cloud datacenter
      // challenge) even though captions are expected. Delegate transcript extraction
      // and segment planning to the 16GB GitHub worker instead of skipping the video.
      try {
        const job = await clipService.startClipJob(userId, {
          sourceUrl: video.url,
          sourceVideoId: video.videoId,
          title: video.title,
          channelTitle: video.channelTitle || '',
          sourceTags: video.tags || [],
          niche: video.niche || 'general',
          runId: state.runId,
          batchId,
          clipIndex: 0,
          clipCount: 1,
          requestedMaxClips: settings.maxClipsPerVideo,
          deferUpload: true,
          autoUpload: false,
          skipTranscriptPreflight: true,
          privacyStatus: settings.privacyStatus,
        }, baseUrl);
        createdJobs.push(job);
        await videosRef(userId).doc(video.videoId).set({
          status: 'clips_ready',
          clipCount: 1,
          clipJobIds: [job.jobId],
          error: null,
          updatedAt: new Date().toISOString(),
          generatedAt: new Date().toISOString(),
        }, { merge: true });
      } catch (err) {
        errors.push({ videoId: video.videoId, error: err.message });
        await videosRef(userId).doc(video.videoId).set({
          status: 'error',
          error: err.message,
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }
      continue;
    }

    let plans = [];
    try {
      plans = await clipService.planMultipleClipSegmentsWithLLM({
        userId,
        sourceTitle: video.title,
        channelTitle: video.channelTitle || '',
        niche: video.niche || 'general',
        sourceTags: video.tags || [],
        segments,
        maxClips: settings.maxClipsPerVideo,
      });
    } catch (err) {
      plans = [];
      errors.push({ videoId: video.videoId, error: `Planner failed: ${err.message}` });
    }

    if (!plans || plans.length === 0) {
      await videosRef(userId).doc(video.videoId).set({
        status: 'skipped',
        error: 'No suitable clip segments were found.',
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      skipped.push({ videoId: video.videoId, title: video.title, reason: 'No suitable segments found.' });
      continue;
    }

    const videoJobs = [];
    for (let i = 0; i < plans.length; i += 1) {
      if (deadlineMs > 0 && Date.now() >= deadlineMs - 2000) {
        break;
      }
      try {
        if (i > 0) await new Promise((r) => setTimeout(r, 1200));
        const segWindow = segments.filter(
          (s) => (s.startSec + (s.durationSec || 2)) > plans[i].startSec && s.startSec < plans[i].endSec
        );
        const job = await clipService.createPlannedClipJob(userId, {
          sourceUrl: video.url,
          videoId: video.videoId,
          sourceVideoId: video.videoId,
          sourceTitle: video.title,
          channelTitle: video.channelTitle || '',
          sourceTags: video.tags || [],
          niche: video.niche || 'general',
          runId: state.runId,
          batchId,
          clipIndex: i,
          clipCount: plans.length,
          segment: plans[i],
          windowSegments: segWindow,
          privacyStatus: settings.privacyStatus,
        }, baseUrl);
        videoJobs.push(job);
        createdJobs.push(job);
      } catch (err) {
        errors.push({ videoId: video.videoId, clipIndex: i, error: err.message });
      }
    }

    const finalStatus = videoJobs.length > 0 ? 'clips_ready' : 'error';
    await videosRef(userId).doc(video.videoId).set({
      status: finalStatus,
      clipCount: videoJobs.length,
      clipJobIds: videoJobs.map((j) => j.jobId),
      error: videoJobs.length === 0 ? (errors[errors.length - 1]?.error || 'Could not create clip jobs.') : null,
      updatedAt: new Date().toISOString(),
      generatedAt: videoJobs.length > 0 ? new Date().toISOString() : null,
    }, { merge: true });
  }

  const afterVideos = await listBatchVideos(userId, state);
  const afterJobs = await clipService.listClipJobs(userId, 300);
  const todayJobs = afterJobs.filter((j) => j.runId === state.runId);
  const freshJobsByVideo = new Map();
  for (const job of afterJobs) {
    const id = job.videoId || job.sourceVideoId;
    if (!id) continue;
    if (!freshJobsByVideo.has(id)) freshJobsByVideo.set(id, []);
    freshJobsByVideo.get(id).push(job);
  }
  const remaining = afterVideos.filter((v) => {
    if (!['collected', 'clipping'].includes(v.status)) return false;
    return !(freshJobsByVideo.get(v.videoId) || []).length;
  }).length;

  const hitCookieError = errors.find((e) => isCookieExpiryError(e?.error));
  state = {
    ...state,
    generatedCount: todayJobs.length,
    failedCount: afterVideos.filter((v) => v.status === 'skipped' || v.status === 'error').length,
    collectedCount: afterVideos.length,
    lastGenerateAt: new Date().toISOString(),
    cookiesExpired: Boolean(state.cookiesExpired || hitCookieError),
    cookiesExpiredAt: hitCookieError ? new Date().toISOString() : (state.cookiesExpiredAt || null),
    nextActionAt: hitCookieError ? Date.now() + 15 * 1000 : (remaining > 0 ? Date.now() + 2 * MINUTE_MS : null),
    nextActionLabel: hitCookieError
      ? 'Clip making paused · checking upload queue'
      : (remaining > 0 ? 'Generating next video' : 'Starting upload schedule'),
    lastError: errors.length > 0 ? errors[errors.length - 1].error : null,
  };
  if (hitCookieError && state.enabled) {
    state.status = 'uploading';
    state.step = 'uploading';
    state.stepLabel = 'YouTube cookies expired — clip making paused · upload loop continuing';
  } else if (remaining === 0 && state.enabled && state.status === 'generating') {
    state.status = 'uploading';
    state.step = 'uploading';
    state.stepLabel = 'Clips ready — upload schedule active';
  }
  await saveLoopState(state);
  await upsertRun(userId, state, {
    videosCollected: afterVideos.length,
    clipsGenerated: todayJobs.length,
  });

  return {
    processed: selected.length,
    created: createdJobs.length,
    jobs: createdJobs,
    skipped,
    errors,
    pending: remaining,
    videos: afterVideos,
  };
}

function jobEffectivePublishTs(job) {
  return job?.scheduledPublishAt || job?.uploadedAt || null;
}

function isJobForDateKey(job, dateKey) {
  if (!(job?.youtubeVideoId || job?.status === 'uploaded')) return false;
  const ts = jobEffectivePublishTs(job);
  return Boolean(ts && istDateKey(new Date(ts)) === dateKey);
}

function uploadsTodayFor(jobs, dateKey) {
  return jobs.filter((j) => isJobForDateKey(j, dateKey)).length;
}

function getLastLiveUploadMs(todayUploadedJobs = [], fallbackLastUploadAt = null) {
  let latest = 0;
  for (const job of (todayUploadedJobs || [])) {
    // Pre-scheduled YouTube publishAt jobs were uploaded early for a future slot;
    // they publish hours apart on YouTube and must not block consecutive pre-scheduling or catch-up spacing.
    const upMs = toMs(job.uploadedAt);
    const schedMs = toMs(job.scheduledPublishAt);
    if (schedMs && upMs && schedMs - upMs > 4 * MINUTE_MS) continue;
    if (upMs > latest) latest = upMs;
  }
  if (!latest && fallbackLastUploadAt) {
    const fb = toMs(fallbackLastUploadAt);
    if (fb) latest = fb;
  }
  return latest;
}

function mapUploadedSlots(settings, uploadsToday, start, gapMs, todayUploadedJobs = [], lastUploadAt = null) {
  const limit = settings.dailyUploadLimit;
  const uploadedSlotSet = new Set();
  const uploadedSlotTimes = new Map();
  const scheduledSlotSet = new Set();
  const sortedUploads = (todayUploadedJobs || [])
    .slice()
    .sort((a, b) => toMs(jobEffectivePublishTs(a)) - toMs(jobEffectivePublishTs(b)));

  for (const job of sortedUploads) {
    const slotTargetMs = toMs(jobEffectivePublishTs(job));
    if (!slotTargetMs) continue;
    let idx = Math.floor((slotTargetMs - start) / gapMs);
    idx = Math.max(0, Math.min(limit - 1, idx));
    if (uploadedSlotSet.has(idx)) {
      let free = -1;
      for (let d = 1; d < limit; d += 1) {
        if (idx + d < limit && !uploadedSlotSet.has(idx + d)) { free = idx + d; break; }
        if (idx - d >= 0 && !uploadedSlotSet.has(idx - d)) { free = idx - d; break; }
      }
      if (free !== -1) idx = free;
    }
    uploadedSlotSet.add(idx);
    uploadedSlotTimes.set(idx, slotTargetMs);
    if (job.scheduledPublishAt && toMs(job.scheduledPublishAt) > Date.now()) {
      scheduledSlotSet.add(idx);
    }
  }

  if (sortedUploads.length === 0 && uploadsToday > 0) {
    const lastMs = toMs(lastUploadAt);
    if (lastMs && lastMs >= start) {
      const lastIdx = Math.max(0, Math.min(limit - 1, Math.floor((lastMs - start) / gapMs)));
      uploadedSlotSet.add(lastIdx);
      uploadedSlotTimes.set(lastIdx, lastMs);
    }
    for (let i = 0; i < limit && uploadedSlotSet.size < Math.min(limit, uploadsToday); i += 1) {
      if (!uploadedSlotSet.has(i)) uploadedSlotSet.add(i);
    }
  }

  return { uploadedSlotSet, uploadedSlotTimes, scheduledSlotSet };
}

function computeNextUploadAt(now, settings, uploadsToday, lastUploadAt, todayUploadedJobs = []) {
  const refMs = now instanceof Date ? now.getTime() : Date.now();
  const start = istStartOfDay(now, settings.uploadStartHourIst, 0);
  const gapMs = settings.uploadGapMinutes * MINUTE_MS;
  const limit = settings.dailyUploadLimit;
  if (uploadsToday >= limit) {
    const tomorrow = nextIstDayStart(now, settings.uploadStartHourIst, 0);
    return {
      at: tomorrow,
      slotAt: tomorrow,
      slotIndex: -1,
      preSchedule: false,
      label: `Tomorrow at ${formatIstTime(tomorrow)} IST`,
    };
  }
  const { uploadedSlotSet } = mapUploadedSlots(settings, uploadsToday, start, gapMs, todayUploadedJobs, lastUploadAt);

  // Pick the earliest un-filled slot of the day.
  let nextSlotIdx = -1;
  for (let i = 0; i < limit; i += 1) {
    if (!uploadedSlotSet.has(i)) {
      nextSlotIdx = i;
      break;
    }
  }
  const slotAt = nextSlotIdx >= 0 ? (start + nextSlotIdx * gapMs) : nextIstDayStart(now, settings.uploadStartHourIst, 0);
  const slotLabel = `${formatIstTime(slotAt)} IST`;

  // Future slot (>= 4 min ahead): can pre-upload directly to YouTube with native publishAt
  // so YouTube publishes at the exact scheduled second even when laptop & crons are asleep!
  if (slotAt > refMs + 4 * MINUTE_MS) {
    return {
      at: slotAt,
      slotAt,
      slotIndex: nextSlotIdx,
      preSchedule: true,
      slotLabel,
      label: `YT Schedule ${formatIstDateTime(slotAt)}`,
    };
  }

  // Due / overdue catch-up slot: space live immediate uploads cleanly so two never fire at once.
  const lastLiveMs = getLastLiveUploadMs(todayUploadedJobs, lastUploadAt);
  const sameDayLastLive = lastLiveMs > 0 && istDateKey(new Date(lastLiveMs)) === istDateKey(new Date(refMs));
  const catchUpSpacingMs = Math.min(gapMs, 20 * MINUTE_MS);

  if (sameDayLastLive && (refMs - lastLiveMs) < catchUpSpacingMs) {
    const nextCatchUpAt = lastLiveMs + catchUpSpacingMs;
    return {
      at: nextCatchUpAt,
      slotAt,
      slotIndex: nextSlotIdx,
      preSchedule: false,
      slotLabel,
      label: `Catch-up at ${formatIstTime(nextCatchUpAt)} IST`,
    };
  }
  return { at: refMs, slotAt, slotIndex: nextSlotIdx, preSchedule: false, slotLabel, label: 'Ready now' };
}

function buildUploadSlots(settings, uploadsToday, now = new Date(), state = {}, todayUploadedJobs = []) {
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  const start = istStartOfDay(now, settings.uploadStartHourIst, 0);
  const gapMs = settings.uploadGapMinutes * MINUTE_MS;
  const limit = settings.dailyUploadLimit;

  const { uploadedSlotSet, uploadedSlotTimes, scheduledSlotSet } = mapUploadedSlots(
    settings,
    uploadsToday,
    start,
    gapMs,
    todayUploadedJobs,
    state.lastUploadAt
  );
  const nextUpload = computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
  const nextSlotIdx = nextUpload.slotIndex ?? -1;

  const slots = [];
  for (let i = 0; i < limit; i += 1) {
    const at = start + i * gapMs;
    const slotEnd = at + gapMs;
    let status = 'open';
    let slotStateNote = uploadedSlotTimes.get(i) ? formatIstTime(uploadedSlotTimes.get(i)) : null;
    if (uploadedSlotSet.has(i)) {
      if (scheduledSlotSet.has(i)) {
        status = 'scheduled';
        slotStateNote = `YT ${formatIstTime(uploadedSlotTimes.get(i))}`;
      } else {
        status = 'uploaded';
      }
    } else if (i === nextSlotIdx) {
      status = state.enabled && (nextUpload.preSchedule || nextUpload.at <= nowMs) ? 'next' : 'scheduled';
    } else if (slotEnd <= nowMs && (nextSlotIdx === -1 || i < nextSlotIdx)) {
      status = 'missed';
    }
    slots.push({
      index: i,
      at,
      atIso: new Date(at).toISOString(),
      label: formatIstTime(at),
      uploadedAt: slotStateNote,
      status,
    });
  }
  return slots;
}

async function uploadNext(userId, baseUrl, opts = {}) {
  invalidateOverviewCache(userId);
  let ownLock = false;
  if (!opts.alreadyLocked) {
    ownLock = await acquireLoopLock(userId);
    if (!ownLock) {
      return { skipped: true, reason: 'Another upload or loop tick is already running — try again in a few seconds.' };
    }
  }
  try {
    const settings = await getStudioSettings(userId);
    let state = ensureRunState(await getLoopState(userId), istDateKey());
    const now = new Date();
    const nowMs = now.getTime();
    const dateKey = istDateKey(now);
    const jobs = await clipService.listClipJobs(userId, 300);
    const todayUploadedJobs = jobs.filter((j) => isJobForDateKey(j, dateKey));
    const uploadsToday = todayUploadedJobs.length;

    if (uploadsToday >= settings.dailyUploadLimit) {
      return { skipped: true, reason: 'Daily upload limit reached.', uploadsToday, limit: settings.dailyUploadLimit };
    }

    const clipSettings = await youtubeTrendingService.getUserClipSettings(userId).catch(() => null);
    const activeNiche = clipSettings?.autoOptimizeNiches !== false
      ? clipSettings?.nicheSchedule?.activeNiche
      : null;

    const ready = jobs
      .filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId)
      .sort((a, b) => {
        if (activeNiche) {
          const aMatch = a.niche === activeNiche ? 1 : 0;
          const bMatch = b.niche === activeNiche ? 1 : 0;
          if (aMatch !== bMatch) return bMatch - aMatch;
        }
        return toMs(a.createdAt || a.startedAt) - toMs(b.createdAt || b.startedAt);
      });
    if (ready.length === 0) {
      return { skipped: true, reason: 'No rendered clips are ready to upload.', uploadsToday };
    }

    const nextSlot = computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
    if (!opts.manual && !nextSlot.preSchedule && nowMs < nextSlot.at) {
      return {
        skipped: true,
        reason: `Next upload spaced until ${formatIstTime(nextSlot.at)} IST to avoid back-to-back duplicates.`,
        uploadsToday,
        nextActionAt: nextSlot.at,
      };
    }

    const publishAtIso = nextSlot.preSchedule && nextSlot.slotAt > nowMs + 4 * MINUTE_MS
      ? new Date(nextSlot.slotAt).toISOString()
      : null;

    const job = ready[0];
    let updated;
    try {
      updated = await clipService.uploadClipJob(userId, job.jobId, {
        publishAt: publishAtIso,
        scheduleSlotLabel: publishAtIso ? nextSlot.slotLabel : null,
      });
    } catch (err) {
      const msg = String(err.message || '');
      const isQuotaOrLimit = err?.code === 'YOUTUBE_UPLOAD_LIMIT'
        || err?.code === 'YOUTUBE_QUOTA_EXCEEDED'
        || /quotaExceeded|uploadLimitExceeded|exceeded the number of videos/i.test(msg);
      if (isQuotaOrLimit) {
        const blockedUntil = Number(err?.retryAfterMs) || computeUploadLimitCooldownUntil(Date.now(), msg);
        state = {
          ...state,
          status: 'completed_today',
          step: 'completed_today',
          uploadBlockedUntil: blockedUntil,
          uploadBlockedReason: msg,
          lastError: msg,
          stepLabel: `YouTube 24h upload limit reached — ${ready.length} clip(s) saved; resuming ${formatIstDateTime(blockedUntil)}`,
          nextActionAt: blockedUntil,
          nextActionLabel: `Resuming ${formatIstDateTime(blockedUntil)}`,
        };
        await saveLoopState(state);
      }
      throw err;
    }
    const afterNow = new Date();
    const afterNowIso = afterNow.toISOString();
    const nextTodayUploadedJobs = [
      ...todayUploadedJobs,
      { ...updated, uploadedAt: updated.uploadedAt || afterNowIso },
    ];
    const next = computeNextUploadAt(afterNow, settings, uploadsToday + 1, afterNowIso, nextTodayUploadedJobs);
    state = {
      ...state,
      uploadedCount: uploadsToday + 1,
      lastUploadAt: afterNowIso,
      uploadBlockedUntil: null,
      uploadBlockedReason: null,
      nextActionAt: next.preSchedule && ready.length > 1 ? afterNow.getTime() + 5000 : next.at,
      nextActionLabel: next.label,
      lastError: null,
    };
    await saveLoopState(state);
    await upsertRun(userId, state, {
      uploadsToday: uploadsToday + 1,
      lastUploadedJobId: job.jobId,
    });
    return {
      uploaded: true,
      preScheduled: Boolean(publishAtIso),
      job: updated,
      uploadsToday: uploadsToday + 1,
      limit: settings.dailyUploadLimit,
      nextActionAt: next.at,
      nextActionLabel: next.label,
    };
  } finally {
    if (ownLock) await releaseLoopLock(userId);
  }
}

function stepForStatus(status) {
  const map = {
    idle: 'Loop is off',
    collecting: 'Collecting links',
    generating: 'Generating clips',
    waiting: 'Waiting for the next upload',
    uploading: 'Uploading clips',
    completed_today: 'Today’s uploads are complete',
    paused: 'Paused',
    error: 'Needs attention',
  };
  return map[status] || status;
}

async function runLoopTick(userId, baseUrl, opts = {}) {
  if (TICK_LOCKS.has(userId)) return { skipped: true, reason: 'Tick already running for this studio.' };
  TICK_LOCKS.add(userId);
  let locked = false;
  const tickDeadlineMs = Number(opts.deadlineMs) || (Date.now() + TICK_BUDGET_MS);
  const remainingTickMs = (reserveMs = 2000) => Math.max(2500, tickDeadlineMs - Date.now() - reserveMs);
  try {
    const now = new Date();
    const nowMs = now.getTime();
    const dateKey = istDateKey(now);
    const rawState = opts.prefetchedState || await getLoopState(userId);
    if (!rawState.enabled) {
      return { skipped: true, reason: 'Loop is paused.', state: ensureRunState(rawState, dateKey) };
    }

    const settings = await getStudioSettings(userId);
    const startMs = istStartOfDay(now, settings.uploadStartHourIst, 0);
    let state = ensureRunState(rawState, dateKey);
    const sameDay = rawState.runDate === dateKey && Boolean(rawState.runId);
    const graceMs = ['uploading', 'waiting', 'completed_today'].includes(state.status) ? 2 * MINUTE_MS : 0;
    const uploadBlockedActive = isUploadBlocked(state, nowMs);
    const nextActionNotDue = sameDay
      && ['collecting', 'generating', 'uploading', 'waiting', 'completed_today'].includes(state.status)
      && state.nextActionAt
      && toMs(state.nextActionAt) > (nowMs + graceMs);
    const gapMs = settings.uploadGapMinutes * MINUTE_MS;
    const lastUpMs = toMs(state.lastUploadAt);
    const sameDayLastUp = lastUpMs > 0 && istDateKey(new Date(lastUpMs)) === dateKey;
    const catchUpSpacingMs = Math.min(gapMs, 8 * MINUTE_MS);
    const currentSlotIdx = nowMs < startMs ? -1 : Math.min(settings.dailyUploadLimit - 1, Math.floor((nowMs - startMs) / gapMs));
    const expectedDoneByNow = currentSlotIdx >= 0 ? (currentSlotIdx + 1) : 0;
    const maybeUploadDue = !uploadBlockedActive
      && Number(state.uploadedCount || 0) < settings.dailyUploadLimit
      && (nowMs < startMs || Number(state.uploadedCount || 0) < expectedDoneByNow || !sameDayLastUp || (nowMs - lastUpMs) >= catchUpSpacingMs);

    if (sameDay) {
      if (state.status === 'completed_today' && (state.cookiesExpired || uploadBlockedActive)) {
        const auditAttemptDate = state.lastAuditAttemptAt ? istDateKey(new Date(state.lastAuditAttemptAt)) : null;
        if (auditAttemptDate === dateKey && nextActionNotDue) {
          return { action: 'wait', skipped: true, reason: uploadBlockedActive ? 'YouTube upload limit cooldown active' : 'Today uploads & audit complete', state };
        }
      }
      if (nextActionNotDue && !maybeUploadDue) {
        return { action: 'wait', skipped: true, reason: 'Next action not due yet', state };
      }
    }

    locked = await acquireLoopLock(userId);
    if (!locked) return { skipped: true, reason: 'Loop is already being processed.' };

    state = ensureRunState(await getLoopState(userId), dateKey);
    if (!state.enabled) {
      await saveLoopState(state);
      return { skipped: true, reason: 'Loop is paused.', state };
    }

    const batchId = activeBatchIdFor(state);
    let videos = await listBatchVideos(userId, state);
    let jobs = await clipService.listClipJobs(userId, 300);
    await recoverStaleClipJobs(userId, jobs);
    const jobVideoIdsFor = (list) => new Set(
      list.map((j) => j.videoId || j.sourceVideoId).filter(Boolean)
    );
    let jobVideoIds = jobVideoIdsFor(jobs);
    let todayUploadedJobs = jobs.filter((j) => isJobForDateKey(j, dateKey));
    let uploadsToday = todayUploadedJobs.length;
    // FIFO oldest-first so any leftover 2 clips always stay at the front of the queue
    let ready = jobs
      .filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId)
      .sort((a, b) => toMs(a.createdAt || a.startedAt) - toMs(b.createdAt || b.startedAt));
    let action = 'wait';
    let detail = null;

    // Auto-detect cookie expiry from recent failed clipJobs or studioVideos (since last cookies refresh)
    if (!state.cookiesExpired) {
      const refreshedCutoffMs = Math.max(toMs(state.cookiesRefreshedAt), nowMs - 12 * 3600 * 1000);
      const recentCookieJob = jobs.find((j) => {
        if (j.status !== 'error' || !isCookieExpiryError(j.error)) return false;
        const errMs = toMs(j.finishedAt || j.updatedAt || j.startedAt);
        return errMs >= refreshedCutoffMs;
      });
      const recentCookieVid = !recentCookieJob && videos.find((v) => {
        if (v.status !== 'error' || !isCookieExpiryError(v.error)) return false;
        return toMs(v.updatedAt) >= refreshedCutoffMs;
      });
      if (recentCookieJob || recentCookieVid) {
        state.cookiesExpired = true;
        state.cookiesExpiredAt = new Date().toISOString();
        state.lastError = (recentCookieJob?.error || recentCookieVid?.error || 'YouTube cookies expired').slice(0, 300);
      }
    }

    const prevStatusSnapshot = state.status;
    const prevStepLabelSnapshot = state.stepLabel;
    const prevNextActionAtSnapshot = state.nextActionAt;
    const prevLastTickMs = toMs(state.lastTickAt);

    const saveAndSync = async (extra = {}, force = true) => {
      const unchangedWait = !force
        && state.status === prevStatusSnapshot
        && state.stepLabel === prevStepLabelSnapshot
        && state.nextActionAt === prevNextActionAtSnapshot
        && prevLastTickMs > 0
        && (Date.now() - prevLastTickMs) < 2 * MINUTE_MS;
      if (unchangedWait) return;
      state.lastTickAt = new Date().toISOString();
      state.collectedCount = videos.length;
      state.generatedCount = jobs.filter((j) => j.runId === state.runId).length;
      state.uploadedCount = uploadsToday;
      state.failedCount = videos.filter((v) => v.status === 'skipped' || v.status === 'error').length;
      await saveLoopState(state);
      await upsertRun(userId, state, {
        videosCollected: videos.length,
        clipsGenerated: state.generatedCount,
        uploadsToday,
        ...extra,
      });
    };

    // Auto-clear expired 24h YouTube upload cooldown so queued ready clips resume cleanly
    if (state.uploadBlockedUntil && nowMs >= Number(state.uploadBlockedUntil)) {
      state.uploadBlockedUntil = null;
      state.uploadBlockedReason = null;
      if (state.status === 'completed_today' && uploadsToday < settings.dailyUploadLimit && ready.length > 0) {
        state.status = 'uploading';
        state.step = 'uploading';
        state.stepLabel = `Cooldown finished — resuming queued uploads (${ready.length} ready)`;
      }
    }

    // Never let video collection or clip generation block an upload slot that is
    // already due OR can be pre-scheduled natively via YouTube publishAt.
    const nextUploadCheck = computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
    const uploadDueNow = !isUploadBlocked(state, nowMs)
      && uploadsToday < settings.dailyUploadLimit
      && ready.length > 0
      && (nextUploadCheck.preSchedule || nowMs >= nextUploadCheck.at);

    if (uploadDueNow) {
      const stillCollecting = videos.length < settings.dailyVideoLimit && Number(state.collectAttempts || 0) < 3;
      const stillPendingGen = videos.some((v) => ['collected', 'clipping'].includes(v.status) && !jobVideoIds.has(v.videoId));
      try {
        detail = await withTimeout(uploadNext(userId, baseUrl, { alreadyLocked: true }), remainingTickMs(2500), 'uploadNext');
        action = detail.uploaded ? 'upload' : 'wait';
        jobs = await clipService.listClipJobs(userId, 300);
        jobVideoIds = jobVideoIdsFor(jobs);
        todayUploadedJobs = jobs.filter((j) => isJobForDateKey(j, dateKey));
        uploadsToday = todayUploadedJobs.length;
        ready = jobs
          .filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId)
          .sort((a, b) => toMs(a.createdAt || a.startedAt) - toMs(b.createdAt || b.startedAt));
        if (detail.uploaded) {
          state.lastUploadAt = detail.job?.uploadedAt || new Date().toISOString();
        }
        const batchActiveJobs = jobs.filter(
          (j) => (j.batchId || j.runId) === activeBatchIdFor(state) && ['queued', 'running', 'rendering'].includes(j.status)
        );
        const after = computeNextUploadAt(new Date(), settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);

        // Continuous batching: if current 10-link batch has no pending videos or active renders
        // and cookies are still valid, immediately kick off the next 10-link batch!
        const shouldReplenishNow = !state.cookiesExpired
          && !stillCollecting
          && !stillPendingGen
          && batchActiveJobs.length === 0;

        if (shouldReplenishNow) {
          startNextReplenishBatch(
            state,
            `Uploaded ${uploadsToday}/${settings.dailyUploadLimit} (${ready.length} stored) — collecting next 10 links`,
            5000
          );
          action = 'replenish';
        } else if (state.cookiesExpired && uploadsToday >= settings.dailyUploadLimit) {
          state.status = 'completed_today';
          state.step = 'completed_today';
          state.stepLabel = `All ${settings.dailyUploadLimit} uploads done — refresh YT_COOKIES_B64 for more clips`;
          state.nextActionAt = nextIstDayStart(now, 0, 15);
          state.nextActionLabel = `Next cycle ${formatIstDateTime(state.nextActionAt)}`;
        } else if (!state.cookiesExpired && stillCollecting) {
          state.status = 'collecting';
          state.step = 'collecting';
          state.stepLabel = detail.uploaded
            ? `Uploaded ${uploadsToday}/${settings.dailyUploadLimit} — continuing link collection`
            : (detail.reason || 'Continuing link collection');
          state.nextActionAt = Date.now() + 15 * 1000;
          state.nextActionLabel = 'Checking for more videos';
        } else if (!state.cookiesExpired && stillPendingGen) {
          state.status = 'generating';
          state.step = 'generating';
          state.stepLabel = detail.uploaded
            ? `Uploaded ${uploadsToday}/${settings.dailyUploadLimit} — continuing clip generation`
            : (detail.reason || 'Continuing clip generation');
          state.nextActionAt = Date.now() + 15 * 1000;
          state.nextActionLabel = 'Generating next video';
        } else if (uploadsToday >= settings.dailyUploadLimit) {
          state.status = 'waiting';
          state.step = 'waiting';
          state.stepLabel = batchActiveJobs.length > 0
            ? `Daily uploads done (${uploadsToday}/${settings.dailyUploadLimit}) — rendering clips in background`
            : `Daily uploads done (${uploadsToday}/${settings.dailyUploadLimit}) — next upload tomorrow`;
          state.nextActionAt = batchActiveJobs.length > 0 ? (Date.now() + 2 * MINUTE_MS) : nextIstDayStart(now, settings.uploadStartHourIst, 0);
          state.nextActionLabel = batchActiveJobs.length > 0 ? 'Checking background renders' : `Next upload ${formatIstDateTime(state.nextActionAt)}`;
        } else {
          state.status = 'uploading';
          state.step = 'uploading';
          const hasMoreReadyForPreSchedule = after.preSchedule && ready.length > 0;
          state.stepLabel = detail.uploaded
            ? (detail.preScheduled
              ? `Scheduled ${uploadsToday}/${settings.dailyUploadLimit} on YouTube (${detail.job?.scheduleSlotLabel || ''})`
              : `Uploaded ${uploadsToday}/${settings.dailyUploadLimit} — next at ${formatIstTime(after.at)} IST`)
            : (detail.reason || 'Upload skipped — checking again shortly');
          state.nextActionAt = detail.uploaded
            ? (hasMoreReadyForPreSchedule ? Date.now() + 5000 : after.at)
            : (Date.now() + 5 * MINUTE_MS);
          state.nextActionLabel = detail.uploaded ? after.label : 'Checking upload queue';
        }
        state.lastError = null;
      } catch (err) {
        const msg = String(err.message || '');
        const isQuotaOrLimit = err?.code === 'YOUTUBE_UPLOAD_LIMIT'
          || err?.code === 'YOUTUBE_QUOTA_EXCEEDED'
          || /quotaExceeded|uploadLimitExceeded|exceeded the number of videos/i.test(msg);
        state.lastError = msg;
        if (isQuotaOrLimit) {
          const blockedUntil = Number(err?.retryAfterMs) || computeUploadLimitCooldownUntil(Date.now(), msg);
          state.status = 'completed_today';
          state.step = 'completed_today';
          state.uploadBlockedUntil = blockedUntil;
          state.uploadBlockedReason = msg;
          state.stepLabel = `YouTube 24h upload limit reached — ${ready.length} clip(s) saved; resuming ${formatIstDateTime(blockedUntil)}`;
          state.nextActionAt = blockedUntil;
          state.nextActionLabel = `Resuming ${formatIstDateTime(blockedUntil)}`;
        } else {
          state.status = stillCollecting ? 'collecting' : (stillPendingGen ? 'generating' : 'uploading');
          state.step = state.status;
          state.stepLabel = `Upload failed — retrying shortly: ${msg}`;
          state.nextActionAt = Date.now() + 5 * MINUTE_MS;
          state.nextActionLabel = 'Retrying upload';
        }
        action = 'error';
      }
      await saveAndSync();
      return { action, detail, state };
    }

    if (nextActionNotDue && !(state.status === 'waiting' && ready.length > 0 && uploadsToday < settings.dailyUploadLimit)) {
      return { action: 'wait', skipped: true, reason: 'Next action not due yet', state };
    }

    // If cookies expired, pause clip collection & generation while still allowing stored clips to upload.
    if (state.cookiesExpired) {
      if (uploadsToday >= settings.dailyUploadLimit) {
        state.status = 'completed_today';
        state.step = 'completed_today';
        state.stepLabel = 'Today’s uploads done · Cookies expired — refresh YT_COOKIES_B64 in Bob HQ';
        state.nextActionAt = nextIstDayStart(now, settings.uploadStartHourIst, 0);
        state.nextActionLabel = `Next upload ${formatIstDateTime(state.nextActionAt)}`;
      } else if (ready.length > 0) {
        const next = computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
        state.status = 'uploading';
        state.step = 'uploading';
        state.stepLabel = `Cookies expired (clip making paused) · ${ready.length} stored clips uploading on schedule`;
        state.nextActionAt = next.preSchedule ? next.at : Math.max(startMs, next.at);
        state.nextActionLabel = next.preSchedule ? next.label : (nowMs < startMs ? `Uploads start at ${formatIstTime(startMs)} IST` : next.label);
      } else {
        state.status = 'waiting';
        state.step = 'waiting';
        state.stepLabel = 'YouTube cookies expired — refresh YT_COOKIES_B64 in Bob HQ & GitHub Secrets';
        state.nextActionAt = nowMs + 6 * 60 * MINUTE_MS;
        state.nextActionLabel = 'Paused until YT_COOKIES_B64 refreshed';
      }
      await saveAndSync();
      return { action: 'wait', state };
    }

    if (state.status === 'collecting' || state.status === 'idle') {
      if (videos.length >= settings.dailyVideoLimit) {
        state.status = 'generating';
        state.step = 'generating';
        state.stepLabel = 'Videos already collected — generating clips';
        state.nextActionAt = nowMs;
        state.nextActionLabel = 'Ready to generate';
      } else if (toMs(state.nextActionAt) > nowMs) {
        state.step = 'collecting';
        state.stepLabel = `Waiting to collect links at ${formatIstTime(state.nextActionAt)}`;
        state.nextActionLabel = `Collect at ${formatIstTime(state.nextActionAt)}`;
        await saveAndSync({}, false);
        return { action: 'wait', state };
      } else {
        detail = await withTimeout(collectVideos(userId, { settings }), remainingTickMs(2500), 'collectVideos');
        videos = detail.videos || await listBatchVideos(userId, state);
        state.lastCollectAt = new Date().toISOString();
        action = 'collect';
        const added = detail.added?.length || 0;
        const reachedLimit = videos.length >= settings.dailyVideoLimit;
        const attempts = Number(state.collectAttempts || 0) + 1;
        const emptyCount = added > 0 ? 0 : Number(state.collectEmptyCount || 0) + 1;
        const discoveryDone = attempts >= 3;
        state.collectAttempts = attempts;
        state.collectEmptyCount = emptyCount;
        if (reachedLimit || (discoveryDone && videos.length > 0)) {
          state.status = 'generating';
          state.step = 'generating';
          state.stepLabel = `${videos.length} links collected — generating clips next`;
          state.nextActionAt = nowMs + 3000;
          state.nextActionLabel = 'Starting clip generation';
          state.lastError = null;
        } else if (discoveryDone && ready.length > 0) {
          const next = computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
          state.status = uploadsToday >= settings.dailyUploadLimit ? 'completed_today' : 'uploading';
          state.step = state.status;
          state.stepLabel = 'Using ready clips in queue — upload schedule active';
          state.nextActionAt = uploadsToday >= settings.dailyUploadLimit ? nextIstDayStart(now, 0, 15) : Math.max(startMs, next.at);
          state.nextActionLabel = uploadsToday >= settings.dailyUploadLimit ? `Next cycle ${formatIstDateTime(state.nextActionAt)}` : next.label;
          state.lastError = null;
        } else if (discoveryDone) {
          state.status = 'collecting';
          state.step = 'collecting';
          state.collectAttempts = 0;
          state.collectEmptyCount = 0;
          state.stepLabel = 'No new captioned videos in this pass — retrying fresh queries in 20 min';
          state.nextActionAt = nowMs + 20 * MINUTE_MS;
          state.nextActionLabel = `Retry discovery at ${formatIstTime(state.nextActionAt)}`;
          state.lastError = 'No new captioned trending videos found in this pass.';
        } else if (added > 0) {
          state.status = 'collecting';
          state.step = 'collecting';
          state.stepLabel = `Collected ${videos.length}/${settings.dailyVideoLimit} links — looking for more`;
          state.nextActionAt = nowMs + MINUTE_MS;
          state.nextActionLabel = 'Checking for more videos';
          state.lastError = null;
        } else {
          const waitMin = Math.min(60, 15 * emptyCount);
          state.status = 'collecting';
          state.step = 'collecting';
          state.stepLabel = `No new captioned videos found — retrying in ${waitMin} min`;
          state.nextActionAt = nowMs + waitMin * MINUTE_MS;
          state.nextActionLabel = `Retry discovery at ${formatIstTime(state.nextActionAt)}`;
          state.lastError = 'No new captioned trending videos were found in this attempt.';
        }
        await saveAndSync();
        return { action, detail, state };
      }
    }

    if (state.status === 'generating') {
      const pending = videos.filter((v) => {
        if (!['collected', 'clipping'].includes(v.status)) return false;
        return !jobVideoIds.has(v.videoId);
      });
      if (toMs(state.nextActionAt) > nowMs) {
        state.stepLabel = `Waiting to generate the next clip set at ${formatIstTime(state.nextActionAt)}`;
        state.nextActionLabel = `Generate at ${formatIstTime(state.nextActionAt)}`;
        await saveAndSync();
        return { action: 'wait', state };
      }
      if (pending.length === 0) {
        const batchActiveJobs = jobs.filter(
          (j) => (j.batchId || j.runId) === activeBatchIdFor(state) && ['queued', 'running', 'rendering'].includes(j.status)
        );
        if (batchActiveJobs.length === 0) {
          startNextReplenishBatch(
            state,
            `Batch complete (${ready.length} clips stored) — collecting next ${settings.dailyVideoLimit} links`,
            5000
          );
          await saveAndSync();
          return { action: 'replenish', state };
        } else {
          state.status = 'waiting';
          state.step = 'waiting';
          state.stepLabel = `${batchActiveJobs.length} clips rendering (${ready.length} stored) — waiting before next 10 links`;
          state.nextActionAt = nowMs + 2 * MINUTE_MS;
          state.nextActionLabel = 'Checking background renders';
        }
        await saveAndSync();
        return { action: 'wait', state };
      }

      detail = await generateClips(userId, baseUrl, { settings, limit: 5, deadlineMs: tickDeadlineMs - 2000 });
      videos = detail.videos || await listBatchVideos(userId, state);
      jobs = await clipService.listClipJobs(userId, 300);
      jobVideoIds = jobVideoIdsFor(jobs);
      uploadsToday = uploadsTodayFor(jobs, dateKey);
      ready = jobs
        .filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId)
        .sort((a, b) => toMs(a.createdAt || a.startedAt) - toMs(b.createdAt || b.startedAt));
      state.lastGenerateAt = new Date().toISOString();
      action = 'generate';
      const stillPending = videos.filter((v) => {
        if (!['collected', 'clipping'].includes(v.status)) return false;
        return !jobVideoIds.has(v.videoId);
      });
      const batchActiveJobs = jobs.filter(
        (j) => (j.batchId || j.runId) === activeBatchIdFor(state) && ['queued', 'running', 'rendering'].includes(j.status)
      );
      if (stillPending.length > 0) {
        state.status = 'generating';
        state.step = 'generating';
        state.stepLabel = `Generated ${detail.created} clips — ${stillPending.length} videos left in batch`;
        state.nextActionAt = nowMs + (detail.throttled ? 2 * MINUTE_MS : 20 * 1000);
        state.nextActionLabel = detail.throttled ? 'Waiting for render slot' : 'Generating next videos';
      } else if (batchActiveJobs.length > 0) {
        state.status = 'waiting';
        state.step = 'waiting';
        state.stepLabel = `${batchActiveJobs.length} clips rendering (${ready.length} stored) — next 10 links after render`;
        state.nextActionAt = nowMs + 2 * MINUTE_MS;
        state.nextActionLabel = 'Checking background renders';
      } else {
        startNextReplenishBatch(
          state,
          `Batch finished (${ready.length} clips stored) — collecting next ${settings.dailyVideoLimit} links`,
          5000
        );
        action = 'replenish';
      }
      await saveAndSync();
      return { action, detail, state };
    }

    if (state.status === 'completed_today') {
      const auditAttemptDate = state.lastAuditAttemptAt
        ? istDateKey(new Date(state.lastAuditAttemptAt))
        : null;
      if (auditAttemptDate !== dateKey) {
        state.lastAuditAttemptAt = new Date().toISOString();
        try {
          const report = await withTimeout(youtubeAuditService.auditRecentUploads(userId), Math.min(12000, remainingTickMs(2500)), 'auditRecentUploads');
          state.lastAuditAt = report.auditedAt || new Date().toISOString();
          state.lastAuditError = null;
        } catch (err) {
          // Auditing needs a connected channel and YouTube API quota. Never let
          // it stop the daily loop; try again on the next cycle.
          state.lastAuditError = err.message;
        }
      }
      if (isUploadBlocked(state, nowMs)) {
        state.nextActionAt = Number(state.uploadBlockedUntil);
        state.nextActionLabel = `Resuming ${formatIstDateTime(state.uploadBlockedUntil)}`;
        state.stepLabel = `YouTube 24h upload limit active (${ready.length} ready stored) · retrying ${formatIstDateTime(state.uploadBlockedUntil)}`;
        await saveAndSync();
        return { action: 'wait', state };
      }
      if (!state.cookiesExpired) {
        startNextReplenishBatch(
          state,
          `Today’s uploads done (${ready.length} stored) — collecting next ${settings.dailyVideoLimit} links`,
          5000
        );
        await saveAndSync();
        return { action: 'replenish', state };
      }
      const nextDay = nextIstDayStart(now, 0, 15);
      state.nextActionAt = nextDay;
      state.nextActionLabel = `Next cycle ${formatIstDateTime(nextDay)}`;
      state.stepLabel = 'All uploads done · Refresh YT_COOKIES_B64 in Bob HQ for more clips';
      await saveAndSync();
      return { action: 'wait', state };
    }

    if (state.status === 'uploading' || state.status === 'waiting') {
      const pending = videos.filter((v) => {
        if (!['collected', 'clipping'].includes(v.status)) return false;
        return !jobVideoIds.has(v.videoId);
      });
      const batchActiveJobs = jobs.filter(
        (j) => (j.batchId || j.runId) === activeBatchIdFor(state) && ['queued', 'running', 'rendering'].includes(j.status)
      );
      const totalActiveRenders = jobs.filter((j) => ['queued', 'running', 'rendering'].includes(j.status)).length;

      // Continuous 10-link batching: keep generating/collecting whenever render slots are available (< 5 active)
      if (!state.cookiesExpired && totalActiveRenders < 5) {
        if (pending.length > 0) {
          detail = await generateClips(userId, baseUrl, { settings, limit: 5, deadlineMs: tickDeadlineMs - 2000 });
          videos = detail.videos || await listBatchVideos(userId, state);
          jobs = await clipService.listClipJobs(userId, 300);
          state.lastGenerateAt = new Date().toISOString();
          state.status = 'generating';
          state.step = 'generating';
          state.stepLabel = `Generated ${detail.created} clips — ${detail.pending} videos left in batch`;
          state.nextActionAt = nowMs + (detail.throttled ? 2 * MINUTE_MS : 20 * 1000);
          state.nextActionLabel = detail.throttled ? 'Waiting for render slot' : 'Generating next videos';
          await saveAndSync();
          return { action: 'generate', detail, state };
        }
        const batchCanCollect = videos.length < settings.dailyVideoLimit && Number(state.collectAttempts || 0) < 3;
        if (batchCanCollect) {
          detail = await withTimeout(collectVideos(userId, { settings }), remainingTickMs(2500), 'collectVideos');
          videos = detail.videos || await listBatchVideos(userId, state);
          state.lastCollectAt = new Date().toISOString();
          state.collectAttempts = Number(state.collectAttempts || 0) + 1;
          state.status = videos.length >= settings.dailyVideoLimit ? 'generating' : 'collecting';
          state.step = state.status;
          state.stepLabel = videos.length >= settings.dailyVideoLimit
            ? `${videos.length} links collected — generating clips next`
            : `Collected ${videos.length}/${settings.dailyVideoLimit} links — looking for more`;
          state.nextActionAt = nowMs + 15 * 1000;
          state.nextActionLabel = videos.length >= settings.dailyVideoLimit ? 'Starting clip generation' : 'Checking for more videos';
          await saveAndSync();
          return { action: 'collect', detail, state };
        }
        if (batchActiveJobs.length === 0) {
          startNextReplenishBatch(
            state,
            `Batch complete (${ready.length} clips stored) — collecting next ${settings.dailyVideoLimit} links`,
            5000
          );
          await saveAndSync();
          return { action: 'replenish', state };
        }
      }

      if (uploadsToday >= settings.dailyUploadLimit) {
        if (state.cookiesExpired) {
          state.status = 'completed_today';
          state.step = 'completed_today';
          state.stepLabel = `All ${settings.dailyUploadLimit} uploads done · Refresh YT_COOKIES_B64 in Bob HQ`;
          state.nextActionAt = nextIstDayStart(now, 0, 15);
          state.nextActionLabel = `Next cycle ${formatIstDateTime(state.nextActionAt)}`;
          await saveAndSync();
          return { action: 'completed', state };
        }
        state.status = 'waiting';
        state.step = 'waiting';
        state.stepLabel = `Daily uploads done (${uploadsToday}/${settings.dailyUploadLimit}) · ${batchActiveJobs.length} clips rendering in background`;
        state.nextActionAt = nowMs + 2 * MINUTE_MS;
        state.nextActionLabel = 'Checking background renders';
        await saveAndSync();
        return { action: 'wait', state };
      }

      if (ready.length === 0) {
        if (batchActiveJobs.length === 0 && !state.cookiesExpired) {
          startNextReplenishBatch(
            state,
            'No ready clips in queue — collecting fresh Hindi podcast & gaming batch',
            15000
          );
        } else if (batchActiveJobs.length === 0 && videos.length > 0) {
          state.status = 'waiting';
          state.step = 'waiting';
          state.stepLabel = 'Cookies expired & no ready clips — refresh YT_COOKIES_B64 in Bob HQ';
          state.nextActionAt = nowMs + 30 * MINUTE_MS;
          state.nextActionLabel = `Retry check at ${formatIstTime(state.nextActionAt)}`;
        } else if (nowMs < startMs) {
          state.status = 'waiting';
          state.step = 'waiting';
          state.stepLabel = `Waiting for the upload window at ${formatIstTime(startMs)} IST`;
          state.nextActionAt = startMs;
          state.nextActionLabel = `Uploads start at ${formatIstTime(startMs)} IST`;
        } else {
          state.status = 'waiting';
          state.step = 'waiting';
          state.stepLabel = 'No rendered clips yet — checking again shortly';
          state.nextActionAt = nowMs + 5 * MINUTE_MS;
          state.nextActionLabel = 'Checking for rendered clips';
        }
        await saveAndSync();
        return { action: 'wait', state };
      }

      if (!next.preSchedule && nowMs < next.at) {
        state.status = 'uploading';
        state.step = 'uploading';
        state.stepLabel = `Next upload at ${formatIstTime(next.at)} IST (${uploadsToday}/${settings.dailyUploadLimit} done)`;
        state.nextActionAt = next.at;
        state.nextActionLabel = next.label;
        await saveAndSync();
        return { action: 'wait', state };
      }

      try {
        detail = await withTimeout(uploadNext(userId, baseUrl, { alreadyLocked: true }), remainingTickMs(2500), 'uploadNext');
        action = detail.uploaded ? 'upload' : 'wait';
        jobs = await clipService.listClipJobs(userId, 300);
        todayUploadedJobs = jobs.filter((j) => isJobForDateKey(j, dateKey));
        uploadsToday = todayUploadedJobs.length;
        if (detail.uploaded) {
          state.lastUploadAt = detail.job?.uploadedAt || new Date().toISOString();
        }
        const after = computeNextUploadAt(new Date(), settings, uploadsToday, state.lastUploadAt, todayUploadedJobs);
        state.status = uploadsToday >= settings.dailyUploadLimit ? 'completed_today' : 'uploading';
        state.step = state.status;
        if (!detail.uploaded) {
          state.stepLabel = detail.reason || 'Upload skipped — checking again shortly';
          state.nextActionAt = nowMs + 5 * MINUTE_MS;
          state.nextActionLabel = 'Checking upload queue';
        } else {
          const remainingReady = jobs.filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId).length;
          const canScheduleMore = after.preSchedule && remainingReady > 0 && uploadsToday < settings.dailyUploadLimit;
          state.stepLabel = uploadsToday >= settings.dailyUploadLimit
            ? `All ${settings.dailyUploadLimit} slots scheduled/uploaded — next cycle tomorrow`
            : detail.preScheduled
              ? `Scheduled ${uploadsToday}/${settings.dailyUploadLimit} on YouTube (${detail.job?.scheduleSlotLabel || ''})`
              : `Uploaded ${uploadsToday}/${settings.dailyUploadLimit} — next at ${formatIstTime(after.at)} IST`;
          state.nextActionAt = uploadsToday >= settings.dailyUploadLimit
            ? nextIstDayStart(now, 0, 15)
            : (canScheduleMore ? Date.now() + 5000 : after.at);
          state.nextActionLabel = uploadsToday >= settings.dailyUploadLimit
            ? `Next cycle ${formatIstDateTime(state.nextActionAt)}`
            : after.label;
        }
        state.lastError = null;
      } catch (err) {
        const msg = String(err.message || '');
        const isQuotaOrLimit = err?.code === 'YOUTUBE_UPLOAD_LIMIT'
          || err?.code === 'YOUTUBE_QUOTA_EXCEEDED'
          || /quotaExceeded|uploadLimitExceeded|exceeded the number of videos/i.test(msg);
        state.status = isQuotaOrLimit ? 'completed_today' : 'uploading';
        state.step = state.status;
        state.lastError = msg;
        if (isQuotaOrLimit) {
          const blockedUntil = Number(err?.retryAfterMs) || computeUploadLimitCooldownUntil(Date.now(), msg);
          state.uploadBlockedUntil = blockedUntil;
          state.uploadBlockedReason = msg;
          state.stepLabel = `YouTube 24h upload limit reached — ${ready.length} clip(s) saved; resuming ${formatIstDateTime(blockedUntil)}`;
          state.nextActionAt = blockedUntil;
          state.nextActionLabel = `Resuming ${formatIstDateTime(blockedUntil)}`;
        } else {
          state.stepLabel = `Upload failed — retrying shortly: ${msg}`;
          state.nextActionAt = nowMs + 5 * MINUTE_MS;
          state.nextActionLabel = 'Retrying upload';
        }
        action = 'error';
      }
      await saveAndSync();
      return { action, detail, state };
    }

    state.step = stepForStatus(state.status);
    state.stepLabel = state.stepLabel || stepForStatus(state.status);
    await saveAndSync();
    return { action: 'wait', state };
  } catch (err) {
    try {
      const current = await getLoopState(userId);
      const failed = {
        ...current,
        status: current.enabled ? 'waiting' : current.status,
        step: current.enabled ? 'waiting' : current.step,
        stepLabel: `Loop error — retrying shortly: ${err.message}`,
        lastError: err.message,
        nextActionAt: Date.now() + 5 * MINUTE_MS,
        nextActionLabel: 'Retrying shortly',
        lastTickAt: new Date().toISOString(),
      };
      await saveLoopState(failed);
    } catch (_) {}
    throw err;
  } finally {
    if (locked) await releaseLoopLock(userId);
    TICK_LOCKS.delete(userId);
  }
}

async function startLoop(userId, baseUrl, opts = {}) {
  invalidateOverviewCache(userId);
  const settings = await getStudioSettings(userId);
  const rawState = await getLoopState(userId);
  const wasCookiesExpired = Boolean(rawState.cookiesExpired);
  const cookiesExpiredAtMs = toMs(rawState.cookiesExpiredAt);
  let state = ensureRunState(rawState, istDateKey());
  const videos = await listBatchVideos(userId, state);
  const jobs = await clipService.listClipJobs(userId, 300);
  const jobVideoIds = new Set(jobs.map((j) => j.videoId || j.sourceVideoId).filter(Boolean));
  const pending = videos.filter((v) => {
    if (!['collected', 'clipping'].includes(v.status)) return false;
    return !jobVideoIds.has(v.videoId);
  });

  const ready = jobs.filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId);
  const uploadsToday = uploadsTodayFor(jobs, istDateKey());
  const discoveryDone = Number(state.collectAttempts || 0) >= 3;
  const prevStatus = state.pausedFromStatus;

  const cookiesRefreshed = Boolean(opts.cookiesRefreshed);
  const keepCookiesExpired = wasCookiesExpired && !cookiesRefreshed;

  let status = 'collecting';
  if (keepCookiesExpired) {
    status = ready.length > 0 ? 'uploading' : 'waiting';
  } else if (pending.length > 0 && (videos.length >= settings.dailyVideoLimit || discoveryDone || ['generating', 'uploading', 'waiting'].includes(prevStatus))) {
    status = 'generating';
  } else if (videos.length >= settings.dailyVideoLimit && pending.length === 0) {
    startNextReplenishBatch(state, 'Starting fresh 10-link batch', 0);
    status = 'collecting';
  } else if (ready.length > 0 && ['uploading', 'waiting'].includes(prevStatus)) {
    status = 'uploading';
  }

  state = {
    ...state,
    enabled: true,
    cookiesExpired: keepCookiesExpired,
    cookiesExpiredAt: keepCookiesExpired ? (rawState.cookiesExpiredAt || new Date().toISOString()) : null,
    cookiesRefreshedAt: cookiesRefreshed ? new Date().toISOString() : (rawState.cookiesRefreshedAt || null),
    status,
    step: status,
    stepLabel: keepCookiesExpired
      ? 'YouTube cookies expired — clip making paused until YT_COOKIES_B64 refreshed'
      : status === 'collecting'
        ? 'Loop started — collecting trending links'
        : status === 'generating'
          ? 'Loop resumed — generating clips'
          : 'Loop resumed — upload schedule active',
    pausedAt: null,
    pausedFromStatus: null,
    startedAt: state.startedAt || new Date().toISOString(),
    nextActionAt: Date.now(),
    nextActionLabel: keepCookiesExpired ? 'Paused until YT_COOKIES_B64 refreshed' : 'Starting now',
    lastError: keepCookiesExpired ? (rawState.lastError || state.lastError) : null,
  };
  await saveLoopState(state, { allowResume: true });
  await upsertRun(userId, state, {
    videosCollected: videos.length,
    clipsGenerated: jobs.filter((j) => j.runId === state.runId).length,
    uploadsToday: uploadsTodayFor(jobs, istDateKey()),
    startedAt: state.startedAt,
  });

  let retried = { retriedCount: 0, retriedJobIds: [] };
  if (baseUrl && (opts.retryErrors || cookiesRefreshed)) {
    retried = await retryRecoverableErrorClips(userId, baseUrl, {
      cookiesExpiredAtMs,
      allRecentErrors: Boolean(opts.retryErrors),
    }).catch((err) => ({ retriedCount: 0, retriedJobIds: [], error: err.message }));
  }

  let tick = null;
  if (baseUrl) {
    try {
      tick = await runLoopTick(userId, baseUrl);
    } catch (err) {
      tick = { error: err.message };
    }
  }
  const latest = await getLoopState(userId);
  return {
    loop: latest,
    tick,
    retriedClipsCount: retried.retriedCount || 0,
    retriedJobIds: retried.retriedJobIds || [],
  };
}

async function pauseLoop(userId) {
  invalidateOverviewCache(userId);
  let state = await getLoopState(userId);
  const previous = state.status === 'paused'
    ? (state.pausedFromStatus || 'idle')
    : state.status;
  state = {
    ...state,
    enabled: false,
    status: 'paused',
    step: 'paused',
    stepLabel: `Paused at: ${state.stepLabel || stepForStatus(previous)}`,
    pausedAt: new Date().toISOString(),
    pausedFromStatus: previous,
    nextActionLabel: 'Resume to continue from this point',
    updatedAt: new Date().toISOString(),
  };
  await saveLoopState(state);
  return state;
}

async function getOverview(userId, opts = {}) {
  const cached = overviewCache.get(userId);
  if (!opts.fresh && cached && (Date.now() - cached.ts) < OVERVIEW_CACHE_TTL_MS) {
    return cached.data;
  }
  const settings = await getStudioSettings(userId);
  const now = new Date();
  const dateKey = istDateKey(now);
  let state = ensureRunState(await getLoopState(userId), dateKey);
  const allRecentVideos = await listStudioVideos(userId, 80);
  const todayVideos = allRecentVideos.filter((v) => v.runId === state.runId);
  const batchId = activeBatchIdFor(state);
  const batchVideos = allRecentVideos.filter((v) => (v.batchId || v.runId) === batchId);
  const videos = todayVideos.length > 0 ? todayVideos : batchVideos;
  const jobs = await clipService.listClipJobs(userId, 250);
  await recoverStaleClipJobs(userId, jobs);
  const todayJobs = jobs.filter((j) => j.runId === state.runId);
  const todayUploadedJobs = jobs.filter((j) => isJobForDateKey(j, dateKey));
  const uploadsToday = todayUploadedJobs.length;
  const ready = jobs.filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId);
  const queuedJobs = jobs.filter((j) => j.status === 'queued');
  const renderingJobs = jobs.filter((j) => ['running', 'rendering'].includes(j.status));
  const errorJobs = jobs.filter((j) => j.status === 'error');

  let channel = { connected: false };
  try {
    channel = await youtubeUploadService.getConnectionStatus(userId);
  } catch (err) {
    channel = { connected: false, error: err.message };
  }

  const withAudit = jobs.filter((j) => j.audit);
  const totals = withAudit.reduce((acc, j) => {
    acc.views += Number(j.audit?.views || 0);
    acc.likes += Number(j.audit?.likes || 0);
    acc.comments += Number(j.audit?.comments || 0);
    return acc;
  }, { views: 0, likes: 0, comments: 0 });
  const scoredJobs = withAudit.filter((j) => typeof j.audit?.score === 'number');
  const avgScore = scoredJobs.length > 0
    ? Number((scoredJobs.reduce((acc, j) => acc + Number(j.audit.score), 0) / scoredJobs.length).toFixed(1))
    : null;

  const pipeline = [
    { key: 'queued', label: 'Queued', count: queuedJobs.length },
    { key: 'rendering', label: 'Rendering', count: renderingJobs.length },
    { key: 'rendered', label: 'Ready', count: ready.length },
    { key: 'uploaded', label: 'Uploaded', count: uploadsToday },
    { key: 'error', label: 'Failed', count: errorJobs.length },
  ];
  const next = state.enabled
    ? computeNextUploadAt(now, settings, uploadsToday, state.lastUploadAt, todayUploadedJobs)
    : { at: null, label: 'Loop is paused' };
  const startMs = istStartOfDay(now, settings.uploadStartHourIst, 0);
  const effectiveNextUploadAt = state.enabled && uploadsToday < settings.dailyUploadLimit
    ? (next.preSchedule ? next.slotAt : Math.max(startMs, next.at || startMs))
    : next.at;
  const effectiveNextUploadLabel = state.enabled && uploadsToday < settings.dailyUploadLimit
    ? (next.preSchedule && ready.length > 0 ? next.label : (now.getTime() < startMs ? `Scheduled ${formatIstDateTime(startMs)}` : next.label))
    : next.label;

  state = {
    ...state,
    collectedCount: videos.length,
    generatedCount: todayJobs.length,
    uploadedCount: uploadsToday,
    failedCount: videos.filter((v) => v.status === 'skipped' || v.status === 'error').length,
    nextActionAt: state.enabled
      ? (next.preSchedule && ready.length > 0 ? Date.now() : (state.nextActionAt || effectiveNextUploadAt))
      : null,
    nextActionLabel: state.enabled
      ? (next.preSchedule && ready.length > 0 ? next.label : (state.nextActionLabel || effectiveNextUploadLabel))
      : 'Loop is paused',
  };

  const overviewPayload = {
    serverTime: now.toISOString(),
    serverTimeMs: now.getTime(),
    serverIstLabel: formatIstDateTime(now.getTime()),
    dateKey,
    loop: { ...state, isPaused: state.status === 'paused' },
    settings,
    channel: {
      connected: Boolean(channel.connected),
      channelTitle: channel.channelTitle || '',
      thumbnailUrl: channel.thumbnailUrl || '',
      subscriberCount: Number(channel.subscriberCount || 0),
    },
    stats: {
      videosCollected: videos.length,
      totalVideos: videos.length,
      clipsPlanned: Math.max(todayJobs.length, ready.length + uploadsToday),
      clipsReady: ready.length,
      clipsUploaded: uploadsToday,
      clipsFailed: errorJobs.length,
      totalClips: jobs.length,
      totalUploads: jobs.filter((j) => j.youtubeVideoId).length,
      views: totals.views,
      likes: totals.likes,
      comments: totals.comments,
      engagement: totals.views > 0 ? Number((((totals.likes + totals.comments) / totals.views) * 100).toFixed(2)) : 0,
      avgScore,
      subscriberCount: Number(channel.subscriberCount || 0),
    },
    quota: {
      dailyUploadLimit: settings.dailyUploadLimit,
      uploadsToday,
      remaining: Math.max(0, settings.dailyUploadLimit - uploadsToday),
    },
    pipeline,
    uploadSlots: buildUploadSlots(settings, uploadsToday, now, state, todayUploadedJobs),
    recentVideos: videos
      .slice()
      .map((v) => {
        const vJobs = jobs.filter((j) => (j.videoId || j.sourceVideoId) === v.videoId);
        if (vJobs.length === 0) return v;
        const active = vJobs.filter((j) => j.status !== 'error');
        const firstErr = vJobs.find((j) => j.status === 'error');
        return {
          ...v,
          status: active.length > 0 ? 'clips_ready' : 'error',
          clipCount: vJobs.length,
          error: active.length > 0 ? null : (firstErr?.error || v.error || null),
        };
      })
      .sort((a, b) => toMs(b.collectedAt) - toMs(a.collectedAt))
      .slice(0, 12),
    recentClips: Array.from(
      new Map(
        [...todayJobs, ...ready, ...todayUploadedJobs, ...queuedJobs, ...renderingJobs, ...errorJobs.slice(0, 6)]
          .map((j) => [j.jobId, j])
      ).values()
    )
      .sort((a, b) => toMs(b.uploadedAt || b.createdAt || b.startedAt) - toMs(a.uploadedAt || a.createdAt || a.startedAt))
      .slice(0, 24)
      .map((j) => ({
        jobId: j.jobId,
        title: j.clipTitle || j.sourceTitle,
        niche: j.niche || 'general',
        status: j.status,
        progress: j.progress || null,
        clipIndex: j.clipIndex,
        clipCount: j.clipCount,
        clipStartSec: j.clipStartSec,
        clipEndSec: j.clipEndSec,
        sourceUrl: j.sourceUrl || null,
        clipVideoUrl: j.clipVideoUrl || null,
        posterUrl: j.posterUrl || null,
        youtubeUrl: j.youtubeUrl || null,
        youtubeVideoId: j.youtubeVideoId || null,
        hashtags: Array.isArray(j.hashtags) ? j.hashtags : [],
        searchQueries: Array.isArray(j.searchQueries) ? j.searchQueries : [],
        seoSources: Array.isArray(j.seoSources) ? j.seoSources : [],
        uploadedAt: j.uploadedAt || null,
        createdAt: j.createdAt || j.startedAt || null,
        error: j.error || null,
        audit: j.audit || null,
      })),
    nextActionAt: state.nextActionAt,
    nextActionLabel: state.nextActionLabel,
    nextUploadAt: effectiveNextUploadAt,
    nextUploadLabel: effectiveNextUploadLabel,
    readyCount: ready.length,
    lastError: state.lastError || null,
  };
  overviewCache.set(userId, { data: overviewPayload, ts: Date.now() });
  return overviewPayload;
}

async function retryRecoverableErrorClips(userId, baseUrl, opts = {}) {
  const jobs = await clipService.listClipJobs(userId, 300);
  const activeCount = jobs.filter((j) => ['queued', 'running', 'rendering'].includes(j.status)).length;
  const availableSlots = Math.max(0, 5 - activeCount);
  if (availableSlots === 0) return { retriedCount: 0, retriedJobIds: [] };

  const cutoffMs = Date.now() - 48 * 60 * MINUTE_MS;
  const cookieErrPattern = /cookie|not a bot|sign in|YT_COOKIES_B64|403|unavailable|timed out|failed to extract|no longer valid|bot check/i;
  const candidates = jobs
    .filter((j) => {
      if (j.status !== 'error') return false;
      const errStr = String(j.error || '');
      if (cookieErrPattern.test(errStr)) return true;
      const finishedMs = toMs(j.finishedAt || j.updatedAt || j.startedAt || j.createdAt);
      if (opts.cookiesExpiredAtMs && finishedMs >= (opts.cookiesExpiredAtMs - 60 * MINUTE_MS)) return true;
      return Boolean(opts.allRecentErrors && finishedMs >= cutoffMs);
    })
    .sort((a, b) => toMs(b.finishedAt || b.createdAt) - toMs(a.finishedAt || a.createdAt))
    .slice(0, availableSlots);

  const retriedJobIds = [];
  const touchedVideoIds = new Set();
  for (const job of candidates) {
    try {
      await clipService.retryClipJob(userId, job.jobId, baseUrl);
      retriedJobIds.push(job.jobId);
      const vid = job.videoId || job.sourceVideoId;
      if (vid) touchedVideoIds.add(vid);
    } catch (_) {
      // Keep going for other candidates even if one dispatch fails.
    }
  }

  for (const vid of touchedVideoIds) {
    await videosRef(userId).doc(vid).set({
      status: 'clips_ready',
      error: null,
      updatedAt: new Date().toISOString(),
    }, { merge: true }).catch(() => {});
  }

  if (retriedJobIds.length > 0) invalidateOverviewCache(userId);
  return { retriedCount: retriedJobIds.length, retriedJobIds };
}

async function markCookiesRefreshed(userId, baseUrl) {
  invalidateOverviewCache(userId);
  return startLoop(userId, baseUrl, { cookiesRefreshed: true, retryErrors: true });
}

async function retryStudioClip(userId, jobId, baseUrl) {
  invalidateOverviewCache(userId);
  return clipService.retryClipJob(userId, jobId, baseUrl);
}

async function deleteStudioVideo(userId, videoId) {
  requireDb();
  const cleanId = String(videoId || '').trim();
  if (!cleanId) throw new Error('videoId is required');
  invalidateOverviewCache(userId);

  await videosRef(userId).doc(cleanId).delete().catch(() => {});

  const jobs = await clipService.listClipJobs(userId, 300);
  const matchingJobs = jobs.filter(
    (j) => j.videoId === cleanId || j.sourceVideoId === cleanId
  );
  let deletedJobs = 0;
  for (const job of matchingJobs) {
    const res = await clipService.deleteClipJob(userId, job.jobId).catch(() => ({ deleted: false }));
    if (res?.deleted) deletedJobs += 1;
  }

  let state = ensureRunState(await getLoopState(userId), istDateKey());
  const batchVideos = await listBatchVideos(userId, state);
  state = {
    ...state,
    collectedCount: batchVideos.length,
    failedCount: batchVideos.filter((v) => v.status === 'skipped' || v.status === 'error').length,
  };
  await saveLoopState(state);

  return { deleted: true, videoId: cleanId, deletedJobs, remainingInBatch: batchVideos.length };
}

async function cleanupErrorVideos(userId) {
  requireDb();
  invalidateOverviewCache(userId);

  const [videos, jobs] = await Promise.all([
    listStudioVideos(userId, 200),
    clipService.listClipJobs(userId, 300),
  ]);

  const jobsByVideo = new Map();
  for (const job of jobs) {
    const id = job.videoId || job.sourceVideoId;
    if (!id) continue;
    if (!jobsByVideo.has(id)) jobsByVideo.set(id, []);
    jobsByVideo.get(id).push(job);
  }

  const toDelete = videos.filter((v) => {
    if (v.status === 'error' || v.status === 'skipped') return true;
    const vJobs = jobsByVideo.get(v.videoId) || [];
    return vJobs.length > 0 && vJobs.every((j) => j.status === 'error');
  });

  let deletedVideos = 0;
  let deletedJobs = 0;
  if (toDelete.length > 0) {
    const batch = db.batch();
    for (const v of toDelete) {
      batch.delete(videosRef(userId).doc(v.videoId));
      deletedVideos += 1;
    }
    await batch.commit();

    for (const v of toDelete) {
      const vJobs = (jobsByVideo.get(v.videoId) || []).filter((j) => j.status === 'error');
      for (const job of vJobs) {
        const res = await clipService.deleteClipJob(userId, job.jobId).catch(() => ({ deleted: false }));
        if (res?.deleted) deletedJobs += 1;
      }
    }
  }

  let state = ensureRunState(await getLoopState(userId), istDateKey());
  const batchVideos = await listBatchVideos(userId, state);
  state = {
    ...state,
    collectedCount: batchVideos.length,
    failedCount: batchVideos.filter((v) => v.status === 'skipped' || v.status === 'error').length,
  };
  await saveLoopState(state);

  return { deletedVideos, deletedJobs, remainingInBatch: batchVideos.length };
}

async function runLoopTickForAll(baseUrl) {
  requireDb();
  const allDeadlineMs = Date.now() + TICK_BUDGET_MS;
  const snap = await db.collection('studioLoops').where('enabled', '==', true).limit(10).get();
  const results = [];
  for (const doc of snap.docs) {
    if (Date.now() >= allDeadlineMs - 3000) {
      results.push({ userId: doc.id, skipped: true, reason: 'Time budget (50s) reached' });
      continue;
    }
    try {
      const prefetchedState = { ...DEFAULT_LOOP_STATE, ...(doc.data() || {}), userId: doc.id };
      const result = await runLoopTick(doc.id, baseUrl, { prefetchedState, deadlineMs: allDeadlineMs });
      results.push({ userId: doc.id, ...result });
    } catch (err) {
      results.push({ userId: doc.id, error: err.message });
    }
  }
  return results;
}

module.exports = {
  DEFAULT_STUDIO_SETTINGS,
  getStudioSettings,
  saveStudioSettings,
  getLoopState,
  startLoop,
  pauseLoop,
  collectVideos,
  generateClips,
  uploadNext,
  runLoopTick,
  runLoopTickForAll,
  getOverview,
  invalidateOverviewCache,
  retryStudioClip,
  deleteStudioVideo,
  cleanupErrorVideos,
  markCookiesRefreshed,
  computeNextUploadAt,
  buildUploadSlots,
  isUploadBlocked,
  computeUploadLimitCooldownUntil,
  formatIstTime,
  formatIstDateTime,
};
