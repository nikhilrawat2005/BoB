#!/usr/bin/env node

/**
 * Ephemeral YouTube Clipper & Shorts Editor Worker (GitHub 16GB Runner)
 * ----------------------------------------------------------------------
 * 1. Fetches video metadata + timestamped VTT captions via yt-dlp
 * 2. Calls Bob webhook (`plan_segment`) so Bob's LLM picks the best 30-58s
 *    sensible clip + viral title, hook banner, caption, and hashtags
 * 3. Downloads only the chosen clip window via yt-dlp `--download-sections`
 * 4. Edits into 1080x1920 (9:16) mid-focus vertical Short with:
 *    - Centered subject framing + subtle brightness/contrast polish
 *    - Loudness-normalized audio (`loudnorm`)
 *    - Stylized ASS burned-in subtitles in Shorts safe zone
 *    - Optional Brag-style top hook banner (first 3.5s) + animated bottom progress bar
 * 5. Uploads rendered MP4 + poster to Supabase (`clips` bucket) / Cloudinary
 * 6. Triggers Bob webhook `upload_youtube` to publish to the connected channel
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');
const { URL } = require('url');
const { sanitizeSubtitleText, dedupeRollingCaptionSegments } = require('../utils/hinglishTransliterate');

const WORKER_SECRET = process.env.CLIP_WORKER_SECRET || process.env.BRAG_WORKER_SECRET || process.env.TESTER_WORKER_SECRET || '';
const JOB_ID = process.env.JOB_ID || `clip_local_${Date.now()}`;
const USER_ID = process.env.USER_ID || 'local_user';
const SOURCE_URL = process.env.SOURCE_URL || '';
const NICHE = process.env.NICHE || 'general';
const USE_BRAG_OVERLAY = process.env.USE_BRAG_OVERLAY !== 'false';
const CALLBACK_URL = process.env.CALLBACK_URL || '';
const SKIP_YOUTUBE_UPLOAD = process.env.SKIP_YOUTUBE_UPLOAD === 'true';
const LOCAL_OUTPUT_PATH = process.env.LOCAL_OUTPUT_PATH || '';
let CLIP_PLAN = {};
try {
  CLIP_PLAN = process.env.CLIP_PLAN ? JSON.parse(process.env.CLIP_PLAN) : {};
} catch (err) {
  console.warn('[runClipJob] Ignoring invalid CLIP_PLAN JSON:', err.message);
}
const CLIP_START_SEC = Number(CLIP_PLAN.startSec ?? process.env.CLIP_START_SEC ?? '');
const CLIP_END_SEC = Number(CLIP_PLAN.endSec ?? process.env.CLIP_END_SEC ?? '');
const CLIP_TITLE = CLIP_PLAN.title || process.env.CLIP_TITLE || '';
const CLIP_HOOK = CLIP_PLAN.hook || process.env.CLIP_HOOK || '';
const CLIP_CAPTION = CLIP_PLAN.caption || process.env.CLIP_CAPTION || '';
const CLIP_HASHTAGS = Array.isArray(CLIP_PLAN.hashtags)
  ? CLIP_PLAN.hashtags.join(' ')
  : (CLIP_PLAN.hashtags || process.env.CLIP_HASHTAGS || '');
const HAS_PLANNED_CLIP = Number.isFinite(CLIP_START_SEC) && Number.isFinite(CLIP_END_SEC) && CLIP_END_SEC > CLIP_START_SEC + 8;

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_CLIPS_BUCKET = (process.env.SUPABASE_CLIPS_BUCKET || 'clips').trim();

const CLOUDINARY_CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_API_KEY = (process.env.CLOUDINARY_API_KEY || '').trim();
const CLOUDINARY_API_SECRET = (process.env.CLOUDINARY_API_SECRET || '').trim();
const YT_COOKIES_B64 = (process.env.YT_COOKIES_B64 || '').trim();
const YT_PROXY_URL = (process.env.YT_PROXY_URL || '').trim();

function postJson(targetUrl, payload, extraHeaders = {}, timeoutMs = 110000) {
  return new Promise((resolve, reject) => {
    if (!targetUrl) return resolve({ ok: true, localSkip: true });
    const parsed = new URL(targetUrl);
    const body = JSON.stringify(payload);
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'x-worker-secret': WORKER_SECRET,
          ...extraHeaders,
        },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          try {
            const json = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) return reject(new Error(json.error || `HTTP ${res.statusCode}`));
            resolve(json);
          } catch {
            if (res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 200)}`));
            resolve({ raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('Webhook request timed out')); });
    req.write(body);
    req.end();
  });
}

async function reportProgress(phase, stepMessage) {
  console.log(`[Phase ${phase}] ${stepMessage}`);
  if (!CALLBACK_URL) return;
  await postJson(CALLBACK_URL, {
    event: 'progress',
    jobId: JOB_ID,
    userId: USER_ID,
    status: 'running',
    phase,
    stepMessage,
  }).catch((e) => console.warn('[progress] warn:', e.message));
}

function parseVttTime(str) {
  const parts = String(str || '').trim().split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + parseFloat(parts[2].replace(',', '.'));
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + parseFloat(parts[1].replace(',', '.'));
  }
  return 0;
}

function parseVttToSegments(vttText) {
  const lines = String(vttText || '').split(/\r?\n/);
  const cues = [];
  let i = 0;
  let lastLineText = '';

  while (i < lines.length) {
    const line = lines[i].trim();
    const m = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})/);
    if (m) {
      const startSec = parseVttTime(m[1]);
      const endSec = parseVttTime(m[2]);
      i += 1;
      const textParts = [];
      // In WebVTT, a cue ends at a truly empty line ('') or the next timestamp header ('-->').
      // YouTube uses a single-space line (' ') as row 1 placeholder after pauses, so do not break on .trim() === ''.
      while (i < lines.length && lines[i] !== '' && !/-->/.test(lines[i])) {
        const trimmed = lines[i].trim();
        if (trimmed) textParts.push(trimmed);
        i += 1;
      }

      // Skip 10ms YouTube transition cues
      if (endSec - startSec < 0.08) {
        continue;
      }

      // YouTube rolling VTT puts previous line on row 1 and new <c>-tagged line on row 2
      const taggedLine = textParts.find((l) => /<\d{1,2}:\d{2}/.test(l) || /<c>/.test(l));
      const candidateLines = taggedLine
        ? [taggedLine]
        : textParts.filter((l) => {
            const plain = l.replace(/<[^>]+>/g, '').replace(/\[.*?\]/g, '').replace(/\s+/g, ' ').trim();
            return plain && plain !== lastLineText;
          });

      const clean = candidateLines
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .replace(/\[.*?\]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (clean && clean !== lastLineText) {
        lastLineText = clean;
        cues.push({
          startSec: Number(startSec.toFixed(2)),
          durationSec: Number(Math.max(0.25, endSec - startSec).toFixed(2)),
          text: clean,
        });
      }
      continue;
    }
    i += 1;
  }

  // Clamp rolling durations against next cue's startSec so cues never overlap
  return cues.map((cue, idx) => {
    const next = cues[idx + 1];
    let end = cue.startSec + Math.min(cue.durationSec, 3.8);
    if (next && next.startSec > cue.startSec + 0.2) {
      end = Math.min(end, next.startSec - 0.02);
    }
    return {
      ...cue,
      durationSec: Number(Math.max(0.2, end - cue.startSec).toFixed(2)),
    };
  });
}

function formatAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${rem}`;
}

function escapeAssText(txt) {
  return sanitizeSubtitleText(txt)
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatKaraokeText(text, durSec) {
  const words = escapeAssText(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const totalCs = Math.max(20, Math.round(durSec * 100));
  const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let usedCs = 0;
  return words
    .map((word, idx) => {
      const cs = idx === words.length - 1
        ? Math.max(8, totalCs - usedCs)
        : Math.max(8, Math.round((totalCs * weights[idx]) / totalWeight));
      usedCs += cs;
      return `{\\k${cs}}${word}`;
    })
    .join(' ');
}

function buildAssSubtitles(segments, clipStartSec, clipEndSec, customSubtitles = null, hookBanner = '', niche = '', layoutOpts = {}) {
  const isSplitFacecam = Boolean(layoutOpts.isSplitFacecam);
  // 16:9 main video spans y=540..1116 (standard) or y=668..1244 (gaming PiP);
  // keep subtitles cleanly below the 16:9 frame and clear of YouTube Shorts bottom UI.
  const subMarginV = isSplitFacecam ? 500 : 610;
  const subFontSize = isSplitFacecam ? 50 : 54;
  const badgeMarginV = isSplitFacecam ? 72 : 210;
  const hookMarginV = isSplitFacecam ? 132 : 275;
  const hookFontSize = isSplitFacecam ? 46 : 50;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${subFontSize},&H0015CCFA,&H00FFFFFF,&H00050811,&HC0050811,-1,0,0,0,100,100,0,0,1,5,2,2,64,64,${subMarginV},1
Style: Hook,DejaVu Sans,${hookFontSize},&H00FFFFFF,&H00FFFFFF,&H00050811,&HD0050811,-1,0,0,0,100,100,1,0,1,5,3,8,56,56,${hookMarginV},1
Style: Badge,DejaVu Sans,25,&H00F8BD38,&H00FFFFFF,&H000F172A,&H000F172A,-1,0,0,0,100,100,3,0,3,10,0,8,60,60,${badgeMarginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const clipDur = Math.max(5, clipEndSec - clipStartSec);
  const events = [];

  if (hookBanner) {
    const cleanNiche = String(niche || 'HIGHLIGHT').replace(/_/g, ' ').toUpperCase();
    const badgeLabel = `${cleanNiche}  •  CLIP`;
    const hookEnd = formatAssTime(clipDur);
    const cleanHookText = escapeAssText(hookBanner.toUpperCase()).slice(0, 44);
    events.push(`Dialogue: 2,0:00:00.00,${hookEnd},Badge,,0,0,0,,{\\fad(200,250)}${escapeAssText(badgeLabel)}`);
    events.push(`Dialogue: 2,0:00:00.00,${hookEnd},Hook,,0,0,0,,{\\fad(200,250)}${cleanHookText}`);
  }

  const subtitleEvents = [];
  if (Array.isArray(customSubtitles) && customSubtitles.length > 0) {
    const subRows = [];
    for (const sub of customSubtitles) {
      const s = Math.max(0, Number(sub.startSec || 0));
      const e = Math.min(clipDur, Math.max(s + 0.18, Number(sub.endSec || s + 1.5)));
      if (s >= clipDur || e <= s) continue;
      // Never push the next subtitle later; trim previous end if slight overlap exists
      if (subRows.length > 0 && s < subRows[subRows.length - 1].e) {
        const prev = subRows[subRows.length - 1];
        prev.e = Math.max(prev.s + 0.12, s - 0.01);
      }
      subRows.push({ s, e, text: sub.text });
    }
    for (const row of subRows) {
      const kText = formatKaraokeText(row.text, row.e - row.s);
      subtitleEvents.push(`Dialogue: 0,${formatAssTime(row.s)},${formatAssTime(row.e)},Default,,0,0,0,,${kText}`);
    }
    if (subtitleEvents.length > 0) return header + [...events, ...subtitleEvents].join('\n') + '\n';
  }

  const rawFiltered = segments.filter((s) => (s.startSec + s.durationSec) > clipStartSec && s.startSec < clipEndSec);
  const filtered = dedupeRollingCaptionSegments(rawFiltered);

  for (let sIdx = 0; sIdx < filtered.length; sIdx += 1) {
    const seg = filtered[sIdx];
    const nextSeg = filtered[sIdx + 1];
    const relStart = Math.max(0, seg.startSec - clipStartSec);
    let relEnd = Math.min(clipDur, (seg.startSec + seg.durationSec) - clipStartSec);
    if (nextSeg) {
      const nextRelStart = Math.max(0, nextSeg.startSec - clipStartSec);
      if (nextRelStart > relStart + 0.18) {
        relEnd = Math.min(relEnd, nextRelStart - 0.02);
      }
    }
    if (relEnd - relStart < 0.2) continue;

    // Split long lines into crisp 3-4 word chunks for Shorts readability
    const words = seg.text.split(/\s+/).filter(Boolean);
    if (words.length <= 4) {
      subtitleEvents.push(`Dialogue: 0,${formatAssTime(relStart)},${formatAssTime(relEnd)},Default,,0,0,0,,${formatKaraokeText(words.join(' '), relEnd - relStart)}`);
    } else {
      const chunks = [];
      for (let idx = 0; idx < words.length; idx += 3) {
        chunks.push(words.slice(idx, idx + 3).join(' '));
      }
      const chunkDur = (relEnd - relStart) / chunks.length;
      chunks.forEach((c, idx) => {
        const cs = relStart + idx * chunkDur;
        const ce = idx === chunks.length - 1 ? relEnd : cs + chunkDur;
        subtitleEvents.push(`Dialogue: 0,${formatAssTime(cs)},${formatAssTime(ce)},Default,,0,0,0,,${formatKaraokeText(c, ce - cs)}`);
      });
    }
  }

  if (subtitleEvents.length === 0) {
    subtitleEvents.push(`Dialogue: 0,0:00:00.50,0:00:04.00,Default,,0,0,0,,${escapeAssText('Watch till the end')}`);
  }

  return header + [...events, ...subtitleEvents].join('\n') + '\n';
}

async function ensureSupabaseClipsBucket() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return;
  await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: SUPABASE_CLIPS_BUCKET,
      name: SUPABASE_CLIPS_BUCKET,
      public: true,
      file_size_limit: 104857600,
    }),
  }).catch(() => {});
}

async function uploadToSupabase(filePath, storagePath, contentType) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  const buf = fs.readFileSync(filePath);
  const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${SUPABASE_CLIPS_BUCKET}/${storagePath}`;
  const doUpload = () => fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body: buf,
  });
  let res = await doUpload();
  if (res.status === 404) {
    await ensureSupabaseClipsBucket();
    res = await doUpload();
  }
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Supabase upload error (${res.status}): ${t.slice(0, 200)}`);
  }
  return {
    url: `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_CLIPS_BUCKET}/${storagePath}`,
    provider: 'supabase',
    sizeBytes: buf.length,
  };
}

async function uploadToCloudinary(filePath, resourceType = 'video') {
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) return null;
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `bob-clips/${USER_ID}`;
  const sigBase = `folder=${folder}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`;
  const signature = crypto.createHash('sha1').update(sigBase).digest('hex');

  const form = new FormData();
  const buf = fs.readFileSync(filePath);
  form.append('file', new Blob([buf]), path.basename(filePath));
  form.append('api_key', CLOUDINARY_API_KEY);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`, {
    method: 'POST',
    body: form,
  });
  const json = await res.json();
  if (!res.ok || !json.secure_url) throw new Error(json.error?.message || 'Cloudinary upload failed');
  return { url: json.secure_url, provider: 'cloudinary', sizeBytes: buf.length };
}

function escapeDrawtext(txt) {
  return String(txt || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%');
}

let activeCookiesPath = null;

function runYtDlpOnce(fullArgs, opts = {}) {
  const effectiveArgs =
    YT_PROXY_URL && !fullArgs.includes('--proxy') ? ['--proxy', YT_PROXY_URL, ...fullArgs] : fullArgs;
  const execOpts = { ...opts, stdio: opts.stdio === 'inherit' ? ['ignore', 'pipe', 'pipe'] : opts.stdio };
  const execBin = () => {
    const explicitBin = process.env.YT_DLP_BIN;
    if (explicitBin && fs.existsSync(explicitBin)) {
      return execFileSync(explicitBin, effectiveArgs, execOpts);
    }
    try {
      return execFileSync('yt-dlp', effectiveArgs, execOpts);
    } catch (e) {
      if (e.code === 'ENOENT') {
        return execFileSync('python', ['-m', 'yt_dlp', ...effectiveArgs], execOpts);
      }
      throw e;
    }
  };
  const out = execBin();
  if (opts.stdio === 'inherit' && out) process.stdout.write(out);
  return out;
}

function runYtDlp(args, opts = {}) {
  const hasCookies = Boolean(activeCookiesPath && fs.existsSync(activeCookiesPath));
  const baseArgs = ['--force-ipv4', '--js-runtimes', 'node', '--remote-components', 'ejs:github'];

  // Stale/revoked cookies or default web client on datacenter IPs frequently trigger
  // "This content isn't available" or bot challenges; detect rotated cookies and
  // fall back cleanly to cookieless + bgutil PO token player clients.
  const strategies = [
    ...(hasCookies ? [
      { label: 'default+cookies', useCookies: true, extra: [] },
      { label: 'tv-mweb+cookies', useCookies: true, extra: ['--extractor-args', 'youtube:player_client=tv,mweb,web_safari'] },
    ] : []),
    { label: 'mweb-tv-pot-cookieless', useCookies: false, extra: ['--extractor-args', 'youtube:player_client=mweb,tv,web'] },
    { label: 'android_vr-tv-cookieless', useCookies: false, extra: ['--extractor-args', 'youtube:player_client=android_vr,tv,web_embedded'] },
  ];

  let lastStderr = '';
  let lastErr = null;
  let cookiesDead = false;
  for (let i = 0; i < strategies.length; i += 1) {
    const strat = strategies[i];
    if (strat.useCookies && cookiesDead) continue;
    const cookieArgs = strat.useCookies && activeCookiesPath && fs.existsSync(activeCookiesPath)
      ? ['--cookies', activeCookiesPath]
      : [];
    try {
      return runYtDlpOnce([...baseArgs, ...cookieArgs, ...strat.extra, ...args], opts);
    } catch (err) {
      lastErr = err;
      const stderr = err.stderr ? String(err.stderr) : '';
      const normStderr = stderr.replace(/[\u2018\u2019]/g, "'");
      const stdout = err.stdout ? String(err.stdout) : '';
      lastStderr = normStderr;
      if (opts.stdio === 'inherit' && stdout) process.stdout.write(stdout);
      if (opts.stdio === 'inherit' && stderr) process.stderr.write(stderr);

      if (/cookies are no longer valid|likely been rotated/i.test(normStderr)) {
        cookiesDead = true;
        activeCookiesPath = null;
        console.warn('[yt-dlp] Provided YT_COOKIES_B64 rotated/invalid — disabling cookies and falling back to cookieless PO-token strategies.');
      }

      const retryable = /this content isn't available|video unavailable|cookies are no longer valid|sign in to confirm|not a bot|http error 403|http error 429|too many requests|requested format is not available|failed to extract/i.test(normStderr);
      if (!retryable || i === strategies.length - 1) break;
      console.warn(`[yt-dlp] Strategy "${strat.label}" failed (${normStderr.split(/\r?\n/).find((l) => /^ERROR:/i.test(l.trim())) || err.message}) — trying fallback...`);
    }
  }

  const errorLine = lastStderr.split(/\r?\n/).find((l) => /^ERROR:/i.test(l.trim()));
  if (/Sign in to confirm you.?re not a bot/i.test(lastStderr) || cookiesDead) {
    const detail = errorLine ? ` (${errorLine.trim().slice(0, 180)})` : '';
    throw new Error(`YouTube cookies are no longer valid / bot check triggered${detail}. Refresh YT_COOKIES_B64 in GitHub Actions Secrets.`);
  }
  if (errorLine) {
    throw new Error(errorLine.trim().slice(0, 300));
  }
  throw lastErr;
}

async function fetchOembedTitle(videoUrl) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`);
    if (!res.ok) return '';
    const json = await res.json();
    return String(json?.title || '').trim();
  } catch {
    return '';
  }
}

function extractVideoIdFromUrl(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  return m ? m[1] : null;
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function parseTranscriptXmlToSegments(xml) {
  const raw = [];
  const pRegex = /<p\s+t="(\d+)"\s+d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
  let match;
  while ((match = pRegex.exec(xml)) !== null) {
    const startSec = parseInt(match[1], 10) / 1000;
    const durationSec = Math.max(0.25, parseInt(match[2], 10) / 1000);
    const inner = match[3];
    let text = '';
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch;
    while ((sMatch = sRegex.exec(inner)) !== null) text += sMatch[1];
    if (!text) text = inner.replace(/<[^>]+>/g, '');
    text = decodeHtmlEntities(text).replace(/\[.*?\]/g, '').replace(/\s+/g, ' ').trim();
    if (text) raw.push({ startSec: Number(startSec.toFixed(2)), durationSec: Number(durationSec.toFixed(2)), text });
  }
  if (raw.length === 0) {
    const classicRegex = /<text start="([^"]*)" dur="([^"]*)">([^<]*)<\/text>/g;
    let cMatch;
    while ((cMatch = classicRegex.exec(xml)) !== null) {
      const startSec = parseFloat(cMatch[1]);
      const durSec = parseFloat(cMatch[2] || '2');
      const text = decodeHtmlEntities(cMatch[3]).replace(/\[.*?\]/g, '').replace(/\s+/g, ' ').trim();
      if (text && Number.isFinite(startSec)) {
        raw.push({
          startSec: Number(Math.max(0, startSec).toFixed(2)),
          durationSec: Number(Math.max(0.25, Number.isFinite(durSec) ? durSec : 2).toFixed(2)),
          text,
        });
      }
    }
  }
  raw.sort((a, b) => a.startSec - b.startSec);
  return raw.map((seg, idx) => {
    const next = raw[idx + 1];
    let end = seg.startSec + Math.min(seg.durationSec, 3.8);
    if (next && next.startSec > seg.startSec + 0.25) end = Math.min(end, next.startSec - 0.02);
    return { ...seg, durationSec: Number(Math.max(0.25, end - seg.startSec).toFixed(2)) };
  });
}

function rankCaptionTracks(tracks = []) {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const preferred = ['hi', 'hi-IN', 'a.hi', 'en-IN', 'en', 'en-US', 'en-GB', 'a.en'];
  const score = (t) => {
    const code = String(t.languageCode || '').toLowerCase();
    const vss = String(t.vssId || '').toLowerCase();
    const idx = preferred.findIndex((p) => p.toLowerCase() === code);
    let pts = idx >= 0 ? (100 - idx * 5) : 10;
    if (code.startsWith('hi')) pts += 20;
    else if (code.startsWith('en')) pts += 12;
    if (vss && !vss.startsWith('a.')) pts += 4;
    return pts;
  };
  return [...tracks].sort((a, b) => score(b) - score(a));
}

function pickBestCaptionTrack(tracks = []) {
  return rankCaptionTracks(tracks)[0] || null;
}

async function fetchInnerTubeSegments(videoId) {
  if (!videoId) return [];
  const clients = [
    {
      context: { client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', hl: 'en', gl: 'IN' } },
      ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
    },
    {
      context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en', gl: 'IN' } },
      ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
    },
  ];
  for (const c of clients) {
    try {
      const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua },
        body: JSON.stringify({ context: c.context, videoId }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const tracks = rankCaptionTracks(data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []);
      for (const track of tracks.slice(0, 4)) {
        if (!track?.baseUrl) continue;
        try {
          const u = new URL(track.baseUrl);
          if (!u.hostname.endsWith('.youtube.com')) continue;
          const capRes = await fetch(track.baseUrl, { signal: AbortSignal.timeout(8000) });
          if (!capRes.ok) continue;
          const xml = await capRes.text();
          const segs = parseTranscriptXmlToSegments(xml);
          if (segs.length > 0) return segs;
        } catch {}
      }
    } catch {}
  }
  return [];
}

async function fetchCaptionsViaYtDlpJson(sourceUrl, workDir) {
  try {
    const raw = runYtDlp(['--dump-single-json', '--skip-download', '--no-playlist', sourceUrl], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 45000,
    });
    const info = JSON.parse(raw);
    const merged = { ...(info.automatic_captions || {}), ...(info.subtitles || {}) };
    const langs = Object.keys(merged);
    if (langs.length === 0) return [];
    const orderedLangs = [
      ...['hi', 'hi-IN', 'a.hi', 'en-IN', 'en', 'en-US', 'en-GB', 'a.en'].filter((l) => Array.isArray(merged[l]) && merged[l].length > 0),
      ...langs.filter((l) => l.startsWith('hi') && Array.isArray(merged[l]) && merged[l].length > 0),
      ...langs.filter((l) => l.startsWith('en') && Array.isArray(merged[l]) && merged[l].length > 0),
      ...langs.filter((l) => l !== 'live_chat' && Array.isArray(merged[l]) && merged[l].length > 0),
    ];
    for (const pickLang of [...new Set(orderedLangs)].slice(0, 4)) {
      const formats = merged[pickLang];
      const fmt = formats.find((f) => f.ext === 'vtt') || formats.find((f) => f.ext === 'srv3') || formats[0];
      if (!fmt?.url) continue;
      try {
        const res = await fetch(fmt.url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const body = await res.text();
        const segs = fmt.ext === 'vtt' ? parseVttToSegments(body) : parseTranscriptXmlToSegments(body);
        if (segs.length > 0) return segs;
      } catch {}
    }
    return [];
  } catch (e) {
    console.warn('[yt-dlp] json caption fallback warn:', e.message);
    return [];
  }
}

async function main() {
  if (!SOURCE_URL) throw new Error('SOURCE_URL env variable is required');
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-clip-'));
  console.log(`[runClipJob] Working in ${workDir} for ${SOURCE_URL}`);

  let finalized = false;
  const notifyShutdown = (sig) => {
    if (finalized || !CALLBACK_URL) process.exit(1);
    finalized = true;
    postJson(CALLBACK_URL, {
      event: 'error',
      jobId: JOB_ID,
      userId: USER_ID,
      error: `Worker interrupted (${sig}) — please retry.`,
    }, {}, 8000).catch(() => {}).finally(() => process.exit(1));
  };
  process.once('SIGTERM', () => notifyShutdown('SIGTERM'));
  process.once('SIGINT', () => notifyShutdown('SIGINT'));

  if (YT_COOKIES_B64) {
    try {
      activeCookiesPath = path.join(workDir, 'yt_cookies.txt');
      fs.writeFileSync(activeCookiesPath, Buffer.from(YT_COOKIES_B64, 'base64').toString('utf8'));
      console.log('[runClipJob] Loaded YT_COOKIES_B64 for authenticated yt-dlp requests.');
    } catch (e) {
      console.warn('[runClipJob] Failed to decode YT_COOKIES_B64:', e.message);
      activeCookiesPath = null;
    }
  }

  try {
    await reportProgress(1, 'Phase 1: Fetching video metadata & timestamped captions...');

    let sourceTitle = 'YouTube Video';
    try {
      sourceTitle = runYtDlp(['--get-title', '--no-playlist', SOURCE_URL], {
        cwd: workDir,
        encoding: 'utf8',
        timeout: 45000,
      }).trim() || sourceTitle;
    } catch (e) {
      console.warn('[yt-dlp] title fetch warn:', e.message);
    }
    if (!sourceTitle || sourceTitle === 'YouTube Video') {
      const oembedTitle = await fetchOembedTitle(SOURCE_URL);
      if (oembedTitle) sourceTitle = oembedTitle;
    }

    // Extract timestamped captions: try single-track InnerTube first (avoids yt-dlp 429s),
    // then fall back to targeted yt-dlp VTT and yt-dlp JSON track URLs.
    let segments = await fetchInnerTubeSegments(extractVideoIdFromUrl(SOURCE_URL));
    if (segments.length === 0) {
      try {
        runYtDlp(
          ['--write-auto-sub', '--write-sub', '--sub-lang', 'hi,hi-IN,en-IN,en,a.hi,a.en', '--sub-format', 'vtt', '--skip-download', '-o', 'subs', '--no-playlist', SOURCE_URL],
          { cwd: workDir, encoding: 'utf8', timeout: 60000 }
        );
      } catch (e) {
        console.warn('[yt-dlp] subtitle fetch warn:', e.message);
      }
      try {
        const vttFiles = fs.readdirSync(workDir).filter((f) => f.endsWith('.vtt'));
        const orderedVtts = [
          ...vttFiles.filter((f) => /\.hi(?:[-_][a-z0-9]+)?\.vtt$/i.test(f)),
          ...vttFiles.filter((f) => /\.en[-_]in\.vtt$/i.test(f)),
          ...vttFiles.filter((f) => /\.en(?:[-_][a-z0-9]+)?\.vtt$/i.test(f)),
          ...vttFiles,
        ];
        for (const vf of [...new Set(orderedVtts)]) {
          const parsedSegs = parseVttToSegments(fs.readFileSync(path.join(workDir, vf), 'utf8'));
          if (parsedSegs.length > segments.length) {
            segments = parsedSegs;
            if (segments.length >= 10) break;
          }
        }
      } catch (e) {
        console.warn('[yt-dlp] vtt read warn:', e.message);
      }
    }
    if (segments.length === 0) {
      segments = await fetchCaptionsViaYtDlpJson(SOURCE_URL, workDir);
    }
    console.log(`[runClipJob] Extracted ${segments.length} transcript segments locally.`);

    await reportProgress(2, 'Phase 2: AI selecting best hook segment, caption & hashtags...');
    let plan = {
      startSec: 15,
      endSec: 60,
      clipTitle: sourceTitle.slice(0, 85),
      hookBanner: 'MUST WATCH',
      caption: `${sourceTitle}\n\nWhat do you think?`,
      hashtags: ['#Shorts', '#Trending'],
    };

    if (HAS_PLANNED_CLIP) {
      const plannedHashtags = CLIP_HASHTAGS
        .split(/[,\s]+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('#') ? h : `#${h}`));
      plan = {
        startSec: CLIP_START_SEC,
        endSec: CLIP_END_SEC,
        clipTitle: (CLIP_TITLE || sourceTitle).slice(0, 85),
        hookBanner: (CLIP_HOOK || 'MUST WATCH').slice(0, 50),
        caption: CLIP_CAPTION || `${sourceTitle}\n\nWhat do you think?`,
        hashtags: plannedHashtags.length ? plannedHashtags : ['#Shorts', '#Trending'],
      };
      console.log(`[runClipJob] Using pre-planned Studio segment ${CLIP_START_SEC}s-${CLIP_END_SEC}s`);
      if (CALLBACK_URL) {
        try {
          const subRes = await postJson(CALLBACK_URL, {
            event: 'prepare_subtitles',
            jobId: JOB_ID,
            userId: USER_ID,
            clipStartSec: CLIP_START_SEC,
            clipEndSec: CLIP_END_SEC,
            segments,
          }, {}, 55000);
          if (Array.isArray(subRes?.subtitles) && subRes.subtitles.length > 0) {
            plan.subtitles = subRes.subtitles;
          }
          if ((!segments || segments.length === 0) && Array.isArray(subRes?.segments)) {
            segments = subRes.segments;
          }
        } catch (e) {
          console.warn('[runClipJob] prepare_subtitles warn:', e.message);
        }
      }
    } else if (CALLBACK_URL) {
      try {
        const planRes = await postJson(CALLBACK_URL, {
          event: 'plan_segment',
          jobId: JOB_ID,
          userId: USER_ID,
          sourceTitle,
          segments,
        }, {}, 55000);
        if (planRes?.plan) plan = planRes.plan;
        if ((!segments || segments.length === 0) && Array.isArray(planRes?.segments)) {
          segments = planRes.segments;
        }
      } catch (e) {
        console.warn('[runClipJob] plan_segment warn (using local fallback):', e.message);
      }
    }

    const startSec = Math.max(0, Number(plan.startSec || 0));
    const endSec = Math.max(startSec + 20, Number(plan.endSec || startSec + 45));
    const clipDur = Number((endSec - startSec).toFixed(2));

    await reportProgress(3, `Phase 3: Downloading clip section (${startSec}s - ${endSec}s)...`);
    const rawMp4 = path.join(workDir, 'raw.mkv');
    runYtDlp(
      [
        '-f', 'bestvideo[height<=1080]+bestaudio/best[height<=1080]/best',
        '--merge-output-format', 'mkv',
        '--download-sections', `*${startSec}-${endSec}`,
        '--force-keyframes-at-cuts',
        '--no-playlist',
        '-o', rawMp4,
        SOURCE_URL,
      ],
      { cwd: workDir, stdio: 'inherit', timeout: 120000 }
    );

    if (!fs.existsSync(rawMp4)) throw new Error('yt-dlp did not produce raw.mkv');

    await reportProgress(4, 'Phase 4: Inspecting frame layout, framing facecam & rendering HD Short...');

    let srcWidth = 1920;
    let srcHeight = 1080;
    let actualClipDur = clipDur;
    let hasAudio = true;
    try {
      const probeRaw = execFileSync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', rawMp4],
        { cwd: workDir, encoding: 'utf8', timeout: 15000 }
      );
      const probeJson = JSON.parse(probeRaw);
      const streams = Array.isArray(probeJson?.streams) ? probeJson.streams : [];
      const vStream = streams.find((s) => s.codec_type === 'video') || streams[0];
      const aStream = streams.find((s) => s.codec_type === 'audio');
      srcWidth = Number(vStream?.width || 1920);
      srcHeight = Number(vStream?.height || 1080);
      hasAudio = Boolean(aStream);
      const probedDur = Number(probeJson?.format?.duration || 0);
      if (Number.isFinite(probedDur) && probedDur >= 5) {
        actualClipDur = Number(probedDur.toFixed(2));
      }
    } catch {}

    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    const evenFloor = (n) => Math.max(2, Math.floor(n / 2) * 2);

    function detectSceneIntervals(videoPath, totalDur) {
      const cuts = [];
      try {
        const probe = require('child_process').spawnSync(
          'ffmpeg',
          ['-i', videoPath, '-vf', "select='gt(scene,0.30)',showinfo", '-f', 'null', '-'],
          { cwd: workDir, encoding: 'utf8', timeout: 45000 }
        );
        const stderr = String(probe.stderr || '');
        for (const m of stderr.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)) {
          const t = Number(m[1]);
          if (Number.isFinite(t) && t >= 2.2 && t <= totalDur - 2.2) {
            if (cuts.length === 0 || t - cuts[cuts.length - 1] >= 2.2) {
              cuts.push(Number(t.toFixed(2)));
            }
          }
        }
      } catch (e) {
        console.warn('[runClipJob] scene parse warn:', e.message);
      }

      const rawBounds = [0, ...cuts, Number(totalDur.toFixed(2))];
      let intervals = [];
      for (let i = 0; i < rawBounds.length - 1; i += 1) {
        const s = rawBounds[i];
        const e = rawBounds[i + 1];
        const len = e - s;
        if (len > 13.5) {
          const parts = Math.min(4, Math.ceil(len / 11));
          const step = len / parts;
          for (let p = 0; p < parts; p += 1) {
            const ps = Number((s + p * step).toFixed(2));
            const pe = p === parts - 1 ? e : Number((s + (p + 1) * step).toFixed(2));
            intervals.push({ startSec: ps, endSec: pe });
          }
        } else if (len >= 0.4) {
          intervals.push({ startSec: s, endSec: e });
        }
      }

      // Cap to 8 intervals by merging the shortest neighbor when needed
      while (intervals.length > 8) {
        let shortestIdx = 0;
        let shortestLen = Infinity;
        for (let i = 0; i < intervals.length; i += 1) {
          const l = intervals[i].endSec - intervals[i].startSec;
          if (l < shortestLen) { shortestLen = l; shortestIdx = i; }
        }
        if (shortestIdx === 0) {
          intervals[1].startSec = intervals[0].startSec;
          intervals.splice(0, 1);
        } else {
          intervals[shortestIdx - 1].endSec = intervals[shortestIdx].endSec;
          intervals.splice(shortestIdx, 1);
        }
      }
      if (intervals.length === 0) {
        intervals = [{ startSec: 0, endSec: Number(totalDur.toFixed(2)) }];
      }
      return intervals;
    }

    function buildSegmentFilterStages({ suffix, inputLabel, outputLabel, seg }) {
      const stages = [];
      const bgCrop = "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)':(iw-ow)/2:(ih-oh)/2";

      if (seg.hasFacecam) {
        let camW = Math.min(srcWidth, Math.max(160, even((srcWidth * Number(seg.wPct || 19)) / 100)));
        const camH = Math.min(srcHeight, Math.max(120, even((srcHeight * Number(seg.hPct || 21)) / 100)));
        let camX = Math.max(0, Math.min(srcWidth - camW, even((srcWidth * Number(seg.xPct || 79)) / 100)));
        const camY = Math.max(0, Math.min(srcHeight - camH, even((srcHeight * Number(seg.yPct || 11)) / 100)));

        // Avoid extreme horizontal cropping if Vision returned a tall/square box
        if (camW / camH < 1.32) {
          const targetCamW = Math.min(even(srcWidth * 0.36), even(camH * 1.48));
          if (targetCamW > camW) {
            const centerX = camX + camW / 2;
            camW = targetCamW;
            camX = Math.max(0, Math.min(srcWidth - camW, even(centerX - camW / 2)));
          }
        }

        const boxCamW = 544;
        const boxCamH = 306;
        const boxCamX = 268;
        const boxCamY = 326;

        // Keep full 16:9 gameplay visible beneath webcam — never horizontally crop gameplay sides!
        const fgW = 1024;
        const fgH = 576;
        const fgX = 28;
        const fgY = 668;

        const camNeedsUpscale = camH < boxCamH * 0.85 || camW < boxCamW * 0.85;
        const camFilterChain = camNeedsUpscale
          ? `crop=${camW}:${camH}:${camX}:${camY},hqdn3d=1.2:1.2:2.5:2.5,scale=${boxCamW}:${boxCamH}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${boxCamW}:${boxCamH},setsar=1,eq=contrast=1.05:saturation=1.10:brightness=0.02,unsharp=5:5:0.60:3:3:0.0`
          : `crop=${camW}:${camH}:${camX}:${camY},scale=${boxCamW}:${boxCamH}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${boxCamW}:${boxCamH},setsar=1,eq=contrast=1.05:saturation=1.10:brightness=0.02,unsharp=5:5:0.45:3:3:0.0`;

        stages.push(
          `[${inputLabel}]split=3[bg_src_${suffix}][cam_src_${suffix}][fg_src_${suffix}]`,
          `[bg_src_${suffix}]${bgCrop},scale=540:960:flags=bilinear,gblur=sigma=28,scale=1080:1920:flags=bilinear,setsar=1,eq=brightness=-0.12:contrast=0.96:saturation=1.22,vignette=PI/6[bg_${suffix}]`,
          `[cam_src_${suffix}]${camFilterChain}[cam_${suffix}]`,
          `[fg_src_${suffix}]scale=${fgW}:${fgH}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int,pad=${fgW}:${fgH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,eq=contrast=1.05:saturation=1.12:brightness=0.02,unsharp=5:5:0.45:3:3:0.0[fg_${suffix}]`,
          `color=c=#050811@0.92:s=${boxCamW + 20}x${boxCamH + 20}[cam_shadow_${suffix}]`,
          `color=c=#FACC15@0.96:s=${boxCamW + 10}x${boxCamH + 10}[cam_border_${suffix}]`,
          `color=c=#0B1120:s=${boxCamW + 4}x${boxCamH + 4}[cam_hairline_${suffix}]`,
          `color=c=#050811@0.92:s=${fgW + 20}x${fgH + 20}[fg_shadow_${suffix}]`,
          `color=c=#38BDF8@0.95:s=${fgW + 10}x${fgH + 10}[fg_border_${suffix}]`,
          `color=c=#0B1120:s=${fgW + 4}x${fgH + 4}[fg_hairline_${suffix}]`,
          `[bg_${suffix}][cam_shadow_${suffix}]overlay=${boxCamX - 10}:${boxCamY - 10}:shortest=1[c1_${suffix}]`,
          `[c1_${suffix}][cam_border_${suffix}]overlay=${boxCamX - 5}:${boxCamY - 5}:shortest=1[c2_${suffix}]`,
          `[c2_${suffix}][cam_hairline_${suffix}]overlay=${boxCamX - 2}:${boxCamY - 2}:shortest=1[c3_${suffix}]`,
          `[c3_${suffix}][cam_${suffix}]overlay=${boxCamX}:${boxCamY}:shortest=1[with_cam_${suffix}]`,
          `[with_cam_${suffix}][fg_shadow_${suffix}]overlay=${fgX - 10}:${fgY - 10}:shortest=1[s1_${suffix}]`,
          `[s1_${suffix}][fg_border_${suffix}]overlay=${fgX - 5}:${fgY - 5}:shortest=1[s2_${suffix}]`,
          `[s2_${suffix}][fg_hairline_${suffix}]overlay=${fgX - 2}:${fgY - 2}:shortest=1[s3_${suffix}]`,
          `[s3_${suffix}][fg_${suffix}]overlay=${fgX}:${fgY}:shortest=1,setsar=1[${outputLabel}]`
        );
        return stages;
      }

      // Non-PiP segment (full-screen cam, cutscene, or clean gameplay/podcast):
      // Keep full horizontal width for gaming/mixed transitions so full-screen
      // facecams or cutscenes are never zoomed way in or cut off.
      // Keep full 16:9 landscape framing inside 1080x1920 with ZERO horizontal side cropping
      const fgW = 1024;
      const fgH = isLandscape ? 576 : 1240;
      const fgX = 28;
      const fgY = isLandscape ? 540 : 320;

      stages.push(
        `[${inputLabel}]split=2[bg_src_${suffix}][fg_src_${suffix}]`,
        `[bg_src_${suffix}]${bgCrop},scale=540:960:flags=bilinear,gblur=sigma=28,scale=1080:1920:flags=bilinear,setsar=1,eq=brightness=-0.12:contrast=0.96:saturation=1.22,vignette=PI/6[bg_${suffix}]`,
        `[fg_src_${suffix}]scale=${fgW}:${fgH}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int,pad=${fgW}:${fgH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,eq=contrast=1.05:saturation=1.12:brightness=0.02,unsharp=5:5:0.45:3:3:0.0[fg_${suffix}]`,
        `color=c=#050811@0.90:s=${fgW + 24}x${fgH + 24}[shadow_${suffix}]`,
        `color=c=#38BDF8@0.95:s=${fgW + 12}x${fgH + 12}[border_${suffix}]`,
        `color=c=#0B1120:s=${fgW + 4}x${fgH + 4}[hairline_${suffix}]`,
        `[bg_${suffix}][shadow_${suffix}]overlay=${fgX - 12}:${fgY - 12}:shortest=1[s1_${suffix}]`,
        `[s1_${suffix}][border_${suffix}]overlay=${fgX - 6}:${fgY - 6}:shortest=1[s2_${suffix}]`,
        `[s2_${suffix}][hairline_${suffix}]overlay=${fgX - 2}:${fgY - 2}:shortest=1[s3_${suffix}]`,
        `[s3_${suffix}][fg_${suffix}]overlay=${fgX}:${fgY}:shortest=1,setsar=1[${outputLabel}]`
      );
      return stages;
    }

    const isLandscape = srcWidth >= srcHeight;
    const isPodcastOrStandupNiche = /podcast|standup|comedy/i.test(String(NICHE || ''));
    let layoutSegments = [{ startSec: 0, endSec: actualClipDur, hasFacecam: false }];
    // Only probe corner facecam PiP on gaming clips; podcasts and standup comedy keep the full 16:9 frame uncropped
    if (isLandscape && !isPodcastOrStandupNiche && CALLBACK_URL) {
      try {
        const intervals = detectSceneIntervals(rawMp4, actualClipDur);
        const frames = [];
        for (let i = 0; i < intervals.length; i += 1) {
          const iv = intervals[i];
          const dur = Math.max(0.4, iv.endSec - iv.startSec);
          const probeFrame = path.join(workDir, `layout_probe_${i}.jpg`);
          let probeT = Number((iv.startSec + Math.min(1.5, Math.max(0.3, dur * 0.35))).toFixed(2));
          execFileSync(
            'ffmpeg',
            ['-y', '-ss', String(probeT), '-i', rawMp4, '-vframes', '1', '-vf', 'scale=640:-2', '-q:v', '5', probeFrame],
            { cwd: workDir, stdio: 'ignore', timeout: 20000 }
          );
          // Re-probe deeper into the segment if the first frame looks like a black fade/cut
          if (fs.existsSync(probeFrame) && fs.statSync(probeFrame).size < 4500 && dur > 1.2) {
            probeT = Number((iv.startSec + dur * 0.68).toFixed(2));
            execFileSync(
              'ffmpeg',
              ['-y', '-ss', String(probeT), '-i', rawMp4, '-vframes', '1', '-vf', 'scale=640:-2', '-q:v', '5', probeFrame],
              { cwd: workDir, stdio: 'ignore', timeout: 20000 }
            );
          }
          if (fs.existsSync(probeFrame)) {
            frames.push({
              index: i,
              startSec: iv.startSec,
              endSec: iv.endSec,
              imageDataUrl: `data:image/jpeg;base64,${fs.readFileSync(probeFrame).toString('base64')}`,
            });
          }
        }
        if (frames.length > 0) {
          const layoutRes = await postJson(
            CALLBACK_URL,
            { event: 'detect_layout', jobId: JOB_ID, userId: USER_ID, frames },
            {},
            65000
          );
          if (Array.isArray(layoutRes?.segments) && layoutRes.segments.length > 0) {
            layoutSegments = layoutRes.segments.map((s) => ({
              ...s,
              startSec: Number(s.startSec ?? 0),
              endSec: Number(s.endSec ?? actualClipDur),
            }));
          } else if (layoutRes?.layout?.hasFacecam) {
            layoutSegments = [{ startSec: 0, endSec: actualClipDur, ...layoutRes.layout }];
          }
          console.log('[runClipJob] Multi-segment facecam timeline:', JSON.stringify(layoutSegments));
        }
      } catch (e) {
        console.warn('[runClipJob] layout timeline probe warn:', e.message);
      }
    }

    // Clamp and stitch layout timeline to 0..actualClipDur so FFmpeg trim+concat never sees 0-frame gaps
    layoutSegments = layoutSegments
      .map((s) => ({
        ...s,
        startSec: Math.max(0, Math.min(actualClipDur, Number(s.startSec || 0))),
        endSec: Math.max(0, Math.min(actualClipDur, Number(s.endSec || actualClipDur))),
      }))
      .filter((s) => s.endSec - s.startSec >= 0.25)
      .sort((a, b) => a.startSec - b.startSec);
    if (layoutSegments.length === 0) {
      layoutSegments = [{ startSec: 0, endSec: actualClipDur, hasFacecam: false }];
    } else {
      layoutSegments[0].startSec = 0;
      for (let idx = 1; idx < layoutSegments.length; idx += 1) {
        layoutSegments[idx].startSec = layoutSegments[idx - 1].endSec;
      }
      layoutSegments = layoutSegments.filter((s) => s.endSec - s.startSec >= 0.2);
      if (layoutSegments.length === 0) {
        layoutSegments = [{ startSec: 0, endSec: actualClipDur, hasFacecam: false }];
      } else {
        layoutSegments[layoutSegments.length - 1].endSec = actualClipDur;
      }
    }

    const isSplitFacecam = layoutSegments.some((s) => Boolean(isLandscape && s.hasFacecam));
    // Audio STT fallback: if no usable subtitles exist for this clip window, transcribe audio via backend Gemini multimodal
    const windowCueCount = segments.filter((s) => (s.startSec + s.durationSec) > startSec && s.startSec < endSec).length;
    if ((!Array.isArray(plan.subtitles) || plan.subtitles.length === 0) && windowCueCount < 2 && hasAudio && CALLBACK_URL) {
      try {
        const audioSnippet = path.join(workDir, 'clip_audio.mp3');
        execFileSync(
          'ffmpeg',
          ['-y', '-i', rawMp4, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', audioSnippet],
          { cwd: workDir, stdio: 'ignore', timeout: 30000 }
        );
        if (fs.existsSync(audioSnippet) && fs.statSync(audioSnippet).size < 4 * 1024 * 1024) {
          const sttRes = await postJson(
            CALLBACK_URL,
            {
              event: 'transcribe_clip',
              jobId: JOB_ID,
              userId: USER_ID,
              audioBase64: fs.readFileSync(audioSnippet).toString('base64'),
              mimeType: 'audio/mp3',
              clipDur: actualClipDur,
              niche: NICHE,
            },
            {},
            60000
          );
          if (Array.isArray(sttRes?.subtitles) && sttRes.subtitles.length > 0) {
            plan.subtitles = sttRes.subtitles;
            console.log(`[runClipJob] Generated ${plan.subtitles.length} subtitles via audio STT fallback.`);
          }
        }
      } catch (e) {
        console.warn('[runClipJob] audio STT subtitle fallback warn:', e.message);
      }
    }

    const assPath = path.join(workDir, 'subtitles.ass');
    const hookBannerText = USE_BRAG_OVERLAY ? (plan.hookBanner || 'KEY INSIGHT') : '';
    fs.writeFileSync(
      assPath,
      buildAssSubtitles(segments, startSec, endSec, plan.subtitles, hookBannerText, NICHE, { isSplitFacecam }),
      'utf8'
    );

    const finalMp4 = path.join(workDir, 'final_short.mp4');
    const escapedAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');

    const fadeOutStart = Math.max(1, Number((actualClipDur - 0.3).toFixed(2)));

    const filterStages = [];
    if (layoutSegments.length <= 1) {
      filterStages.push(...buildSegmentFilterStages({
        suffix: '0',
        inputLabel: '0:v',
        outputLabel: 'framed',
        seg: layoutSegments[0] || { hasFacecam: false },
      }));
    } else {
      filterStages.push(
        `[0:v]setpts=PTS-STARTPTS,split=${layoutSegments.length}${layoutSegments.map((_, i) => `[seg_in_${i}]`).join('')}`
      );
      for (let i = 0; i < layoutSegments.length; i += 1) {
        const seg = layoutSegments[i];
        const isLast = i === layoutSegments.length - 1;
        const trimExpr = isLast
          ? `trim=start=${seg.startSec.toFixed(3)},setpts=PTS-STARTPTS`
          : `trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS`;
        filterStages.push(`[seg_in_${i}]${trimExpr}[seg_v_${i}]`);
        filterStages.push(...buildSegmentFilterStages({
          suffix: String(i),
          inputLabel: `seg_v_${i}`,
          outputLabel: `seg_out_${i}`,
          seg,
        }));
      }
      filterStages.push(
        `${layoutSegments.map((_, i) => `[seg_out_${i}]`).join('')}concat=n=${layoutSegments.length}:v=1:a=0[framed]`
      );
    }

    filterStages.push(
      `color=c=#38BDF8@0.45:s=1080x4[top_edge]`,
      `color=c=#38BDF8@0.35:s=4x1920[left_edge]`,
      `color=c=#38BDF8@0.35:s=4x1920[right_edge]`,
      `[framed][top_edge]overlay=0:0:shortest=1[e1]`,
      `[e1][left_edge]overlay=0:0:shortest=1[e2]`,
      `[e2][right_edge]overlay=W-4:0:shortest=1[edged]`
    );

    if (USE_BRAG_OVERLAY) {
      filterStages.push(
        `color=c=#38BDF8@0.95:s=1080x12[bar]`,
        `[edged][bar]overlay=x='-w+(w*min(1\\,t/${actualClipDur}))':y=H-12:shortest=1,setsar=1,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.3,ass='${escapedAss}'[vout]`
      );
    } else {
      filterStages.push(
        `[edged]setsar=1,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.3,ass='${escapedAss}'[vout]`
      );
    }

    const ffmpegArgs = [
      '-y',
      '-i', rawMp4,
      '-filter_complex', filterStages.join(';'),
      '-map', '[vout]',
    ];
    if (hasAudio) {
      ffmpegArgs.push(
        '-map', '0:a:0',
        '-af', `highpass=f=80,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=150,loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.2,afade=t=out:st=${fadeOutStart}:d=0.3`,
        '-ar', '48000',
        '-c:a', 'aac',
        '-b:a', '192k'
      );
    }
    ffmpegArgs.push(
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '20',
      '-maxrate', '6M',
      '-bufsize', '12M',
      '-aq-mode', '3',
      '-bf', '3',
      '-profile:v', 'high',
      '-level', '4.2',
      '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-color_range', 'tv',
      '-movflags', '+faststart',
      finalMp4
    );

    execFileSync('ffmpeg', ffmpegArgs, { cwd: workDir, stdio: 'inherit', timeout: 360000 });

    // Supabase free tier caps objects at 50 MB; if a high-motion clip exceeds
    // 46 MB, re-encode with a tighter bitrate cap so upload never hits 413.
    const MAX_SUPABASE_BYTES = 46 * 1024 * 1024;
    if (fs.existsSync(finalMp4) && fs.statSync(finalMp4).size > MAX_SUPABASE_BYTES) {
      const compactMp4 = path.join(workDir, 'final_short_compact.mp4');
      execFileSync(
        'ffmpeg',
        [
          '-y', '-i', finalMp4,
          '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
          '-maxrate', '4.5M', '-bufsize', '9M', '-pix_fmt', 'yuv420p',
          '-c:a', 'copy', '-movflags', '+faststart', compactMp4,
        ],
        { cwd: workDir, stdio: 'inherit', timeout: 240000 }
      );
      if (fs.existsSync(compactMp4)) {
        fs.renameSync(compactMp4, finalMp4);
      }
    }

    const posterJpg = path.join(workDir, 'poster.jpg');
    execFileSync('ffmpeg', ['-y', '-ss', '1.5', '-i', finalMp4, '-vframes', '1', '-q:v', '3', posterJpg], {
      cwd: workDir,
      stdio: 'ignore',
      timeout: 30000,
    });

    if (LOCAL_OUTPUT_PATH) {
      fs.mkdirSync(path.dirname(LOCAL_OUTPUT_PATH), { recursive: true });
      fs.copyFileSync(finalMp4, LOCAL_OUTPUT_PATH);
      if (fs.existsSync(posterJpg)) {
        fs.copyFileSync(posterJpg, LOCAL_OUTPUT_PATH.replace(/\.mp4$/i, '_poster.jpg'));
      }
      console.log('[runClipJob] Saved local copy to:', LOCAL_OUTPUT_PATH);
    }

    await reportProgress(5, 'Phase 5: Uploading rendered Short & publishing to YouTube...');

    const uploadErrors = [];
    let videoUpload = await uploadToSupabase(finalMp4, `${USER_ID}/${JOB_ID}/short.mp4`, 'video/mp4').catch((e) => {
      uploadErrors.push(`Supabase video: ${e.message}`);
      return null;
    });
    if (!videoUpload) {
      videoUpload = await uploadToCloudinary(finalMp4, 'video').catch((e) => {
        uploadErrors.push(`Cloudinary video: ${e.message}`);
        return null;
      });
    }
    if (!LOCAL_OUTPUT_PATH && !videoUpload?.url) {
      throw new Error(`Failed to upload rendered MP4 (${uploadErrors.join(' | ') || 'no storage provider configured'})`);
    }

    let posterUpload = fs.existsSync(posterJpg)
      ? await uploadToSupabase(posterJpg, `${USER_ID}/${JOB_ID}/poster.jpg`, 'image/jpeg').catch(() => null)
      : null;
    if (!posterUpload && fs.existsSync(posterJpg)) {
      posterUpload = await uploadToCloudinary(posterJpg, 'image').catch(() => null);
    }

    let youtubeVideoId = null;
    let youtubeUrl = null;
    if (!SKIP_YOUTUBE_UPLOAD && CALLBACK_URL && videoUpload?.url) {
      const ytRes = await postJson(CALLBACK_URL, {
        event: 'upload_youtube',
        jobId: JOB_ID,
        userId: USER_ID,
        clipVideoUrl: videoUpload.url,
        clipTitle: plan.clipTitle,
      }, {}, 180000);
      youtubeVideoId = ytRes?.youtubeVideoId || null;
      youtubeUrl = ytRes?.youtubeUrl || null;
    }

    if (CALLBACK_URL) {
      await postJson(CALLBACK_URL, {
        event: 'done',
        jobId: JOB_ID,
        userId: USER_ID,
        clipVideoUrl: videoUpload?.url || null,
        posterUrl: posterUpload?.url || null,
        sizeBytes: videoUpload?.sizeBytes || fs.statSync(finalMp4).size,
        storageProvider: videoUpload?.provider || 'local',
        youtubeVideoId,
        youtubeUrl,
      });
    }

    console.log('[runClipJob] Completed:', {
      jobId: JOB_ID,
      clipTitle: plan.clipTitle,
      clipVideoUrl: videoUpload?.url || finalMp4,
      youtubeUrl,
    });
    finalized = true;
  } catch (err) {
    finalized = true;
    console.error('[runClipJob] Failed:', err.message);
    if (CALLBACK_URL) {
      await postJson(CALLBACK_URL, {
        event: 'error',
        jobId: JOB_ID,
        userId: USER_ID,
        error: err.message,
      }).catch(() => {});
    }
    process.exitCode = 1;
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  escapeAssText,
  buildAssSubtitles,
  rankCaptionTracks,
  pickBestCaptionTrack,
};
