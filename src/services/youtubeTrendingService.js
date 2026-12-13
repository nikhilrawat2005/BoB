/**
 * YouTube Trending Discovery Service
 * -----------------------------------
 * Finds 5–8 clip-worthy trending YouTube videos daily across configurable niches.
 * Week 1 explores evenly across multiple niches; Week 2+ shifts weights toward
 * the winning niches scored by youtubeAuditService.
 */

const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');
const { listRecentClipVideoIdsFromSupabase } = require('../config/supabase');
const llmService = require('./llmService');
const youtubeService = require('./youtubeService');

const DEFAULT_NICHES = {
  tech_ai: {
    label: 'Tech & AI',
    queries: ['AI news breakthrough explained podcast', 'tech founder interview viral insight', 'new AI tool demo coding'],
  },
  podcasts_business: {
    label: 'Podcasts & Business',
    queries: ['business podcast clip entrepreneurship', 'startup founder advice podcast', 'marketing psychology breakdown'],
  },
  finance_money: {
    label: 'Finance & Investing',
    queries: ['stock market investing mindset podcast', 'personal finance wealth habits', 'economy breakdown explained'],
  },
  motivation_mindset: {
    label: 'Mindset & Self-Growth',
    queries: ['discipline mindset speech interview', 'psychology productivity habits', 'high performance habits interview'],
  },
  trending_culture: {
    label: 'Trending & Commentary',
    queries: ['viral internet story breakdown', 'trending documentary commentary', 'creator economy insights'],
  },
};

function parseIsoDurationToSec(iso) {
  const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

async function getUserClipSettings(userId) {
  if (!db || !userId) {
    return {
      dailyCount: 6,
      regionCode: 'IN',
      privacyStatus: 'public',
      publishMode: 'scheduled',
      scheduleStartHourIst: 9,
      scheduleGapHours: 2,
      useBragOverlay: true,
      autoOptimizeNiches: true,
      nicheWeights: {
        tech_ai: 20,
        podcasts_business: 20,
        finance_money: 20,
        motivation_mindset: 20,
        trending_culture: 20,
      },
    };
  }
  const snap = await db.collection('users').doc(userId).collection('clipSettings').doc('config').get();
  const data = snap.exists ? snap.data() : {};
  return {
    dailyCount: Math.min(10, Math.max(1, Number(data.dailyCount || 6))),
    regionCode: String(data.regionCode || 'IN').toUpperCase(),
    privacyStatus: ['public', 'unlisted', 'private'].includes(data.privacyStatus) ? data.privacyStatus : 'public',
    publishMode: ['scheduled', 'immediate', 'private_draft'].includes(data.publishMode) ? data.publishMode : 'scheduled',
    scheduleStartHourIst: Math.min(22, Math.max(0, Number(data.scheduleStartHourIst ?? 9))),
    scheduleGapHours: Math.min(6, Math.max(1, Number(data.scheduleGapHours ?? 2))),
    useBragOverlay: data.useBragOverlay !== false,
    autoOptimizeNiches: data.autoOptimizeNiches !== false,
    nicheWeights: data.nicheWeights || {
      tech_ai: 20,
      podcasts_business: 20,
      finance_money: 20,
      motivation_mindset: 20,
      trending_culture: 20,
    },
    lastAuditReport: data.lastAuditReport || null,
    startedAt: data.startedAt || new Date().toISOString(),
  };
}

async function getRecentlyClippedVideoIds(userId) {
  const ids = new Set();
  if (!userId) return ids;

  if (db) {
    try {
      const [jobsSnap, studioSnap] = await Promise.all([
        db.collection('users').doc(userId).collection('clipJobs')
          .orderBy('startedAt', 'desc')
          .limit(120)
          .get(),
        db.collection('users').doc(userId).collection('studioVideos')
          .orderBy('collectedAt', 'desc')
          .limit(150)
          .get(),
      ]);
      jobsSnap.forEach((doc) => {
        const d = doc.data();
        if (d?.videoId) ids.add(d.videoId);
        if (d?.sourceVideoId) ids.add(d.sourceVideoId);
      });
      studioSnap.forEach((doc) => {
        const d = doc.data();
        ids.add(d?.videoId || doc.id);
      });
    } catch (err) {
      console.warn('[youtubeTrending] history read warning:', err.message);
    }
  }

  try {
    const supabaseIds = await listRecentClipVideoIdsFromSupabase(userId);
    supabaseIds.forEach((id) => ids.add(id));
  } catch (err) {
    console.warn('[youtubeTrending] Supabase history read warning:', err.message);
  }

  return ids;
}

function pickNicheSlots(count, nicheWeights) {
  const entries = Object.entries(nicheWeights || {}).filter(([k]) => DEFAULT_NICHES[k]);
  if (entries.length === 0) {
    return Array.from({ length: count }, (_, i) => Object.keys(DEFAULT_NICHES)[i % Object.keys(DEFAULT_NICHES).length]);
  }
  const total = entries.reduce((acc, [, w]) => acc + Math.max(1, Number(w || 1)), 0);
  const slots = [];
  for (let i = 0; i < count; i++) {
    let r = Math.random() * total;
    let chosen = entries[0][0];
    for (const [k, w] of entries) {
      r -= Math.max(1, Number(w || 1));
      if (r <= 0) {
        chosen = k;
        break;
      }
    }
    slots.push(chosen);
  }
  return slots;
}

function parseDurationTextToSec(txt) {
  const parts = String(txt || '').trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function isPromoOrMusicTitle(title) {
  return /\b(official\s+(?:trailer|teaser|music\s+video|video\s+song|audio|lyrical)|full\s+(?:song|audio|video\s+song)|lyrical\s+video|jukebox|teaser\s+launch)\b/i.test(String(title || ''));
}

function normalizeTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 42);
}

