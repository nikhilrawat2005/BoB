/**
 * /brag Launch Video Studio Orchestrator Service
 * ----------------------------------------------
 * Coordinates launch video jobs for Builder HQ:
 * - Persists job state in Firestore + mirrors to Supabase (brag_jobs) when configured
 * - Dispatches 16GB GitHub Actions runner (.github/workflows/brag-video.yml)
 * - Uses Bob's Builder OpenRouter / Gemini LLM pool to craft grounded brag plans,
 *   Hyperframes HTML/GSAP scenes, share copy, and automated check-error repairs.
 */

const crypto = require('crypto');
const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');
const {
  isSupabaseConfigured,
  upsertBragJobInSupabase,
  deleteBragJobInSupabase,
  getBragJobFromSupabase,
  listBragJobsFromSupabase,
} = require('../config/supabase');
const llmService = require('./llmService');
const cloudinary = require('../config/cloudinary');
const { masterBragPrompt } = require('./bragPromptMaster');
const { renderBragSceneTemplates } = require('./bragTemplates');
const bragDirector = require('./bragDirector');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_BRAG_WORKFLOW = process.env.GITHUB_BRAG_WORKFLOW || 'brag-video.yml';

const TONE_PRESETS = new Set([
  'default',
  'polished',
  'yc-parody',
  'chaotic',
  'deadpan',
  'cinematic',
  'app-store',
]);

const FORMAT_SPECS = {
  landscape: { width: 1920, height: 1080, label: 'Landscape (16:9)' },
  vertical: { width: 1080, height: 1920, label: 'Vertical (9:16)' },
  square: { width: 1080, height: 1080, label: 'Square (1:1)' },
};

const MUSIC_BY_TONE = {
  cinematic: 'happy-beats-business-moves-vol-12-by-ende-dot-app.mp3',
  polished: 'happy-beats-business-moves-vol-12-by-ende-dot-app.mp3',
  deadpan: 'happy-beats-business-moves-vol-12-by-ende-dot-app.mp3',
  default: 'happy-beats-business-moves-vol-1-by-ende-dot-app.mp3',
  'app-store': 'happy-beats-business-moves-vol-1-by-ende-dot-app.mp3',
  'yc-parody': 'happy-beats-business-moves-vol-11-by-ende-dot-app.mp3',
  chaotic: 'happy-beats-business-moves-vol-10-by-ende-dot-app.mp3',
};

const CREDITS_LINE = 'Music: Sascha Ende, ende.app (CC BY 4.0) · SFX: Kenney (CC0)';

function normalizeTargetUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Website or GitHub URL is required');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new Error('Invalid URL provided');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http/https URLs are supported');
  }
  return parsed.toString();
}

function normalizeTone(rawTone) {
  const t = String(rawTone || 'cinematic').trim().toLowerCase();
  return TONE_PRESETS.has(t) ? t : 'cinematic';
}

function normalizeFormat(rawFormat) {
  const f = String(rawFormat || 'landscape').trim().toLowerCase();
  if (f === 'horizontal' || f === '16:9') return 'landscape';
  if (f === 'portrait' || f === '9:16') return 'vertical';
  if (f === '1:1') return 'square';
  return FORMAT_SPECS[f] ? f : 'landscape';
}

function resolveFormatSpec(opts = {}) {
  const base = FORMAT_SPECS[normalizeFormat(opts.format)] || FORMAT_SPECS.landscape;
  const rawW = Number(opts.width);
  const rawH = Number(opts.height);
  if (Number.isFinite(rawW) && Number.isFinite(rawH) && rawW >= 480 && rawH >= 480) {
    const clampEven = (n) => Math.max(480, Math.min(2160, Math.round(n / 2) * 2));
    return { width: clampEven(rawW), height: clampEven(rawH), label: 'Custom' };
  }
  return base;
}

function normalizeDuration(rawDur) {
  const n = Math.round(Number(rawDur) || 20);
  return Math.min(60, Math.max(15, n));
}

