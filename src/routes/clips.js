const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const clipService = require('../services/clipService');
const youtubeTrending = require('../services/youtubeTrendingService');
const youtubeUpload = require('../services/youtubeUploadService');
const youtubeAudit = require('../services/youtubeAuditService');

const ALLOWED_WORKER_SECRETS = [
  process.env.CLIP_WORKER_SECRET,
  process.env.BRAG_WORKER_SECRET,
  process.env.TESTER_WORKER_SECRET,
]
  .map((s) => String(s || '').trim())
  .filter(Boolean);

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
    if (ALLOWED_WORKER_SECRETS.length > 0) {
      const incoming = String(req.headers['x-worker-secret'] || '').trim();
      if (!incoming || !ALLOWED_WORKER_SECRETS.includes(incoming)) {
        return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
      }
    }
    const result = await clipService.handleWorkerWebhook(req.body);
    res.json(result || { ok: true });
  } catch (err) {
    console.error('[clipsWebhook] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Cron endpoint for daily 5–8 video discovery & clipping
router.post('/cron-daily', async (req, res) => {
  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const authHeader = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (cronSecret && authHeader !== cronSecret) {
      return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    const userId = req.body?.userId || process.env.PRIMARY_USER_ID || '';
    if (!userId) return res.status(400).json({ error: 'PRIMARY_USER_ID or userId required for cron' });
    const result = await clipService.runDailyDiscoveryAndClip(userId, getRequestBaseUrl(req));
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// YouTube OAuth routes
router.get('/youtube/auth', requireAuth, (req, res) => {
  try {
    const url = youtubeUpload.getAuthUrl(req.userId, getRequestBaseUrl(req));
    res.json({ ok: true, authUrl: url });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/youtube/callback', async (req, res) => {
  try {
    const { code, state, error } = req.query;
    if (error) return res.status(400).send(`YouTube OAuth Error: ${error}`);
    const info = await youtubeUpload.handleOAuthCallback(String(code), String(state), getRequestBaseUrl(req));
    res.send(`<html><body style="font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;">
      <div style="text-align:center;padding:24px;border:1px solid #334155;border-radius:12px;">
        <h2>✅ YouTube Channel Connected</h2>
        <p>Connected: <strong>${info.channelTitle}</strong></p>
        <p>You can close this window and return to Bob Automate HQ.</p>
      </div>
    </body></html>`);
  } catch (err) {
    res.status(400).send(`OAuth Callback Failed: ${err.message}`);
  }
});

router.get('/youtube/status', requireAuth, async (req, res) => {
  try {
    const status = await youtubeUpload.getConnectionStatus(req.userId);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/youtube/disconnect', requireAuth, async (req, res) => {
  try {
    await youtubeUpload.disconnectChannel(req.userId);
    res.json({ ok: true });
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
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
    const jobs = await clipService.listClipJobs(req.userId, limit);
    res.json({ jobs });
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

module.exports = router;
