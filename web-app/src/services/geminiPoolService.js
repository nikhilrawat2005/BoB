const fs = require('fs');
const path = require('path');

/**
 * Gemini Multi-Key Rotating Pool Service
 * 
 * Manages an 11-key pool of Google Gemini API keys for non-continuous,
 * bursty workloads (SEO, Deep Research, Hackathons, Stalker, Memory, Document Parsing, etc.).
 * Includes automatic rate-limit rotation (15 RPM / 1,000 RPD per key) and
 * seamless OpenRouter fallback if all Gemini keys are busy/exhausted.
 */

const DEAD_GEMINI_MODELS = new Set([
  'gemma-4-27b-it', // invalid slug; live Gemini API serves gemma-4-26b-a4b-it / gemma-4-31b-it
  'gemini-2.0-flash-001',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite', // 404: no longer available to new users; use gemini-3.5-flash-lite
  'gemini-2.5-flash',
  'gemini-2.5-pro',
]);

const envGeminiModel = (process.env.GEMINI_MODEL || '').trim();
const GEMINI_MODELS = [
  ...(envGeminiModel && !DEAD_GEMINI_MODELS.has(envGeminiModel) ? [envGeminiModel] : []),
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-3-flash-preview',
].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
const DAILY_LIMIT_PER_KEY = Number(process.env.GEMINI_DAILY_LIMIT_PER_KEY || 1000);

// Per-(key, model) and global daily-exhausted model cooldowns so 20-RPD cap on one
// model (e.g. gemini-3-flash-preview) immediately fails over to gemini-3.5-flash-lite.
const _modelCooldowns = new Map();

function _isModelCooledDown(keyStr, modelName, now = Date.now()) {
  const globalUntil = _modelCooldowns.get(`global:${modelName}`) || 0;
  if (now < globalUntil) return true;
  const keyUntil = _modelCooldowns.get(`${keyStr}:${modelName}`) || 0;
  return now < keyUntil;
}

function _markModelCooldown(keyObj, modelName, errMsg = '') {
  const now = Date.now();
  const isDailyCap = /per\s*day|PerDay|free_tier_requests|limit:\s*20\b/i.test(errMsg);
  const ttl = isDailyCap ? 10 * 60 * 1000 : 60 * 1000;
  _modelCooldowns.set(`${keyObj.key}:${modelName}`, now + ttl);
  if (isDailyCap) {
    _modelCooldowns.set(`global:${modelName}`, now + ttl);
  }
}

function _buildModelsToTry(requestedModel, keyStr) {
  const base = requestedModel
    ? [requestedModel, ...GEMINI_MODELS.filter(m => m !== requestedModel)]
    : [...GEMINI_MODELS];
  const now = Date.now();
  const available = base.filter(m => !_isModelCooledDown(keyStr, m, now));
  return available.length > 0 ? available : base;
}

// ── Load Gemini Keys ──────────────────────────────────────────
function loadGeminiKeys() {
  const keys = [];
  
  // 1. Check geminikeys.txt in backend root
  try {
    const keyFilePath = path.join(__dirname, '..', '..', 'geminikeys.txt');
    if (fs.existsSync(keyFilePath)) {
      const lines = fs.readFileSync(keyFilePath, 'utf8').split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const key = trimmed.includes('=') ? trimmed.split('=').slice(1).join('=').trim() : trimmed;
        if (key && key.length > 20 && !keys.includes(key)) {
          keys.push(key);
        }
      }
    }
  } catch (e) {
    console.warn('[geminiPool] Could not read geminikeys.txt:', e.message);
  }

  // 2. Check environment variables GEMINI_API_KEY1..30 & GEMINI_API_KEY
  for (let i = 1; i <= 30; i++) {
    const k = (process.env[`GEMINI_API_KEY${i}`] || '').trim();
    if (k && !keys.includes(k)) keys.push(k);
  }
  const single = (process.env.GEMINI_API_KEY || '').trim();
  if (single && !keys.includes(single)) keys.push(single);

  return keys;
}

const _rawGeminiKeys = loadGeminiKeys();

