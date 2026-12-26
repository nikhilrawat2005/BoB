const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const hacks = require('../services/hackathonService');
const stalk = require('../services/stalkingService');
const routines = require('../services/routineService');
const memory = require('../services/memoryService');
const fileService = require('../services/fileService');
const selfEdit = require('../services/selfEditService');
const discovery = require('../services/hackathonDiscoveryService');
const websiteTester = require('../services/websiteTesterService');
const reelGraph = require('../services/reelGraphService');
const bragService = require('../services/bragService');
const clipService = require('../services/clipService');

// Server-side in-memory cache for HQ summary (per user) to preserve Firestore read quotas.
const hqSummaryCache = new Map(); // userId -> { data, ts }
const HQ_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const HQ_CACHE_MAX_ENTRIES = 50;

function setHqCache(userId, data) {
  const now = Date.now();
  for (const [k, v] of hqSummaryCache.entries()) {
    if ((now - v.ts) >= HQ_CACHE_TTL_MS) hqSummaryCache.delete(k);
  }
  while (hqSummaryCache.size >= HQ_CACHE_MAX_ENTRIES) {
    const oldest = hqSummaryCache.keys().next().value;
    hqSummaryCache.delete(oldest);
  }
  hqSummaryCache.set(userId, { data, ts: now });
}

// GET /api/hq/summary — aggregate dashboard data for the Bob HQ home page.
router.get('/summary', requireAuth, async (req, res) => {
  try {
    const forceRefresh = req.query.fresh === 'true';
    const cached = hqSummaryCache.get(req.userId);
    if (!forceRefresh && cached && (Date.now() - cached.ts) < HQ_CACHE_TTL_MS) {
      return res.json(cached.data);
    }

    const [hackathons, profiles, routineList, facts, months, files, edits, discoveryItems, discoveryMeta, websiteTests, reelWeb, bragVideos, ytClips] = await Promise.all([
      hacks.listHackathons(req.userId).catch(() => []),
      stalk.listProfiles(req.userId).catch(() => []),
      routines.listRoutines(req.userId).catch(() => []),
      memory.listFacts(req.userId).catch(() => []),
      memory.listMonthMemory(req.userId, 6).catch(() => []),
      fileService.listFiles(req.userId).then(list => list.slice(0, 6)).catch(() => []),
      selfEdit.listEdits(req.userId, 10).catch(() => []),
      discovery.listDiscovery(req.userId).catch(() => []),
      discovery.getDiscoveryMeta(req.userId).catch(() => ({})),
      websiteTester.listWebsiteTests(req.userId, 5).catch(() => []),
      reelGraph.getSummaryForHQ(req.userId).catch(() => ({ nodesCount: 0, edgesCount: 0, reelsCount: 0, processingCount: 0, topNodes: [] })),
      bragService.getBragSummaryForHQ(req.userId).catch(() => ({ count: 0, completed: 0, running: 0, items: [] })),
      clipService.getClipSummaryForHQ(req.userId).catch(() => ({ count: 0, completed: 0, running: 0, youtubeConnected: false, dailyCount: 6, items: [] })),
    ]);

    const cards = {
      hackathons: {
        count: hackathons.length,
        active: hackathons.filter(h => h.status !== 'ended').length,
        participating: hackathons.filter(h => h.participating || h.pastParticipation).length,
        tracking: hackathons.filter(h => h.tracking).length,
        items: hackathons.map(h => ({
          id: h.id, title: h.title, status: h.status, statusColor: h.statusColor,
          tracking: h.tracking, participating: h.participating, pastParticipation: h.pastParticipation,
          endDate: h.endDate, source: h.source, link: h.link,
        })),
      },
      stalking: {
        count: profiles.length,
        ready: profiles.filter(p => p.status === 'ready').length,
        researching: profiles.filter(p => p.status === 'researching').length,
        items: profiles.map(p => ({ id: p.id, name: p.name, status: p.status, link: p.link, headline: p.profileData?.headline || null, tech: p.profileData?.tech || [] })),
      },
      routines: {
        count: routineList.length,
        active: routineList.filter(r => r.active).length,
        dueSoon: routineList.filter(r => r.active && r.nextRunAt && r.nextRunAt - Date.now() < 24 * 3600 * 1000).length,
        items: routineList.map(r => ({ id: r.id, title: r.title, workspace: r.workspace, active: r.active, intervalHours: r.intervalHours, nextRunAt: r.nextRunAt, lastRunAt: r.lastRunAt })),
      },
      facts: facts.map(f => ({ id: f.id, text: f.text })),
      months: months.map(m => ({ id: m.id, filename: m.filename || null, createdAt: m.createdAt || null })),
      // BUGFIX: `f.filename` does not exist on a file record — fileService
      // stores the display name as `originalName`. So this always resolved to
      // null and the HQ Files card rendered raw Firestore document IDs.
      files: files.map(f => ({
        id: f.id,
        filename: f.originalName || f.filename || null,
        sizeBytes: f.sizeBytes || null,
        createdAt: f.createdAt || null,
      })),
      selfEdits: {
        count: edits.length,
        pending: edits.filter(e => e.status === 'pending').length,
        applied: edits.filter(e => e.status === 'applied').length,
        items: edits.slice(0, 5).map(e => ({ id: e.id, title: e.title, file: e.file, status: e.status, type: e.type, createdAt: e.createdAt })),
      },
      discovery: {
        count: discoveryItems.length,
        enabled: discoveryMeta.enabled !== false,
        nextRunAt: discoveryMeta.nextRunAt || null,
        lastRunAt: discoveryMeta.lastRunAt || null,
        items: discoveryItems.slice(0, 3).map(d => ({
          id: d.id,
          title: d.title,
          platform: d.platform,
          prize: d.prize,
          deadline: d.registrationDeadline,
        })),
      },
      websiteTests: {
        count: websiteTests.length,
        completed: websiteTests.filter(t => t.status === 'done').length,
        running: websiteTests.filter(t => t.status === 'running' || t.status === 'waking_worker').length,
        items: websiteTests.map(t => ({
          id: t.testId,
          url: t.url,
          status: t.status,
          startedAt: t.startedAt,
          findingsCount: Array.isArray(t.findings) ? t.findings.length : 0,
          criticalCount: Array.isArray(t.findings) ? t.findings.filter(f => f.severity === 'critical' || f.severity === 'high').length : 0,
          reportPdfUrl: t.reportPdf ? t.reportPdf.url : null
        })),
      },
      reelWeb,
      bragVideos,
      ytClips,
    };

    const responsePayload = { cards };
    setHqCache(req.userId, responsePayload);

    res.json(responsePayload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
