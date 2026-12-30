/**
 * Live YouTube Search, Entity & Hashtag Intelligence Service
 * ----------------------------------------------------------
 * Builds grounded, high-CTR YouTube Shorts SEO metadata from:
 *  1. Curated Creator & Game/Topic Entity Profiles (Podcasts, Gaming, Standup)
 *  2. Live YouTube India Autocomplete (gl=IN, hl=en & hl=hi)
 *  3. Top Viral Competitor Shorts Mining (titles + hashtags sorted by views)
 *  4. Source Creator Metadata Tags (snippet.tags)
 *  5. Channel Audit Feedback (winning tags from your own Shorts analytics)
 *
 * Outputs BOTH:
 *  - `verifiedHashtags` (5-7 clean #hashtags for the visible description)
 *  - `seoTags` (15-20 high-intent keyword phrases up to 440 chars for YouTube snippet.tags)
 */

const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');

const AUTOCOMPLETE_URL = 'https://suggestqueries.google.com/complete/search';

const CURATED_NICHE_HASHTAGS = {
  podcasts: ['#Shorts', '#YouTubeShorts', '#HindiPodcast', '#PodcastClips', '#PodcastIndia', '#ViralShorts', '#Trending'],
  gaming: ['#Shorts', '#YouTubeShorts', '#GamingIndia', '#IndianGaming', '#Gameplay', '#ViralShorts', '#Trending'],
  standup: ['#Shorts', '#YouTubeShorts', '#StandUpComedy', '#IndianStandUp', '#ComedyShorts', '#FunnyShorts', '#ViralShorts'],
};

