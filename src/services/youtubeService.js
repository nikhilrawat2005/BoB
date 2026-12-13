const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { YoutubeTranscript } = require('youtube-transcript');

/**
 * YouTube Service — Extracts video transcripts automatically from any YouTube URL.
 * No API key required. Works on any public video with captions enabled.
 */

const USER_AGENT_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const INNERTUBE_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const INNERTUBE_CLIENTS = [
  {
    name: 'IOS',
    context: { client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', hl: 'en', gl: 'US' } },
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
  },
  {
    name: 'ANDROID',
    context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en', gl: 'US' } },
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
  },
  {
    name: 'TV_EMBED',
    context: { client: { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0', hl: 'en', gl: 'US' }, thirdParty: { embedUrl: 'https://www.youtube.com/' } },
    ua: USER_AGENT_WEB,
  },
];

/**
 * Extracts the YouTube video ID from any URL format:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://youtube.com/shorts/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://m.youtube.com/watch?v=VIDEO_ID
 */
function extractVideoId(url) {
  try {
    const patterns = [
      /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{6,})/,
      /(?:youtu\.be\/)([a-zA-Z0-9_-]{6,})/,
      /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,})/,
      /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/,
      /(?:youtube\.com\/v\/)([a-zA-Z0-9_-]{6,})/,
    ];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match && match[1]) return match[1];
    }
    return null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const TRANSCRIPT_UNAVAILABLE_TTL_MS = 30 * 60 * 1000;
const TRANSCRIPT_AVAILABLE_TTL_MS = 30 * 60 * 1000;
const TRANSCRIPT_ITEMS_TTL_MS = 10 * 60 * 1000;
const TRANSCRIPT_CACHE_LIMIT = 75;

const transcriptAvailabilityCache = new Map();
const transcriptItemsCache = new Map();

