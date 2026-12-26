#!/usr/bin/env node

/**
 * Ephemeral /brag Launch Video Worker (GitHub Actions 16GB Runner & Local Test Harness)
 * --------------------------------------------------------------------------------------
 * Full 4-Stage Pipeline matching /brag + /hyperframes + /media-use skill discipline:
 * 1. Inspect: Captures website (`hyperframes capture`) or shallow-clones repo, extracts rich
 *    design tokens (`colorStats`, `design-styles.json`, `@font-face`, `animations`, `visible-text`,
 *    asset descriptions with true dimensions, clean logos — excluding contact sheets from scenes!)
 *    plus compressed visual contact-sheet / scroll screenshots & bundled music cues.
 * 2. Plan (`plan_request`): Multimodal Vision Director plans SPEC.md, brag-plan.md, scene specs,
 *    palette/grounds, typography, and matched music stem locked to strongCues/beats.
 * 3. Audio & Compose (`compose_request`): Installs local GSAP, extracts per-frame FFT audio-data JS
 *    (`window.__BRAG_AUDIO_DATA`), prepares curated SFX, generates bespoke per-scene templates +
 *    `*.motion.json` sidecars + root `index.html`.
 * 4. Check & Vision QA Repair Loop (`review_request`): Runs `hyperframes check --json` +
 *    `hyperframes snapshot --review --json`, sends `review-beats.jpg` / `review-phone.jpg` /
 *    `review-seam-*.jpg` to Vision QA for P0/P1 audit & scene repair (up to 2 passes), picks settled
 *    poster beat (`bestPosterTimeSec`), renders `--quality delivery`, verifies `ffprobe` + `audio`,
 *    extracts poster & bakes frame-0 cleanly, uploads & notifies Bob webhook.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');
const { URL } = require('url');
const {
  getFormatDimensions,
  buildFontFaceCss,
  sanitizeSceneHtml,
  buildValidMotionJson,
  snapTimestampToCues,
  flattenCheckFindings
} = require('../services/bragSkillsKnowledge');

const WORKER_SECRET = process.env.BRAG_WORKER_SECRET || process.env.TESTER_WORKER_SECRET || '';
const JOB_ID = process.env.JOB_ID || '';
const USER_ID = process.env.USER_ID || '';
const TARGET_URL = process.env.TARGET_URL || '';
const TONE = process.env.TONE || 'cinematic';
const CUSTOM_TONE = process.env.CUSTOM_TONE || '';
const CUSTOM_PROMPT = process.env.CUSTOM_PROMPT || '';
const FORMAT = process.env.FORMAT || 'landscape';
const CUSTOM_WIDTH = Number(process.env.WIDTH || 0);
const CUSTOM_HEIGHT = Number(process.env.HEIGHT || 0);
const DURATION_SEC = Math.max(12, Math.min(60, Number(process.env.DURATION_SEC || 20)));
const NO_MUSIC = process.env.NO_MUSIC === 'true';
const NO_SFX = process.env.NO_SFX === 'true';
const CALLBACK_URL = process.env.CALLBACK_URL || '';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_BRAG_BUCKET = (process.env.SUPABASE_BRAG_BUCKET || 'brag-videos').trim();

const CLOUDINARY_CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_API_KEY = (process.env.CLOUDINARY_API_KEY || '').trim();
const CLOUDINARY_API_SECRET = (process.env.CLOUDINARY_API_SECRET || '').trim();

function resolveSkillDir() {
  const candidates = [
    process.env.BRAG_SKILL_DIR,
    '/tmp/brag-skill/skills/brag',
    '/tmp/brag-skill',
    path.join(os.homedir(), '.agents', 'skills', 'brag'),
    path.join(os.homedir(), '.gemini', 'antigravity-cli', 'skills', 'brag')
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'assets', 'music')) || fs.existsSync(path.join(c, 'assets', 'sfx'))) {
      return c;
    }
  }
  return process.env.BRAG_SKILL_DIR || '/tmp/brag-skill/skills/brag';
}

function getNpxCommand() {
  return process.platform === 'win32' ? 'npx.cmd' : 'npx';
}

function resolveHyperframesRunner() {
  if (process.env.HYPERFRAMES_CLI_JS && fs.existsSync(process.env.HYPERFRAMES_CLI_JS)) {
    return { bin: process.execPath, prefix: [process.env.HYPERFRAMES_CLI_JS], shell: false };
  }
  // Check local node_modules first
  const localBin = path.resolve(__dirname, '../../node_modules/hyperframes/bin/hyperframes.mjs');
  if (fs.existsSync(localBin)) {
    return { bin: process.execPath, prefix: [localBin], shell: false };
  }
  // Check npx cache (fast offline execution if already cached)
  const npxRoots = [
    path.join(os.homedir(), 'AppData', 'Local', 'npm-cache', '_npx'),
    path.join(os.homedir(), '.npm', '_npx')
  ];
  for (const root of npxRoots) {
    if (!fs.existsSync(root)) continue;
    try {
      for (const sub of fs.readdirSync(root)) {
        const cand = path.join(root, sub, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
        if (fs.existsSync(cand)) return { bin: process.execPath, prefix: [cand], shell: false };
      }
    } catch (_) {}
  }
  return { bin: getNpxCommand(), prefix: ['--yes', 'hyperframes@0.10.20'], shell: process.platform === 'win32' };
}

function runHyperframes(args, cwd, timeoutMs = 240000) {
  const runner = resolveHyperframesRunner();
  return execFileSync(runner.bin, [...runner.prefix, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 25 * 1024 * 1024,
    shell: runner.shell,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function postJson(targetUrl, payload, extraHeaders = {}, timeoutMs = 110000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    const body = JSON.stringify(payload);
    const req = lib.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'x-worker-secret': WORKER_SECRET,
          ...extraHeaders
        },
        timeout: timeoutMs
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(raw)); } catch { resolve({ raw }); }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 400)}`));
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function notifyProgress(phase, stepMessage, extra = {}) {
  if (!CALLBACK_URL) return;
  try {
    await postJson(CALLBACK_URL, {
      event: 'progress',
      jobId: JOB_ID,
      userId: USER_ID,
      phase,
      stepMessage,
      ...extra
    }, {}, 20000);
  } catch (err) {
    console.warn('[bragWorker] Progress ping warning:', err.message);
  }
}

function runCmd(bin, args, cwd, timeoutMs = 300000) {
  return execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 25 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function copySafe(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function copyDirRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(destDir, entry.name);
    if (entry.isDirectory()) count += copyDirRecursive(s, d);
    else {
      fs.copyFileSync(s, d);
      count += 1;
    }
  }
  return count;
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

/* ============================================================================
 * PURE-NODE IMAGE DIMENSION & COLOR PALETTE HELPERS
 * ========================================================================== */

function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16)
  };
}

function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.2;
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
}

