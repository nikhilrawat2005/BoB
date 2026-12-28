const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const agentTaskService = require('../services/agentTaskService');

const ALLOWED_WORKER_SECRETS = [
  process.env.REEL_WORKER_SECRET,
  process.env.TESTER_WORKER_SECRET,
  process.env.CRON_SECRET,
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
    if (crypto.timingSafeEqual(tokenDigest, secretDigest)) matched = true;
  }
  return matched;
}

/**
 * POST /api/agent-tasks/webhook
 * Used by GitHub Actions runner:
 *   - event: 'pull'     -> returns task prompt/mode + plans search queries
 *   - event: 'complete' -> synthesizes collected data into .xlsx + .pdf & posts to chat
 *   - event: 'error'    -> marks task failed & notifies chat
 */
router.post('/webhook', async (req, res) => {
  try {
    if (ALLOWED_WORKER_SECRETS.length === 0) {
      return res.status(503).json({ error: 'Worker webhook secret not configured' });
    }
    if (!isValidSecret(ALLOWED_WORKER_SECRETS, req.headers['x-worker-secret'])) {
      return res.status(401).json({ error: 'Unauthorized: invalid worker secret' });
    }

    const { event, taskId, userId, collected, plan, error } = req.body || {};
    if (!taskId || !userId) {
      return res.status(400).json({ error: 'taskId and userId required' });
    }

    const ref = agentTaskService.taskCol(userId).doc(taskId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const task = snap.data();

    if (event === 'pull') {
      await ref.update({
        status: 'running',
        progress: 35,
        stepMessage: 'Worker booted — planning multi-tool scraping...',
        updatedAt: new Date().toISOString(),
      });
      const planned = await agentTaskService.planBeastSearch(task.prompt, task.mode);
      return res.json({ ok: true, task, plan: planned });
    }

    if (event === 'complete') {
      const result = await agentTaskService.finalizeScrapedTask(userId, taskId, {
        plan: plan || { title: task.prompt.slice(0, 50) },
        collected: collected || { places: [], webPages: [], repos: [] },
      });
      return res.json(result);
    }

    if (event === 'error') {
      await ref.update({
        status: 'error',
        progress: 100,
        error: String(error || 'Worker failed'),
        stepMessage: `Failed: ${error || 'Worker failed'}`,
        updatedAt: new Date().toISOString(),
      });
      if (task.batchId) {
        await agentTaskService.dispatchNextWaitingTaskInBatch(userId, task.batchId).catch(() => {});
      }
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: 'Unknown event' });
  } catch (err) {
    console.error('[agentTasksWebhook] Error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    const tasks = await agentTaskService.listTasks(req.userId, 25);
    res.json({ tasks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
