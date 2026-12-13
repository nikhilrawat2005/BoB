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
const { DEFAULT_NICHES, LEGACY_NICHE_MAP, normalizeNicheWeights } = require('./youtubeTrendingService');
const { upsertClipJobInSupabase } = require('../config/supabase');

async function fetchVideoStats(accessToken, videoIds) {
  if (!videoIds.length) return {};
  const params = new URLSearchParams({
    part: 'statistics,snippet',
    id: videoIds.join(','),
  });
  const res = await httpFetch(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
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

async function fetchTopComments(accessToken, videoId) {
  try {
    const params = new URLSearchParams({
      part: 'snippet',
      videoId,
      maxResults: '10',
      order: 'relevance',
    });
    const res = await httpFetch(`https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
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
  const accessToken = await youtubeUpload.getValidAccessToken(userId);

  const snap = await db.collection('users').doc(userId).collection('clipJobs')
    .orderBy('startedAt', 'desc')
    .limit(40)
    .get();

  const uploadedJobs = [];
  snap.forEach((doc) => {
    const d = doc.data();
    if (d?.youtubeVideoId) uploadedJobs.push(d);
  });

  if (uploadedJobs.length === 0) {
    return { auditedCount: 0, message: 'No uploaded YouTube Shorts found to audit yet.', nicheScores: {} };
  }

  const videoIds = uploadedJobs.map((j) => j.youtubeVideoId).slice(0, 40);
  const statsMap = await fetchVideoStats(accessToken, videoIds);

  const nicheAgg = {};
  for (const key of Object.keys(DEFAULT_NICHES)) {
    nicheAgg[key] = { count: 0, views: 0, likes: 0, comments: 0, samples: [] };
  }

  for (const job of uploadedJobs) {
    const st = statsMap[job.youtubeVideoId];
    if (!st) continue;
    const rawNiche = job.niche || '';
    const niche = DEFAULT_NICHES[rawNiche]
      ? rawNiche
      : (LEGACY_NICHE_MAP[rawNiche] || 'podcasts_business');
    const topComments = st.comments > 0 ? await fetchTopComments(accessToken, job.youtubeVideoId) : [];

    // Engagement-weighted score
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

    await db.collection('users').doc(userId).collection('clipJobs').doc(job.jobId).set({
      audit: auditObj,
    }, { merge: true });
    await upsertClipJobInSupabase({ ...job, audit: auditObj }).catch(() => {});

    nicheAgg[niche].count += 1;
    nicheAgg[niche].views += st.views;
    nicheAgg[niche].likes += st.likes;
    nicheAgg[niche].comments += st.comments;
    nicheAgg[niche].samples.push({ title: job.clipTitle, ...st, commentsText: topComments.slice(0, 3) });
  }

  // Recompute weights: keep min 8% exploration per niche, allocate rest proportionally to performance
  const settingsRef = db.collection('users').doc(userId).collection('clipSettings').doc('config');
  const settingsSnap = await settingsRef.get();
  const settings = settingsSnap.exists ? settingsSnap.data() : {};

  const nicheScores = {};
  let totalPerf = 0;
  for (const [k, agg] of Object.entries(nicheAgg)) {
    const avgViews = agg.count > 0 ? agg.views / agg.count : 0;
    const avgLikes = agg.count > 0 ? agg.likes / agg.count : 0;
    const avgComments = agg.count > 0 ? agg.comments / agg.count : 0;
    const perf = agg.count > 0 ? Math.max(1, avgViews + avgLikes * 10 + avgComments * 20) : 10;
    nicheScores[k] = { ...agg, perfScore: Number(perf.toFixed(1)) };
    totalPerf += perf;
  }

  let newWeights = {};
  if (settings.autoOptimizeNiches !== false && uploadedJobs.length >= 5) {
    // 30% equal exploration + 70% performance exploitation
    const nicheKeys = Object.keys(nicheScores);
    const baseExplore = Math.floor(30 / nicheKeys.length);
    for (const k of nicheKeys) {
      const exploit = Math.round((nicheScores[k].perfScore / Math.max(1, totalPerf)) * 70);
      newWeights[k] = baseExplore + exploit;
    }
  } else {
    newWeights = normalizeNicheWeights(settings.nicheWeights);
  }

  // Generate short human-readable insight via LLM
  let aiInsight = 'Collecting initial audience metrics across niches.';
  try {
    const resp = await llmService.callLLM({
      role: 'research',
      messages: [
        { role: 'system', content: 'Summarize YouTube Shorts public response across niches in 2-3 concise bullet points. Recommend which niche and hook style is performing best.' },
        { role: 'user', content: JSON.stringify(nicheScores) },
      ],
      max_tokens: 250,
    });
    aiInsight = typeof resp === 'string' ? resp : (resp?.text || resp?.content || aiInsight);
  } catch {}

  const report = {
    auditedCount: uploadedJobs.length,
    nicheScores,
    nicheWeights: newWeights,
    aiInsight,
    auditedAt: new Date().toISOString(),
  };

  await settingsRef.set({
    nicheWeights: newWeights,
    lastAuditReport: report,
    updatedAt: new Date().toISOString(),
  }, { merge: true });

  return report;
}

module.exports = {
  auditRecentUploads,
};
