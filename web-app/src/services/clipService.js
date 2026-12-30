/**
 * YouTube Clipper & Shorts Automation Orchestrator
 * ------------------------------------------------
 * Coordinates daily trending discovery, AI segment/caption/hashtag planning,
 * 16GB GitHub Actions FFmpeg+Hyperframes rendering, and server-configured YouTube uploads.
 */

const crypto = require('crypto');
const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');
const {
  upsertClipJobInSupabase,
  deleteClipAssetsFromSupabase,
  deleteClipJobInSupabase,
} = require('../config/supabase');
const llmService = require('./llmService');
const youtubeService = require('./youtubeService');
const youtubeTrending = require('./youtubeTrendingService');
const youtubeUpload = require('./youtubeUploadService');
const youtubeAudit = require('./youtubeAuditService');
const youtubeSeo = require('./youtubeSeoService');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_CLIP_WORKFLOW = process.env.GITHUB_CLIP_WORKFLOW || 'youtube-clipper.yml';

async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await httpFetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Fetch timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function saveClipJob(job) {
  const stamped = { ...job, updatedAt: new Date().toISOString() };
  if (db && stamped.userId && stamped.jobId) {
    await db.collection('users').doc(stamped.userId).collection('clipJobs').doc(stamped.jobId).set(stamped, { merge: true });
  }
  await upsertClipJobInSupabase(stamped).catch(() => {});
}

async function markClipJobStaleError(userId, jobId, errorMessage) {
  if (!userId || !jobId) return;
  const nowIso = new Date().toISOString();
  const patch = {
    userId,
    jobId,
    status: 'error',
    error: errorMessage || 'Render worker timed out',
    finishedAt: nowIso,
    updatedAt: nowIso,
    progress: { phase: 0, label: errorMessage || 'Render worker timed out', done: 0, total: 5 },
  };
  if (db) {
    await db.collection('users').doc(userId).collection('clipJobs').doc(jobId).set(patch, { merge: true });
  }
  await upsertClipJobInSupabase(patch).catch(() => {});
}

async function getClipJob(userId, jobId) {
  if (!db || !userId || !jobId) return null;
  const snap = await db.collection('users').doc(userId).collection('clipJobs').doc(jobId).get();
  return snap.exists ? snap.data() : null;
}

async function listClipJobs(userId, limit = 30) {
  if (!db || !userId) return [];
  const snap = await db.collection('users').doc(userId).collection('clipJobs')
    .orderBy('startedAt', 'desc')
    .limit(limit)
    .get();
  const list = [];
  snap.forEach((doc) => list.push(doc.data()));
  return list;
}

async function dispatchClipWorkflow(job, baseUrl) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured — cannot dispatch GitHub 16GB runner.');
  }
  const dispatchUrl = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_CLIP_WORKFLOW}/dispatches`;
  const callbackUrl = `${baseUrl.replace(/\/$/, '')}/api/clips/webhook`;

  const body = {
    ref: GITHUB_BRANCH,
    inputs: {
      jobId: job.jobId,
      userId: job.userId,
      sourceUrl: job.sourceUrl,
      niche: job.niche || 'general',
      useBragOverlay: String(job.useBragOverlay !== false),
      callbackUrl,
      // GitHub allows at most 10 workflow_dispatch inputs, so the planned
      // segment is sent as one compact JSON string instead of seven inputs.
      clipPlan: job.clipStartSec != null
        ? JSON.stringify({
          startSec: job.clipStartSec,
          endSec: job.clipEndSec,
          title: String(job.clipTitle || '').replace(/\s+/g, ' ').slice(0, 95),
          hook: String(job.hookBanner || '').replace(/\s+/g, ' ').slice(0, 60),
          caption: String(job.caption || '').replace(/\s+/g, ' ').slice(0, 1400),
          hashtags: Array.isArray(job.hashtags) ? job.hashtags.join(' ').slice(0, 300) : '',
        })
        : '',
      skipYoutubeUpload: String(Boolean(job.deferUpload)),
    },
  };

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await httpFetch(dispatchUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'bob-clipper',
        },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        await saveClipJob({ ...job, workerDispatched: true });
        return { ok: true, dispatched: true };
      }
      const errText = await res.text();
      lastErr = new Error(`GitHub dispatch failed (${res.status}): ${errText.slice(0, 250)}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 1200 * attempt));
  }
  throw lastErr || new Error('GitHub dispatch failed');
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function formatIstSlotLabel(utcMs) {
  const ist = new Date(utcMs + IST_OFFSET_MS);
  const h24 = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${min} ${ampm} IST`;
}

/**
 * Computes the future UTC ISO publishAt timestamp for staggered IST slots
 * (e.g., 09:00 AM, 11:00 AM, 01:00 PM, 03:00 PM, 05:00 PM, 07:00 PM IST).
 * When run overnight at 02:00 AM IST, all slots land on the same morning/afternoon.
 * When run mid-day, past slots automatically advance to the next valid future slot.
 */
function computeStaggeredPublishAt(slotIndex = 0, startHourIst = 9, gapHours = 2) {
  const nowMs = Date.now();
  const minFutureMs = nowMs + 5 * 60 * 1000;
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const baseIstMidnightUtcMs =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0) - IST_OFFSET_MS;

  const firstSlotMs = baseIstMidnightUtcMs + startHourIst * 3600 * 1000;
  let offsetSteps = 0;
  while (firstSlotMs + offsetSteps * gapHours * 3600 * 1000 < minFutureMs && offsetSteps < 24) {
    offsetSteps += 1;
  }

  const slotUtcMs = firstSlotMs + (offsetSteps + Math.max(0, Number(slotIndex) || 0)) * gapHours * 3600 * 1000;
  return {
    publishAtIso: new Date(slotUtcMs).toISOString(),
    slotLabel: formatIstSlotLabel(slotUtcMs),
  };
}

async function startClipJob(userId, payload = {}, baseUrl = '') {
  const sourceUrl = String(payload.sourceUrl || payload.url || '').trim();
  const videoId = youtubeService.extractVideoId(sourceUrl);
  if (!videoId) throw new Error('Valid YouTube video URL is required.');

  const settings = await youtubeTrending.getUserClipSettings(userId);
  const meta = await youtubeService.fetchVideoMetadata(videoId).catch(() => null);

  if (!payload.skipTranscriptPreflight) {
    const transcriptRes = await youtubeService.fetchTimestampedTranscriptDetailed(videoId, { attempts: 1, timeoutMs: 8000 });
    const transcriptSegments = transcriptRes.segments;
    if ((!transcriptSegments || transcriptSegments.length === 0) && transcriptRes.permanentNoCaptions) {
      throw new Error(`No transcript available for video ${videoId}. Captions may be disabled.`);
    }
  }

  const jobId = `clip_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  const publishMode = payload.publishMode || settings.publishMode || 'scheduled';
  let scheduledPublishAt = payload.scheduledPublishAt || null;
  let scheduleSlotLabel = payload.scheduleSlotLabel || null;
  if (!scheduledPublishAt && payload.scheduleNextSlot && publishMode === 'scheduled') {
    const slot = computeStaggeredPublishAt(0, settings.scheduleStartHourIst ?? 9, settings.scheduleGapHours ?? 2);
    scheduledPublishAt = slot.publishAtIso;
    scheduleSlotLabel = slot.slotLabel;
  }

  const privacyStatus = ['public', 'unlisted', 'private'].includes(payload.privacyStatus)
    ? payload.privacyStatus
    : (publishMode === 'private_draft' ? 'private' : settings.privacyStatus);

  const deferUpload = Boolean(payload.deferUpload);
  const job = {
    jobId,
    userId,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
    sourceVideoId: payload.sourceVideoId || videoId,
    sourceTitle: payload.title || meta?.title || `YouTube Video (${videoId})`,
    channelTitle: payload.channelTitle || '',
    sourceTags: Array.isArray(payload.sourceTags) ? payload.sourceTags.slice(0, 15) : [],
    niche: payload.niche || 'general',
    regionCode: settings.regionCode,
    runId: payload.runId || null,
    batchId: payload.batchId || payload.runId || null,
    clipIndex: Number(payload.clipIndex || 0),
    clipCount: Number(payload.clipCount || 1),
    requestedMaxClips: Number(payload.requestedMaxClips || payload.clipCount || 1),
    publishMode,
    privacyStatus,
    scheduledPublishAt,
    scheduleSlotLabel,
    useBragOverlay: payload.useBragOverlay !== undefined ? Boolean(payload.useBragOverlay) : settings.useBragOverlay,
    autoUpload: deferUpload ? false : (payload.autoUpload !== false),
    deferUpload,
    status: 'queued',
    progress: { phase: 0, label: 'Queued — dispatching 16GB runner...', done: 0, total: 5 },
    startedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };

  await saveClipJob(job);

  if (baseUrl) {
    try {
      await dispatchClipWorkflow(job, baseUrl);
    } catch (err) {
      await saveClipJob({
        ...job,
        status: 'error',
        error: `Dispatch failed: ${err.message}`,
        progress: { phase: 0, label: `Dispatch failed: ${err.message}`, done: 0, total: 5 },
      });
      throw err;
    }
  }

  return job;
}

/**
 * Creates a clip job from a segment that the Studio planner already selected.
 * The GitHub worker renders the clip only; the Studio uploads it later from the
 * ready queue so the loop can be paused/resumed without cancelling uploads.
 */