async function fetchVideoDetailsBatch(apiKey, videoIds = []) {
  if (!apiKey || !Array.isArray(videoIds) || videoIds.length === 0) return [];
  const uniqueIds = [...new Set(videoIds.filter(Boolean))].slice(0, 50);
  const detailsParams = new URLSearchParams({
    part: 'snippet,contentDetails,statistics',
    id: uniqueIds.join(','),
    key: apiKey,
  });
  const detRes = await httpFetch(`https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`);
  if (!detRes.ok) return [];
  const detJson = await detRes.json();

  return (detJson.items || []).map((v) => ({
    videoId: v.id,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    title: v.snippet?.title || '',
    channelTitle: v.snippet?.channelTitle || '',
    categoryId: v.snippet?.categoryId || '',
    durationSec: parseIsoDurationToSec(v.contentDetails?.duration),
    viewCount: Number(v.statistics?.viewCount || 0),
    likeCount: Number(v.statistics?.likeCount || 0),
    caption: v.contentDetails?.caption || 'false',
    liveBroadcastContent: v.snippet?.liveBroadcastContent || 'none',
  }));
}

async function fetchTrendingViaYouTubeApi({ apiKey, regionCode, query, maxResults = 15 }) {
  if (!apiKey) return [];
  const publishedAfter = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoDuration: 'medium', // 4-20 min ideal for clipping
    videoCaption: 'closedCaption',
    order: 'viewCount',
    regionCode,
    publishedAfter,
    maxResults: String(maxResults),
    q: query,
    key: apiKey,
  });

  const searchRes = await httpFetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
  if (!searchRes.ok) {
    const txt = await searchRes.text();
    throw new Error(`YouTube Search API ${searchRes.status}: ${txt.slice(0, 200)}`);
  }
  const searchJson = await searchRes.json();
  const ids = (searchJson.items || []).map((i) => i.id?.videoId).filter(Boolean);
  if (ids.length === 0) return [];
  return fetchVideoDetailsBatch(apiKey, ids);
}

async function fetchTrendingPopularViaApi({ apiKey, regionCode, maxResults = 25 }) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    part: 'snippet,contentDetails,statistics',
    chart: 'mostPopular',
    regionCode,
    maxResults: String(maxResults),
    key: apiKey,
  });
  const res = await httpFetch(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
  if (!res.ok) return [];
  const json = await res.json();
  return (json.items || []).map((v) => ({
    videoId: v.id,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    title: v.snippet?.title || '',
    channelTitle: v.snippet?.channelTitle || '',
    categoryId: v.snippet?.categoryId || '',
    durationSec: parseIsoDurationToSec(v.contentDetails?.duration),
    viewCount: Number(v.statistics?.viewCount || 0),
    likeCount: Number(v.statistics?.likeCount || 0),
    caption: v.contentDetails?.caption || 'false',
    liveBroadcastContent: v.snippet?.liveBroadcastContent || 'none',
  }));
}