function saturationOfHex(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function probeImageDimensions(filePath) {
  try {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.svg') {
      const text = fs.readFileSync(filePath, 'utf8').slice(0, 2500);
      const vb = text.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
      if (vb) {
        const w = Math.round(Number(vb[1]));
        const h = Math.round(Number(vb[2]));
        if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
      }
      const wm = text.match(/\bwidth=["']([\d.]+)/i);
      const hm = text.match(/\bheight=["']([\d.]+)/i);
      if (wm && hm && Number(wm[1]) > 0 && Number(hm[1]) > 0) {
        const w = Math.round(Number(wm[1]));
        const h = Math.round(Number(hm[1]));
        return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
      }
      return { width: 128, height: 128, aspectRatio: 1 };
    }

    const buf = Buffer.alloc(65536);
    const fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const slice = buf.subarray(0, bytesRead);

    // PNG signature
    if (slice.length >= 24 && slice[0] === 0x89 && slice[1] === 0x50 && slice[2] === 0x4e && slice[3] === 0x47) {
      const w = slice.readUInt32BE(16);
      const h = slice.readUInt32BE(20);
      if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
    }
    // GIF
    if (slice.length >= 10 && slice.toString('ascii', 0, 3) === 'GIF') {
      const w = slice.readUInt16LE(6);
      const h = slice.readUInt16LE(8);
      if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
    }
    // WEBP (RIFF....WEBP)
    if (slice.length >= 30 && slice.toString('ascii', 0, 4) === 'RIFF' && slice.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = slice.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && slice.length >= 30) {
        const w = 1 + (slice[24] | (slice[25] << 8) | (slice[26] << 16));
        const h = 1 + (slice[27] | (slice[28] << 8) | (slice[29] << 16));
        if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
      }
      if (chunk === 'VP8 ' && slice.length >= 30) {
        const w = slice.readUInt16LE(26) & 0x3fff;
        const h = slice.readUInt16LE(28) & 0x3fff;
        if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
      }
      if (chunk === 'VP8L' && slice.length >= 25) {
        const b0 = slice[21], b1 = slice[22], b2 = slice[23], b3 = slice[24];
        const w = 1 + (((b1 & 0x3f) << 8) | b0);
        const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
      }
    }
    // JPEG SOF scanner
    if (slice.length >= 4 && slice[0] === 0xff && slice[1] === 0xd8) {
      let i = 2;
      while (i + 9 < slice.length) {
        if (slice[i] !== 0xff) { i += 1; continue; }
        const marker = slice[i + 1];
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        if (i + 4 >= slice.length) break;
        const segLen = slice.readUInt16BE(i + 2);
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb)) {
          const h = slice.readUInt16BE(i + 5);
          const w = slice.readUInt16BE(i + 7);
          if (w > 0 && h > 0) return { width: w, height: h, aspectRatio: Number((w / h).toFixed(2)) };
        }
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch (_) {}
  return { width: 0, height: 0, aspectRatio: 1 };
}

function compressImageToBase64(srcPath, maxWidth = 1152) {
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  const tmpOut = path.join(os.tmpdir(), `brag_vis_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`);
  try {
    runCmd('ffmpeg', [
      '-v', 'error', '-y',
      '-i', srcPath,
      '-vf', `scale='min(${maxWidth},iw)':-2`,
      '-q:v', '4',
      '-frames:v', '1',
      tmpOut
    ], path.dirname(srcPath), 20000);
    if (fs.existsSync(tmpOut)) {
      const buf = fs.readFileSync(tmpOut);
      if (buf.length > 0 && buf.length <= 450 * 1024) {
        return { mimeType: 'image/jpeg', base64: buf.toString('base64'), bytes: buf.length };
      }
    }
  } catch (_) {
    try {
      const raw = fs.readFileSync(srcPath);
      if (raw.length <= 420 * 1024) {
        const ext = path.extname(srcPath).toLowerCase();
        return { mimeType: ext === '.png' ? 'image/png' : 'image/jpeg', base64: raw.toString('base64'), bytes: raw.length };
      }
    } catch (_) {}
  } finally {
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (_) {}
  }
  return null;
}

function analyzePaletteFromCapture(tokens, designStyles) {
  const colorStats = Array.isArray(tokens?.colorStats) ? tokens.colorStats : [];
  const rawColors = Array.isArray(tokens?.colors) ? tokens.colors.filter((c) => typeof c === 'string' && /^#/.test(c)) : [];

  // Identify full-bleed / major area section grounds first
  const areaGrounds = colorStats
    .filter((c) => c && c.hex && ((c.areaBg || 0) > 0 || (c.maxArea || 0) >= 350000))
    .sort((a, b) => ((b.maxArea || 0) - (a.maxArea || 0)) || ((b.bgCount || 0) - (a.bgCount || 0)));

  const uniqueGrounds = [];
  for (const g of areaGrounds) {
    const h = g.hex.toUpperCase();
    if (!uniqueGrounds.includes(h)) uniqueGrounds.push(h);
  }

  let primaryBg = uniqueGrounds[0] || '';
  if (!primaryBg) {
    // Heuristic: infer from headings[0].color luminance vs rawColors
    const h0Color = tokens?.headings?.[0]?.color;
    if (h0Color && relativeLuminance(h0Color) > 0.5) {
      primaryBg = rawColors.find((c) => relativeLuminance(c) < 0.2) || '#0E1420';
    } else if (h0Color && relativeLuminance(h0Color) < 0.2) {
      primaryBg = rawColors.find((c) => relativeLuminance(c) > 0.7) || '#FFFFFF';
    } else {
      primaryBg = rawColors.find((c) => (colorStats.find((s) => s.hex?.toUpperCase() === c.toUpperCase())?.bgCount || 0) > 0) || '#0E1420';
    }
  }

  const isLight = relativeLuminance(primaryBg) >= 0.45;
  const textCandidates = colorStats
    .filter((c) => c && c.hex && (c.textCount || 0) > 0)
    .sort((a, b) => (b.textCount || 0) - (a.textCount || 0));

  const contrastingText = textCandidates.find((c) => {
    const lum = relativeLuminance(c.hex);
    return isLight ? lum < 0.25 : lum > 0.55;
  })?.hex || tokens?.headings?.[0]?.color || (isLight ? '#111827' : '#F6EFE2');

  const isDistinctFromGrounds = (hex) => {
    const u = String(hex || '').toUpperCase();
    if (!u || uniqueGrounds.includes(u) || u === primaryBg.toUpperCase()) return false;
    const lum = relativeLuminance(u);
    // Avoid near-black / near-white colors masquerading as accent against same-polarity ground
    return Math.abs(lum - relativeLuminance(primaryBg)) >= 0.14;
  };

  // Saturated interactive accent (buttons, badges, CTAs) — excluding section grounds & matching luminance neutrals
  const interactiveAccent = colorStats
    .filter((c) => c && c.hex && isDistinctFromGrounds(c.hex) && ((c.interactiveBg || 0) > 0 || saturationOfHex(c.hex) > 0.35))
    .sort((a, b) => ((b.interactiveBg || 0) - (a.interactiveBg || 0)) || (saturationOfHex(b.hex) - saturationOfHex(a.hex)))[0]?.hex;

  const saturatedRaw = rawColors
    .filter((c) => isDistinctFromGrounds(c) && saturationOfHex(c) > 0.38)
    .sort((a, b) => saturationOfHex(b) - saturationOfHex(a))[0];
  const accent = interactiveAccent || saturatedRaw || (isLight ? '#2563EB' : '#DF7F25');

  const secondaryAccent = rawColors.find(
    (c) => c.toUpperCase() !== accent.toUpperCase() && isDistinctFromGrounds(c) && saturationOfHex(c) > 0.22
  ) || accent;

  return {
    colorScheme: isLight ? 'light' : 'dark',
    background: primaryBg,
    sectionGrounds: uniqueGrounds.slice(0, 4).length ? uniqueGrounds.slice(0, 4) : [primaryBg],
    text: contrastingText,
    accent,
    secondaryAccent,
    rawColors: rawColors.slice(0, 14),
    cssVariables: tokens?.cssVariables || {},
    designStyles: {
      typography: (designStyles?.typography || []).slice(0, 6),
      buttons: (designStyles?.buttons || []).slice(0, 4),
      cards: (designStyles?.cards || []).slice(0, 4),
      glass: (designStyles?.glass || []).slice(0, 3),
      backgrounds: (designStyles?.backgrounds || []).slice(0, 4),
      nav: designStyles?.nav || null
    }
  };
}

function parseAssetDescriptionsMd(mdText) {
  const map = {};
  for (const line of String(mdText || '').split('\n')) {
    const m = line.match(/^\s*-\s+([^—\s][^—]+?)\s+—\s+(.+)$/);
    if (m) {
      map[m[1].trim().replace(/^assets\//, '')] = m[2].trim();
    }
  }
  return map;
}

function sanitizeAssetFilename(relPath) {
  return relPath
    .split('/')
    .map((seg) => seg.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('/');
}

/* ============================================================================
 * WEBSITE & GITHUB REPO DEEP EXTRACTION
 * ========================================================================== */

function dedupeHeadingText(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
  if (!s) return '';
  // Collapse exact duplicated sentence/phrase pairs emitted by stacked animated DOM nodes
  const half = Math.floor(s.length / 2);
  for (let offset = -2; offset <= 2; offset += 1) {
    const split = half + offset;
    if (split > 8 && split < s.length - 8) {
      const a = s.slice(0, split).trim().replace(/[.,!?\s]+$/, '');
      const b = s.slice(split).trim().replace(/^[.,!?\s]+/, '').replace(/[.,!?\s]+$/, '');
      if (a && a.toLowerCase() === b.toLowerCase()) return s.slice(0, split).trim();
    }
  }
  return s;
}

function extractSiteMetadata(captureDir, compDir, targetUrl) {
  const extDir = path.join(captureDir, 'extracted');
  const tokens = readJsonSafe(path.join(extDir, 'tokens.json'), {}) || {};
  const designStyles = readJsonSafe(path.join(extDir, 'design-styles.json'), {}) || {};
  const fontsManifest = readJsonSafe(path.join(extDir, 'fonts-manifest.json'), { files: [] }) || { files: [] };
  const iconsManifest = readJsonSafe(path.join(extDir, 'icons-manifest.json'), {}) || {};
  const animationsJson = readJsonSafe(path.join(extDir, 'animations.json'), {}) || {};
  const assetDescMd = fs.existsSync(path.join(extDir, 'asset-descriptions.md'))
    ? fs.readFileSync(path.join(extDir, 'asset-descriptions.md'), 'utf8')
    : '';
  const visibleText = fs.existsSync(path.join(extDir, 'visible-text.txt'))
    ? fs.readFileSync(path.join(extDir, 'visible-text.txt'), 'utf8')
    : '';

  const assetDescMap = parseAssetDescriptionsMd(assetDescMd);
  const palette = analyzePaletteFromCapture(tokens, designStyles);

  // Clean brand title & tagline strictly from tokens.title + headings[0]
  const rawTitle = String(tokens.title || '').trim();
  const titleParts = rawTitle.split(/\s*[|\-—·:]\s*/).filter(Boolean);
  const brandName = (titleParts[0] || new URL(targetUrl).hostname.replace(/^www\./, '').split('.')[0]).slice(0, 48);
  const title = rawTitle || tokens.headings?.[0]?.text?.slice(0, 90) || brandName;
  const tagline = String(tokens.description || tokens.headings?.[0]?.text || '').trim().slice(0, 260);

  // Copy local extracted .woff2/.ttf fonts into composition/assets/fonts/ and build @font-face CSS
  const fontsSrcDir = path.join(captureDir, 'assets', 'fonts');
  const fontsDestDir = path.join(compDir, 'assets', 'fonts');
  if (fs.existsSync(fontsSrcDir)) {
    fs.mkdirSync(fontsDestDir, { recursive: true });
    for (const f of fs.readdirSync(fontsSrcDir)) {
      if (/\.(woff2?|ttf|otf)$/i.test(f)) {
        copySafe(path.join(fontsSrcDir, f), path.join(fontsDestDir, f));
      }
    }
  }
  const fontFaceCss = buildFontFaceCss(fontsManifest.files || [], 'assets/fonts');
  const identifiedFonts = Array.isArray(tokens.fonts) && tokens.fonts.length
    ? tokens.fonts.map((f) => f.family).filter(Boolean)
    : [...new Set((fontsManifest.files || []).filter((f) => !f.isIcon && f.family).map((f) => f.family))];

  // Scan REAL visual assets cleanly — STRICTLY excluding contact sheets, favicons, and icons
  const captureAssetsDir = path.join(captureDir, 'assets');
  const siteDestDir = path.join(compDir, 'assets', 'site');
  fs.mkdirSync(siteDestDir, { recursive: true });

  const assets = [];
  const walkAssets = (dir, relPrefix = '') => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === 'fonts') continue;
        walkAssets(full, rel);
        continue;
      }
      const lower = entry.name.toLowerCase();
      if (/contact-sheet/i.test(lower)) continue; // NEVER copy contact sheets as scene images!
      if (/\.(ico|woff2?|ttf|otf|json|md|txt)$/i.test(lower)) continue;
      if (!/\.(jpg|jpeg|png|webp|gif|svg)$/i.test(lower)) continue;

      const isIconBadge = /^(?:favicon|icon-(?:icon|apple-touch-icon|shortcut))/i.test(lower);
      const safeRel = sanitizeAssetFilename(rel);
      const destPath = path.join(siteDestDir, safeRel);
      copySafe(full, destPath);
      const dims = probeImageDimensions(destPath);
      if (dims.width > 0 && dims.width < 12 && dims.height < 12) continue;

      const rawDesc = assetDescMap[rel] || assetDescMap[entry.name] || entry.name.replace(/[-_]/g, ' ').replace(/\.\w+$/, '');
      const isBackdrop = /(?:blueberries|olives|plums|blackberries|backdrop|harvest-table|diya-harvest|glistening|deep-aubergine|deep-potent|hero-bg|home-bg)/i.test(entry.name) || (dims.width >= 1400 && dims.aspectRatio >= 1.4 && !/product/i.test(rawDesc));
      const cleanNameHint = entry.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ');
      const desc = `${isBackdrop ? '[BACKDROP TEXTURE — full-bleed background only] ' : `[PRODUCT PHOTO — pair ONLY with "${cleanNameHint}"] `}${rawDesc}`;
      let isUiIconSvg = false;
      if (lower.endsWith('.svg')) {
        try {
          const svgHead = fs.readFileSync(destPath, 'utf8').slice(0, 900);
          if (/class=["'][^"']*lucide/i.test(svgHead) || (dims.width <= 32 && dims.height <= 32 && svgHead.length < 700)) {
            isUiIconSvg = true;
          }
        } catch (_) {}
      }
      const isLogoName = /(?:^|\/|-)logo(?:-|\.|$)/i.test(rel) && !isIconBadge && !isUiIconSvg;
      const isBrandDesc = /\blogo\b/i.test(desc) && !isIconBadge && !isUiIconSvg;
      const logoScore = isUiIconSvg ? 0 : (
        (isLogoName && !lower.endsWith('.svg') ? 100 : 0) +
        (isLogoName && lower.endsWith('.svg') ? 95 : 0) +
        (lower.endsWith('.png') && isBrandDesc ? 50 : 0) +
        (isBrandDesc ? 20 : 0) +
        (/brand|wordmark|mark/i.test(lower) ? 30 : 0)
      );

      assets.push({
        src: `assets/site/${safeRel}`,
        origRel: rel,
        filename: entry.name,
        kind: lower.endsWith('.svg') ? 'svg' : 'image',
        width: dims.width,
        height: dims.height,
        aspectRatio: dims.aspectRatio,
        description: desc,
        isIconBadge,
        isUiIconSvg,
        isLogoCandidate: isLogoName,
        logoScore
      });
    }
  };
  walkAssets(captureAssetsDir);

  // Pick crispest authentic Brand Logo by explicit filename/SVG/PNG priority (never let random hero photo steal logo slot!)
  const logoCandidates = assets
    .filter((a) => !a.isIconBadge && !a.filename.endsWith('.ico') && a.logoScore > 0)
    .sort((a, b) => b.logoScore - a.logoScore);
  const logoAsset =
    logoCandidates[0] ||
    assets.find((a) => a.origRel === String(iconsManifest?.headline?.source || '').replace(/^assets\//, '')) ||
    assets.find((a) => a.isIconBadge && !a.filename.endsWith('.ico')) ||
    null;

  // Separate showcase images (non-icon, excluding chosen logo file) from non-UI brand SVGs
  const showcaseImages = assets.filter(
    (a) => !a.isIconBadge && a !== logoAsset && !a.isLogoCandidate && a.kind === 'image' && (a.width === 0 || a.width >= 180)
  );
  const brandSvgs = assets.filter((a) => a.kind === 'svg' && !a.isUiIconSvg);

  // Visual sheets for Multimodal Vision Planner (Screenshots + Assets Contact Sheet)
  const visualSheets = [];
  const tryPushSheet = (relFile, label, maxW) => {
    const fp = path.join(captureDir, relFile);
    if (!fs.existsSync(fp)) return;
    const encoded = compressImageToBase64(fp, maxW);
    if (encoded) visualSheets.push({ label, filename: relFile, ...encoded });
  };
  tryPushSheet('screenshots/contact-sheet.jpg', 'Page Scroll Contact Sheet (top to bottom)', 896);
  tryPushSheet('assets/contact-sheet-1.jpg', 'Extracted Brand & Product Assets Contact Sheet 1', 896);
  if (!fs.existsSync(path.join(captureDir, 'assets/contact-sheet-1.jpg'))) {
    tryPushSheet('assets/contact-sheet.jpg', 'Extracted Visual Assets Contact Sheet', 896);
  }
  tryPushSheet('screenshots/scroll-000.png', 'Above-the-Fold Hero Screenshot (1920x1080)', 960);
  const scrollFiles = fs.existsSync(path.join(captureDir, 'screenshots'))
    ? fs.readdirSync(path.join(captureDir, 'screenshots')).filter((f) => /^scroll-\d+\.png$/i.test(f) && f !== 'scroll-000.png').sort()
    : [];
  if (scrollFiles.length > 0) {
    const midScroll = scrollFiles[Math.floor(scrollFiles.length / 2)];
    tryPushSheet(`screenshots/${midScroll}`, `Mid-Page Section Screenshot (${midScroll})`, 960);
  }

  return {
    sourceType: 'website',
    url: targetUrl,
    brandName,
    title,
    tagline,
    palette,
    fonts: identifiedFonts,
    fontFaceCss,
    headings: [...new Set((tokens.headings || []).map((h) => dedupeHeadingText(h.text)).filter(Boolean))].slice(0, 14),
    ctas: (tokens.ctas || []).slice(0, 10),
    sections: (tokens.sections || []).slice(0, 12),
    visibleText: visibleText
      .replace(/\[span\]\s+\S+\n(?:\[span\]\s+\S+\n){2,}/g, '') // drop kinetic per-word split span noise
      .replace(/\s+\n/g, '\n')
      .trim()
      .slice(0, 9500),
    animationSummary: animationsJson?.summary || null,
    logoSrc: logoAsset ? logoAsset.src : '',
    showcaseImages: showcaseImages.slice(0, 24),
    brandSvgs: brandSvgs.slice(0, 12),
    visualSheets: visualSheets.slice(0, 3)
  };
}

function extractRepoMetadata(repoDir, compDir, repoUrl) {
  const pkg = readJsonSafe(path.join(repoDir, 'package.json'), {}) || {};
  const readmePath = ['README.md', 'readme.md', 'README.mdx'].map((n) => path.join(repoDir, n)).find((p) => fs.existsSync(p));
  const readme = readmePath ? fs.readFileSync(readmePath, 'utf8').slice(0, 5000) : '';

  const repoName = pkg.name || repoUrl.split('/').filter(Boolean).pop().replace(/\.git$/i, '');
  const tagline = pkg.description || readme.split('\n').find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('!['))?.trim() || `${repoName} — developer preview`;

  // Deep-scan design tokens & key interactive source files
  const styleExts = ['.css', '.scss', '.sass'];
  const codeSnippets = [];
  const extractedHexes = [];
  let inferredScheme = 'dark';
  const fonts = [];

  const scanDirs = (dir, depth = 0) => {
    if (depth > 4 || codeSnippets.length >= 10) return;
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'dist', 'build', '.next', 'coverage'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDirs(full, depth + 1);
      } else {
        const lower = entry.name.toLowerCase();
        if (styleExts.some((e) => lower.endsWith(e)) || lower.includes('tailwind.config')) {
          try {
            const css = fs.readFileSync(full, 'utf8').slice(0, 6000);
            const hexMatches = css.match(/#[0-9a-fA-F]{6}\b/g) || [];
            extractedHexes.push(...hexMatches);
            if (/background(?:-color)?:\s*#?(?:fff|f8fafc|faf|fef|white)/i.test(css)) inferredScheme = 'light';
            const fontMatch = css.match(/font-family:\s*([^;}{]+)/gi) || [];
            for (const fm of fontMatch.slice(0, 3)) fonts.push(fm.replace(/font-family:\s*/i, '').trim());
            codeSnippets.push({ file: path.relative(repoDir, full).replace(/\\/g, '/'), snippet: css.slice(0, 2200) });
          } catch (_) {}
        } else if (/\.(tsx|jsx|ts|js|vue|svelte|py|go|rs)$/i.test(lower) && /(?:page|app|index|main|route|cli|dashboard|builder|home|server)/i.test(lower)) {
          if (codeSnippets.length < 8) {
            try {
              const code = fs.readFileSync(full, 'utf8').slice(0, 2600);
              codeSnippets.push({ file: path.relative(repoDir, full).replace(/\\/g, '/'), snippet: code });
            } catch (_) {}
          }
        }
      }
    }
  };
  scanDirs(repoDir);

  // Copy real repo images & SVGs preserving filenames
  const siteDestDir = path.join(compDir, 'assets', 'site');
  fs.mkdirSync(siteDestDir, { recursive: true });
  const assets = [];
  const walkImages = (dir, depth = 0) => {
    if (depth > 4 || assets.length >= 20 || !fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'dist', '.git'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkImages(full, depth + 1);
      else if (/\.(png|jpe?g|webp|svg)$/i.test(entry.name) && !/contact-sheet|favicon/i.test(entry.name)) {
        const safe = sanitizeAssetFilename(entry.name);
        const dest = path.join(siteDestDir, safe);
        copySafe(full, dest);
        const dims = probeImageDimensions(dest);
        assets.push({
          src: `assets/site/${safe}`,
          filename: entry.name,
          kind: entry.name.toLowerCase().endsWith('.svg') ? 'svg' : 'image',
          width: dims.width,
          height: dims.height,
          aspectRatio: dims.aspectRatio,
          description: entry.name.replace(/[-_]/g, ' ').replace(/\.\w+$/, ''),
          isLogoCandidate: /logo|brand|mark/i.test(entry.name)
        });
      }
    }
  };
  walkImages(repoDir);

  const uniqueHexes = [...new Set(extractedHexes.map((h) => h.toUpperCase()))];
  const isLight = inferredScheme === 'light';
  const bg = uniqueHexes.find((h) => (isLight ? relativeLuminance(h) > 0.72 : relativeLuminance(h) < 0.16)) || (isLight ? '#FFFFFF' : '#0B0F19');
  const accent = uniqueHexes.find((h) => saturationOfHex(h) > 0.45) || (isLight ? '#2563EB' : '#38BDF8');

  const logoAsset = assets.find((a) => a.isLogoCandidate) || assets.find((a) => a.kind === 'svg') || null;

  return {
    sourceType: 'github',
    url: repoUrl,
    brandName: repoName.replace(/[-_]+/g, ' '),
    title: repoName,
    tagline,
    palette: {
      colorScheme: inferredScheme,
      background: bg,
      sectionGrounds: [bg],
      text: isLight ? '#0F172A' : '#F8FAFC',
      accent,
      secondaryAccent: uniqueHexes.find((h) => h !== accent && saturationOfHex(h) > 0.3) || accent,
      rawColors: uniqueHexes.slice(0, 12),
      designStyles: {}
    },
    fonts: [...new Set(fonts)].slice(0, 4),
    fontFaceCss: '',
    headings: [repoName, tagline],
    ctas: [],
    sections: Object.keys(pkg.dependencies || {}).slice(0, 12),
    visibleText: readme,
    codeSnippets,
    logoSrc: logoAsset ? logoAsset.src : '',
    showcaseImages: assets.filter((a) => a.kind === 'image' && a !== logoAsset),
    brandSvgs: assets.filter((a) => a.kind === 'svg'),
    visualSheets: []
  };
}

/* ============================================================================
 * MUSIC CUES & BUILD-TIME AUDIO-REACTIVE FFT ENGINE (ZERO PYTHON DEPENDENCY)
 * ========================================================================== */

function loadMusicCuesCatalog(skillDir, durationSec) {
  const cuesDir = path.join(skillDir, 'assets', 'music', 'cues');
  const musicDir = path.join(skillDir, 'assets', 'music');
  const catalog = {};
  if (!fs.existsSync(cuesDir)) return catalog;

  for (const file of fs.readdirSync(cuesDir)) {
    if (!file.endsWith('.music-cues.json')) continue;
    const data = readJsonSafe(path.join(cuesDir, file));
    if (!data || !data.source?.trackStem) continue;
    const stem = data.source.trackStem;
    const mp3File = path.join(musicDir, `${stem}.mp3`);
    if (!fs.existsSync(mp3File)) continue;

    let trackDurationSec = Number(data.duration || data.source?.duration || 0);
    if (!trackDurationSec) {
      try {
        const dStr = runCmd('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp3File], musicDir, 10000);
        trackDurationSec = Number(String(dStr || '').trim()) || 0;
      } catch (_) {}
    }

    const beats = (data.beats || [])
      .map((b) => Number(typeof b === 'number' ? b : b.time))
      .filter((t) => Number.isFinite(t) && t >= 0 && t <= durationSec + 0.5)
      .map((t) => Number(t.toFixed(2)));
    let strongCues = (data.strongCues || [])
      .map((c) => Number(typeof c === 'number' ? c : c.time))
      .filter((t) => Number.isFinite(t) && t >= 0 && t <= durationSec + 0.5)
      .map((t) => Number(t.toFixed(2)));
    if (strongCues.length < 4 && Array.isArray(data.beats)) {
      const highBeats = data.beats
        .filter((b) => Number(b?.intensity || 0) >= 0.45)
        .map((b) => Number(b.time))
        .filter((t) => Number.isFinite(t) && t >= 0 && t <= durationSec + 0.5)
        .map((t) => Number(t.toFixed(2)));
      strongCues = [...new Set([...strongCues, ...highBeats])].sort((a, b) => a - b);
    }

    catalog[stem] = {
      stem,
      trackDurationSec: trackDurationSec ? Number(trackDurationSec.toFixed(2)) : 0,
      tempo: Number((data.tempo || 110).toFixed(1)),
      beats: beats.slice(0, 200),
      strongCues: strongCues.slice(0, 90)
    };
  }
  return catalog;
}

function generateAudioDataJs(musicPath, outJsPath, durationSec, fps = 30) {
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const silent = () => {
    const frames = Array.from({ length: totalFrames }, () => [0, 0, 0, 0]);
    fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
    fs.writeFileSync(outJsPath, `window.__BRAG_AUDIO_DATA = ${JSON.stringify({ fps, duration: durationSec, frames })};\n`, 'utf8');
  };

  if (!musicPath || !fs.existsSync(musicPath)) return silent();

  const tmpPcm = path.join(os.tmpdir(), `brag_pcm_${Date.now()}.f32`);
  try {
    const sampleRate = 22050;
    runCmd('ffmpeg', [
      '-v', 'error', '-y',
      '-t', String(durationSec + 0.2),
      '-i', musicPath,
      '-ac', '1',
      '-ar', String(sampleRate),
      '-f', 'f32le',
      tmpPcm
    ], path.dirname(musicPath), 30000);

    const rawBuf = fs.readFileSync(tmpPcm);
    const totalSamples = Math.floor(rawBuf.length / 4);
    if (totalSamples < 1024) return silent();
    const samples = new Float32Array(rawBuf.buffer, rawBuf.byteOffset, totalSamples);

    // Radix-2 FFT size = 1024 (bin freq = sampleRate / 1024 = 21.53 Hz)
    const N = 1024;
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i += 1) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    const rev = new Uint16Array(N);
    for (let i = 0; i < N; i += 1) {
      let x = i, y = 0;
      for (let b = 0; b < 10; b += 1) { y = (y << 1) | (x & 1); x >>= 1; }
      rev[i] = y;
    }
    const re = new Float32Array(N);
    const im = new Float32Array(N);

    const rawFrames = [];
    for (let f = 0; f < totalFrames; f += 1) {
      const center = Math.floor(((f + 0.5) / fps) * sampleRate);
      const start = Math.max(0, Math.min(totalSamples - N, center - N / 2));

      let sumSq = 0;
      for (let i = 0; i < N; i += 1) {
        const v = (samples[start + i] || 0);
        sumSq += v * v;
        const rIdx = rev[i];
        re[rIdx] = v * hann[i];
        im[rIdx] = 0;
      }
      const rms = Math.sqrt(sumSq / N);

      // In-place radix-2 iterative FFT
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1;
        const step = (-2 * Math.PI) / size;
        for (let i = 0; i < N; i += size) {
          for (let k = 0; k < half; k += 1) {
            const ang = step * k;
            const wr = Math.cos(ang), wi = Math.sin(ang);
            const tRe = wr * re[i + k + half] - wi * im[i + k + half];
            const tIm = wr * im[i + k + half] + wi * re[i + k + half];
            re[i + k + half] = re[i + k] - tRe;
            im[i + k + half] = im[i + k] - tIm;
            re[i + k] += tRe;
            im[i + k] += tIm;
          }
        }
      }

      const bandAvg = (loBin, hiBin) => {
        let acc = 0;
        for (let b = loBin; b <= hiBin; b += 1) acc += Math.hypot(re[b], im[b]);
        return acc / Math.max(1, hiBin - loBin + 1);
      };
      // 21.53 Hz/bin: Bass bins 1..11 (~21-240Hz), Mid bins 12..102 (~258-2200Hz), High bins 103..370 (~2.2-8kHz)
      rawFrames.push([rms, bandAvg(1, 11), bandAvg(12, 102), bandAvg(103, 370)]);
    }

    // 97th-percentile normalize each column cleanly to [0..1]
    const normMax = [0, 1, 2, 3].map((col) => {
      const sorted = rawFrames.map((r) => r[col]).sort((a, b) => a - b);
      const p97 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.97))] || 1e-6;
      return Math.max(p97, 1e-6);
    });
    const frames = rawFrames.map((r) =>
      r.map((v, col) => Number(Math.min(1, Math.max(0, v / normMax[col])).toFixed(3)))
    );

    fs.mkdirSync(path.dirname(outJsPath), { recursive: true });
    fs.writeFileSync(outJsPath, `window.__BRAG_AUDIO_DATA = ${JSON.stringify({ fps, duration: durationSec, frames })};\n`, 'utf8');
  } catch (err) {
    console.warn('[bragWorker] Audio FFT fallback to silent:', err.message);
    silent();
  } finally {
    try { if (fs.existsSync(tmpPcm)) fs.unlinkSync(tmpPcm); } catch (_) {}
  }
}

function installLocalGsap(compDir) {
  const dest = path.join(compDir, 'lib', 'gsap.min.js');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const roots = [
    process.env.HYPERFRAMES_CLI_JS ? path.resolve(path.dirname(process.env.HYPERFRAMES_CLI_JS), '../dist/vendor/npm') : null,
    path.resolve(__dirname, '../../node_modules/hyperframes/dist/vendor/npm'),
    ...['Local/npm-cache/_npx', '../.npm/_npx'].map((sub) => path.join(os.homedir(), 'AppData', sub)),
    path.join(os.homedir(), '.npm', '_npx')
  ].filter(Boolean);

  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    try {
      const entries = fs.readdirSync(r);
      const directGsap = entries.filter((e) => e.startsWith('gsap@')).sort().reverse();
      for (const g of directGsap) {
        const cand = path.join(r, g, 'dist', 'gsap.min.js');
        if (fs.existsSync(cand)) { fs.copyFileSync(cand, dest); return true; }
      }
      for (const sub of entries) {
        const npmDir = path.join(r, sub, 'node_modules', 'hyperframes', 'dist', 'vendor', 'npm');
        if (!fs.existsSync(npmDir)) continue;
        const gDirs = fs.readdirSync(npmDir).filter((e) => e.startsWith('gsap@')).sort().reverse();
        for (const g of gDirs) {
          const cand = path.join(npmDir, g, 'dist', 'gsap.min.js');
          if (fs.existsSync(cand)) { fs.copyFileSync(cand, dest); return true; }
        }
      }
    } catch (_) {}
  }
  return false;
}

/* ============================================================================
 * HYPERFRAMES CHECK + SNAPSHOT REVIEW RUNNER
 * ========================================================================== */

function runCheckJson(compDir, format = 'landscape') {
  const args = ['check', '--json', '--at-transitions', '--no-cache'];
  if (format === 'vertical') {
    args.push('--caption-zone', 'x0=0;y0=.65;x1=1;y1=1');
  }
  let raw = '';
  try {
    raw = runHyperframes(args, compDir, 150000);
  } catch (err) {
    raw = String(err.stdout || err.stderr || err.message || '');
  }
  try {
    const startIdx = raw.indexOf('{');
    if (startIdx >= 0) return JSON.parse(raw.slice(startIdx));
  } catch (_) {}
  return { ok: false, raw: raw.slice(0, 1800) };
}

function collectReviewSnapshots(compDir) {
  let snapOut = '';
  try {
    snapOut = runHyperframes(['snapshot', '--review', '--json'], compDir, 180000);
  } catch (err) {
    console.warn('[bragWorker] snapshot --review warning:', (err.message || '').slice(0, 220));
  }

  const snapsRoot = path.join(compDir, '.hyperframes', 'artifacts', 'snapshots');
  if (!fs.existsSync(snapsRoot)) return { reviewImages: [], snapshotJson: snapOut };

  const dirs = fs.readdirSync(snapsRoot)
    .map((name) => ({ name, dir: path.join(snapsRoot, name), mtime: fs.statSync(path.join(snapsRoot, name)).mtimeMs }))
    .filter((d) => fs.statSync(d.dir).isDirectory())
    .sort((a, b) => b.mtime - a.mtime);

  if (!dirs.length) return { reviewImages: [], snapshotJson: snapOut };

  const latest = dirs[0].dir;
  const targets = ['review-beats.jpg', 'review-phone.jpg', 'review-seam-01.jpg', 'review-seam-02.jpg', 'review-seam-03.jpg', 'review-seam-04.jpg'];
  const reviewImages = [];
  for (const name of targets) {
    const full = path.join(latest, name);
    if (!fs.existsSync(full)) continue;
    const encoded = compressImageToBase64(full, 1280);
    if (encoded) reviewImages.push({ label: name, filename: name, ...encoded });
  }
  return { reviewImages, latestDir: latest };
}

/* ============================================================================
 * SUPABASE / CLOUDINARY UPLOAD HELPERS
 * ========================================================================== */

async function uploadToSupabase(filePath, storagePath, contentType) {
  const buf = fs.readFileSync(filePath);
  const endpoint = `${SUPABASE_URL}/storage/v1/object/${SUPABASE_BRAG_BUCKET}/${storagePath}`;
  const parsed = new URL(endpoint);

  await new Promise((resolve, reject) => {
    const req = https.request(
      parsed,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          'Content-Type': contentType,
          'x-upsert': 'true',
          'Content-Length': buf.length
        },
        timeout: 120000
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(raw);
          else reject(new Error(`Supabase upload HTTP ${res.statusCode}: ${raw.slice(0, 300)}`));
        });
      }
    );
    req.on('error', reject);
    req.write(buf);
    req.end();
  });

  return `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BRAG_BUCKET}/${storagePath}`;
}

