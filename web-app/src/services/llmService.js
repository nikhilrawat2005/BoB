const fetch = require('node-fetch');
const crypto = require('crypto');
const geminiPool = require('./geminiPoolService');

function _keyFingerprint(key) {
  return crypto.createHash('sha256').update(String(key || '')).digest('hex').slice(0, 16);
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

// ---------------------------------------------------------------------------
// 3-Block Dynamic Queue Key Bag Architecture
// Block 1: Bob Key Bag (Queue A: Active ⇄ Queue B: Cooldown/Rest)
// Block 2: Builder Key Bag (Queue A: Active ⇄ Queue B: Cooldown/Rest)
// Block 3: Gemini Burst Bag (Managed via geminiPoolService)
// ---------------------------------------------------------------------------

const _rawKeys = [];
const _keyEnvName = new Map();

// Loop up to 99 so high-numbered keys like OPENROUTER_API_KEY20..KEY38 are all loaded
for (let i = 1; i <= 99; i++) {
  const envName = `OPENROUTER_API_KEY${i}`;
  const raw = process.env[envName];
  if (raw && raw.trim() && !_rawKeys.includes(raw.trim())) {
    _rawKeys.push(raw.trim());
    _keyEnvName.set(raw.trim(), envName);
  }
}
if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim()) {
  const k = process.env.OPENROUTER_API_KEY.trim();
  if (!_rawKeys.includes(k)) { _rawKeys.push(k); _keyEnvName.set(k, 'OPENROUTER_API_KEY'); }
}
if (process.env.BOB_API_KEY && process.env.BOB_API_KEY.trim()) {
  const k = process.env.BOB_API_KEY.trim();
  if (!_rawKeys.includes(k)) { _rawKeys.unshift(k); _keyEnvName.set(k, 'BOB_API_KEY'); }
}

const _builderKeys = [];
// Loop up to 99 for builder keys too
for (let i = 1; i <= 99; i++) {
  const envName = `BUILDER_API_KEY${i}`;
  const raw = process.env[envName];
  if (raw && raw.trim() && !_builderKeys.includes(raw.trim())) {
    _builderKeys.push(raw.trim());
    _keyEnvName.set(raw.trim(), envName);
  }
}
if (process.env.BUILDER_API_KEY && process.env.BUILDER_API_KEY.trim()) {
  const b0 = process.env.BUILDER_API_KEY.trim();
  if (!_builderKeys.includes(b0)) { _builderKeys.unshift(b0); _keyEnvName.set(b0, 'BUILDER_API_KEY'); }
}

// Remove builder keys from Bob pool if duplicate
for (const bk of _builderKeys) {
  for (let i = _rawKeys.length - 1; i >= 0; i--) {
    if (_rawKeys[i] === bk) _rawKeys.splice(i, 1);
  }
}

function _allVisibleKeys() {
  return _builderKeys.length ? [..._rawKeys, ..._builderKeys] : _rawKeys.slice();
}

function _keyIdOf(key) {
  const envVar = _keyEnvName.get(key);
  if (envVar) {
    const match = envVar.match(/(\d+)$/);
    const num = match ? match[1] : '';
    if (envVar.startsWith('BUILDER_API_KEY')) return num ? `BUILDER${num}` : 'BUILDER';
    if (envVar.startsWith('BOB_API_KEY')) return num ? `BOB${num}` : 'BOB';
    return num ? `KEY${num}` : 'KEY';
  }
  const i = _allVisibleKeys().indexOf(key);
  return i >= 0 ? `KEY${i + 1}` : null;
}

function _firestore() {
  try { const { db } = require('../config/firebase'); return db; } catch { return null; }
}

// ---------------------------------------------------------------------------
// Dual-Queue Key Bag Manager Class
// ---------------------------------------------------------------------------
const MAX_TOKENS_PER_KEY = Number(process.env.MAX_TOKENS_PER_KEY || 500000);

class DualQueueKeyBag {
  constructor(name, rawKeyList) {
    this.name = name;
    this.keys = rawKeyList.map((key, idx) => ({
      key,
      keyId: _keyIdOf(key) || `${name}_${idx + 1}`,
      keyFingerprint: _keyFingerprint(key),
      last4: key.slice(-4),
      role: name,
      status: 'active', // 'active' | 'cooldown'
      tokens: 0,
      lastBalance: 0,
      lastUsed: 0,
      lastCheck: 0,
      cooldownUntil: 0,
      lastError: null,
    }));

    this.queueA = [...this.keys]; // Active Working Queue
    this.queueB = [];             // Cooldown / Next-Day Rest Queue
    this.cursor = 0;
    this.lastResetDay = new Date().getUTCDate();
  }

  checkDailyReset() {
    const today = new Date().getUTCDate();
    if (today !== this.lastResetDay) {
      this.lastResetDay = today;
      this.resetDaily();
    }
  }

  resetDaily() {
    for (const k of this.keys) {
      k.status = 'active';
      k.cooldownUntil = 0;
      k.lastError = null;
    }
    this.queueA = [...this.keys];
    this.queueB = [];
    this.cursor = 0;
    console.log(`[llmService] Daily reset completed for ${this.name} Key Bag.`);
  }