const CREATOR_SEO_PROFILES = [
  // Podcasts (7 curated)
  { match: ['raj shamani', 'figuring out', 'rajshamani'], canonical: 'Raj Shamani', hashtags: ['#RajShamani', '#FiguringOut', '#HindiPodcast'], queries: ['raj shamani podcast', 'figuring out clips'] },
  { match: ['ranveer allahbadia', 'beerbiceps', 'the ranveer show', 'trs'], canonical: 'Ranveer Allahbadia', hashtags: ['#RanveerAllahbadia', '#BeerBiceps', '#TheRanveerShow'], queries: ['ranveer allahbadia podcast', 'trs clips'] },
  { match: ['nikhil kamath', 'wtf is'], canonical: 'Nikhil Kamath', hashtags: ['#NikhilKamath', '#WTFIs', '#PodcastIndia'], queries: ['nikhil kamath podcast', 'wtf is nikhil kamath'] },
  { match: ['samdish', 'unfiltered by samdish'], canonical: 'Unfiltered by Samdish', hashtags: ['#UnfilteredBySamdish', '#Samdish', '#HindiPodcast'], queries: ['unfiltered by samdish', 'samdish interview'] },
  { match: ['smita prakash', 'ani podcast'], canonical: 'ANI Podcast with Smita Prakash', hashtags: ['#ANIPodcast', '#SmitaPrakash', '#HindiPodcast'], queries: ['ani podcast smita prakash', 'ani podcast clips'] },
  { match: ['prakhar gupta', 'prakhar ke pravachan', 'xperience', 'pgx'], canonical: 'Prakhar Gupta', hashtags: ['#PrakharGupta', '#PGX', '#HindiPodcast'], queries: ['prakhar gupta podcast', 'the prakhar gupta xperience'] },
  { match: ['shubhankar mishra', 'unplugged'], canonical: 'Shubhankar Mishra', hashtags: ['#ShubhankarMishra', '#Unplugged', '#HindiPodcast'], queries: ['shubhankar mishra podcast', 'shubhankar mishra unplugged'] },

  // Gaming (13 curated + NotGamerFleet)
  { match: ['techno gamerz', 'ujjwal'], canonical: 'Techno Gamerz', hashtags: ['#TechnoGamerz', '#Ujjwal', '#IndianGaming'], queries: ['techno gamerz gameplay', 'techno gamerz shorts'] },
  { match: ['total gaming', 'ajjubhai'], canonical: 'Total Gaming', hashtags: ['#TotalGaming', '#AjjuBhai', '#FreeFireIndia'], queries: ['total gaming gameplay', 'ajjubhai shorts'] },
  { match: ['mythpat'], canonical: 'Mythpat', hashtags: ['#Mythpat', '#IndianGaming', '#GamingShorts'], queries: ['mythpat funny gameplay', 'mythpat shorts'] },
  { match: ['live insaan', 'triggered insaan'], canonical: 'Live Insaan', hashtags: ['#LiveInsaan', '#TriggeredInsaan', '#IndianGaming'], queries: ['live insaan gameplay', 'live insaan funny'] },
  { match: ['carryislive'], canonical: 'CarryisLive', hashtags: ['#CarryisLive', '#CarryMinati', '#IndianGaming'], queries: ['carryislive stream', 'carryislive funny'] },
  { match: ['desi gamers', 'amitbhai'], canonical: 'Desi Gamers', hashtags: ['#DesiGamers', '#AmitBhai', '#FreeFireIndia'], queries: ['desi gamers gameplay', 'amitbhai shorts'] },
  { match: ['dynamo gaming'], canonical: 'Dynamo Gaming', hashtags: ['#DynamoGaming', '#BGMI', '#IndianGaming'], queries: ['dynamo gaming bgmi', 'dynamo gaming shorts'] },
  { match: ['jonathan gaming'], canonical: 'JONATHAN GAMING', hashtags: ['#JonathanGaming', '#BGMI', '#BGMIShorts'], queries: ['jonathan gaming bgmi', 'jonathan gaming clutch'] },
  { match: ['beastboyshub', 'bbs'], canonical: 'BeastBoyShub', hashtags: ['#BeastBoyShub', '#BBS', '#IndianGaming'], queries: ['beastboyshub gameplay', 'beastboyshub funny'] },
  { match: ['mortal', 'mortalyt'], canonical: 'MortaL', hashtags: ['#MortaL', '#SoulMortal', '#BGMI'], queries: ['mortal bgmi', 'mortal stream highlights'] },
  { match: ['notgamerfleet', 'gamerfleet', 'anshu bisht'], canonical: 'GamerFleet', hashtags: ['#GamerFleet', '#AnshuBisht', '#IndianGaming'], queries: ['gamerfleet minecraft', 'gamerfleet shorts'] },
  { match: ['sc0ut', 'scoutop', 'officialscoutop'], canonical: 'sc0ut', hashtags: ['#ScoutOP', '#BGMI', '#IndianGaming'], queries: ['scout bgmi stream', 'scoutop shorts'] },
  { match: ['payal gaming'], canonical: 'PAYAL GAMING', hashtags: ['#PayalGaming', '#BGMI', '#IndianGaming'], queries: ['payal gaming stream', 'payal gaming shorts'] },

  // Standup & Comedy Reacts
  { match: ['tanmay bhat', 'tanmay reacts'], canonical: 'Tanmay Bhat', hashtags: ['#TanmayBhat', '#TanmayReacts', '#ComedyShorts'], queries: ['tanmay bhat reacts', 'tanmay bhat funny'] },
  { match: ['carryminati', 'carry minati'], canonical: 'CarryMinati', hashtags: ['#CarryMinati', '#CarryMinatiRoast', '#ComedyShorts'], queries: ['carryminati roast', 'carryminati funny'] },
  { match: ['zakir khan'], canonical: 'Zakir Khan', hashtags: ['#ZakirKhan', '#StandUpComedy', '#HindiComedy'], queries: ['zakir khan standup', 'zakir khan comedy shorts'] },
  { match: ['abhishek upmanyu'], canonical: 'Abhishek Upmanyu', hashtags: ['#AbhishekUpmanyu', '#StandUpComedy', '#IndianStandUp'], queries: ['abhishek upmanyu standup', 'abhishek upmanyu comedy'] },
  { match: ['anubhav singh bassi', 'bassi'], canonical: 'Anubhav Singh Bassi', hashtags: ['#Bassi', '#AnubhavSinghBassi', '#StandUpComedy'], queries: ['anubhav singh bassi standup', 'bassi comedy shorts'] },
  { match: ['samay raina'], canonical: 'Samay Raina', hashtags: ['#SamayRaina', '#StandUpComedy', '#ComedyShorts'], queries: ['samay raina comedy', 'samay raina shorts'] },
  { match: ['munawar faruqui'], canonical: 'Munawar Faruqui', hashtags: ['#MunawarFaruqui', '#StandUpComedy', '#HindiComedy'], queries: ['munawar faruqui standup', 'munawar faruqui shorts'] },
  { match: ['aakash gupta'], canonical: 'Aakash Gupta', hashtags: ['#AakashGupta', '#StandUpComedy', '#IndianStandUp'], queries: ['aakash gupta standup', 'aakash gupta comedy'] },
  { match: ['harsh gujral'], canonical: 'Harsh Gujral', hashtags: ['#HarshGujral', '#StandUpComedy', '#CrowdWork'], queries: ['harsh gujral standup', 'harsh gujral crowd work'] },
  { match: ['gaurav kapoor'], canonical: 'Gaurav Kapoor', hashtags: ['#GauravKapoor', '#StandUpComedy', '#HindiComedy'], queries: ['gaurav kapoor standup', 'gaurav kapoor comedy'] },
  { match: ['rahul dua'], canonical: 'Rahul Dua', hashtags: ['#RahulDua', '#StandUpComedy', '#IndianStandUp'], queries: ['rahul dua standup'] },
  { match: ['ravi gupta'], canonical: 'Ravi Gupta', hashtags: ['#RaviGupta', '#StandUpComedy', '#HindiComedy'], queries: ['ravi gupta standup'] },
  { match: ['vipul goyal'], canonical: 'Vipul Goyal', hashtags: ['#VipulGoyal', '#StandUpComedy', '#IndianStandUp'], queries: ['vipul goyal standup'] },
];

