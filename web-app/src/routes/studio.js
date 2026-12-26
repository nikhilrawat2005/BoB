const express = require('express');
const crypto = require('crypto');
const { requireAuth } = require('../middleware/auth');
const studioService = require('../services/studioService');

const router = express.Router();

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
  const provided = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (cronSecret) {
    if (isValidSecret([cronSecret], provided)) return next();
    return res.status(401).json({ error: 'Unauthorized cron trigger' });
  }
  return requireAuth(req, res, next);
}

function getRequestBaseUrl(req) {
  if (process.env.PUBLIC_BOB_BASE_URL) {
    return process.env.PUBLIC_BOB_BASE_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

function fail(res, err, status = 500) {
  console.error('[studio]', err);
  return res.status(status).json({ error: err.message || 'Studio request failed' });
}

// Cron entry point. This is intentionally before requireAuth so a scheduler can
// call it with the shared CRON_SECRET. It ticks every enabled studio loop.
async function handleCronTick(req, res) {
  try {
    const userId = req.body?.userId || req.query?.userId || '';
    if (userId) {
      const result = await studioService.runLoopTick(userId, getRequestBaseUrl(req));
      return res.json({ ok: true, results: [result] });
    }
    const results = await studioService.runLoopTickForAll(getRequestBaseUrl(req));
    return res.json({ ok: true, results });
  } catch (err) {
    return fail(res, err);
  }
}

router.post('/cron-tick', requireCronOrAuth, handleCronTick);
router.get('/cron-tick', requireCronOrAuth, handleCronTick);

router.use(requireAuth);

router.get('/overview', async (req, res) => {
  try {
    const overview = await studioService.getOverview(req.userId);
    return res.json(overview);
  } catch (err) {
    return fail(res, err);
  }
});

router.get('/settings', async (req, res) => {
  try {
    const settings = await studioService.getStudioSettings(req.userId);
    return res.json({ settings });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/settings', async (req, res) => {
  try {
    const settings = await studioService.saveStudioSettings(req.userId, req.body || {});
    return res.json({ ok: true, settings });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/collect', async (req, res) => {
  try {
    const result = await studioService.collectVideos(req.userId, {
      settings: await studioService.getStudioSettings(req.userId),
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/generate-clips', async (req, res) => {
  try {
    const limit = req.body?.limit != null ? Number(req.body.limit) : 2;
    const result = await studioService.generateClips(
      req.userId,
      getRequestBaseUrl(req),
      { limit }
    );
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/upload-next', async (req, res) => {
  try {
    const result = await studioService.uploadNext(req.userId, getRequestBaseUrl(req), { manual: true });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/loop/start', async (req, res) => {
  try {
    const result = await studioService.startLoop(req.userId, getRequestBaseUrl(req));
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/loop/pause', async (req, res) => {
  try {
    const loop = await studioService.pauseLoop(req.userId);
    return res.json({ ok: true, loop });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/loop/resume', async (req, res) => {
  try {
    const result = await studioService.startLoop(req.userId, getRequestBaseUrl(req));
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/cookies-refreshed', async (req, res) => {
  try {
    const result = await studioService.markCookiesRefreshed(req.userId, getRequestBaseUrl(req));
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/tick', async (req, res) => {
  try {
    const result = await studioService.runLoopTick(req.userId, getRequestBaseUrl(req));
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/clips/:jobId/retry', async (req, res) => {
  try {
    const job = await studioService.retryStudioClip(
      req.userId,
      req.params.jobId,
      getRequestBaseUrl(req)
    );
    return res.json({ ok: true, job });
  } catch (err) {
    return fail(res, err);
  }
});

router.post('/videos/cleanup-errors', async (req, res) => {
  try {
    const result = await studioService.cleanupErrorVideos(req.userId);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

router.delete('/videos/:videoId', async (req, res) => {
  try {
    const result = await studioService.deleteStudioVideo(req.userId, req.params.videoId);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err);
  }
});

module.exports = router;