async function createPlannedClipJob(userId, payload = {}, baseUrl = '') {
  const sourceUrl = String(payload.sourceUrl || payload.url || '').trim();
  const videoId = payload.videoId || youtubeService.extractVideoId(sourceUrl);
  if (!videoId) throw new Error('Valid YouTube video URL is required.');

  const plan = payload.segment || payload.plan || {};
  const startSec = Number(plan.startSec);
  const endSec = Number(plan.endSec);
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec - startSec < 12) {
    throw new Error('A valid planned segment (startSec/endSec) is required.');
  }

  const jobId = `clip_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const hashtags = normalizeHashtags(plan.hashtags);

  const windowSegments = Array.isArray(payload.windowSegments)
    ? payload.windowSegments
        .filter((s) => s && typeof s.text === 'string' && Number.isFinite(Number(s.startSec)))
        .slice(0, 50)
        .map((s) => ({
          text: String(s.text).slice(0, 220),
          startSec: Number(s.startSec),
          durationSec: Number(s.durationSec || 2),
        }))
    : undefined;

  const job = {
    jobId,
    userId,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
    sourceVideoId: payload.sourceVideoId || videoId,
    sourceTitle: String(payload.sourceTitle || plan.sourceTitle || `YouTube Video (${videoId})`).slice(0, 180),
    channelTitle: String(payload.channelTitle || '').slice(0, 100),
    sourceTags: Array.isArray(payload.sourceTags) ? payload.sourceTags.slice(0, 15) : [],
    niche: payload.niche || 'general',
    runId: payload.runId || null,
    batchId: payload.batchId || payload.runId || null,
    clipIndex: Number(payload.clipIndex || 0),
    clipCount: Number(payload.clipCount || 1),
    requestedMaxClips: Number(payload.requestedMaxClips || payload.clipCount || 1),
    clipStartSec: Number(startSec.toFixed(1)),
    clipEndSec: Number(endSec.toFixed(1)),
    clipTitle: youtubeSeo.optimizeShortsTitle(plan.clipTitle || payload.sourceTitle || 'Trending Short', payload.channelTitle || ''),
    hookBanner: String(plan.hookBanner || 'WATCH THIS').slice(0, 60),
    caption: String(plan.caption || '').slice(0, 1600),
    hashtags: hashtags.slice(0, 10),
    seoTags: Array.isArray(plan.seoTags) ? plan.seoTags.slice(0, 22) : [],
    searchQueries: Array.isArray(plan.searchQueries) ? plan.searchQueries.slice(0, 10) : [],
    seoSources: Array.isArray(plan.seoSources) ? plan.seoSources : [],
    ...(windowSegments && windowSegments.length > 0 ? { windowSegments } : {}),
    publishMode: 'immediate',
    privacyStatus: ['public', 'unlisted', 'private'].includes(payload.privacyStatus)
      ? payload.privacyStatus
      : 'public',
    useBragOverlay: payload.useBragOverlay !== false,
    autoUpload: false,
    deferUpload: true,
    status: 'queued',
    progress: { phase: 0, label: 'Queued — dispatching render worker...', done: 0, total: 5 },
    startedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };

  await saveClipJob(job);

  if (baseUrl) {
    try {
      await dispatchClipWorkflow(job, baseUrl);
    } catch (err) {
      await saveClipJob({
        ...job,
        status: 'error',
        error: `Dispatch failed: ${err.message}`,
        progress: { phase: 0, label: `Dispatch failed: ${err.message}`, done: 0, total: 5 },
      });
      throw err;
    }
  }

  return job;
}

/**
 * Uploads one rendered clip from the ready queue to the configured channel.
 * Supports YouTube native scheduled `publishAt` when pre-scheduling future slots.
 */
async function uploadClipJob(userId, jobId, opts = {}) {
  let job;
  if (db && userId && jobId) {
    job = await db.runTransaction(async (tx) => {
      const ref = db.collection('users').doc(userId).collection('clipJobs').doc(jobId);
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const data = snap.data();
      if (data.youtubeVideoId) return { ...data, __alreadyUploaded: true };
      if (data.status === 'uploading') throw new Error('Upload already in progress for this clip.');
      if (!data.clipVideoUrl) throw new Error('Clip video is not rendered yet.');
      tx.set(ref, { status: 'uploading', updatedAt: new Date().toISOString() }, { merge: true });
      return data;
    });
  } else {
    job = await getClipJob(userId, jobId);
  }
  if (!job) throw new Error('Clip job not found');
  if (job.__alreadyUploaded || job.youtubeVideoId) {
    const { __alreadyUploaded, ...cleanJob } = job;
    return { ...cleanJob, alreadyUploaded: true };
  }
  if (!job.clipVideoUrl) throw new Error('Clip video is not rendered yet.');

  try {
    const conn = await youtubeUpload.getConnectionStatus(userId);
    if (!conn.connected) throw new Error('YouTube channel is not connected.');

    const vidRes = await fetchWithTimeout(job.clipVideoUrl, {}, 25000);
    if (!vidRes.ok) throw new Error(`Failed to fetch rendered clip (${vidRes.status})`);
    const videoBuffer = Buffer.from(await vidRes.arrayBuffer());

    const fullDescription = youtubeSeo.buildYoutubeDescription({
      caption: job.caption || '',
      hashtags: job.hashtags,
      channelTitle: job.channelTitle || '',
      sourceUrl: job.sourceUrl || '',
    });
    const uploadTags = Array.isArray(job.seoTags) && job.seoTags.length > 0
      ? job.seoTags
      : [...(Array.isArray(job.hashtags) ? job.hashtags : ['Shorts']), ...(Array.isArray(job.searchQueries) ? job.searchQueries : [])];
    const uploadResult = await youtubeUpload.uploadShortToYouTube({
      userId,
      videoBuffer,
      title: youtubeSeo.optimizeShortsTitle(job.clipTitle || job.sourceTitle, job.channelTitle || ''),
      description: fullDescription,
      tags: uploadTags,
      niche: job.niche || 'general',
      privacyStatus: job.privacyStatus || 'public',
      publishAt: opts.publishAt || null,
    });

    const now = new Date().toISOString();
    const cleaned = job.clipVideoUrl
      ? await deleteClipAssetsFromSupabase([job.clipVideoUrl]).catch(() => false)
      : false;
    const isScheduled = Boolean(uploadResult.scheduledPublishAt);
    const updated = {
      ...job,
      status: 'uploaded',
      youtubeVideoId: uploadResult.youtubeVideoId,
      youtubeUrl: uploadResult.youtubeUrl,
      privacyStatus: uploadResult.privacyStatus,
      scheduledPublishAt: uploadResult.scheduledPublishAt || null,
      scheduleSlotLabel: isScheduled ? (opts.scheduleSlotLabel || null) : null,
      clipVideoUrl: cleaned ? null : job.clipVideoUrl,
      storageCleaned: Boolean(cleaned),
      uploadedAt: now,
      finishedAt: now,
      progress: {
        phase: 5,
        label: isScheduled
          ? `Scheduled on YouTube (${opts.scheduleSlotLabel || uploadResult.scheduledPublishAt})`
          : 'Uploaded to YouTube',
        done: 5,
        total: 5,
      },
    };
    await saveClipJob(updated);
    return updated;
  } catch (err) {
    await saveClipJob({
      ...job,
      status: 'rendered',
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
    throw err;
  }
}

async function deleteClipJob(userId, jobId) {
  if (!db || !userId || !jobId) throw new Error('Missing userId or jobId');
  const job = await getClipJob(userId, jobId);
  if (!job) return { deleted: false, reason: 'Clip job not found' };
  await deleteClipJobInSupabase(jobId, userId, job).catch(() => {});
  await db.collection('users').doc(userId).collection('clipJobs').doc(jobId).delete();
  return { deleted: true, jobId };
}

async function deleteErrorClipJobs(userId) {
  if (!db || !userId) throw new Error('Missing userId');
  const jobs = await listClipJobs(userId, 500);
  const errorJobs = jobs.filter((j) => j.status === 'error');
  let deletedCount = 0;
  for (const job of errorJobs) {
    await deleteClipJobInSupabase(job.jobId, userId, job).catch(() => {});
    await db.collection('users').doc(userId).collection('clipJobs').doc(job.jobId).delete();
    deletedCount += 1;
  }
  return { deletedCount };
}

async function cleanupUploadedClipAssets(userId) {
  if (!db || !userId) throw new Error('Missing userId');
  const jobs = await listClipJobs(userId, 500);
  const uploadedWithVideo = jobs.filter(
    (j) => (j.youtubeVideoId || j.status === 'uploaded' || j.status === 'done') && j.clipVideoUrl
  );
  let cleanedCount = 0;
  for (const job of uploadedWithVideo) {
    const removed = await deleteClipAssetsFromSupabase([job.clipVideoUrl]).catch(() => false);
    if (removed) {
      await saveClipJob({
        ...job,
        clipVideoUrl: null,
        storageCleaned: true,
      });
      cleanedCount += 1;
    }
  }
  return { cleanedCount, checked: uploadedWithVideo.length };
}

/**
 * Daily automation entry point:
 * 1. Audits recent Shorts performance (updates niche weights)
 * 2. Finds 5–8 trending clip-worthy YouTube videos
 * 3. Dispatches clip jobs for each video
 */
async function runDailyDiscoveryAndClip(userId, baseUrl, opts = {}) {
  const deadlineMs = Date.now() + 48000;
  if (db && userId && !opts.force) {
    try {
      const studioSnap = await db.collection('studioLoops').doc(userId).get();
      if (studioSnap.exists && studioSnap.data()?.enabled === true) {
        return {
          skipped: true,
          reason: 'Studio Daily Loop is active; skipping legacy daily-clipper run to avoid duplicate uploads and quota burn.',
          discoveredCount: 0,
          jobs: [],
        };
      }
    } catch (_) {}
  }

  let auditReport = null;
  try {
    const conn = await youtubeUpload.getConnectionStatus(userId);
    if (conn.connected) {
      auditReport = await withTimeout(youtubeAudit.auditRecentUploads(userId), 10000, 'pre-run audit');
    }
  } catch (err) {
    console.warn('[clipService] pre-run audit skipped:', err.message);
  }

  const discoveryTimeoutMs = Math.max(5000, deadlineMs - Date.now() - 12000);
  const { settings, videos } = await withTimeout(
    youtubeTrending.findDailyTrendingVideos(userId, opts),
    discoveryTimeoutMs,
    'trending discovery'
  );
  const publishMode = settings.publishMode || 'scheduled';
  const startHourIst = settings.scheduleStartHourIst ?? 9;
  const gapHours = settings.scheduleGapHours ?? 2;

  const jobs = [];
  const skipped = [];
  for (let i = 0; i < videos.length; i += 1) {
    const v = videos[i];
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs < 3500) {
      skipped.push({ videoId: v.videoId || null, url: v.url || null, error: 'Time budget (50s) reached' });
      continue;
    }
    const slot = publishMode === 'scheduled'
      ? computeStaggeredPublishAt(i, startHourIst, gapHours)
      : { publishAtIso: null, slotLabel: null };
    try {
      const job = await withTimeout(
        startClipJob(
          userId,
          {
            sourceUrl: v.url,
            title: v.title,
            niche: v.niche,
            publishMode,
            privacyStatus: publishMode === 'private_draft' ? 'private' : settings.privacyStatus,
            scheduledPublishAt: slot.publishAtIso,
            scheduleSlotLabel: slot.slotLabel,
            useBragOverlay: settings.useBragOverlay,
          },
          baseUrl
        ),
        remainingMs,
        `startClipJob(${v.videoId || i})`
      );
      jobs.push(job);
    } catch (err) {
      console.warn(`[clipService] Skipping ${v.videoId || v.url}: ${err.message}`);
      skipped.push({ videoId: v.videoId || null, url: v.url || null, error: err.message });
    }
  }

  return {
    discoveredCount: videos.length,
    jobs,
    skipped,
    auditReport,
  };
}

function normalizeTranscriptSegments(segments = []) {
  const sorted = segments
    .map((s) => ({
      text: String(s.text || '').trim(),
      startSec: Number(s.startSec || 0),
      durationSec: Math.max(0.25, Number(s.durationSec || 2)),
      words: Array.isArray(s.words) ? s.words : undefined,
    }))
    .filter((s) => s.text.length > 0 && Number.isFinite(s.startSec))
    .sort((a, b) => a.startSec - b.startSec);

  return sorted.map((seg, idx) => {
    const next = sorted[idx + 1];
    let endSec = seg.startSec + Math.min(seg.durationSec, 3.8);
    if (next && next.startSec > seg.startSec + 0.2) {
      endSec = Math.min(endSec, next.startSec - 0.02);
    }
    return {
      ...seg,
      durationSec: Number(Math.max(0.2, endSec - seg.startSec).toFixed(2)),
    };
  });
}

function splitSubtitleLineIntoChunks(text, relStart, relEnd) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || relEnd - relStart < 0.15) return [];
  if (words.length <= 4) {
    return [{ startSec: Number(relStart.toFixed(2)), endSec: Number(relEnd.toFixed(2)), text: words.join(' ') }];
  }

  // Partition into balanced 2-4 word chunks and distribute duration proportionally by character count
  const groups = [];
  for (let i = 0; i < words.length; i += 3) {
    groups.push(words.slice(i, i + 3));
  }
  if (groups.length > 1 && groups[groups.length - 1].length === 1) {
    const last = groups.pop();
    groups[groups.length - 1].push(...last);
  }

  const weights = groups.map((g) => Math.max(3, g.join(' ').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalDur = relEnd - relStart;

  const chunks = [];
  let cursor = relStart;
  groups.forEach((g, idx) => {
    const dur = idx === groups.length - 1
      ? Math.max(0.18, relEnd - cursor)
      : Math.max(0.18, (totalDur * weights[idx]) / totalWeight);
    const end = idx === groups.length - 1 ? relEnd : Math.min(relEnd, cursor + dur);
    if (end > cursor + 0.05) {
      chunks.push({
        startSec: Number(cursor.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        text: g.join(' '),
      });
    }
    cursor = end;
  });
  return chunks;
}

const { sanitizeSubtitleText } = require('../utils/hinglishTransliterate');

function toAsciiSubtitle(text) {
  return sanitizeSubtitleText(text);
}

function normalizeHashtags(rawTags) {
  const arr = Array.isArray(rawTags) ? rawTags : [];
  const cleaned = [];
  const seen = new Set();
  for (const tag of arr) {
    const body = String(tag || '').replace(/^#+/, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
    if (!body) continue;
    const formatted = `#${body}`;
    const lower = formatted.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      cleaned.push(formatted);
    }
  }
  if (!seen.has('#shorts')) cleaned.unshift('#Shorts');
  if (cleaned.length === 1) cleaned.push('#Podcast', '#Clips');
  return cleaned.slice(0, 8);
}

