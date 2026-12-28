const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const crawler = require('../services/crawlerService');
const { callLLM, strongModelName } = require('../services/llmService');
const memory = require('../services/memoryService');
const repo = require('../services/repoService');
const repoGraph = require('../services/repoGraphService');

const ALLOWED_WORKER_SECRETS = [
  process.env.REEL_WORKER_SECRET,
  process.env.TESTER_WORKER_SECRET,
]
  .map((s) => String(s || '').trim())
  .filter(Boolean);

function isValidWorkerSecret(incoming) {
  const token = String(incoming || '').trim();
  if (!token || !ALLOWED_WORKER_SECRETS.length) return false;
  const tokenDigest = crypto.createHash('sha256').update(token).digest();
  let matched = false;
  for (const secret of ALLOWED_WORKER_SECRETS) {
    const secretDigest = crypto.createHash('sha256').update(secret).digest();
    if (crypto.timingSafeEqual(tokenDigest, secretDigest)) matched = true;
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

// POST /api/research/crawl  { url }  - Crawl & analyze any website URL
router.post('/crawl', requireAuth, async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'URL parameter is required' });
  if (typeof url !== 'string' || url.length > 500) {
    return res.status(400).json({ error: 'url must be a string under 500 characters' });
  }

  try {
    const scrapedData = await crawler.scrapeURL(url);

    const prompt = `Analyze this web page scraped for Master Nikhil:
URL: ${scrapedData.url}
Title: ${scrapedData.title}
Description: ${scrapedData.description}

Headings:
${scrapedData.headings.join('\n')}

Content Snippet:
${scrapedData.contentSnippet}

Provide a comprehensive analysis:
1. Executive Summary & Core Content
2. UI/UX & Frontend Components Structure
3. Key Technical & Strategic Insights for Master Nikhil`;

    const { text } = await callLLM({
      role: 'chat',
      messages: [{ role: 'system', content: prompt }],
    });

    res.json({
      url: scrapedData.url,
      title: scrapedData.title,
      headings: scrapedData.headings,
      analysis: text,
    });
  } catch (err) {
    res.status(500).json({ error: 'Web crawling failed', details: err.message });
  }
});

// POST /api/research/study-notes  { topic }  - Prepare late-night study notes & research reports
router.post('/study-notes', requireAuth, async (req, res) => {
  const { topic } = req.body;
  if (!topic) return res.status(400).json({ error: 'Topic is required' });
  if (typeof topic !== 'string' || topic.length > 500) {
    return res.status(400).json({ error: 'topic must be a string under 500 characters' });
  }

  try {
    const prompt = `You are Bob, Master Nikhil's personal research & study agent.
Master Nikhil has asked you to prepare comprehensive, high-yield study & research notes on:
"${topic}"

Format the report into clean Markdown:
- 📌 Key Concepts & Definitions
- 🎯 Core Principles & Architecture
- ⚡ Expected Exam Questions & High-Yield Answers
- 💡 Master Summary & Quick Revision Cheat-sheet`;

    const { text } = await callLLM({
      role: 'chat',
      model: strongModelName(),
      messages: [{ role: 'system', content: prompt }],
      temperature: 0.3,
    });

    // Save report in user facts/memory
    await memory.addFact(req.userId, `[Research Report]: ${topic} - ${text.slice(0, 150)}...`);

    res.json({ topic, report: text });
  } catch (err) {
    res.status(500).json({ error: 'Research report generation failed', details: err.message });
  }
});

// POST /api/research/github  { username }  - Real GitHub profile + repos (no guessing)
router.post('/github', requireAuth, async (req, res) => {
  const username = (req.body.username || process.env.GITHUB_USERNAME || 'nikhilrawat2005').trim();
  if (typeof username !== 'string' || username.length > 100) {
    return res.status(400).json({ error: 'username must be a string under 100 characters' });
  }
  try {
    const [profile, repoList] = await Promise.all([
      repo.getUserProfile(username),
      repo.listUserRepos(username, 100),
    ]);
    if (profile.error || repoList.error) {
      return res.status(502).json({ error: profile.error || repoList.error, message: profile.message || repoList.message });
    }
    res.json({ profile, repos: repoList.repos, repoCount: repoList.count });
  } catch (err) {
    res.status(500).json({ error: 'GitHub profile fetch failed', details: err.message });
  }
});

// POST /api/research/repo-graph/webhook  (GitHub Actions Graphify callback)
router.post('/repo-graph/webhook', async (req, res) => {
  try {
    if (!ALLOWED_WORKER_SECRETS.length) {
      return res.status(503).json({ error: 'Worker webhook secret not configured' });
    }
    if (!isValidWorkerSecret(req.headers['x-worker-secret'])) {
      return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
    }
    const result = await repoGraph.handleRepoGraphWebhook(req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/research/repo-graph  { repoUrl }  - Dispatch 16 GB Graphify runner
router.post('/repo-graph', requireAuth, async (req, res) => {
  const repoUrl = req.body?.repoUrl || req.body?.repo || req.body?.url;
  if (!repoUrl || typeof repoUrl !== 'string') {
    return res.status(400).json({ error: 'repoUrl is required' });
  }
  try {
    const job = await repoGraph.dispatchRepoGraphJob(req.userId, repoUrl, getRequestBaseUrl(req));
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/research/repo-graph  - List completed/running Graphify repo analyses
router.get('/repo-graph', requireAuth, async (req, res) => {
  try {
    const jobs = await repoGraph.listRepoGraphs(req.userId, 20);
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/research/repo-graph/:jobId
router.get('/repo-graph/:jobId', requireAuth, async (req, res) => {
  try {
    const job = await repoGraph.getRepoGraph(req.userId, req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Repo graph job not found' });
    res.json({ job });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