function cacheGet(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(cache, key, value, ttlMs) {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (cache.size > TRANSCRIPT_CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
}

function transcriptError(reason, code = 'TRANSCRIPT_UNAVAILABLE', permanent = false) {
  const err = new Error(reason);
  err.code = code;
  err.permanent = permanent;
  return err;
}

function transcriptErrorInfo(err) {
  const message = String((err && err.message) || err || 'Transcript fetch failed');
  const blocked = /too many requests|captcha|sign in to confirm|bot|consent|login_required/i.test(message);
  const disabled = !blocked && /transcript is disabled|subtitles? (?:are )?disabled|captions? (?:are )?disabled/i.test(message);
  const unavailable = !blocked && (
    disabled
    || /no transcripts? (?:are )?available|not providing captions|no captions?|transcript (?:is )?not available/i.test(message)
    || /video unavailable|private video|this video is unavailable/i.test(message)
  );
  return { message, disabled, blocked, permanent: Boolean(err?.permanent) || unavailable };
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.code = 'TRANSCRIPT_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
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

function parseTranscriptXml(xml, lang = 'en') {
  const results = [];
  const pRegex = /<p\s+t="(\d+)"\s+d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
  let match;
  while ((match = pRegex.exec(xml)) !== null) {
    const startMs = parseInt(match[1], 10);
    const durMs = parseInt(match[2], 10);
    const inner = match[3];
    let text = '';
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch;
    while ((sMatch = sRegex.exec(inner)) !== null) {
      text += sMatch[1];
    }
    if (!text) text = inner.replace(/<[^>]+>/g, '');
    text = decodeHtmlEntities(text).trim();
    if (text) {
      results.push({ text, duration: durMs, offset: startMs, lang, unit: 'ms' });
    }
  }
  if (results.length > 0) return results;

  const classicRegex = /<text start="([^"]*)" dur="([^"]*)">([^<]*)<\/text>/g;
  let cMatch;
  while ((cMatch = classicRegex.exec(xml)) !== null) {
    const startSec = parseFloat(cMatch[1]);
    const durSec = parseFloat(cMatch[2] || '2');
    const text = decodeHtmlEntities(cMatch[3]).trim();
    if (text && Number.isFinite(startSec)) {
      results.push({
        text,
        duration: Math.round((Number.isFinite(durSec) ? durSec : 2) * 1000),
        offset: Math.round(startSec * 1000),
        lang,
        unit: 'ms',
      });
    }
  }
  return results;
}

function pickPreferredCaptionTrack(tracks = []) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const preferredLangs = ['en', 'en-US', 'en-GB', 'en-IN', 'a.en', 'hi', 'hi-IN', 'a.hi'];
  for (const code of preferredLangs) {
    const exact = tracks.find((t) => String(t.languageCode || '').toLowerCase() === code.toLowerCase());
    if (exact) return exact;
  }
  const enPrefix = tracks.find((t) => String(t.languageCode || '').toLowerCase().startsWith('en'));
  if (enPrefix) return enPrefix;
  const hiPrefix = tracks.find((t) => String(t.languageCode || '').toLowerCase().startsWith('hi'));
  if (hiPrefix) return hiPrefix;
  return tracks[0];
}

async function fetchTranscriptViaInnerTubeClients(videoId, timeoutMs) {
  let sawValidPlayabilityWithoutCaptions = false;
  let sawBotChallenge = false;

  for (const client of INNERTUBE_CLIENTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 8000));
      const resp = await httpFetch(INNERTUBE_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': client.ua,
        },
        body: JSON.stringify({
          context: client.context,
          videoId,
        }),
      }).finally(() => clearTimeout(timer));

      if (!resp.ok) continue;
      const data = await resp.json();
      const status = String(data?.playabilityStatus?.status || '');
      const reason = String(data?.playabilityStatus?.reason || '');
      if (/LOGIN_REQUIRED|UNPLAYABLE/i.test(status) && /bot|sign in|confirm/i.test(reason)) {
        sawBotChallenge = true;
        continue;
      }

      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (!Array.isArray(tracks) || tracks.length === 0) {
        if (status === 'OK') sawValidPlayabilityWithoutCaptions = true;
        continue;
      }

      const track = pickPreferredCaptionTrack(tracks);
      if (!track?.baseUrl) continue;
      const captionUrl = new URL(track.baseUrl);
      if (!captionUrl.hostname.endsWith('.youtube.com')) continue;

      const capCtrl = new AbortController();
      const capTimer = setTimeout(() => capCtrl.abort(), Math.min(timeoutMs, 8000));
      const capRes = await httpFetch(track.baseUrl, {
        signal: capCtrl.signal,
        headers: { 'User-Agent': USER_AGENT_WEB },
      }).finally(() => clearTimeout(capTimer));
      if (!capRes.ok) continue;
      const xml = await capRes.text();
      const items = parseTranscriptXml(xml, track.languageCode || 'en');
      if (items.length > 0) return { items, status: 'ok' };
    } catch {
      // Try next InnerTube client
    }
  }

  return {
    items: null,
    status: sawBotChallenge ? 'blocked' : (sawValidPlayabilityWithoutCaptions ? 'no_captions' : 'unknown'),
  };
}

async function fetchTranscriptOnce(videoId, lang, timeoutMs) {
  const request = lang
    ? YoutubeTranscript.fetchTranscript(videoId, { lang })
    : YoutubeTranscript.fetchTranscript(videoId);
  return withTimeout(request, timeoutMs, `Transcript fetch for ${videoId}`);
}

/**
 * Normalizes items returned by `youtube-transcript` (srv3 uses ms; classic `<text>` uses seconds).
 */
function normalizeTranscriptItemTimes(items = []) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const hasExplicitMsUnit = items.some((i) => i.unit === 'ms');
  const maxOffset = Math.max(...items.map((i) => Number(i.offset || 0)));
  // If no explicit unit and max offset is very small (< 200) while item count > 5,
  // `youtube-transcript` parsed classic `<text start="s">` XML in seconds instead of ms.
  const looksLikeSeconds = !hasExplicitMsUnit && items.length > 5 && maxOffset > 0 && maxOffset < 200;

  return items.map((item) => {
    const rawOffset = Number(item.offset || 0);
    const rawDur = Number(item.duration || 0);
    const startSec = looksLikeSeconds ? rawOffset : rawOffset / 1000;
    const durationSec = looksLikeSeconds ? rawDur : rawDur / 1000;
    return {
      ...item,
      startSec: Number(Math.max(0, startSec).toFixed(2)),
      durationSec: Number(Math.max(0.35, durationSec).toFixed(2)),
    };
  });
}