const GAME_TOPIC_RULES = [
  { regex: /\bgta\s*(6|vi)\b/i, hashtags: ['#GTA6', '#GTAVI', '#GTA6Gameplay'], query: 'gta 6 gameplay hindi' },
  { regex: /\b(gta\s*(5|v)|gta\s*rp|grand theft auto)\b/i, hashtags: ['#GTA5', '#GTARP', '#GTAGameplay'], query: 'gta 5 gameplay hindi' },
  { regex: /\b(minecraft|lilyville|smp|survival)\b/i, hashtags: ['#Minecraft', '#MinecraftHindi', '#MinecraftShorts'], query: 'minecraft hindi gameplay' },
  { regex: /\b(bgmi|battlegrounds|pubg)\b/i, hashtags: ['#BGMI', '#BGMIShorts', '#BGMIIndia'], query: 'bgmi gameplay shorts' },
  { regex: /\b(free\s*fire|ff)\b/i, hashtags: ['#FreeFire', '#FreeFireIndia', '#FreeFireShorts'], query: 'free fire gameplay shorts' },
  { regex: /\b(valorant|valo)\b/i, hashtags: ['#Valorant', '#ValorantIndia', '#ValorantClips'], query: 'valorant india clips' },
  { regex: /\b(horror|granny|scary|ghost|zoonomaly)\b/i, hashtags: ['#HorrorGame', '#FunnyGaming', '#GamingShorts'], query: 'horror game funny reaction hindi' },
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'your', 'about',
  'full', 'episode', 'podcast', 'official', 'video', 'part', 'new', 'best',
  'latest', 'hindi', 'english', 'live', 'highlights', 'clip', 'clips', 'watch',
  'how', 'what', 'why', 'when', 'who', 'you', 'are', 'was', 'were', 'has', 'have',
  'feat', 'ft', 'ep', 'by', 'in', 'on', 'of', 'to', 'is', 'a', 'an', 'vs', 'day',
]);