  _recoverCooldowns(now = Date.now()) {
    for (let i = this.queueB.length - 1; i >= 0; i--) {
      const k = this.queueB[i];
      if (k.status === 'cooldown' && now > k.cooldownUntil) {
        k.status = 'active';
        k.cooldownUntil = 0;
        this.queueB.splice(i, 1);
        if (!this.queueA.some(x => x.key === k.key)) {
          this.queueA.push(k);
        }
      }
    }

    if (this.queueA.length === 0 && this.queueB.length > 0) {
      const ready = this.queueB.filter(k => now > k.cooldownUntil);
      if (ready.length > 0) {
        for (const r of ready) {
          r.status = 'active';
          r.cooldownUntil = 0;
        }
        this.queueA = ready;
        this.queueB = this.queueB.filter(k => now <= k.cooldownUntil);
      }
    }
  }

  getKey(excludeKeys = null) {
    this.checkDailyReset();
    this._recoverCooldowns(Date.now());

    if (this.queueA.length === 0) return null;

    const total = this.queueA.length;
    for (let i = 0; i < total; i++) {
      const idx = (this.cursor + i) % total;
      const chosen = this.queueA[idx];
      if (excludeKeys && excludeKeys.has(chosen.key)) continue;
      this.cursor = (idx + 1) % total;
      return chosen;
    }
    return null;
  }

  resolvePreferredKey(hint, excludeKeys = null, { allowCooldown = false } = {}) {
    if (hint === undefined || hint === null || hint === '') return null;
    this.checkDailyReset();
    this._recoverCooldowns(Date.now());

    const raw = String(hint).trim();
    if (!raw) return null;

    let match = null;
    if (/^\d+$/.test(raw) && this.keys.length > 0) {
      const slot = Number(raw);
      if (slot >= 1) match = this.keys[(slot - 1) % this.keys.length];
    } else if (/^(?:OPENROUTER_API_KEY\d*|BUILDER_API_KEY\d*|BOB_API_KEY\d*)$/i.test(raw)) {
      const envVal = (process.env[raw.toUpperCase()] || '').trim();
      if (envVal) {
        match = this.keys.find(k => k.key === envVal) || _getCustomKeyObj(envVal, raw.toUpperCase());
      }
    } else {
      const upper = raw.toUpperCase();
      match = this.keys.find(k => k.key === raw || k.keyId.toUpperCase() === upper);
      if (!match && raw.startsWith('sk-')) {
        match = _getCustomKeyObj(raw, 'CUSTOM');
      }
    }

    if (!match) return null;
    if (excludeKeys && excludeKeys.has(match.key)) return null;
    if (!allowCooldown && match.status === 'cooldown' && Date.now() <= match.cooldownUntil) return null;
    return match;
  }

  markCooldown(keyStr, durationMs = 60000, reason = '') {
    const target = this.keys.find(k => k.key === keyStr) || _customKeys.get(keyStr);
    if (!target) return;
    target.status = 'cooldown';
    target.cooldownUntil = Date.now() + durationMs;
    target.lastError = reason;

    // Move to Queue B if in Queue A
    const aIdx = this.queueA.findIndex(k => k.key === keyStr);
    if (aIdx !== -1) {
      this.queueA.splice(aIdx, 1);
    }
    if (!this.queueB.some(k => k.key === keyStr) && this.keys.includes(target)) {
      this.queueB.push(target);
    }
    _persistKey(target.keyId, {
      last4: target.last4,
      keyFingerprint: target.keyFingerprint,
      status: 'cooldown',
      cooldownUntil: target.cooldownUntil,
      lastError: String(reason || '').slice(0, 200),
    });
    console.warn(`[llmService] ${this.name} Key ...${target.last4} moved to Queue B (cooldown ${durationMs/1000}s): ${reason}`);
  }

  recordUsage(keyStr, tokens) {
    const target = this.keys.find(k => k.key === keyStr) || _customKeys.get(keyStr);
    if (!target) return;
    if (tokens) target.tokens += tokens;
    target.lastUsed = Date.now();
    // NOTE: Token count is tracked for display ONLY.
    // Keys NEVER move to Queue B based on token count.
    // Only a live 429 / rate-limit / credit failure moves a key to Queue B.
    _persistKey(target.keyId, {
      last4: target.last4,
      keyFingerprint: target.keyFingerprint,
      tokens: target.tokens,
      status: target.status,
      cooldownUntil: target.cooldownUntil || 0,
      lastBalance: target.lastBalance,
      lastUsed: target.lastUsed,
    });
  }