// ── In-Memory Key State & Rotation Tracker ──────────────────
const _keyStates = _rawGeminiKeys.map((key, idx) => ({
  index: idx + 1,
  key,
  keySuffix: key.slice(-4),
  status: 'active', // 'active' | 'rate_limited' | 'exhausted'
  requestsToday: 0,
  dailyLimit: DAILY_LIMIT_PER_KEY,
  lastUsedAt: null,
  rateLimitedUntil: 0,
  lastError: null,
}));

let _cursor = 0;
let _lastDayReset = new Date().getUTCDate();

// Daily midnight quota reset check
function checkDailyReset() {
  const currentDay = new Date().getUTCDate();
  if (currentDay !== _lastDayReset) {
    _lastDayReset = currentDay;
    for (const k of _keyStates) {
      k.requestsToday = 0;
      if (k.status === 'exhausted') k.status = 'active';
      k.rateLimitedUntil = 0;
    }
    console.log('[geminiPool] Daily quota counters reset for all Gemini keys.');
  }
}

const _customKeyStates = new Map();

function _isKeyUsable(k, now = Date.now()) {
  if (!k) return false;
  if (k.status === 'rate_limited' && now > k.rateLimitedUntil) {
    k.status = 'active';
  }
  return k.status === 'active' && k.requestsToday < k.dailyLimit;
}

// Resolve a per-work Gemini key hint (1-based index, env var name, or raw AIza... key)
function resolvePreferredGeminiKey(hint) {
  if (hint === undefined || hint === null || hint === '') return null;
  const raw = String(hint).trim();
  if (!raw) return null;

  // 1. Numeric slot (1-based)
  if (/^\d+$/.test(raw)) {
    const slot = Number(raw);
    if (slot >= 1 && _keyStates.length > 0) {
      const idx = (slot - 1) % _keyStates.length;
      return _keyStates[idx];
    }
    return null;
  }

  // 2. Env var name (e.g. GEMINI_API_KEY4)
  if (/^GEMINI_API_KEY\d*$/i.test(raw)) {
    const val = (process.env[raw.toUpperCase()] || '').trim();
    if (!val) return null;
    const found = _keyStates.find((k) => k.key === val);
    if (found) return found;
  }

  // 3. Direct key string (match in pool or track in _customKeyStates)
  const existing = _keyStates.find((k) => k.key === raw);
  if (existing) return existing;

  if (raw.length > 20) {
    if (!_customKeyStates.has(raw)) {
      _customKeyStates.set(raw, {
        index: 0,
        key: raw,
        keySuffix: raw.slice(-4),
        status: 'active',
        requestsToday: 0,
        dailyLimit: DAILY_LIMIT_PER_KEY,
        lastUsedAt: null,
        rateLimitedUntil: 0,
        lastError: null,
        isCustom: true,
      });
    }
    return _customKeyStates.get(raw);
  }
  return null;
}

// Get the next usable key using round-robin with automatic un-quarantine
function getNextGeminiKey(excludeKeys = null) {
  checkDailyReset();
  if (_keyStates.length === 0) return null;

  const now = Date.now();
  const total = _keyStates.length;

  for (let attempt = 0; attempt < total; attempt++) {
    const idx = (_cursor + attempt) % total;
    const k = _keyStates[idx];
    if (excludeKeys && excludeKeys.has(k.key)) continue;

    if (_isKeyUsable(k, now)) {
      _cursor = (idx + 1) % total;
      return k;
    }
  }

  return null; // All keys are exhausted or rate limited
}

function markKeyRateLimited(keyObj, durationMs = 60000, errorMsg = '') {
  if (!keyObj) return;
  keyObj.status = 'rate_limited';
  keyObj.rateLimitedUntil = Date.now() + durationMs;
  keyObj.lastError = errorMsg;
  console.warn(`[geminiPool] Key #${keyObj.index} (..${keyObj.keySuffix}) rate-limited for ${durationMs / 1000}s: ${errorMsg}`);
}

