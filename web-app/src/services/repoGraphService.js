/**
 * Repo Graphify Service
 * ---------------------
 * Dispatches the 16 GB GitHub Actions runner (.github/workflows/repo-graph.yml)
 * to run `graphify` AST knowledge-graph analysis on any public GitHub repo
 * and stores the resulting GRAPH_REPORT.md + stats in Firestore.
 */

const crypto = require('crypto');
const fetch = require('node-fetch');
const { db } = require('../config/firebase');
const repoService = require('./repoService');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'nikhilrawat2005/BoB';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_REPO_GRAPH_WORKFLOW = process.env.GITHUB_REPO_GRAPH_WORKFLOW || 'repo-graph.yml';

function graphCol(userId) {
  if (!db) throw new Error('Firestore not initialized');
  return db.collection('users').doc(userId).collection('repoGraphs');
}

function normalizeGithubRepoUrl(input) {
  const found = repoService.extractRepoUrls(String(input || '').trim());
  if (!found.length) return null;
  const { owner, repo } = found[0];
  return {
    fullName: `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}`,
  };
}

async function dispatchRepoGraphJob(userId, repoInput, baseUrl) {
  const normalized = normalizeGithubRepoUrl(repoInput);
  if (!normalized) {
    throw new Error('Valid GitHub repository URL or owner/repo required.');
  }
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN not configured on backend.');
  }

  const jobId = `rg_${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();
  const callbackUrl = `${String(baseUrl || '').replace(/\/$/, '')}/api/research/repo-graph/webhook`;

  const record = {
    jobId,
    userId,
    repo: normalized.fullName,
    repoUrl: normalized.url,
    status: 'booting',
    stepMessage: 'Dispatching 16 GB Graphify runner...',
    reportMarkdown: '',
    stats: { nodesCount: 0, edgesCount: 0 },
    createdAt: now,
    updatedAt: now,
  };

  await graphCol(userId).doc(jobId).set(record);

  const endpoint = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_REPO_GRAPH_WORKFLOW}/dispatches`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'Bob-Backend-RepoGraph',
    },
    body: JSON.stringify({
      ref: GITHUB_BRANCH,
      inputs: {
        jobId,
        userId,
        repoUrl: normalized.url,
        callbackUrl,
      },
    }),
  });

  if (!res.ok && res.status !== 204) {
    const errText = await res.text().catch(() => '');
    const error = `GitHub dispatch HTTP ${res.status}: ${errText.slice(0, 200)}`;
    await graphCol(userId).doc(jobId).update({
      status: 'error',
      error,
      stepMessage: error,
      updatedAt: new Date().toISOString(),
    });
    throw new Error(error);
  }

  return record;
}

async function handleRepoGraphWebhook(payload) {
  const { event, jobId, userId, status, stepMessage, reportMarkdown, stats, error } = payload || {};
  if (!jobId || !userId) {
    throw new Error('Missing jobId or userId in repo-graph webhook');
  }

  const ref = graphCol(userId).doc(jobId);
  const now = new Date().toISOString();
  const patch = { updatedAt: now };

  if (event === 'progress') {
    patch.status = status || 'booting';
    if (stepMessage) patch.stepMessage = stepMessage;
  } else if (event === 'error') {
    patch.status = 'error';
    patch.error = error || 'Graphify analysis failed';
    patch.stepMessage = patch.error;
  } else if (event === 'done') {
    patch.status = 'done';
    patch.reportMarkdown = String(reportMarkdown || '');
    patch.stats = stats || { nodesCount: 0, edgesCount: 0 };
    patch.stepMessage = `Graph built (${patch.stats.nodesCount || 0} nodes, ${patch.stats.edgesCount || 0} edges)`;
  }

  await ref.set(patch, { merge: true });
  return { ok: true, jobId };
}

async function listRepoGraphs(userId, limit = 20) {
  const snap = await graphCol(userId).orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getRepoGraph(userId, jobId) {
  const doc = await graphCol(userId).doc(jobId).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

module.exports = {
  dispatchRepoGraphJob,
  handleRepoGraphWebhook,
  listRepoGraphs,
  getRepoGraph,
};