  getSnapshot() {
    return {
      name: this.name,
      totalKeys: this.keys.length,
      activeCount: this.queueA.length,
      queueACount: this.queueA.length,
      queueBCount: this.queueB.length,
      queueA: this.queueA.map(k => ({ keyId: k.keyId, last4: k.last4, status: k.status, tokensUsed: k.tokens, lastBalance: k.lastBalance })),
      queueB: this.queueB.map(k => ({ keyId: k.keyId, last4: k.last4, status: k.status, cooldownUntil: k.cooldownUntil, tokensUsed: k.tokens })),
      keys: this.keys.map(k => ({
        keyId: k.keyId,
        role: this.name,
        pool: this.queueA.some(q => q.key === k.key) ? 'ACTIVE' : (this.queueB.some(q => q.key === k.key) ? 'EXHAUSTED' : 'NEW'),
        last4: k.last4,
        tokensUsed: k.tokens,
        status: k.status === 'active' ? 'healthy' : 'cooldown',
        balance: k.lastBalance,
        used: k.lastUsed,
        cooldownUntil: k.cooldownUntil,
        lastError: k.lastError,
      })),
    };
  }
}

// ---------------------------------------------------------------------------
// Key Pool Unification: Single Unified OpenRouter Key Bag (Bob + Builder)
// All OpenRouter keys (OPENROUTER_API_KEY*, BOB_API_KEY, BUILDER_API_KEY*)
// live in one shared Queue A / Queue B pool so:
//   - Small/single tasks rotate turn-by-turn across EVERY available key.
//   - Heavy/batch tasks fan out directly across ALL active keys in parallel.
// ---------------------------------------------------------------------------
const _unifiedPoolKeys = [
  ..._rawKeys,
  ..._builderKeys.filter(k => !_rawKeys.includes(k)),
];

console.log(`[llmService] Unified OpenRouter Key Bag → ${_unifiedPoolKeys.length} keys (${_rawKeys.length} general/bob + ${_builderKeys.filter(k => !_rawKeys.includes(k)).length} builder)`);

const _customKeys = new Map();
function _getCustomKeyObj(rawKey, label = 'CUSTOM') {
  if (_customKeys.has(rawKey)) return _customKeys.get(rawKey);
  const obj = {
    key: rawKey,
    keyId: `${label}_${_keyFingerprint(rawKey).slice(0, 6)}`,
    keyFingerprint: _keyFingerprint(rawKey),
    last4: rawKey.slice(-4),
    role: 'CUSTOM',
    status: 'active',
    tokens: 0,
    lastBalance: 0,
    lastUsed: 0,
    lastCheck: 0,
    cooldownUntil: 0,
    lastError: null,
  };
  _customKeys.set(rawKey, obj);
  return obj;
}

// Single Unified OpenRouter Key Bag (aliased as _bobBag / _builderBag for compatibility)
const _openRouterBag = new DualQueueKeyBag('OPENROUTER', _unifiedPoolKeys);
const _bobBag        = _openRouterBag;
const _builderBag    = _openRouterBag;

async function _persistKey(keyId, data) {
  const db = _firestore();
  if (!db || !keyId) return;
  try {
    await Promise.race([
      db.collection('keyStates').doc(keyId).set(data, { merge: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('persist timeout (4s)')), 4000)),
    ]);
  } catch (e) {
    if (!String(e.message || '').includes('DEADLINE_EXCEEDED')) {
      console.warn('[llmService] keyState persist failed:', e.message);
    }
  }
}

let _stateLoaded = false;
let _initPromise = null;
async function _loadState() {
  if (_stateLoaded) return;
  const db = _firestore();
  if (!db) { _stateLoaded = true; return; }
  try {
    const snap = await db.collection('keyStates').get();
    const bags = [_openRouterBag];
    const now = Date.now();
    snap.forEach(doc => {
      const docId = doc.id;
      const d = doc.data() || {};
      for (const bag of bags) {
        const target = bag.keys.find(k => k.keyId === docId || (d.keyFingerprint && k.keyFingerprint === d.keyFingerprint));
        if (!target) continue;
        if (d.tokens != null) target.tokens = d.tokens;
        if (d.lastBalance != null) target.lastBalance = d.lastBalance;
        if (d.lastUsed != null) target.lastUsed = d.lastUsed;
        if (d.lastCheck != null) target.lastCheck = d.lastCheck;
        if (d.status === 'cooldown' && d.cooldownUntil && now < Number(d.cooldownUntil)) {
          target.status = 'cooldown';
          target.cooldownUntil = Number(d.cooldownUntil);
          target.lastError = d.lastError || target.lastError;
          const aIdx = bag.queueA.findIndex(q => q.key === target.key);
          if (aIdx !== -1) bag.queueA.splice(aIdx, 1);
          if (!bag.queueB.some(q => q.key === target.key)) bag.queueB.push(target);
        }
      }
    });
  } catch (e) {
    console.warn('[llmService] keyState load failed:', e.message);
  }
  _stateLoaded = true;
}

// Lazy-init so cold starts on routes that never call LLMs (e.g. /api/sessions, /api/hq/summary)
// do not spend Firestore reads loading keyStates.
async function _ensureInit() {
  if (_stateLoaded) return;
  if (!_initPromise) _initPromise = _loadState();
  await _initPromise;
}