function buildJobId() {
  return `brag_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function resolveCallbackUrl(baseUrl) {
  const orchestrator = (process.env.RENDER_ORCHESTRATOR_URL || '').trim().replace(/\/$/, '');
  const publicBase = (process.env.PUBLIC_BOB_BASE_URL || '').trim().replace(/\/$/, '');
  const origin = orchestrator || publicBase || String(baseUrl || '').replace(/\/$/, '');
  return `${origin}/api/brag/webhook`;
}

async function persistJob(userId, jobId, patch) {
  let stored = { jobId, userId, ...patch };
  if (db) {
    try {
      const ref = db.collection('users').doc(userId).collection('brag_jobs').doc(jobId);
      await ref.set(patch, { merge: true });
      const snap = await ref.get();
      if (snap.exists) stored = snap.data();
    } catch (fsErr) {
      console.warn('[bragService] Firestore persist fallback to Supabase:', fsErr.message);
    }
  }
  if (isSupabaseConfigured()) {
    await upsertBragJobInSupabase(stored);
  }
  return stored;
}

async function dispatchGitHubBragWorkflow(job, baseUrl) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured — cannot dispatch GitHub 16GB runner.');
  }

  const callbackUrl = resolveCallbackUrl(baseUrl);
  const dispatchUrl = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_BRAG_WORKFLOW}/dispatches`;
  const reqBody = JSON.stringify({
    ref: GITHUB_BRANCH,
    inputs: {
      jobId: job.jobId,
      userId: job.userId,
      url: job.url,
      tone: job.tone,
      customTone: job.customTone || '',
      customPrompt: String(job.customPrompt || '').slice(0, 4000),
      format: job.format,
      width: job.width ? String(job.width) : '',
      height: job.height ? String(job.height) : '',
      duration: String(job.durationSec),
      noMusic: String(Boolean(job.noMusic)),
      noSfx: String(Boolean(job.noSfx)),
      callbackUrl,
    },
  });

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await httpFetch(dispatchUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          'User-Agent': 'bob-backend-orchestrator',
        },
        body: reqBody,
      });

      if (res.status === 204 || res.ok) {
        await persistJob(job.userId, job.jobId, {
          status: 'running',
          workerDispatched: true,
          progress: {
            phase: 1,
            label: 'Phase 1: GitHub 16GB Runner booting Hyperframes + FFmpeg...',
            done: 1,
            total: 5,
          },
        });
        return { ok: true, dispatched: true };
      }

      const errText = await res.text().catch(() => '');
      lastErr = new Error(`GitHub dispatch failed (HTTP ${res.status}): ${errText.slice(0, 300)}`);
      if (res.status >= 400 && res.status < 500) break;
    } catch (netErr) {
      lastErr = netErr;
      console.warn(`[bragService] GitHub dispatch attempt ${attempt}/3 error:`, netErr.message);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
    }
  }

  throw lastErr || new Error('GitHub dispatch failed after retries');
}

async function startBragJob(userId, body = {}, baseUrl = '') {
  const url = normalizeTargetUrl(body.url);
  const tone = normalizeTone(body.tone);
  const customTone = String(body.customTone || '').trim().slice(0, 200);
  const customPrompt = String(body.customPrompt || body.description || '').trim().slice(0, 4000);
  const format = normalizeFormat(body.format);
  const customSpec = resolveFormatSpec({ format, width: body.width, height: body.height });
  const durationSec = normalizeDuration(body.duration);
  const noMusic = Boolean(body.noMusic);
  const noSfx = Boolean(body.noSfx);
  const jobId = buildJobId();

  const initialRecord = {
    jobId,
    userId,
    url,
    tone,
    customTone: customTone || null,
    customPrompt: customPrompt || null,
    format,
    width: customSpec.width,
    height: customSpec.height,
    durationSec,
    noMusic,
    noSfx,
    status: 'running',
    workerDispatched: false,
    progress: {
      phase: 0,
      label: 'Dispatching GitHub 16GB Runner...',
      done: 0,
      total: 5,
    },
    startedAt: new Date().toISOString(),
    finishedAt: null,
    videoUrl: null,
    posterUrl: null,
    shareCopy: null,
    planMd: null,
    creditsLine: CREDITS_LINE,
    sizeBytes: null,
    storageProvider: null,
    error: null,
  };

  await persistJob(userId, jobId, initialRecord);

  try {
    await dispatchGitHubBragWorkflow(initialRecord, baseUrl);
  } catch (err) {
    console.error('[bragService] Dispatch error:', err.message);
    await persistJob(userId, jobId, {
      status: 'failed',
      error: err.message,
      finishedAt: new Date().toISOString(),
      progress: { phase: 0, label: `Dispatch error: ${err.message}`, done: 0, total: 5 },
    });
    throw err;
  }

  return { ...initialRecord, workerDispatched: true };
}

