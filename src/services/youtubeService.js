const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');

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
const TRANSCRIPT_BLOCKED_TTL_MS = 3 * 60 * 1000;
const TRANSCRIPT_ITEMS_TTL_MS = 10 * 60 * 1000;
const TRANSCRIPT_CACHE_LIMIT = 75;
const IP_BLOCK_COOLDOWN_MS = 60 * 1000;
const IP_BLOCK_THRESHOLD = 3;

const transcriptAvailabilityCache = new Map();
const transcriptItemsCache = new Map();
let consecutiveBlockCount = 0;
let ipBlockedUntil = 0;

function recordIpBlock() {
  consecutiveBlockCount += 1;
  if (consecutiveBlockCount >= IP_BLOCK_THRESHOLD) {
    ipBlockedUntil = Date.now() + IP_BLOCK_COOLDOWN_MS;
  }
}

function resetIpBlock() {
  consecutiveBlockCount = 0;
  ipBlockedUntil = 0;
}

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
  const blocked = err?.code === 'TRANSCRIPT_BLOCKED'
    || /too many requests|429|captcha|sign in to confirm|bot|consent|login_required|ip blocked/i.test(message);
  const disabled = !blocked && /transcript is disabled|subtitles? (?:are )?disabled|captions? (?:are )?disabled/i.test(message);
  const unavailable = !blocked && (
    disabled
    || /no transcripts? (?:are )?available|no caption tracks exist|not providing captions|no captions?|transcript (?:is )?not available/i.test(message)
    || /video unavailable|private video|this video is unavailable/i.test(message)
  );
  return { message, disabled, blocked, permanent: !blocked && (Boolean(err?.permanent) || unavailable) };
}

function extractPlayabilityReason(playabilityStatus) {
  const parts = [
    playabilityStatus?.reason,
    playabilityStatus?.errorScreen?.playerErrorMessageRenderer?.reason?.simpleText,
    playabilityStatus?.errorScreen?.playerErrorMessageRenderer?.subreason?.simpleText,
    ...(playabilityStatus?.errorScreen?.playerErrorMessageRenderer?.subreason?.runs || []).map((r) => r?.text),
  ].filter(Boolean);
  return parts.join(' ').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
}

function classifyPlayability(status, reason, httpStatus = 200) {
  if (httpStatus === 429) {
    return { kind: 'blocked', reason: 'YouTube rate-limited transcript requests (HTTP 429).' };
  }
  const st = String(status || '').toUpperCase();
  const rs = String(reason || '');
  const isRestrictedVideo = /private video|members[- ]only|confirm your age|age[- ]restricted|video unavailable|removed by/i.test(rs);
  if (isRestrictedVideo && /LOGIN_REQUIRED|UNPLAYABLE|ERROR/.test(st)) {
    return { kind: 'unavailable', reason: rs || `Video is ${st.toLowerCase()}.` };
  }
  if (/bot|sign in to confirm|automated|captcha|unusual traffic/i.test(rs) || st === 'LOGIN_REQUIRED') {
    return { kind: 'blocked', reason: rs || `YouTube blocked server IP (${st || 'bot challenge'}).` };
  }
  if (st === 'OK') {
    return { kind: 'ok', reason: '' };
  }
  if (/UNPLAYABLE|ERROR/.test(st) && /unavailable/i.test(rs)) {
    return { kind: 'unavailable', reason: rs };
  }
  return { kind: 'unknown', reason: rs || st };
}