// ---------------------------------------------------------------------------
// Health Checks & Snapshot
// ---------------------------------------------------------------------------
async function checkKeyHealth(cacheMs = 60000) {
  await _ensureInit();
  const allBags = [_openRouterBag];
  const results = [];
  const persistPromises = [];
  const now = Date.now();

  for (const bag of allBags) {
    for (const keyObj of bag.keys) {
      if (now - keyObj.lastCheck < cacheMs && keyObj.lastCheck) {
        results.push({
          keyId: keyObj.keyId,
          role: bag.name,
          pool: bag.queueA.some(q => q.key === keyObj.key) ? 'ACTIVE' : 'EXHAUSTED',
          last4: keyObj.last4,
          status: keyObj.status === 'active' ? 'healthy' : 'cooldown',
          balance: keyObj.lastBalance,
          used: keyObj.lastUsed,
          tokensUsed: keyObj.tokens,
        });
        continue;
      }
      try {
        const res = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: `Bearer ${keyObj.key}` } });
        const j = await res.json();
        const rawData = j && j.data;
        const d = Array.isArray(rawData)
          ? (rawData[0] || {})
          : (rawData && typeof rawData === 'object' ? rawData : {});
        const balance = Number(d.total_credits) || 0;
        const used = Number(d.total_usage) || 0;
        keyObj.lastBalance = balance;
        keyObj.lastUsed = used;
        keyObj.lastCheck = now;

        // NOTE: We NEVER call markCooldown here.
        // Balance and token data are updated for display only.
        // Only a live 429 during callOpenRouterDirect() moves a key to Queue B.

        persistPromises.push(
          _persistKey(keyObj.keyId, { last4: keyObj.last4, keyFingerprint: keyObj.keyFingerprint, status: keyObj.status, lastCheck: now, lastBalance: balance, lastUsed: used, tokens: keyObj.tokens })
        );
        results.push({
          keyId: keyObj.keyId,
          role: bag.name,
          pool: bag.queueA.some(q => q.key === keyObj.key) ? 'ACTIVE' : 'EXHAUSTED',
          last4: keyObj.last4,
          status: keyObj.status === 'active' ? 'healthy' : 'cooldown',
          balance,
          used,
          tokensUsed: keyObj.tokens,
        });
      } catch (e) {
        results.push({
          keyId: keyObj.keyId,
          role: bag.name,
          pool: bag.queueA.some(q => q.key === keyObj.key) ? 'ACTIVE' : 'EXHAUSTED',
          last4: keyObj.last4,
          status: keyObj.status === 'active' ? 'healthy' : 'cooldown',
          balance: keyObj.lastBalance,
          used: keyObj.lastUsed,
          tokensUsed: keyObj.tokens,
          error: e.message,
        });
      }
    }
  }
  if (persistPromises.length > 0) {
    await Promise.allSettled(persistPromises);
  }
  return results;
}

function keyHealthSnapshot() {
  return _openRouterBag.getSnapshot().keys;
}

async function resetKeyHealth() {
  _openRouterBag.resetDaily();
  const db = _firestore();
  const all = [..._openRouterBag.keys];
  for (const k of all) {
    k.tokens = 0;
    k.status = 'active';
    k.lastBalance = 0;
    k.cooldownUntil = 0;
    k.lastError = null;
    if (db) {
      await db.collection('keyStates').doc(k.keyId).set(
        { last4: k.last4, tokens: 0, status: 'healthy', cooldownUntil: 0, lastError: null, lastBalance: 0, lastUsed: 0, lastCheck: 0 },
        { merge: true }
      ).catch(() => {});
    }
  }
  return checkKeyHealth(0);
}

// ---------------------------------------------------------------------------
// Model Roles & Capabilities
// ---------------------------------------------------------------------------
const DEAD_MODELS = new Set([
  'google/gemini-2.0-flash-001',
  'google/gemini-2.5-flash',
  'anthropic/claude-sonnet-4',
  'deepseek/deepseek-chat-v3',
]);

function _liveRoleModel(envVal, fallbackSlug) {
  let m = String(envVal || '').trim();
  if (!m) return fallbackSlug;
  if (/^gemini-/i.test(m)) m = `google/${m}`;
  if (DEAD_MODELS.has(m)) return fallbackSlug;
  return m;
}

const MODEL_ROLES = {
  chat:         _liveRoleModel(process.env.CHAT_MODEL,     'google/gemini-2.5-flash-lite'),
  builder:      _liveRoleModel(process.env.BUILDER_MODEL,  'deepseek/deepseek-v4.1-flash'),
  vision:       _liveRoleModel(process.env.VISION_MODEL,   'google/gemini-3.1-flash-lite'),
  fast:         _liveRoleModel(process.env.FAST_MODEL,     'google/gemini-2.5-flash-lite'),
  research:     _liveRoleModel(process.env.RESEARCH_MODEL, 'google/gemini-3.1-flash-lite'),
  seo:          _liveRoleModel(process.env.SEO_MODEL,      'google/gemini-3.8-flash'),
  review:       _liveRoleModel(process.env.REVIEW_MODEL,   'google/gemini-3.8-flash'),
  resume:       _liveRoleModel(process.env.RESUME_MODEL,   'google/gemini-3.8-flash'),
  repoAnalysis: _liveRoleModel(process.env.REPO_MODEL,     'google/gemini-3.8-flash'),
};

const FALLBACK_MODEL = _liveRoleModel(process.env.FALLBACK_MODEL, 'google/gemini-2.5-flash-lite');