async function getBragJob(userId, jobId) {
  if (db) {
    try {
      const snap = await db.collection('users').doc(userId).collection('brag_jobs').doc(jobId).get();
      if (snap.exists) return snap.data();
    } catch (err) {
      console.warn('[bragService] Firestore getBragJob fallback:', err.message);
    }
  }
  if (isSupabaseConfigured()) {
    return await getBragJobFromSupabase(userId, jobId);
  }
  return null;
}

async function listBragJobs(userId, limit = 20) {
  if (db) {
    try {
      const snap = await db
        .collection('users')
        .doc(userId)
        .collection('brag_jobs')
        .orderBy('startedAt', 'desc')
        .limit(limit)
        .get();
      return snap.docs.map((d) => d.data());
    } catch (err) {
      console.warn('[bragService] Firestore listBragJobs fallback:', err.message);
    }
  }
  if (isSupabaseConfigured()) {
    return await listBragJobsFromSupabase(userId, limit);
  }
  return [];
}

function extractCloudinaryPublicId(url) {
  const m = String(url || '').match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?(?:\?.*)?$/i);
  return m ? decodeURIComponent(m[1]) : null;
}

async function deleteBragJob(userId, jobId) {
  const existing = await getBragJob(userId, jobId).catch(() => null);
  const cloudinaryConfigured = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
  const usedCloudinary =
    existing?.storageProvider === 'cloudinary' ||
    /res\.cloudinary\.com/i.test(existing?.videoUrl || '') ||
    /res\.cloudinary\.com/i.test(existing?.posterUrl || '');

  if (cloudinaryConfigured && (usedCloudinary || !isSupabaseConfigured())) {
    const videoPublicId = extractCloudinaryPublicId(existing?.videoUrl) || `bob_brag/${userId}/brag_${jobId}`;
    const posterPublicId = extractCloudinaryPublicId(existing?.posterUrl) || `bob_brag/${userId}/brag_poster_${jobId}`;
    await Promise.all([
      cloudinary.uploader.destroy(videoPublicId, { resource_type: 'video' }).catch((e) => {
        console.warn('[bragService] Cloudinary video destroy warning:', e.message);
      }),
      cloudinary.uploader.destroy(posterPublicId, { resource_type: 'image' }).catch((e) => {
        console.warn('[bragService] Cloudinary poster destroy warning:', e.message);
      }),
    ]);
  }

  if (db) {
    try {
      await db.collection('users').doc(userId).collection('brag_jobs').doc(jobId).delete();
    } catch (err) {
      console.warn('[bragService] Firestore deleteBragJob warning:', err.message);
    }
  }
  if (isSupabaseConfigured()) {
    await deleteBragJobInSupabase(jobId, userId);
  }
  return true;
}

async function getBragSummaryForHQ(userId) {
  const jobs = await listBragJobs(userId, 5).catch(() => []);
  return {
    count: jobs.length,
    completed: jobs.filter((j) => j.status === 'done').length,
    running: jobs.filter((j) => j.status === 'running' || j.status === 'queued').length,
    items: jobs.map((j) => ({
      id: j.jobId,
      url: j.url,
      tone: j.tone,
      format: j.format,
      status: j.status,
      videoUrl: j.videoUrl || null,
      posterUrl: j.posterUrl || null,
      startedAt: j.startedAt,
    })),
  };
}

function parseJsonResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Deterministic fallback scenes if LLM JSON output is malformed or unavailable.
 */
function buildFallbackComposition(siteMeta, opts) {
  const spec = resolveFormatSpec(opts);
  const dur = opts.durationSec || 20;

  const title = (siteMeta.title || 'Project Launch').split('|')[0].split('—')[0].trim().slice(0, 54);
  const tagline = (siteMeta.tagline || siteMeta.description || 'Built for real workflows.').slice(0, 120);
  const highlights = (siteMeta.highlights || []).slice(0, 3);
  while (highlights.length < 3) {
    highlights.push(
      highlights.length === 0 ? 'Real product experience' :
      highlights.length === 1 ? 'Fast & focused execution' :
      'Ready to explore today'
    );
  }

  const host = (() => { try { return new URL(opts.url).hostname.replace(/^www\./, ''); } catch { return opts.url; } })();

  const storyboard = {
    hook: {
      kicker: host,
      headline: title,
      subline: '',
      assetIndex: 0,
    },
    reveal: {
      kicker: 'THE OFFERING',
      headline: tagline,
      body: '',
      assetIndex: 1,
    },
    highlights: highlights.map((h, idx) => ({
      title: String(h).slice(0, 72),
      detail: '',
      assetIndex: idx + 1,
    })),
    outro: {
      headline: title,
      subline: tagline,
      cta: host,
      assetIndex: 2,
    },
  };

  const rendered = renderBragSceneTemplates(storyboard, siteMeta, opts, spec);
  return {
    bragPlanMd: `# Brag Plan: ${title}\n\n- URL: ${opts.url}\n- Tone: ${opts.tone}\n- Format: ${opts.format} (${spec.width}x${spec.height})\n- Duration: ${dur}s\n`,
    shareCopy: `${title} — ${tagline}\n${opts.url}`,
    musicTrack: MUSIC_BY_TONE[opts.tone] || MUSIC_BY_TONE.cinematic,
    indexHtml: rendered.indexHtml,
    scenes: rendered.scenes,
  };
}

/**
 * Uses Bob's Builder LLM pool to plan a lightweight Storyboard JSON from captured site data
 * (and optional mastered user prompt), then renders deterministic high-craft Hyperframes templates.
 */