function extractInlineJsonObject(html, varName) {
  const markers = [`var ${varName} = `, `${varName} = `];
  let jsonStart = -1;
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx !== -1) {
      jsonStart = idx + marker.length;
      break;
    }
  }
  if (jsonStart === -1 || html[jsonStart] !== '{') return null;

  let depth = 0;
  let inString = false;
  let escape = false;
  const maxScan = Math.min(html.length, jsonStart + 2_500_000);
  for (let i = jsonStart; i < maxScan; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(jsonStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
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

function rankCaptionTracks(tracks = []) {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  // Prefer Hindi / Indian-English / original tracks before auto-translated ones so
  // Hindi podcasts never pick sparse/broken auto-translated English over Hindi captions.
  const preferredLangs = ['hi', 'hi-IN', 'a.hi', 'en-IN', 'en', 'en-US', 'en-GB', 'a.en'];
  const scoreTrack = (t) => {
    const code = String(t.languageCode || '').toLowerCase();
    const vss = String(t.vssId || '').toLowerCase();
    const exactIdx = preferredLangs.findIndex((p) => p.toLowerCase() === code);
    let score = exactIdx >= 0 ? (100 - exactIdx * 5) : 10;
    if (code.startsWith('hi')) score += 20;
    else if (code.startsWith('en')) score += 12;
    if (vss && !vss.startsWith('a.')) score += 4; // slight preference for manual vs ASR of same lang
    return score;
  };
  return [...tracks].sort((a, b) => scoreTrack(b) - scoreTrack(a));
}

function pickPreferredCaptionTrack(tracks = []) {
  return rankCaptionTracks(tracks)[0] || null;
}

async function fetchCaptionTrackItems(tracks, deadlineMs) {
  const rankedTracks = rankCaptionTracks(tracks);
  if (rankedTracks.length === 0) return { items: null, status: 'no_captions' };

  let lastResult = { items: null, status: 'no_captions' };
  for (const track of rankedTracks.slice(0, 4)) {
    if (!track?.baseUrl) continue;
    let captionUrl;
    try {
      captionUrl = new URL(track.baseUrl);
    } catch {
      continue;
    }
    if (!captionUrl.hostname.endsWith('.youtube.com')) continue;

    const remaining = deadlineMs - Date.now();
    if (remaining < 500) return { items: null, status: 'timeout', reason: 'Transcript caption fetch timed out' };

    const capCtrl = new AbortController();
    const capTimer = setTimeout(() => capCtrl.abort(), Math.min(remaining, 7000));
    const capRes = await httpFetch(track.baseUrl, {
      signal: capCtrl.signal,
      headers: { 'User-Agent': USER_AGENT_WEB },
    }).finally(() => clearTimeout(capTimer));

    if (capRes.status === 429 || capRes.status === 403) {
      return { items: null, status: 'blocked', reason: `YouTube caption track returned HTTP ${capRes.status}.` };
    }
    if (!capRes.ok) {
      lastResult = { items: null, status: 'unknown', reason: `Caption HTTP ${capRes.status}` };
      continue;
    }
    const xml = await capRes.text();
    const items = parseTranscriptXml(xml, track.languageCode || 'hi');
    if (items.length > 0) return { items, status: 'ok' };
    lastResult = { items: null, status: 'unknown', reason: 'Empty caption XML' };
  }
  return lastResult;
}

async function fetchTranscriptViaInnerTubeClients(videoId, deadlineMs) {
  let sawValidPlayabilityWithoutCaptions = false;
  let sawBotChallenge = false;
  let botReason = '';
  let sawUnavailable = false;
  let unavailableReason = '';

  for (const client of INNERTUBE_CLIENTS) {
    const remaining = deadlineMs - Date.now();
    if (remaining < 700) break;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(remaining, 5500));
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

      if (resp.status === 429) {
        sawBotChallenge = true;
        botReason = 'YouTube InnerTube rate-limited requests (HTTP 429).';
        continue;
      }
      if (!resp.ok) continue;

      const data = await resp.json();
      const status = String(data?.playabilityStatus?.status || '');
      const reason = extractPlayabilityReason(data?.playabilityStatus);
      const classified = classifyPlayability(status, reason, resp.status);

      if (classified.kind === 'blocked') {
        sawBotChallenge = true;
        botReason = classified.reason;
        continue;
      }
      if (classified.kind === 'unavailable') {
        sawUnavailable = true;
        unavailableReason = classified.reason;
        continue;
      }

      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (!Array.isArray(tracks) || tracks.length === 0) {
        if (classified.kind === 'ok') sawValidPlayabilityWithoutCaptions = true;
        continue;
      }

      const cap = await fetchCaptionTrackItems(tracks, deadlineMs);
      if (cap.items && cap.items.length > 0) return { items: cap.items, status: 'ok' };
      if (cap.status === 'blocked') {
        sawBotChallenge = true;
        botReason = cap.reason || botReason;
      }
    } catch {
      // Try next InnerTube client
    }
  }

  if (sawBotChallenge) return { items: null, status: 'blocked', reason: botReason };
  if (sawValidPlayabilityWithoutCaptions) {
    return { items: null, status: 'no_captions', reason: `No caption tracks exist on this video (${videoId}).` };
  }
  if (sawUnavailable) return { items: null, status: 'unavailable', reason: unavailableReason };
  return { items: null, status: 'unknown', reason: '' };
}

