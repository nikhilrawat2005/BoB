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
  podcasts_business: {
    label: 'Business & Founder Podcasts',
    queries: [
      'startup founder podcast interview highlights',
      'entrepreneurship podcast conversation clips',
      'indian business podcast interview clips',
    ],
  },
  podcasts_tech_ai: {
    label: 'Tech & AI Podcasts',
    queries: [
      'AI podcast interview founder conversation',
      'tech podcast deep dive future AI',
      'software engineering founder podcast interview',
    ],
  },
  podcasts_mindset: {
    label: 'Mindset & Story Podcasts',
    queries: [
      'podcast interview mindset life story clips',
      'joe rogan podcast conversation clip',
      'indian podcast comedy storytelling interview',
    ],
  },
  gaming_gameplay: {
    label: 'Facecam Gameplay & Reactions',
    queries: [
      'funny gameplay moments facecam english',
      'horror game facecam funny reaction gameplay',
      'gta funny gameplay moments commentary',
    ],
  },
  gaming_challenges: {
    label: 'Gaming Challenges & Esports',
    queries: [
      'minecraft challenge funny gameplay commentary',
      'valorant funny moments facecam gameplay',
      'pc gameplay funny moments highlights',
    ],
  },
};

const LEGACY_NICHE_MAP = {
  tech_ai: 'podcasts_tech_ai',
  finance_money: 'podcasts_business',
  motivation_mindset: 'podcasts_mindset',
  trending_culture: 'gaming_gameplay',
};