async function uploadToCloudinary(filePath, resourceType, publicId) {
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `bob_brag/${USER_ID}`;
  const sigBase = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`;
  const signature = crypto.createHash('sha1').update(sigBase).digest('hex');

  const boundary = `----BobBragBoundary${crypto.randomBytes(8).toString('hex')}`;
  const fileBuf = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);

  const fields = { api_key: CLOUDINARY_API_KEY, timestamp: String(timestamp), folder, public_id: publicId, signature };
  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
  parts.push(fileBuf);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  const body = Buffer.concat(parts);
  const parsed = new URL(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`);
  const resp = await new Promise((resolve, reject) => {
    const req = https.request(
      parsed,
      { method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length }, timeout: 120000 },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid Cloudinary JSON')); }
          } else reject(new Error(`Cloudinary HTTP ${res.statusCode}: ${raw.slice(0, 300)}`));
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
  return resp.secure_url;
}

/* ============================================================================
 * COMPOSITION FILE WRITER HELPERS
 * ========================================================================== */

function syncReferencedMusicAssets(compDir, skillDir) {
  const indexHtmlPath = path.join(compDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) return;
  let html = fs.readFileSync(indexHtmlPath, 'utf8');
  const musicSrcDir = path.join(skillDir, 'assets', 'music');
  const musicDestDir = path.join(compDir, 'assets', 'music');

  // Ensure any assets/music/*.mp3 referenced in index.html exists in compDir
  const matches = [...html.matchAll(/src=["'](assets\/music\/([^"']+\.mp3))["']/gi)];
  for (const m of matches) {
    const relPath = m[1];
    const filename = path.basename(m[2]);
    const destFile = path.join(compDir, relPath);
    if (fs.existsSync(destFile)) continue;

    const candidateSrc = path.join(musicSrcDir, filename);
    if (copySafe(candidateSrc, destFile)) {
      console.log(`[bragWorker] Synced missing referenced music track: ${relPath}`);
      continue;
    }

    // Fallback to any existing copied track in compDir/assets/music/
    const existingMp3 = fs.existsSync(musicDestDir)
      ? fs.readdirSync(musicDestDir).find((f) => f.toLowerCase().endsWith('.mp3'))
      : null;
    if (existingMp3) {
      const fallbackRel = `assets/music/${existingMp3}`;
      html = html.replaceAll(relPath, fallbackRel);
      console.warn(`[bragWorker] Missing music ${relPath}, fell back to ${fallbackRel}`);
    }
  }
  fs.writeFileSync(indexHtmlPath, html, 'utf8');
}