async function fetchTranscriptItemsWithRetry(videoId, attempts = 2, opts = {}) {
  const timeoutMs = Math.max(2000, Number(opts.timeoutMs) || 10000);
  const cachedAvailability = cacheGet(transcriptAvailabilityCache, videoId);
  if (cachedAvailability && cachedAvailability.available === false) {
    throw transcriptError(
      cachedAvailability.reason || 'Transcript is unavailable for this video.',
      cachedAvailability.code || 'TRANSCRIPT_UNAVAILABLE',
      Boolean(cachedAvailability.permanent)
    );
  }

  const cachedItems = cacheGet(transcriptItemsCache, videoId);
  if (cachedItems) return cachedItems;

  // Try multi-client InnerTube first (prefers IOS -> ANDROID -> TV_EMBED and selects en/hi track cleanly).
  const innerRes = await fetchTranscriptViaInnerTubeClients(videoId, timeoutMs);
  if (Array.isArray(innerRes.items) && innerRes.items.length > 0) {
    cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
    cacheSet(transcriptItemsCache, videoId, innerRes.items, TRANSCRIPT_ITEMS_TTL_MS);
    return innerRes.items;
  }

  if (innerRes.status === 'no_captions') {
    const reason = `No caption tracks exist on this video (${videoId}).`;
    cacheSet(
      transcriptAvailabilityCache,
      videoId,
      { available: false, reason, code: 'TRANSCRIPT_UNAVAILABLE', permanent: true },
      TRANSCRIPT_UNAVAILABLE_TTL_MS
    );
    throw transcriptError(reason, 'TRANSCRIPT_UNAVAILABLE', true);
  }

  let lastErr;
  for (let i = 0; i < Math.max(1, attempts); i += 1) {
    try {
      let items;
      try {
        items = await fetchTranscriptOnce(videoId, 'en', timeoutMs);
      } catch (err) {
        if (transcriptErrorInfo(err).blocked) throw err;
        items = await fetchTranscriptOnce(videoId, null, timeoutMs);
      }

      if (!Array.isArray(items) || items.length === 0) {
        throw transcriptError('No transcript items are available for this video.', 'TRANSCRIPT_UNAVAILABLE', false);
      }

      cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
      cacheSet(transcriptItemsCache, videoId, items, TRANSCRIPT_ITEMS_TTL_MS);
      return items;
    } catch (err) {
      lastErr = err;
      const info = transcriptErrorInfo(err);
      if (info.blocked || innerRes.status === 'blocked') {
        throw transcriptError(info.message, 'TRANSCRIPT_BLOCKED', false);
      }
      if (i < attempts - 1) await sleep(600 * Math.pow(2, i));
    }
  }
  throw lastErr || transcriptError('Transcript fetch failed', 'TRANSCRIPT_UNAVAILABLE', false);
}

/**
 * Fetches and formats the transcript for a YouTube video.
 * Returns the full text with timestamps stripped for clean reading.
 */
async function fetchTranscript(videoId) {
  try {
    const rawItems = await fetchTranscriptItemsWithRetry(videoId);
    const transcriptItems = normalizeTranscriptItemTimes(rawItems);

    if (!transcriptItems || transcriptItems.length === 0) {
      return null;
    }

    // Combine all transcript parts into readable text
    const fullText = transcriptItems
      .map(item => String(item.text || '').trim())
      .filter(t => t.length > 0)
      .join(' ')
      .replace(/\[.*?\]/g, '') // Remove [Music], [Applause] etc.
      .replace(/\s+/g, ' ')
      .trim();

    const last = transcriptItems[transcriptItems.length - 1];
    const totalDurationSec = last ? (last.startSec + last.durationSec) : 0;
    const durationMin = Math.round(totalDurationSec / 60);

    return {
      text: fullText,
      wordCount: fullText.split(' ').length,
      durationMinutes: durationMin,
      segmentCount: transcriptItems.length,
    };
  } catch (err) {
    console.error(`[youtubeService] Transcript fetch failed for ${videoId}:`, err.message);
    return null;
  }
}

/**
 * Fetches basic video metadata from YouTube's oEmbed endpoint (no API key needed).
 */
async function fetchVideoMetadata(videoId) {
  try {
    const fetch = require('node-fetch');
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
    const res = await fetch(oembedUrl, { timeout: 8000 });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data.title || '',
      author: data.author_name || '',
      thumbnailUrl: data.thumbnail_url || '',
    };
  } catch {
    return null;
  }
}

/**
 * Main entry point — given any YouTube URL, returns full context for Bob.
 * Includes video metadata + complete transcript.
 */