function markKeyExhausted(keyObj, errorMsg = '') {
  if (!keyObj) return;
  keyObj.status = 'exhausted';
  keyObj.lastError = errorMsg;
  console.warn(`[geminiPool] Key #${keyObj.index} (..${keyObj.keySuffix}) daily quota exhausted: ${errorMsg}`);
}

// ── Format Conversion: OpenAI Messages -> Gemini Request Body ──
function convertPartToGemini(part) {
  if (!part) return null;
  if (typeof part === 'string') return { text: part };
  if (part.type === 'text') return { text: String(part.text || '') };
  if (part.type === 'inline_data' && part.data && part.mimeType) {
    return { inlineData: { mimeType: part.mimeType, data: part.data } };
  }
  if (part.inlineData && part.inlineData.data && part.inlineData.mimeType) {
    return { inlineData: { mimeType: part.inlineData.mimeType, data: part.inlineData.data } };
  }
  if (part.type === 'image_url' && part.image_url && part.image_url.url) {
    const url = String(part.image_url.url);
    const dataUriMatch = url.match(/^data:([^;]+);base64,(.+)$/);
    if (dataUriMatch) {
      return { inlineData: { mimeType: dataUriMatch[1], data: dataUriMatch[2] } };
    }
    return { text: `[Image URL: ${url}]` };
  }
  return { text: JSON.stringify(part) };
}

function formatOpenAiToGemini(messages = []) {
  let systemInstruction = null;
  const systemTexts = [];
  const contents = [];

  for (const m of messages) {
    if (!m) continue;
    const role = m.role || 'user';
    const parts = Array.isArray(m.content)
      ? m.content.map(convertPartToGemini).filter(Boolean)
      : [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }];

    if (parts.length === 0) continue;

    if (role === 'system') {
      const textOnly = parts.map(p => p.text).filter(Boolean).join('\n');
      if (textOnly) systemTexts.push(textOnly);
    } else if (role === 'assistant') {
      contents.push({ role: 'model', parts });
    } else {
      contents.push({ role: 'user', parts });
    }
  }

  if (systemTexts.length > 0) {
    systemInstruction = {
      parts: [{ text: systemTexts.join('\n\n') }],
    };
  }

  // Ensure contents has at least one message
  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Hello' }] });
  }

  // Merge consecutive messages of the same role (Gemini requires alternating roles)
  const mergedContents = [];
  for (const c of contents) {
    const last = mergedContents[mergedContents.length - 1];
    if (last && last.role === c.role) {
      last.parts.push(...c.parts);
    } else {
      mergedContents.push({ role: c.role, parts: [...c.parts] });
    }
  }

  return { systemInstruction, contents: mergedContents };
}

function _shouldUseJsonMode(jsonMode, messages = []) {
  if (jsonMode === true) return true;
  if (jsonMode === false) return false;
  const combined = (messages || [])
    .map(m => (typeof m?.content === 'string' ? m.content : ''))
    .join('\n');
  return /\b(?:valid json|only json|clean json|json array|json only|return(?: only)? json|reply(?: with)?(?: only)? json)\b/i.test(combined);
}

function _resolveTemperature(temp, fallback = 0.2) {
  if (temp === undefined || temp === null || temp === '') return fallback;
  const n = Number(temp);
  return Number.isFinite(n) ? n : fallback;
}

