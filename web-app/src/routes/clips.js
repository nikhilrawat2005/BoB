const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const clipService = require('../services/clipService');
const youtubeTrending = require('../services/youtubeTrendingService');
const youtubeUpload = require('../services/youtubeUploadService');
const youtubeAudit = require('../services/youtubeAuditService');
const studioService = require('../services/studioService');

const ALLOWED_WORKER_SECRETS = [
  process.env.CLIP_WORKER_SECRET,
  process.env.BRAG_WORKER_SECRET,
  process.env.TESTER_WORKER_SECRET,
]
  .map((s) => String(s || '').trim())
  .filter(Boolean);

const DEFAULT_WORKSPACE_USER_ID =
  process.env.PRIMARY_USER_ID || process.env.SHARED_ADMIN_ID || 'nikhil_master_workspace';

function isValidSecret(allowedSecrets, incoming) {
  const token = String(incoming || '').trim();
  if (!token || !allowedSecrets.length) return false;
  const tokenDigest = crypto.createHash('sha256').update(token).digest();
  let matched = false;
  for (const secret of allowedSecrets) {
    const secretDigest = crypto.createHash('sha256').update(secret).digest();
    if (crypto.timingSafeEqual(tokenDigest, secretDigest)) {
      matched = true;
    }
  }
  return matched;
}

function requireCronOrAuth(req, res, next) {
  const cronSecret = String(process.env.CRON_SECRET || '').trim();
  const authHeader = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (cronSecret) {
    if (isValidSecret([cronSecret], authHeader)) return next();
    return res.status(401).json({ error: 'Unauthorized cron trigger' });
  }
  return requireAuth(req, res, next);
}

function getRequestBaseUrl(req) {
  if (process.env.PUBLIC_BOB_BASE_URL) {
    return process.env.PUBLIC_BOB_BASE_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

// Worker webhook (x-worker-secret)
router.post('/webhook', async (req, res) => {
  try {
    if (ALLOWED_WORKER_SECRETS.length === 0) {
      return res.status(503).json({ error: 'Worker webhook secret not configured' });
    }
    if (!isValidSecret(ALLOWED_WORKER_SECRETS, req.headers['x-worker-secret'])) {
      return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
    }
    const result = await clipService.handleWorkerWebhook(req.body, getRequestBaseUrl(req));
    if (req.body?.userId) studioService.invalidateOverviewCache(req.body.userId);
    res.json(result || { ok: true });
  } catch (err) {
    console.error('[clipsWebhook] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Cron endpoint for daily 5–8 video discovery & clipping
router.post('/cron-daily', requireCronOrAuth, async (req, res) => {
  try {
    const userId = req.body?.userId || req.userId || DEFAULT_WORKSPACE_USER_ID;
    const result = await clipService.runDailyDiscoveryAndClip(userId, getRequestBaseUrl(req));
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cron endpoint for 4x/day YouTube public response audit (views, likes, comments, niche weights)
router.post('/cron-audit', requireCronOrAuth, async (req, res) => {
  try {
    const userId = req.body?.userId || req.userId || DEFAULT_WORKSPACE_USER_ID;
    const report = await youtubeAudit.auditRecentUploads(userId);
    studioService.invalidateOverviewCache(userId);
    res.json({ ok: true, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/youtube/status', requireAuth, async (req, res) => {
  try {
    const status = await youtubeUpload.getConnectionStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings & Niche Weights
router.get('/settings', requireAuth, async (req, res) => {
  try {
    const settings = await youtubeTrending.getUserClipSettings(req.userId);
    res.json({ ok: true, settings, niches: youtubeTrending.DEFAULT_NICHES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/settings', requireAuth, async (req, res) => {
  try {
    const settings = await clipService.saveUserClipSettings(req.userId, req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Run Public Response Audit manually
router.post('/audit', requireAuth, async (req, res) => {
  try {
    const report = await youtubeAudit.auditRecentUploads(req.userId);
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, report });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Run Daily Discovery + Clipping manually from Automate HQ
router.post('/daily-run', requireAuth, async (req, res) => {
  try {
    const result = await clipService.runDailyDiscoveryAndClip(req.userId, getRequestBaseUrl(req), req.body || {});
    res.status(202).json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Manual single YouTube URL clip
router.post('/', requireAuth, async (req, res) => {
  try {
    const job = await clipService.startClipJob(req.userId, req.body || {}, getRequestBaseUrl(req));
    res.status(202).json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// List clip jobs
router.get('/', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const jobs = await clipService.listClipJobs(req.userId, limit);
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk-delete all failed/error clip jobs
router.post('/cleanup-errors', requireAuth, async (req, res) => {
  try {
    const result = await clipService.deleteErrorClipJobs(req.userId);
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clean up rendered video files from storage for already-uploaded clips
router.post('/cleanup-uploaded', requireAuth, async (req, res) => {
  try {
    const result = await clipService.cleanupUploadedClipAssets(req.userId);
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk-upgrade title, caption & hashtags on all un-uploaded ready/queued clips
router.post('/refresh-ready-seo', requireAuth, async (req, res) => {
  try {
    const result = await clipService.refreshAllReadyClipsSeo(req.userId, req.body || {});
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get single clip job
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const job = await clipService.getClipJob(req.userId, req.params.id);
    if (!job) return res.status(404).json({ error: 'Clip job not found' });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a single clip job
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const result = await clipService.deleteClipJob(req.userId, req.params.id);
    if (!result.deleted) return res.status(404).json({ error: result.reason || 'Clip job not found' });
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Publish a single rendered clip immediately
router.post('/:id/upload', requireAuth, async (req, res) => {
  try {
    const job = await clipService.uploadClipJob(req.userId, req.params.id);
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, job });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Refresh clip title, caption, and hashtags from live online YouTube search queries
router.post('/:id/refresh-seo', requireAuth, async (req, res) => {
  try {
    const job = await clipService.refreshClipSeo(req.userId, req.params.id);
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, job });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Retry a failed or completed clip job
router.post('/:id/retry', requireAuth, async (req, res) => {
  try {
    const job = await clipService.retryClipJob(req.userId, req.params.id, getRequestBaseUrl(req));
    studioService.invalidateOverviewCache(req.userId);
    res.json({ ok: true, job });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