async function fetchTranscriptViaWatchPage(videoId, deadlineMs) {
  const remaining = deadlineMs - Date.now();
  if (remaining < 900) {
    return { items: null, status: 'timeout', reason: `Transcript fetch for ${videoId} timed out` };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(remaining, 7000));
  try {
    const cookieHeader = getYoutubeCookieHeader();
    const res = await httpFetch(`https://www.youtube.com/watch?v=${videoId}&hl=en&bpctr=9999999999`, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT_WEB,
        'Accept-Language': 'en-US,en;q=0.9',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });
    if (res.status === 429) {
      return { items: null, status: 'blocked', reason: 'YouTube watch page returned HTTP 429.' };
    }
    if (!res.ok) {
      return { items: null, status: 'unknown', reason: `Watch page HTTP ${res.status}` };
    }
    const html = await res.text();
    if (html.includes('class="g-recaptcha"') || html.includes('sorry/index')) {
      return { items: null, status: 'blocked', reason: 'YouTube CAPTCHA challenge on watch page.' };
    }

    const playerResponse = extractInlineJsonObject(html, 'ytInitialPlayerResponse');
    if (!playerResponse || typeof playerResponse !== 'object') {
      return { items: null, status: 'unknown', reason: 'Could not parse ytInitialPlayerResponse from watch page.' };
    }

    const status = String(playerResponse?.playabilityStatus?.status || '');
    const reason = extractPlayabilityReason(playerResponse?.playabilityStatus);
    const classified = classifyPlayability(status, reason, res.status);
    if (classified.kind === 'blocked') {
      return { items: null, status: 'blocked', reason: classified.reason };
    }
    if (classified.kind === 'unavailable') {
      return { items: null, status: 'unavailable', reason: classified.reason };
    }

    const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks) || tracks.length === 0) {
      if (classified.kind === 'ok') {
        return { items: null, status: 'no_captions', reason: `No caption tracks exist on this video (${videoId}).` };
      }
      return { items: null, status: 'unknown', reason: reason || 'Missing caption tracks' };
    }

    return await fetchCaptionTrackItems(tracks, deadlineMs);
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { items: null, status: 'timeout', reason: `Transcript fetch for ${videoId} timed out` };
    }
    return { items: null, status: 'unknown', reason: err?.message || 'Watch page fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalizes items returned by `parseTranscriptXml` (ms) or legacy `<text>` seconds.
 */
function normalizeTranscriptItemTimes(items = []) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const hasExplicitMsUnit = items.some((i) => i.unit === 'ms');
  const maxOffset = Math.max(...items.map((i) => Number(i.offset || 0)));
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

function getYoutubeCookieHeader() {
  const b64 = (process.env.YT_COOKIES_B64 || '').trim();
  if (!b64) return '';
  try {
    const raw = Buffer.from(b64, 'base64').toString('utf8');
    const pairs = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const parts = trimmed.split('\t');
      if (parts.length < 7) continue;
      const domain = parts[0];
      const name = parts[5];
      const value = parts[6];
      if (domain.includes('youtube.com') && name) {
        pairs.push(`${name}=${value}`);
      }
    }
    return pairs.join('; ');
  } catch {
    return '';
  }
}