// ── Call Gemini Direct REST API ──────────────────────────────
async function callGeminiDirect({
  messages,
  model,
  temperature,
  max_tokens = 2048,
  jsonMode,
  timeoutMs = 45000,
  totalBudgetMs = 0,
  preferredKey = null,
}) {
  const preferredObj = resolvePreferredGeminiKey(preferredKey);
  const maxAttempts = (_keyStates.length || 1) + (preferredObj && preferredObj.isCustom ? 1 : 0);
  const triedKeys = new Set();
  const startedAt = Date.now();
  const budgetMs = Number(totalBudgetMs) > 0 ? Number(totalBudgetMs) : 0;
  let lastError = null;
  // Ignore non-Gemini model hints (e.g. OpenRouter slugs like
  // anthropic/claude-sonnet-5.5) — only try real Gemini model ids.
  const rawModel = model ? String(model).trim().replace(/^google\//i, '') : '';
  const requestedModel = (rawModel && /^gemini/i.test(rawModel) && !DEAD_GEMINI_MODELS.has(rawModel)) ? rawModel : null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0 && budgetMs > 0 && (Date.now() - startedAt) >= budgetMs) {
      break;
    }
    let keyObj = null;
    if (attempt === 0 && preferredObj && _isKeyUsable(preferredObj) && !triedKeys.has(preferredObj.key)) {
      keyObj = preferredObj;
    } else {
      keyObj = getNextGeminiKey(triedKeys);
    }
    if (!keyObj) {
      if (attempt === 0 && _keyStates.length === 0) {
        throw new Error('No Gemini keys configured.');
      }
      break;
    }
    triedKeys.add(keyObj.key);

    const { systemInstruction, contents } = formatOpenAiToGemini(messages);
    const requestedMaxTokens = Number(max_tokens) > 0 ? Number(max_tokens) : 2048;
    const generationConfig = {
      temperature: _resolveTemperature(temperature, 0.2),
      maxOutputTokens: requestedMaxTokens,
    };
    if (_shouldUseJsonMode(jsonMode, messages)) {
      generationConfig.responseMimeType = 'application/json';
    }
    const body = {
      contents,
      generationConfig,
    };
    if (systemInstruction) body.systemInstruction = systemInstruction;

    const modelsToTry = _buildModelsToTry(requestedModel, keyObj.key);
    let rateLimitedModels = 0;
    for (const activeModel of modelsToTry) {
      if (budgetMs > 0 && (Date.now() - startedAt) >= budgetMs) {
        break;
      }
      const perCallTimeout = budgetMs > 0
        ? Math.max(5000, Math.min(timeoutMs, budgetMs - (Date.now() - startedAt)))
        : timeoutMs;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent?key=${keyObj.key}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), perCallTimeout);

      try {
        keyObj.lastUsedAt = Date.now();
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        clearTimeout(timer);

        const rawText = await res.text().catch(() => '');
        let data;
        try {
          data = JSON.parse(rawText);
        } catch (jsonErr) {
          throw new Error(`Gemini API returned non-JSON response (HTTP ${res.status}): ${String(rawText).slice(0, 200)}`);
        }

        if (!res.ok || data.error) {
          const errMsg = (data.error && data.error.message) || `HTTP ${res.status}`;
          const isRateLimit = res.status === 429 || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('Quota exceeded') || errMsg.includes('rate limit');

          if (isRateLimit) {
            _markModelCooldown(keyObj, activeModel, errMsg);
            rateLimitedModels++;
            lastError = new Error(errMsg);
            console.warn(`[geminiPool] Key #${keyObj.index} (..${keyObj.keySuffix}) ${activeModel} 429 (${errMsg.slice(0, 90)}) — trying next model`);
            if (rateLimitedModels < modelsToTry.length) {
              continue; // Try next model (e.g. gemini-3.5-flash-lite) on same key!
            }
            markKeyRateLimited(keyObj, 60000, errMsg);
            break; // All models on this key rate-limited -> try next key
          } else {
            const isPermanentKeyBlock =
              res.status === 403 ||
              /free tier is not available|api key not valid|api_key_invalid|permission_denied|billing|expired/i.test(errMsg);
            if (isPermanentKeyBlock) {
              markKeyExhausted(keyObj, errMsg);
              lastError = new Error(errMsg);
              break; // Try next key
            }
            if (errMsg.includes('not found') || errMsg.includes('no longer available') || res.status === 503 || /high demand|unavailable|overloaded/i.test(errMsg)) {
              lastError = new Error(errMsg);
              continue; // Try next model on the same key
            }
            keyObj.lastError = errMsg;
            throw new Error(`Gemini API error on Key #${keyObj.index}: ${errMsg}`);
          }
        }

        const candidate = data.candidates && data.candidates[0];
        if (!candidate || !candidate.content || !candidate.content.parts || !candidate.content.parts[0]) {
          throw new Error('Gemini API returned an empty response.');
        }

        const outputText = candidate.content.parts.map(p => p.text || '').join('');
        keyObj.requestsToday++;

        const usage = data.usageMetadata ? {
          prompt_tokens: data.usageMetadata.promptTokenCount || 0,
          completion_tokens: data.usageMetadata.candidatesTokenCount || 0,
          total_tokens: data.usageMetadata.totalTokenCount || 0,
        } : null;

        return {
          text: outputText,
          model: activeModel,
          usage,
          provider: 'gemini',
          keyIndex: keyObj.index,
          keySuffix: keyObj.keySuffix,
        };
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        if (err.name === 'AbortError' || err.message.includes('timeout')) {
          markKeyRateLimited(keyObj, 30000, 'Request timeout');
          break;
        }
      }
    }
  }

  throw lastError || new Error('All Gemini keys are currently rate-limited or daily quota exhausted.');
}