const MODEL_CAPS = {
  'google/gemini-2.5-flash-lite': { vision: true,  ctx: 1048576, costIn: 0.10, costOut: 0.40,  tier: 1 },
  'google/gemini-3.1-flash-lite': { vision: true,  ctx: 1048576, costIn: 0.25, costOut: 1.50,  tier: 1 },
  'google/gemini-3.8-flash':      { vision: true,  ctx: 1048576, costIn: 0.83, costOut: 4.13,  tier: 2 },
  'google/gemini-4-hydrogen':     { vision: true,  ctx: 1048576, costIn: 1.50, costOut: 7.50,  tier: 3 },
  'deepseek/deepseek-v4.1-flash': { vision: true,  ctx: 1048576, costIn: 0.05, costOut: 0.48,  tier: 1 },
  'deepseek/deepseek-chat':       { vision: false, ctx:  163840, costIn: 0.26, costOut: 1.03,  tier: 1 },
  'anthropic/claude-haiku-5.5':   { vision: true,  ctx: 1000000, costIn: 0.10, costOut: 0.50,  tier: 1 },
  'anthropic/claude-sonnet-5.5':  { vision: true,  ctx: 1000000, costIn: 2.00, costOut: 10.00, tier: 3 },
  'openai/gpt-4o':                { vision: true,  ctx:  128000, costIn: 2.50, costOut: 10.00, tier: 3 },
};

const STRONG_MODEL_DEFAULT = 'anthropic/claude-sonnet-5.5';

// Shared "strong lane" selector: the best frontier model reachable via the
// OpenRouter key bags. Used where quality matters more than cost/speed while
// keeping small structured extraction on the Gemini pool for key-load balance.
function strongModelName() {
  const m = String(process.env.STRONG_MODEL || STRONG_MODEL_DEFAULT).trim();
  return (DEAD_MODELS.has(m) || /gemini-2\.0-flash|gemini-2\.5-flash$|claude-sonnet-4|deepseek-chat-v3/i.test(m))
    ? STRONG_MODEL_DEFAULT
    : m;
}

function _capsFor(model) {
  return MODEL_CAPS[model] || null;
}

function _pickCheapest(predicate) {
  let best = null;
  for (const [slug, caps] of Object.entries(MODEL_CAPS)) {
    if (DEAD_MODELS.has(slug)) continue;
    if (!predicate(caps, slug)) continue;
    if (!best || caps.costIn < best.caps.costIn) best = { slug, caps };
  }
  return best ? best.slug : null;
}

function estimateTokens(messages, extraText = '') {
  let chars = String(extraText || '').length;
  for (const m of messages || []) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
    } else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part && part.type === 'text') chars += String(part.text || '').length;
        else if (part && part.type === 'image_url') chars += 4000;
      }
    }
  }
  return Math.ceil(chars / 4);
}

function resolveModel({ role = 'chat', hint, needsVision = false, estTokens = 0 } = {}) {
  const why = [];
  let model = hint || MODEL_ROLES[role] || MODEL_ROLES.chat || FALLBACK_MODEL;

  if (DEAD_MODELS.has(model)) {
    const roleDefault = MODEL_ROLES[role];
    const next = roleDefault && !DEAD_MODELS.has(roleDefault) ? roleDefault : FALLBACK_MODEL;
    why.push(`dead-slug:${model}->${next}`);
    model = next;
  }

  if (needsVision) {
    const caps = _capsFor(model);
    if (!caps || !caps.vision) {
      const swap = _pickCheapest((c) => c.vision) || FALLBACK_MODEL;
      if (swap !== model) {
        why.push(`needs-vision:${model}->${swap}`);
        model = swap;
      }
    }
  }

  if (estTokens > 0) {
    const caps = _capsFor(model);
    if (caps && estTokens > caps.ctx * 0.8) {
      const swap = _pickCheapest((c) => c.ctx >= estTokens * 1.25 && (!needsVision || c.vision));
      if (swap && swap !== model) {
        why.push(`needs-context:${estTokens}tok:${model}->${swap}`);
        model = swap;
      }
    }
  }

  return { model, why };
}

async function verifyModels() {
  const slugs = new Set([...Object.values(MODEL_ROLES), ...Object.keys(MODEL_CAPS)]);
  const problems = [];
  const res = await fetch('https://openrouter.ai/api/v1/models');
  if (!res.ok) throw new Error(`OpenRouter model list failed: HTTP ${res.status}`);
  const { data } = await res.json();
  const live = new Map();
  for (const m of data || []) {
    if (m.id) live.set(m.id, m);
    if (m.canonical_slug && !live.has(m.canonical_slug)) live.set(m.canonical_slug, m);
  }
  for (const slug of slugs) {
    const m = live.get(slug);
    if (!m) {
      problems.push({ slug, issue: 'not-found', detail: 'No such model id on OpenRouter.' });
      continue;
    }
    const mods = (m.architecture && m.architecture.input_modalities) || [];
    const caps = MODEL_CAPS[slug];
    if (!caps) {
      problems.push({ slug, issue: 'missing-from-MODEL_CAPS', detail: `modalities: ${mods.join(', ')}` });
    } else if (caps.vision !== mods.includes('image')) {
      problems.push({ slug, issue: 'vision-mismatch', detail: `vision=${caps.vision}, remote=${mods.includes('image')}` });
    }
    if (DEAD_MODELS.has(slug)) {
      problems.push({ slug, issue: 'marked-dead', detail: 'Listed in DEAD_MODELS' });
    }
  }
  return { ok: problems.length === 0, checked: slugs.size, problems };
}

