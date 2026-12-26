#!/usr/bin/env node

/**
 * Ephemeral Instagram Reel Ingestion Worker (GitHub Actions / Local CLI)
 * ----------------------------------------------------------------------
 * Downloads a public Instagram Reel into an ephemeral temp folder,
 * extracts compressed mono audio + deduplicated keyframes via ffmpeg,
 * streams them in small chunks to the Bob backend webhook for Gemini STT + Vision,
 * and deletes ALL downloaded media immediately inside a `finally` block.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');
const { URL } = require('url');

let sharp = null;
try { sharp = require('sharp'); } catch (_) {}

let playwright = null;
try { playwright = require('playwright'); } catch (_) {}

const WORKER_SECRET = process.env.REEL_WORKER_SECRET || process.env.TESTER_WORKER_SECRET || '';
const IG_COOKIES_B64 = process.env.IG_COOKIES_B64 || '';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
];

function pickUA() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function extractShortcode(url) {
  const m = String(url || '').match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

function postWebhook(callbackUrl, payload, retries = 2, timeoutMs = 55000) {
  const attempt = () => new Promise((resolve, reject) => {
    const parsed = new URL(callbackUrl);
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
        },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try { resolve(JSON.parse(raw)); } catch { resolve({ raw }); }
          } else {
            reject(new Error(`Webhook HTTP ${res.statusCode}: ${raw.slice(0, 300)}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Webhook request timed out (${Math.round(timeoutMs / 1000)}s)`));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  return attempt().catch(async (err) => {
    if (retries > 0) {
      console.warn(`[reelWorker] Webhook retry (${err.message})`);
      await sleep(1500);
      return postWebhook(callbackUrl, payload, retries - 1, timeoutMs);
    }
    throw err;
  });
}

async function reportProgress(callbackUrl, jobId, userId, status, stepMessage) {
  console.log(`[reelWorker] [${status}] ${stepMessage}`);
  try {
    await postWebhook(callbackUrl, {
      event: 'progress',
      jobId,
      userId,
      status,
      stepMessage,
    }, 1);
  } catch (e) {
    console.warn(`[reelWorker] Progress webhook warning: ${e.message}`);
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function downloadBinary(url, destPath, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': pickUA(),
      'Referer': 'https://www.instagram.com/',
      ...extraHeaders,
    },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`CDN HTTP ${res.status}`);
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new Error('CDN returned HTML instead of video stream');
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 15000) {
    throw new Error(`Downloaded media too small (${buf.length} bytes)`);
  }
  fs.writeFileSync(destPath, buf);
  return buf.length;
}

/**
 * Layer 1: Fetch public /embed/captioned/ page (lowest block risk, no login).
 */