/**
 * Multimodal helper supporting inline images and audio (base64 inlineData).
 * Routes across the Gemini Burst Bag first, with optional OpenRouter image/audio fallback.
 */
async function callGeminiMultimodal({
  systemPrompt = '',
  prompt = '',
  mediaParts = [],
  model = 'gemini-3.8-flash',
  temperature = 0.1,
  max_tokens = 4096,
  jsonMode,
  timeoutMs = 50000,
  preferredKey = null,
  openRouterFallbackFn = null,
} = {}) {
  const userContent = [{ type: 'text', text: prompt }];
  for (const part of mediaParts || []) {
    if (part && part.mimeType && part.data) {
      userContent.push({ type: 'inline_data', mimeType: part.mimeType, data: part.data });
    }
  }

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userContent });

  try {
    if (_keyStates.length > 0 || preferredKey) {
      return await callGeminiDirect({
        messages,
        model,
        temperature,
        max_tokens,
        jsonMode,
        timeoutMs,
        preferredKey,
      });
    }
  } catch (err) {
    console.warn(`[geminiPool] Multimodal call failed (${err.message})`);
    if (typeof openRouterFallbackFn !== 'function') throw err;
  }

  if (typeof openRouterFallbackFn === 'function') {
    const imageUrls = (mediaParts || [])
      .filter(p => p && String(p.mimeType || '').startsWith('image/') && p.data)
      .map(p => `data:${p.mimeType};base64,${p.data}`);
    const audioParts = (mediaParts || [])
      .filter(p => p && String(p.mimeType || '').startsWith('audio/') && p.data)
      .map(p => ({
        data: p.data,
        format: String(p.mimeType || 'audio/mp3').split('/')[1]?.replace('mpeg', 'mp3') || 'mp3',
      }));
    if (imageUrls.length > 0 || audioParts.length > 0 || (mediaParts || []).length === 0) {
      return await openRouterFallbackFn({ messages, imageUrls, audioParts, prompt, systemPrompt });
    }
  }

  throw new Error('All Gemini keys failed and no compatible multimodal fallback available.');
}

