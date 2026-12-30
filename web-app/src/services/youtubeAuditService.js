/**
 * YouTube Public Response Audit & Auto-Niche Optimization Service
 * ---------------------------------------------------------------
 * Pulls live metrics (views, likes, comments, average view duration) for
 * uploaded Shorts, runs an AI audience-response audit, and shifts niche
 * weights after the exploration period so daily batches focus on winners.
 */

const httpFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : require('node-fetch');
const { db } = require('../config/firebase');
const llmService = require('./llmService');
const youtubeUpload = require('./youtubeUploadService');
const {
  DEFAULT_NICHES,
  DEFAULT_ROTATION_START_IST,
  LEGACY_NICHE_MAP,
  ROTATION_ORDER,
  getNicheRotationSchedule,
  normalizeNicheWeights,
} = require('./youtubeTrendingService');
const { upsertClipJobInSupabase } = require('../config/supabase');

async function fetchVideoStats(auth, videoIds) {
  if (!videoIds.length) return {};
  const params = new URLSearchParams({
    part: 'statistics,snippet',
    id: videoIds.join(','),
  });
  const headers = {};
  if (auth.accessToken) {
    headers.Authorization = `Bearer ${auth.accessToken}`;
  } else if (auth.apiKey) {
    params.set('key', auth.apiKey);
  } else {
    return {};
  }
  const res = await httpFetch(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`, {
    headers,
  });
  if (!res.ok) return {};
  const json = await res.json();
  const map = {};
  for (const item of json.items || []) {
    map[item.id] = {
      views: Number(item.statistics?.viewCount || 0),
      likes: Number(item.statistics?.likeCount || 0),
      comments: Number(item.statistics?.commentCount || 0),
    };
  }
  return map;
}

async function fetchTopComments(auth, videoId) {
  try {
    const params = new URLSearchParams({
      part: 'snippet',
      videoId,
      maxResults: '10',
      order: 'relevance',
    });
    const headers = {};
    if (auth.accessToken) {
      headers.Authorization = `Bearer ${auth.accessToken}`;
    } else if (auth.apiKey) {
      params.set('key', auth.apiKey);
    } else {
      return [];
    }
    const res = await httpFetch(`https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`, {
      headers,
    });
    if (!res.ok) return [];
    const json = await res.json();
    return (json.items || [])
      .map((t) => t.snippet?.topLevelComment?.snippet?.textDisplay || '')
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Audits uploaded clips and optimizes nicheWeights based on public performance.
 */
async function auditRecentUploads(userId) {
  if (!db || !userId) throw new Error('Database not initialized');
  const accessToken = await youtubeUpload.getValidAccessToken().catch(() => null);
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim() || null;
  if (!accessToken && !apiKey) {
    return {
      auditedCount: 0,
      skipped: true,
      message: 'Skipped audit: neither a valid YouTube OAuth token nor YOUTUBE_API_KEY is configured.',
      nicheScores: {},
    };
  }
  const auth = { accessToken, apiKey };

  const snap = await db.collection('users').doc(userId).collection('clipJobs')
    .orderBy('startedAt', 'desc')
    .limit(80)
    .get();

  const nowMs = Date.now();
  const uploadedJobs = [];
  snap.forEach((doc) => {
    const d = doc.data();
    if (!d?.youtubeVideoId) return;
    // Skip pre-scheduled Shorts that have not gone public yet (0 views by design)
    if (d.scheduledPublishAt && new Date(d.scheduledPublishAt).getTime() > nowMs) return;
    uploadedJobs.push(d);
  });

  if (uploadedJobs.length === 0) {
    return { auditedCount: 0, message: 'No uploaded YouTube Shorts found to audit yet.', nicheScores: {} };
  }

  const videoIds = uploadedJobs.map((j) => j.youtubeVideoId).slice(0, 50);
  const statsMap = await fetchVideoStats(auth, videoIds);

  const nicheAgg = {};
  for (const key of Object.keys(DEFAULT_NICHES)) {
    nicheAgg[key] = { count: 0, views: 0, likes: 0, comments: 0, samples: [] };
  }
  const tagStats = new Map();

  const auditDeadlineMs = Date.now() + 30000;
  const auditable = uploadedJobs.filter((job) => Boolean(statsMap[job.youtubeVideoId]));
  let auditedCount = 0;

  // Process comments & persistence in bounded batches of 5 to stay well within serverless budgets
  const BATCH_SIZE = 5;
  for (let i = 0; i < auditable.length; i += BATCH_SIZE) {
    const chunk = auditable.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      chunk.map(async (job) => {
        const st = statsMap[job.youtubeVideoId];
        const rawNiche = job.niche || '';
        const niche = DEFAULT_NICHES[rawNiche]
          ? rawNiche
          : (LEGACY_NICHE_MAP[rawNiche] || (/gaming/i.test(rawNiche) ? 'gaming' : (/standup|comedy|react/i.test(rawNiche) ? 'standup' : 'podcasts')));
        const canFetchComments = st.comments > 0 && Date.now() < auditDeadlineMs - 4000;
        const topComments = canFetchComments ? await fetchTopComments(auth, job.youtubeVideoId) : [];

        const engRate = st.views > 0 ? ((st.likes + st.comments * 3) / st.views) * 100 : 0;
        const score = Number((Math.log10(st.views + 1) * 25 + engRate * 5).toFixed(1));
        const summary = `${st.views} views · ${st.likes} likes · ${st.comments} comments (score ${score})`;

        const auditObj = {
          score,
          views: st.views,
          likes: st.likes,
          comments: st.comments,
          topComments: topComments.slice(0, 5),
          summary,
          auditedAt: new Date().toISOString(),
        };

        await Promise.all([
          db.collection('users').doc(userId).collection('clipJobs').doc(job.jobId).set({
            audit: auditObj,
          }, { merge: true }),
          upsertClipJobInSupabase({ ...job, audit: auditObj }).catch(() => {}),
        ]);

        return { job, st, niche, topComments };
      })
    );

    for (const { job, st, niche, topComments } of results) {
      auditedCount += 1;
      nicheAgg[niche].count += 1;
      nicheAgg[niche].views += st.views;
      nicheAgg[niche].likes += st.likes;
      nicheAgg[niche].comments += st.comments;
      nicheAgg[niche].samples.push({ title: job.clipTitle, ...st, commentsText: topComments.slice(0, 3) });

      for (const rawTag of (Array.isArray(job.hashtags) ? job.hashtags : [])) {
        const tag = String(rawTag || '').trim();
        if (!tag || !tag.startsWith('#')) continue;
        const key = tag.toLowerCase();
        const cur = tagStats.get(key) || { tag, count: 0, views: 0, likes: 0, comments: 0 };
        cur.count += 1;
        cur.views += st.views;
        cur.likes += st.likes;
        cur.comments += st.comments;
        tagStats.set(key, cur);
      }
    }
  }

  const winningHashtags = [...tagStats.values()]
    .map((t) => ({
      tag: t.tag,
      count: t.count,
      avgViews: Math.round(t.views / Math.max(1, t.count)),
      score: Math.round((t.views + t.likes * 10 + t.comments * 20) / Math.max(1, t.count)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  const settingsRef = db.collection('users').doc(userId).collection('clipSettings').doc('config');
  const settingsSnap = await settingsRef.get();
  const settings = settingsSnap.exists ? settingsSnap.data() : {};
  const rotationAnchor = settings.rotationStartedAt || DEFAULT_ROTATION_START_IST;
  const schedule = getNicheRotationSchedule({ ...settings, rotationStartedAt: rotationAnchor });
  const anchorMs = new Date(`${schedule.rotationStartedAt}T00:00:00+05:30`).getTime();
  const prevCycleStartMs = schedule.cycleIndex >= 1
    ? anchorMs + (schedule.cycleIndex - 1) * 15 * 86400000
    : anchorMs;
  const prevCycleEndMs = schedule.cycleIndex >= 1
    ? anchorMs + schedule.cycleIndex * 15 * 86400000
    : Date.now();

  const cycleAgg = {};
  for (const key of Object.keys(DEFAULT_NICHES)) {
    cycleAgg[key] = { count: 0, views: 0, likes: 0, comments: 0 };
  }
  for (const job of auditable) {
    const uploadedMs = new Date(job.uploadedAt || job.startedAt || 0).getTime();
    if (!Number.isFinite(uploadedMs) || uploadedMs < prevCycleStartMs || uploadedMs >= prevCycleEndMs) continue;
    const rawNiche = job.niche || '';
    const niche = DEFAULT_NICHES[rawNiche]
      ? rawNiche
      : (LEGACY_NICHE_MAP[rawNiche] || (/gaming/i.test(rawNiche) ? 'gaming' : (/standup|comedy|react/i.test(rawNiche) ? 'standup' : 'podcasts')));
    const st = statsMap[job.youtubeVideoId];
    if (!st) continue;
    cycleAgg[niche].count += 1;
    cycleAgg[niche].views += st.views;
    cycleAgg[niche].likes += st.likes;
    cycleAgg[niche].comments += st.comments;
  }

  const nicheScores = {};
  for (const [k, agg] of Object.entries(nicheAgg)) {
    const avgViews = agg.count > 0 ? agg.views / agg.count : 0;
    const avgLikes = agg.count > 0 ? agg.likes / agg.count : 0;
    const avgComments = agg.count > 0 ? agg.comments / agg.count : 0;
    const cAgg = cycleAgg[k] || { count: 0, views: 0 };
    const cycleAvgViews = cAgg.count > 0 ? cAgg.views / cAgg.count : avgViews;
    const perf = agg.count > 0 ? 10 + avgViews + avgLikes * 10 + avgComments * 20 : 10;
    nicheScores[k] = {
      ...agg,
      avgViews: Number(avgViews.toFixed(1)),
      cycleCount: cAgg.count,
      cycleViews: cAgg.views,
      cycleAvgViews: Number(cycleAvgViews.toFixed(1)),
      perfScore: Number(perf.toFixed(1)),
    };
  }

  const totalMetricActivity = Object.values(nicheAgg).reduce((s, a) => s + a.views + a.likes + a.comments, 0);
  const lastEvaluatedIdx = Number.isFinite(Number(settings.lastCycleEvaluatedIndex))
    ? Number(settings.lastCycleEvaluatedIndex)
    : -1;

  let newWeights = { podcasts: 34, gaming: 33, standup: 33 };
  let nextWinnerOrder = Array.isArray(settings.cycleWinnerOrder) ? settings.cycleWinnerOrder : null;
  let nextWinnerNiche = settings.cycleWinnerNiche || null;
  let nextEvaluatedIdx = lastEvaluatedIdx;
  let lastCycleEvaluatedAt = settings.lastCycleEvaluatedAt || null;

  if (settings.autoOptimizeNiches !== false && schedule.cycleIndex >= 1) {
    if (schedule.cycleIndex > lastEvaluatedIdx || !nextWinnerOrder) {
      // Every 15 days: rank niches strictly by Average Views per Clip (tie-break by engagement score)
      const ranked = [...ROTATION_ORDER].sort((a, b) => {
        const avB = nicheScores[b]?.cycleAvgViews ?? nicheScores[b]?.avgViews ?? 0;
        const avA = nicheScores[a]?.cycleAvgViews ?? nicheScores[a]?.avgViews ?? 0;
        if (avB !== avA) return avB - avA;
        return (nicheScores[b]?.perfScore || 0) - (nicheScores[a]?.perfScore || 0);
      });
      nextWinnerOrder = ranked;
      nextWinnerNiche = ranked[0];
      nextEvaluatedIdx = schedule.cycleIndex;
      lastCycleEvaluatedAt = new Date().toISOString();
    }
    // 15-day winner schedule: Winner = 6d upfront + 3d = 9d (60%), 2nd = 3d (20%), 3rd = 3d (20%)
    newWeights = {
      [nextWinnerOrder[0]]: 60,
      [nextWinnerOrder[1]]: 20,
      [nextWinnerOrder[2]]: 20,
    };
  } else {
    // First 15 days (Cycle 0): equal 3-day rotation across all 3 niches
    newWeights = { podcasts: 34, gaming: 33, standup: 33 };
  }

  // Generate short human-readable insight via LLM only when there is engagement to analyze
  let aiInsight = totalMetricActivity > 0
    ? `Avg views/clip — Podcasts: ${nicheScores.podcasts?.avgViews || 0} (${nicheAgg.podcasts?.count || 0} clips) · Gaming: ${nicheScores.gaming?.avgViews || 0} (${nicheAgg.gaming?.count || 0} clips) · Standup: ${nicheScores.standup?.avgViews || 0} (${nicheAgg.standup?.count || 0} clips).`
    : 'Collecting initial audience metrics across Podcasts, Gaming & Standup (3-day rotation).';
  if (totalMetricActivity > 0) {
    try {
      const resp = await llmService.callLLM({
        role: 'research',
        messages: [
          { role: 'system', content: 'Summarize YouTube Shorts public response across Podcasts, Gaming, and Standup Comedy using avg views per clip in 2 concise plain-text bullet points (no JSON, no markdown code blocks). Mention the current 15-day leader.' },
          { role: 'user', content: JSON.stringify({ nicheScores, schedule: { mode: schedule.mode, activeNiche: schedule.activeNiche, daysUntilCycleEval: schedule.daysUntilCycleEval, winnerNiche: nextWinnerNiche } }) },
        ],
        max_tokens: 250,
      });
      let rawInsight = typeof resp === 'string' ? resp : (resp?.text || resp?.content || aiInsight);
      if (typeof rawInsight === 'string' && rawInsight.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(rawInsight);
          const bullets = Array.isArray(parsed.summary) ? parsed.summary.join(' ') : '';
          rawInsight = [bullets, parsed.recommendation].filter(Boolean).join(' ') || rawInsight;
        } catch {}
      }
      aiInsight = rawInsight;
    } catch {}
  }

  const report = {
    auditedCount,
    nicheScores,
    nicheWeights: newWeights,
    winningHashtags,
    aiInsight,
    cycleIndex: schedule.cycleIndex,
    cycleWinnerNiche: nextWinnerNiche,
    cycleWinnerOrder: nextWinnerOrder,
    auditedAt: new Date().toISOString(),
  };

  await settingsRef.set({
    rotationStartedAt: schedule.rotationStartedAt,
    nicheWeights: newWeights,
    cycleWinnerOrder: nextWinnerOrder,
    cycleWinnerNiche: nextWinnerNiche,
    lastCycleEvaluatedIndex: nextEvaluatedIdx,
    lastCycleEvaluatedAt,
    lastAuditReport: report,
    updatedAt: new Date().toISOString(),
  }, { merge: true });

  return report;
}

module.exports = {
  auditRecentUploads,
};