// ---------------------------------------------------------------------------
// Core Dispatcher
// ---------------------------------------------------------------------------
const NON_CONTINUOUS_ROLES = new Set([
  'seo',
  'research',
  'review',
  'memorySummarize',
  'writer',
  'router',
  'resume',
  'repoAnalysis',
]);

async function callOpenRouterDirect({
  role = 'chat',
  messages,
  model,
  imageUrls = [],
  audioParts = [],
  userText,
  temperature,
  max_tokens,
  persona,
  preferredKey = null,
  pinnedKeyObj = null,
  timeoutMs = 24000,
  totalBudgetMs,
}) {
  await _ensureInit();
  const hasImages = Array.isArray(imageUrls) && imageUrls.length > 0;
  const hasAudio = Array.isArray(audioParts) && audioParts.length > 0;
  let finalMessages = Array.isArray(messages) ? messages : [];

  if (hasImages || hasAudio) {
    let text = userText;
    if (text == null) {
      const lastUser = [...finalMessages].reverse().find((m) => m.role === 'user');
      if (lastUser && typeof lastUser.content === 'string') {
        text = lastUser.content;
      } else if (lastUser && Array.isArray(lastUser.content)) {
        text = lastUser.content.filter((p) => p && p.type === 'text').map((p) => p.text || '').join('\n');
      } else {
        text = '';
      }
    }
    const userContent = [{ type: 'text', text }];
    for (const url of imageUrls || []) {
      userContent.push({ type: 'image_url', image_url: { url } });
    }
    for (const audio of audioParts || []) {
      if (audio && audio.data) {
        userContent.push({
          type: 'input_audio',
          input_audio: { data: audio.data, format: audio.format || 'mp3' },
        });
      }
    }
    finalMessages = [...finalMessages];
    const last = finalMessages[finalMessages.length - 1];
    if (last && last.role === 'user') finalMessages.pop();
    finalMessages.push({ role: 'user', content: userContent });
  }

  const effectiveRole = hasImages && role === 'chat' ? 'vision' : role;
  const { model: selectedModel, why } = resolveModel({
    role: effectiveRole,
    hint: model,
    needsVision: hasImages,
    estTokens: estimateTokens(finalMessages),
  });

  const primaryBag = _openRouterBag;
  const fallbackBag = _openRouterBag;
  const ownerBagFor = () => _openRouterBag;

  const defaultMax = (role === 'resume' || role === 'research') ? 4096 : 2000;
  const baseMaxTokens = max_tokens ?? Number(process.env.MAX_TOKENS ?? defaultMax);
  const resolvedTemp = temperature ?? Number(process.env.TEMPERATURE ?? 0.2);

  const triedKeys = new Set();
  const maxAttempts = Math.max(3, Math.min(8, _openRouterBag.keys.length || 4));
  const budgetMs = Number(totalBudgetMs) || Math.max(timeoutMs + 12000, 40000);
  const startedAt = Date.now();
  let lastError = null;
  let activeModel = selectedModel;
  let consecutiveCreditErrors = 0;

  attemptLoop: for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0 && (Date.now() - startedAt) >= budgetMs) {
      break;
    }

    let keyObj = null;
    if (attempt === 0 && pinnedKeyObj && !triedKeys.has(pinnedKeyObj.key)) {
      keyObj = pinnedKeyObj;
    } else if (attempt === 0 && preferredKey) {
      keyObj = primaryBag.resolvePreferredKey(preferredKey, triedKeys)
        || fallbackBag.resolvePreferredKey(preferredKey, triedKeys);
    }
    if (!keyObj) {
      keyObj = primaryBag.getKey(triedKeys) || fallbackBag.getKey(triedKeys);
    }

    if (!keyObj) {
      break;
    }

    const apiKey = keyObj.key;
    const ownerBag = ownerBagFor(apiKey);
    triedKeys.add(apiKey);

    let activeMaxTokens = baseMaxTokens;
    let sameKeyRetries = 0;

    while (sameKeyRetries < 2) {
      const remainingMs = Math.max(4000, Math.min(timeoutMs, budgetMs - (Date.now() - startedAt)));
      const body = {
        model: activeModel,
        messages: finalMessages,
        temperature: resolvedTemp,
        max_tokens: activeMaxTokens,
      };

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), remainingMs);
      let res;
      let data;
      try {
        res = await fetch(OPENROUTER_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
            'HTTP-Referer': 'https://github.com/nikhilrawat2005/BoB',
            'X-Title': 'Bob Personal Assistant',
          },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        const rawTxt = await res.text().catch(() => '');
        try {
          data = JSON.parse(rawTxt);
        } catch (jsonErr) {
          const msg = `Non-JSON OpenRouter HTTP ${res.status}: ${String(rawTxt).slice(0, 160)}`;
          ownerBag.markCooldown(apiKey, 30000, msg);
          lastError = new Error(msg);
          break; // rotate to next key instead of throwing out immediately
        }
      } catch (fetchErr) {
        clearTimeout(timer);
        if (fetchErr.name === 'AbortError') {
          ownerBag.markCooldown(apiKey, 30000, 'OpenRouter timeout');
          lastError = new Error(`OpenRouter request timed out (${Math.round(remainingMs / 1000)}s)`);
          break; // rotate to next key
        }
        ownerBag.markCooldown(apiKey, 15000, fetchErr.message);
        lastError = fetchErr;
        break;
      }
      clearTimeout(timer);

      if (data.error || !res.ok) {
        const msg = String((data.error && data.error.message) || `HTTP ${res.status}`);
        const lower = msg.toLowerCase();
        const isAuthBlock = res.status === 401 || res.status === 403 || /invalid api key|user not found|disabled|revoked/.test(lower);
        const isRateLimitOrCredit = res.status === 429 || res.status === 402 || lower.includes('credits') || lower.includes('afford') || lower.includes('balance') || lower.includes('rate limit') || /requires more credits/.test(lower);

        if (isAuthBlock) {
          ownerBag.markCooldown(apiKey, 15 * 60 * 1000, msg);
          lastError = new Error(`OpenRouter key rejected (${keyObj.keyId}): ${msg}`);
          break; // rotate to next key
        }

        if (isRateLimitOrCredit) {
          const affordableMatch = msg.match(/can only afford\s+(\d+)/i);
          const affordableCap = affordableMatch ? Number(affordableMatch[1]) : 0;

          if (sameKeyRetries === 0 && activeMaxTokens > 400 && affordableCap >= 200) {
            const reduced = Math.min(activeMaxTokens - 150, Math.max(200, Math.floor(affordableCap * 0.85)));
            if (reduced > 0 && reduced < activeMaxTokens) {
              console.warn(`[llmService] ${keyObj.keyId} credit-limited — retrying on same key with max_tokens:${reduced}`);
              activeMaxTokens = reduced;
              sameKeyRetries++;
              continue;
            }
          }

          const isCreditErr = res.status === 402 || lower.includes('credits') || lower.includes('afford') || lower.includes('balance') || /requires more credits/.test(lower);
          const cooldownMs = (res.status === 402 || (affordableCap > 0 && affordableCap < 200)) ? 15 * 60 * 1000 : 60000;
          ownerBag.markCooldown(apiKey, cooldownMs, msg);
          lastError = new Error('OpenRouter rate limit or credit exhausted: ' + msg);
          if (data.error) lastError.details = data.error;
          if (isCreditErr) {
            consecutiveCreditErrors++;
            if (consecutiveCreditErrors >= 3) {
              // Avoid sweeping and cooling down every remaining key on one oversized request
              break attemptLoop;
            }
          } else {
            consecutiveCreditErrors = 0;
          }
          break; // rotate to next key in the loop
        }

        if (lower.includes('max_tokens') && activeMaxTokens > 1000 && sameKeyRetries === 0) {
          activeMaxTokens = 1500;
          sameKeyRetries++;
          continue;
        }

        const isDeadModel = res.status === 404
          || /no longer available|no provider serves|not a valid model|unknown model|model.*not found/i.test(lower);
        if (isDeadModel && activeModel !== FALLBACK_MODEL && !DEAD_MODELS.has(FALLBACK_MODEL)) {
          console.warn(`[llmService] Model ${activeModel} unavailable on OpenRouter (${msg}) -> falling back to ${FALLBACK_MODEL}`);
          activeModel = FALLBACK_MODEL;
          sameKeyRetries++;
          continue;
        }

        const err = new Error(msg || 'OpenRouter error');
        err.details = data.error;
        throw err;
      }

      if (!data.choices || !data.choices.length || !data.choices[0].message) {
        ownerBag.markCooldown(apiKey, 30000, 'OpenRouter empty choices');
        lastError = new Error('OpenRouter returned an empty response');
        break;
      }

      const rawContent = data.choices[0].message.content;
      let text = rawContent;
      if (Array.isArray(rawContent)) {
        text = rawContent.map((part) => {
          if (typeof part === 'string') return part;
          if (part && typeof part.text === 'string') return part.text;
          return '';
        }).join('').trim();
      } else if (rawContent == null) {
        text = '';
      }
      if (!String(text || '').trim()) {
        ownerBag.markCooldown(apiKey, 30000, 'OpenRouter empty message content');
        lastError = new Error(`OpenRouter returned empty content for ${activeModel}`);
        break;
      }

      const usedTokens = (data.usage && Number(data.usage.total_tokens)) || 0;
      ownerBag.recordUsage(apiKey, usedTokens);

      return {
        text,
        model: activeModel,
        usage: data.usage || null,
        routing: why,
        provider: 'openrouter',
        keyId: keyObj.keyId,
        bagName: ownerBag.name,
      };
    }
  }

  throw lastError || new Error('All OpenRouter keys in the unified bag are currently in cooldown or rate-limited.');
}

