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
  return FORMAT_SPECS[f] ? f : 'landscape';
}

function normalizeDuration(rawDur) {
  const n = Math.round(Number(rawDur) || 20);
  return Math.min(25, Math.max(15, n));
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
      format: job.format,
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
  const format = normalizeFormat(body.format);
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
    format,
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

  dispatchGitHubBragWorkflow(initialRecord, baseUrl).catch(async (err) => {
    console.error('[bragService] Dispatch error:', err.message);
    await persistJob(userId, jobId, {
      status: 'failed',
      error: err.message,
      finishedAt: new Date().toISOString(),
      progress: { phase: 0, label: `Dispatch error: ${err.message}`, done: 0, total: 5 },
    });
  });

  return initialRecord;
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

async function deleteBragJob(userId, jobId) {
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
  const { width, height } = FORMAT_SPECS[opts.format] || FORMAT_SPECS.landscape;
  const dur = opts.durationSec || 20;
  const s1 = Number((dur * 0.2).toFixed(2));
  const s2 = Number((dur * 0.3).toFixed(2));
  const s3 = Number((dur * 0.3).toFixed(2));
  const s4 = Number((dur - s1 - s2 - s3).toFixed(2));

  const title = (siteMeta.title || 'Project Launch').split('|')[0].split('—')[0].trim().slice(0, 48);
  const tagline = (siteMeta.tagline || siteMeta.description || 'Built for real workflows.').slice(0, 110);
  const highlights = (siteMeta.highlights || []).slice(0, 3);
  while (highlights.length < 3) {
    highlights.push(
      highlights.length === 0 ? 'Real product experience' :
      highlights.length === 1 ? 'Fast & focused execution' :
      'Ready to explore today'
    );
  }

  const bg = siteMeta.colors?.background || '#0E1420';
  const ink = siteMeta.colors?.text || '#F6EFE2';
  const accent = siteMeta.colors?.accent || '#DF7F25';
  const host = (() => { try { return new URL(opts.url).hostname.replace(/^www\./, ''); } catch { return opts.url; } })();
  const heroImg = siteMeta.screenshots?.[0] || siteMeta.images?.[0] || '';
  const imgTag = heroImg ? `<img class="bg-photo" src="${escHtml(heroImg)}" alt="Product view" />` : '';

  const makeTemplate = (id, bodyHtml, scriptBody) => `<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: ${bg}; color: ${ink}; font-family: "Outfit", sans-serif; }
    .bg-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0.28; }
    .scrim { position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, rgba(14,20,32,0.55), rgba(14,20,32,0.92)); }
    .stage { position: relative; z-index: 2; width: 100%; height: 100%; padding: 84px 110px; display: flex; flex-direction: column; justify-content: center; gap: 28px; }
    .kicker { font-size: 28px; letter-spacing: 0.14em; text-transform: uppercase; color: ${accent}; font-weight: 600; }
    .h1 { font-family: "Playfair Display", Georgia, serif; font-size: ${width < 1200 ? '68px' : '96px'}; font-weight: 600; line-height: 1.08; color: ${ink}; }
    .sub { font-size: 34px; line-height: 1.38; color: ${ink}; opacity: 0.92; max-width: 1400px; }
    .cards { display: grid; grid-template-columns: ${width < 1200 ? '1fr' : 'repeat(3, 1fr)'}; gap: 24px; }
    .card { background: rgba(14,20,32,0.88); border: 1.5px solid rgba(255,255,255,0.24); border-radius: 12px; padding: 30px; font-size: 30px; line-height: 1.35; color: ${ink}; }
    .pill { display: inline-block; align-self: flex-start; padding: 16px 34px; border-radius: 8px; background: ${accent}; color: #111827; font-size: 30px; font-weight: 600; }
  </style>
  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">
    ${imgTag}
    <div class="scrim"></div>
    <div class="stage">${bodyHtml}</div>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      ${scriptBody}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>`;

  return {
    bragPlanMd: `# Brag Plan: ${title}\n\n- URL: ${opts.url}\n- Tone: ${opts.tone}\n- Format: ${opts.format} (${width}x${height})\n- Duration: ${dur}s\n`,
    shareCopy: `${title} — ${tagline}\n${opts.url}`,
    musicTrack: MUSIC_BY_TONE[opts.tone] || MUSIC_BY_TONE.cinematic,
    scenes: [
      {
        id: 'hook',
        duration: s1,
        html: makeTemplate(
          'hook',
          `<div class="kicker">${escHtml(host)}</div><h1 id="hook-h1" class="h1">${escHtml(title)}</h1>`,
          `tl.fromTo("#hook-h1", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "power4.out" }, 0.15);`
        ),
      },
      {
        id: 'reveal',
        duration: s2,
        html: makeTemplate(
          'reveal',
          `<div class="kicker">THE OFFERING</div><h2 id="rev-h2" class="h1" style="font-size:${width < 1200 ? '56px' : '72px'}">${escHtml(tagline)}</h2>`,
          `tl.fromTo("#rev-h2", { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, 0.1);`
        ),
      },
      {
        id: 'highlights',
        duration: s3,
        html: makeTemplate(
          'highlights',
          `<div class="kicker">WHAT STANDS OUT</div><div class="cards">${highlights
            .map((h, idx) => `<div id="hl-${idx}" class="card">${escHtml(h)}</div>`)
            .join('')}</div>`,
          highlights
            .map((_, idx) => `tl.fromTo("#hl-${idx}", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.35, ease: "power3.out" }, ${0.15 + idx * 0.55});`)
            .join('\n')
        ),
      },
      {
        id: 'outro',
        duration: s4,
        html: makeTemplate(
          'outro',
          `<h1 id="out-h1" class="h1">${escHtml(title)}</h1><p id="out-sub" class="sub">${escHtml(tagline)}</p><div id="out-pill" class="pill">${escHtml(host)}</div>`,
          `tl.fromTo("#out-h1", { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.35, ease: "expo.out" }, 0.05);
           tl.fromTo("#out-sub", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3, ease: "power3.out" }, 0.25);
           tl.fromTo("#out-pill", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3, ease: "power3.out" }, 0.4);`
        ),
      },
    ],
  };
}

/**
 * Uses Bob's Builder LLM pool to plan and author a Hyperframes composition from captured site data.
 */
async function generateBragCompositionWithLLM(siteMeta, opts) {
  const spec = FORMAT_SPECS[opts.format] || FORMAT_SPECS.landscape;
  const dur = opts.durationSec || 20;
  const toneDesc = opts.customTone ? `${opts.tone} (${opts.customTone})` : opts.tone;

  const systemPrompt = `You are /brag + HyperFrames director. Given extracted website data, design a sharp ${dur}s (${spec.width}x${spec.height}, 30fps) launch video in the "${toneDesc}" tone.
STRICT RULES:
1. Grounding: Use ONLY real claims, product names, copy, colors, and asset paths provided in the input. NEVER invent fake pricing, customer testimonials, or metrics.
2. Hyperframes Contract for EVERY scene HTML:
   - Wrap everything inside <template><style>...</style><div id="root" data-composition-id="<id>" data-width="${spec.width}" data-height="${spec.height}">...</div><script>...</script></template>.
   - Style #root with position: absolute; inset: 0; overflow: hidden;
   - Use ONLY bundled fonts ("Playfair Display", "Outfit", "Inter", "Space Mono", "EB Garamond") so no external font fetch fails.
   - Build ONE paused timeline: const tl = gsap.timeline({ paused: true }); and assign window.__timelines["<id>"] = tl; AT THE END.
   - Use tl.fromTo(...), NEVER tl.from(...).
   - All text must be >= 28px font-size, high contrast (WCAG AA >= 4.5:1 on solid/dark card surfaces), and stay inside safe padding (72px 100px).
   - Frame 0 of scene 1 ("hook") must already paint a visible background + badge/mark (no blank frame 0).
   - Last line of final scene ("outro") must enter by 0.6s and hold steady for >= 2.0s until end.
   - Reference local assets as "assets/..." (no leading slash).
3. Return ONLY valid JSON with this exact schema:
{
  "bragPlanMd": "markdown plan string",
  "shareCopy": "1-3 punchy sentences + URL",
  "musicTrack": "one of: happy-beats-business-moves-vol-1-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-9-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-10-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-11-by-ende-dot-app.mp3 | happy-beats-business-moves-vol-12-by-ende-dot-app.mp3",
  "scenes": [
    { "id": "hook", "duration": 4.0, "html": "<template>...</template>" },
    { "id": "reveal", "duration": 5.0, "html": "<template>...</template>" },
    { "id": "highlights", "duration": 6.5, "html": "<template>...</template>" },
    { "id": "outro", "duration": 4.5, "html": "<template>...</template>" }
  ]
}
Ensure scene durations sum to exactly ${dur} seconds.`;

  const userPrompt = JSON.stringify({
    url: opts.url,
    tone: toneDesc,
    format: opts.format,
    width: spec.width,
    height: spec.height,
    durationSec: dur,
    siteMeta,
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
        maxTokens: 3200,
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
        maxTokens: 3200,
        temperature: 0.35,
      });
    }

    const parsed = parseJsonResponse(resp?.content || resp?.text || '');
    if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length >= 3) {
      // Sanitize scene structure & normalize durations to exact target
      const cleanScenes = parsed.scenes
        .filter((s) => s && s.id && typeof s.html === 'string' && s.html.includes('<template>'))
        .map((s) => ({
          id: String(s.id).replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase(),
          duration: Math.max(2.5, Number(s.duration) || 4),
          html: s.html,
        }));

      if (cleanScenes.length >= 3) {
        const sum = cleanScenes.reduce((acc, s) => acc + s.duration, 0);
        if (Math.abs(sum - dur) > 0.2) {
          const last = cleanScenes[cleanScenes.length - 1];
          last.duration = Math.max(3.0, Number((last.duration + (dur - sum)).toFixed(2)));
        }
        return {
          bragPlanMd: parsed.bragPlanMd || `# Brag Plan\nURL: ${opts.url}\nTone: ${toneDesc}`,
          shareCopy: parsed.shareCopy || `${siteMeta.title || opts.url}\n${opts.url}`,
          musicTrack: parsed.musicTrack || MUSIC_BY_TONE[opts.tone] || MUSIC_BY_TONE.cinematic,
          scenes: cleanScenes,
        };
      }
    }
  } catch (err) {
    console.warn('[bragService] LLM composition failed, using deterministic fallback:', err.message);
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
        'Fix the reported Hyperframes check errors in the scene HTML templates. Return ONLY JSON: {"scenes":[{"id":"...","duration":...,"html":"<template>...</template>"}]}. Keep all <template>, #root, and window.__timelines["<id>"] contracts intact.',
    },
    {
      role: 'user',
      content: JSON.stringify({ checkReport, scenes }),
    },
  ];
  try {
    let resp;
    try {
      resp = await llmService.callLLM({ persona: 'builder', role: 'builder', messages, maxTokens: 3200, temperature: 0.2 });
    } catch {
      resp = await llmService.callLLM({ role: 'seo', useGeminiPool: true, messages, maxTokens: 3200, temperature: 0.2 });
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
  const spec = FORMAT_SPECS[opts.format] || FORMAT_SPECS.landscape;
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
    audioTags.push(`      <audio
        id="bg-music"
        class="clip"
        data-start="0"
        data-duration="${Number(dur.toFixed(2))}"
        data-track-index="2"
        data-volume="0.34"
        data-fade-in="0.4"
        data-fade-out="1.2"
        src="assets/music/${musicTrack}"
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
    <meta name="viewport" content="${spec.width}, height=${spec.height}" />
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
    await persistJob(userId, jobId, {
      status: 'running',
      progress: {
        phase: Number(payload.phase || existing?.progress?.phase || 1),
        label: payload.stepMessage || 'Processing...',
        done: Number(payload.phase || existing?.progress?.done || 1),
        total: 5,
      },
    });
    return { ok: true };
  }

  if (event === 'compose_request') {
    const opts = {
      url: existing?.url || payload.url,
      tone: existing?.tone || payload.tone || 'cinematic',
      customTone: existing?.customTone || payload.customTone || '',
      format: existing?.format || payload.format || 'landscape',
      durationSec: existing?.durationSec || Number(payload.durationSec || 20),
      noMusic: existing?.noMusic ?? Boolean(payload.noMusic),
      noSfx: existing?.noSfx ?? Boolean(payload.noSfx),
    };

    await persistJob(userId, jobId, {
      progress: { phase: 3, label: 'Phase 3: AI planning & Hyperframes composition...', done: 3, total: 5 },
    });

    const composed = await generateBragCompositionWithLLM(payload.siteMeta || {}, opts);
    const indexHtml = buildRootIndexHtml(opts, composed.scenes, composed.musicTrack);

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
    await persistJob(userId, jobId, {
      status: 'done',
      finishedAt: new Date().toISOString(),
      videoUrl: payload.videoUrl || null,
      posterUrl: payload.posterUrl || null,
      shareCopy: payload.shareCopy || existing?.shareCopy || null,
      planMd: payload.planMd || existing?.planMd || null,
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
};
