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
  { name: 'Raj Shamani', handle: '@rajshamani', aliases: ['raj shamani', 'figuring out', 'rajshamani'] },
  { name: 'Ranveer Allahbadia', handle: '@ranveerallahbadia', aliases: ['ranveer allahbadia', 'the ranveer show', 'beerbiceps', 'trs clips', 'ranveerallahbadia'] },
  { name: 'Nikhil Kamath', handle: '@nikhil.kamath', aliases: ['nikhil kamath', 'wtf is', 'nikhil.kamath'] },
  { name: 'Unfiltered by Samdish', handle: '@UNFILTEREDbySamdish', aliases: ['unfiltered by samdish', 'samdish', 'unfilteredbysamdish'] },
  { name: 'ANI Podcast with Smita Prakash', handle: '@ANIPodcastwithSmitaPrakash', aliases: ['smita prakash', 'ani podcast', 'anipodcastwithsmitaprakash'] },
  { name: 'Prakhar Gupta', handle: '@ThePrakharGuptaXperience', aliases: ['prakhar gupta', 'the prakhar gupta xperience', 'prakhar ke pravachan', 'theprakharguptaxperience'] },
  { name: 'Shubhankar Mishra', handle: '@shubhankarmishraofficial', aliases: ['shubhankar mishra', 'unplugged', 'shubhankarmishraofficial'] },
];

const CURATED_INDIAN_GAMING_CHANNELS = [
  { name: 'Techno Gamerz', handle: '@TechnoGamerzOfficial', aliases: ['techno gamerz', 'technogamerzofficial', 'ujjwal'] },
  { name: 'Total Gaming', handle: '@TotalGaming093', aliases: ['total gaming', 'totalgaming093', 'ajjubhai'] },
  { name: 'Mythpat', handle: '@Mythpat', aliases: ['mythpat', 'mithilesh patankar'] },
  { name: 'Live Insaan', handle: '@liveinsaan', aliases: ['live insaan', 'liveinsaan', 'triggered insaan', 'nischay malhan'] },
  { name: 'CarryisLive', handle: '@CarryisLive', aliases: ['carryislive', 'carry is live'] },
  { name: 'Desi Gamers', handle: '@DesiGamers_', aliases: ['desi gamers', 'desigamers_', 'amitbhai'] },
  { name: 'Dynamo Gaming', handle: '@DynamoGaming', aliases: ['dynamo gaming', 'dynamogaming', 'aaditya sawant'] },
  { name: 'JONATHAN GAMING', handle: '@JONATHANGAMINGYT', aliases: ['jonathan gaming', 'jonathangamingyt', 'jonathan amaral'] },
  { name: 'BeastBoyShub', handle: '@BeastBoyShub', aliases: ['beastboyshub', 'beast boy shub', 'bbs'] },
  { name: 'MortaL', handle: '@MortaLyt', aliases: ['mortal', 'mortalyt', 'naman mathur'] },
  { name: 'GamerFleet', handle: '@GamerFleet', aliases: ['gamerfleet', 'gamer fleet', 'anshu bisht'] },
  { name: 'sc0ut', handle: '@officialscoutop', aliases: ['sc0ut', 'scout', 'scoutop', 'officialscoutop', 'tanmay singh'] },
  { name: 'PAYAL GAMING', handle: '@PAYALGAMING', aliases: ['payal gaming', 'payalgaming', 'payal dhare'] },
];