async function buildRomanSubtitlesForWindow(normSegments = [], startSec = 0, endSec = 45) {
  const clipDur = Math.max(5, Number(endSec) - Number(startSec));
  const windowSegs = normSegments
    .filter((s) => (s.startSec + s.durationSec) > startSec && s.startSec < endSec)
    .map((s, id) => {
      const relStart = Math.max(0, s.startSec - startSec);
      const relEnd = Math.min(clipDur, (s.startSec + s.durationSec) - startSec);
      return { id, relStart, relEnd, text: s.text };
    })
    .filter((s) => s.relEnd - s.relStart >= 0.18);

  if (windowSegs.length === 0) return [];

  const textById = new Map(windowSegs.map((s) => [s.id, s.text]));
  try {
    const subInput = windowSegs.map((s) => ({ id: s.id, text: s.text }));
    const subSystemPrompt = [
      'Transliterate/clean each indexed line into crisp, natural Roman-script Hinglish or English for YouTube Shorts captions.',
      'STRICT RULES:',
      '1. Preserve every single "id" 1-to-1! Do NOT merge, skip, or reorder ids.',
      '2. NO Devanagari, Hindi script, or non-ASCII characters! Transliterate Hindi into natural Roman Hinglish (e.g. "भाई ये घर कितना मस्त है" -> "Bhai yeh ghar kitna mast hai!").',
      '3. Keep wording concise and faithful to what is spoken in that exact line so it matches the audio.',
      'Return ONLY a JSON array: [{"id": number, "text": string}].',
    ].join('\n');
    const subResp = await Promise.race([
      llmService.callLLM({
        role: 'research',
        messages: [
          { role: 'system', content: subSystemPrompt },
          { role: 'user', content: JSON.stringify(subInput) },
        ],
        max_tokens: 2400,
        temperature: 0.15,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Subtitle LLM pass timed out (25s)')), 25000)),
    ]);
    const subRaw = typeof subResp === 'string' ? subResp : (subResp?.text || subResp?.content || '');
    const arrMatch = subRaw.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      const subParsed = JSON.parse(arrMatch[0]);
      if (Array.isArray(subParsed)) {
        for (const item of subParsed) {
          const id = Number(item?.id);
          const cleanText = toAsciiSubtitle(item?.text || '');
          if (Number.isInteger(id) && cleanText && textById.has(id)) {
            textById.set(id, cleanText);
          }
        }
      }
    }
  } catch (e) {
    console.warn('[clipService] subtitle Hinglish pass warn:', e.message);
  }

  const syncedSubs = [];
  for (const seg of windowSegs) {
    const lineText = toAsciiSubtitle(textById.get(seg.id) || seg.text);
    if (!lineText) continue;
    syncedSubs.push(...splitSubtitleLineIntoChunks(lineText, seg.relStart, seg.relEnd));
  }
  return syncedSubs;
}

async function getLearnedWinningTags(userId) {
  if (!userId) return [];
  try {
    const settings = await youtubeTrending.getUserClipSettings(userId);
    return Array.isArray(settings?.lastAuditReport?.winningHashtags)
      ? settings.lastAuditReport.winningHashtags
      : [];
  } catch {
    return [];
  }
}

/**
 * Uses Bob's LLM + live YouTube Search Autocomplete + competitor viral Shorts
 * to pick a sensible 30–58s clip segment + search-backed title + caption + hashtags.
 */
async function planClipSegmentWithLLM({ userId = '', sourceTitle, channelTitle = '', niche, sourceTags = [], segments = [] }) {
  const normSegments = normalizeTranscriptSegments(segments);
  const learnedWinningTags = await getLearnedWinningTags(userId);
  const seoContext = await youtubeSeo.buildVideoSeoContext({
    sourceTitle,
    channelTitle,
    niche,
    sourceTags,
    learnedWinningTags,
    timeoutMs: 5500,
  });

  // Condense adjacent segments into ~4s blocks so the LLM sees the whole video arc without blowing token limits
  const blocks = [];
  let cur = null;
  for (const s of normSegments) {
    if (!cur || (s.startSec - cur.startSec) >= 4.0) {
      if (cur) blocks.push(cur);
      cur = { startSec: s.startSec, text: s.text };
    } else {
      cur.text += ' ' + s.text;
    }
  }
  if (cur) blocks.push(cur);

  // Sample evenly if very long video (> 400 blocks)
  const step = blocks.length > 400 ? Math.ceil(blocks.length / 400) : 1;
  const sampled = blocks.filter((_, idx) => idx % step === 0);
  const compactSegments = sampled.map((s) => `[${s.startSec.toFixed(1)}s] ${s.text}`).join('\n');

  const isGaming = String(niche || '').toLowerCase().includes('gaming');
  const systemPrompt = [
    'You are an expert viral YouTube Shorts editor & YouTube SEO strategist specializing in Hindi Podcasts, Indian Gaming Streams, and Indian Standup Comedy / Reacts.',
    'Given a timestamped video transcript AND real live YouTube India search queries, pick ONE continuous, self-contained 32 to 54 second highlight segment from the middle/body of the video (NEVER pick the 0s-45s intro greeting if the video is longer than 3 minutes!).',
    'Pick a moment with high excitement, humor, conflict, or a big reveal/purchase/insight, with a strong opening hook and a satisfying ending.',
    'Also craft:',
    '- clipTitle: punchy, high-CTR YouTube Shorts title (45-70 chars sweet spot, max 85 chars, Roman script NO Devanagari) combining one REAL YouTube Search query + curiosity hook',
    '- hookBanner: 3 to 5 word top hook badge in ALL CAPS (e.g. "HIS SECRET MILLION DOLLAR RULE")',
    '- caption: engaging 2-sentence Hinglish/English description naturally using 1-2 real search phrases + a short comment-driving question CTA',
    `- hashtags: pick 6 to 7 hashtags STRICTLY ONLY from the Verified Online Hashtag Pool provided below (NEVER invent random hashtags! Always include #Shorts and ${seoContext.requiredTagHint}).`,
    'Return ONLY valid JSON: {"startSec": number, "endSec": number, "clipTitle": string, "hookBanner": string, "caption": string, "hashtags": string[]}',
  ].join('\n');

  const seoBrief = [
    `Live YouTube Search Queries for this video: ${seoContext.searchQueries.slice(0, 8).join(' | ') || sourceTitle}`,
    seoContext.competitorHooks.length > 0 ? `Top Viral Competitor Shorts Hooks: ${seoContext.competitorHooks.slice(0, 5).join(' | ')}` : '',
    `Verified Online Hashtag Pool (CHOOSE ONLY FROM THESE): ${seoContext.verifiedHashtags.join(' ')}`,
  ].filter(Boolean).join('\n');

  const resp = await llmService.callLLM({
    role: 'research',
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Video Title: ${sourceTitle}\nChannel: ${channelTitle || 'Unknown'}\nNiche: ${niche}\n${seoBrief}\n\nTranscript:\n${compactSegments.slice(0, 18000)}`,
      },
    ],
    max_tokens: 900,
    temperature: 0.3,
  });

  const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
  const m = raw.match(/\{[\s\S]*\}/);
  let plan = {
    startSec: 15,
    endSec: 60,
    clipTitle: youtubeSeo.optimizeShortsTitle(sourceTitle || 'Must Watch Clip', channelTitle),
    hookBanner: 'KEY TAKEAWAY',
    caption: `${seoContext.searchQueries[0] || sourceTitle || 'Trending insight'}\n\nWhat do you think? Comment below!`,
    hashtags: youtubeSeo.mergeGroundedHashtags([], seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint),
    seoTags: seoContext.seoTags,
    searchQueries: seoContext.searchQueries.slice(0, 8),
    seoSources: seoContext.sourcesUsed,
  };

  if (m) {
    try {
      const parsed = JSON.parse(m[0]);
      const startSec = Math.max(0, Number(parsed.startSec || 0));
      let endSec = Number(parsed.endSec || startSec + 45);
      if (endSec - startSec < 22) endSec = startSec + 40;
      if (endSec - startSec > 56) endSec = startSec + 52;
      const hashtags = youtubeSeo.mergeGroundedHashtags(parsed.hashtags, seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint);
      plan = {
        startSec: Number(startSec.toFixed(1)),
        endSec: Number(endSec.toFixed(1)),
        clipTitle: youtubeSeo.optimizeShortsTitle(parsed.clipTitle || sourceTitle || 'Trending Insight', channelTitle),
        hookBanner: String(parsed.hookBanner || 'WATCH THIS').slice(0, 42),
        caption: String(parsed.caption || `${sourceTitle}\n\nWhat do you think? Comment below!`).slice(0, 1500),
        hashtags,
        seoTags: seoContext.seoTags,
        searchQueries: seoContext.searchQueries.slice(0, 8),
        seoSources: seoContext.sourcesUsed,
      };
    } catch (e) {
      console.warn('[clipService] plan JSON parse warn:', e.message);
    }
  }

  // Generate clean, non-overlapping Roman-script Hinglish/English subtitle lines pinned strictly to original speech bounds
  const syncedSubs = await buildRomanSubtitlesForWindow(normSegments, plan.startSec, plan.endSec);
  if (syncedSubs.length > 0) {
    plan.subtitles = syncedSubs;
  }

  return plan;
}

function buildFallbackClipPlans(normSegments, sourceTitle, niche, maxClips) {
  const last = normSegments[normSegments.length - 1];
  const duration = last ? last.startSec + last.durationSec : 0;
  if (duration < 25) return [];

  const desired = Math.max(1, Math.min(maxClips, Math.floor(duration / 150)));
  const spacing = duration / (desired + 1);
  const clipLen = Math.min(50, Math.max(28, spacing * 0.62));
  const plans = [];

  for (let i = 0; i < desired; i += 1) {
    let start = spacing * (i + 1) - clipLen / 2;
    if (duration > 180) start = Math.max(30, start);
    start = Math.max(0, Math.min(Math.max(0, duration - clipLen - 1), start));
    const end = Math.min(duration - 0.5, start + clipLen);
    if (end - start < 22) continue;
    const snippet = normSegments
      .filter((s) => s.startSec >= start && s.startSec <= end)
      .slice(0, 4)
      .map((s) => s.text)
      .join(' ')
      .trim()
      .slice(0, 220);
    plans.push({
      startSec: Number(start.toFixed(1)),
      endSec: Number(end.toFixed(1)),
      clipTitle: `${String(sourceTitle || 'Trending Clip').slice(0, 70)} — Part ${i + 1}`,
      hookBanner: 'MUST WATCH',
      caption: snippet
        ? `"${snippet}..."\n\nWatch till the end and share your take in the comments!`
        : `${sourceTitle || 'Podcast / Gameplay highlight'}\n\nWhat do you think? Drop your thoughts below!`,
      hashtags: normalizeHashtags(['#Shorts', '#Podcast', '#Clips']),
      niche,
    });
  }

  return plans;
}

/**
 * Picks multiple non-overlapping clips from one transcript. The model decides
 * how many strong moments a video has (up to maxClips), so short videos produce
 * fewer clips and long videos can produce the full batch.
 */
async function planMultipleClipSegmentsWithLLM({ userId = '', sourceTitle, channelTitle = '', niche, sourceTags = [], segments = [], maxClips = 5 }) {
  const normSegments = normalizeTranscriptSegments(segments);
  const last = normSegments[normSegments.length - 1];
  const duration = last ? last.startSec + last.durationSec : 0;
  if (normSegments.length === 0 || duration < 20) return [];

  const learnedWinningTags = await getLearnedWinningTags(userId);
  const seoContext = await youtubeSeo.buildVideoSeoContext({
    sourceTitle,
    channelTitle,
    niche,
    sourceTags,
    learnedWinningTags,
    timeoutMs: 5500,
  });

  // Build evenly-spaced timeline buckets covering 100% of long 1-4 hr podcasts/streams
  const bucketSec = duration > 5400 ? 18 : (duration > 1800 ? 10 : 4.5);
  const blocks = [];
  let cur = null;
  for (const s of normSegments) {
    if (!cur || (s.startSec - cur.startSec) >= bucketSec) {
      if (cur) blocks.push(cur);
      cur = { startSec: s.startSec, text: s.text };
    } else {
      cur.text += ' ' + s.text;
    }
  }
  if (cur) blocks.push(cur);

  const maxBuckets = 260;
  const step = blocks.length > maxBuckets ? Math.ceil(blocks.length / maxBuckets) : 1;
  const sampled = blocks.filter((_, idx) => idx % step === 0);
  const compactSegments = sampled
    .map((s) => `[${s.startSec.toFixed(1)}s] ${String(s.text || '').slice(0, 120)}`)
    .join('\n');
  const safeMax = Math.max(1, Math.min(6, Number(maxClips) || 5));
  const isGaming = String(niche || '').toLowerCase().includes('gaming');

  const systemPrompt = [
    'You are an expert viral YouTube Shorts editor & YouTube SEO strategist specializing in Hindi Podcasts, Indian Gaming Streams, and Indian Standup Comedy / Reacts.',
    `From the transcript, choose up to ${safeMax} NON-OVERLAPPING highlight clips spread across the full video.`,
    'Choose as many strong, self-contained moments as the video genuinely supports (2 to ' + safeMax + ' on podcasts/streams > 10 minutes; 1 on 2-5 minute clips).',
    'Each clip must be 32-55 seconds long, with a punchy opening hook, complete thought/story, and satisfying payoff.',
    'If the transcript is Hindi/Devanagari or Hinglish, write hookBanner and clipTitle in crisp readable English or Hinglish (Roman script, NO Devanagari).',
    'Never choose the 0s-45s intro greeting when the video is longer than 3 minutes.',
    'Clips must not overlap and must be ordered from earliest to latest in the source video.',
    'For each clip craft:',
    '- clipTitle (45-70 chars sweet spot, max 85 chars): include one REAL YouTube search keyword/phrase from the list below + an irresistible curiosity hook',
    '- hookBanner (3-5 words, ALL CAPS)',
    '- caption: 2 engaging Hinglish/English sentences weaving real viewer search phrases + a comment-driving question CTA',
    `- hashtags: pick 6-7 tags STRICTLY ONLY from the Verified Online Hashtag Pool below (NEVER invent random hashtags! Always include #Shorts and ${seoContext.requiredTagHint}).`,
    'Return ONLY a valid JSON array: [{"startSec":number,"endSec":number,"clipTitle":string,"hookBanner":string,"caption":string,"hashtags":string[]}]',
  ].join('\n');

  const seoBrief = [
    `Live YouTube Search Queries for this video: ${seoContext.searchQueries.slice(0, 8).join(' | ') || sourceTitle}`,
    seoContext.competitorHooks.length > 0 ? `Top Viral Competitor Shorts Hooks: ${seoContext.competitorHooks.slice(0, 5).join(' | ')}` : '',
    `Verified Online Hashtag Pool (CHOOSE ONLY FROM THESE): ${seoContext.verifiedHashtags.join(' ')}`,
  ].filter(Boolean).join('\n');

  let parsed = [];
  try {
    const resp = await llmService.callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Video Title: ${sourceTitle}\nChannel: ${channelTitle || 'Unknown'}\nNiche: ${niche}\nVideo duration: ${Math.round(duration)}s\n${seoBrief}\n\nTranscript:\n${compactSegments.slice(0, 28000)}`,
        },
      ],
      max_tokens: 1800,
      temperature: 0.3,
    });
    const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
    const m = raw.match(/\[[\s\S]*\]/);
    if (m) {
      const arr = JSON.parse(m[0]);
      if (Array.isArray(arr)) parsed = arr;
    }
  } catch (err) {
    console.warn('[clipService] multi-clip plan warn:', err.message);
  }

  const accepted = [];
  const sorted = parsed
    .map((p) => ({
      startSec: Number(p?.startSec),
      endSec: Number(p?.endSec),
      clipTitle: String(p?.clipTitle || '').trim(),
      hookBanner: String(p?.hookBanner || '').trim(),
      caption: String(p?.caption || '').trim(),
      hashtags: Array.isArray(p?.hashtags) ? p.hashtags : [],
    }))
    .filter((p) => Number.isFinite(p.startSec) && Number.isFinite(p.endSec))
    .sort((a, b) => a.startSec - b.startSec);

  for (const p of sorted) {
    let start = Math.max(0, Math.min(duration - 20, p.startSec));
    let end = Math.max(start + 20, Math.min(duration, p.endSec));
    if (end - start < 22) end = Math.min(duration, start + 40);
    if (end - start > 56) end = start + 52;
    if (end <= start + 12) continue;
    if (duration > 180 && start < 30) {
      start = 30;
      end = Math.min(duration, start + Math.max(30, end - p.startSec));
    }
    if (accepted.some((q) => start < q.endSec + 1 && end > q.startSec - 1)) continue;

    const hashtags = youtubeSeo.mergeGroundedHashtags(p.hashtags, seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint);
    accepted.push({
      startSec: Number(start.toFixed(1)),
      endSec: Number(end.toFixed(1)),
      clipTitle: youtubeSeo.optimizeShortsTitle(p.clipTitle || `${String(sourceTitle || 'Trending Clip').slice(0, 70)} — Clip ${accepted.length + 1}`, channelTitle),
      hookBanner: (p.hookBanner || 'WATCH THIS').slice(0, 50),
      caption: (p.caption || `${sourceTitle || 'Podcast & gameplay highlight'}\n\nWatch till the end — what do you think?`).slice(0, 1500),
      hashtags,
      seoTags: seoContext.seoTags,
      searchQueries: seoContext.searchQueries.slice(0, 8),
      seoSources: seoContext.sourcesUsed,
      niche,
    });
    if (accepted.length >= safeMax) break;
  }

  if (accepted.length > 0) return accepted;
  const fallback = buildFallbackClipPlans(normSegments, sourceTitle, niche, safeMax);
  return fallback.map((fb) => ({
    ...fb,
    clipTitle: youtubeSeo.optimizeShortsTitle(fb.clipTitle, channelTitle),
    hashtags: youtubeSeo.mergeGroundedHashtags(fb.hashtags, seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint),
    seoTags: seoContext.seoTags,
    searchQueries: seoContext.searchQueries.slice(0, 8),
    seoSources: seoContext.sourcesUsed,
  }));
}

function sanitizeFacecamBox(rawBox, rawCorner = '') {
  if (!Array.isArray(rawBox) || rawBox.length !== 4) return { hasFacecam: false };
  let [ymin, xmin, ymax, xmax] = rawBox.map(Number);
  if ([ymin, xmin, ymax, xmax].some((n) => !Number.isFinite(n))) return { hasFacecam: false };

  // Normalize if model returned 0..1 floats or 0..100 percentages
  if (Math.max(ymin, xmin, ymax, xmax) <= 1.05) {
    ymin *= 1000; xmin *= 1000; ymax *= 1000; xmax *= 1000;
  } else if (Math.max(ymin, xmin, ymax, xmax) <= 100 && xmax <= 100 && ymax <= 100) {
    ymin *= 10; xmin *= 10; ymax *= 10; xmax *= 10;
  }

  const xPct = Math.max(0, Math.min(90, xmin / 10));
  const yPct = Math.max(0, Math.min(90, ymin / 10));
  const x2Pct = Math.max(xPct, Math.min(100, xmax / 10));
  const y2Pct = Math.max(yPct, Math.min(100, ymax / 10));
  const wPct = x2Pct - xPct;
  const hPct = y2Pct - yPct;

  // Real corner PiP webcams are compact corner overlays (8–40% width, 10–44% height, <=16.5% area).
  // Reject huge boxes (full-screen speaker, 50/50 split) or tiny HUD icons.
  if (wPct < 8 || hPct < 10 || wPct > 40 || hPct > 44 || (wPct * hPct) > 1650) {
    return { hasFacecam: false };
  }

  // Must be anchored near one of the four edges/corners, never dead-center.
  const nearLeft = xPct <= 24;
  const nearRight = x2Pct >= 76;
  const nearTop = yPct <= 26;
  const nearBottom = y2Pct >= 74;
  if (!(nearLeft || nearRight) || !(nearTop || nearBottom)) {
    return { hasFacecam: false };
  }

  const centerX = xPct + wPct / 2;
  const centerY = yPct + hPct / 2;
  const inferredCorner = centerX >= 50
    ? (centerY >= 50 ? 'bottom-right' : 'top-right')
    : (centerY >= 50 ? 'bottom-left' : 'top-left');

  return {
    hasFacecam: true,
    xPct: Number(xPct.toFixed(2)),
    yPct: Number(yPct.toFixed(2)),
    wPct: Number(Math.min(wPct, 100 - xPct).toFixed(2)),
    hPct: Number(Math.min(hPct, 100 - yPct).toFixed(2)),
    corner: ['top-right', 'top-left', 'bottom-right', 'bottom-left'].includes(rawCorner)
      ? rawCorner
      : inferredCorner,
  };
}

function medianNum(values = []) {
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stabilizeLayoutTimeline(rawSegments = []) {
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) return [];
  const segs = rawSegments.map((s) => ({ ...s }));

  // Absorb tiny (< 2.0s) transient layout flips flanked by identical corner layouts
  for (let i = 1; i < segs.length - 1; i += 1) {
    const dur = Number(segs[i].endSec || 0) - Number(segs[i].startSec || 0);
    if (dur < 2.0 && segs[i - 1].hasFacecam === segs[i + 1].hasFacecam) {
      if (!segs[i - 1].hasFacecam || segs[i - 1].corner === segs[i + 1].corner) {
        segs[i] = { ...segs[i - 1], startSec: segs[i].startSec, endSec: segs[i].endSec, index: segs[i].index };
      }
    }
  }

  // Lock matching corner webcam detections to their median box so the facecam
  // box never jitters or shifts between consecutive cuts of the same stream.
  const clusters = [];
  for (const seg of segs) {
    if (!seg.hasFacecam) continue;
    const cx = seg.xPct + seg.wPct / 2;
    const cy = seg.yPct + seg.hPct / 2;
    let match = clusters.find((c) => c.corner === seg.corner && Math.abs(c.cx - cx) <= 12 && Math.abs(c.cy - cy) <= 12);
    if (!match) {
      match = { corner: seg.corner, cx, cy, items: [] };
      clusters.push(match);
    }
    match.items.push(seg);
  }
  for (const cluster of clusters) {
    const xPct = Number(medianNum(cluster.items.map((x) => x.xPct)).toFixed(2));
    const yPct = Number(medianNum(cluster.items.map((x) => x.yPct)).toFixed(2));
    const wPct = Number(medianNum(cluster.items.map((x) => x.wPct)).toFixed(2));
    const hPct = Number(medianNum(cluster.items.map((x) => x.hPct)).toFixed(2));
    for (const item of cluster.items) {
      item.xPct = xPct;
      item.yPct = yPct;
      item.wPct = Math.min(wPct, 100 - xPct);
      item.hPct = Math.min(hPct, 100 - yPct);
    }
  }

  // Merge adjacent segments that resolve to the exact same layout
  const merged = [];
  for (const seg of segs) {
    const prev = merged[merged.length - 1];
    const sameLayout = prev
      && prev.hasFacecam === seg.hasFacecam
      && (!seg.hasFacecam || (
        prev.corner === seg.corner
        && Math.abs(prev.xPct - seg.xPct) < 0.5
        && Math.abs(prev.yPct - seg.yPct) < 0.5
        && Math.abs(prev.wPct - seg.wPct) < 0.5
        && Math.abs(prev.hPct - seg.hPct) < 0.5
      ));
    if (sameLayout) {
      prev.endSec = seg.endSec;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Inspects a single frame of the downloaded source video using Vision LLM to detect
 * whether a creator webcam/facecam overlay box exists and where to crop gameplay cleanly.
 */
async function detectFacecamLayoutWithVision(imageDataUrl) {
  if (!imageDataUrl) return { hasFacecam: false };
  try {
    const prompt = [
      'Inspect this 16:9 video frame.',
      'Is there a separate creator webcam / facecam picture-in-picture overlay box (a compact rectangular camera box showing a person speaking/reacting, anchored in one of the 4 corners over gameplay/screen content)?',
      'IMPORTANT: Return hasFacecam: false if the person is full-screen, half-screen, an in-game character/cutscene, or if there is no distinct corner PiP webcam box.',
      'If YES, return ONLY valid JSON using a 0..1000 normalized bounding box [ymin, xmin, ymax, xmax] tightly around ONLY the webcam/facecam rectangle (exclude game minimaps, HUD text, and overlays outside the webcam box):',
      '{"hasFacecam": true, "box_1000": [ymin, xmin, ymax, xmax], "corner": "top-right"|"top-left"|"bottom-right"|"bottom-left"}',
      'Example: if the webcam box is in the bottom-right from 76% to 98% horizontally and 68% to 97% vertically, return {"hasFacecam": true, "box_1000": [680, 760, 970, 980], "corner": "bottom-right"}.',
      'If NO separate corner webcam overlay exists, return ONLY:',
      '{"hasFacecam": false}',
    ].join('\n');

    const resp = await llmService.callLLMWithVision({
      imageUrls: [imageDataUrl],
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 250,
      temperature: 0.1,
    });

    const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { hasFacecam: false };
    const parsed = JSON.parse(m[0]);
    if (!parsed.hasFacecam) return { hasFacecam: false };
    return sanitizeFacecamBox(parsed.box_1000, parsed.corner);
  } catch (err) {
    console.warn('[clipService] detectFacecamLayoutWithVision warn:', err.message);
    return { hasFacecam: false };
  }
}

/**
 * Inspects multiple scene-sampled frames in one Vision call to build a time-aligned
 * layout timeline so facecam shifts, full-screen cuts, or compilation switches never
 * crop random background regions or zoom into the wrong area.
 */
async function detectFacecamTimelineWithVision(frames = []) {
  const valid = (Array.isArray(frames) ? frames : []).filter((f) => f && f.imageDataUrl).slice(0, 8);
  if (valid.length === 0) return [];
  if (valid.length === 1) {
    const single = await detectFacecamLayoutWithVision(valid[0].imageDataUrl);
    return stabilizeLayoutTimeline([{
      index: 0,
      startSec: Number(valid[0].startSec || 0),
      endSec: Number(valid[0].endSec || 45),
      ...single,
    }]);
  }

  try {
    const descLines = valid.map((f, idx) => `Frame ${idx}: ${Number(f.startSec || 0).toFixed(1)}s–${Number(f.endSec || 0).toFixed(1)}s`).join('\n');
    const prompt = [
      `Inspect these ${valid.length} sequential 16:9 frames from one video clip (ordered Frame 0 to Frame ${valid.length - 1}):`,
      descLines,
      '',
      'For EACH frame, decide whether there is a separate compact corner picture-in-picture creator webcam overlay box over gameplay/screen content.',
      'CRITICAL RULES:',
      '- Set "hasFacecam": false if the frame shows a full-screen person/facecam, cutscene, in-game character close-up, black transition, or pure gameplay without a distinct corner PiP webcam box.',
      '- Only set "hasFacecam": true when a distinct rectangular webcam overlay is anchored in one of the 4 corners (top-left, top-right, bottom-left, bottom-right).',
      '- Use 0..1000 normalized coordinates [ymin, xmin, ymax, xmax] tightly around ONLY the webcam rectangle (never include minimaps or game HUD).',
      '- If consecutive frames show the exact same corner webcam in the same spot, keep its coordinates consistent.',
      '',
      'Return ONLY valid JSON:',
      '{"segments":[{"index":0,"hasFacecam":true,"box_1000":[680,760,970,980],"corner":"bottom-right"},{"index":1,"hasFacecam":false}]}',
    ].join('\n');

    const resp = await llmService.callLLMWithVision({
      imageUrls: valid.map((f) => f.imageDataUrl),
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 750,
      temperature: 0.1,
    });

    const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('No JSON object in Vision timeline response');
    const parsed = JSON.parse(m[0]);
    const list = Array.isArray(parsed.segments) ? parsed.segments : [];
    const byIdx = new Map(list.map((s) => [Number(s.index), s]));

    const resolved = valid.map((f, idx) => {
      const item = byIdx.get(idx);
      const box = item && item.hasFacecam
        ? sanitizeFacecamBox(item.box_1000, item.corner)
        : { hasFacecam: false };
      return {
        index: idx,
        startSec: Number(f.startSec || 0),
        endSec: Number(f.endSec || 0),
        ...box,
      };
    });

    return stabilizeLayoutTimeline(resolved);
  } catch (err) {
    console.warn('[clipService] detectFacecamTimelineWithVision fallback to first frame:', err.message);
    const first = await detectFacecamLayoutWithVision(valid[0].imageDataUrl);
    return [{
      index: 0,
      startSec: Number(valid[0].startSec || 0),
      endSec: Number(valid[valid.length - 1].endSec || valid[0].endSec || 45),
      ...first,
    }];
  }
}

async function transcribeClipAudioWithGemini({ audioBase64, mimeType = 'audio/mp3', clipDur = 45, niche = 'general' }) {
  if (!audioBase64) return [];
  const geminiPool = require('./geminiPoolService');
  const dur = Math.max(5, Number(clipDur || 45));
  const prompt = [
    `Listen carefully to this ${dur.toFixed(1)}-second audio clip (niche: ${niche}).`,
    'Transcribe ALL spoken words verbatim with accurate startSec and endSec timestamps relative to 0.0s.',
    'STRICT RULES:',
    '1. If the speakers speak Hindi or Hinglish, write clean, natural Roman-script Hinglish (NO Devanagari script, NO translation to formal English — keep the exact spoken Hindi/Hinglish words in Roman script, e.g., "Aaj hum baat karenge ki yeh kaise hua").',
    '2. If they speak English, write crisp verbatim English.',
    '3. Split into short subtitle phrases of 3 to 6 words each (each ~1.0s to 2.8s long) so captions stay tightly synced to speech.',
    `4. Keep startSec >= 0 and endSec <= ${dur.toFixed(2)}.`,
    'Return ONLY a valid JSON array: [{"startSec": number, "endSec": number, "text": string}]',
  ].join('\n');

  const res = await geminiPool.callGeminiMultimodal({
    prompt,
    mediaParts: [{ mimeType, data: audioBase64 }],
    temperature: 0.1,
    max_tokens: 4096,
    jsonMode: true,
    timeoutMs: 45000,
  });

  const raw = typeof res === 'string' ? res : (res?.text || '');
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) return [];
  const parsed = JSON.parse(m[0]);
  if (!Array.isArray(parsed)) return [];
  const out = [];
  for (const item of parsed) {
    const startSec = Math.max(0, Number(item?.startSec ?? 0));
    const endSec = Math.min(dur, Number(item?.endSec ?? startSec + 1.5));
    const cleanText = toAsciiSubtitle(item?.text || '');
    if (!cleanText || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec + 0.15) continue;
    out.push(...splitSubtitleLineIntoChunks(cleanText, startSec, endSec));
  }
  return out;
}

async function handleWorkerWebhook(body = {}, webhookBaseUrl = '') {
  const { event, jobId, userId } = body;
  if (!jobId || !userId) throw new Error('jobId and userId are required');

  const existing = (await getClipJob(userId, jobId)) || { jobId, userId };

  if (event === 'detect_layout') {
    if (Array.isArray(body.frames) && body.frames.length > 0) {
      const segments = await detectFacecamTimelineWithVision(body.frames);
      const firstFacecam = segments.find((s) => s.hasFacecam) || { hasFacecam: false };
      return { ok: true, layout: firstFacecam, segments };
    }
    const layout = await detectFacecamLayoutWithVision(body.imageDataUrl);
    return { ok: true, layout, segments: [layout] };
  }

  if (event === 'prepare_subtitles') {
    let segments = Array.isArray(body.segments)
      ? body.segments.filter((s) => s && typeof s === 'object' && typeof s.text === 'string' && Number.isFinite(Number(s.startSec)))
      : [];
    if (segments.length === 0 && Array.isArray(existing.windowSegments) && existing.windowSegments.length > 0) {
      segments = existing.windowSegments;
    }
    if (segments.length === 0 && existing.videoId) {
      segments = await youtubeService.fetchTimestampedTranscript(existing.videoId, { attempts: 1, timeoutMs: 7000 });
    }
    const norm = normalizeTranscriptSegments(segments);
    const startSec = Number(body.clipStartSec ?? existing.clipStartSec ?? 0);
    const endSec = Number(body.clipEndSec ?? existing.clipEndSec ?? startSec + 45);
    const subtitles = await buildRomanSubtitlesForWindow(norm, startSec, endSec);
    return { ok: true, subtitles, segments: norm };
  }

  if (event === 'transcribe_clip') {
    const subtitles = await transcribeClipAudioWithGemini({
      audioBase64: body.audioBase64,
      mimeType: body.mimeType || 'audio/mp3',
      clipDur: Number(body.clipDur || 45),
      niche: existing.niche || body.niche || 'general',
    }).catch((err) => {
      console.warn('[clipService] transcribe_clip warn:', err.message);
      return [];
    });
    return { ok: true, subtitles };
  }

  if (event === 'plan_segment') {
    let segments = Array.isArray(body.segments)
      ? body.segments.filter((s) => s && typeof s === 'object' && typeof s.text === 'string' && Number.isFinite(Number(s.startSec)))
      : [];
    if (segments.length === 0 && existing.videoId) {
      segments = await youtubeService.fetchTimestampedTranscript(existing.videoId, { attempts: 1, timeoutMs: 7000 });
    }
    const cleanSourceTitle = String(
      (body.sourceTitle && body.sourceTitle !== 'YouTube Video' ? body.sourceTitle : '')
      || existing.sourceTitle
      || 'YouTube Highlight'
    ).trim();
    const fallbackPlan = {
      startSec: 20,
      endSec: 65,
      clipTitle: cleanSourceTitle.slice(0, 85),
      hookBanner: 'WATCH THIS',
      caption: `${cleanSourceTitle}\n\nWhat do you think?`,
      hashtags: ['#Shorts', '#Trending'],
    };
    let plan = fallbackPlan;
    let extraPlans = [];
    const requestedMaxClips = Math.max(1, Math.min(5, Number(existing.requestedMaxClips || body.maxClips || 1)));
    const allowFanout = requestedMaxClips > 1 && Number(existing.clipIndex || 0) === 0 && segments.length >= 12;

    if (segments.length > 0 && allowFanout) {
      const multi = await Promise.race([
        planMultipleClipSegmentsWithLLM({
          userId,
          sourceTitle: cleanSourceTitle,
          channelTitle: existing.channelTitle || '',
          niche: existing.niche || 'general',
          sourceTags: existing.sourceTags || [],
          segments,
          maxClips: requestedMaxClips,
        }),
        new Promise((resolve) => setTimeout(() => resolve(
          buildFallbackClipPlans(normalizeTranscriptSegments(segments), cleanSourceTitle, existing.niche || 'general', requestedMaxClips)
        ), 32000)),
      ]);
      if (Array.isArray(multi) && multi.length > 0) {
        plan = multi[0];
        extraPlans = multi.slice(1);
      }
    } else if (segments.length > 0) {
      plan = await Promise.race([
        planClipSegmentWithLLM({
          userId,
          sourceTitle: cleanSourceTitle,
          channelTitle: existing.channelTitle || '',
          niche: existing.niche || 'general',
          sourceTags: existing.sourceTags || [],
          segments,
        }),
        new Promise((resolve) => setTimeout(() => resolve(
          buildFallbackClipPlans(normalizeTranscriptSegments(segments), cleanSourceTitle, existing.niche || 'general', 1)[0] || fallbackPlan
        ), 28000)),
      ]);
    }

    const totalClipCount = 1 + extraPlans.length;
    await saveClipJob({
      ...existing,
      sourceTitle: cleanSourceTitle,
      clipCount: Math.max(Number(existing.clipCount || 1), totalClipCount),
      clipStartSec: plan.startSec,
      clipEndSec: plan.endSec,
      clipTitle: plan.clipTitle,
      hookBanner: plan.hookBanner,
      caption: plan.caption,
      hashtags: plan.hashtags,
      seoTags: Array.isArray(plan.seoTags) ? plan.seoTags : (existing.seoTags || []),
      searchQueries: Array.isArray(plan.searchQueries) ? plan.searchQueries : (existing.searchQueries || []),
      seoSources: Array.isArray(plan.seoSources) ? plan.seoSources : (existing.seoSources || []),
      progress: { phase: 2, label: `Segment selected (${plan.startSec}s - ${plan.endSec}s)`, done: 2, total: 5 },
    });

    // Spawn sibling clip jobs for additional highlights discovered in the worker transcript!
    if (extraPlans.length > 0 && webhookBaseUrl) {
      const normSegs = normalizeTranscriptSegments(segments);
      const spawnedIds = [existing.jobId];
      for (let idx = 0; idx < extraPlans.length; idx += 1) {
        const ep = extraPlans[idx];
        const segWindow = normSegs.filter(
          (s) => (s.startSec + (s.durationSec || 2)) > ep.startSec && s.startSec < ep.endSec
        );
        try {
          const sibling = await createPlannedClipJob(userId, {
            sourceUrl: existing.sourceUrl,
            videoId: existing.videoId,
            sourceVideoId: existing.sourceVideoId || existing.videoId,
            sourceTitle: cleanSourceTitle,
            niche: existing.niche || 'general',
            runId: existing.runId || null,
            batchId: existing.batchId || null,
            clipIndex: idx + 1,
            clipCount: totalClipCount,
            segment: ep,
            windowSegments: segWindow,
            privacyStatus: existing.privacyStatus || 'public',
          }, webhookBaseUrl);
          if (sibling?.jobId) spawnedIds.push(sibling.jobId);
        } catch (spawnErr) {
          console.warn('[clipService] sibling multi-clip spawn warn:', spawnErr.message);
        }
      }
      if (db && existing.videoId && spawnedIds.length > 1) {
        await db.collection('users').doc(userId).collection('studioVideos').doc(existing.videoId).set({
          clipCount: spawnedIds.length,
          clipJobIds: spawnedIds,
          updatedAt: new Date().toISOString(),
        }, { merge: true }).catch(() => {});
      }
    }
    return { ok: true, plan, segments };
  }

  if (event === 'upload_youtube') {
    const clipVideoUrl = body.clipVideoUrl;
    if (!clipVideoUrl) throw new Error('clipVideoUrl is required for upload_youtube');

    const conn = await youtubeUpload.getConnectionStatus(userId);
    if (!conn.connected) {
      return { ok: true, skipped: true, reason: 'YouTube channel not connected' };
    }

    const vidRes = await fetchWithTimeout(clipVideoUrl, {}, 25000);
    if (!vidRes.ok) throw new Error(`Failed to fetch rendered clip for upload (${vidRes.status})`);
    const videoBuffer = Buffer.from(await vidRes.arrayBuffer());

    const fullDescription = youtubeSeo.buildYoutubeDescription({
      caption: existing.caption || '',
      hashtags: existing.hashtags,
      channelTitle: existing.channelTitle || '',
      sourceUrl: existing.sourceUrl || '',
    });
    const uploadTags = Array.isArray(existing.seoTags) && existing.seoTags.length > 0
      ? existing.seoTags
      : [...(Array.isArray(existing.hashtags) ? existing.hashtags : ['Shorts']), ...(Array.isArray(existing.searchQueries) ? existing.searchQueries : [])];

    let uploadResult;
    try {
      uploadResult = await youtubeUpload.uploadShortToYouTube({
        userId,
        videoBuffer,
        title: youtubeSeo.optimizeShortsTitle(body.clipTitle || existing.clipTitle || existing.sourceTitle, existing.channelTitle || ''),
        description: fullDescription,
        tags: uploadTags,
        niche: existing.niche || 'general',
        privacyStatus: existing.privacyStatus || 'public',
        publishAt: existing.scheduledPublishAt || null,
      });
    } catch (uploadErr) {
      const isLimit = uploadErr?.code === 'YOUTUBE_UPLOAD_LIMIT'
        || uploadErr?.code === 'YOUTUBE_QUOTA_EXCEEDED'
        || /uploadLimitExceeded|exceeded the number of videos|quotaExceeded/i.test(String(uploadErr?.message || ''));
      if (isLimit) {
        // Preserve the rendered MP4 in the Studio ready queue instead of discarding it on 24h limit
        await saveClipJob({
          ...existing,
          deferUpload: true,
          status: 'rendered',
          clipVideoUrl,
          error: null,
          renderedAt: new Date().toISOString(),
          progress: {
            phase: 5,
            label: 'Rendered & saved — paused for YouTube 24h upload limit',
            done: 5,
            total: 5,
          },
        });
        return { ok: true, deferredForLimit: true, reason: uploadErr.message };
      }
      throw uploadErr;
    }

    await saveClipJob({
      ...existing,
      youtubeVideoId: uploadResult.youtubeVideoId,
      youtubeUrl: uploadResult.youtubeUrl,
      privacyStatus: uploadResult.privacyStatus,
      scheduledPublishAt: uploadResult.scheduledPublishAt || existing.scheduledPublishAt || null,
    });

    return { ok: true, ...uploadResult };
  }

  if (event === 'progress') {
    await saveClipJob({
      ...existing,
      status: body.status || 'running',
      progress: {
        phase: Number(body.phase || 1),
        label: body.stepMessage || 'Processing...',
        done: Number(body.phase || 1),
        total: 5,
      },
    });
    return { ok: true };
  }

  if (event === 'done') {
    const renderedOnly = Boolean(existing.deferUpload) && !body.youtubeVideoId && !existing.youtubeVideoId;
    await saveClipJob({
      ...existing,
      status: renderedOnly ? 'rendered' : 'done',
      clipVideoUrl: body.clipVideoUrl || existing.clipVideoUrl || null,
      posterUrl: body.posterUrl || existing.posterUrl || null,
      sizeBytes: body.sizeBytes || null,
      storageProvider: body.storageProvider || null,
      youtubeVideoId: body.youtubeVideoId || existing.youtubeVideoId || null,
      youtubeUrl: body.youtubeUrl || existing.youtubeUrl || null,
      renderedAt: renderedOnly ? new Date().toISOString() : existing.renderedAt,
      finishedAt: renderedOnly ? null : new Date().toISOString(),
      progress: renderedOnly
        ? { phase: 5, label: 'Clip rendered — ready for Studio upload', done: 5, total: 5 }
        : { phase: 5, label: 'Clip ready & published!', done: 5, total: 5 },
    });
    if (renderedOnly && db && userId) {
      await db.collection('studioLoops').doc(userId).set({
        nextActionAt: Date.now(),
        updatedAt: new Date().toISOString(),
      }, { merge: true }).catch(() => {});
    }
    return { ok: true };
  }

  if (event === 'error') {
    const errMsg = body.error || 'Clip worker failed';
    await saveClipJob({
      ...existing,
      status: 'error',
      error: errMsg,
      finishedAt: new Date().toISOString(),
      progress: { phase: 0, label: `Failed: ${errMsg}`, done: 0, total: 5 },
    });
    if (db && userId && /not a bot|sign in to confirm|Refresh YT_COOKIES_B64|YT_COOKIES_B64|cookies are no longer valid|cookies.*(expired|rotated)|login required|use --cookies/i.test(errMsg)) {
      await db.collection('studioLoops').doc(userId).set({
        cookiesExpired: true,
        cookiesExpiredAt: new Date().toISOString(),
        status: 'uploading',
        step: 'uploading',
        stepLabel: 'YouTube cookies expired — clip making paused · upload loop continuing',
        lastError: errMsg,
        nextActionAt: Date.now() + 15 * 1000,
        nextActionLabel: 'Clip making paused · checking upload queue',
        updatedAt: new Date().toISOString(),
      }, { merge: true }).catch(() => {});
    }
    return { ok: true };
  }

  return { ok: true };
}

async function saveUserClipSettings(userId, updates = {}) {
  if (!db || !userId) throw new Error('Database not initialized');
  const current = await youtubeTrending.getUserClipSettings(userId);
  const next = {
    dailyCount: updates.dailyCount !== undefined ? Math.min(10, Math.max(1, Number(updates.dailyCount))) : current.dailyCount,
    regionCode: updates.regionCode ? String(updates.regionCode).toUpperCase().slice(0, 2) : current.regionCode,
    publishMode: ['scheduled', 'immediate', 'private_draft'].includes(updates.publishMode)
      ? updates.publishMode
      : (current.publishMode || 'scheduled'),
    scheduleStartHourIst: updates.scheduleStartHourIst !== undefined
      ? Math.min(22, Math.max(0, Number(updates.scheduleStartHourIst)))
      : (current.scheduleStartHourIst ?? 9),
    scheduleGapHours: updates.scheduleGapHours !== undefined
      ? Math.min(6, Math.max(1, Number(updates.scheduleGapHours)))
      : (current.scheduleGapHours ?? 2),
    privacyStatus: ['public', 'unlisted', 'private'].includes(updates.privacyStatus) ? updates.privacyStatus : current.privacyStatus,
    useBragOverlay: updates.useBragOverlay !== undefined ? Boolean(updates.useBragOverlay) : current.useBragOverlay,
    autoOptimizeNiches: updates.autoOptimizeNiches !== undefined ? Boolean(updates.autoOptimizeNiches) : current.autoOptimizeNiches,
    nicheWeights: updates.nicheWeights || current.nicheWeights,
    updatedAt: new Date().toISOString(),
  };
  await db.collection('users').doc(userId).collection('clipSettings').doc('config').set(next, { merge: true });
  return next;
}

async function getClipSummaryForHQ(userId) {
  const [jobs, ytConn, settings] = await Promise.all([
    listClipJobs(userId, 20).catch(() => []),
    youtubeUpload.getConnectionStatus(userId).catch(() => ({ connected: false })),
    youtubeTrending.getUserClipSettings(userId).catch(() => ({ dailyCount: 6, publishMode: 'scheduled', scheduleStartHourIst: 9, scheduleGapHours: 2 })),
  ]);
  const totalViews = jobs.reduce((acc, j) => acc + Number(j.audit?.views || 0), 0);
  const totalLikes = jobs.reduce((acc, j) => acc + Number(j.audit?.likes || 0), 0);
  const totalComments = jobs.reduce((acc, j) => acc + Number(j.audit?.comments || 0), 0);
  const nowMs = Date.now();
  const scheduledUpcoming = jobs.filter((j) => j.scheduledPublishAt && new Date(j.scheduledPublishAt).getTime() > nowMs);
  return {
    count: jobs.length,
    completed: jobs.filter((j) => ['done', 'uploaded'].includes(j.status)).length,
    ready: jobs.filter((j) => j.status === 'rendered' && j.clipVideoUrl && !j.youtubeVideoId).length,
    running: jobs.filter((j) => ['running', 'queued', 'rendering'].includes(j.status)).length,
    scheduledCount: scheduledUpcoming.length,
    totalViews,
    totalLikes,
    totalComments,
    youtubeConnected: ytConn.connected,
    channelTitle: ytConn.channelTitle || null,
    channelThumbnailUrl: ytConn.thumbnailUrl || null,
    subscriberCount: ytConn.subscriberCount || 0,
    dailyCount: settings.dailyCount || 6,
    publishMode: settings.publishMode || 'scheduled',
    scheduleStartHourIst: settings.scheduleStartHourIst ?? 9,
    scheduleGapHours: settings.scheduleGapHours ?? 2,
    items: jobs.slice(0, 3).map((j) => ({
      jobId: j.jobId,
      title: j.clipTitle || j.sourceTitle || j.videoId,
      niche: j.niche,
      status: j.status,
      scheduleSlotLabel: j.scheduleSlotLabel || null,
      views: j.audit?.views || 0,
      youtubeUrl: j.youtubeUrl || null,
    })),
  };
}

async function retryClipJob(userId, jobId, baseUrl = '') {
  const job = await getClipJob(userId, jobId);
  if (!job) throw new Error('Clip job not found');
  const ageMs = job.startedAt ? Date.now() - new Date(job.startedAt).getTime() : Infinity;
  const isStuck = ['queued', 'running', 'rendering'].includes(job.status) && ageMs > 45 * 60 * 1000;
  if (job.status !== 'error' && !isStuck) {
    throw new Error('Only failed or stuck clip jobs can be retried');
  }
  const updated = {
    ...job,
    status: 'queued',
    error: null,
    finishedAt: null,
    youtubeVideoId: null,
    youtubeUrl: null,
    clipVideoUrl: null,
    renderedAt: null,
    deferUpload: false,
    progress: { phase: 0, label: 'Requeued — dispatching 16GB runner...', done: 0, total: 5 },
    startedAt: new Date().toISOString(),
    retryCount: Number(job.retryCount || 0) + 1,
  };
  await saveClipJob(updated);
  const vid = job.videoId || job.sourceVideoId;
  if (db && vid) {
    await db.collection('users').doc(userId).collection('studioVideos').doc(vid).set({
      status: 'clips_ready',
      error: null,
      updatedAt: new Date().toISOString(),
    }, { merge: true }).catch(() => {});
  }
  if (baseUrl) {
    try {
      await dispatchClipWorkflow(updated, baseUrl);
    } catch (err) {
      await saveClipJob({
        ...updated,
        status: 'error',
        error: `Dispatch failed: ${err.message}`,
        progress: { phase: 0, label: `Dispatch failed: ${err.message}`, done: 0, total: 5 },
      });
      throw err;
    }
  }
  return updated;
}

async function refreshClipSeo(userId, jobId) {
  const job = await getClipJob(userId, jobId);
  if (!job) throw new Error('Clip job not found');

  const learnedWinningTags = await getLearnedWinningTags(userId);
  const seoContext = await youtubeSeo.buildVideoSeoContext({
    sourceTitle: job.sourceTitle || job.clipTitle || '',
    channelTitle: job.channelTitle || '',
    niche: job.niche || 'general',
    sourceTags: job.sourceTags || [],
    learnedWinningTags,
    timeoutMs: 6500,
  });

  const niche = job.niche || 'general';
  let nextTitle = youtubeSeo.optimizeShortsTitle(job.clipTitle || job.sourceTitle || 'Trending Short', job.channelTitle || '');
  let nextCaption = job.caption || `${nextTitle}\n\nWhat do you think? Comment below!`;
  let nextTags = youtubeSeo.mergeGroundedHashtags(job.hashtags || [], seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint);

  try {
    const prompt = [
      'You are an expert YouTube Shorts SEO copywriter for Indian audiences (Podcasts, Gaming, Standup Comedy).',
      'Rewrite the title and caption using the REAL live YouTube search queries below so real viewers find and click it, and pick hashtags STRICTLY ONLY from the Verified Online Hashtag Pool.',
      `RULES: Keep clipTitle 45-70 chars (max 85 chars, Roman script, no Devanagari, no #Shorts in title). Caption must have 2 punchy Hinglish/English sentences + a question CTA to boost comments. Hashtags MUST come only from the pool and always include #Shorts and ${seoContext.requiredTagHint}.`,
      'Return ONLY valid JSON: {"clipTitle":string,"caption":string,"hashtags":string[]}',
    ].join('\n');
    const resp = await withTimeout(
      llmService.callLLM({
        role: 'research',
        messages: [
          { role: 'system', content: prompt },
          {
            role: 'user',
            content: [
              `Channel: ${job.channelTitle || 'Unknown'}`,
              `Niche: ${niche}`,
              `Current Title: ${job.clipTitle || job.sourceTitle}`,
              `Source Video: ${job.sourceTitle}`,
              `Current Caption: ${job.caption || ''}`,
              `Live YouTube Search Queries: ${seoContext.searchQueries.join(' | ')}`,
              seoContext.competitorHooks.length > 0 ? `Viral Competitor Shorts Hooks: ${seoContext.competitorHooks.slice(0, 5).join(' | ')}` : '',
              `Verified Online Hashtag Pool: ${seoContext.verifiedHashtags.join(' ')}`,
            ].filter(Boolean).join('\n'),
          },
        ],
        max_tokens: 550,
        temperature: 0.25,
      }),
      18000,
      'refreshClipSeo LLM'
    );
    const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]);
      if (parsed.clipTitle) nextTitle = youtubeSeo.optimizeShortsTitle(parsed.clipTitle, job.channelTitle || '');
      if (parsed.caption) nextCaption = String(parsed.caption).trim().slice(0, 1500);
      nextTags = youtubeSeo.mergeGroundedHashtags(parsed.hashtags, seoContext.verifiedHashtags, niche, 7, seoContext.requiredTagHint);
    }
  } catch (err) {
    console.warn('[clipService] refreshClipSeo fallback:', err.message);
  }

  const updated = {
    ...job,
    clipTitle: nextTitle,
    caption: nextCaption,
    hashtags: nextTags,
    seoTags: seoContext.seoTags,
    searchQueries: seoContext.searchQueries.slice(0, 8),
    seoSources: seoContext.sourcesUsed,
  };
  await saveClipJob(updated);
  return updated;
}