// ── Parallel Gemini Dispatch (load-spread across multiple keys) ──
// Runs N LLM tasks concurrently. Each key allows at most `concurrencyPerKey`
// in-flight calls; every task picks the least-loaded available key, so a
// single key never carries the whole batch, and a rate-limited key fails
// over to another one. Optional fallbackFn handles tasks that cannot be
// served because every key is busy / rate-limited / exhausted.
async function runParallelGemini(
  tasks,
  { model, temperature = 0.2, max_tokens = 2048, jsonMode, concurrencyPerKey = 2, fallbackFn } = {}
) {
  checkDailyReset();
  const results = new Array(tasks.length);
  if (tasks.length === 0) return results;

  // Per-key in-flight counters (index 0-based, aligned with _keyStates).
  const activePerKey = new Array(_keyStates.length).fill(0);

  const pickKey = () => {
    let best = null;
    for (let i = 0; i < _keyStates.length; i++) {
      const k = _keyStates[i];
      if (k.status !== 'active' || k.requestsToday >= k.dailyLimit) continue;
      if (activePerKey[i] >= concurrencyPerKey) continue;
      if (
        !best ||
        activePerKey[i] < activePerKey[best.index - 1] ||
        (activePerKey[i] === activePerKey[best.index - 1] && (k.lastUsedAt || 0) < (best.lastUsedAt || 0))
      ) {
        best = k;
      }
    }
    return best;
  };

  const callWithKey = async (keyObj, task) => {
    const rawTaskModel = model ? String(model).trim().replace(/^google\//i, '') : '';
    const requestedModel = (rawTaskModel && /^gemini/i.test(rawTaskModel) && !DEAD_GEMINI_MODELS.has(rawTaskModel)) ? rawTaskModel : null;
    const modelsToTry = _buildModelsToTry(requestedModel, keyObj.key);
    const { systemInstruction, contents } = formatOpenAiToGemini(task.messages || []);
    const requestedMaxTokens = Number(task.max_tokens ?? max_tokens) > 0 ? Number(task.max_tokens ?? max_tokens) : 2048;
    const generationConfig = {
      temperature: _resolveTemperature(task.temperature ?? temperature, 0.2),
      maxOutputTokens: requestedMaxTokens,
    };
    if (_shouldUseJsonMode(task.jsonMode ?? jsonMode, task.messages || [])) {
      generationConfig.responseMimeType = 'application/json';
    }
    const body = {
      contents,
      generationConfig,
    };
    if (systemInstruction) body.systemInstruction = systemInstruction;

    let lastError = null;
    let rateLimitedModels = 0;
    for (const activeModel of modelsToTry) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent?key=${keyObj.key}`;
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), Number(task.timeoutMs || 28000));
      try {
        keyObj.lastUsedAt = Date.now();
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        clearTimeout(tm);
        const rawText = await res.text().catch(() => '');
        let data;
        try {
          data = JSON.parse(rawText);
        } catch (jsonErr) {
          throw new Error(`Gemini API returned non-JSON response (HTTP ${res.status}): ${String(rawText).slice(0, 200)}`);
        }

        if (!res.ok || data.error) {
          const errMsg = (data.error && data.error.message) || `HTTP ${res.status}`;
          const isRateLimit = res.status === 429 || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('Quota exceeded') || errMsg.includes('rate limit');
          if (isRateLimit) {
            _markModelCooldown(keyObj, activeModel, errMsg);
            rateLimitedModels++;
            lastError = new Error(errMsg);
            if (rateLimitedModels < modelsToTry.length) {
              continue; // Try next model on same key before marking key rate-limited
            }
            markKeyRateLimited(keyObj, 60000, errMsg);
            throw Object.assign(new Error(errMsg), { isRateLimit: true });
          }
          if (errMsg.includes('not found') || errMsg.includes('no longer available') || res.status === 503 || /high demand|unavailable|overloaded/i.test(errMsg)) {
            lastError = new Error(errMsg);
            continue;
          }
          keyObj.lastError = errMsg;
          throw new Error(`Gemini API error on Key #${keyObj.index}: ${errMsg}`);
        }

        const candidate = data.candidates && data.candidates[0];
        if (!candidate || !candidate.content || !candidate.content.parts || !candidate.content.parts[0]) {
          throw new Error('Gemini API returned an empty response.');
        }

        const outputText = candidate.content.parts.map(p => p.text || '').join('');
        keyObj.requestsToday++;
        return {
          text: outputText,
          model: activeModel,
          usage: data.usageMetadata
            ? {
                prompt_tokens: data.usageMetadata.promptTokenCount || 0,
                completion_tokens: data.usageMetadata.candidatesTokenCount || 0,
                total_tokens: data.usageMetadata.totalTokenCount || 0,
              }
            : null,
          provider: 'gemini',
          keyIndex: keyObj.index,
          keySuffix: keyObj.keySuffix,
        };
      } catch (err) {
        clearTimeout(tm);
        if (err.isRateLimit) throw err;
        if (err.name === 'AbortError' || err.message.includes('timeout')) {
          markKeyRateLimited(keyObj, 30000, 'Request timeout');
          throw Object.assign(new Error('Request timeout'), { isRateLimit: true });
        }
        lastError = err;
      }
    }
    if (lastError && (lastError.message.includes('high demand') || lastError.message.includes('503') || /unavailable|overloaded/i.test(lastError.message))) {
      throw Object.assign(lastError, { isRateLimit: true });
    }
    throw lastError || new Error('All Gemini models failed.');
  };

  const dispatchOne = async (task) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const keyObj = pickKey();
      if (!keyObj) break;
      activePerKey[keyObj.index - 1]++;
      try {
        return await callWithKey(keyObj, task);
      } catch (err) {
        if (!err.isRateLimit) throw err;
        // Rate-limit detected → release the slot and fail over to another key.
      } finally {
        activePerKey[keyObj.index - 1]--;
      }
    }
    if (typeof fallbackFn === 'function') {
      return fallbackFn(task);
    }
    throw new Error('All Gemini keys currently busy, rate-limited, or quota exhausted.');
  };

  const capacity = Math.max(1, (_keyStates.length || 1) * concurrencyPerKey);
  const workerCount = Math.max(1, Math.min(tasks.length, capacity));
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await dispatchOne(tasks[idx]);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

