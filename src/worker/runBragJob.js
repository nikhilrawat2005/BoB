#!/usr/bin/env node

/**
 * Ephemeral /brag Launch Video Worker (GitHub Actions 16GB Runner)
 * ----------------------------------------------------------------
 * 1. Captures website (via Hyperframes capture) or shallow-clones public GitHub repo
 * 2. Sends extracted brand copy/tokens/assets to Bob backend for LLM storyboard & composition
 * 3. Copies bundled music (ende.app CC BY 4.0) & SFX (Kenney CC0) from /tmp/brag-skill
 * 4. Runs `hyperframes check --json` (with 1 LLM repair attempt on errors)
 * 5. Renders brag.mp4, extracts brag.jpg, bakes frame 0 via ffmpeg
 * 6. Uploads brag.mp4 + brag.jpg to Supabase Storage (or Cloudinary fallback)
 * 7. Reports final URLs + share copy to Bob webhook and cleans /tmp in finally
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');
const { URL } = require('url');

const WORKER_SECRET = process.env.BRAG_WORKER_SECRET || process.env.TESTER_WORKER_SECRET || '';
const JOB_ID = process.env.JOB_ID || '';
const USER_ID = process.env.USER_ID || '';
const TARGET_URL = process.env.TARGET_URL || '';
const TONE = process.env.TONE || 'cinematic';
const CUSTOM_TONE = process.env.CUSTOM_TONE || '';
const FORMAT = process.env.FORMAT || 'landscape';
const DURATION_SEC = Number(process.env.DURATION_SEC || 20);
const NO_MUSIC = process.env.NO_MUSIC === 'true';
const NO_SFX = process.env.NO_SFX === 'true';
const CALLBACK_URL = process.env.CALLBACK_URL || '';
const BRAG_SKILL_DIR = process.env.BRAG_SKILL_DIR || '/tmp/brag-skill/skills/brag';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_BRAG_BUCKET = (process.env.SUPABASE_BRAG_BUCKET || 'brag-videos').trim();

const CLOUDINARY_CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_API_KEY = (process.env.CLOUDINARY_API_KEY || '').trim();
const CLOUDINARY_API_SECRET = (process.env.CLOUDINARY_API_SECRET || '').trim();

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
          ...extraHeaders,
        },
        timeout: timeoutMs,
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

async function notifyProgress(phase, stepMessage) {
  if (!CALLBACK_URL) return;
  try {
    await postJson(CALLBACK_URL, {
      event: 'progress',
      jobId: JOB_ID,
      userId: USER_ID,
      phase,
      stepMessage,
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
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function copySafe(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function findFiles(dir, exts, limit = 8) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (d) => {
    if (out.length >= limit) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (out.length >= limit) break;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (exts.some((ext) => entry.name.toLowerCase().endsWith(ext))) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function extractRepoMetadata(repoDir, compAssetsSiteDir) {
  const meta = {
    title: path.basename(repoDir),
    tagline: '',
    description: '',
    highlights: [],
    colors: {},
    fonts: [],
    screenshots: [],
    images: [],
  };

  const pkgPath = path.join(repoDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.name) meta.title = String(pkg.name);
      if (pkg.description) meta.tagline = String(pkg.description);
    } catch (_) {}
  }

  const readmePath = ['README.md', 'readme.md'].map((f) => path.join(repoDir, f)).find((p) => fs.existsSync(p));
  if (readmePath) {
    const raw = fs.readFileSync(readmePath, 'utf8');
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
      .filter((l) => l.length > 4 && !l.startsWith('![') && !l.startsWith('<'));
    if (!meta.title && lines[0]) meta.title = lines[0].slice(0, 60);
    if (!meta.tagline && lines[1]) meta.tagline = lines[1].slice(0, 140);
    meta.description = lines.slice(0, 8).join(' ').slice(0, 600);
    meta.highlights = lines.slice(1, 10).filter((l) => l.length < 140).slice(0, 5);
  }

  const imgs = findFiles(repoDir, ['.png', '.jpg', '.jpeg', '.webp'], 6);
  imgs.forEach((src, i) => {
    const ext = path.extname(src);
    const rel = `assets/site/repo-${i}${ext}`;
    if (copySafe(src, path.join(compAssetsSiteDir, '..', '..', rel))) {
      meta.screenshots.push(rel);
    }
  });

  return meta;
}

const NAV_NOISE_RE = /^(skip to (main )?content|sign in|log in|login|sign up|register|bag|cart|shopping bag|shopping cart|menu|search|close|open|checkout|wishlist|account|my account|profile|home|shop|about|contact|faq|help|privacy|terms|cookies?|accept all|reject all|subscribe|newsletter|back to top|\d+\s*(items?|results?))$/i;

function parseVisibleTextLines(raw) {
  const entries = [];
  const seen = new Set();
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Extract optional leading [tag] e.g. "[h1] ...", "[a] Skip to main content"
    const tagMatch = trimmed.match(/^\[([a-z0-9_-]+)\]\s*(.+)$/i);
    const tag = tagMatch ? tagMatch[1].toLowerCase() : 'text';
    const text = (tagMatch ? tagMatch[2] : trimmed).replace(/\s+/g, ' ').trim();

    if (text.length < 4) continue;
    if (NAV_NOISE_RE.test(text)) continue;

    // Drop short link/button/span UI chrome (e.g., "Shop Now", "View All", "INR")
    const wordCount = text.split(/\s+/).length;
    if ((tag === 'a' || tag === 'span' || tag === 'button' || tag === 'label') && wordCount <= 2 && text.length < 22) {
      continue;
    }

    const dedupeKey = text.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    entries.push({ tag, text });
  }
  return entries;
}

function extractSiteMetadata(captureDir, compAssetsSiteDir) {
  const meta = {
    title: '',
    tagline: '',
    description: '',
    highlights: [],
    colors: {},
    fonts: [],
    logos: [],
    screenshots: [],
    images: [],
  };

  // Optional structured metadata.json if hyperframes capture produced it
  const metaJsonPath = path.join(captureDir, 'extracted', 'metadata.json');
  if (fs.existsSync(metaJsonPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(metaJsonPath, 'utf8'));
      if (m.title) meta.title = String(m.title).trim();
      if (m.description) meta.description = String(m.description).trim();
    } catch (_) {}
  }

  const visibleTxtPath = path.join(captureDir, 'extracted', 'visible-text.txt');
  if (fs.existsSync(visibleTxtPath)) {
    const raw = fs.readFileSync(visibleTxtPath, 'utf8');
    const entries = parseVisibleTextLines(raw);

    const h1 = entries.find((e) => e.tag === 'h1');
    const h2s = entries.filter((e) => e.tag === 'h2' || e.tag === 'h3');
    const bodyLines = entries.filter((e) => e.tag === 'p' || e.tag === 'li' || e.tag === 'text');

    if (!meta.title) {
      meta.title = (h1?.text || h2s[0]?.text || entries[0]?.text || '').slice(0, 80);
    }
    const taglineCandidate =
      h2s.find((e) => e.text !== meta.title && e.text.length >= 16) ||
      bodyLines.find((e) => e.text !== meta.title && e.text.length >= 20) ||
      entries.find((e) => e.text !== meta.title && e.text.length >= 16);
    meta.tagline = (taglineCandidate?.text || meta.description || '').slice(0, 140);

    const richPool = [...h2s, ...bodyLines, ...entries]
      .map((e) => e.text)
      .filter((t) => t !== meta.title && t !== meta.tagline && t.length >= 12 && t.length <= 140);

    const uniqHighlights = [];
    const seenHl = new Set();
    for (const item of richPool) {
      const key = item.toLowerCase();
      if (!seenHl.has(key)) {
        seenHl.add(key);
        uniqHighlights.push(item);
      }
      if (uniqHighlights.length >= 6) break;
    }
    meta.highlights = uniqHighlights;

    if (!meta.description) {
      meta.description = entries
        .filter((e) => e.text.length >= 16)
        .slice(0, 8)
        .map((e) => e.text)
        .join(' ')
        .slice(0, 600);
    }
  }

  const tokensPath = path.join(captureDir, 'extracted', 'tokens.json');
  if (fs.existsSync(tokensPath)) {
    try {
      const tokens = JSON.parse(fs.readFileSync(tokensPath, 'utf8'));
      if (tokens.colors && Object.keys(tokens.colors).length > 0) {
        meta.colors = tokens.colors;
      } else if (tokens.cssVariables && typeof tokens.cssVariables === 'object') {
        const vars = tokens.cssVariables;
        const pickHex = (keys) => {
          for (const k of keys) {
            const val = String(vars[k] || '').trim();
            if (/^#[0-9a-f]{6}$/i.test(val)) return val;
          }
          return '';
        };
        const bg = pickHex(['--ink', '--bg', '--background', '--ground', '--charcoal', '--dark']);
        const text = pickHex(['--cream', '--text', '--foreground', '--ivory', '--light']);
        const accent = pickHex(['--amber', '--accent', '--primary', '--brand', '--gold', '--rust']);
        if (bg || text || accent) {
          meta.colors = {
            ...(bg ? { background: bg } : {}),
            ...(text ? { text } : {}),
            ...(accent ? { accent } : {}),
          };
        }
      }
      if (Array.isArray(tokens.fonts)) meta.fonts = tokens.fonts.slice(0, 4);
    } catch (_) {}
  }

  const copyOrCropShot = (src, dest) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try {
      // Crop top 11% navbar & bottom 11% floating chat/footer widgets for clean showcase frames
      runCmd('ffmpeg', ['-y', '-i', src, '-vf', 'crop=iw:ih*0.78:0:ih*0.11', dest], path.dirname(dest), 15000);
      return fs.existsSync(dest);
    } catch (_) {
      return copySafe(src, dest);
    }
  };

  const allImages = findFiles(captureDir, ['.png', '.jpg', '.jpeg', '.webp'], 16);
  let logoIdx = 0;
  let shotIdx = 0;
  let imgIdx = 0;

  for (const src of allImages) {
    const lower = src.toLowerCase();
    const ext = path.extname(src);
    if (/(logo|brand|mark|flame|favicon)/.test(lower) && logoIdx < 4) {
      const rel = `assets/site/logo-${logoIdx++}${ext}`;
      if (copySafe(src, path.join(compAssetsSiteDir, '..', '..', rel))) {
        meta.logos.push(rel);
      }
    } else if (/(screenshot|desktop|mobile|viewport|hero|capture|scroll-)/.test(lower) && shotIdx < 6) {
      const rel = `assets/site/shot-${shotIdx++}${ext}`;
      const dest = path.join(compAssetsSiteDir, '..', '..', rel);
      if (copyOrCropShot(src, dest)) {
        meta.screenshots.push(rel);
      }
    } else if (imgIdx < 8) {
      const rel = `assets/site/img-${imgIdx++}${ext}`;
      if (copySafe(src, path.join(compAssetsSiteDir, '..', '..', rel))) {
        meta.images.push(rel);
      }
    }
  }

  // Ensure screenshots always has fallback images if none matched screenshot naming
  if (meta.screenshots.length === 0 && meta.images.length > 0) {
    meta.screenshots.push(...meta.images.slice(0, 3));
  }

  return meta;
}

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
          'Content-Length': buf.length,
        },
        timeout: 120000,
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

  const fields = {
    api_key: CLOUDINARY_API_KEY,
    timestamp: String(timestamp),
    folder,
    public_id: publicId,
    signature,
  };

  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
  parts.push(fileBuf);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  const body = Buffer.concat(parts);
  const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`;
  const parsed = new URL(url);

  const resp = await new Promise((resolve, reject) => {
    const req = https.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': body.length,
        },
        timeout: 120000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid Cloudinary JSON')); }
          } else {
            reject(new Error(`Cloudinary HTTP ${res.statusCode}: ${raw.slice(0, 300)}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  return resp.secure_url;
}

async function main() {
  const workDir = `/tmp/brag-work-${JOB_ID}`;
  const captureDir = path.join(workDir, 'capture');
  const outDir = path.join(workDir, 'brag-output');
  const compDir = path.join(outDir, 'composition');

  try {
    fs.mkdirSync(captureDir, { recursive: true });
    fs.mkdirSync(path.join(compDir, 'compositions'), { recursive: true });
    fs.mkdirSync(path.join(compDir, 'assets', 'site'), { recursive: true });
    fs.mkdirSync(path.join(compDir, 'assets', 'music'), { recursive: true });
    fs.mkdirSync(path.join(compDir, 'assets', 'sfx', 'impact'), { recursive: true });

    await notifyProgress(2, 'Phase 2: Capturing target project / website...');

    const isGitHubRepo = /^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(TARGET_URL);
    let siteMeta;
    if (isGitHubRepo) {
      const repoDir = path.join(workDir, 'repo');
      const cleanRepoUrl = TARGET_URL.replace(/\/+$/, '').replace(/\.git$/, '') + '.git';
      runCmd('git', ['clone', '--depth', '1', cleanRepoUrl, repoDir], workDir, 120000);
      siteMeta = extractRepoMetadata(repoDir, path.join(compDir, 'assets', 'site'));
    } else {
      try {
        runCmd(
          'npx',
          [
            '--yes',
            'hyperframes@0.10.20',
            'capture',
            TARGET_URL,
            '--output',
            captureDir,
            '--skip-vision',
            '--max-screenshots',
            '6',
            '--timeout',
            '60000',
            '--json',
          ],
          workDir,
          180000
        );
      } catch (capErr) {
        console.warn('[bragWorker] capture warning:', capErr.message);
      }
      siteMeta = extractSiteMetadata(captureDir, path.join(compDir, 'assets', 'site'));
    }

    await notifyProgress(3, 'Phase 3: Generating AI storyboard & Hyperframes scenes...');
    const composed = await postJson(CALLBACK_URL, {
      event: 'compose_request',
      jobId: JOB_ID,
      userId: USER_ID,
      url: TARGET_URL,
      tone: TONE,
      customTone: CUSTOM_TONE,
      format: FORMAT,
      durationSec: DURATION_SEC,
      noMusic: NO_MUSIC,
      noSfx: NO_SFX,
      siteMeta,
    });

    fs.writeFileSync(path.join(outDir, 'brag-plan.md'), composed.bragPlanMd || '', 'utf8');
    fs.writeFileSync(path.join(outDir, 'share-copy.txt'), composed.shareCopy || '', 'utf8');
    fs.writeFileSync(path.join(compDir, 'index.html'), composed.indexHtml || '', 'utf8');
    fs.writeFileSync(path.join(compDir, 'hyperframes.json'), JSON.stringify({ paths: { blocks: 'compositions', assets: 'assets' } }, null, 2));

    for (const s of composed.scenes || []) {
      fs.writeFileSync(path.join(compDir, 'compositions', `${s.id}.html`), s.html, 'utf8');
    }

    if (!NO_MUSIC && composed.musicTrack) {
      copySafe(
        path.join(BRAG_SKILL_DIR, 'assets', 'music', composed.musicTrack),
        path.join(compDir, 'assets', 'music', composed.musicTrack)
      );
    }
    if (!NO_SFX) {
      copySafe(
        path.join(BRAG_SKILL_DIR, 'assets', 'sfx', 'impact', 'impactSoft_medium_001.ogg'),
        path.join(compDir, 'assets', 'sfx', 'impact', 'impactSoft_medium_001.ogg')
      );
      copySafe(
        path.join(BRAG_SKILL_DIR, 'assets', 'sfx', 'impact', 'impactBell_heavy_000.ogg'),
        path.join(compDir, 'assets', 'sfx', 'impact', 'impactBell_heavy_000.ogg')
      );
    }

    await notifyProgress(4, 'Phase 4: Running Hyperframes check & rendering MP4...');

    let checkOk = false;
    try {
      runCmd('npx', ['--yes', 'hyperframes@0.10.20', 'check', '--json'], compDir, 180000);
      checkOk = true;
    } catch (chkErr) {
      console.warn('[bragWorker] Check failed, attempting LLM repair:', chkErr.stdout || chkErr.message);
      const repair = await postJson(CALLBACK_URL, {
        event: 'repair_request',
        jobId: JOB_ID,
        userId: USER_ID,
        checkReport: (chkErr.stdout || chkErr.message || '').slice(0, 6000),
        scenes: composed.scenes,
        musicTrack: composed.musicTrack,
      });
      if (repair?.ok && Array.isArray(repair.scenes)) {
        if (repair.indexHtml) fs.writeFileSync(path.join(compDir, 'index.html'), repair.indexHtml, 'utf8');
        for (const s of repair.scenes) {
          fs.writeFileSync(path.join(compDir, 'compositions', `${s.id}.html`), s.html, 'utf8');
        }
        runCmd('npx', ['--yes', 'hyperframes@0.10.20', 'check', '--json'], compDir, 180000);
        checkOk = true;
      }
    }

    if (!checkOk) {
      throw new Error('Hyperframes check gate failed after repair attempt');
    }

    const mp4Path = path.join(outDir, 'brag.mp4');
    const jpgPath = path.join(outDir, 'brag.jpg');
    runCmd('npx', ['--yes', 'hyperframes@0.10.20', 'render', '--quality', 'delivery', '--output', mp4Path], compDir, 420000);

    // Extract settled poster from final scene & bake as frame 0
    const posterTime = Math.max(1, DURATION_SEC - 1.5);
    runCmd('ffmpeg', ['-y', '-ss', String(posterTime), '-i', mp4Path, '-frames:v', '1', '-q:v', '2', jpgPath], outDir, 60000);

    const posterMp4Path = path.join(outDir, 'brag.poster.mp4');
    runCmd(
      'ffmpeg',
      [
        '-y', '-i', mp4Path, '-i', jpgPath,
        '-filter_complex', "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]",
        '-map', '[v]', '-map', '0:a?',
        '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p',
        '-c:a', 'copy', '-movflags', '+faststart', posterMp4Path,
      ],
      outDir,
      120000
    );
    fs.renameSync(posterMp4Path, mp4Path);

    const sizeBytes = fs.statSync(mp4Path).size;

    let videoUrl = null;
    let posterUrl = null;
    let storageProvider = null;

    if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
      videoUrl = await uploadToSupabase(mp4Path, `${USER_ID}/${JOB_ID}/brag.mp4`, 'video/mp4');
      posterUrl = await uploadToSupabase(jpgPath, `${USER_ID}/${JOB_ID}/brag.jpg`, 'image/jpeg');
      storageProvider = 'supabase';
    } else if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
      videoUrl = await uploadToCloudinary(mp4Path, 'video', `${JOB_ID}_video`);
      posterUrl = await uploadToCloudinary(jpgPath, 'image', `${JOB_ID}_poster`);
      storageProvider = 'cloudinary';
    } else {
      throw new Error('No storage configured: set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or CLOUDINARY_* secrets in GitHub Actions.');
    }

    await postJson(CALLBACK_URL, {
      event: 'done',
      jobId: JOB_ID,
      userId: USER_ID,
      videoUrl,
      posterUrl,
      shareCopy: composed.shareCopy,
      planMd: composed.bragPlanMd,
      durationSec: DURATION_SEC,
      sizeBytes,
      storageProvider,
      creditsLine: 'Music: Sascha Ende, ende.app (CC BY 4.0) · SFX: Kenney (CC0)',
    });
  } catch (err) {
    console.error('[bragWorker] Fatal error:', err);
    if (CALLBACK_URL) {
      await postJson(CALLBACK_URL, {
        event: 'failed',
        jobId: JOB_ID,
        userId: USER_ID,
        error: err.message,
      }).catch(() => {});
    }
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main();