async function tryEmbedExtraction(shortcode, videoPath) {
  const embedUrl = `https://www.instagram.com/reel/${shortcode}/embed/captioned/`;
  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent': pickUA(),
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) throw new Error(`Embed HTTP ${res.status}`);
  const html = await res.text();

  // Extract video_url from embedded script JSON or video src tag
  let videoUrl = null;
  const jsonVideoMatch = html.match(/"video_url"\s*:\s*"([^"]+)"/);
  if (jsonVideoMatch) {
    videoUrl = decodeHtmlEntities(jsonVideoMatch[1]);
  } else {
    const srcMatch = html.match(/<video[^>]+src=["']([^"']+)["']/i);
    if (srcMatch) videoUrl = decodeHtmlEntities(srcMatch[1]);
  }

  // Extract caption & author if embedded
  let author = '';
  let caption = '';
  const ownerMatch = html.match(/"username"\s*:\s*"([^"]+)"/);
  if (ownerMatch) author = decodeHtmlEntities(ownerMatch[1]);
  const capMatch = html.match(/class=["']Caption["'][^>]*>([\s\S]*?)<\/div>/i);
  if (capMatch) {
    caption = decodeHtmlEntities(capMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  }

  if (!videoUrl) {
    throw new Error('No video_url found in embed HTML');
  }

  await downloadBinary(videoUrl, videoPath);
  return { method: 'embed_captioned', author, caption };
}

/**
 * Supplement caption/author from public embed HTML if primary method missed caption.
 */
async function fetchPublicEmbedMeta(shortcode) {
  try {
    const res = await fetch(`https://www.instagram.com/reel/${shortcode}/embed/captioned/`, {
      headers: {
        'User-Agent': pickUA(),
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return {};
    const html = await res.text();
    const ownerMatch = html.match(/"username"\s*:\s*"([^"]+)"/);
    const capMatch = html.match(/class=["']Caption["'][^>]*>([\s\S]*?)<\/div>/i);
    return {
      author: ownerMatch ? decodeHtmlEntities(ownerMatch[1]) : '',
      caption: capMatch ? decodeHtmlEntities(capMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : '',
    };
  } catch {
    return {};
  }
}

/**
 * Layer 2a: Run yt-dlp cleanly (optionally with cookies).
 */
function tryYtDlp(reelUrl, workDir, cookiePath = null) {
  const outTemplate = path.join(workDir, 'video.%(ext)s');
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--write-info-json',
    '--user-agent', pickUA(),
    '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
    '--merge-output-format', 'mp4',
    '-o', outTemplate,
  ];
  if (cookiePath && fs.existsSync(cookiePath)) {
    args.push('--cookies', cookiePath);
  }
  args.push(reelUrl);

  execFileSync('yt-dlp', args, { stdio: 'pipe', timeout: 45000 });

  const files = fs.readdirSync(workDir);
  const videoFile = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!videoFile) throw new Error('yt-dlp produced no video file');

  let author = '';
  let caption = '';
  const infoFile = files.find((f) => f.endsWith('.info.json'));
  if (infoFile) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(workDir, infoFile), 'utf8'));
      author = info.uploader_id || info.uploader || info.channel || '';
      caption = info.description || info.title || '';
    } catch (_) {}
  }

  const finalPath = path.join(workDir, 'video.mp4');
  const rawPath = path.join(workDir, videoFile);
  if (rawPath !== finalPath) {
    fs.renameSync(rawPath, finalPath);
  }
  return { method: cookiePath ? 'yt_dlp_cookies' : 'yt_dlp_public', author, caption };
}

/**
 * Layer 2b: Playwright embed interception fallback (captures CDN video stream).
 */
function findSystemChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

async function tryPlaywrightEmbed(shortcode, videoPath) {
  if (!playwright) throw new Error('Playwright not available');
  const executablePath = findSystemChromePath();
  const browser = await playwright.chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  let interceptedVideoUrl = null;
  let meta = { author: '', caption: '' };
  try {
    const context = await browser.newContext({
      userAgent: pickUA(),
      viewport: { width: 412, height: 915 },
    });
    const page = await context.newPage();
    page.on('response', (resp) => {
      try {
        const u = resp.url();
        const ct = String(resp.headers()['content-type'] || '').toLowerCase();
        if (!interceptedVideoUrl && (ct.includes('video/mp4') || (/\.mp4(\?|$)/i.test(u) && (u.includes('cdninstagram') || u.includes('fbcdn'))))) {
          interceptedVideoUrl = u;
        }
      } catch (_) {}
    });

    await page.goto(`https://www.instagram.com/reel/${shortcode}/embed/captioned/`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForTimeout(3000);

    const domData = await page.evaluate(() => {
      const v = document.querySelector('video');
      const cap = document.querySelector('.Caption');
      const usr = document.querySelector('.UsernameText');
      return {
        src: v ? (v.currentSrc || v.src || '') : '',
        caption: cap ? cap.innerText.trim() : '',
        author: usr ? usr.innerText.trim() : '',
      };
    }).catch(() => ({}));

    if (!interceptedVideoUrl && domData.src) interceptedVideoUrl = domData.src;
    meta = { author: domData.author || '', caption: domData.caption || '' };
  } finally {
    await browser.close().catch(() => {});
  }

  if (!interceptedVideoUrl) {
    throw new Error('Playwright embed interception found no video stream');
  }
  await downloadBinary(interceptedVideoUrl, videoPath);
  return { method: 'playwright_embed', ...meta };
}

/**
 * Extract compressed 16kHz mono MP3 audio (<250 KB for typical reels).
 */
function extractAudio(videoPath, audioPath) {
  try {
    execFileSync('ffmpeg', [
      '-y', '-i', videoPath,
      '-vn', '-ac', '1', '-ar', '16000', '-b:a', '24k',
      audioPath,
    ], { stdio: 'pipe', timeout: 60000 });
    if (fs.existsSync(audioPath) && fs.statSync(audioPath).size > 2048) {
      return audioPath;
    }
  } catch (err) {
    console.warn(`[reelWorker] Audio extraction skipped (maybe silent reel): ${err.message}`);
  }
  return null;
}

/**
 * Compute lightweight 8x8 grayscale perceptual average hash using sharp (if available).
 */
async function frameFingerprint(filePath) {
  if (!sharp) {
    const stat = fs.statSync(filePath);
    return String(Math.round(stat.size / 1500));
  }
  const { data } = await sharp(filePath)
    .resize(9, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // dHash: compare adjacent horizontal pixels (64 bits)
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }
  return bits;
}

function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

/**
 * Probe video duration in seconds via ffprobe so interval sampling covers the entire reel.
 */
function probeVideoDurationSec(videoPath) {
  try {
    const out = execFileSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      videoPath,
    ], { stdio: 'pipe', timeout: 15000 }).toString().trim();
    const sec = parseFloat(out);
    return Number.isFinite(sec) && sec > 0 ? sec : 30;
  } catch {
    return 30;
  }
}