async function callLLM(opts = {}) {
  const {
    role = 'chat',
    imageUrls = [],
    useGeminiPool,
    preferOpenRouter,
  } = opts;

  const hasImages = Array.isArray(imageUrls) && imageUrls.length > 0;
  const isNonContinuous = NON_CONTINUOUS_ROLES.has(role) || useGeminiPool === true;

  // Non-continuous burst tasks -> Route to Gemini Burst Bag with Unified OpenRouter Fallback
  if (isNonContinuous && !hasImages && !preferOpenRouter) {
    return geminiPool.callGeminiWithFallback(opts, () => callOpenRouterDirect(opts));
  }

  // Interactive and builder loops -> Route turn-by-turn across Unified OpenRouter Bag
  return callOpenRouterDirect(opts);
}

async function callLLMWithVision(opts) {
  return callLLM({ role: 'vision', ...opts });
}

/**
 * Distribute a batch of LLM tasks directly across ALL active keys in the
 * Unified OpenRouter Key Bag (each worker takes the next round-robin key).
 * Falls back to Gemini burst pool per-task if OpenRouter keys fail.
 */
async function runParallelOpenRouter(
  tasks = [],
  { role = 'seo', persona, concurrencyPerKey = 1, model, timeoutMs, totalBudgetMs, geminiFallback = true } = {}
) {
  await _ensureInit();
  if (!Array.isArray(tasks) || tasks.length === 0) return [];
  _openRouterBag._recoverCooldowns(Date.now());

  const activeKeys = [..._openRouterBag.queueA];
  const capacity = Math.max(1, (activeKeys.length || 1) * Math.max(1, Number(concurrencyPerKey) || 1));
  const workerCount = Math.max(1, Math.min(tasks.length, capacity));
  const results = new Array(tasks.length);
  let cursor = 0;

  const dispatchOne = async (task, taskIdx) => {
    // Rotate starting key across all active keys in Queue A
    const keyObj = _openRouterBag.getKey() || (activeKeys.length ? activeKeys[taskIdx % activeKeys.length] : null);
    try {
      return await callOpenRouterDirect({
        role,
        persona,
        model,
        timeoutMs,
        totalBudgetMs,
        ...task,
        ...(keyObj && !task.pinnedKeyObj && !task.preferredKey ? { pinnedKeyObj: keyObj } : {}),
      });
    } catch (orErr) {
      if (geminiFallback) {
        return await geminiPool.callGeminiDirect({
          messages: task.messages,
          model: task.model || model,
          temperature: task.temperature,
          max_tokens: task.max_tokens,
          timeoutMs: task.timeoutMs || timeoutMs || 25000,
        });
      }
      throw orErr;
    }
  };

  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await dispatchOne(tasks[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

// Parallel LLM dispatch: fans out `tasks` across the Gemini burst bag or
// Unified OpenRouter Bag so load is spread evenly across all keys.
// Each task: { messages, model?, temperature?, max_tokens? }.
// Returns an array of results aligned with the input tasks order.
async function callLLMParallel(tasks = [], { role = 'seo', persona, concurrencyPerKey = 2, model, preferOpenRouter = false } = {}) {
  await _ensureInit();
  if (!Array.isArray(tasks) || tasks.length === 0) return [];
  const isNonContinuous = NON_CONTINUOUS_ROLES.has(role);
  if (isNonContinuous && !preferOpenRouter) {
    return geminiPool.runParallelGemini(tasks, {
      model,
      concurrencyPerKey: Math.max(1, Number(concurrencyPerKey) || 2),
      fallbackFn: (task) => {
        const keyObj = _openRouterBag.getKey();
        return callOpenRouterDirect({
          role,
          persona,
          ...task,
          ...(keyObj ? { pinnedKeyObj: keyObj } : {}),
        });
      },
    });
  }
  return runParallelOpenRouter(tasks, { role, persona, concurrencyPerKey, model });
}

function resolvePreferredOpenRouterKey(persona = 'builder', hint = null, opts = {}) {
  return _openRouterBag.resolvePreferredKey(hint, null, opts);
}

module.exports = {
  callLLM,
  callLLMParallel,
  runParallelOpenRouter,
  callLLMWithVision,
  callOpenRouterDirect,
  resolvePreferredOpenRouterKey,
  MODEL_ROLES,
  MODEL_CAPS,
  DEAD_MODELS,
  FALLBACK_MODEL,
  strongModelName,
  resolveModel,
  estimateTokens,
  verifyModels,
  MAX_TOKENS_PER_KEY,
  checkKeyHealth,
  keyHealthSnapshot,
  resetKeyHealth,
  getUnifiedActiveCount: () => {
    _openRouterBag._recoverCooldowns(Date.now());
    return _openRouterBag.queueA.length;
  },
  getGeminiPoolHealth: geminiPool.getGeminiPoolHealth,
  getBagsSnapshot: () => {
    const unified = _openRouterBag.getSnapshot();
    return {
      unifiedMode: true,
      unifiedBag: unified,
      openRouterBag: unified,
      bobBag: unified,
      builderBag: unified,
      geminiBag: geminiPool.getGeminiPoolHealth(),
    };
  },
};
