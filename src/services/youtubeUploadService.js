/**
 * Single-channel YouTube & Resumable Shorts Upload Service
 * --------------------------------------------------
 * Refreshes the server-configured channel token, inspects the channel,
 * and uploads finished 9:16 MP4 clips.
 */

const fs = require('fs');
const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');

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
  const res = await httpFetch('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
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

  const res = await httpFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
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
  const accessToken = await getValidAccessToken();
  const channel = await fetchChannelInfo(accessToken);
  cachedChannelInfo = channel;
  cachedChannelInfoExpiresAt = Date.now() + CHANNEL_INFO_TTL_MS;
  return {
    connected: true,
    credentialsConfigured: true,
    ...channel,
  };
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
  privacyStatus = 'private',
  publishAt = null,
  bypassLimitCooldown = false,
}) {
  if (!bypassLimitCooldown && uploadLimitBlockedUntil > Date.now()) {
    throw buildUploadLimitError(uploadLimitBlockedReason || 'uploadLimitExceeded', uploadLimitBlockedUntil);
  }
  const accessToken = await getValidAccessToken();
  const buf = videoBuffer || fs.readFileSync(filePath);
  const rawTitle = String(title || 'Trending Clip #Shorts')
    .replace(/[\r\n<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safeTitle = (rawTitle || 'Trending Clip #Shorts').slice(0, 100);
  const safeDesc = String(description || '').replace(/[<>]/g, '').slice(0, 4900);
  const safeTags = [];
  let tagsCharTotal = 0;
  if (Array.isArray(tags)) {
    for (const rawTag of tags) {
      const clean = String(rawTag).replace(/^#/, '').replace(/[<>]/g, '').trim();
      if (!clean) continue;
      if (tagsCharTotal + clean.length + 2 > 450 || safeTags.length >= 15) break;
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
      title: safeTitle.includes('#Shorts') ? safeTitle : `${safeTitle.slice(0, 92)} #Shorts`,
      description: safeDesc,
      tags: safeTags,
      categoryId: '22', // People & Blogs / general entertainment
    },
    status: statusObj,
  };

  const initRes = await httpFetch(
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
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text();
    if (isUploadLimitErrorText(errText)) {
      uploadLimitBlockedUntil = Date.now() + UPLOAD_LIMIT_COOLDOWN_MS;
      uploadLimitBlockedReason = errText.slice(0, 300);
      throw buildUploadLimitError(errText, uploadLimitBlockedUntil);
    }
    throw new Error(`YouTube upload init failed (${initRes.status}): ${errText.slice(0, 300)}`);
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) throw new Error('YouTube did not return a resumable upload location URL');

  const putRes = await httpFetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(buf.length),
      'Content-Type': 'video/mp4',
    },
    body: buf,
  });

  const putJson = await putRes.json().catch(() => ({}));
  if (!putRes.ok || !putJson.id) {
    const errSummary = JSON.stringify(putJson).slice(0, 300);
    if (isUploadLimitErrorText(errSummary)) {
      uploadLimitBlockedUntil = Date.now() + UPLOAD_LIMIT_COOLDOWN_MS;
      uploadLimitBlockedReason = errSummary;
      throw buildUploadLimitError(errSummary, uploadLimitBlockedUntil);
    }
    throw new Error(`YouTube upload PUT failed (${putRes.status}): ${errSummary}`);
  }

  uploadLimitBlockedUntil = 0;
  uploadLimitBlockedReason = '';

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