function normalizeHashtag(raw) {
  const clean = String(raw || '').replace(/^#+/, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
  if (!clean || clean.length < 2 || clean.length > 36) return null;
  if (/^shorts$/i.test(clean)) return '#Shorts';
  if (/^youtubeshorts$/i.test(clean)) return '#YouTubeShorts';
  if (/^viralshorts$/i.test(clean)) return '#ViralShorts';
  if (/^gta6$/i.test(clean) || /^gtavi$/i.test(clean)) return '#GTA6';
  if (/^gta5$/i.test(clean) || /^gtav$/i.test(clean)) return '#GTA5';
  if (/^gtarp$/i.test(clean)) return '#GTARP';
  if (/^bgmi$/i.test(clean)) return '#BGMI';
  if (/^minecraft$/i.test(clean)) return '#Minecraft';
  if (/^freefire$/i.test(clean)) return '#FreeFire';
  if (/^valorant$/i.test(clean)) return '#Valorant';
  if (/^hindipodcast$/i.test(clean)) return '#HindiPodcast';
  if (/^podcastclips$/i.test(clean)) return '#PodcastClips';
  if (/^standupcomedy$/i.test(clean)) return '#StandUpComedy';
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
    .map((w) => (/^(gta6|gta|vi|bgmi|trs|pgx|ani|bbs|smp)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
  return normalizeHashtag(joined);
}

function detectCreatorProfile(channelTitle = '', sourceTitle = '') {
  const hay = `${channelTitle} ${sourceTitle}`.toLowerCase();
  return CREATOR_SEO_PROFILES.find((p) => p.match.some((alias) => hay.includes(alias))) || null;
}

function detectGameTopics(sourceTitle = '', channelTitle = '') {
  const hay = `${sourceTitle} ${channelTitle}`;
  return GAME_TOPIC_RULES.filter((rule) => rule.regex.test(hay));
}

function classifyNicheKey(niche = 'general', sourceTitle = '', channelTitle = '') {
  const raw = String(niche || '').toLowerCase();
  if (raw.includes('gaming')) return 'gaming';
  if (/standup|comedy|react/i.test(raw)) return 'standup';
  if (raw.includes('podcast')) return 'podcasts';
  const hay = `${sourceTitle} ${channelTitle}`.toLowerCase();
  if (detectGameTopics(sourceTitle, channelTitle).length > 0 || /\b(gaming|gamer|gameplay|minecraft|bgmi|free fire|valorant)\b/i.test(hay)) {
    return 'gaming';
  }
  if (/\b(stand[\s-]?up|comedy|tanmay|carryminati|zakir|bassi|upmanyu|samay raina)\b/i.test(hay)) {
    return 'standup';
  }
  return 'podcasts';
}

/**
 * Extracts 3-4 clean YouTube search seed queries from title, channel entity, and detected game/topic.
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
  const creator = detectCreatorProfile(channelTitle, sourceTitle);
  const gameTopics = detectGameTopics(sourceTitle, channelTitle);
  const nicheKey = classifyNicheKey(niche, sourceTitle, channelTitle);
  const cleanChannel = String(channelTitle || '').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();

  if (words.length >= 2) {
    seeds.push(words.slice(0, 4).join(' '));
  } else if (cleanTitle) {
    seeds.push(cleanTitle.split(/\s+/).slice(0, 4).join(' '));
  }

  if (creator) {
    for (const q of creator.queries) seeds.push(q);
    if (words.length > 0) seeds.push(`${creator.canonical} ${words.slice(0, 2).join(' ')}`);
  } else if (cleanChannel && words.length > 0) {
    seeds.push(`${cleanChannel.split(/\s+/).slice(0, 3).join(' ')} ${words.slice(0, 2).join(' ')}`);
  }

  if (nicheKey === 'gaming') {
    for (const g of gameTopics) seeds.push(g.query);
    if (gameTopics.length === 0 && words.length > 0) {
      seeds.push(`${words.slice(0, 2).join(' ')} gameplay hindi`);
    }
  } else if (nicheKey === 'standup') {
    if (words.length > 0) seeds.push(`${words.slice(0, 2).join(' ')} comedy shorts`);
  } else if (words.length > 0) {
    seeds.push(`${words.slice(0, 2).join(' ')} podcast hindi`);
  }

  return [...new Set(seeds.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length >= 3))].slice(0, 4);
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
 * Builds rich backend YouTube `snippet.tags` (keyword phrases + entities, <= 440 chars)
 * separate from description #hashtags so YouTube Search indexes full viewer queries.
 */
function buildBackendSeoTags({
  searchQueries = [],
  verifiedHashtags = [],
  sourceTags = [],
  learnedWinningTags = [],
  creator = null,
  gameTopics = [],
  nicheKey = 'podcasts',
} = {}) {
  const candidates = [];
  const pushPhrase = (raw) => {
    const clean = String(raw || '')
      .replace(/^#+/, '')
      .replace(/[^\w\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length >= 2 && clean.length <= 45) candidates.push(clean);
  };

  pushPhrase('Shorts');
  pushPhrase('YouTube Shorts');
  if (creator) {
    pushPhrase(creator.canonical);
    creator.queries.forEach(pushPhrase);
    creator.hashtags.forEach(pushPhrase);
  }
  for (const g of gameTopics) {
    pushPhrase(g.query);
    g.hashtags.forEach(pushPhrase);
  }
  for (const q of searchQueries.slice(0, 8)) pushPhrase(q);
  for (const wt of (learnedWinningTags || []).slice(0, 6)) {
    pushPhrase(typeof wt === 'string' ? wt : wt?.tag);
  }
  for (const st of (sourceTags || []).slice(0, 8)) pushPhrase(st);
  for (const ht of verifiedHashtags) pushPhrase(ht);

  if (nicheKey === 'gaming') {
    pushPhrase('indian gaming');
    pushPhrase('gaming shorts hindi');
  } else if (nicheKey === 'standup') {
    pushPhrase('indian standup comedy');
    pushPhrase('hindi comedy shorts');
  } else {
    pushPhrase('hindi podcast');
    pushPhrase('hindi podcast clips');
  }

  const result = [];
  const seen = new Set();
  let charBudget = 0;
  for (const tag of candidates) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    if (charBudget + tag.length + 2 > 440 || result.length >= 22) break;
    seen.add(key);
    result.push(tag);
    charBudget += tag.length + 2;
  }
  return result;
}

/**
 * Builds verified search queries, viral competitor hooks, ranked hashtags, and backend seoTags.
 */
async function buildVideoSeoContext({
  sourceTitle = '',
  channelTitle = '',
  niche = 'general',
  sourceTags = [],
  learnedWinningTags = [],
  timeoutMs = 6000,
} = {}) {
  const creator = detectCreatorProfile(channelTitle, sourceTitle);
  const gameTopics = detectGameTopics(sourceTitle, channelTitle);
  const nicheKey = classifyNicheKey(niche, sourceTitle, channelTitle);
  const seeds = extractSearchSeeds({ sourceTitle, channelTitle, niche: nicheKey });

  const primarySeed = seeds[0] || (nicheKey === 'gaming' ? 'indian gaming gameplay hindi' : (nicheKey === 'standup' ? 'indian standup comedy' : 'hindi podcast'));
  const seedTokens = String(seeds[0] || '').split(/\s+/).filter(Boolean);
  let rawTagToken = seedTokens.find((w) => w.length >= 4) || seedTokens.slice(0, 2).join('');
  if (rawTagToken.length < 3) rawTagToken = nicheKey === 'gaming' ? 'gamingindia' : (nicheKey === 'standup' ? 'standupcomedy' : 'hindipodcast');
  const tagSeed = creator?.hashtags?.[0]?.toLowerCase()
    || gameTopics[0]?.hashtags?.[0]?.toLowerCase()
    || `#${rawTagToken.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

  let acLists = [];
  let tagAc = [];
  let competitor = { hooks: [], hashtags: [] };

  try {
    await Promise.race([
      (async () => {
        const [ac0, ac1, acHi, acTag, comp] = await Promise.all([
          fetchYouTubeAutocomplete(seeds[0] || primarySeed, { gl: 'IN', hl: 'en' }),
          seeds[1] ? fetchYouTubeAutocomplete(seeds[1], { gl: 'IN', hl: 'en' }) : Promise.resolve([]),
          fetchYouTubeAutocomplete(creator?.queries?.[0] || primarySeed, { gl: 'IN', hl: 'hi' }),
          fetchYouTubeAutocomplete(tagSeed, { gl: 'IN', hl: 'en' }),
          fetchCompetitorShortsInsights(creator?.queries?.[0] || primarySeed),
        ]);
        acLists = [...ac0, ...acHi, ...ac1];
        tagAc = acTag;
        competitor = comp;
      })(),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch (_) {}

  const sourcesUsed = [];
  if (creator) sourcesUsed.push('creator_entity');
  if (gameTopics.length > 0) sourcesUsed.push('topic_detector');

  const searchQueries = [];
  const seenQ = new Set();
  for (const q of [...acLists, ...seeds]) {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenQ.has(key)) continue;
    seenQ.add(key);
    searchQueries.push(clean);
    if (searchQueries.length >= 12) break;
  }
  if (acLists.length > 0 || tagAc.length > 0) sourcesUsed.push('youtube_autocomplete');
  if (competitor.hooks.length > 0 || competitor.hashtags.length > 0) sourcesUsed.push('competitor_shorts');
  if (Array.isArray(sourceTags) && sourceTags.length > 0) sourcesUsed.push('source_tags');
  if (Array.isArray(learnedWinningTags) && learnedWinningTags.length > 0) sourcesUsed.push('audit_winners');

  const scoredTags = new Map();
  const bump = (raw, pts) => {
    const norm = normalizeHashtag(raw);
    if (!norm) return;
    const lower = norm.toLowerCase();
    const cur = scoredTags.get(lower);
    if (cur) cur.score += pts;
    else scoredTags.set(lower, { tag: norm, score: pts });
  };

  // 1. Foundational Shorts discovery
  bump('#Shorts', 100);
  bump('#YouTubeShorts', 72);

  // 2. Curated creator entity hashtags (high search intent)
  if (creator) {
    creator.hashtags.forEach((tag, idx) => bump(tag, 94 - idx * 6));
  }

  // 3. Exact detected game/topic hashtags (e.g. #Minecraft for Minecraft, #GTA6 only for GTA)
  for (const g of gameTopics) {
    g.hashtags.forEach((tag, idx) => bump(tag, 88 - idx * 6));
  }

  // 4. Channel's own audit-proven winning hashtags
  for (const wt of (learnedWinningTags || []).slice(0, 8)) {
    const tagStr = typeof wt === 'string' ? wt : wt?.tag;
    bump(tagStr, 65);
  }

  // 5. Viral competitor Shorts hashtags (exclude #GTA6 unless video is actually GTA)
  const isGtaVideo = gameTopics.some((g) => g.hashtags.includes('#GTA6') || g.hashtags.includes('#GTA5'));
  competitor.hashtags.forEach((tag, idx) => {
    if (!isGtaVideo && /^#gta/i.test(tag)) return;
    bump(tag, Math.max(25, 58 - idx * 4));
  });

  // 6. Real YouTube #hashtag autocomplete & top search query tags
  for (const t of tagAc.slice(0, 4)) {
    if (t.startsWith('#')) bump(t, 44);
  }
  for (const q of searchQueries.slice(0, 3)) {
    bump(phraseToHashtag(q), 38);
  }

  // 7. Source creator's original YouTube snippet.tags
  for (const st of (sourceTags || []).slice(0, 10)) {
    bump(phraseToHashtag(st) || st, 32);
  }

  // 8. Curated fallback tags for the niche
  const fallbackNicheTags = CURATED_NICHE_HASHTAGS[nicheKey] || CURATED_NICHE_HASHTAGS.podcasts;
  fallbackNicheTags.forEach((t, idx) => bump(t, 42 - idx * 2));

  const verifiedHashtags = [...scoredTags.values()]
    .sort((a, b) => b.score - a.score)
    .map((x) => x.tag)
    .slice(0, 12);

  const seoTags = buildBackendSeoTags({
    searchQueries,
    verifiedHashtags,
    sourceTags,
    learnedWinningTags,
    creator,
    gameTopics,
    nicheKey,
  });

  const requiredTagHint = creator?.hashtags?.[0]
    || gameTopics[0]?.hashtags?.[0]
    || (nicheKey === 'gaming' ? '#GamingIndia' : (nicheKey === 'standup' ? '#StandUpComedy' : '#HindiPodcast'));

  return {
    nicheKey,
    creatorName: creator?.canonical || channelTitle || '',
    seeds,
    searchQueries,
    competitorHooks: competitor.hooks,
    verifiedHashtags,
    seoTags,
    requiredTagHint,
    sourcesUsed,
  };
}

/**
 * Ensures final hashtags ONLY contain verified online/curated hashtags (no random LLM inventions).
 */
function mergeGroundedHashtags(llmTags = [], verifiedPool = [], niche = 'general', limit = 7, requiredHint = '') {
  const nicheKey = classifyNicheKey(niche);
  const nicheDefaults = CURATED_NICHE_HASHTAGS[nicheKey] || CURATED_NICHE_HASHTAGS.podcasts;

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

  pushTag('#Shorts');
  if (requiredHint) pushTag(requiredHint);

  if (Array.isArray(llmTags)) {
    for (const raw of llmTags) pushTag(raw);
  }

  for (const tag of allowedMap.values()) {
    if (result.length >= limit) break;
    pushTag(tag);
  }

  return result.slice(0, limit);
}

/**
 * Cleans and optimizes a YouTube Shorts title for mobile feed CTR (<= 88 chars,
 * no Devanagari, no duplicate #Shorts).
 */
function optimizeShortsTitle(rawTitle = '', channelTitle = '') {
  let clean = String(rawTitle || '')
    .replace(/[\r\n<>]+/g, ' ')
    .replace(/#shorts\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    clean = channelTitle ? `${channelTitle} Viral Moment` : 'Must Watch Viral Clip';
  }
  if (clean.length > 88) {
    clean = clean.slice(0, 88).replace(/\s+\S*$/, '').trim();
  }
  return clean;
}

/**
 * Builds a clean, policy-compliant, high-retention Shorts description with credit + hashtags.
 */
function buildYoutubeDescription({ caption = '', hashtags = [], channelTitle = '', sourceUrl = '' } = {}) {
  const cleanCaption = String(caption || '').replace(/[<>]/g, '').trim();
  const tagsList = (Array.isArray(hashtags) ? hashtags : [])
    .map((t) => normalizeHashtag(t))
    .filter(Boolean)
    .slice(0, 7);
  if (!tagsList.some((t) => t.toLowerCase() === '#shorts')) tagsList.unshift('#Shorts');

  const lines = [];
  if (cleanCaption) lines.push(cleanCaption);
  const creditParts = [];
  if (channelTitle) creditParts.push(`Credit: ${String(channelTitle).trim()}`);
  if (sourceUrl) creditParts.push(`Full Video: ${String(sourceUrl).trim()}`);
  if (creditParts.length > 0) lines.push(creditParts.join(' | '));
  if (tagsList.length > 0) lines.push(tagsList.join(' '));

  return lines.join('\n\n').slice(0, 4900);
}

module.exports = {
  CREATOR_SEO_PROFILES,
  GAME_TOPIC_RULES,
  classifyNicheKey,
  detectCreatorProfile,
  detectGameTopics,
  extractSearchSeeds,
  fetchYouTubeAutocomplete,
  fetchCompetitorShortsInsights,
  buildBackendSeoTags,
  buildVideoSeoContext,
  mergeGroundedHashtags,
  optimizeShortsTitle,
  buildYoutubeDescription,
  normalizeHashtag,
};
