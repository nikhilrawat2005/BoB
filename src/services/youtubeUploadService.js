/**
 * YouTube OAuth 2.0 & Resumable Shorts Upload Service
 * --------------------------------------------------
 * Handles Google OAuth connection, token refresh, channel inspection,
 * and uploading finished 9:16 MP4 clips to the user's YouTube channel.
 */

const fs = require('fs');
const crypto = require('crypto');
const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

function getOAuthConfig(baseUrl = '') {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const redirectUri = (
    process.env.YOUTUBE_REDIRECT_URI ||
    (baseUrl ? `${baseUrl.replace(/\/$/, '')}/api/clips/youtube/callback` : '')
  ).trim();
  return { clientId, clientSecret, redirectUri };
}

function signState(userId) {
  const secret = process.env.CRON_SECRET || process.env.TESTER_WORKER_SECRET || 'bob-yt-oauth';
  const payload = Buffer.from(JSON.stringify({ userId, ts: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyState(state) {
  const [payload, sig] = String(state || '').split('.');
  if (!payload || !sig) throw new Error('Invalid OAuth state');
  const secret = process.env.CRON_SECRET || process.env.TESTER_WORKER_SECRET || 'bob-yt-oauth';
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (sig !== expected) throw new Error('OAuth state signature mismatch');
  const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!parsed.userId) throw new Error('Missing userId in OAuth state');
  return parsed;
}

function getAuthUrl(userId, baseUrl) {
  const { clientId, redirectUri } = getOAuthConfig(baseUrl);
  if (!clientId || !redirectUri) {
    throw new Error('YOUTUBE_CLIENT_ID and YOUTUBE_REDIRECT_URI (or PUBLIC_BOB_BASE_URL) must be configured.');
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: YOUTUBE_SCOPES.join(' '),
    state: signState(userId),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function fetchChannelInfo(accessToken) {
  const res = await httpFetch('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const ch = json.items?.[0];
  if (!ch) return null;
  return {
    channelId: ch.id,
    channelTitle: ch.snippet?.title || 'Connected Channel',
    thumbnailUrl: ch.snippet?.thumbnails?.default?.url || null,
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
  };
}

async function handleOAuthCallback(code, state, baseUrl) {
  const { userId } = verifyState(state);
  const { clientId, clientSecret, redirectUri } = getOAuthConfig(baseUrl);
  if (!clientId || !clientSecret) {
    throw new Error('YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET missing.');
  }

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await httpFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'Failed to exchange YouTube OAuth code');
  }

  const channel = await fetchChannelInfo(tokenJson.access_token);
  const record = {
    connected: true,
    refreshToken: tokenJson.refresh_token || null,
    accessToken: tokenJson.access_token,
    expiresAt: Date.now() + Number(tokenJson.expires_in || 3600) * 1000,
    channelId: channel?.channelId || null,
    channelTitle: channel?.channelTitle || 'YouTube Channel',
    thumbnailUrl: channel?.thumbnailUrl || null,
    subscriberCount: channel?.subscriberCount || 0,
    updatedAt: new Date().toISOString(),
  };

  if (db) {
    const docRef = db.collection('users').doc(userId).collection('integrations').doc('youtube');
    const existing = await docRef.get();
    if (!record.refreshToken && existing.exists && existing.data()?.refreshToken) {
      record.refreshToken = existing.data().refreshToken;
    }
    await docRef.set(record, { merge: true });
  }

  return { userId, channelTitle: record.channelTitle, channelId: record.channelId };
}

async function getValidAccessToken(userId) {
  if (!db || !userId) throw new Error('Database not initialized');
  const docRef = db.collection('users').doc(userId).collection('integrations').doc('youtube');
  const snap = await docRef.get();
  if (!snap.exists || !snap.data()?.refreshToken) {
    throw new Error('YouTube channel is not connected. Connect your channel in Automate HQ first.');
  }

  const data = snap.data();
  if (data.accessToken && data.expiresAt && Date.now() < data.expiresAt - 60000) {
    return data.accessToken;
  }

  const { clientId, clientSecret } = getOAuthConfig();
  if (!clientId || !clientSecret) {
    throw new Error('YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET missing.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: data.refreshToken,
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

  await docRef.set({
    accessToken: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000,
    updatedAt: new Date().toISOString(),
  }, { merge: true });

  return json.access_token;
}

async function getConnectionStatus(userId) {
  const { clientId } = getOAuthConfig();
  if (!db || !userId) return { connected: false, oauthConfigured: Boolean(clientId) };
  const snap = await db.collection('users').doc(userId).collection('integrations').doc('youtube').get();
  if (!snap.exists || !snap.data()?.connected) {
    return { connected: false, oauthConfigured: Boolean(clientId) };
  }
  const d = snap.data();
  return {
    connected: true,
    oauthConfigured: Boolean(clientId),
    channelId: d.channelId || null,
    channelTitle: d.channelTitle || 'YouTube Channel',
    thumbnailUrl: d.thumbnailUrl || null,
    subscriberCount: d.subscriberCount || 0,
    updatedAt: d.updatedAt || null,
  };
}

async function disconnectChannel(userId) {
  if (!db || !userId) return;
  await db.collection('users').doc(userId).collection('integrations').doc('youtube').delete();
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
}) {
  const accessToken = await getValidAccessToken(userId);
  const buf = videoBuffer || fs.readFileSync(filePath);
  const safeTitle = String(title || 'Trending Clip #Shorts').slice(0, 100);
  const safeDesc = String(description || '').slice(0, 4900);
  const safeTags = Array.isArray(tags)
    ? tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 15)
    : [];

  const metadata = {
    snippet: {
      title: safeTitle.includes('#Shorts') ? safeTitle : `${safeTitle.slice(0, 92)} #Shorts`,
      description: safeDesc,
      tags: safeTags,
      categoryId: '22', // People & Blogs / general entertainment
    },
    status: {
      privacyStatus: ['public', 'unlisted', 'private'].includes(privacyStatus) ? privacyStatus : 'private',
      selfDeclaredMadeForKids: false,
    },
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
    throw new Error(`YouTube upload PUT failed (${putRes.status}): ${JSON.stringify(putJson).slice(0, 300)}`);
  }

  return {
    youtubeVideoId: putJson.id,
    youtubeUrl: `https://youtube.com/shorts/${putJson.id}`,
    privacyStatus: metadata.status.privacyStatus,
  };
}

module.exports = {
  getAuthUrl,
  handleOAuthCallback,
  getValidAccessToken,
  getConnectionStatus,
  disconnectChannel,
  uploadShortToYouTube,
};
