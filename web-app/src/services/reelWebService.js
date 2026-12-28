/**
 * Reel Knowledge Web Orchestrator Service
 * ---------------------------------------
 * Coordinates job creation, GitHub Actions ephemeral worker dispatch,
 * multimodal STT + Vision webhooks, Layer-4 direct MP4 fallback,
 * enrichment, and incremental Knowledge Graph merging.
 */

const crypto = require('crypto');
const fetch = require('node-fetch');
const { db } = require('../config/firebase');
const geminiPool = require('./geminiPoolService');
const reelKeyRouter = require('./reelKeyRouter');
const instagramService = require('./instagramService');
const reelEnrichment = require('./reelEnrichmentService');
const reelGraph = require('./reelGraphService');
const repoService = require('./repoService');
const crawlerService = require('./crawlerService');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_REEL_WORKFLOW = process.env.GITHUB_REEL_WORKFLOW || 'reel-ingest.yml';

function extractShortcode(url) {
  const m = String(url || '').match(
    /(?:instagram\.com|instagr\.am)\/(?:[A-Za-z0-9_.]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i
  );
  return m ? m[1] : null;
}

function normalizeInstagramUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  const shortcode = extractShortcode(clean);
  if (!shortcode) return null;
  return {
    url: `https://www.instagram.com/reel/${shortcode}/`,
    shortcode,
  };
}

/**
 * Resolves modern Instagram Android share links (instagram.com/share/..., instagr.am/...)
 * into canonical /reel/<shortcode>/ URLs by inspecting redirects, login `next` params,
 * and canonical/og:url metadata before parsing.
 */
async function resolveInstagramShareUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/[.,;:!?"')>\]}]+$/g, '');
  if (!trimmed) return null;
  if (extractShortcode(trimmed)) return trimmed;
  if (!/https?:\/\/(?:www\.|m\.)?(?:instagram\.com\/share\/|instagr\.am\/)/i.test(trimmed)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    let currentUrl = trimmed;
    let html = '';
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };

    // Follow redirects manually so we inspect every Location hop before Instagram sends us to /accounts/login/
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers,
      });

      const location = res.headers.get('location') || '';
      const candidates = [res.url || currentUrl, location];
      for (const cand of candidates) {
        if (!cand) continue;
        const sc = extractShortcode(cand);
        if (sc) return `https://www.instagram.com/reel/${sc}/`;
        try {
          const parsedUrl = new URL(cand, currentUrl);
          const nextParam = parsedUrl.searchParams.get('next');
          if (nextParam) {
            const nextSc = extractShortcode(decodeURIComponent(nextParam));
            if (nextSc) return `https://www.instagram.com/reel/${nextSc}/`;
          }
        } catch (_) {}
      }

      if (res.status >= 300 && res.status < 400 && location) {
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      html = await res.text().catch(() => '');
      break;
    }

    const scFromHtml = extractShortcode(html.slice(0, 40000));
    if (scFromHtml) {
      return `https://www.instagram.com/reel/${scFromHtml}/`;
    }
  } catch (err) {
    console.warn(`[reelWebService] Share URL resolve failed for ${trimmed}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

async function resolveReelUrlsInput(input) {
  const rawList = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,]+/);

  const resolved = await Promise.all(
    rawList.map(async (item) => {
      const token = String(item || '').trim();
      if (!token) return null;
      if (extractShortcode(token)) return token;
      if (/instagram\.com\/share\/|instagr\.am\//i.test(token)) {
        return await resolveInstagramShareUrl(token);
      }
      return token;
    })
  );

  return resolved.filter(Boolean);
}

function parseReelUrls(input) {
  const rawList = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,]+/);

  const seen = new Set();
  const parsed = [];
  for (const item of rawList) {
    const norm = normalizeInstagramUrl(item);
    if (norm && !seen.has(norm.shortcode)) {
      seen.add(norm.shortcode);
      parsed.push(norm);
    }
  }
  return parsed;
}

function jobCol(userId) {
  if (!db) throw new Error('Firestore not initialized');
  return db.collection('users').doc(userId).collection('reelJobs');
}

async function dispatchGitHubReelWorker({ jobId, userId, reelUrl, callbackUrl, paceDelaySeconds = 0 }) {
  if (!GITHUB_TOKEN) {
    return { ok: false, error: 'GITHUB_TOKEN not configured' };
  }

  const endpoint = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_REEL_WORKFLOW}/dispatches`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'Bob-Backend-ReelWeb',
    },
    body: JSON.stringify({
      ref: GITHUB_BRANCH,
      inputs: {
        jobId,
        userId,
        reelUrl,
        callbackUrl,
        paceDelaySeconds: String(paceDelaySeconds),
      },
    }),
  });

  if (res.status === 204 || res.ok) {
    return { ok: true };
  }
  const errText = await res.text().catch(() => '');
  return { ok: false, error: `GitHub dispatch HTTP ${res.status}: ${errText.slice(0, 240)}` };
}

const ACTIVE_JOB_STATUSES = new Set([
  'booting',
  'downloading',
  'transcribing',
  'reading_frames',
  'cleaning_media',
  'enriching',
  'merging',
]);

const BOOTING_STALE_MS = 4 * 60 * 1000; // 4 min booting recovery (runner cancelled or unreachable)
const STALE_ACTIVE_MS = 6 * 60 * 1000;  // 6 min stale active stage recovery
const _autoPumpThrottle = new Map(); // userId -> lastRunMs

/**
 * Pumps the Firestore stock queue for a user: ensures at most ONE reel runs
 * on GitHub Actions at a time, and automatically dispatches the oldest queued reel
 * whenever the worker is idle (zero GitHub Actions concurrency cancellations).
 */