function normalizeNicheWeights(rawWeights) {
  const defaults = {
    podcasts_business: 20,
    podcasts_tech_ai: 20,
    podcasts_mindset: 20,
    gaming_gameplay: 20,
    gaming_challenges: 20,
  };
  if (!rawWeights || typeof rawWeights !== 'object') return defaults;
  const out = {};
  let validCount = 0;
  for (const key of Object.keys(DEFAULT_NICHES)) {
    if (Number.isFinite(Number(rawWeights[key])) && Number(rawWeights[key]) > 0) {
      out[key] = Number(rawWeights[key]);
      validCount += 1;
    }
  }
  if (validCount === Object.keys(DEFAULT_NICHES).length) return out;
  for (const [oldKey, newKey] of Object.entries(LEGACY_NICHE_MAP)) {
    if (!out[newKey] && Number.isFinite(Number(rawWeights[oldKey])) && Number(rawWeights[oldKey]) > 0) {
      out[newKey] = Number(rawWeights[oldKey]);
    }
  }
  for (const key of Object.keys(DEFAULT_NICHES)) {
    if (!out[key]) out[key] = 20;
  }
  return out;
}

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
      nicheWeights: normalizeNicheWeights(),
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
    nicheWeights: normalizeNicheWeights(data.nicheWeights),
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
  const allEntries = Object.entries(nicheWeights || {}).filter(([k]) => DEFAULT_NICHES[k]);
  const positive = allEntries.filter(([, w]) => Number(w) > 0);
  const entries = positive.length > 0 ? positive : allEntries;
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
  return /\b(official\s+(?:trailer|teaser|music\s+video|video\s+song|audio|lyrical)|full\s+(?:song|audio|video\s+song)|lyrical\s+video|jukebox|teaser\s+launch|no\s+commentary|silent\s+gameplay|soundtrack|ost|fight\s+scene|live\s+stream)\b/i.test(String(title || ''));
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
  const publishedAfter = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoDuration: 'medium', // 4-20 min ideal for clipping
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
async function fetchSearchFallbackNoKey(query, sp = 'CAMSBAgEEAE%3D') {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=${sp}`;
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
    if (out.length === 0 && sp !== 'CAMSAhAB') {
      return fetchSearchFallbackNoKey(query, 'CAMSAhAB');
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
    const compact = candidates.slice(0, 30).map((c, idx) => ({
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
        { role: 'system', content: 'You select the best YouTube videos for short-form vertical clipping (30-55s Shorts). ONLY pick engaging Podcasts/Interviews (founders, mindset, tech, comedy, storytelling) OR entertaining Gameplay with facecam/commentary (horror, GTA RP, Minecraft, Valorant, indie). STRICTLY REJECT movie trailers, fight scenes, music videos, silent/no-commentary gameplay, static slideshows, and generic clickbait. Return ONLY valid JSON: {"selectedIndices":[0,1,...]}.' },
        { role: 'user', content: `Pick the top ${targetCount} videos:\n${JSON.stringify(compact)}` },
      ],
      max_tokens: 350,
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
 * Discovers trending, clip-worthy Podcast & Gameplay YouTube videos for today's run.
 */
async function findDailyTrendingVideos(userId, opts = {}) {
  const settings = await getUserClipSettings(userId);
  const count = Math.min(10, Math.max(1, Number(opts.count || settings.dailyCount || 6)));
  const regionCode = String(opts.regionCode || settings.regionCode || 'IN').toUpperCase();
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();

  const seenIds = await getRecentlyClippedVideoIds(userId);
  const slots = pickNicheSlots(count, settings.nicheWeights);
  const allNicheKeys = Object.keys(DEFAULT_NICHES);
  const uniqueNiches = [...new Set([...slots, ...allNicheKeys])];

  const rawPool = [];
  // Keep YouTube Data API quota low (uploads cost 1,600 units each):
  // run 1 targeted API search across podcast/gaming (100 units), then cover all
  // remaining podcast & gameplay niches with zero-quota HTML search + ONE 1-unit
  // videos.list batch check for caption & duration metadata.
  const apiSearchNiches = apiKey ? uniqueNiches.slice(0, 1) : [];
  const htmlSearchNiches = apiKey ? uniqueNiches.slice(1) : uniqueNiches;

  for (const nicheKey of apiSearchNiches) {
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.podcasts_business;
    const query = nicheDef.queries[Math.floor(Math.random() * nicheDef.queries.length)];
    let items = await fetchTrendingViaYouTubeApi({ apiKey, regionCode, query, maxResults: 15 }).catch(() => []);
    if (items.length === 0) items = await fetchSearchFallbackNoKey(query);
    for (const item of items) {
      rawPool.push({ ...item, niche: nicheKey });
    }
  }

  const htmlScraped = [];
  for (const nicheKey of htmlSearchNiches) {
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.gaming_gameplay;
    const query = nicheDef.queries[Math.floor(Math.random() * nicheDef.queries.length)];
    const items = await fetchSearchFallbackNoKey(query);
    for (const item of items.slice(0, 10)) {
      if (!seenIds.has(item.videoId)) htmlScraped.push({ ...item, niche: nicheKey });
    }
  }

  if (htmlScraped.length > 0 && apiKey) {
    const nicheByVid = new Map(htmlScraped.map((v) => [v.videoId, v.niche]));
    const detailed = await fetchVideoDetailsBatch(apiKey, htmlScraped.map((v) => v.videoId)).catch(() => []);
    if (detailed.length > 0) {
      for (const item of detailed) {
        rawPool.push({ ...item, niche: nicheByVid.get(item.videoId) || 'podcasts_business' });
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
    if (isPromoOrMusicTitle(v.title)) continue; // Skip trailers, silent gameplay, music promos
    // Note: YouTube Data API contentDetails.caption is 'false' for auto-generated
    // ASR captions (which most podcasts & gaming channels rely on), so do NOT drop
    // videos solely because caption !== 'true'.
    if (v.durationSec > 0 && (v.durationSec < 120 || v.durationSec > 5400)) continue; // 2 min to 90 min
    const titleKey = normalizeTitleKey(v.title);
    if (titleKey && batchTitleKeys.has(titleKey)) continue;
    batchIds.add(v.videoId);
    if (titleKey) batchTitleKeys.add(titleKey);
    filtered.push(v);
  }

  // Interleave candidates round-robin by niche so verification & LLM ranking see
  // both Podcast and Gameplay videos instead of exhausting quota on the first niche.
  const byNiche = new Map();
  for (const v of filtered) {
    const k = v.niche || 'podcasts_business';
    if (!byNiche.has(k)) byNiche.set(k, []);
    byNiche.get(k).push(v);
  }
  const interleaved = [];
  const queues = [...byNiche.values()];
  let addedAny = true;
  while (addedAny) {
    addedAny = false;
    for (const q of queues) {
      if (q.length > 0) {
        interleaved.push(q.shift());
        addedAny = true;
      }
    }
  }

  // Verify transcripts in a small parallel batch so videos with genuinely disabled
  // captions are excluded, while cloud-IP blocks still keep caption==='true' candidates.
  let candidates = interleaved;
  if (interleaved.length > 0) {
    const toCheck = interleaved.slice(0, Math.min(interleaved.length, Math.max(count * 3, 20)));
    const verified = [];
    const fallbackUnblocked = [];
    const chunkSize = 4;
    for (let i = 0; i < toCheck.length; i += chunkSize) {
      const slice = toCheck.slice(i, i + chunkSize);
      const checks = await Promise.all(
        slice.map(async (v) => {
          const tr = await youtubeService.fetchTimestampedTranscriptDetailed(v.videoId, { attempts: 1, timeoutMs: 7000 });
          return { v, tr };
        })
      );
      for (const { v, tr } of checks) {
        if (tr.segments.length >= 8) {
          verified.push(v);
        } else if (tr.blocked || (!tr.permanentNoCaptions && v.caption === 'true')) {
          fallbackUnblocked.push(v);
        }
      }
      if (verified.length >= Math.max(count * 2, 12)) break;
    }
    candidates = verified.length > 0 ? verified : (fallbackUnblocked.length > 0 ? fallbackUnblocked : interleaved);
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
  LEGACY_NICHE_MAP,
  normalizeNicheWeights,
  getUserClipSettings,
  findDailyTrendingVideos,
};