const CURATED_STANDUP_COMEDY_CHANNELS = [
  { name: 'Tanmay Bhat', handle: '@TanmayBhatYT', aliases: ['tanmay bhat', 'tanmaybhatyt', 'tanmay reacts', 'honestly by tanmay bhat'] },
  { name: 'CarryMinati', handle: '@CarryMinati', aliases: ['carryminati', 'carry minati', 'ajey nagar'] },
  { name: 'Zakir Khan', handle: '@ZakirKhan', aliases: ['zakir khan', 'sakht launda'] },
  { name: 'Abhishek Upmanyu', handle: '@AbhishekUpmanyu', aliases: ['abhishek upmanyu'] },
  { name: 'Anubhav Singh Bassi', handle: '@AnubhavSinghBassi', aliases: ['anubhav singh bassi', 'bassi'] },
  { name: 'Samay Raina', handle: '@SamayRainaOfficial', aliases: ['samay raina', 'samayrainaofficial'] },
  { name: 'Munawar Faruqui', handle: '@MunawarFaruqui', aliases: ['munawar faruqui'] },
  { name: 'Biswa Kalyan Rath', handle: '@BiswaKalyanRath', aliases: ['biswa kalyan rath', 'biswa'] },
  { name: 'Kanan Gill', handle: '@KananGill', aliases: ['kanan gill'] },
  { name: 'Kenny Sebastian', handle: '@KennySebastian', aliases: ['kenny sebastian'] },
  { name: 'Aakash Gupta', handle: '@TheAakashGupta', aliases: ['aakash gupta', 'theaakashgupta'] },
  { name: 'Harsh Gujral', handle: '@HarshGujral', aliases: ['harsh gujral'] },
  { name: 'Gaurav Kapoor', handle: '@GauravKapoorComedy', aliases: ['gaurav kapoor'] },
  { name: 'Rahul Dua', handle: '@RahulDua', aliases: ['rahul dua'] },
  { name: 'Vipul Goyal', handle: '@VipulGoyal', aliases: ['vipul goyal'] },
  { name: 'Ravi Gupta', handle: '@RaviGupta', aliases: ['ravi gupta'] },
  { name: 'Karunesh Talwar', handle: '@KaruneshTalwar', aliases: ['karunesh talwar'] },
  { name: 'Vir Das', handle: '@VirDasComedy', aliases: ['vir das'] },
  { name: 'Nishant Tanwar', handle: '@NishantTanwar', aliases: ['nishant tanwar'] },
  { name: 'Devesh Dixit', handle: '@DeveshDixit', aliases: ['devesh dixit'] },
  { name: 'Madhur Virli', handle: '@MadhurVirli', aliases: ['madhur virli'] },
  { name: 'Pranav Sharma', handle: '@PranavSharma', aliases: ['pranav sharma'] },
];

const CURATED_PODCAST_ALIASES = CURATED_HINDI_PODCAST_CHANNELS.flatMap((c) => c.aliases);
const CURATED_GAMING_ALIASES = CURATED_INDIAN_GAMING_CHANNELS.flatMap((c) => c.aliases);
const CURATED_STANDUP_ALIASES = CURATED_STANDUP_COMEDY_CHANNELS.flatMap((c) => c.aliases);

const GAMING_KEYWORDS = [
  'gaming', 'gamer', 'gameplay', 'playthrough', 'walkthrough', 'stream', 'streamer',
  'gta', 'gta 6', 'gta vi', 'gta 5', 'gta v', 'gta rp', 'minecraft', 'bgmi', 'pubg', 'valorant',
  'free fire', 'fortnite', 'elden ring', 'horror game', 'lethal company', 'repo',
  ...CURATED_GAMING_ALIASES,
];

function matchesCuratedHindiPodcastChannel(video = {}) {
  const ch = String(video.channelTitle || '').trim().toLowerCase();
  const hay = ch || String(video.title || '').toLowerCase();
  return CURATED_PODCAST_ALIASES.some((alias) => hay.includes(alias));
}

function matchesCuratedIndianGamingChannel(video = {}) {
  const ch = String(video.channelTitle || '').trim().toLowerCase();
  const hay = ch || String(video.title || '').toLowerCase();
  return CURATED_GAMING_ALIASES.some((alias) => hay.includes(alias));
}

function matchesCuratedStandupOrComedyChannel(video = {}) {
  const ch = String(video.channelTitle || '').trim().toLowerCase();
  const title = String(video.title || '').toLowerCase();
  if (CURATED_STANDUP_ALIASES.some((alias) => (ch || title).includes(alias))) return true;
  return /\b(stand[\s-]?up\s+comedy|indian\s+standup|hindi\s+standup|tanmay\s+bhat|tanmay\s+reacts|carryminati)\b/i.test(`${ch} ${title}`);
}