// ── Master Caller with OpenRouter Fallback ────────────────────
async function callGeminiWithFallback(opts = {}, openRouterFallbackFn) {
  try {
    if (_keyStates.length > 0 || opts.preferredKey) {
      return await callGeminiDirect(opts);
    }
  } catch (geminiErr) {
    console.warn(`[geminiPool] Gemini pool error (${geminiErr.message}) → Falling back to OpenRouter pool.`);
  }

  // Graceful Fallback to OpenRouter
  if (typeof openRouterFallbackFn === 'function') {
    return await openRouterFallbackFn(opts);
  }

  throw new Error('Gemini failed and no OpenRouter fallback function provided.');
}

// ── Health Snapshot for Dashboard & Keys Screen ──────────────
function getGeminiPoolHealth() {
  checkDailyReset();
  const queueA = _keyStates.filter(k => k.status === 'active' && k.requestsToday < k.dailyLimit);
  const queueB = _keyStates.filter(k => k.status === 'rate_limited' || k.status === 'exhausted' || k.requestsToday >= k.dailyLimit);
  const totalRequestsToday = _keyStates.reduce((sum, k) => sum + (k.requestsToday || 0), 0);
  const dailyCapacity = _keyStates.length * DAILY_LIMIT_PER_KEY;

  return {
    name: 'GEMINI_BURST_BAG',
    totalKeys: _keyStates.length,
    activeCount: queueA.length,
    queueACount: queueA.length,
    queueBCount: queueB.length,
    rateLimitedCount: _keyStates.filter(k => k.status === 'rate_limited').length,
    exhaustedCount: _keyStates.filter(k => k.status === 'exhausted' || k.requestsToday >= k.dailyLimit).length,
    totalRequestsToday,
    dailyCapacity,
    queueA: queueA.map(k => ({ index: k.index, keySuffix: k.keySuffix, status: k.status, requestsToday: k.requestsToday, dailyLimit: k.dailyLimit })),
    queueB: queueB.map(k => ({ index: k.index, keySuffix: k.keySuffix, status: k.status, requestsToday: k.requestsToday, rateLimitedUntil: k.rateLimitedUntil })),
    keys: _keyStates.map(k => ({
      index: k.index,
      keySuffix: k.keySuffix,
      status: k.status,
      requestsToday: k.requestsToday,
      dailyLimit: k.dailyLimit,
      lastUsedAt: k.lastUsedAt,
      lastError: k.lastError,
    })),
  };
}

module.exports = {
  callGeminiDirect,
  callGeminiMultimodal,
  callGeminiWithFallback,
  runParallelGemini,
  formatOpenAiToGemini,
  getGeminiPoolHealth,
  resolvePreferredGeminiKey,
  loadGeminiKeys,
  _keyStates,
};
