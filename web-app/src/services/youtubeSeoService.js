/**
 * Live YouTube Search & Hashtag Intelligence Service
 * --------------------------------------------------
 * Replaces hallucinated LLM hashtags with real online viewer search data:
 *  1. Live YouTube India Autocomplete (suggestqueries.google.com, ds=yt, gl=IN)
 *  2. Top Viral Competitor Shorts Mining (titles + hashtags used on high-view Shorts)
 *  3. Source Creator Metadata Tags (snippet.tags)
 *  4. Channel Audit Feedback (top-performing tags from your own Shorts analytics)
 */

const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');

const AUTOCOMPLETE_URL = 'https://suggestqueries.google.com/complete/search';

const CURATED_NICHE_HASHTAGS = {
  podcasts: ['#Shorts', '#YouTubeShorts', '#HindiPodcast', '#PodcastClips', '#PodcastIndia', '#ViralShorts', '#Trending'],
  gaming: ['#Shorts', '#YouTubeShorts', '#GTA6', '#GamingIndia', '#IndianGaming', '#ViralShorts', '#Gameplay'],
  standup: ['#Shorts', '#YouTubeShorts', '#StandUpComedy', '#IndianStandUp', '#ComedyShorts', '#TanmayBhat', '#ViralShorts'],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'your', 'about',
  'full', 'episode', 'podcast', 'official', 'video', 'part', 'new', 'best',
  'latest', 'hindi', 'english', 'live', 'highlights', 'clip', 'clips', 'watch',
  'how', 'what', 'why', 'when', 'who', 'you', 'are', 'was', 'were', 'has', 'have',
  'feat', 'ft', 'ep', 'by', 'in', 'on', 'of', 'to', 'is', 'a', 'an', 'vs',
]);