function extractVideoRenderers(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) extractVideoRenderers(item, acc);
    return acc;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    acc.push(node.videoRenderer);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') extractVideoRenderers(val, acc);
  }
  return acc;
}

/**
 * Fallback discovery when YOUTUBE_API_KEY is not set (or to supplement niches
 * with zero search-API quota): parses YouTube search results ytInitialData.
 */
async function fetchSearchFallbackNoKey(query) {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=CAMSAhAB`; // sorted by view count, videos only
    const res = await httpFetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const seen = new Set();
    const out = [];

    const dataMatch = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (dataMatch) {
      try {
        const ytData = JSON.parse(dataMatch[1]);
        const renderers = extractVideoRenderers(ytData);
        for (const r of renderers) {
          const vid = r.videoId;
          if (!vid || seen.has(vid)) continue;
          const title = r.title?.runs?.map((x) => x.text).join('') || r.title?.simpleText || '';
          if (!title) continue;
          const durationSec = parseDurationTextToSec(r.lengthText?.simpleText) || 300;
          const channelTitle = r.ownerText?.runs?.[0]?.text || '';
          seen.add(vid);
          out.push({
            videoId: vid,
            url: `https://www.youtube.com/watch?v=${vid}`,
            title,
            channelTitle,
            categoryId: '',
            durationSec,
            viewCount: 0,
            likeCount: 0,
            liveBroadcastContent: 'none',
          });
          if (out.length >= 12) break;
        }
        if (out.length > 0) return out;
      } catch (_) {}
    }

    const matches = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"[^\n]{0,400}?"title":\{"runs":\[\{"text":"([^"]+)"/g)];
    for (const m of matches) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      out.push({
        videoId: m[1],
        url: `https://www.youtube.com/watch?v=${m[1]}`,
        title: m[2],
        channelTitle: '',
        categoryId: '',
        durationSec: 300,
        viewCount: 0,
        likeCount: 0,
        liveBroadcastContent: 'none',
      });
      if (out.length >= 10) break;
    }
    return out;
  } catch (err) {
    console.warn('[youtubeTrending] search fallback failed:', err.message);
    return [];
  }
}

async function rankCandidatesWithLLM(candidates, targetCount) {
  if (candidates.length <= targetCount) return candidates;
  try {
    const compact = candidates.slice(0, 25).map((c, idx) => ({
      idx,
      title: c.title,
      channel: c.channelTitle,
      niche: c.niche,
      views: c.viewCount,
      durationSec: c.durationSec,
    }));
    const resp = await llmService.callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: 'You select the best YouTube videos for short-form vertical clipping (30-58s Shorts). Avoid music videos, silent gameplay, or clickbait with no spoken substance. Prefer podcasts, interviews, tech breakdowns, strong storytelling, and debates. Return ONLY valid JSON: {"selectedIndices":[0,1,...]}.' },
        { role: 'user', content: `Pick the top ${targetCount} videos:\n${JSON.stringify(compact)}` },
      ],
      max_tokens: 300,
      temperature: 0.2,
    });
    const raw = typeof resp === 'string' ? resp : (resp?.text || resp?.content || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]);
      if (Array.isArray(parsed.selectedIndices)) {
        const picked = parsed.selectedIndices
          .map((i) => candidates[Number(i)])
          .filter(Boolean);
        if (picked.length > 0) return picked.slice(0, targetCount);
      }
    }
  } catch (err) {
    console.warn('[youtubeTrending] LLM ranking fallback:', err.message);
  }
  return candidates.slice(0, targetCount);
}

/**
 * Discovers 5–10 trending, clip-worthy YouTube videos for today's run.
 */