async function pumpReelQueue(userId, fallbackBaseUrl = '') {
  const col = jobCol(userId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const baseFromEnv = (process.env.PUBLIC_BOB_BASE_URL || '').replace(/\/$/, '');

  const txResult = await db.runTransaction(async (tx) => {
    let snap;
    try {
      snap = await tx.get(col.orderBy('createdAt', 'desc').limit(30));
    } catch {
      snap = await tx.get(col.limit(30));
    }

    const allJobs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

    let hasLiveActive = false;
    let lastFinishedMs = 0;

    for (const j of allJobs) {
      if (j.status === 'done' || j.status === 'error' || j.status === 'needs_mp4_fallback') {
        const ts = Date.parse(j.updatedAt || j.createdAt || '');
        if (Number.isFinite(ts) && ts > lastFinishedMs) lastFinishedMs = ts;
        continue;
      }
      if (ACTIVE_JOB_STATUSES.has(j.status)) {
        const updatedMs = Date.parse(j.updatedAt || j.createdAt || '');
        const staleLimit = j.status === 'booting' ? BOOTING_STALE_MS : STALE_ACTIVE_MS;
        if (Number.isFinite(updatedMs) && (nowMs - updatedMs) > staleLimit) {
          const mins = Math.round(staleLimit / 60000);
          tx.update(col.doc(j.id), {
            status: 'error',
            stepMessage: `Worker stalled (>${mins}m in ${j.status}) — stock queue moved to next reel.`,
            error: `Stale job timeout (>${mins}m)`,
            updatedAt: nowIso,
          });
        } else {
          hasLiveActive = true;
        }
      }
    }

    const queuedJobs = allJobs.filter((j) => j.status === 'queued');
    if (hasLiveActive) {
      return { dispatched: false, reason: 'worker_busy', queuedCount: queuedJobs.length };
    }
    if (queuedJobs.length === 0) {
      return { dispatched: false, reason: 'queue_empty', queuedCount: 0 };
    }

    const nextJob = queuedJobs[0];
    const resolvedCallback = nextJob.callbackUrl
      || (fallbackBaseUrl ? `${fallbackBaseUrl.replace(/\/$/, '')}/api/reel-web/webhook` : '')
      || (baseFromEnv ? `${baseFromEnv}/api/reel-web/webhook` : '');

    if (!resolvedCallback) {
      return { dispatched: false, reason: 'missing_callback_url', queuedCount: queuedJobs.length };
    }

    // Cooldown 6-10s if previous reel finished very recently (anti-block pacing)
    const recentlyFinished = lastFinishedMs > 0 && (nowMs - lastFinishedMs) < 15000;
    const paceDelaySeconds = recentlyFinished ? (6 + Math.floor(Math.random() * 5)) : 0;

    tx.update(col.doc(nextJob.id), {
      status: 'booting',
      callbackUrl: resolvedCallback,
      stepMessage: paceDelaySeconds > 0
        ? `Dispatching from stock queue (pacing ${paceDelaySeconds}s)...`
        : 'Dispatching ephemeral media worker from stock...',
      updatedAt: nowIso,
    });

    return {
      claimed: true,
      nextJob,
      resolvedCallback,
      paceDelaySeconds,
      remainingQueued: queuedJobs.length - 1,
    };
  });

  if (!txResult.claimed) {
    return txResult;
  }

  const { nextJob, resolvedCallback, paceDelaySeconds, remainingQueued } = txResult;

  const dispatch = await dispatchGitHubReelWorker({
    jobId: nextJob.id,
    userId,
    reelUrl: nextJob.url,
    callbackUrl: resolvedCallback,
    paceDelaySeconds,
  });

  if (!dispatch.ok) {
    const meta = await instagramService.getInstagramContext(nextJob.url).catch(() => ({ success: false }));
    await col.doc(nextJob.id).update({
      status: 'needs_mp4_fallback',
      stepMessage: `Worker dispatch unavailable (${dispatch.error}). Drop .mp4 below or use metadata.`,
      fallbackPreview: meta.success ? { context: meta.context, thumbnailUrl: meta.thumbnailUrl } : null,
      error: dispatch.error,
      updatedAt: new Date().toISOString(),
    });
    return { dispatched: false, reason: 'dispatch_failed', error: dispatch.error, jobId: nextJob.id, queuedCount: remainingQueued };
  }

  return { dispatched: true, jobId: nextJob.id, shortcode: nextJob.shortcode, remainingQueued };
}

/**
 * Cron safety net: checks any queued reel jobs across users and advances stuck queues.
 */
async function pumpAllUsersQueues() {
  if (!db) return { ok: false, reason: 'no_db' };
  const userIds = new Set();
  const sharedAdmin = process.env.SHARED_ADMIN_ID || 'nikhil_master_workspace';
  userIds.add(sharedAdmin);

  try {
    const qSnap = await db.collectionGroup('reelJobs').where('status', '==', 'queued').limit(10).get();
    qSnap.docs.forEach((d) => {
      const uid = d.data()?.userId;
      if (uid) userIds.add(uid);
    });
  } catch (_) {}

  const results = [];
  for (const uid of userIds) {
    const res = await pumpReelQueue(uid).catch((e) => ({ error: e.message, uid }));
    results.push({ uid, ...res });
  }
  return { ok: true, results };
}

/**
 * Enqueue one or more public Instagram Reel URLs into the stock queue (up to 50 per batch).
 * Only dispatches 1 reel immediately if the worker is idle; the rest wait in Firestore stock
 * and execute sequentially one-by-one without GitHub Actions cancellations.
 */
async function enqueueReels(userId, urlsInput, baseUrl, { force = false } = {}) {
  const resolvedInput = await resolveReelUrlsInput(urlsInput);
  const items = parseReelUrls(resolvedInput);
  if (items.length === 0) {
    throw new Error('Koi valid Instagram Reel URL nahi mila (e.g. https://www.instagram.com/reel/...).');
  }
  if (items.length > 50) {
    throw new Error('Ek baar me max 50 reels stock me daal sakte ho.');
  }

  const col = jobCol(userId);
  const sourcesCol = db.collection('users').doc(userId).collection('reelSources');
  const nodesCol = db.collection('users').doc(userId).collection('reelNodes');
  const callbackUrl = `${baseUrl.replace(/\/$/, '')}/api/reel-web/webhook`;

  const [existingNodesSnap, existingJobsSnap, archiveSnap] = await Promise.all([
    nodesCol.get(),
    col.get(),
    sourcesCol.doc('archived_used_resources').get().catch(() => null),
  ]);
  const usedShortcodes = new Set(
    (archiveSnap && archiveSnap.exists ? (archiveSnap.data()?.usedShortcodes || []) : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  );
  const liveNodeIds = new Set(existingNodesSnap.docs.map((d) => d.id));
  const activeShortcodes = new Set(
    existingJobsSnap.docs
      .map((d) => d.data())
      .filter((j) => j.status === 'queued' || ACTIVE_JOB_STATUSES.has(j.status))
      .map((j) => j.shortcode)
  );

  const createdJobs = [];

  for (let i = 0; i < items.length; i++) {
    const { url, shortcode } = items[i];
    const sourceId = `reel_${shortcode}`;

    if (!force && activeShortcodes.has(shortcode)) {
      createdJobs.push({
        skippedDuplicate: true,
        reason: 'already_in_queue',
        shortcode,
        url,
        title: `${shortcode} (already in stock queue)`,
      });
      continue;
    }

    if (!force && usedShortcodes.has(shortcode)) {
      createdJobs.push({
        skippedDuplicate: true,
        reason: 'already_used',
        shortcode,
        url,
        title: `${shortcode} (already processed & used)`,
      });
      continue;
    }

    if (!force) {
      const existingSource = await sourcesCol.doc(sourceId).get();
      if (existingSource.exists) {
        const linked = existingSource.data()?.linkedNodeIds || [];
        const hasLiveNode = linked.some((nid) => liveNodeIds.has(nid));
        if (hasLiveNode) {
          createdJobs.push({
            skippedDuplicate: true,
            reason: 'already_mapped',
            shortcode,
            url,
            sourceId,
            title: existingSource.data()?.title || 'Already in Mind Map',
          });
          continue;
        }
        // Orphaned source (its Mind Map nodes were deleted) -> clean up and allow re-ingestion
        await sourcesCol.doc(sourceId).delete().catch(() => {});
      }
    }

    const jobId = `rj_${shortcode}_${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date(Date.now() + i).toISOString();
    const jobRecord = {
      jobId,
      userId,
      url,
      shortcode,
      callbackUrl,
      status: 'queued',
      stepMessage: 'Saved in stock queue — waiting turn...',
      mediaDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    await col.doc(jobId).set(jobRecord);
    activeShortcodes.add(shortcode);
    createdJobs.push(jobRecord);
  }

  // Kick off the next reel in stock if worker is currently idle
  const pumpResult = await pumpReelQueue(userId, baseUrl).catch((e) => ({ error: e.message }));
  if (pumpResult?.dispatched && pumpResult.jobId) {
    const started = createdJobs.find((j) => j.jobId === pumpResult.jobId);
    if (started) started.status = 'booting';
  }

  return createdJobs;
}

/**
 * Transcribe compressed MP3/OGG audio using dedicated `transcribe` key
 * (Gemini primary -> OpenRouter Builder key loop input_audio fallback).
 */
async function transcribeReelAudio(audioBase64, mimeType = 'audio/mp3') {
  if (!audioBase64) return '';
  const res = await reelKeyRouter.callReelAudio({
    systemPrompt: 'You are a precise speech-to-text transcriber for technical videos (often spoken in Hinglish + English).',
    prompt: 'Transcribe EVERY spoken word accurately. Preserve exact English technical terms, library names, CLI commands, GitHub repo names, and website URLs. Return JSON: { "transcript": "..." }',
    audioBase64,
    mimeType,
    temperature: 0.05,
    max_tokens: 3000,
  });

  try {
    const parsed = JSON.parse(res.text);
    return parsed.transcript || res.text;
  } catch {
    return res.text;
  }
}

/**
 * Read visual keyframes using dedicated `frames` key via OpenRouter Builder Key Loop
 * (with Gemini Vision Burst Pool fallback).
 */
async function analyzeReelFrames(frames = []) {
  if (!Array.isArray(frames) || frames.length === 0) return '';

  const mediaParts = frames
    .filter((f) => f && f.base64)
    .map((f) => ({ mimeType: f.mimeType || 'image/jpeg', data: f.base64 }));

  if (mediaParts.length === 0) return '';

  const prompt = `Inspect EVERY sequential keyframe from this Instagram Reel carefully.
Extract ALL valuable visual content — read EVERY slide, numbered tip, heading, code snippet, terminal command, book title, URL, or GitHub repo visible in EVERY single frame.
If frames show numbered points (e.g. 01, 02, 03 ... 20), list EVERY visible numbered point clearly in clean plain text bullets (do NOT skip frames or leave raw markdown heading artifacts).`;

  const res = await reelKeyRouter.callReelVision('frames', {
    systemPrompt: 'You are a sharp technical OCR and visual code reader.',
    prompt,
    mediaParts,
    temperature: 0.1,
    max_tokens: 2500,
    jsonMode: false,
  });

  return res.text || '';
}

/**
 * Webhook dispatcher called by GitHub Actions ephemeral worker.
 */
async function handleWorkerWebhook(payload) {
  const { event, jobId, userId } = payload || {};
  if (!event || !jobId || !userId) {
    throw new Error('Missing event, jobId, or userId in reel webhook');
  }

  const ref = jobCol(userId).doc(jobId);
  const now = new Date().toISOString();

  if (event === 'progress') {
    await ref.set({
      status: payload.status || 'downloading',
      stepMessage: payload.stepMessage || '',
      updatedAt: now,
    }, { merge: true });
    return { ok: true };
  }

  if (event === 'transcribe_audio') {
    const transcript = await transcribeReelAudio(payload.audioBase64, payload.mimeType || 'audio/mp3');
    return { ok: true, transcript };
  }

  if (event === 'analyze_frames') {
    const analysis = await analyzeReelFrames(payload.frames || []);
    return { ok: true, analysis };
  }

  if (event === 'download_blocked') {
    const prevSnap = await ref.get().catch(() => null);
    const prevCallback = prevSnap?.exists ? prevSnap.data()?.callbackUrl : '';
    const meta = await instagramService.getInstagramContext(payload.url).catch(() => ({ success: false }));
    await ref.set({
      status: 'needs_mp4_fallback',
      stepMessage: 'Instagram blocked datacenter download. Drop the .mp4 below (auto-deleted after reading) or use metadata.',
      fallbackPreview: meta.success ? { context: meta.context, thumbnailUrl: meta.thumbnailUrl } : null,
      error: Array.isArray(payload.errors) ? payload.errors.join(' | ').slice(0, 600) : 'Download blocked',
      updatedAt: now,
    }, { merge: true });
    await pumpReelQueue(userId, prevCallback ? prevCallback.replace(/\/api\/reel-web\/webhook$/, '') : '').catch(() => {});
    return { ok: true, status: 'needs_mp4_fallback' };
  }

  if (event === 'failed') {
    const prevSnap = await ref.get().catch(() => null);
    const prevData = prevSnap?.exists ? prevSnap.data() : null;
    const prevCallback = prevData?.callbackUrl || '';
    if (prevData?.status === 'done') {
      return { ok: true, preservedDone: true };
    }
    await ref.set({
      status: 'error',
      stepMessage: 'Reel ingestion failed',
      error: String(payload.error || 'Unknown worker error').slice(0, 800),
      updatedAt: now,
    }, { merge: true });
    await pumpReelQueue(userId, prevCallback ? prevCallback.replace(/\/api\/reel-web\/webhook$/, '') : '').catch(() => {});
    return { ok: true };
  }

  if (event === 'finalize_extraction') {
    const lockResult = await db.runTransaction(async (tx) => {
      const prevSnap = await tx.get(ref);
      const prevData = prevSnap.exists ? prevSnap.data() : null;
      const prevCallback = prevData?.callbackUrl || '';
      const callbackBase = prevCallback ? prevCallback.replace(/\/api\/reel-web\/webhook$/, '') : '';

      if (prevData && (prevData.status === 'done' || prevData.status === 'merging' || prevData.status === 'enriching')) {
        return {
          skip: true,
          callbackBase,
          sourceId: prevData.sourceId || null,
          linkedNodeIds: prevData.linkedNodeIds || [],
        };
      }

      tx.set(ref, {
        status: 'enriching',
        stepMessage: 'Researching mentioned GitHub repos & websites...',
        mediaDeleted: true,
        updatedAt: now,
      }, { merge: true });

      return { skip: false, callbackBase };
    });

    if (lockResult.skip) {
      return {
        ok: true,
        skippedDuplicateWebhook: true,
        sourceId: lockResult.sourceId,
        linkedNodeIds: lockResult.linkedNodeIds,
      };
    }

    const { callbackBase } = lockResult;

    try {
      const enriched = await reelEnrichment.enrichReelResources({
        url: payload.url,
        author: payload.author,
        caption: payload.caption,
        transcript: payload.transcript,
        frameAnalyses: payload.frameAnalyses,
      });

      await ref.set({
        status: 'merging',
        stepMessage: 'Merging knowledge into your Obsidian Mind Map...',
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      const merged = await reelGraph.mergeReelIntoGraph(userId, payload, enriched);

      await ref.set({
        status: 'done',
        stepMessage: `Added to ${merged.linkedNodeIds.length} Mind Map nodes · Media deleted`,
        sourceId: merged.sourceId,
        title: merged.source.title,
        linkedNodeIds: merged.linkedNodeIds,
        mediaDeleted: true,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      const nextPump = await pumpReelQueue(userId, callbackBase).catch(() => null);
      return { ok: true, sourceId: merged.sourceId, linkedNodeIds: merged.linkedNodeIds, nextPump };
    } catch (finalizeErr) {
      await ref.set({
        status: 'error',
        stepMessage: 'Enrichment or Mind Map merge failed',
        error: String(finalizeErr.message || 'Finalize extraction error').slice(0, 800),
        mediaDeleted: true,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      await pumpReelQueue(userId, callbackBase).catch(() => {});
      throw finalizeErr;
    }
  }

  throw new Error(`Unsupported reel webhook event: ${event}`);
}

/**
 * Layer 4 Fallback: User drops an MP4 file directly (runs from RAM buffer via Gemini Video Multimodal, zero disk storage).
 */
async function processUploadedMp4Fallback(userId, { buffer, mimeType = 'video/mp4', reelUrl = '', jobId = '' }) {
  if (!buffer || !buffer.length) throw new Error('Empty video buffer');
  const norm = reelUrl ? normalizeInstagramUrl(reelUrl) : null;
  const shortcode = norm?.shortcode || `upload_${crypto.randomBytes(4).toString('hex')}`;
  const canonicalUrl = norm?.url || `uploaded://reel/${shortcode}`;
  const activeJobId = jobId || `rj_${shortcode}_${crypto.randomBytes(3).toString('hex')}`;
  const ref = jobCol(userId).doc(activeJobId);

  await ref.set({
    jobId: activeJobId,
    userId,
    url: canonicalUrl,
    shortcode,
    status: 'transcribing',
    stepMessage: 'Analyzing uploaded MP4 (audio + visual frames in memory)...',
    mediaDeleted: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }, { merge: true });

  try {
    const videoBase64 = buffer.toString('base64');
    const res = await geminiPool.callGeminiMultimodal({
      systemPrompt: 'You are an expert technical reel analyzer. Listen to all spoken audio (Hinglish/English) AND inspect every visual frame/code/text overlay.',
      prompt: `Analyze this entire tech video thoroughly and return STRICT JSON:
{
  "transcript": "verbatim spoken audio transcript preserving tech terms and Hinglish",
  "frameNotes": "all on-screen text, code snippets, terminal commands, GitHub repos, and URLs seen across frames"
}`,
      mediaParts: [{ mimeType, data: videoBase64 }],
      model: 'gemini-3.8-flash',
      temperature: 0.1,
      max_tokens: 4000,
      jsonMode: true,
      timeoutMs: 55000,
      preferredKey: reelKeyRouter.getWorkConfig('transcribe').geminiHint,
    });

    let transcript = '';
    let frameNotes = '';
    try {
      const parsed = JSON.parse(res.text);
      transcript = parsed.transcript || '';
      frameNotes = parsed.frameNotes || '';
    } catch {
      frameNotes = res.text || '';
    }

    // Grab optional caption/author via oEmbed if public URL was supplied
    let caption = '';
    if (norm?.url) {
      const igMeta = await instagramService.getInstagramContext(norm.url).catch(() => null);
      if (igMeta?.success) caption = igMeta.context || '';
    }

    return await handleWorkerWebhook({
      event: 'finalize_extraction',
      jobId: activeJobId,
      userId,
      url: canonicalUrl,
      shortcode,
      caption,
      transcript,
      frameAnalyses: [frameNotes],
      extractMethod: 'direct_mp4_fallback',
      mediaDeleted: true,
    });
  } catch (err) {
    await ref.set({
      status: 'error',
      error: err.message,
      stepMessage: 'MP4 fallback failed',
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    throw err;
  }
}

/**
 * Fallback: Analyze caption + thumbnail only if video download is unavailable and user has no MP4.
 */
async function processMetadataOnlyFallback(userId, jobId) {
  const ref = jobCol(userId).doc(jobId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Job not found');
  const job = snap.data();

  const igMeta = await instagramService.getInstagramContext(job.url);
  if (!igMeta.success) {
    throw new Error(igMeta.error || 'Could not fetch Instagram metadata');
  }

  let thumbNotes = '';
  if (igMeta.thumbnailUrl) {
    try {
      const vis = await reelKeyRouter.callReelVision('frames', {
        prompt: 'Read all text, code, repo names, and tools shown on this Instagram Reel thumbnail.',
        imageUrls: [igMeta.thumbnailUrl],
        max_tokens: 1200,
      });
      thumbNotes = vis.text || '';
    } catch (_) {}
  }

  return await handleWorkerWebhook({
    event: 'finalize_extraction',
    jobId,
    userId,
    url: job.url,
    shortcode: job.shortcode,
    caption: igMeta.context || '',
    transcript: '',
    frameAnalyses: thumbNotes ? [thumbNotes] : [],
    extractMethod: 'metadata_thumbnail_only',
    mediaDeleted: true,
  });
}

async function listJobs(userId, limit = 40) {
  const col = jobCol(userId);
  const fetchLimit = Math.max(limit, 40);
  const snap = await col.orderBy('createdAt', 'desc').limit(fetchLimit).get().catch(() => col.limit(fetchLimit).get());
  const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // Keep active & queued stock jobs visible at the top, followed by recent finished jobs
  const rank = (j) => (ACTIVE_JOB_STATUSES.has(j.status) ? 0 : (j.status === 'queued' ? 1 : 2));
  all.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 1) return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); // FIFO order for queued stock
    return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
  });
  return all.slice(0, limit);
}

async function deleteJob(userId, jobId) {
  await jobCol(userId).doc(jobId).delete();
  return { deleted: true, jobId };
}

/**
 * Throttled self-healing pump invoked when the UI polls /graph:
 * only runs pumpReelQueue if at least one job is queued with no live active worker,
 * or if an active job crossed its stale timeout.
 */
async function maybeRecoverAndPump(userId, jobs = [], baseUrl = '') {
  const nowMs = Date.now();
  const lastMs = _autoPumpThrottle.get(userId) || 0;
  if ((nowMs - lastMs) < 20000) return null;

  let hasQueued = false;
  let hasLiveActive = false;
  let hasStaleActive = false;

  for (const j of jobs || []) {
    if (j.status === 'queued') hasQueued = true;
    if (ACTIVE_JOB_STATUSES.has(j.status)) {
      const updatedMs = Date.parse(j.updatedAt || j.createdAt || '');
      const staleLimit = j.status === 'booting' ? BOOTING_STALE_MS : STALE_ACTIVE_MS;
      if (Number.isFinite(updatedMs) && (nowMs - updatedMs) > staleLimit) {
        hasStaleActive = true;
      } else {
        hasLiveActive = true;
      }
    }
  }

  if (hasStaleActive || (hasQueued && !hasLiveActive)) {
    _autoPumpThrottle.set(userId, nowMs);
    return await pumpReelQueue(userId, baseUrl).catch(() => null);
  }
  return null;
}

const GITHUB_NON_REPO_OWNERS = new Set([
  'features', 'topics', 'explore', 'sponsors', 'settings', 'orgs', 'users',
  'marketplace', 'trending', 'collections', 'events', 'about', 'pricing', 'security',
  'login', 'signup', 'notifications', 'issues', 'pulls', 'search',
]);

function parseGithubReposInput(input, { allowBareSlug = false } = {}) {
  const rawList = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,]+/);

  const seen = new Set();
  const repos = [];

  for (const rawItem of rawList) {
    const token = String(rawItem || '').trim().replace(/[.,;:!?"')>\]}]+$/g, '');
    if (!token) continue;

    let owner = '';
    let repo = '';
    const urlMatch = token.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
    if (urlMatch) {
      owner = urlMatch[1];
      repo = urlMatch[2].replace(/\.git$/i, '');
    } else if (allowBareSlug && !token.includes('://') && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(token)) {
      const parts = token.split('/');
      owner = parts[0];
      repo = parts[1].replace(/\.git$/i, '');
    }

    if (!owner || !repo) continue;
    if (GITHUB_NON_REPO_OWNERS.has(owner.toLowerCase())) continue;

    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    repos.push({
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      url: `https://github.com/${owner}/${repo}`,
    });
  }

  return repos;
}

async function extractGithubRepoKnowledge(analysis, canonicalUrl) {
  const repoInfo = analysis.repo || {};
  const fallbackTitle = `${repoInfo.fullName || 'GitHub Repo'}${repoInfo.language ? ` (${repoInfo.language})` : ''}`;
  const fallbackSummary = repoInfo.description || `Open-source ${repoInfo.language || 'software'} repository ${repoInfo.fullName}.`;

  const prompt = `Analyze this GitHub repository for a developer's Obsidian-style Knowledge Graph ("Reel Web").
Extract structured, practical engineering knowledge based ONLY on the repository metadata, README, and source files below.

REPO: ${repoInfo.fullName}
URL: ${canonicalUrl}
LANGUAGE: ${repoInfo.language || 'unknown'}
STARS: ${repoInfo.stars || 0} | FORKS: ${repoInfo.forks || 0}
DESCRIPTION: ${repoInfo.description || 'none'}

REPOSITORY CONTEXT:
${String(analysis.context || '').slice(0, 14000)}

Return STRICT JSON:
{
  "title": "Concise descriptive title (e.g. 'RepoName: What it does' under 60 chars)",
  "summary": "2-3 crisp sentences explaining what this repo builds, how it works, and who/when to use it.",
  "detailedGuide": "Clean Markdown guide with ### subheadings covering Architecture/How It Works, Key Features, and Quick Setup/Usage.",
  "keyTakeaways": ["4 to 8 concrete technical insights, capabilities, or stack choices"],
  "codeSnippets": [{ "label": "Install / Run / Usage", "language": "bash|js|py|ts|text", "code": "exact command or snippet from README" }],
  "mentionedTools": ["key frameworks, libraries, APIs, or protocols used in this repo"],
  "setupHint": "1-line quick install/run command if present (e.g. npm i ..., pip install ..., docker compose up)"
}`;

  try {
    const res = await reelKeyRouter.callReelLLM('extract', {
      role: 'research',
      messages: [
        { role: 'system', content: 'Return valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.15,
      max_tokens: 2200,
      timeoutMs: 25000,
    });
    const cleaned = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(cleaned.slice(s, e + 1));
      if (parsed && (parsed.title || parsed.summary)) {
        return {
          title: String(parsed.title || fallbackTitle).slice(0, 120),
          summary: String(parsed.summary || fallbackSummary).slice(0, 1200),
          detailedGuide: String(parsed.detailedGuide || parsed.summary || fallbackSummary).slice(0, 8000),
          keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways.slice(0, 12) : [],
          codeSnippets: Array.isArray(parsed.codeSnippets) ? parsed.codeSnippets.slice(0, 6) : [],
          mentionedTools: Array.isArray(parsed.mentionedTools) ? parsed.mentionedTools.slice(0, 12) : [repoInfo.language].filter(Boolean),
          setupHint: String(parsed.setupHint || '').slice(0, 200),
        };
      }
    }
  } catch (err) {
    console.warn(`[reelWebService] extractGithubRepoKnowledge fallback for ${repoInfo.fullName}:`, err.message);
  }

  return {
    title: fallbackTitle,
    summary: fallbackSummary,
    detailedGuide: `### ${repoInfo.fullName}\n${fallbackSummary}\n\n- **Primary Language:** ${repoInfo.language || 'n/a'}\n- **Files Read:** ${analysis.readCount || 0} of ${analysis.stats?.fileCount || 0}\n- **Top Directories:** ${analysis.stats?.topDirs || 'n/a'}`,
    keyTakeaways: [
      repoInfo.description ? `Purpose: ${repoInfo.description}` : null,
      repoInfo.language ? `Built with ${repoInfo.language}` : null,
      analysis.stats?.topDirs ? `Structure: ${analysis.stats.topDirs}` : null,
    ].filter(Boolean),
    codeSnippets: [],
    mentionedTools: [repoInfo.language].filter(Boolean),
    setupHint: '',
  };
}

async function ingestSingleGithubRepo(userId, item, { force = false } = {}) {
  const { owner, repo, url } = item;
  if (!force) {
    const existing = await reelGraph.findExistingGithubRepoInGraph(userId, owner, repo);
    if (existing.exists) {
      return {
        type: 'github',
        repo: `${owner}/${repo}`,
        url: existing.url || url,
        status: 'duplicate',
        skippedDuplicate: true,
        reason: existing.reason,
        sourceId: existing.sourceId,
        matchedNodeId: existing.matchedNodeId,
        matchedNodeLabel: existing.matchedNodeLabel,
        domain: existing.domain,
        title: existing.title,
        message: `Already present in Mind Map${existing.matchedNodeLabel ? ` under "${existing.matchedNodeLabel}"` : ''}.`,
      };
    }
  }

  const analysis = await repoService.analyzeRepo(url);
  if (!analysis || analysis.status !== 'ok') {
    return {
      type: 'github',
      repo: `${owner}/${repo}`,
      url,
      status: 'error',
      error: analysis?.message || `Could not read GitHub repo "${owner}/${repo}".`,
    };
  }

  const fullName = analysis.repo.fullName || `${owner}/${repo}`;
  const canonicalUrl = `https://github.com/${fullName}`;
  const [cleanOwner, cleanRepo] = fullName.toLowerCase().split('/');
  const sourceId = `gh_${cleanOwner.replace(/[^a-z0-9._-]/g, '_')}__${cleanRepo.replace(/[^a-z0-9._-]/g, '_')}`;

  const structured = await extractGithubRepoKnowledge(analysis, canonicalUrl);
  const externalResources = [
    {
      type: 'github',
      title: fullName,
      url: canonicalUrl,
      summary: structured.summary || analysis.repo.description || '',
      stars: Number(analysis.repo.stars) || 0,
      language: analysis.repo.language || '',
      setupHint: structured.setupHint || '',
    },
  ];

  const merged = await reelGraph.mergeReelIntoGraph(
    userId,
    {
      sourceId,
      sourceType: 'github',
      url: canonicalUrl,
      shortcode: `gh:${fullName}`,
      author: analysis.repo.fullName.split('/')[0] || owner,
      caption: analysis.repo.description || '',
      transcript: String(analysis.context || '').slice(0, 8000),
      frameAnalyses: [],
      extractMethod: 'github_repo_api',
      frameCount: 0,
    },
    { structured, externalResources }
  );

  const affectedNodes = merged.affectedNodes || [];
  const primaryNode = affectedNodes.find((n) => !n.isDomainHub) || affectedNodes[0] || null;

  return {
    type: 'github',
    repo: fullName,
    url: canonicalUrl,
    status: 'added',
    sourceId: merged.sourceId,
    linkedNodeIds: merged.linkedNodeIds || [],
    topicLabels: affectedNodes.map((n) => n.label),
    primaryNodeId: primaryNode?.id || null,
    primaryNodeLabel: primaryNode?.label || 'Mind Map',
    title: structured.title,
    stars: Number(analysis.repo.stars) || 0,
    language: analysis.repo.language || '',
    message: primaryNode
      ? `Added "${fullName}" to "${primaryNode.label}".`
      : `Stored "${fullName}" in Mind Map.`,
  };
}

async function ingestGithubRepos(userId, input, { force = false, allowBareSlug = true } = {}) {
  const repos = parseGithubReposInput(input, { allowBareSlug });
  if (repos.length === 0) {
    throw new Error('Koi valid GitHub repository URL nahi mila (e.g. https://github.com/owner/repo).');
  }
  if (repos.length > 15) {
    throw new Error('Ek baar me max 15 GitHub repos add kar sakte ho.');
  }

  const results = [];
  for (const item of repos) {
    try {
      const res = await ingestSingleGithubRepo(userId, item, { force });
      results.push(res);
    } catch (err) {
      results.push({
        type: 'github',
        repo: item.fullName,
        url: item.url,
        status: 'error',
        error: err.message || 'GitHub repo ingestion failed',
      });
    }
  }
  return results;
}

function parseWebsiteUrlsInput(input, { allowBareDomain = false } = {}) {
  const rawList = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,]+/);

  const seen = new Set();
  const websites = [];

  for (const rawItem of rawList) {
    let token = String(rawItem || '').trim().replace(/[.,;:!?"')>\]}]+$/g, '');
    if (!token) continue;
    if (allowBareDomain && !/^https?:\/\//i.test(token) && /^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(token) && !token.includes('@')) {
      token = `https://${token}`;
    }

    let u;
    try {
      u = new URL(token);
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;

    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    // Skip Instagram (handled by reel queue) and GitHub repo URLs (handled by repo ingestion)
    if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') continue;
    if (host === 'github.com' && /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(u.pathname)) continue;

    const normKey = reelGraph.normalizeResourceKey(u.href);
    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);
    websites.push(u.href);
  }

  return websites;
}

async function extractWebsiteKnowledge(scraped, canonicalUrl) {
  let host = '';
  try { host = new URL(canonicalUrl).hostname.replace(/^www\./, ''); } catch {}
  const fallbackTitle = String(scraped.title || host || canonicalUrl).slice(0, 120);
  const fallbackSummary = String(scraped.description || scraped.contentSnippet || `Web resource from ${host || canonicalUrl}`).slice(0, 600);

  const prompt = `Analyze this webpage/documentation/article for a developer's Obsidian-style Knowledge Graph ("Reel Web").
Extract structured, practical knowledge based ONLY on the scraped page content below.

URL: ${canonicalUrl}
HOST: ${host}
TITLE: ${scraped.title || ''}
DESCRIPTION: ${scraped.description || ''}

PAGE CONTENT:
${String(scraped.contentSnippet || '').slice(0, 14000)}

Return STRICT JSON:
{
  "title": "Concise descriptive title (under 65 chars)",
  "summary": "2-3 crisp sentences explaining what this page/tool/article covers and why it is useful.",
  "detailedGuide": "Clean Markdown guide with ### subheadings summarizing the key concepts, workflows, or takeaways from this page.",
  "keyTakeaways": ["4 to 8 concrete technical insights, rules, or features from this page"],
  "codeSnippets": [{ "label": "Snippet / Command", "language": "bash|js|ts|py|html|css|text", "code": "exact code or command from page if present" }],
  "mentionedTools": ["key tools, frameworks, APIs, or concepts discussed on this page"]
}`;

  try {
    const res = await reelKeyRouter.callReelLLM('extract', {
      role: 'research',
      messages: [
        { role: 'system', content: 'Return valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.15,
      max_tokens: 2200,
      timeoutMs: 25000,
    });
    const cleaned = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s !== -1 && e > s) {
      const parsed = JSON.parse(cleaned.slice(s, e + 1));
      if (parsed && (parsed.title || parsed.summary)) {
        return {
          title: String(parsed.title || fallbackTitle).slice(0, 120),
          summary: String(parsed.summary || fallbackSummary).slice(0, 1200),
          detailedGuide: String(parsed.detailedGuide || parsed.summary || fallbackSummary).slice(0, 8000),
          keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways.slice(0, 12) : [],
          codeSnippets: Array.isArray(parsed.codeSnippets) ? parsed.codeSnippets.slice(0, 6) : [],
          mentionedTools: Array.isArray(parsed.mentionedTools) ? parsed.mentionedTools.slice(0, 12) : [],
        };
      }
    }
  } catch (err) {
    console.warn(`[reelWebService] extractWebsiteKnowledge fallback for ${canonicalUrl}:`, err.message);
  }

  return {
    title: fallbackTitle,
    summary: fallbackSummary,
    detailedGuide: `### ${fallbackTitle}\n${fallbackSummary}`,
    keyTakeaways: scraped.description ? [scraped.description] : [],
    codeSnippets: [],
    mentionedTools: [],
  };
}

async function ingestSingleWebsite(userId, rawUrl, { force = false } = {}) {
  if (!force) {
    const existing = await reelGraph.findExistingWebsiteInGraph(userId, rawUrl);
    if (existing.exists) {
      return {
        type: 'website',
        url: existing.url || rawUrl,
        status: 'duplicate',
        skippedDuplicate: true,
        reason: existing.reason,
        sourceId: existing.sourceId,
        matchedNodeId: existing.matchedNodeId,
        matchedNodeLabel: existing.matchedNodeLabel,
        domain: existing.domain,
        title: existing.title,
        message: `Already present in Mind Map${existing.matchedNodeLabel ? ` under "${existing.matchedNodeLabel}"` : ''}.`,
      };
    }
  }

  const scraped = await crawlerService.scrapeURL(rawUrl, 12000);
  if (!scraped || scraped.error) {
    return {
      type: 'website',
      url: rawUrl,
      status: 'error',
      error: scraped?.error || `Could not fetch website "${rawUrl}".`,
    };
  }

  const canonicalUrl = scraped.url || rawUrl;
  if (!force && canonicalUrl !== rawUrl) {
    const existingCanon = await reelGraph.findExistingWebsiteInGraph(userId, canonicalUrl);
    if (existingCanon.exists) {
      return {
        type: 'website',
        url: existingCanon.url || canonicalUrl,
        status: 'duplicate',
        skippedDuplicate: true,
        reason: existingCanon.reason,
        sourceId: existingCanon.sourceId,
        matchedNodeId: existingCanon.matchedNodeId,
        matchedNodeLabel: existingCanon.matchedNodeLabel,
        domain: existingCanon.domain,
        title: existingCanon.title,
        message: `Already present in Mind Map${existingCanon.matchedNodeLabel ? ` under "${existingCanon.matchedNodeLabel}"` : ''}.`,
      };
    }
  }

  let host = '';
  try { host = new URL(canonicalUrl).hostname.replace(/^www\./, ''); } catch {}
  const targetKey = reelGraph.normalizeResourceKey(canonicalUrl) || canonicalUrl.toLowerCase();
  const sourceId = `web_${crypto.createHash('sha1').update(targetKey).digest('hex').slice(0, 14)}`;

  const structured = await extractWebsiteKnowledge(scraped, canonicalUrl);
  const externalResources = [
    {
      type: 'website',
      title: String(scraped.title || structured.title || host || canonicalUrl).slice(0, 120),
      url: canonicalUrl,
      summary: structured.summary || scraped.description || '',
    },
  ];

  const merged = await reelGraph.mergeReelIntoGraph(
    userId,
    {
      sourceId,
      sourceType: 'website',
      url: canonicalUrl,
      shortcode: `web:${host || sourceId}`,
      author: host || 'website',
      caption: scraped.description || '',
      transcript: String(scraped.contentSnippet || '').slice(0, 8000),
      frameAnalyses: [],
      extractMethod: 'website_crawler',
      frameCount: 0,
    },
    { structured, externalResources }
  );

  const affectedNodes = merged.affectedNodes || [];
  const primaryNode = affectedNodes.find((n) => !n.isDomainHub) || affectedNodes[0] || null;

  return {
    type: 'website',
    url: canonicalUrl,
    host,
    status: 'added',
    sourceId: merged.sourceId,
    linkedNodeIds: merged.linkedNodeIds || [],
    topicLabels: affectedNodes.map((n) => n.label),
    primaryNodeId: primaryNode?.id || null,
    primaryNodeLabel: primaryNode?.label || 'Mind Map',
    title: structured.title,
    message: primaryNode
      ? `Added "${structured.title}" to "${primaryNode.label}".`
      : `Stored "${structured.title}" in Mind Map.`,
  };
}

async function ingestWebsiteUrls(userId, input, { force = false, allowBareDomain = true } = {}) {
  const urls = parseWebsiteUrlsInput(input, { allowBareDomain });
  if (urls.length === 0) {
    throw new Error('Koi valid website URL nahi mila (e.g. https://example.com).');
  }
  if (urls.length > 15) {
    throw new Error('Ek baar me max 15 websites add kar sakte ho.');
  }

  const results = [];
  for (const url of urls) {
    try {
      const res = await ingestSingleWebsite(userId, url, { force });
      results.push(res);
    } catch (err) {
      results.push({
        type: 'website',
        url,
        status: 'error',
        error: err.message || 'Website ingestion failed',
      });
    }
  }
  return results;
}

module.exports = {
  enqueueReels,
  ingestGithubRepos,
  parseGithubReposInput,
  ingestWebsiteUrls,
  parseWebsiteUrlsInput,
  pumpReelQueue,
  pumpAllUsersQueues,
  maybeRecoverAndPump,
  handleWorkerWebhook,
  processUploadedMp4Fallback,
  processMetadataOnlyFallback,
  listJobs,
  deleteJob,
  parseReelUrls,
};
