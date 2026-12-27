const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const reelWeb = require('../services/reelWebService');
const reelGraph = require('../services/reelGraphService');
const reelEnrichment = require('../services/reelEnrichmentService');
const reelKeyRouter = require('../services/reelKeyRouter');
const llmService = require('../services/llmService');

const ALLOWED_WORKER_SECRETS = [
  process.env.REEL_WORKER_SECRET,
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

// RAM-only upload (never written to disk or Cloudinary) for Layer-4 MP4 fallback
const uploadMp4 = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4.5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(mp4|mov|webm|m4v)$/i.test(file.originalname || '') || String(file.mimetype || '').startsWith('video/');
    if (!ok) return cb(new Error('Only video files (.mp4, .mov, .webm) are accepted.'));
    cb(null, true);
  },
});

function getRequestBaseUrl(req) {
  if (process.env.PUBLIC_BOB_BASE_URL) {
    return process.env.PUBLIC_BOB_BASE_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

/**
 * POST /api/reel-web/webhook
 * Authenticated via x-worker-secret header (from GitHub Actions runner).
 */
router.post('/webhook', async (req, res) => {
  try {
    if (ALLOWED_WORKER_SECRETS.length === 0) {
      return res.status(503).json({ error: 'Worker webhook secret not configured' });
    }
    if (!isValidSecret(ALLOWED_WORKER_SECRETS, req.headers['x-worker-secret'])) {
      return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
    }
    const result = await reelWeb.handleWorkerWebhook(req.body);
    res.json(result || { ok: true });
  } catch (err) {
    console.error('[reelWebWebhook] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/ingest  { url?, urls?, force? }
// Supports Instagram Reel URLs, GitHub Repo URLs (or bare owner/repo), Website URLs, or a mix.
router.post('/ingest', requireAuth, async (req, res) => {
  try {
    const input = req.body?.urls || req.body?.url;
    if (!input) {
      return res.status(400).json({ error: 'Reel URL(s), GitHub repo URL(s), or website URL(s) required.' });
    }
    const force = Boolean(req.body?.force);
    const baseUrl = getRequestBaseUrl(req);
    const tokens = Array.isArray(input)
      ? input.map((x) => String(x || '').trim()).filter(Boolean)
      : String(input || '').split(/[\s,]+/).filter(Boolean);

    const hasInstagramToken = tokens.some((t) => /instagram\.com|instagr\.am/i.test(t));
    const githubRepos = reelWeb.parseGithubReposInput(tokens, { allowBareSlug: !hasInstagramToken });
    const reelTokens = tokens.filter((t) => /instagram\.com|instagr\.am/i.test(t));
    const websiteUrls = reelWeb.parseWebsiteUrlsInput(tokens, { allowBareDomain: !hasInstagramToken && githubRepos.length === 0 });

    if (githubRepos.length === 0 && reelTokens.length === 0 && websiteUrls.length === 0) {
      return res.status(400).json({
        error: 'Koi valid Instagram Reel URL, GitHub Repo URL, ya Website URL nahi mila.',
      });
    }

    const [jobs, repoResults, websiteResults] = await Promise.all([
      reelTokens.length > 0
        ? reelWeb.enqueueReels(req.userId, reelTokens, baseUrl, { force })
        : Promise.resolve([]),
      githubRepos.length > 0
        ? reelWeb.ingestGithubRepos(req.userId, githubRepos.map((r) => r.url), { force, allowBareSlug: false })
        : Promise.resolve([]),
      websiteUrls.length > 0
        ? reelWeb.ingestWebsiteUrls(req.userId, websiteUrls, { force, allowBareDomain: false })
        : Promise.resolve([]),
    ]);

    const statusCode = jobs.length > 0 ? 202 : 200;
    res.status(statusCode).json({ jobs, repoResults, websiteResults });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/reel-web/ingest-repo  { url?, urls?, repo?, force? }
router.post('/ingest-repo', requireAuth, async (req, res) => {
  try {
    const input = req.body?.urls || req.body?.url || req.body?.repo;
    if (!input) {
      return res.status(400).json({ error: 'GitHub repository URL or owner/repo required.' });
    }
    const repoResults = await reelWeb.ingestGithubRepos(req.userId, input, {
      force: Boolean(req.body?.force),
      allowBareSlug: true,
    });
    res.json({ repoResults });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/reel-web/ingest-website  { url?, urls?, force? }
router.post('/ingest-website', requireAuth, async (req, res) => {
  try {
    const input = req.body?.urls || req.body?.url;
    if (!input) {
      return res.status(400).json({ error: 'Website URL(s) required.' });
    }
    const websiteResults = await reelWeb.ingestWebsiteUrls(req.userId, input, {
      force: Boolean(req.body?.force),
      allowBareDomain: true,
    });
    res.json({ websiteResults });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/reel-web/upload-fallback  (multipart video + optional url/jobId)
router.post('/upload-fallback', requireAuth, (req, res, next) => {
  uploadMp4.single('video')(req, res, (err) => {
    if (!err) return next();
    return res.status(400).json({ error: err.message });
  });
}, async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Video file (.mp4) is required.' });
    }
    const result = await reelWeb.processUploadedMp4Fallback(req.userId, {
      buffer: req.file.buffer,
      mimeType: req.file.mimetype || 'video/mp4',
      reelUrl: req.body?.url || '',
      jobId: req.body?.jobId || '',
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/jobs/:jobId/metadata-fallback
router.post('/jobs/:jobId/metadata-fallback', requireAuth, async (req, res) => {
  try {
    const result = await reelWeb.processMetadataOnlyFallback(req.userId, req.params.jobId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reel-web/keys — Inspect per-work dedicated key allocation (masked)
router.get('/keys', requireAuth, (req, res) => {
  try {
    res.json({
      builderOpenRouterEnabled: reelKeyRouter.isBuilderOpenRouterEnabled(),
      works: reelKeyRouter.getReelWorkKeyMap(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reel-web/jobs
router.get('/jobs', requireAuth, async (req, res) => {
  try {
    let jobs = await reelWeb.listJobs(req.userId, 40);
    const pumpRes = await reelWeb.maybeRecoverAndPump(req.userId, jobs, getRequestBaseUrl(req));
    if (pumpRes && (pumpRes.dispatched || pumpRes.reason)) {
      jobs = await reelWeb.listJobs(req.userId, 40);
    }
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/pump  — manually nudge stock queue if idle
router.post('/pump', requireAuth, async (req, res) => {
  try {
    const baseUrl = getRequestBaseUrl(req);
    const result = await reelWeb.pumpReelQueue(req.userId, baseUrl);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/reel-web/jobs/:jobId
router.delete('/jobs/:jobId', requireAuth, async (req, res) => {
  try {
    const result = await reelWeb.deleteJob(req.userId, req.params.jobId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reel-web/graph
router.get('/graph', requireAuth, async (req, res) => {
  try {
    const graph = await reelGraph.getGraph(req.userId);
    const pumpRes = await reelWeb.maybeRecoverAndPump(req.userId, graph.jobs, getRequestBaseUrl(req));
    if (pumpRes && pumpRes.dispatched) {
      graph.jobs = await reelWeb.listJobs(req.userId, 40);
    }
    res.json(graph);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reel-web/export — clean structured dump of all topics, sub-nodes, repos, websites & takeaways
router.get('/export', requireAuth, async (req, res) => {
  try {
    const graph = await reelGraph.getGraph(req.userId);
    res.json({
      exportedAt: new Date().toISOString(),
      stats: graph.stats,
      resourcesCatalog: graph.resourcesCatalog,
      nodes: graph.nodes,
      edges: graph.edges,
      sources: graph.sources,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reel-web/nodes/:nodeId
router.get('/nodes/:nodeId', requireAuth, async (req, res) => {
  try {
    const detail = await reelGraph.getNodeDetail(req.userId, req.params.nodeId);
    if (!detail) return res.status(404).json({ error: 'Node not found' });
    res.json(detail);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/reel-web/nodes/:nodeId
router.patch('/nodes/:nodeId', requireAuth, async (req, res) => {
  try {
    const updated = await reelGraph.updateNode(req.userId, req.params.nodeId, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Node not found' });
    res.json({ node: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/ask-all  { question, history? }
router.post('/ask-all', requireAuth, async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'Question is required' });
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const out = await reelGraph.askAcrossGraph(req.userId, question, history);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/nodes/:nodeId/ask
router.post('/nodes/:nodeId/ask', requireAuth, async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'Question is required' });
    const answer = await reelGraph.askNodeQuestion(req.userId, req.params.nodeId, question);
    res.json(answer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/reel-web/nodes/:nodeId
router.delete('/nodes/:nodeId', requireAuth, async (req, res) => {
  try {
    const out = await reelGraph.deleteNode(req.userId, req.params.nodeId);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/reset-graph  — clear nodes/edges while preserving saved reelSources
router.post('/reset-graph', requireAuth, async (req, res) => {
  try {
    const out = await reelGraph.resetGraphKeepSources(req.userId);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/sources/reprocess-batch — distribute batch across all active keys
router.post('/sources/reprocess-batch', requireAuth, async (req, res) => {
  try {
    const sourceIds = Array.isArray(req.body?.sourceIds) ? req.body.sourceIds : [];
    if (!sourceIds.length) {
      return res.status(400).json({ error: 'sourceIds array is required' });
    }
    const activeKeys = typeof llmService.getUnifiedActiveCount === 'function'
      ? llmService.getUnifiedActiveCount()
      : 4;
    const concurrency = Math.max(2, Math.min(8, activeKeys || 4));
    const out = await reelGraph.reprocessBatchSources(
      req.userId,
      sourceIds,
      (payload) => reelEnrichment.enrichReelResources(payload),
      { concurrency }
    );
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reel-web/sources/:sourceId/reprocess  — re-enrich & merge from saved transcript/caption/OCR
router.post('/sources/:sourceId/reprocess', requireAuth, async (req, res) => {
  try {
    const out = await reelGraph.reprocessSavedSource(
      req.userId,
      req.params.sourceId,
      (payload) => reelEnrichment.enrichReelResources(payload)
    );
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/reel-web/sources/:sourceId
router.delete('/sources/:sourceId', requireAuth, async (req, res) => {
  try {
    const out = await reelGraph.deleteSource(req.userId, req.params.sourceId);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