function normalizeHashtag(raw) {
  const clean = String(raw || '').replace(/^#+/, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
  if (!clean || clean.length < 2 || clean.length > 36) return null;
  // Preserve popular uppercase/camel forms cleanly
  if (/^shorts$/i.test(clean)) return '#Shorts';
  if (/^youtubeshorts$/i.test(clean)) return '#YouTubeShorts';
  if (/^viralshorts$/i.test(clean)) return '#ViralShorts';
  if (/^gta6$/i.test(clean)) return '#GTA6';
  if (/^gtavi$/i.test(clean)) return '#GTA6';
  if (/^gta5$/i.test(clean) || /^gtav$/i.test(clean)) return '#GTA5';
  if (/^bgmi$/i.test(clean)) return '#BGMI';
  if (/^hindipodcast$/i.test(clean)) return '#HindiPodcast';
  if (/^podcastclips$/i.test(clean)) return '#PodcastClips';
  return `#${clean}`;
}

function phraseToHashtag(phrase) {
  const words = String(phrase || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  if (words.length === 0) return null;
  const joined = words
    .map((w) => (/^(gta6|gta|vi|bgmi|trs|pgx|ani)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
  return normalizeHashtag(joined);
}

/**
 * Extracts 2-3 clean YouTube search seed queries directly from a video's title/channel.
 */
function extractSearchSeeds({ sourceTitle = '', channelTitle = '', niche = 'general' } = {}) {
  const cleanTitle = String(sourceTitle || '')
    .replace(/\|.*$/, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/#\S+/g, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleanTitle
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));

  const seeds = [];
  const cleanChannel = String(channelTitle || '').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const isGaming = String(niche || '').toLowerCase().includes('gaming') || /\b(gta|minecraft|bgmi|valorant|free fire|gaming)\b/i.test(cleanTitle);

  if (words.length >= 2) {
    seeds.push(words.slice(0, 4).join(' '));
  } else if (cleanTitle) {
    seeds.push(cleanTitle.split(/\s+/).slice(0, 4).join(' '));
  }

  if (cleanChannel && words.length > 0) {
    const chSeed = `${cleanChannel.split(/\s+/).slice(0, 3).join(' ')} ${words.slice(0, 2).join(' ')}`.trim();
    if (!seeds.some((s) => s.toLowerCase() === chSeed.toLowerCase())) {
      seeds.push(chSeed);
    }
  }

  if (isGaming) {
    if (/\bgta\b/i.test(`${cleanTitle} ${cleanChannel}`)) {
      seeds.push('gta 6 gameplay hindi');
    } else if (words.length > 0) {
      seeds.push(`${words.slice(0, 2).join(' ')} shorts`);
    }
  } else if (words.length > 0) {
    seeds.push(`${words.slice(0, 2).join(' ')} podcast`);
  }

  return [...new Set(seeds.map((s) => s.trim()).filter((s) => s.length >= 3))].slice(0, 3);
}

async function fetchYouTubeAutocomplete(query, { gl = 'IN', hl = 'en', timeoutMs = 3500 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    client: 'firefox',
    ds: 'yt',
    gl,
    hl,
    q,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await httpFetch(`${AUTOCOMPLETE_URL}?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.[1]) ? data[1] : [];
    return list
      .map((s) => String(s || '').trim())
      .filter((s) => s.length >= 3 && s.length <= 90);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function extractHashtagsFromText(text) {
  const out = [];
  const matches = String(text || '').matchAll(/#([a-zA-Z0-9_]{2,36})/g);
  for (const m of matches) {
    const norm = normalizeHashtag(m[1]);
    if (norm) out.push(norm);
  }
  return out;
}

/**
 * Scrapes top-performing Shorts for a topic sorted by view count (`sp=CAMSAhAB`)
 * so we capture real hooks and hashtags actively driving views right now.
 */
async function fetchCompetitorShortsInsights(query, { timeoutMs = 4500 } = {}) {
  const q = String(query || '').trim();
  if (!q) return { hooks: [], hashtags: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${q} #shorts`)}&sp=CAMSAhAB`;
    const res = await httpFetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'hi-IN,hi;q=0.9,en-IN;q=0.8,en;q=0.7',
      },
    });
    if (!res.ok) return { hooks: [], hashtags: [] };
    const html = await res.text();

    const hooks = [];
    const seenHooks = new Set();
    const tagCounts = new Map();

    // Extract title runs from ytInitialData JSON snippets
    const titleMatches = [...html.matchAll(/"title":\{"runs":\[\{"text":"([^"]{6,120})"\}/g)];
    for (const m of titleMatches) {
      const title = m[1].replace(/\\u0026/g, '&').replace(/\\"/g, '"').trim();
      if (!title || seenHooks.has(title.toLowerCase())) continue;
      seenHooks.add(title.toLowerCase());
      hooks.push(title);
      for (const tag of extractHashtagsFromText(title)) {
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
      if (hooks.length >= 14) break;
    }

    // Also inspect hashtag references anywhere in snippets
    for (const tag of extractHashtagsFromText(html.slice(0, 220000))) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }

    const hashtags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag)
      .slice(0, 12);

    return { hooks: hooks.slice(0, 8), hashtags };
  } catch {
    return { hooks: [], hashtags: [] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds verified search queries, viral competitor hooks, and ranked real hashtags
 * for a specific YouTube video clip. Bounded by timeout so serverless routes stay fast.
 */
async function buildVideoSeoContext({
  sourceTitle = '',
  channelTitle = '',
  niche = 'general',
  sourceTags = [],
  learnedWinningTags = [],
  timeoutMs = 6000,
} = {}) {
  const seeds = extractSearchSeeds({ sourceTitle, channelTitle, niche });
  const isGaming = String(niche || '').toLowerCase().includes('gaming')
    || /\b(gta|minecraft|bgmi|valorant|free fire|gaming)\b/i.test(`${sourceTitle} ${channelTitle}`);
  const isStandup = /standup|comedy/i.test(String(niche || ''))
    || /\b(stand[\s-]?up|comedy|tanmay bhat|carryminati|zakir khan|bassi|upmanyu|samay raina)\b/i.test(`${sourceTitle} ${channelTitle}`);

  const isGtaVideo = /\bgta\b/i.test(`${sourceTitle} ${channelTitle}`);
  const primarySeed = seeds[0] || (isGaming ? 'gta 6 gameplay hindi' : (isStandup ? 'indian standup comedy' : 'hindi podcast'));
  const seedTokens = String(seeds[0] || '').split(/\s+/).filter(Boolean);
  let rawTagToken = seedTokens.find((w) => w.length >= 4) || seedTokens.slice(0, 2).join('');
  if (rawTagToken.length < 3) rawTagToken = isGaming ? 'gaming' : (isStandup ? 'standupcomedy' : 'hindipodcast');
  const tagSeed = isGtaVideo ? '#gta6' : `#${rawTagToken.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

  let acLists = [];
  let tagAc = [];
  let competitor = { hooks: [], hashtags: [] };

  try {
    await Promise.race([
      (async () => {
        const [ac0, ac1, acTag, comp] = await Promise.all([
          fetchYouTubeAutocomplete(seeds[0] || primarySeed),
          seeds[1] ? fetchYouTubeAutocomplete(seeds[1]) : Promise.resolve([]),
          fetchYouTubeAutocomplete(tagSeed),
          fetchCompetitorShortsInsights(primarySeed),
        ]);
        acLists = [...ac0, ...ac1];
        tagAc = acTag;
        competitor = comp;
      })(),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch (_) {}

  const sourcesUsed = [];
  const searchQueries = [];
  const seenQ = new Set();
  for (const q of [...acLists, ...seeds]) {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenQ.has(key)) continue;
    seenQ.add(key);
    searchQueries.push(clean);
    if (searchQueries.length >= 10) break;
  }
  if (acLists.length > 0 || tagAc.length > 0) sourcesUsed.push('youtube_autocomplete');
  if (competitor.hooks.length > 0 || competitor.hashtags.length > 0) sourcesUsed.push('competitor_shorts');
  if (Array.isArray(sourceTags) && sourceTags.length > 0) sourcesUsed.push('source_tags');
  if (Array.isArray(learnedWinningTags) && learnedWinningTags.length > 0) sourcesUsed.push('audit_winners');

  // Score candidate hashtags from real sources (never invent fake LLM words)
  const scoredTags = new Map(); // lower -> { tag, score }
  const bump = (raw, pts) => {
    const norm = normalizeHashtag(raw);
    if (!norm) return;
    const lower = norm.toLowerCase();
    const cur = scoredTags.get(lower);
    if (cur) {
      cur.score += pts;
    } else {
      scoredTags.set(lower, { tag: norm, score: pts });
    }
  };

  // 1. Always keep foundational Shorts discovery tags
  bump('#Shorts', 100);
  bump('#YouTubeShorts', 75);

  // 2. Active #GTA6 trend priority for gaming / GTA content (user-requested)
  if (isGaming) {
    bump('#GTA6', 92);
    if (/\bgta\b/i.test(`${sourceTitle} ${channelTitle}`)) {
      bump('#GTAVI', 60);
      bump('#GTA6Gameplay', 52);
    }
  }

  // 3. Channel's own audit-proven winning hashtags
  for (const wt of (learnedWinningTags || []).slice(0, 8)) {
    const tagStr = typeof wt === 'string' ? wt : wt?.tag;
    bump(tagStr, 65);
  }

  // 4. Viral competitor Shorts hashtags
  competitor.hashtags.forEach((tag, idx) => {
    bump(tag, Math.max(25, 58 - idx * 4));
  });

  // 5. Real YouTube #hashtag autocomplete & top search query tags
  for (const t of tagAc.slice(0, 4)) {
    if (t.startsWith('#')) bump(t, 44);
  }
  for (const q of searchQueries.slice(0, 3)) {
    bump(phraseToHashtag(q), 38);
  }

  // 6. Source creator's original YouTube snippet.tags
  for (const st of (sourceTags || []).slice(0, 10)) {
    bump(phraseToHashtag(st) || st, 32);
  }

  // 7. Curated fallback tags for the niche
  const fallbackNicheTags = isGaming
    ? CURATED_NICHE_HASHTAGS.gaming
    : (isStandup ? CURATED_NICHE_HASHTAGS.standup : CURATED_NICHE_HASHTAGS.podcasts);
  fallbackNicheTags.forEach((t, idx) => bump(t, 42 - idx * 2));

  const verifiedHashtags = [...scoredTags.values()]
    .sort((a, b) => b.score - a.score)
    .map((x) => x.tag)
    .slice(0, 12);

  return {
    seeds,
    searchQueries,
    competitorHooks: competitor.hooks,
    verifiedHashtags,
    sourcesUsed,
  };
}

/**
 * Ensures final hashtags ONLY contain verified online/curated hashtags (no random LLM inventions).
 */
function mergeGroundedHashtags(llmTags = [], verifiedPool = [], niche = 'general', limit = 7) {
  const isGaming = String(niche || '').toLowerCase().includes('gaming');
  const isStandup = /standup|comedy/i.test(String(niche || ''));
  const nicheDefaults = isGaming
    ? CURATED_NICHE_HASHTAGS.gaming
    : (isStandup ? CURATED_NICHE_HASHTAGS.standup : CURATED_NICHE_HASHTAGS.podcasts);
  const allowedMap = new Map();
  for (const t of (verifiedPool || [])) {
    const norm = normalizeHashtag(t);
    if (norm) allowedMap.set(norm.toLowerCase(), norm);
  }
  for (const t of nicheDefaults) {
    const norm = normalizeHashtag(t);
    if (norm && !allowedMap.has(norm.toLowerCase())) allowedMap.set(norm.toLowerCase(), norm);
  }

  const result = [];
  const seen = new Set();
  const pushTag = (raw) => {
    const norm = normalizeHashtag(raw);
    if (!norm) return;
    const lower = norm.toLowerCase();
    if (seen.has(lower)) return;
    if (!allowedMap.has(lower)) return;
    seen.add(lower);
    result.push(allowedMap.get(lower));
  };

  // Always include #Shorts and #GTA6 (when gaming) near the front
  pushTag('#Shorts');
  if (isGaming && allowedMap.has('#gta6')) pushTag('#GTA6');

  // Keep LLM selections ONLY if they exist in the verified pool
  if (Array.isArray(llmTags)) {
    for (const raw of llmTags) pushTag(raw);
  }

  // Fill remaining slots with top-ranked verified online hashtags
  for (const tag of allowedMap.values()) {
    if (result.length >= limit) break;
    pushTag(tag);
  }

  return result.slice(0, limit);
}

module.exports = {
  extractSearchSeeds,
  fetchYouTubeAutocomplete,
  fetchCompetitorShortsInsights,
  buildVideoSeoContext,
  mergeGroundedHashtags,
  normalizeHashtag,
};