async function refreshAllReadyClipsSeo(userId, { limit = 25 } = {}) {
  const jobs = await listClipJobs(userId, 120);
  const targets = jobs
    .filter((j) => !j.youtubeVideoId && j.status !== 'error')
    .slice(0, Math.max(1, Math.min(50, Number(limit) || 25)));
  const updated = [];
  const errors = [];
  for (const job of targets) {
    try {
      const next = await refreshClipSeo(userId, job.jobId);
      updated.push({
        jobId: next.jobId,
        clipTitle: next.clipTitle,
        hashtags: next.hashtags,
        seoTags: next.seoTags,
        searchQueries: next.searchQueries,
      });
    } catch (err) {
      errors.push({ jobId: job.jobId, error: err.message });
    }
  }
  return { checked: targets.length, updatedCount: updated.length, updated, errors };
}

module.exports = {
  startClipJob,
  createPlannedClipJob,
  uploadClipJob,
  refreshClipSeo,
  refreshAllReadyClipsSeo,
  runDailyDiscoveryAndClip,
  planClipSegmentWithLLM,
  planMultipleClipSegmentsWithLLM,
  detectFacecamLayoutWithVision,
  detectFacecamTimelineWithVision,
  sanitizeFacecamBox,
  stabilizeLayoutTimeline,
  handleWorkerWebhook,
  getClipJob,
  listClipJobs,
  saveUserClipSettings,
  getClipSummaryForHQ,
  retryClipJob,
  markClipJobStaleError,
  deleteClipJob,
  deleteErrorClipJobs,
  cleanupUploadedClipAssets,
};