function isGamingVideo(video = {}) {
  if (matchesCuratedIndianGamingChannel(video)) return true;
  if (String(video.categoryId || '') === '20') return true;
  const hay = `${video.channelTitle || ''} ${video.title || ''}`.toLowerCase();
  return GAMING_KEYWORDS.some((kw) => hay.includes(kw));
}

function isAllowedPodcastOrGamingVideo(video = {}) {
  if (video.niche === 'podcasts') {
    return matchesCuratedHindiPodcastChannel(video);
  }
  if (video.niche === 'gaming') {
    return matchesCuratedIndianGamingChannel(video);
  }
  if (video.niche === 'standup') {
    return matchesCuratedStandupOrComedyChannel(video);
  }
  return (
    matchesCuratedHindiPodcastChannel(video)
    || matchesCuratedIndianGamingChannel(video)
    || matchesCuratedStandupOrComedyChannel(video)
  );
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
      'Nikhil Kamath WTF is podcast full episode',
      'Unfiltered by Samdish full interview',
      'ANI Podcast with Smita Prakash full interview',
      'The Prakhar Gupta Xperience PGX podcast',
      'Shubhankar Mishra Unplugged podcast interview',
    ],
  },
  gaming: {
    label: 'Gaming & Streamers',
    queries: [
      'Techno Gamerz GTA 5 GTA 6 gameplay',
      'Total Gaming BGMI Free Fire gameplay',
      'Mythpat funny gaming gameplay commentary',
      'Live Insaan gaming funny commentary',
      'CarryisLive funny gaming stream highlights',
      'Desi Gamers Free Fire gameplay highlights',
      'Dynamo Gaming BGMI stream gameplay',
      'JONATHAN GAMING BGMI gameplay highlights',
      'BeastBoyShub horror gameplay commentary',
      'MortaL BGMI gaming stream highlights',
      'GamerFleet Minecraft gameplay hindi',
      'sc0ut officialscoutop BGMI stream gameplay',
      'PAYAL GAMING stream highlights gameplay',
    ],
  },
  standup: {
    label: 'Standup & Comedy Reacts',
    queries: [
      'Tanmay Bhat reacts funny meme review',
      'CarryMinati roast comedy video',
      'Zakir Khan stand up comedy hindi',
      'Abhishek Upmanyu stand up comedy',
      'Anubhav Singh Bassi stand up comedy',
      'Samay Raina stand up comedy',
      'Aakash Gupta stand up comedy',
      'Harsh Gujral stand up comedy',
      'Gaurav Kapoor stand up comedy',
      'Rahul Dua stand up comedy',
      'Ravi Gupta stand up comedy',
      'Vipul Goyal stand up comedy',
      'Indian stand up comedy hindi full video',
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
  trending_culture: 'standup',
};

function normalizeNicheWeights(rawWeights) {
  const defaults = { podcasts: 34, gaming: 33, standup: 33 };
  if (!rawWeights || typeof rawWeights !== 'object') return defaults;

  const out = { podcasts: 0, gaming: 0, standup: 0 };
  if (Number.isFinite(Number(rawWeights.podcasts)) && Number(rawWeights.podcasts) > 0) {
    out.podcasts = Number(rawWeights.podcasts);
  }
  if (Number.isFinite(Number(rawWeights.gaming)) && Number(rawWeights.gaming) > 0) {
    out.gaming = Number(rawWeights.gaming);
  }
  if (Number.isFinite(Number(rawWeights.standup)) && Number(rawWeights.standup) > 0) {
    out.standup = Number(rawWeights.standup);
  }

  for (const [oldKey, newKey] of Object.entries(LEGACY_NICHE_MAP)) {
    const val = Number(rawWeights[oldKey]);
    if (Number.isFinite(val) && val > 0 && !(Number(rawWeights[newKey]) > 0)) {
      out[newKey] += val;
    }
  }

  const total = out.podcasts + out.gaming + out.standup;
  if (total <= 0) return defaults;

  // Migrate legacy 2-niche settings (podcasts + gaming only) so standup is explored too
  if (rawWeights.standup === undefined && out.standup === 0) {
    const twoSum = Math.max(1, out.podcasts + out.gaming);
    const podPct = Math.max(15, Math.min(55, Math.round((out.podcasts / twoSum) * 67)));
    const gamPct = Math.max(15, 67 - podPct);
    return { podcasts: podPct, gaming: gamPct, standup: 100 - podPct - gamPct };
  }

  const minFloor = 15;
  const maxCeil = 70;
  let podPct = Math.max(minFloor, Math.min(maxCeil, Math.round((out.podcasts / total) * 100)));
  let gamPct = Math.max(minFloor, Math.min(maxCeil, Math.round((out.gaming / total) * 100)));
  let stdPct = 100 - podPct - gamPct;
  if (stdPct < minFloor) {
    const deficit = minFloor - stdPct;
    if (podPct >= gamPct) podPct -= deficit;
    else gamPct -= deficit;
    stdPct = minFloor;
  }
  return { podcasts: podPct, gaming: gamPct, standup: stdPct };
}

const DEFAULT_ROTATION_START_IST = '2026-12-30';
const ROTATION_ORDER = ['podcasts', 'gaming', 'standup'];

function getIstDateKey(date = new Date()) {
  const istMs = new Date(date).getTime() + (5.5 * 3600 * 1000);
  return new Date(istMs).toISOString().slice(0, 10);
}

function parseIstDayMs(dateKey) {
  const m = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return Date.UTC(2026, 11, 30);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Computes today's active niche under the 3-day rotation + 15-day evaluation schedule:
 *  - Cycle 0 (Days 0-14 from rotationStartedAt): equal 3-day rotation across all 3 niches.
 *  - Cycle 1+ (every 15 days after evaluation): Winner (highest avg views/clip) gets 6 consecutive
 *    days upfront (Days 0-5) + 3 days at Days 12-14 (60%), while the other two niches get 3 days
 *    each (Days 6-8 and Days 9-11 = 20% each).
 */
function getNicheRotationSchedule(settings = {}, nowDate = new Date()) {
  const todayIst = getIstDateKey(nowDate);
  const anchorRaw = settings.rotationStartedAt || DEFAULT_ROTATION_START_IST;
  const anchorIst = /^\d{4}-\d{2}-\d{2}/.test(String(anchorRaw))
    ? String(anchorRaw).slice(0, 10)
    : getIstDateKey(new Date(anchorRaw));

  const daysElapsed = Math.max(0, Math.floor((parseIstDayMs(todayIst) - parseIstDayMs(anchorIst)) / 86400000));
  const cycleIndex = Math.floor(daysElapsed / 15);
  const dayInCycle = daysElapsed % 15;

  const validWinnerOrder = Array.isArray(settings.cycleWinnerOrder)
    && settings.cycleWinnerOrder.length === 3
    && settings.cycleWinnerOrder.every((k) => DEFAULT_NICHES[k])
    ? settings.cycleWinnerOrder
    : null;

  let activeNiche;
  let mode;
  let blockLengthDays;
  let daysIntoBlock;
  let winnerNiche = validWinnerOrder ? validWinnerOrder[0] : null;
  let cycleOrder = validWinnerOrder || ROTATION_ORDER;

  if (cycleIndex >= 1 && validWinnerOrder) {
    mode = 'winner_boosted';
    const [winner, second, third] = validWinnerOrder;
    if (dayInCycle < 6) {
      activeNiche = winner;
      blockLengthDays = 6;
      daysIntoBlock = dayInCycle;
    } else if (dayInCycle < 9) {
      activeNiche = second;
      blockLengthDays = 3;
      daysIntoBlock = dayInCycle - 6;
    } else if (dayInCycle < 12) {
      activeNiche = third;
      blockLengthDays = 3;
      daysIntoBlock = dayInCycle - 9;
    } else {
      activeNiche = winner;
      blockLengthDays = 3;
      daysIntoBlock = dayInCycle - 12;
    }
  } else {
    mode = 'equal_3day';
    winnerNiche = null;
    cycleOrder = ROTATION_ORDER;
    const blockIdx = Math.floor(daysElapsed / 3) % ROTATION_ORDER.length;
    activeNiche = ROTATION_ORDER[blockIdx];
    blockLengthDays = 3;
    daysIntoBlock = daysElapsed % 3;
  }

  return {
    activeNiche,
    mode,
    rotationStartedAt: anchorIst,
    todayIst,
    daysElapsed,
    cycleIndex,
    dayInCycle,
    blockLengthDays,
    daysIntoBlock,
    daysUntilNextSwitch: blockLengthDays - daysIntoBlock,
    daysUntilCycleEval: 15 - dayInCycle,
    winnerNiche,
    cycleOrder,
  };
}

function parseIsoDurationToSec(iso) {
  const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

async function getUserClipSettings(userId) {
  const defaultSchedule = getNicheRotationSchedule({});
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
      rotationStartedAt: DEFAULT_ROTATION_START_IST,
      cycleWinnerOrder: null,
      cycleWinnerNiche: null,
      lastCycleEvaluatedIndex: -1,
      nicheWeights: normalizeNicheWeights(),
      nicheSchedule: defaultSchedule,
    };
  }
  const snap = await db.collection('users').doc(userId).collection('clipSettings').doc('config').get();
  const data = snap.exists ? snap.data() : {};
  const merged = {
    dailyCount: Math.min(10, Math.max(1, Number(data.dailyCount || 6))),
    regionCode: String(data.regionCode || 'IN').toUpperCase(),
    privacyStatus: ['public', 'unlisted', 'private'].includes(data.privacyStatus) ? data.privacyStatus : 'public',
    publishMode: ['scheduled', 'immediate', 'private_draft'].includes(data.publishMode) ? data.publishMode : 'scheduled',
    scheduleStartHourIst: Math.min(22, Math.max(0, Number(data.scheduleStartHourIst ?? 9))),
    scheduleGapHours: Math.min(6, Math.max(1, Number(data.scheduleGapHours ?? 2))),
    useBragOverlay: data.useBragOverlay !== false,
    autoOptimizeNiches: data.autoOptimizeNiches !== false,
    rotationStartedAt: data.rotationStartedAt || DEFAULT_ROTATION_START_IST,
    cycleWinnerOrder: Array.isArray(data.cycleWinnerOrder) ? data.cycleWinnerOrder : null,
    cycleWinnerNiche: data.cycleWinnerNiche || null,
    lastCycleEvaluatedIndex: Number.isFinite(Number(data.lastCycleEvaluatedIndex)) ? Number(data.lastCycleEvaluatedIndex) : -1,
    nicheWeights: normalizeNicheWeights(data.nicheWeights),
    lastAuditReport: data.lastAuditReport || null,
    startedAt: data.startedAt || new Date().toISOString(),
  };
  merged.nicheSchedule = getNicheRotationSchedule(merged);
  return merged;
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
        { role: 'system', content: 'You select the best YouTube videos for short-form clipping. STRICTLY ONLY pick from these 3 curated niches: (1) Hindi Podcasts — ONLY Raj Shamani, Ranveer Allahbadia (BeerBiceps/TRS), Nikhil Kamath (WTF is), Unfiltered by Samdish, ANI Podcast with Smita Prakash, Prakhar Gupta (PGX), Shubhankar Mishra; (2) Indian Gaming Streamers — ONLY Techno Gamerz, Total Gaming, Mythpat, Live Insaan, CarryisLive, Desi Gamers, Dynamo Gaming, JONATHAN GAMING, BeastBoyShub, MortaL, GamerFleet, sc0ut, PAYAL GAMING; (3) Indian Standup Comedians & Comedy Reacts — Tanmay Bhat Reacts, CarryMinati, Zakir Khan, Abhishek Upmanyu, Anubhav Singh Bassi, Samay Raina, Munawar Faruqui, Aakash Gupta, Harsh Gujral, Gaurav Kapoor, Rahul Dua, Ravi Gupta, Vipul Goyal, etc. STRICTLY REJECT foreign/non-Indian videos, movie trailers, music videos, and silent no-commentary clips. Return ONLY valid JSON: {"selectedIndices":[0,1,...]}.' },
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
  const schedule = settings.nicheSchedule || getNicheRotationSchedule(settings);
  const activeNiche = schedule.activeNiche;
  const slots = settings.autoOptimizeNiches !== false
    ? Array.from({ length: count }, () => activeNiche)
    : pickNicheSlots(count, settings.nicheWeights);
  const allNicheKeys = Object.keys(DEFAULT_NICHES);
  const uniqueNiches = [...new Set([activeNiche, ...slots, ...allNicheKeys])];

  const rawPool = [];
  // Keep YouTube Data API quota low (uploads cost 1,600 units each):
  // run 1 targeted API search for today's active niche (100 units), then cover
  // active + backup niches with zero-quota HTML search + ONE 1-unit videos.list batch check.
  const apiSearchNiches = apiKey ? [activeNiche] : [];
  const htmlSearchNiches = uniqueNiches.filter((k) => !apiSearchNiches.includes(k));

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
    const queriesPerNiche = nicheKey === activeNiche ? 4 : 1;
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
    const isCurated = (
      matchesCuratedHindiPodcastChannel(v)
      || matchesCuratedIndianGamingChannel(v)
      || matchesCuratedStandupOrComedyChannel(v)
    );
    const titleKey = normalizeTitleKey(v.title);
    if (titleKey && batchTitleKeys.has(titleKey)) continue;
    batchIds.add(v.videoId);
    if (titleKey) batchTitleKeys.add(titleKey);
    filtered.push({ ...v, matchedCuratedChannel: isCurated });
  }

  filtered.sort((a, b) => Number(b.matchedCuratedChannel) - Number(a.matchedCuratedChannel));

  // Prioritize today's active scheduled niche first so the entire 3-day (or 6-day winner)
  // block produces clips from that niche, keeping other niches only as fallback if short.
  const activePool = filtered.filter((v) => v.niche === activeNiche);
  const backupByNiche = new Map();
  for (const v of filtered) {
    if (v.niche === activeNiche) continue;
    const k = v.niche || 'podcasts';
    if (!backupByNiche.has(k)) backupByNiche.set(k, []);
    backupByNiche.get(k).push(v);
  }
  const backupInterleaved = [];
  const queues = [...backupByNiche.values()];
  let addedAny = true;
  while (addedAny) {
    addedAny = false;
    for (const q of queues) {
      if (q.length > 0) {
        backupInterleaved.push(q.shift());
        addedAny = true;
      }
    }
  }
  const interleaved = [...activePool, ...backupInterleaved];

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

  const activeCandidates = candidates.filter((c) => c.niche === activeNiche);
  const poolForRanking = activeCandidates.length >= count
    ? activeCandidates
    : [...activeCandidates, ...candidates.filter((c) => c.niche !== activeNiche)];
  const selected = await rankCandidatesWithLLM(poolForRanking, count);
  return {
    settings,
    schedule,
    videos: selected,
    totalCandidates: candidates.length,
  };
}

module.exports = {
  DEFAULT_NICHES,
  DEFAULT_ROTATION_START_IST,
  ROTATION_ORDER,
  CURATED_HINDI_PODCAST_CHANNELS,
  CURATED_INDIAN_GAMING_CHANNELS,
  CURATED_STANDUP_COMEDY_CHANNELS,
  LEGACY_NICHE_MAP,
  getIstDateKey,
  getNicheRotationSchedule,
  normalizeNicheWeights,
  matchesCuratedHindiPodcastChannel,
  matchesCuratedIndianGamingChannel,
  matchesCuratedStandupOrComedyChannel,
  isGamingVideo,
  isAllowedPodcastOrGamingVideo,
  getUserClipSettings,
  findDailyTrendingVideos,
};