async function generateBragCompositionWithLLM(siteMeta, opts) {
  const spec = resolveFormatSpec(opts);
  const dur = opts.durationSec || 20;
  const toneDesc = opts.customTone ? `${opts.tone} (${opts.customTone})` : opts.tone;

  let masteredBrief = opts.masteredBrief || null;
  if (!masteredBrief && opts.customPrompt) {
    masteredBrief = await masterBragPrompt({
      userDescription: opts.customPrompt,
      url: opts.url,
      siteMeta,
      tone: opts.tone,
      customTone: opts.customTone,
      format: opts.format,
      durationSec: dur,
    });
  }

  const assetCount = Math.max(1, (siteMeta.screenshots?.length || 0) + (siteMeta.images?.length || 0));

  const systemPrompt = `You are /brag + HyperFrames director. Given extracted website data (and an optional Mastered Director Brief), design a sharp ${dur}s (${spec.width}x${spec.height}) launch video storyboard in the "${toneDesc}" tone.
STRICT RULES:
1. Grounding: Use ONLY real claims, product names, and copy provided in siteMeta or masteredBrief. NEVER invent fake pricing, testimonials, or metrics.
2. Concise Mobile-Readable Copy:
   - hook.headline: <= 7 words
   - reveal.headline: <= 12 words
   - highlights: exactly 3 items, each title <= 8 words and detail <= 12 words
   - outro.cta: <= 5 words
3. Visual Diversity: You have ${assetCount} visual assets indexed 0..${assetCount - 1}. Assign distinct assetIndex integers across hook, reveal, highlights, and outro where available.
4. Return ONLY valid JSON with this exact compact schema (NO HTML/CSS):
{
  "bragPlanMd": "short markdown plan",
  "shareCopy": "1-3 punchy sentences + URL",
  "musicTrack": "one of: happy-beats-business-moves-vol-1-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-9-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-10-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-11-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-12-by-ende-dot-app.mp3",
  "storyboard": {
    "hook": { "kicker": "...", "headline": "...", "subline": "...", "assetIndex": 0 },
    "reveal": { "kicker": "...", "headline": "...", "body": "...", "assetIndex": 1 },
    "highlights": [
      { "title": "...", "detail": "...", "assetIndex": 1 },
      { "title": "...", "detail": "...", "assetIndex": 2 },
      { "title": "...", "detail": "...", "assetIndex": 3 }
    ],
    "outro": { "headline": "...", "subline": "...", "cta": "...", "assetIndex": 2 }
  }
}`;

  const userPrompt = JSON.stringify({
    url: opts.url,
    tone: toneDesc,
    format: opts.format,
    durationSec: dur,
    masteredBrief,
    siteMeta: {
      title: siteMeta.title || '',
      tagline: siteMeta.tagline || '',
      description: (siteMeta.description || '').slice(0, 350),
      highlights: (siteMeta.highlights || []).slice(0, 6),
      logos: siteMeta.logos || [],
      screenshots: siteMeta.screenshots || [],
      images: siteMeta.images || [],
    },
  });

  try {
    let resp;
    try {
      resp = await llmService.callLLM({
        persona: 'builder',
        role: 'builder',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 1600,
        temperature: 0.35,
      });
    } catch (orErr) {
      console.warn('[bragService] OpenRouter pool failed, falling back to Gemini burst pool:', orErr.message);
      resp = await llmService.callLLM({
        role: 'seo',
        useGeminiPool: true,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 1600,
        temperature: 0.35,
      });
    }

    const parsed = parseJsonResponse(resp?.content || resp?.text || '');
    if (parsed && parsed.storyboard && parsed.storyboard.hook && Array.isArray(parsed.storyboard.highlights)) {
      const rendered = renderBragSceneTemplates(parsed.storyboard, siteMeta, opts, spec);
      const cleanShare = String(parsed.shareCopy || `${siteMeta.title || opts.url}\n${opts.url}`)
        .replace(/\[(?:a|span|p|h[1-6]|div|button|li)\]\s*/gi, '')
        .trim();
      return {
        bragPlanMd: parsed.bragPlanMd || `# Brag Plan\nURL: ${opts.url}\nTone: ${toneDesc}`,
        shareCopy: cleanShare,
        musicTrack: parsed.musicTrack || MUSIC_BY_TONE[opts.tone] || MUSIC_BY_TONE.cinematic,
        masteredBrief,
        indexHtml: rendered.indexHtml,
        scenes: rendered.scenes,
      };
    }
  } catch (err) {
    console.warn('[bragService] LLM storyboard failed, using deterministic high-craft fallback:', err.message);
  }

  return buildFallbackComposition(siteMeta, opts);
}

/**
 * Attempts a single LLM repair pass if `hyperframes check` reports errors.
 */
async function repairCompositionWithLLM(checkReport, scenes) {
  const messages = [
    {
      role: 'system',
      content:
        'Fix the reported Hyperframes check errors in the scene HTML templates. Return ONLY JSON: {"scenes":[{"id":"...","duration":...,"html":"<template>...</template>"}]}. Keep all <template>, [data-composition-id], and window.__timelines["<id>"] contracts intact.',
    },
    {
      role: 'user',
      content: JSON.stringify({ checkReport, scenes }),
    },
  ];
  try {
    let resp;
    try {
      resp = await llmService.callLLM({ persona: 'builder', role: 'builder', model: llmService.strongModelName(), messages, max_tokens: 4000, temperature: 0.2 });
    } catch {
      resp = await llmService.callLLM({ role: 'seo', useGeminiPool: true, messages, max_tokens: 4000, temperature: 0.2 });
    }
    const parsed = parseJsonResponse(resp?.content || resp?.text || '');
    if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
      return parsed.scenes;
    }
  } catch (err) {
    console.warn('[bragService] Repair LLM error:', err.message);
  }
  return null;
}