function writeCompositionArtifactFiles(rootDir, compDir, { planRes, compRes, width, height, fontFaceCss = '', skillDir = '' }) {
  if (planRes?.specMd) fs.writeFileSync(path.join(rootDir, 'SPEC.md'), planRes.specMd, 'utf8');
  if (planRes?.bragPlanMd) fs.writeFileSync(path.join(rootDir, 'brag-plan.md'), planRes.bragPlanMd, 'utf8');
  if (planRes?.compositionBriefMd) fs.writeFileSync(path.join(rootDir, 'composition-brief.md'), planRes.compositionBriefMd, 'utf8');
  if (planRes?.shareCopy) fs.writeFileSync(path.join(rootDir, 'share-copy.txt'), planRes.shareCopy, 'utf8');

  if (compRes?.indexHtml) {
    fs.writeFileSync(path.join(compDir, 'index.html'), compRes.indexHtml, 'utf8');
    if (skillDir) syncReferencedMusicAssets(compDir, skillDir);
  }
  const scenesDir = path.join(compDir, 'compositions');
  fs.mkdirSync(scenesDir, { recursive: true });
  for (const s of compRes?.scenes || []) {
    if (!s || !s.id || !s.html) continue;
    const cleanHtml = sanitizeSceneHtml(s.html, s.id, width, height, { fontFaceCss });
    fs.writeFileSync(path.join(scenesDir, `${s.id}.html`), cleanHtml, 'utf8');
    const motion = buildValidMotionJson(s, s.motionJson);
    fs.writeFileSync(path.join(scenesDir, `${s.id}.motion.json`), JSON.stringify(motion, null, 2), 'utf8');
  }
}

