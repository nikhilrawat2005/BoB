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

const CURATED_HINDI_PODCAST_CHANNELS = [
  { name: 'Raj Shamani (Figuring Out)', aliases: ['raj shamani', 'figuring out'] },
  { name: 'Ranveer Allahbadia (The Ranveer Show)', aliases: ['ranveer allahbadia', 'the ranveer show', 'beerbiceps', 'trs clips'] },
  { name: 'Smita Prakash (ANI Podcast)', aliases: ['smita prakash', 'ani podcast', 'ani news'] },
  { name: 'Shubhankar Mishra (Unplugged)', aliases: ['shubhankar mishra', 'unplugged'] },
  { name: 'RealHit', aliases: ['realhit', 'real hit'] },
  { name: 'BHARTI TV', aliases: ['bharti tv', 'bharti tv podcast', 'lol podcast'] },
  { name: 'Prakhar Gupta (PGX)', aliases: ['prakhar gupta', 'the prakhar gupta xperience', 'prakhar ke pravachan'] },
  { name: 'Unfiltered by Samdish', aliases: ['unfiltered by samdish', 'samdish'] },
  { name: 'Nikhil Kamath (WTF is)', aliases: ['nikhil kamath', 'wtf is'] },
  { name: 'MensXP Podcasts', aliases: ['mensxp', 'mensxp podcast', 'mensxp podcasts'] },
  { name: 'Neelesh Misra (The Slow Interview)', aliases: ['neelesh misra', 'the slow interview', 'slow interview'] },
  { name: 'Vinamre Kasanaa (Dostcast)', aliases: ['vinamre kasanaa', 'dostcast'] },
  { name: 'Vaad', aliases: ['vaad', 'vaad podcast'] },
  { name: 'Abhijit Chavda', aliases: ['abhijit chavda'] },
  { name: 'The Arun Pandit Show', aliases: ['arun pandit', 'the arun pandit show', 'astro arun pandit'] },
  { name: 'Untriggered with AminJaz', aliases: ['untriggered', 'aminjaz', 'untriggered with aminjaz'] },
  { name: 'Shantanu Deshpande (BarberShop)', aliases: ['shantanu deshpande', 'barbershop with shantanu', 'the barbershop with shantanu'] },
  { name: 'Chalchitra Talks (The Longest Interview)', aliases: ['chalchitra talks', 'the longest interview'] },
  { name: 'Desi Studios (Desi Crime Podcast)', aliases: ['desi studios', 'desi crime', 'desi crime podcast'] },
  { name: 'Cyrus Broacha (Cyrus Says)', aliases: ['cyrus broacha', 'cyrus says'] },
];

const CURATED_PODCAST_ALIASES = CURATED_HINDI_PODCAST_CHANNELS.flatMap((c) => c.aliases);

const GAMING_KEYWORDS = [
  'gaming', 'gamer', 'gameplay', 'playthrough', 'walkthrough', 'stream', 'streamer',
  'gta', 'gta 6', 'gta vi', 'gta 5', 'gta v', 'gta rp', 'minecraft', 'bgmi', 'pubg', 'valorant',
  'free fire', 'fortnite', 'elden ring', 'horror game', 'lethal company', 'repo',
  'techno gamerz', 'gamerfleet', 'beastboyshub', 'total gaming', 'live insaan',
  'triggered insaan', 'carryislive', 'scout', 'mortal', 'payal gaming', 'jonathan gaming',
  'mythpat', 'ujjwal',
];

function matchesCuratedHindiPodcastChannel(video = {}) {
  const hay = `${video.channelTitle || ''} ${video.title || ''}`.toLowerCase();
  return CURATED_PODCAST_ALIASES.some((alias) => hay.includes(alias));
}

function isGamingVideo(video = {}) {
  if (String(video.categoryId || '') === '20') return true;
  const hay = `${video.channelTitle || ''} ${video.title || ''}`.toLowerCase();
  return GAMING_KEYWORDS.some((kw) => hay.includes(kw));
}

