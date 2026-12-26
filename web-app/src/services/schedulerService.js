const { db } = require('../config/firebase');
const { callLLM } = require('./llmService');
const memory = require('./memoryService');

// ─────────────────────────────────────────────────────────
// Firestore helpers for scheduledTasks collection
// users/{userId}/scheduledTasks/{taskId}
// ─────────────────────────────────────────────────────────

async function createTask(userId, { title, prompt, scheduledAt, repeat = 'none' }) {
  const ref = db.collection('users').doc(userId).collection('scheduledTasks').doc();
  const now = Date.now();

  // scheduledAt can be epoch ms or ISO string
  const fireAt = typeof scheduledAt === 'string' ? new Date(scheduledAt).getTime() : Number(scheduledAt);

  if (isNaN(fireAt)) throw new Error('Invalid scheduledAt — provide epoch ms or ISO date string.');

  const task = {
    id:        ref.id,
    userId,
    title:     title || 'Scheduled Message',
    prompt:    prompt || 'Give Master Nikhil a helpful update.',
    scheduledAt: fireAt,
    repeat,          // 'none' | 'daily' | 'weekly'
    status:    'pending',
    createdAt: now,
    firedAt:   null,
  };

  await ref.set(task);
  return task;
}

async function listTasks(userId, statusFilter = 'pending') {
  // Single-field orderBy only — no composite Firestore index required.
  const snap = await db.collection('users').doc(userId).collection('scheduledTasks')
    .orderBy('scheduledAt', 'asc')
    .limit(200)
    .get();

  let tasks = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (statusFilter !== 'all') {
    tasks = tasks.filter(t => t.status === statusFilter);
  }
  return tasks;
}

async function cancelTask(userId, taskId) {
  const ref = db.collection('users').doc(userId).collection('scheduledTasks').doc(taskId);
  await ref.set({ status: 'cancelled' }, { merge: true });
}

// ─────────────────────────────────────────────────────────
// Fire a single task — generate content with LLM, push notification
// ─────────────────────────────────────────────────────────

/**
 * Atomically claim a pending task so concurrent ticks (multiple tabs /
 * browser polling + cron) never fire the same task twice.
 * Returns the task data if claimed, otherwise null.
 */
async function claimTask(userId, taskId) {
  const ref = db.collection('users').doc(userId).collection('scheduledTasks').doc(taskId);
  return db.runTransaction(async t => {
    const snap = await t.get(ref);
    if (!snap.exists) return null;
    const data = snap.data();
    if (data.status !== 'pending') return null;
    t.update(ref, { status: 'processing', processingAt: Date.now() });
    return data;
  });
}