/* ============================================================================
 * MAIN EPHEMERAL WORKER PIPELINE (CAN ALSO RUN LOCAL HARNESS MODE)
 * ========================================================================== */

async function runPipeline(options = {}) {
  const cfg = {
    jobId: options.jobId || JOB_ID || `local_${Date.now()}`,
    userId: options.userId || USER_ID || 'local',
    targetUrl: options.targetUrl || TARGET_URL,
    tone: options.tone || TONE,
    customTone: options.customTone || CUSTOM_TONE,
    customPrompt: options.customPrompt || CUSTOM_PROMPT,
    format: options.format || FORMAT,
    durationSec: Number(options.durationSec || DURATION_SEC || 20),
    noMusic: options.noMusic ?? NO_MUSIC,
    noSfx: options.noSfx ?? NO_SFX,
    workBase: options.workBase || null,
    skipUpload: Boolean(options.skipUpload),
    callbackHandler: options.callbackHandler || null // allows direct local in-process testing!
  };

  const workRoot = cfg.workBase || path.join(os.tmpdir(), `bob_brag_${cfg.jobId}_${Date.now()}`);
  const rootDir = path.join(workRoot, 'brag-output');
  const compDir = path.join(rootDir, 'composition');
  const captureDir = options.captureDir || path.join(workRoot, 'capture');
  const skillDir = resolveSkillDir();

  const callBackend = async (eventPayload, timeoutMs = 115000) => {
    if (cfg.callbackHandler) return cfg.callbackHandler(eventPayload);
    return postJson(CALLBACK_URL, { jobId: cfg.jobId, userId: cfg.userId, ...eventPayload }, {}, timeoutMs);
  };

  try {
    fs.mkdirSync(compDir, { recursive: true });
    if (!cfg.targetUrl) throw new Error('TARGET_URL is required');

    const dim = getFormatDimensions(cfg.format);
    cfg.format = dim.format;
    const rawW = Number(options.width || CUSTOM_WIDTH);
    const rawH = Number(options.height || CUSTOM_HEIGHT);
    const hasCustomDims = Number.isFinite(rawW) && Number.isFinite(rawH) && rawW >= 480 && rawH >= 480;
    const clampEven = (n) => Math.max(480, Math.min(2160, Math.round(n / 2) * 2));
    const width = hasCustomDims ? clampEven(rawW) : dim.width;
    const height = hasCustomDims ? clampEven(rawH) : dim.height;

    // ------------------------------------------------------------------
    // STEP 1: Deep Inspection (Website Capture or GitHub Repo)
    // ------------------------------------------------------------------
    await notifyProgress('inspecting', 'Inspecting site design tokens, flows, fonts, and visual assets...');
    const isGitHub = /^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(cfg.targetUrl);
    let siteMeta;

    if (isGitHub) {
      const repoDir = path.join(workRoot, 'repo');
      runCmd('git', ['clone', '--depth', '1', cfg.targetUrl, repoDir], workRoot, 120000);
      siteMeta = extractRepoMetadata(repoDir, compDir, cfg.targetUrl);
    } else {
      if (!options.captureDir || !fs.existsSync(path.join(captureDir, 'extracted', 'tokens.json'))) {
        runHyperframes([
          'capture', cfg.targetUrl,
          '-o', captureDir,
          '--max-screenshots', '14'
        ], workRoot, 180000);
      }
      siteMeta = extractSiteMetadata(captureDir, compDir, cfg.targetUrl);
    }

    const musicCuesMap = loadMusicCuesCatalog(skillDir, cfg.durationSec);

    // ------------------------------------------------------------------
    // STEP 2: Vision Director Planning & Storyboard (plan_request)
    // ------------------------------------------------------------------
    await notifyProgress('planning', 'Analyzing visual screenshots, palette, and story beats...');
    // Separate heavy visualSheets when sending downstream calls
    const planRes = await callBackend({
      event: 'plan_request',
      targetUrl: cfg.targetUrl,
      tone: cfg.tone,
      customTone: cfg.customTone,
      customPrompt: cfg.customPrompt,
      format: cfg.format,
      width,
      height,
      durationSec: cfg.durationSec,
      noMusic: cfg.noMusic,
      noSfx: cfg.noSfx,
      siteMeta,
      musicCuesMap
    }, 115000);

    if (!Array.isArray(planRes?.sceneSpecs) || planRes.sceneSpecs.length === 0) {
      console.warn('[bragWorker] Backend plan_request returned no sceneSpecs — verify backend deployment is up to date.');
    }

    // Light meta copy without base64 screenshots for compose & review calls
    const lightMeta = { ...siteMeta, visualSheets: [] };

    // ------------------------------------------------------------------
    // STEP 3: Local GSAP + Bundled Music + Audio FFT + SFX Setup
    // ------------------------------------------------------------------
    await notifyProgress('composing', 'Preparing synced music beat grid, audio FFT data, and bespoke scenes...');
    installLocalGsap(compDir);
    if (!fs.existsSync(path.join(compDir, 'lib', 'gsap.min.js'))) {
      // Last-resort download if running in a bare environment without bundled vendor
      try {
        runCmd('curl', ['-fsSL', 'https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js', '-o', path.join(compDir, 'lib', 'gsap.min.js')], compDir, 25000);
      } catch (_) {}
    }

    const chosenStem = planRes?.musicStem || Object.keys(musicCuesMap)[0] || 'happy-beats-business-moves-vol-12-by-ende-dot-app';
    const musicSrcDir = path.join(skillDir, 'assets', 'music');
    const musicSrcFile = path.join(musicSrcDir, `${chosenStem}.mp3`);
    const musicDestRel = `assets/music/${chosenStem}.mp3`;
    const musicCopied = !cfg.noMusic && copySafe(musicSrcFile, path.join(compDir, musicDestRel));
    if (!cfg.noMusic && fs.existsSync(musicSrcDir)) {
      // Copy all bundled stems so fallback/repair compositions referencing any stem never 404
      for (const f of fs.readdirSync(musicSrcDir)) {
        if (f.toLowerCase().endsWith('.mp3')) {
          copySafe(path.join(musicSrcDir, f), path.join(compDir, 'assets', 'music', f));
        }
      }
    }

    // Extract FFT frame audio data for build-time audio-reactivity (`window.__sampleAudio(t)`)
    generateAudioDataJs(
      musicCopied ? path.join(compDir, musicDestRel) : null,
      path.join(compDir, 'lib', 'audio-data.js'),
      cfg.durationSec,
      30
    );

    // Copy full curated SFX library (~4MB) so repair passes adding new SFX always resolve locally
    if (!cfg.noSfx) {
      copyDirRecursive(path.join(skillDir, 'assets', 'sfx'), path.join(compDir, 'assets', 'sfx'));
    }

    const selectedMusicCues = musicCuesMap[chosenStem] || null;

    // ------------------------------------------------------------------
    // STEP 4: Bespoke Multi-Scene Parallel Composition (compose_request)
    // ------------------------------------------------------------------
    const compRes = await callBackend({
      event: 'compose_request',
      targetUrl: cfg.targetUrl,
      tone: cfg.tone,
      customTone: cfg.customTone,
      customPrompt: cfg.customPrompt,
      format: cfg.format,
      width,
      height,
      durationSec: cfg.durationSec,
      noMusic: cfg.noMusic,
      noSfx: cfg.noSfx,
      musicDestRel: musicCopied ? musicDestRel : '',
      musicCues: selectedMusicCues,
      siteMeta: lightMeta,
      plan: planRes
    }, 115000);

    writeCompositionArtifactFiles(rootDir, compDir, { planRes, compRes, width, height, fontFaceCss: siteMeta.fontFaceCss || '', skillDir });

    // ------------------------------------------------------------------
    // STEP 5: Hyperframes Check + Vision Director QA & Repair Loop
    // ------------------------------------------------------------------
    await notifyProgress('checking', 'Running Hyperframes lint/runtime check and Vision QA snapshot inspection...');
    let bestPosterTimeSec = snapTimestampToCues(Math.min(cfg.durationSec - 2.5, Math.max(2.6, cfg.durationSec * 0.25)), selectedMusicCues);
    let reviewMd = '';
    const activeScenesMap = new Map((compRes?.scenes || []).map((s) => [s.id, { ...s }]));
    let activeIndexHtml = compRes?.indexHtml || '';

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const checkReport = runCheckJson(compDir, cfg.format);
      const { reviewImages } = collectReviewSnapshots(compDir);

      try {
        const reviewRes = await callBackend({
          event: 'review_request',
          attempt,
          format: cfg.format,
          width,
          height,
          durationSec: cfg.durationSec,
          tone: cfg.tone,
          checkReport,
          reviewImages,
          specMd: planRes?.specMd || '',
          bragPlanMd: planRes?.bragPlanMd || '',
          siteMeta: lightMeta,
          musicDestRel: musicCopied ? musicDestRel : '',
          musicCues: selectedMusicCues,
          currentIndexHtml: activeIndexHtml,
          currentScenes: [...activeScenesMap.values()]
        }, 115000);

        if (reviewRes?.reviewMd) reviewMd = reviewRes.reviewMd;
        if (Number.isFinite(Number(reviewRes?.bestPosterTimeSec))) {
          bestPosterTimeSec = Math.max(0.4, Math.min(cfg.durationSec - 0.4, Number(reviewRes.bestPosterTimeSec)));
        }

        const hasPatches = Boolean(reviewRes?.patchedIndexHtml) || (Array.isArray(reviewRes?.patchedScenes) && reviewRes.patchedScenes.length > 0);
        if (hasPatches) {
          await notifyProgress('checking', `Vision Director spotted QA polish items — applying scene repair pass ${attempt}...`);
          if (reviewRes.patchedIndexHtml) activeIndexHtml = reviewRes.patchedIndexHtml;
          for (const ps of reviewRes.patchedScenes || []) {
            if (ps && ps.id && ps.html) {
              const prev = activeScenesMap.get(ps.id) || {};
              activeScenesMap.set(ps.id, { ...prev, ...ps });
            }
          }
          writeCompositionArtifactFiles(rootDir, compDir, {
            planRes: null,
            compRes: { indexHtml: activeIndexHtml, scenes: [...activeScenesMap.values()] },
            width,
            height,
            fontFaceCss: siteMeta.fontFaceCss || '',
            skillDir
          });
          if (attempt < 2) continue;
          collectReviewSnapshots(compDir);
        }
        break;
      } catch (err) {
        console.warn(`[bragWorker] review_request attempt ${attempt} warning:`, err.message);
        break;
      }
    }

    if (reviewMd) fs.writeFileSync(path.join(rootDir, 'REVIEW.md'), reviewMd, 'utf8');
    const finalCheckReport = runCheckJson(compDir, cfg.format);
    const flatFinalCheck = flattenCheckFindings(finalCheckReport);
    finalCheckReport.flatCheck = flatFinalCheck;

    // ------------------------------------------------------------------
    // STEP 6: Final Render, Stream Audit, Settled Poster & Frame-0 Bake
    // ------------------------------------------------------------------
    await notifyProgress('rendering', 'Rendering high-clarity H.264 MP4 + mixed AAC audio in headless Chromium...');
    const outRawVideo = path.join(rootDir, 'brag_raw.mp4');
    const outFinalVideo = path.join(rootDir, 'brag.mp4');
    const outPoster = path.join(rootDir, 'brag.jpg');

    const renderTimeoutMs = Math.max(420000, cfg.durationSec * 12000);
    try {
      runHyperframes(['render', '--quality', 'looks', '--output', outRawVideo], compDir, renderTimeoutMs);
    } catch (renderErr) {
      console.warn('[bragWorker] looks render failed, trying standard preset:', renderErr.message);
      runHyperframes(['render', '--quality', 'standard', '--output', outRawVideo], compDir, renderTimeoutMs);
    }

    // Verify rendered video & audio stream health
    let mediaProbe = null;
    try {
      mediaProbe = JSON.parse(runCmd('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', outRawVideo], rootDir, 30000));
    } catch (_) {}
    try {
      const audioCheckRaw = runHyperframes(['audio', outRawVideo, '--json'], rootDir, 60000);
      const aIdx = audioCheckRaw.indexOf('{');
      if (aIdx >= 0 && mediaProbe) mediaProbe.audioCheck = JSON.parse(audioCheckRaw.slice(aIdx));
    } catch (_) {}

    // Extract poster from best settled hero frame (`bestPosterTimeSec`, NEVER blind fade end!)
    runCmd('ffmpeg', ['-y', '-ss', bestPosterTimeSec.toFixed(2), '-i', outRawVideo, '-vframes', '1', '-q:v', '2', outPoster], rootDir, 30000);

    // Bake crisp poster onto frame 0 in-place so feed players never show blank/dark flash without shifting audio sync
    try {
      runCmd('ffmpeg', [
        '-y',
        '-i', outPoster,
        '-i', outRawVideo,
        '-filter_complex', `[0:v]scale=${width}:${height},setsar=1[p];[1:v]scale=${width}:${height},setsar=1[v];[v][p]overlay=0:0:enable='eq(n,0)':eof_action=pass[outv]`,
        '-map', '[outv]',
        '-map', '1:a?',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-preset', 'fast',
        '-crf', '18',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        outFinalVideo
      ], rootDir, 120000);
      fs.unlinkSync(outRawVideo);
    } catch (bakeErr) {
      console.warn('[bragWorker] frame-0 bake skipped:', bakeErr.message);
      fs.renameSync(outRawVideo, outFinalVideo);
    }

    let videoUrl = '';
    let posterUrl = '';
    let storageProvider = '';
    if (!cfg.skipUpload) {
      await notifyProgress('uploading', 'Uploading rendered video & poster...');
      if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
        const videoKey = `${cfg.userId}/${cfg.jobId}/brag.mp4`;
        const posterKey = `${cfg.userId}/${cfg.jobId}/brag.jpg`;
        videoUrl = await uploadToSupabase(outFinalVideo, videoKey, 'video/mp4');
        posterUrl = await uploadToSupabase(outPoster, posterKey, 'image/jpeg');
        storageProvider = 'supabase';
      } else if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
        videoUrl = await uploadToCloudinary(outFinalVideo, 'video', `brag_${cfg.jobId}`);
        posterUrl = await uploadToCloudinary(outPoster, 'image', `brag_poster_${cfg.jobId}`);
        storageProvider = 'cloudinary';
      } else {
        throw new Error('No media storage credentials (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY or CLOUDINARY_*) configured.');
      }

      await callBackend({
        event: 'done',
        videoUrl,
        posterUrl,
        storageProvider,
        shareCopy: planRes?.shareCopy || '',
        planMd: planRes?.bragPlanMd || '',
        specMd: planRes?.specMd || '',
        reviewMd: reviewMd || '',
        durationSec: cfg.durationSec,
        sizeBytes: fs.existsSync(outFinalVideo) ? fs.statSync(outFinalVideo).size : 0
      }, 30000);
    }

    return {
      ok: true,
      workRoot,
      rootDir,
      compDir,
      outFinalVideo,
      outPoster,
      videoUrl,
      posterUrl,
      siteMeta,
      planRes,
      finalCheckReport,
      mediaProbe,
      bestPosterTimeSec
    };
  } finally {
    if (!options.keepWorkspace) {
      try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

if (require.main === module) {
  runPipeline()
    .then(() => {
      console.log('[bragWorker] Completed job cleanly:', JOB_ID);
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[bragWorker] Fatal:', err);
      if (CALLBACK_URL) {
        try {
          await postJson(CALLBACK_URL, {
            event: 'failed',
            jobId: JOB_ID,
            userId: USER_ID,
            error: err.message || 'Brag render worker failed'
          }, {}, 20000);
        } catch (_) {}
      }
      process.exit(1);
    });
}

module.exports = {
  runPipeline,
  extractSiteMetadata,
  extractRepoMetadata,
  loadMusicCuesCatalog,
  generateAudioDataJs,
  runCheckJson,
  collectReviewSnapshots,
  analyzePaletteFromCapture,
  probeImageDimensions,
  syncReferencedMusicAssets,
  writeCompositionArtifactFiles
};