/**
 * Builds deterministic root index.html assembling scenes + music + SFX.
 */
function buildRootIndexHtml(opts, scenes, musicTrack) {
  const spec = resolveFormatSpec(opts);
  const dur = scenes.reduce((acc, s) => acc + Number(s.duration || 0), 0);

  let cursor = 0;
  const sceneHosts = scenes.map((s, idx) => {
    const start = Number(cursor.toFixed(2));
    const d = Number(Number(s.duration).toFixed(2));
    cursor += d;
    return `      <div
        id="${s.id}"
        class="clip"
        data-composition-id="${s.id}"
        data-composition-src="compositions/${s.id}.html"
        data-start="${start}"
        data-duration="${d}"
        data-track-index="1"
        data-track-kind="graphics"
        data-width="${spec.width}"
        data-height="${spec.height}"
      ></div>`;
  });

  const audioTags = [];
  if (!opts.noMusic && musicTrack) {
    const cleanMusicSrc = String(musicTrack).startsWith('assets/music/') ? musicTrack : `assets/music/${musicTrack}`;
    audioTags.push(`      <audio
        id="bg-music"
        class="clip"
        data-start="0"
        data-duration="${Number(dur.toFixed(2))}"
        data-track-index="2"
        data-volume="0.34"
        data-fade-in="0.4"
        data-fade-out="1.2"
        src="${cleanMusicSrc}"
      ></audio>`);
  }

  if (!opts.noSfx && scenes.length >= 2) {
    let t = 0;
    scenes.forEach((s, i) => {
      if (i > 0) {
        const isLast = i === scenes.length - 1;
        const sfxFile = isLast
          ? 'assets/sfx/impact/impactBell_heavy_000.ogg'
          : 'assets/sfx/impact/impactSoft_medium_001.ogg';
        const sfxDur = isLast ? '1.2' : '0.19';
        audioTags.push(`      <audio
        id="sfx-scene-${i}"
        class="clip"
        data-start="${Math.max(0, Number((t - 0.03).toFixed(2)))}"
        data-duration="${sfxDur}"
        data-track-index="3"
        data-volume="${isLast ? '0.70' : '0.62'}"
        src="${sfxFile}"
      ></audio>`);
      }
      t += Number(s.duration || 0);
    });
  }

  return `<!doctype html>
<html
  lang="en"
  data-composition-variables='[
    {"id":"color-ground","type":"color","label":"Background","default":"#141C2B"},
    {"id":"color-ink","type":"color","label":"Text","default":"#F6EFE2"},
    {"id":"color-accent","type":"color","label":"Accent","default":"#DF7F25"}
  ]'
>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${spec.width}, initial-scale=1" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${spec.width}px; height: ${spec.height}px; overflow: hidden; background: #141C2B; }
      #root { position: relative; width: ${spec.width}px; height: ${spec.height}px; overflow: hidden; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${Number(dur.toFixed(2))}" data-width="${spec.width}" data-height="${spec.height}">
${sceneHosts.join('\n')}
${audioTags.join('\n')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>`;
}