/**
 * Extract up to 14 visually distinct keyframes across the full reel using
 * sensitive scene detection + uniform full-duration sampling + strict dHash dedup.
 */
async function extractKeyframes(videoPath, framesDir) {
  fs.mkdirSync(framesDir, { recursive: true });
  const durationSec = probeVideoDurationSec(videoPath);

  // 1. Sensitive scene detection (0.08 catches text overlay & slide transitions)
  try {
    execFileSync('ffmpeg', [
      '-y', '-i', videoPath,
      '-vf', "select='gt(scene,0.08)',scale='min(860,iw)':-2",
      '-vsync', 'vfr',
      '-q:v', '5',
      '-frames:v', '18',
      path.join(framesDir, 'scene_%03d.jpg'),
    ], { stdio: 'pipe', timeout: 60000 });
  } catch (e) {
    console.warn(`[reelWorker] Scene extraction note: ${e.message}`);
  }

  // 2. ALWAYS also sample uniformly across the whole reel (~12 evenly spaced points)
  // so fast-paced reels with changing text over a steady background never miss slides.
  const targetInterval = Math.max(1.2, durationSec / 12);
  const fpsExpr = `fps=1/${targetInterval.toFixed(2)},scale='min(860,iw)':-2`;
  try {
    execFileSync('ffmpeg', [
      '-y', '-i', videoPath,
      '-vf', fpsExpr,
      '-q:v', '5',
      '-frames:v', '14',
      path.join(framesDir, 'tick_%03d.jpg'),
    ], { stdio: 'pipe', timeout: 60000 });
  } catch (e) {
    console.warn(`[reelWorker] Uniform frame extraction note: ${e.message}`);
  }

  const files = fs.readdirSync(framesDir).filter((f) => f.endsWith('.jpg')).sort();

  // Interleave tick & scene frames sorted by filename, deduplicating only near-exact frames (hamming <= 2)
  const kept = [];
  const seenHashes = [];
  for (const fname of files) {
    if (kept.length >= 14) break;
    const fpath = path.join(framesDir, fname);
    const hash = await frameFingerprint(fpath).catch(() => fname);
    const isDuplicate = sharp
      ? seenHashes.some((prev) => hammingDistance(prev, hash) <= 2)
      : seenHashes.includes(hash);
    if (!isDuplicate) {
      seenHashes.push(hash);
      kept.push(fpath);
    }
  }
  return kept;
}

/**
 * Shared pipeline used both by CLI worker and direct MP4 upload fallback.
 */