async function findDailyTrendingVideos(userId, opts = {}) {
  const settings = await getUserClipSettings(userId);
  const count = Math.min(10, Math.max(1, Number(opts.count || settings.dailyCount || 6)));
  const regionCode = String(opts.regionCode || settings.regionCode || 'IN').toUpperCase();
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();

  const seenIds = await getRecentlyClippedVideoIds(userId);
  const slots = pickNicheSlots(count, settings.nicheWeights);
  const uniqueNiches = [...new Set(slots)];

  const rawPool = [];
  if (apiKey) {
    // YouTube quota is tight: each upload costs 1,600 units and search costs
    // 100 units per call. Start with the most-popular chart (1 unit) and one
    // targeted API search (100 units), then use zero-quota HTML search + a single
    // 1-unit videos.list batch check for remaining niches.
    const popular = await fetchTrendingPopularViaApi({ apiKey, regionCode, maxResults: 50 }).catch(() => []);
    for (const item of popular) {
      rawPool.push({ ...item, niche: 'trending_culture' });
    }
  }

  const apiSearchNiches = apiKey ? uniqueNiches.slice(0, 1) : [];
  const htmlSearchNiches = apiKey ? uniqueNiches.slice(1, 4) : uniqueNiches;

  for (const nicheKey of apiSearchNiches) {
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.tech_ai;
    const query = nicheDef.queries[Math.floor(Math.random() * nicheDef.queries.length)];
    let items = await fetchTrendingViaYouTubeApi({ apiKey, regionCode, query, maxResults: 15 }).catch(() => []);
    if (items.length === 0) items = await fetchSearchFallbackNoKey(query);
    for (const item of items) {
      rawPool.push({ ...item, niche: nicheKey });
    }
  }

  const htmlScraped = [];
  for (const nicheKey of htmlSearchNiches) {
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.tech_ai;
    const query = nicheDef.queries[Math.floor(Math.random() * nicheDef.queries.length)];
    const items = await fetchSearchFallbackNoKey(query);
    for (const item of items) {
      if (!seenIds.has(item.videoId)) htmlScraped.push({ ...item, niche: nicheKey });
    }
  }

  if (htmlScraped.length > 0 && apiKey) {
    const nicheByVid = new Map(htmlScraped.map((v) => [v.videoId, v.niche]));
    const detailed = await fetchVideoDetailsBatch(apiKey, htmlScraped.map((v) => v.videoId)).catch(() => []);
    if (detailed.length > 0) {
      for (const item of detailed) {
        rawPool.push({ ...item, niche: nicheByVid.get(item.videoId) || 'tech_ai' });
      }
    } else {
      rawPool.push(...htmlScraped);
    }
  } else {
    rawPool.push(...htmlScraped);
  }

  const filtered = [];
  const batchIds = new Set();
  const batchTitleKeys = new Set();
  for (const v of rawPool) {
    if (!v.videoId || seenIds.has(v.videoId) || batchIds.has(v.videoId)) continue;
    if (v.liveBroadcastContent && v.liveBroadcastContent !== 'none') continue;
    if (v.categoryId === '10') continue; // Skip Music category
    if (isPromoOrMusicTitle(v.title)) continue; // Skip movie trailers/music promos
    if (v.caption && v.caption !== 'true') continue; // Skip videos with captions disabled
    if (v.durationSec > 0 && (v.durationSec < 120 || v.durationSec > 5400)) continue; // 2 min to 90 min
    const titleKey = normalizeTitleKey(v.title);
    if (titleKey && batchTitleKeys.has(titleKey)) continue;
    batchIds.add(v.videoId);
    if (titleKey) batchTitleKeys.add(titleKey);
    filtered.push(v);
  }

  let candidates = filtered;
  if (!apiKey && candidates.length > 0) {
    // Fallback HTML scraping cannot see caption flags. Verify a bounded set so
    // daily runs do not fill slots with videos that cannot be transcribed.
    const verified = [];
    const target = Math.min(candidates.length, Math.max(count * 2, 8));
    for (const v of candidates) {
      if (verified.length >= target) break;
      if (await youtubeService.hasTranscript(v.videoId)) verified.push(v);
    }
    candidates = verified.length > 0 ? verified : candidates;
  }

  const selected = await rankCandidatesWithLLM(candidates, count);
  return {
    settings,
    videos: selected,
    totalCandidates: candidates.length,
  };
}

module.exports = {
  DEFAULT_NICHES,
  getUserClipSettings,
  findDailyTrendingVideos,
};