function isAllowedPodcastOrGamingVideo(video = {}) {
  if (video.niche === 'gaming' || isGamingVideo(video)) return true;
  if (matchesCuratedHindiPodcastChannel(video)) return true;
  const hay = `${video.channelTitle || ''} ${video.title || ''} ${video.description || ''}`;
  const lower = hay.toLowerCase();
  const hasHindiScript = /[\u0900-\u097F]/.test(hay);
  const hasHindiPodcastSignal = /\b(hindi|hinglish|india|indian|bharat|desi|bhojpuri|punjabi|marathi|urdu|unplugged|samdish|beerbiceps|shamani|dostcast|vaad|chavda|mensxp|realhit|lallantop|prakhar)\b/i.test(lower);
  const hasPodcastForm = /\b(podcast|interview|conversation|episode|ep\.?\s*\d+|ft\.?|unfiltered|show|talk|clips?)\b/i.test(lower);
  return hasHindiScript || (hasHindiPodcastSignal && hasPodcastForm);
}

function pickRandomQueries(pool = [], n = 2) {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

const DEFAULT_NICHES = {
  podcasts: {
    label: 'Hindi Podcasts (Curated)',
    queries: [
      'Raj Shamani Figuring Out podcast full episode',
      'Ranveer Allahbadia BeerBiceps TRS hindi podcast',
      'Smita Prakash ANI Podcast full interview',
      'Shubhankar Mishra Unplugged podcast interview',
      'RealHit podcast hindi full episode',
      'BHARTI TV podcast full episode',
      'Prakhar Gupta PGX podcast hindi',
      'Unfiltered by Samdish full interview',
      'Nikhil Kamath WTF is podcast full episode',
      'MensXP podcast hindi full episode',
      'Neelesh Misra The Slow Interview podcast',
      'Vinamre Kasanaa Dostcast hindi podcast',
      'Vaad podcast hindi full episode',
      'Abhijit Chavda podcast hindi geopolitics history',
      'The Arun Pandit Show podcast hindi',
      'Untriggered with AminJaz podcast',
      'Shantanu Deshpande BarberShop podcast',
      'Chalchitra Talks The Longest Interview',
      'Desi Studios Desi Crime Podcast hindi',
      'Cyrus Broacha Cyrus Says podcast',
      'hindi podcast full episode interview india',
    ],
  },
  gaming: {
    label: 'Gaming & Streamers',
    queries: [
      'GTA 6 gameplay hindi commentary reaction',
      'Techno Gamerz GTA 6 GTA 5 gameplay',
      'GTA 6 hidden details secrets breakdown hindi',
      'GamerFleet Minecraft gameplay hindi',
      'BeastBoyShub horror gameplay commentary',
      'Total Gaming BGMI Free Fire gameplay',
      'CarryisLive funny gaming stream highlights',
      'Live Insaan gaming funny commentary',
      'Scout Mortal Jonathan BGMI stream gameplay',
      'Payal Gaming stream highlights gameplay',
      'GTA 5 RP funny moments gameplay commentary',
      'Minecraft survival funny gameplay commentary',
      'Valorant funny moments gameplay commentary',
      'indian gaming streamers funny gameplay highlights',
      'horror game facecam funny reaction gameplay',
    ],
  },
};

const LEGACY_NICHE_MAP = {
  podcasts_business: 'podcasts',
  podcasts_tech_ai: 'podcasts',
  podcasts_mindset: 'podcasts',
  tech_ai: 'podcasts',
  finance_money: 'podcasts',
  motivation_mindset: 'podcasts',
  gaming_gameplay: 'gaming',
  gaming_challenges: 'gaming',
  trending_culture: 'gaming',
};

function normalizeNicheWeights(rawWeights) {
  const defaults = { podcasts: 50, gaming: 50 };
  if (!rawWeights || typeof rawWeights !== 'object') return defaults;

  const out = { podcasts: 0, gaming: 0 };
  if (Number.isFinite(Number(rawWeights.podcasts)) && Number(rawWeights.podcasts) > 0) {
    out.podcasts = Number(rawWeights.podcasts);
  }
  if (Number.isFinite(Number(rawWeights.gaming)) && Number(rawWeights.gaming) > 0) {
    out.gaming = Number(rawWeights.gaming);
  }

  for (const [oldKey, newKey] of Object.entries(LEGACY_NICHE_MAP)) {
    const val = Number(rawWeights[oldKey]);
    if (Number.isFinite(val) && val > 0 && !(Number(rawWeights[newKey]) > 0)) {
      out[newKey] += val;
    }
  }

  const total = out.podcasts + out.gaming;
  if (total <= 0) return defaults;
  const pPct = Math.max(15, Math.min(85, Math.round((out.podcasts / total) * 100)));
  return { podcasts: pPct, gaming: 100 - pPct };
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
    tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.slice(0, 15) : [],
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
    videoDuration: 'any',
    order: 'viewCount',
    regionCode: regionCode || 'IN',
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
    tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.slice(0, 15) : [],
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
        'Accept-Language': 'hi-IN,hi;q=0.9,en-IN;q=0.8,en;q=0.7',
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
          const channelTitle = r.ownerText?.runs?.[0]?.text || r.longBylineText?.runs?.[0]?.text || '';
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
        { role: 'system', content: 'You select the best YouTube videos for short-form clipping. STRICTLY ONLY pick: (1) Hindi/Indian Podcasts & Interviews — strongly prioritize channels like Raj Shamani (Figuring Out), Ranveer Allahbadia (The Ranveer Show / BeerBiceps), Smita Prakash (ANI Podcast), Shubhankar Mishra (Unplugged), RealHit, BHARTI TV, Prakhar Gupta, Unfiltered by Samdish, Nikhil Kamath (WTF is), MensXP Podcasts, Neelesh Misra (The Slow Interview), Vinamre Kasanaa (Dostcast), Vaad, Abhijit Chavda, The Arun Pandit Show, Untriggered with AminJaz, Shantanu Deshpande (BarberShop), Chalchitra Talks, Desi Studios (Desi Crime Podcast), Cyrus Broacha (Cyrus Says); OR (2) Entertaining Gaming Streamer Gameplay & commentary (Techno Gamerz, GamerFleet, BeastBoyShub, Total Gaming, CarryisLive, Live Insaan, Scout, Mortal, Payal Gaming, GTA RP, Minecraft, BGMI, Valorant, horror games). STRICTLY REJECT foreign/non-Hindi non-gaming videos, movie trailers, music videos, and silent no-commentary clips. Return ONLY valid JSON: {"selectedIndices":[0,1,...]}.' },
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
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.podcasts;
    const query = nicheDef.queries[Math.floor(Math.random() * nicheDef.queries.length)];
    let items = await fetchTrendingViaYouTubeApi({ apiKey, regionCode, query, maxResults: 15 }).catch(() => []);
    if (items.length === 0) items = await fetchSearchFallbackNoKey(query);
    for (const item of items) {
      rawPool.push({ ...item, niche: nicheKey });
    }
  }

  const htmlScraped = [];
  for (const nicheKey of [...new Set([...apiSearchNiches, ...htmlSearchNiches])]) {
    const nicheDef = DEFAULT_NICHES[nicheKey] || DEFAULT_NICHES.gaming;
    const queriesPerNiche = nicheKey === 'podcasts' ? 3 : 2;
    const pickedQueries = pickRandomQueries(nicheDef.queries, queriesPerNiche);
    for (const query of pickedQueries) {
      const items = await fetchSearchFallbackNoKey(query);
      for (const item of items.slice(0, 8)) {
        if (!seenIds.has(item.videoId)) htmlScraped.push({ ...item, niche: nicheKey });
      }
    }
  }

  if (htmlScraped.length > 0 && apiKey) {
    const nicheByVid = new Map(htmlScraped.map((v) => [v.videoId, v.niche]));
    const detailed = await fetchVideoDetailsBatch(apiKey, htmlScraped.slice(0, 50).map((v) => v.videoId)).catch(() => []);
    if (detailed.length > 0) {
      for (const item of detailed) {
        rawPool.push({ ...item, niche: nicheByVid.get(item.videoId) || 'podcasts' });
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
    // Allow 3 min to 4 hr so full Hindi podcast episodes & long gaming streams qualify
    if (v.durationSec > 0 && (v.durationSec < 180 || v.durationSec > 14400)) continue;
    if (!isAllowedPodcastOrGamingVideo(v)) continue;
    const isCurated = matchesCuratedHindiPodcastChannel(v);
    const titleKey = normalizeTitleKey(v.title);
    if (titleKey && batchTitleKeys.has(titleKey)) continue;
    batchIds.add(v.videoId);
    if (titleKey) batchTitleKeys.add(titleKey);
    filtered.push({ ...v, matchedCuratedChannel: isCurated });
  }

  filtered.sort((a, b) => Number(b.matchedCuratedChannel) - Number(a.matchedCuratedChannel));

  // Interleave candidates round-robin by niche so verification & LLM ranking see
  // both Podcast and Gameplay videos instead of exhausting quota on the first niche.
  const byNiche = new Map();
  for (const v of filtered) {
    const k = v.niche || 'podcasts';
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
  // captions are excluded, while cloud-IP blocks bail out early and keep candidates.
  let candidates = interleaved;
  if (interleaved.length > 0) {
    const toCheck = interleaved.slice(0, Math.min(interleaved.length, Math.max(count * 3, 20)));
    const verified = [];
    const fallbackUnblocked = [];
    const chunkSize = 4;
    let blockedCount = 0;
    for (let i = 0; i < toCheck.length; i += chunkSize) {
      const slice = toCheck.slice(i, i + chunkSize);
      const checks = await Promise.all(
        slice.map(async (v) => {
          const tr = await youtubeService.fetchTimestampedTranscriptDetailed(v.videoId, { attempts: 1, timeoutMs: 6500 });
          return { v, tr };
        })
      );
      for (const { v, tr } of checks) {
        if (tr.segments.length >= 8) {
          verified.push(v);
        } else if (tr.blocked) {
          blockedCount += 1;
          fallbackUnblocked.push(v);
        } else if (!tr.permanentNoCaptions && v.caption === 'true') {
          fallbackUnblocked.push(v);
        }
      }
      if (verified.length >= Math.max(count * 2, 12)) break;
      if (blockedCount >= 3 && verified.length === 0) {
        console.warn('[youtubeTrending] Server IP blocked by YouTube transcript check; delegating caption extraction to worker.');
        const checkedIds = new Set(toCheck.slice(0, i + slice.length).map((v) => v.videoId));
        for (const rem of interleaved) {
          if (!checkedIds.has(rem.videoId)) fallbackUnblocked.push(rem);
        }
        break;
      }
    }
    if (verified.length > 0) {
      candidates = verified;
    } else if (fallbackUnblocked.length > 0) {
      fallbackUnblocked.sort((a, b) => Number(b.caption === 'true') - Number(a.caption === 'true'));
      candidates = fallbackUnblocked;
    } else {
      candidates = interleaved;
    }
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
  CURATED_HINDI_PODCAST_CHANNELS,
  LEGACY_NICHE_MAP,
  normalizeNicheWeights,
  matchesCuratedHindiPodcastChannel,
  isGamingVideo,
  isAllowedPodcastOrGamingVideo,
  getUserClipSettings,
  findDailyTrendingVideos,
};