async function processVideoFile({ videoPath, workDir, callbackUrl, jobId, userId, reelUrl, shortcode, initialMeta = {} }) {
  const audioPath = path.join(workDir, 'audio.mp3');
  const framesDir = path.join(workDir, 'frames');

  // 1. Extract Audio & Transcribe via Backend Webhook (Gemini Multimodal Pool)
  await reportProgress(callbackUrl, jobId, userId, 'transcribing', 'Extracting audio & transcribing speech...');
  let transcript = '';
  const extractedAudio = extractAudio(videoPath, audioPath);
  if (extractedAudio) {
    const audioBase64 = fs.readFileSync(extractedAudio).toString('base64');
    // Immediately delete local audio file once read into buffer
    fs.rmSync(extractedAudio, { force: true });

    try {
      const sttRes = await postWebhook(callbackUrl, {
        event: 'transcribe_audio',
        jobId,
        userId,
        audioBase64,
        mimeType: 'audio/mp3',
      });
      transcript = sttRes.transcript || '';
    } catch (sttErr) {
      console.warn(`[reelWorker] STT warning: ${sttErr.message}`);
    }
  }

  // 2. Extract Keyframes & Read Images via Backend Webhook (Gemini Vision / OpenRouter)
  await reportProgress(callbackUrl, jobId, userId, 'reading_frames', 'Sampling keyframes across full reel & running Vision OCR...');
  const framePaths = await extractKeyframes(videoPath, framesDir);
  const frameAnalyses = [];

  if (framePaths.length > 0) {
    const BATCH_SIZE = 5;
    const totalBatches = Math.ceil(framePaths.length / BATCH_SIZE);
    for (let i = 0; i < framePaths.length; i += BATCH_SIZE) {
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;
      await reportProgress(
        callbackUrl,
        jobId,
        userId,
        'reading_frames',
        `Reading ${framePaths.length} keyframes (batch ${batchNum}/${totalBatches})...`
      );
      const slice = framePaths.slice(i, i + BATCH_SIZE);
      const framesPayload = slice.map((fp, idx) => ({
        index: i + idx + 1,
        mimeType: 'image/jpeg',
        base64: fs.readFileSync(fp).toString('base64'),
      }));
      try {
        const visRes = await postWebhook(callbackUrl, {
          event: 'analyze_frames',
          jobId,
          userId,
          batchIndex: batchNum - 1,
          frames: framesPayload,
        });
        if (visRes && visRes.analysis) {
          frameAnalyses.push(visRes.analysis);
        }
      } catch (visErr) {
        console.warn(`[reelWorker] Frame batch ${i} vision warning: ${visErr.message}`);
      }
    }
  }

  // Ensure caption is captured even if download method only grabbed video URL
  if (!initialMeta.caption && shortcode) {
    const extraMeta = await fetchPublicEmbedMeta(shortcode);
    if (extraMeta.caption) initialMeta.caption = extraMeta.caption;
    if (!initialMeta.author && extraMeta.author) initialMeta.author = extraMeta.author;
  }

  // 3. Delete ALL media files before finalizing
  await reportProgress(callbackUrl, jobId, userId, 'cleaning_media', 'Deleting temporary video, audio & frame files...');
  fs.rmSync(videoPath, { force: true });
  fs.rmSync(framesDir, { recursive: true, force: true });

  // 4. Finalize extraction on Backend (Repo/Web Enrichment + Knowledge Graph Merge)
  await reportProgress(callbackUrl, jobId, userId, 'cleaning_media', 'Media deleted — researching mentioned GitHub repos & websites, then updating Mind Map...');
  const finalRes = await postWebhook(callbackUrl, {
    event: 'finalize_extraction',
    jobId,
    userId,
    url: reelUrl,
    shortcode,
    author: initialMeta.author || '',
    caption: initialMeta.caption || '',
    extractMethod: initialMeta.method || 'unknown',
    frameCount: framePaths.length,
    transcript,
    frameAnalyses,
    mediaDeleted: true,
  }, 0, 55000);

  return finalRes;
}

