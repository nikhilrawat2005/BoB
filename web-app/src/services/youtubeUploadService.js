/**
 * Single-channel YouTube & Resumable Shorts Upload Service
 * --------------------------------------------------
 * Refreshes the server-configured channel token, inspects the channel,
 * and uploads finished 9:16 MP4 clips.
 */

const fs = require('fs');
const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');

let cachedAccessToken = null;
let cachedAccessTokenExpiresAt = 0;
// Channel stats are shown by the Studio overview poll. Cache them so frequent
// UI refreshes do not burn the daily YouTube Data API quota.
let cachedChannelInfo = null;
let cachedChannelInfoExpiresAt = 0;
const CHANNEL_INFO_TTL_MS = 30 * 60 * 1000;
const UPLOAD_LIMIT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
let uploadLimitBlockedUntil = 0;
let uploadLimitBlockedReason = '';

function resolveUid(userId) {
  return userId || process.env.PRIMARY_USER_ID || process.env.SHARED_ADMIN_ID || 'nikhil_master_workspace';
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await httpFetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`YouTube request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function loadPersistedUploadBlock(userId) {
  const now = Date.now();
  if (uploadLimitBlockedUntil > now) {
    return { blockedUntil: uploadLimitBlockedUntil, reason: uploadLimitBlockedReason };
  }
  const uid = resolveUid(userId);
  if (!db || !uid) return { blockedUntil: 0, reason: '' };
  try {
    const snap = await db.collection('users').doc(uid).collection('clipSettings').doc('config').get();
    const data = snap.exists ? snap.data() : null;
    const persistedUntil = Number(data?.uploadLimitBlockedUntil || 0);
    if (persistedUntil > now) {
      uploadLimitBlockedUntil = persistedUntil;
      uploadLimitBlockedReason = String(data?.uploadLimitBlockedReason || '');
      return { blockedUntil: persistedUntil, reason: uploadLimitBlockedReason };
    }
  } catch (_) {}
  return { blockedUntil: 0, reason: '' };
}

async function savePersistedUploadBlock(userId, blockedUntilMs, reason = '') {
  uploadLimitBlockedUntil = Number(blockedUntilMs || 0);
  uploadLimitBlockedReason = String(reason || '');
  const uid = resolveUid(userId);
  if (!db || !uid) return;
  try {
    await db.collection('users').doc(uid).collection('clipSettings').doc('config').set({
      uploadLimitBlockedUntil: uploadLimitBlockedUntil > 0 ? uploadLimitBlockedUntil : null,
      uploadLimitBlockedReason: uploadLimitBlockedUntil > 0 ? uploadLimitBlockedReason : null,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch (_) {}
}

function isUploadLimitErrorText(text = '') {
  return /uploadLimitExceeded|exceeded the number of videos|quotaExceeded/i.test(String(text || ''));
}

function buildUploadLimitError(rawMessage, blockedUntilMs) {
  const isQuota = /quotaExceeded/i.test(String(rawMessage || ''));
  const friendly = isQuota
    ? 'YouTube Data API daily quota exceeded. Ready clips stay queued until quota resets.'
    : 'YouTube channel daily upload limit reached (uploadLimitExceeded — rolling 24h cap on this channel). Ready clips stay safely queued for retry; verify phone & enable Advanced Features in YouTube Studio to raise the daily limit.';
  const err = new Error(`${friendly} Raw: ${String(rawMessage || '').slice(0, 220)}`);
  err.code = isQuota ? 'YOUTUBE_QUOTA_EXCEEDED' : 'YOUTUBE_UPLOAD_LIMIT';
  err.retryAfterMs = blockedUntilMs;
  return err;
}

function getCredentialConfig() {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.YOUTUBE_REFRESH_TOKEN || '').trim();
  return { clientId, clientSecret, refreshToken };
}

async function fetchChannelInfo(accessToken) {
  const res = await fetchWithTimeout('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true', {
    headers: { Authorization: `Bearer ${accessToken}` },
  }, 15000);
  if (!res.ok) {
    const error = await res.text();
    throw new Error(`YouTube channel lookup failed (${res.status}): ${error.slice(0, 300)}`);
  }
  const json = await res.json();
  const ch = json.items?.[0];
  if (!ch) throw new Error('No YouTube channel was found for the configured credentials.');
  return {
    channelId: ch.id,
    channelTitle: ch.snippet?.title || 'Connected Channel',
    thumbnailUrl: ch.snippet?.thumbnails?.default?.url || null,
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
  };
}

async function getValidAccessToken() {
  const { clientId, clientSecret, refreshToken } = getCredentialConfig();
  if (!refreshToken) {
    throw new Error('YOUTUBE_REFRESH_TOKEN is required to publish to the configured YouTube channel.');
  }
  if (!clientId || !clientSecret) {
    throw new Error('YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are required to refresh the YouTube access token.');
  }
  if (cachedAccessToken && Date.now() < cachedAccessTokenExpiresAt - 60000) {
    return cachedAccessToken;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  }, 15000);
  const json = await res.json();
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || 'Failed to refresh YouTube access token');
  }

  cachedAccessToken = json.access_token;
  cachedAccessTokenExpiresAt = Date.now() + Number(json.expires_in || 3600) * 1000;
  return cachedAccessToken;
}

async function getConnectionStatus() {
  const { clientId, clientSecret, refreshToken } = getCredentialConfig();
  const credentialsConfigured = Boolean(clientId && clientSecret && refreshToken);
  if (!credentialsConfigured) {
    return { connected: false, credentialsConfigured: false };
  }
  if (cachedChannelInfo && Date.now() < cachedChannelInfoExpiresAt) {
    return {
      connected: true,
      credentialsConfigured: true,
      ...cachedChannelInfo,
    };
  }
  try {
    const accessToken = await getValidAccessToken();
    const channel = await fetchChannelInfo(accessToken);
    cachedChannelInfo = channel;
    cachedChannelInfoExpiresAt = Date.now() + CHANNEL_INFO_TTL_MS;
    return {
      connected: true,
      credentialsConfigured: true,
      ...channel,
    };
  } catch (err) {
    return {
      connected: false,
      credentialsConfigured: true,
      error: err.message,
    };
  }
}

function resolveYoutubeCategoryId(niche = '') {
  const raw = String(niche || '').toLowerCase();
  if (raw.includes('gaming')) return '20'; // Gaming
  if (/standup|comedy|react/i.test(raw)) return '23'; // Comedy
  return '22'; // People & Blogs (standard for podcasts & talk shows)
}

/**
 * Uploads an MP4 Short to YouTube using the resumable upload protocol.
 */
async function uploadShortToYouTube({
  userId,
  filePath,
  videoBuffer,
  title,
  description,
  tags = [],
  niche = 'general',
  privacyStatus = 'private',
  publishAt = null,
  bypassLimitCooldown = false,
}) {
  if (!bypassLimitCooldown) {
    const block = await loadPersistedUploadBlock(userId);
    if (block.blockedUntil > Date.now()) {
      throw buildUploadLimitError(block.reason || 'uploadLimitExceeded', block.blockedUntil);
    }
  }
  const accessToken = await getValidAccessToken();
  const buf = videoBuffer || fs.readFileSync(filePath);
  const rawTitle = String(title || 'Trending Clip #Shorts')
    .replace(/[\r\n<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const baseTitle = (rawTitle || 'Trending Clip').replace(/#shorts\b/gi, '').replace(/\s+/g, ' ').trim();
  const safeTitle = /#shorts\b/i.test(rawTitle)
    ? rawTitle.slice(0, 100)
    : `${baseTitle.slice(0, 92)} #Shorts`.trim();
  const safeDesc = String(description || '').replace(/[<>]/g, '').slice(0, 4900);
  const safeTags = [];
  const seenTags = new Set();
  let tagsCharTotal = 0;
  if (Array.isArray(tags)) {
    for (const rawTag of tags) {
      const clean = String(rawTag).replace(/^#/, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seenTags.has(lower)) continue;
      if (tagsCharTotal + clean.length + 2 > 450 || safeTags.length >= 22) break;
      seenTags.add(lower);
      safeTags.push(clean);
      tagsCharTotal += clean.length + 2;
    }
  }

  const publishMs = publishAt ? new Date(publishAt).getTime() : 0;
  const useScheduledPublish = Number.isFinite(publishMs) && publishMs > Date.now() + 180000;
  const statusObj = {
    privacyStatus: useScheduledPublish
      ? 'private'
      : (['public', 'unlisted', 'private'].includes(privacyStatus) ? privacyStatus : 'private'),
    selfDeclaredMadeForKids: false,
  };
  if (useScheduledPublish) {
    statusObj.publishAt = new Date(publishMs).toISOString();
  }

  const metadata = {
    snippet: {
      title: safeTitle,
      description: safeDesc,
      tags: safeTags,
      categoryId: resolveYoutubeCategoryId(niche),
      defaultLanguage: 'hi',
      defaultAudioLanguage: 'hi',
    },
    status: statusObj,
  };

  const initRes = await fetchWithTimeout(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(buf.length),
        'X-Upload-Content-Type': 'video/mp4',
      },
      body: JSON.stringify(metadata),
    },
    20000
  );

  if (!initRes.ok) {
    const errText = await initRes.text();
    if (isUploadLimitErrorText(errText)) {
      const blockedUntil = Date.now() + UPLOAD_LIMIT_COOLDOWN_MS;
      await savePersistedUploadBlock(userId, blockedUntil, errText.slice(0, 300));
      throw buildUploadLimitError(errText, blockedUntil);
    }
    throw new Error(`YouTube upload init failed (${initRes.status}): ${errText.slice(0, 300)}`);
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) throw new Error('YouTube did not return a resumable upload location URL');

  const putRes = await fetchWithTimeout(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(buf.length),
      'Content-Type': 'video/mp4',
    },
    body: buf,
  }, 45000);

  const putJson = await putRes.json().catch(() => ({}));
  if (!putRes.ok || !putJson.id) {
    const errSummary = JSON.stringify(putJson).slice(0, 300);
    if (isUploadLimitErrorText(errSummary)) {
      const blockedUntil = Date.now() + UPLOAD_LIMIT_COOLDOWN_MS;
      await savePersistedUploadBlock(userId, blockedUntil, errSummary);
      throw buildUploadLimitError(errSummary, blockedUntil);
    }
    throw new Error(`YouTube upload PUT failed (${putRes.status}): ${errSummary}`);
  }

  await savePersistedUploadBlock(userId, 0, '');

  return {
    youtubeVideoId: putJson.id,
    youtubeUrl: `https://youtube.com/shorts/${putJson.id}`,
    privacyStatus: metadata.status.privacyStatus,
    scheduledPublishAt: metadata.status.publishAt || null,
  };
}

module.exports = {
  getValidAccessToken,
  getConnectionStatus,
  uploadShortToYouTube,
};