async function fireTask(task) {
  const { userId, id } = task;
  const ref = db.collection('users').doc(userId).collection('scheduledTasks').doc(id);

  // Claim first — if another tick already took it, skip silently.
  const claim = await claimTask(userId, id);
  if (!claim) return false;

  const { title, prompt, repeat, scheduledAt } = claim;

  try {
    // 1. Pull user context (facts + recent summaries)
    const facts       = await memory.listFacts(userId);
    const summaries   = await memory.listWeeklySummaries(userId);

    const contextStr = [
      facts.length ? `Master Nikhil known facts: ${facts.map(f => f.text).join('; ')}` : '',
      summaries.length ? `Recent weekly focus: ${summaries[0]?.summary || ''}` : '',
    ].filter(Boolean).join('\n');

    // 2. Generate the scheduled message/report via LLM
    const systemMsg = `You are Bob, Master Nikhil's personal AI assistant.
This is an AUTONOMOUS SCHEDULED MESSAGE — you are self-sending this to Master Nikhil at the time he requested.
Be warm, direct, and useful. Start with "📬 Scheduled Message from Bob:" then deliver the content.
If Master Nikhil asked for a report/file, generate the file content using the filename= code block syntax.
Context about Master Nikhil:\n${contextStr || 'No extra context.'}`;

    const userMsg = `Generate the scheduled message/content for this task: "${prompt}"
Current time: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;

    const { text } = await callLLM({
      role: 'writer',
      messages: [
        { role: 'system', content: systemMsg },
        { role: 'user',   content: userMsg },
      ],
      temperature: 0.6,
      max_tokens: 4000,
    });

    // 3. Push as notification with full content as promptSnippet
    const shortPreview = text.slice(0, 80).replace(/\n/g, ' ') + (text.length > 80 ? '…' : '');
    await memory.addNotification(
      userId,
      `⏰ ${title}`,
      shortPreview,
      'scheduled',
      text   // full LLM output goes into promptSnippet so "Reply in Chat" gets the full content
    );

    // 4. Mark task as fired in Firestore
    const now = Date.now();
    const nextFire = computeNextFire(scheduledAt, repeat, now);

    if (repeat !== 'none' && nextFire) {
      // Reschedule recurring tasks
      await ref.set({ status: 'pending', scheduledAt: nextFire, firedAt: now, processingAt: null }, { merge: true });
    } else {
      await ref.set({ status: 'fired', firedAt: now, processingAt: null }, { merge: true });
    }

    console.log(`[Scheduler] Fired task "${title}" for user ${userId}`);
    return true;

  } catch (err) {
    console.error(`[Scheduler] Error firing task ${id}:`, err.message);
    // Mark as error so it doesn't retry forever
    await ref.set({ status: 'error', errorMsg: err.message, processingAt: null }, { merge: true });
    return false;
  }
}

// ─────────────────────────────────────────────────────────
// tick() — Called by Vercel Cron AND browser polling
// Scans ALL users' pending tasks and fires any that are due
// ─────────────────────────────────────────────────────────

async function tick() {
  const now = Date.now();
  const staleProcessingMs = 2 * 60 * 1000;

  try {
    // Recover any tasks stuck in 'processing' for > 2 minutes
    const recoveredTasks = [];
    try {
      const procSnap = await db.collectionGroup('scheduledTasks')
        .where('status', '==', 'processing')
        .limit(50)
        .get();
      for (const doc of procSnap.docs) {
        const data = doc.data() || {};
        const procTs = Number(data.processingAt || data.scheduledAt || 0);
        if (procTs < now - staleProcessingMs) {
          await doc.ref.set({ status: 'pending', processingAt: null }, { merge: true }).catch(() => {});
          if (Number(data.scheduledAt || 0) <= now) {
            recoveredTasks.push({ id: doc.id, ...data, status: 'pending' });
          }
        }
      }
    } catch (_) {}

    // Query pending due tasks (fallback to single-field query if composite index is missing)
    let pendingDocs = [];
    try {
      const snap = await db.collectionGroup('scheduledTasks')
        .where('status', '==', 'pending')
        .where('scheduledAt', '<=', now)
        .limit(100)
        .get();
      pendingDocs = snap.docs;
    } catch (idxErr) {
      const snap = await db.collectionGroup('scheduledTasks')
        .where('scheduledAt', '<=', now)
        .limit(100)
        .get();
      pendingDocs = snap.docs.filter(d => d.data()?.status === 'pending');
    }

    const byKey = new Map();
    for (const d of pendingDocs) {
      const data = { id: d.id, ...d.data() };
      byKey.set(`${data.userId || d.ref.parent.parent.id}:${d.id}`, data);
    }
    for (const t of recoveredTasks) {
      byKey.set(`${t.userId}:${t.id}`, t);
    }

    const tasks = [...byKey.values()];

    if (tasks.length === 0) {
      console.log('[Scheduler] tick: no pending tasks due.');
      return { fired: 0 };
    }

    console.log(`[Scheduler] tick: ${tasks.length} task(s) due.`);

    let fired = 0;
    for (const task of tasks) {
      const ok = await fireTask(task);
      if (ok) fired++;
    }

    return { fired, total: tasks.length };
  } catch (err) {
    console.error('[Scheduler] tick error:', err.message);
    return { fired: 0, error: err.message };
  }
}

// ─────────────────────────────────────────────────────────
// Helper — compute next fire time for recurring tasks
// ─────────────────────────────────────────────────────────

function computeNextFire(lastScheduledAt, repeat, now = Date.now()) {
  if (!repeat || repeat === 'none') return null;
  const ms = repeat === 'weekly' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const anchor = Number.isFinite(Number(lastScheduledAt)) ? Number(lastScheduledAt) : now;
  let next = anchor + ms;
  if (next <= now) {
    const steps = Math.floor((now - anchor) / ms) + 1;
    next = anchor + steps * ms;
  }
  return next;
}

module.exports = { createTask, listTasks, cancelTask, fireTask, tick, computeNextFire };
