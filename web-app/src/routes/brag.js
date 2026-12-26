const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const bragService = require('../services/bragService');

const ALLOWED_WORKER_SECRETS = [
  process.env.BRAG_WORKER_SECRET,
  process.env.TESTER_WORKER_SECRET,
]
  .map((s) => String(s || '').trim())
  .filter(Boolean);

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

function getRequestBaseUrl(req) {
  if (process.env.PUBLIC_BOB_BASE_URL) {
    return process.env.PUBLIC_BOB_BASE_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

/**
 * POST /api/brag/webhook
 * Worker callback endpoint (authenticated via x-worker-secret header).
 */
router.post('/webhook', async (req, res) => {
  try {
    if (ALLOWED_WORKER_SECRETS.length === 0) {
      return res.status(503).json({ error: 'Worker webhook secret not configured' });
    }
    if (!isValidSecret(ALLOWED_WORKER_SECRETS, req.headers['x-worker-secret'])) {
      return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
    }
    const result = await bragService.handleWorkerWebhook(req.body);
    res.json(result || { ok: true });
  } catch (err) {
    console.error('[bragWebhook] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/brag/master-prompt — Convert a rough user description into a structured Director Brief
router.post('/master-prompt', requireAuth, async (req, res) => {
  try {
    const { description, customPrompt, url, siteMeta, tone, customTone, format, durationSec } = req.body || {};
    const result = await bragService.masterBragPrompt({
      userDescription: description || customPrompt || '',
      url: url || '',
      siteMeta: siteMeta || {},
      tone: tone || 'cinematic',
      customTone: customTone || '',
      format: format || 'landscape',
      durationSec: Number(durationSec || 20),
    });
    const briefText = typeof result === 'string' ? result : (result?.prompt || result?.brief || '');
    res.json({ ok: true, brief: briefText, prompt: briefText, meta: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/brag — Start a new /brag launch video generation job
router.post('/', requireAuth, async (req, res) => {
  try {
    const baseUrl = getRequestBaseUrl(req);
    const job = await bragService.startBragJob(req.userId, req.body || {}, baseUrl);
    res.status(202).json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/brag — List user's generated launch video jobs
router.get('/', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const jobs = await bragService.listBragJobs(req.userId, limit);
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/brag/:id — Get live job status and outputs
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const job = await bragService.getBragJob(req.userId, req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Brag job not found' });
    }
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/brag/:id/rerun — Re-run an existing job
router.post('/:id/rerun', requireAuth, async (req, res) => {
  try {
    const existing = await bragService.getBragJob(req.userId, req.params.id);
    if (!existing || !existing.url) {
      return res.status(404).json({ error: 'Original job not found' });
    }
    const baseUrl = getRequestBaseUrl(req);
    const nextJob = await bragService.startBragJob(
      req.userId,
      {
        url: existing.url,
        tone: req.body?.tone || existing.tone,
        customTone: req.body?.customTone ?? existing.customTone,
        customPrompt: req.body?.customPrompt ?? existing.customPrompt,
        format: req.body?.format || existing.format,
        width: req.body?.width ?? existing.width,
        height: req.body?.height ?? existing.height,
        duration: req.body?.duration || existing.durationSec,
        noMusic: req.body?.noMusic ?? existing.noMusic,
        noSfx: req.body?.noSfx ?? existing.noSfx,
      },
      baseUrl
    );
    res.status(202).json(nextJob);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/brag/:id — Delete job record (and Supabase Storage assets if configured)
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    await bragService.deleteBragJob(req.userId, req.params.id);
    res.json({ success: true, message: 'Brag video deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