async function handleWorkerWebhook(payload = {}) {
  const { event, jobId, userId } = payload;
  if (!jobId || !userId) {
    throw new Error('Missing jobId or userId in webhook payload');
  }

  const existing = await getBragJob(userId, jobId);

  if (event === 'progress') {
    const phaseMap = { inspecting: 1, planning: 2, composing: 3, checking: 4, rendering: 4, uploading: 5 };
    const phaseNum = typeof payload.phase === 'number'
      ? payload.phase
      : (phaseMap[String(payload.phase || '').toLowerCase()] || Number(payload.phase) || Number(existing?.progress?.phase || 1));
    await persistJob(userId, jobId, {
      status: 'running',
      progress: {
        phase: phaseNum,
        label: payload.stepMessage || 'Processing...',
        done: phaseNum,
        total: 5,
      },
    });
    return { ok: true };
  }

  if (event === 'plan_request') {
    await persistJob(userId, jobId, {
      progress: { phase: 2, label: 'Vision Director analyzing design tokens, flows & beat cues...', done: 2, total: 5 },
    });
    const plan = await bragDirector.planBragFilm({
      targetUrl: existing?.url || payload.targetUrl || payload.url,
      tone: existing?.tone || payload.tone || 'cinematic',
      customTone: existing?.customTone || payload.customTone || '',
      customPrompt: existing?.customPrompt || payload.customPrompt || '',
      format: existing?.format || payload.format || 'landscape',
      width: existing?.width || (Number(payload.width) || undefined),
      height: existing?.height || (Number(payload.height) || undefined),
      durationSec: existing?.durationSec || Number(payload.durationSec || 20),
      noMusic: existing?.noMusic ?? Boolean(payload.noMusic),
      noSfx: existing?.noSfx ?? Boolean(payload.noSfx),
      siteMeta: payload.siteMeta || {},
      musicCuesMap: payload.musicCuesMap || {},
    });
    await persistJob(userId, jobId, {
      planMd: plan.bragPlanMd,
      specMd: plan.specMd,
      compositionBriefMd: plan.compositionBriefMd,
      shareCopy: plan.shareCopy,
    });
    return { ok: true, ...plan };
  }

  if (event === 'compose_request') {
    const opts = {
      url: existing?.url || payload.targetUrl || payload.url,
      tone: existing?.tone || payload.tone || 'cinematic',
      customTone: existing?.customTone || payload.customTone || '',
      customPrompt: existing?.customPrompt || payload.customPrompt || '',
      format: existing?.format || payload.format || 'landscape',
      width: existing?.width || payload.width,
      height: existing?.height || payload.height,
      durationSec: existing?.durationSec || Number(payload.durationSec || 20),
      noMusic: existing?.noMusic ?? Boolean(payload.noMusic),
      noSfx: existing?.noSfx ?? Boolean(payload.noSfx),
    };

    await persistJob(userId, jobId, {
      progress: { phase: 3, label: 'Composing multi-scene Hyperframes templates in parallel...', done: 3, total: 5 },
    });

    if (payload.plan && Array.isArray(payload.plan.sceneSpecs)) {
      const composed = await bragDirector.composeBragScenesInParallel({
        targetUrl: opts.url,
        tone: opts.tone,
        format: opts.format,
        width: opts.width,
        height: opts.height,
        durationSec: opts.durationSec,
        noMusic: opts.noMusic,
        noSfx: opts.noSfx,
        musicDestRel: payload.musicDestRel || '',
        musicCues: payload.musicCues || null,
        siteMeta: payload.siteMeta || {},
        plan: payload.plan,
      });
      return {
        ok: true,
        indexHtml: composed.indexHtml,
        scenes: composed.scenes,
        bragPlanMd: payload.plan.bragPlanMd || existing?.planMd || '',
        shareCopy: payload.plan.shareCopy || existing?.shareCopy || '',
        musicTrack: payload.plan.musicStem || '',
      };
    }

    const optsWithMusic = {
      ...opts,
      musicDestRel: payload.musicDestRel || '',
    };
    const composed = await generateBragCompositionWithLLM(payload.siteMeta || {}, optsWithMusic);
    const chosenMusicTrack = payload.musicDestRel || composed.musicTrack;
    const indexHtml = composed.indexHtml || buildRootIndexHtml(optsWithMusic, composed.scenes, chosenMusicTrack);

    await persistJob(userId, jobId, {
      planMd: composed.bragPlanMd,
      shareCopy: composed.shareCopy,
    });

    return {
      ok: true,
      indexHtml,
      bragPlanMd: composed.bragPlanMd,
      shareCopy: composed.shareCopy,
      musicTrack: composed.musicTrack,
      scenes: composed.scenes,
    };
  }

  if (event === 'review_request') {
    await persistJob(userId, jobId, {
      progress: { phase: 4, label: 'Vision QA inspecting rendered keyframe sheets & seams...', done: 4, total: 5 },
    });
    const review = await bragDirector.reviewBragRenderWithVision({
      attempt: Number(payload.attempt || 1),
      format: existing?.format || payload.format || 'landscape',
      width: existing?.width || (Number(payload.width) || undefined),
      height: existing?.height || (Number(payload.height) || undefined),
      durationSec: existing?.durationSec || Number(payload.durationSec || 20),
      tone: existing?.tone || payload.tone || 'cinematic',
      checkReport: payload.checkReport || {},
      reviewImages: payload.reviewImages || [],
      specMd: payload.specMd || existing?.specMd || '',
      bragPlanMd: payload.bragPlanMd || existing?.planMd || '',
      siteMeta: payload.siteMeta || {},
      musicDestRel: payload.musicDestRel || '',
      musicCues: payload.musicCues || null,
      currentIndexHtml: payload.currentIndexHtml || '',
      currentScenes: payload.currentScenes || [],
    });
    if (review.reviewMd) {
      await persistJob(userId, jobId, { reviewMd: review.reviewMd });
    }
    return { ok: true, ...review };
  }

  if (event === 'repair_request') {
    const fixedScenes = await repairCompositionWithLLM(payload.checkReport, payload.scenes || []);
    if (!fixedScenes) return { ok: false };
    const opts = {
      tone: existing?.tone || 'cinematic',
      format: existing?.format || 'landscape',
      noMusic: existing?.noMusic ?? false,
      noSfx: existing?.noSfx ?? false,
    };
    const indexHtml = buildRootIndexHtml(opts, fixedScenes, payload.musicTrack);
    return { ok: true, scenes: fixedScenes, indexHtml };
  }

  if (event === 'done') {
    const combinedPlanMd = [
      payload.planMd || existing?.planMd || '',
      payload.specMd ? `\n\n---\n## Technical Spec (SPEC.md)\n${payload.specMd}` : '',
      payload.reviewMd ? `\n\n---\n## Vision QA Signoff (REVIEW.md)\n${payload.reviewMd}` : '',
    ].filter(Boolean).join('');
    await persistJob(userId, jobId, {
      status: 'done',
      finishedAt: new Date().toISOString(),
      videoUrl: payload.videoUrl || null,
      posterUrl: payload.posterUrl || null,
      shareCopy: payload.shareCopy || existing?.shareCopy || null,
      planMd: combinedPlanMd || null,
      specMd: payload.specMd || existing?.specMd || null,
      reviewMd: payload.reviewMd || existing?.reviewMd || null,
      creditsLine: payload.creditsLine || CREDITS_LINE,
      durationSec: Number(payload.durationSec || existing?.durationSec || 20),
      sizeBytes: Number(payload.sizeBytes || 0),
      storageProvider: payload.storageProvider || null,
      progress: { phase: 5, label: 'Launch video ready!', done: 5, total: 5 },
    });
    return { ok: true };
  }

  if (event === 'failed') {
    await persistJob(userId, jobId, {
      status: 'failed',
      finishedAt: new Date().toISOString(),
      error: payload.error || 'Worker failed',
      progress: { phase: 0, label: `Failed: ${payload.error || 'Worker failed'}`, done: 0, total: 5 },
    });
    return { ok: true };
  }

  return { ok: true };
}

module.exports = {
  TONE_PRESETS,
  FORMAT_SPECS,
  CREDITS_LINE,
  startBragJob,
  getBragJob,
  listBragJobs,
  deleteBragJob,
  getBragSummaryForHQ,
  handleWorkerWebhook,
  masterBragPrompt,
  buildFallbackComposition,
};