function getSupadataApiKeys() {
  const multi = (process.env.SUPADATA_API_KEYS || '').trim();
  const single = (process.env.SUPADATA_API_KEY || '').trim();
  const raw = multi || single;
  if (!raw) return [];
  return raw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

async function fetchTranscriptViaSupadata(videoId, deadlineMs) {
  const keys = getSupadataApiKeys();
  if (keys.length === 0) return null;

  for (const apiKey of keys) {
    const remaining = deadlineMs - Date.now();
    if (remaining < 1000) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 8000));
    try {
      const res = await httpFetch(
        `https://api.supadata.ai/v1/youtube/transcript?videoId=${encodeURIComponent(videoId)}`,
        {
          signal: controller.signal,
          headers: { 'x-api-key': apiKey },
        }
      );
      if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429) {
        continue;
      }
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const content = Array.isArray(data?.content) ? data.content : [];
      if (content.length === 0) return null;
      return content
        .map((item) => ({
          text: String(item?.text || '').trim(),
          offset: Number(item?.offset || 0),
          duration: Number(item?.duration || 2000),
        }))
        .filter((item) => item.text.length > 0);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchTranscriptItemsWithRetry(videoId, attempts = 1, opts = {}) {
  const timeoutMs = Math.max(2000, Number(opts.timeoutMs) || 9000);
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

  if (ipBlockedUntil > Date.now()) {
    throw transcriptError(
      'YouTube temporarily blocked transcript fetches from this server IP (cooldown active).',
      'TRANSCRIPT_BLOCKED',
      false
    );
  }

  const maxAttempts = Math.max(1, Math.min(2, Number(attempts) || 1));
  let lastErr = null;

  for (let i = 0; i < maxAttempts; i += 1) {
    const deadlineMs = Date.now() + timeoutMs;

    // 1. Try multi-client InnerTube first (IOS -> ANDROID, selects preferred en/hi track cleanly).
    const innerRes = await fetchTranscriptViaInnerTubeClients(videoId, deadlineMs);
    if (Array.isArray(innerRes.items) && innerRes.items.length > 0) {
      resetIpBlock();
      cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
      cacheSet(transcriptItemsCache, videoId, innerRes.items, TRANSCRIPT_ITEMS_TTL_MS);
      return innerRes.items;
    }

    if (innerRes.status === 'no_captions' || innerRes.status === 'unavailable') {
      resetIpBlock();
      const reason = innerRes.reason || `No caption tracks exist on this video (${videoId}).`;
      cacheSet(
        transcriptAvailabilityCache,
        videoId,
        { available: false, reason, code: 'TRANSCRIPT_UNAVAILABLE', permanent: true },
        TRANSCRIPT_UNAVAILABLE_TTL_MS
      );
      throw transcriptError(reason, 'TRANSCRIPT_UNAVAILABLE', true);
    }

    if (innerRes.status === 'blocked') {
      const supadataItems = await fetchTranscriptViaSupadata(videoId, deadlineMs);
      if (Array.isArray(supadataItems) && supadataItems.length > 0) {
        resetIpBlock();
        cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
        cacheSet(transcriptItemsCache, videoId, supadataItems, TRANSCRIPT_ITEMS_TTL_MS);
        return supadataItems;
      }
      recordIpBlock();
      const reason = innerRes.reason || `YouTube blocked transcript fetch for ${videoId} on server IP.`;
      cacheSet(
        transcriptAvailabilityCache,
        videoId,
        { available: false, reason, code: 'TRANSCRIPT_BLOCKED', permanent: false },
        TRANSCRIPT_BLOCKED_TTL_MS
      );
      throw transcriptError(reason, 'TRANSCRIPT_BLOCKED', false);
    }

    // 2. Fallback to clean watch-page HTML parser (only when InnerTube returned unknown/timeout).
    const watchRes = await fetchTranscriptViaWatchPage(videoId, deadlineMs);
    if (Array.isArray(watchRes.items) && watchRes.items.length > 0) {
      resetIpBlock();
      cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
      cacheSet(transcriptItemsCache, videoId, watchRes.items, TRANSCRIPT_ITEMS_TTL_MS);
      return watchRes.items;
    }

    if (watchRes.status === 'no_captions' || watchRes.status === 'unavailable') {
      resetIpBlock();
      const reason = watchRes.reason || `No caption tracks exist on this video (${videoId}).`;
      cacheSet(
        transcriptAvailabilityCache,
        videoId,
        { available: false, reason, code: 'TRANSCRIPT_UNAVAILABLE', permanent: true },
        TRANSCRIPT_UNAVAILABLE_TTL_MS
      );
      throw transcriptError(reason, 'TRANSCRIPT_UNAVAILABLE', true);
    }

    if (watchRes.status === 'blocked') {
      const supadataItems = await fetchTranscriptViaSupadata(videoId, deadlineMs);
      if (Array.isArray(supadataItems) && supadataItems.length > 0) {
        resetIpBlock();
        cacheSet(transcriptAvailabilityCache, videoId, { available: true }, TRANSCRIPT_AVAILABLE_TTL_MS);
        cacheSet(transcriptItemsCache, videoId, supadataItems, TRANSCRIPT_ITEMS_TTL_MS);
        return supadataItems;
      }
      recordIpBlock();
      const reason = watchRes.reason || `YouTube blocked transcript fetch for ${videoId} on server IP.`;
      cacheSet(
        transcriptAvailabilityCache,
        videoId,
        { available: false, reason, code: 'TRANSCRIPT_BLOCKED', permanent: false },
        TRANSCRIPT_BLOCKED_TTL_MS
      );
      throw transcriptError(reason, 'TRANSCRIPT_BLOCKED', false);
    }

    lastErr = transcriptError(
      watchRes.reason || innerRes.reason || `Transcript fetch for ${videoId} failed`,
      watchRes.status === 'timeout' ? 'TRANSCRIPT_TIMEOUT' : 'TRANSCRIPT_UNAVAILABLE',
      false
    );
    if (i < maxAttempts - 1) await sleep(350);
  }

  throw lastErr || transcriptError(`Transcript fetch for ${videoId} failed`, 'TRANSCRIPT_UNAVAILABLE', false);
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
    const rawItems = await fetchTranscriptItemsWithRetry(videoId, opts.attempts || 1, opts);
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
    const blocked = Boolean(info.blocked || err?.code === 'TRANSCRIPT_BLOCKED');
    const permanentNoCaptions = !blocked && Boolean(err?.permanent || info.permanent);
    const logFn = blocked || permanentNoCaptions ? console.warn : console.error;
    logFn(`[youtubeService] Timestamped transcript failed for ${videoId}:`, info.message);
    return {
      segments: [],
      permanentNoCaptions,
      blocked,
      reason: info.message,
    };
  }
}

async function fetchTimestampedTranscript(videoId, opts = {}) {
  const res = await fetchTimestampedTranscriptDetailed(videoId, opts);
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