async function getYouTubeContext(url) {
  const videoId = extractVideoId(url);
  if (!videoId) {
    return { success: false, error: 'YouTube video ID extract nahi ho saka is URL se.' };
  }

  // Fetch metadata and transcript in parallel
  const [metadata, transcript] = await Promise.all([
    fetchVideoMetadata(videoId),
    fetchTranscript(videoId),
  ]);

  if (!transcript && !metadata) {
    return { success: false, error: 'YouTube video ka data fetch nahi ho saka.' };
  }

  let contextText = `📺 YOUTUBE VIDEO DATA:\n`;
  if (metadata) {
    contextText += `Title: "${metadata.title}"\n`;
    contextText += `Channel: ${metadata.author}\n`;
  }
  contextText += `Video ID: ${videoId}\n`;
  contextText += `URL: ${url}\n`;

  if (transcript) {
    contextText += `Duration: ~${transcript.durationMinutes} minutes\n`;
    contextText += `\n📝 FULL TRANSCRIPT (${transcript.wordCount} words):\n`;
    // Limit to ~6000 chars to avoid overwhelming context
    contextText += transcript.text.slice(0, 6000);
    if (transcript.text.length > 6000) {
      contextText += `\n...[transcript continues, ${transcript.text.length - 6000} more chars]`;
    }
  } else {
    contextText += `\n⚠️ Transcript unavailable (captions disabled on this video). Video metadata only.`;
  }

  return {
    success: true,
    type: 'youtube',
    videoId,
    thumbnailUrl: metadata?.thumbnailUrl || null,
    context: contextText,
  };
}

/**
 * Fetches timestamped transcript segments for clipping ([{ text, startSec, durationSec }]).
 * Clamps overlapping rolling-caption durations against the next segment's startSec so
 * subtitles never cascade-delay behind speech.
 */
/**
 * Fetches timestamped transcript segments along with structured diagnostics
 * so callers can distinguish permanent missing captions from cloud-IP blocks.
 */
async function fetchTimestampedTranscriptDetailed(videoId, opts = {}) {
  try {
    const rawItems = await fetchTranscriptItemsWithRetry(videoId, opts.attempts || 2, opts);
    const normalized = normalizeTranscriptItemTimes(rawItems);
    if (!normalized || normalized.length === 0) {
      return { segments: [], permanentNoCaptions: false, blocked: false, reason: 'Empty transcript' };
    }
    const raw = normalized
      .map((item) => ({
        text: String(item.text || '').replace(/\[.*?\]/g, '').replace(/\s+/g, ' ').trim(),
        startSec: item.startSec,
        durationSec: item.durationSec,
      }))
      .filter((seg) => seg.text.length > 0)
      .sort((a, b) => a.startSec - b.startSec);

    const segments = raw.map((seg, idx) => {
      const next = raw[idx + 1];
      let endSec = seg.startSec + Math.min(seg.durationSec, 3.8);
      if (next && next.startSec > seg.startSec + 0.25) {
        endSec = Math.min(endSec, next.startSec - 0.02);
      }
      const clampedDur = Math.max(0.25, endSec - seg.startSec);
      return {
        ...seg,
        durationSec: Number(clampedDur.toFixed(2)),
      };
    });

    return { segments, permanentNoCaptions: false, blocked: false, reason: null };
  } catch (err) {
    const info = transcriptErrorInfo(err);
    console.error(`[youtubeService] Timestamped transcript failed for ${videoId}:`, info.message);
    return {
      segments: [],
      permanentNoCaptions: Boolean(err?.permanent) && !info.blocked,
      blocked: Boolean(info.blocked || err?.code === 'TRANSCRIPT_BLOCKED'),
      reason: info.message,
    };
  }
}

async function fetchTimestampedTranscript(videoId) {
  const res = await fetchTimestampedTranscriptDetailed(videoId);
  return res.segments;
}

async function hasTranscript(videoId) {
  try {
    const items = await fetchTranscriptItemsWithRetry(videoId, 1);
    return Array.isArray(items) && items.length > 0;
  } catch {
    return false;
  }
}

module.exports = {
  extractVideoId,
  fetchTranscript,
  fetchTimestampedTranscript,
  fetchTimestampedTranscriptDetailed,
  fetchVideoMetadata,
  getYouTubeContext,
  hasTranscript,
};
