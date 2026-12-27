/**
 * Ephemeral GitHub Actions worker for Bob's Autonomous Beast Tasks
 * Pulls task -> runs OpenStreetMap + Web Search + Crawler + Repo Search -> posts collected data back to /api/agent-tasks/webhook
 */
const fetch = require('node-fetch');
const { scrapeCollectedData } = require('../services/agentTaskService');

const WORKER_SECRET = process.env.REEL_WORKER_SECRET || process.env.TESTER_WORKER_SECRET || process.env.CRON_SECRET || '';

async function postWebhook(callbackUrl, payload) {
  const res = await fetch(callbackUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-worker-secret': WORKER_SECRET,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Webhook HTTP ${res.status}: ${txt}`);
  }
  return res.json();
}

async function main() {
  const taskId = process.env.TASK_ID;
  const userId = process.env.USER_ID;
  const callbackUrl = process.env.CALLBACK_URL;

  if (!taskId || !userId || !callbackUrl) {
    throw new Error('TASK_ID, USER_ID, and CALLBACK_URL are required');
  }

  try {
    const pulled = await postWebhook(callbackUrl, { event: 'pull', taskId, userId });
    const { task, plan } = pulled;
    const { collected } = await scrapeCollectedData(task.prompt, task.mode, plan);
    await postWebhook(callbackUrl, { event: 'complete', taskId, userId, plan, collected });
    console.log(`[runAgentTask] Completed task ${taskId}`);
  } catch (err) {
    console.error(`[runAgentTask] Failed task ${taskId}:`, err.message);
    await postWebhook(callbackUrl, { event: 'error', taskId, userId, error: err.message }).catch(() => {});
    process.exit(1);
  }
}

main();
