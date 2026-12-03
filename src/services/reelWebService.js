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
const { callLLMWithVision } = require('./llmService');
const instagramService = require('./instagramService');
const reelEnrichment = require('./reelEnrichmentService');
const reelGraph = require('./reelGraphService');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_REEL_WORKFLOW = process.env.GITHUB_REEL_WORKFLOW || 'reel-ingest.yml';

function extractShortcode(url) {
  const m = String(url || '').match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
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

/**
 * Enqueue one or more public Instagram Reel URLs for processing.
 */
async function enqueueReels(userId, urlsInput, baseUrl, { force = false } = {}) {
  const items = parseReelUrls(urlsInput);
  if (items.length === 0) {
    throw new Error('Koi valid Instagram Reel URL nahi mila (e.g. https://www.instagram.com/reel/...).');
  }
  if (items.length > 10) {
    throw new Error('Ek baar me max 10 reels queue kar sakte ho (anti-block safety ke liye).');
  }

  const col = jobCol(userId);
  const sourcesCol = db.collection('users').doc(userId).collection('reelSources');
  const callbackUrl = `${baseUrl.replace(/\/$/, '')}/api/reel-web/webhook`;
  const createdJobs = [];

  for (let i = 0; i < items.length; i++) {
    const { url, shortcode } = items[i];
    const sourceId = `reel_${shortcode}`;

    if (!force) {
      const existingSource = await sourcesCol.doc(sourceId).get();
      if (existingSource.exists) {
        createdJobs.push({
          skippedDuplicate: true,
          shortcode,
          url,
          sourceId,
          title: existingSource.data()?.title || 'Already in Mind Map',
        });
        continue;
      }
    }

    const jobId = `rj_${shortcode}_${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const jobRecord = {
      jobId,
      userId,
      url,
      shortcode,
      status: 'queued',
      stepMessage: i === 0 ? 'Dispatching ephemeral media worker...' : `Queued with anti-block pacing (${i * 8}s)...`,
      mediaDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    await col.doc(jobId).set(jobRecord);

    const paceDelaySeconds = i === 0 ? 0 : (i * 8 + Math.floor(Math.random() * 5));
    const dispatch = await dispatchGitHubReelWorker({
      jobId,
      userId,
      reelUrl: url,
      callbackUrl,
      paceDelaySeconds,
    });

    if (!dispatch.ok) {
      // Fallback: grab oEmbed/meta preview and allow MP4 drop or caption-only processing
      const meta = await instagramService.getInstagramContext(url).catch(() => ({ success: false }));
      await col.doc(jobId).update({
        status: 'needs_mp4_fallback',
        stepMessage: `Worker dispatch unavailable (${dispatch.error}). Drop .mp4 below or analyze metadata.`,
        fallbackPreview: meta.success ? { context: meta.context, thumbnailUrl: meta.thumbnailUrl } : null,
        error: dispatch.error,
        updatedAt: new Date().toISOString(),
      });
      jobRecord.status = 'needs_mp4_fallback';
      jobRecord.error = dispatch.error;
    }

    createdJobs.push(jobRecord);
  }

  return createdJobs;
}

/**
 * Transcribe compressed MP3/OGG audio using Gemini Multimodal Burst Pool.
 */
async function transcribeReelAudio(audioBase64, mimeType = 'audio/mp3') {
  if (!audioBase64) return '';
  const res = await geminiPool.callGeminiMultimodal({
    systemPrompt: 'You are a precise speech-to-text transcriber for technical videos (often spoken in Hinglish + English).',
    prompt: 'Transcribe EVERY spoken word accurately. Preserve exact English technical terms, library names, CLI commands, GitHub repo names, and website URLs. Return JSON: { "transcript": "..." }',
    mediaParts: [{ mimeType, data: audioBase64 }],
    model: 'gemini-2.5-flash',
    temperature: 0.05,
    max_tokens: 3000,
    jsonMode: true,
  });

  try {
    const parsed = JSON.parse(res.text);
    return parsed.transcript || res.text;
  } catch {
    return res.text;
  }
}

/**
 * Read visual keyframes using Gemini Vision Burst Pool with OpenRouter Vision fallback.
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

  const res = await geminiPool.callGeminiMultimodal({
    systemPrompt: 'You are a sharp technical OCR and visual code reader.',
    prompt,
    mediaParts,
    model: 'gemini-2.5-flash',
    temperature: 0.1,
    max_tokens: 2500,
    jsonMode: false,
    openRouterFallbackFn: async ({ imageUrls }) => {
      return callLLMWithVision({
        messages: [{ role: 'user', content: prompt }],
        imageUrls,
        temperature: 0.1,
        max_tokens: 2500,
      });
    },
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
    const meta = await instagramService.getInstagramContext(payload.url).catch(() => ({ success: false }));
    await ref.set({
      status: 'needs_mp4_fallback',
      stepMessage: 'Instagram blocked datacenter download. Drop the .mp4 below (auto-deleted after reading) or use metadata.',
      fallbackPreview: meta.success ? { context: meta.context, thumbnailUrl: meta.thumbnailUrl } : null,
      error: Array.isArray(payload.errors) ? payload.errors.join(' | ').slice(0, 600) : 'Download blocked',
      updatedAt: now,
    }, { merge: true });
    return { ok: true, status: 'needs_mp4_fallback' };
  }

  if (event === 'failed') {
    await ref.set({
      status: 'error',
      stepMessage: 'Reel ingestion failed',
      error: String(payload.error || 'Unknown worker error').slice(0, 800),
      updatedAt: now,
    }, { merge: true });
    return { ok: true };
  }

  if (event === 'finalize_extraction') {
    await ref.set({
      status: 'enriching',
      stepMessage: 'Researching mentioned GitHub repos & websites...',
      mediaDeleted: true,
      updatedAt: now,
    }, { merge: true });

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

    return { ok: true, sourceId: merged.sourceId, linkedNodeIds: merged.linkedNodeIds };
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
      model: 'gemini-2.5-flash',
      temperature: 0.1,
      max_tokens: 4000,
      jsonMode: true,
      timeoutMs: 55000,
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
      const vis = await callLLMWithVision({
        messages: [{ role: 'user', content: 'Read all text, code, repo names, and tools shown on this Instagram Reel thumbnail.' }],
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

async function listJobs(userId, limit = 25) {
  const col = jobCol(userId);
  const snap = await col.orderBy('createdAt', 'desc').limit(limit).get().catch(() => col.get());
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function deleteJob(userId, jobId) {
  await jobCol(userId).doc(jobId).delete();
  return { deleted: true, jobId };
}

module.exports = {
  enqueueReels,
  handleWorkerWebhook,
  processUploadedMp4Fallback,
  processMetadataOnlyFallback,
  listJobs,
  deleteJob,
  parseReelUrls,
};