async function main() {
  const jobId = process.env.JOB_ID || process.argv[2];
  const userId = process.env.USER_ID || process.argv[3];
  const reelUrl = process.env.REEL_URL || process.argv[4];
  const callbackUrl = process.env.CALLBACK_URL || process.argv[5];
  const delaySeconds = Number(process.env.PACE_DELAY_SECONDS || '0');

  if (!jobId || !userId || !reelUrl || !callbackUrl) {
    console.error('Missing JOB_ID, USER_ID, REEL_URL, or CALLBACK_URL');
    process.exit(1);
  }

  const shortcode = extractShortcode(reelUrl) || `reel_${Date.now()}`;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `reel-${jobId}-`));
  const videoPath = path.join(workDir, 'video.mp4');
  let cookiePath = null;

  try {
    // Pacing cooldown for batch submissions (reduces datacenter IP burst rate-limits)
    // Keep status as 'booting' (NOT 'queued') so pumpReelQueue never mistakes this active runner for an idle worker.
    if (delaySeconds > 0) {
      await reportProgress(callbackUrl, jobId, userId, 'booting', `Anti-block pacing cooldown (${delaySeconds}s)...`);
      await sleep(delaySeconds * 1000);
    }

    await reportProgress(callbackUrl, jobId, userId, 'downloading', 'Fetching public Reel via anti-block pipeline...');

    let downloadMeta = null;
    const errors = [];

    // Layer 1: Public /embed/captioned/ CDN stream
    try {
      downloadMeta = await tryEmbedExtraction(shortcode, videoPath);
      console.log(`[reelWorker] Layer 1 (embed_captioned) succeeded`);
    } catch (e1) {
      errors.push(`Layer1(embed): ${e1.message}`);
    }

    // Layer 2a: Paced cookie-less yt-dlp
    if (!downloadMeta) {
      try {
        downloadMeta = tryYtDlp(reelUrl, workDir, null);
        console.log(`[reelWorker] Layer 2a (yt-dlp public) succeeded`);
      } catch (e2) {
        errors.push(`Layer2a(yt-dlp): ${e2.message}`);
      }
    }

    // Layer 2b: Playwright embed interception
    if (!downloadMeta) {
      try {
        downloadMeta = await tryPlaywrightEmbed(shortcode, videoPath);
        console.log(`[reelWorker] Layer 2b (playwright embed) succeeded`);
      } catch (e2b) {
        errors.push(`Layer2b(playwright): ${e2b.message}`);
      }
    }

    // Layer 3: Optional throwaway burner cookie (only if cookie-less methods hit wall)
    if (!downloadMeta && IG_COOKIES_B64.trim()) {
      try {
        cookiePath = path.join(workDir, 'cookies.txt');
        fs.writeFileSync(cookiePath, Buffer.from(IG_COOKIES_B64.trim(), 'base64').toString('utf8'));
        downloadMeta = tryYtDlp(reelUrl, workDir, cookiePath);
        console.log(`[reelWorker] Layer 3 (burner cookie yt-dlp) succeeded`);
      } catch (e3) {
        errors.push(`Layer3(cookies): ${e3.message}`);
      } finally {
        if (cookiePath && fs.existsSync(cookiePath)) fs.rmSync(cookiePath, { force: true });
      }
    }

    if (!downloadMeta || !fs.existsSync(videoPath)) {
      console.error(`[reelWorker] All automated download layers blocked: ${errors.join(' | ')}`);
      await postWebhook(callbackUrl, {
        event: 'download_blocked',
        jobId,
        userId,
        url: reelUrl,
        shortcode,
        errors,
      });
      return;
    }

    await processVideoFile({
      videoPath,
      workDir,
      callbackUrl,
      jobId,
      userId,
      reelUrl,
      shortcode,
      initialMeta: downloadMeta,
    });

    console.log(`[reelWorker] Job ${jobId} completed cleanly.`);
    return;
  } catch (err) {
    console.error(`[reelWorker] Job ${jobId} failed:`, err);
    await postWebhook(callbackUrl, {
      event: 'failed',
      jobId,
      userId,
      error: err.message,
    }).catch(() => {});
    process.exitCode = 1;
    return;
  } finally {
    // Guaranteed cleanup — zero video/audio/frames/cookies left behind
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
      console.log(`[reelWorker] Cleaned temp directory ${workDir}`);
    } catch (_) {}
  }
}

if (require.main === module) {
  main();
}

module.exports = { processVideoFile, extractAudio, extractKeyframes, extractShortcode };
