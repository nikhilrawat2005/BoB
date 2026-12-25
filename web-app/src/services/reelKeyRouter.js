/**
 * Reel Knowledge Web — Per-Work Key Router
 * ----------------------------------------
 * Assigns each distinct Reel Knowledge Web workload its own dedicated API key
 * (both in the OpenRouter Builder Key Loop and the Gemini Burst Pool) so no
 * single key carries the whole pipeline and swapping any work's key via .env
 * is a one-line change.
 *
 * When a work's primary key hits 402/429/timeout, it automatically rotates
 * through the rest of the OpenRouter Builder key loop (and Bob bag / Gemini
 * Burst Pool fallback) so ingestion never stalls mid-reel.
 */

const geminiPool = require('./geminiPoolService');
const {
  callOpenRouterDirect,
  runParallelOpenRouter,
  resolvePreferredOpenRouterKey,
  MODEL_ROLES,
} = require('./llmService');

const REEL_WORK_DEFS = {
  transcribe: {
    work: 'transcribe',
    label: 'Audio Speech-to-Text',
    defaultRole: 'vision',
    openRouterEnv: 'REEL_TRANSCRIBE_OPENROUTER_KEY',
    defaultOpenRouterSlot: '1',
    geminiEnv: 'REEL_TRANSCRIBE_GEMINI_KEY',
    defaultGeminiSlot: '1',
  },
  frames: {
    work: 'frames',
    label: 'Keyframe Vision OCR & Thumbnails',
    defaultRole: 'vision',
    openRouterEnv: 'REEL_FRAMES_OPENROUTER_KEY',
    defaultOpenRouterSlot: '2',
    geminiEnv: 'REEL_FRAMES_GEMINI_KEY',
    defaultGeminiSlot: '2',
  },
  extract: {
    work: 'extract',
    label: 'Structured Reel Extraction',
    defaultRole: 'research',
    openRouterEnv: 'REEL_EXTRACT_OPENROUTER_KEY',
    defaultOpenRouterSlot: '3',
    geminiEnv: 'REEL_EXTRACT_GEMINI_KEY',
    defaultGeminiSlot: '3',
  },
  enrich: {
    work: 'enrich',
    label: 'GitHub Repo & Website Summarization',
    defaultRole: 'research',
    openRouterEnv: 'REEL_ENRICH_OPENROUTER_KEY',
    defaultOpenRouterSlot: '4',
    geminiEnv: 'REEL_ENRICH_GEMINI_KEY',
    defaultGeminiSlot: '4',
  },
  plan: {
    work: 'plan',
    label: 'Knowledge Graph Merge Planning',
    defaultRole: 'review',
    openRouterEnv: 'REEL_PLAN_OPENROUTER_KEY',
    defaultOpenRouterSlot: '5',
    geminiEnv: 'REEL_PLAN_GEMINI_KEY',
    defaultGeminiSlot: '5',
  },
  merge: {
    work: 'merge',
    label: 'Node Study Guide Synthesis',
    defaultRole: 'research',
    openRouterEnv: 'REEL_MERGE_OPENROUTER_KEY',
    defaultOpenRouterSlot: '6',
    geminiEnv: 'REEL_MERGE_GEMINI_KEY',
    defaultGeminiSlot: '6',
  },
  chat: {
    work: 'chat',
    label: 'Mind Map Q&A & Mentor Chat',
    defaultRole: 'chat',
    openRouterEnv: 'REEL_CHAT_OPENROUTER_KEY',
    defaultOpenRouterSlot: '7',
    geminiEnv: 'REEL_CHAT_GEMINI_KEY',
    defaultGeminiSlot: '7',
  },
};

function isBuilderOpenRouterEnabled() {
  return String(process.env.REEL_USE_BUILDER_OPENROUTER ?? 'true').trim().toLowerCase() !== 'false';
}

function getWorkConfig(work) {
  const def = REEL_WORK_DEFS[work] || REEL_WORK_DEFS.extract;
  // Only pin to a specific slot if explicitly overridden via .env;
  // otherwise return null so calls distribute turn-by-turn across ALL keys in the unified bag.
  const openRouterHint = (process.env[def.openRouterEnv] || '').trim() || null;
  const geminiHint = (process.env[def.geminiEnv] || '').trim() || null;
  return {
    ...def,
    openRouterHint,
    geminiHint,
  };
}

/**
 * Execute a text/reasoning LLM work for Reel Knowledge Web.
 * Primary: Unified OpenRouter Key Bag (turn-by-turn round-robin across all keys).
 * Fallback: Gemini Burst Pool (turn-by-turn round-robin across all Gemini keys).
 */
async function callReelLLM(work, opts = {}) {
  const cfg = getWorkConfig(work);
  const {
    role = cfg.defaultRole,
    messages,
    model,
    temperature,
    max_tokens,
    timeoutMs = 20000,
    totalBudgetMs = 35000,
    jsonMode = (work !== 'chat'),
    preferredKey = cfg.openRouterHint,
    pinnedKeyObj = null,
  } = opts;

  const useBuilderOpenRouter = isBuilderOpenRouterEnabled();
  const openRouterOpts = {
    role,
    persona: 'builder',
    preferredKey,
    pinnedKeyObj,
    messages,
    model,
    temperature,
    max_tokens,
    timeoutMs,
    totalBudgetMs,
  };

  if (useBuilderOpenRouter) {
    try {
      return await callOpenRouterDirect(openRouterOpts);
    } catch (orErr) {
      console.warn(`[reelKeyRouter:${cfg.work}] OpenRouter loop failed (${orErr.message}) -> falling back to Gemini pool`);
      return await geminiPool.callGeminiDirect({
        messages,
        model: undefined, // let geminiPool pick active Gemini model
        temperature,
        max_tokens,
        jsonMode,
        timeoutMs: Math.min(Math.max(timeoutMs, 20000), 25000),
        totalBudgetMs: 45000,
        preferredKey: cfg.geminiHint,
      });
    }
  }

  return await geminiPool.callGeminiWithFallback(
    {
      messages,
      model,
      temperature,
      max_tokens,
      jsonMode,
      timeoutMs,
      preferredKey: cfg.geminiHint,
    },
    () => callOpenRouterDirect(openRouterOpts)
  );
}

/**
 * Distribute a batch of Reel LLM tasks directly across ALL active keys in parallel.
 */
async function callReelBatchLLM(work, tasks = [], opts = {}) {
  const cfg = getWorkConfig(work);
  const {
    role = cfg.defaultRole,
    model,
    concurrencyPerKey = 1,
    timeoutMs = 22000,
  } = opts;

  if (!Array.isArray(tasks) || tasks.length === 0) return [];
  if (isBuilderOpenRouterEnabled()) {
    return await runParallelOpenRouter(tasks, {
      role,
      persona: 'builder',
      model,
      concurrencyPerKey,
      timeoutMs,
      geminiFallback: true,
    });
  }
  return await geminiPool.runParallelGemini(tasks, {
    model,
    concurrencyPerKey,
    fallbackFn: (task) => callOpenRouterDirect({ role, persona: 'builder', ...task }),
  });
}

/**
 * Execute a visual frame OCR / image analysis work for Reel Knowledge Web.
 * Uses OpenRouter Builder Key Loop (dedicated `frames` key) when enabled,
 * with automatic fallback to Gemini Multimodal Burst Pool (`frames` key).
 */
async function callReelVision(work = 'frames', {
  systemPrompt = '',
  prompt = '',
  mediaParts = [],
  imageUrls = [],
  model,
  temperature = 0.1,
  max_tokens = 2500,
  jsonMode = false,
  timeoutMs = 30000,
} = {}) {
  const cfg = getWorkConfig(work);
  const resolvedImages = imageUrls.length > 0
    ? imageUrls
    : (mediaParts || [])
        .filter((p) => p && String(p.mimeType || '').startsWith('image/') && p.data)
        .map((p) => `data:${p.mimeType};base64,${p.data}`);

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });

  const openRouterVision = () => callOpenRouterDirect({
    role: 'vision',
    persona: 'builder',
    preferredKey: cfg.openRouterHint,
    messages,
    imageUrls: resolvedImages,
    model: model || MODEL_ROLES.vision,
    temperature,
    max_tokens,
    timeoutMs,
    totalBudgetMs: 36000,
  });

  if (isBuilderOpenRouterEnabled() && resolvedImages.length > 0) {
    try {
      return await openRouterVision();
    } catch (orErr) {
      console.warn(`[reelKeyRouter:${cfg.work}] OpenRouter Builder vision loop failed (${orErr.message}) -> falling back to Gemini slot ${cfg.geminiHint}`);
      return await geminiPool.callGeminiMultimodal({
        systemPrompt,
        prompt,
        mediaParts,
        model: 'gemini-3.8-flash',
        temperature,
        max_tokens,
        jsonMode,
        timeoutMs: Math.min(timeoutMs, 24000),
        preferredKey: cfg.geminiHint,
      });
    }
  }

  return await geminiPool.callGeminiMultimodal({
    systemPrompt,
    prompt,
    mediaParts,
    model: 'gemini-3.8-flash',
    temperature,
    max_tokens,
    jsonMode,
    timeoutMs,
    preferredKey: cfg.geminiHint,
    openRouterFallbackFn: openRouterVision,
  });
}

/**
 * Execute audio speech-to-text for Reel Knowledge Web (`transcribe` work).
 * Supports Gemini dedicated slot + OpenRouter Builder input_audio loop fallback
 * (or OpenRouter-first when REEL_AUDIO_PREFER_OPENROUTER=true).
 */
async function callReelAudio({
  systemPrompt = '',
  prompt = '',
  audioBase64,
  mimeType = 'audio/mp3',
  temperature = 0.05,
  max_tokens = 3000,
  timeoutMs = 40000,
} = {}) {
  const cfg = getWorkConfig('transcribe');
  const format = String(mimeType || 'audio/mp3').split('/')[1]?.replace('mpeg', 'mp3') || 'mp3';
  const audioMessages = [];
  if (systemPrompt) audioMessages.push({ role: 'system', content: systemPrompt });
  audioMessages.push({ role: 'user', content: prompt });

  const envAudioModel = (process.env.REEL_AUDIO_OPENROUTER_MODEL || '').trim();
  const audioOrModel = (!envAudioModel || /gemini-2\.5-flash$/i.test(envAudioModel))
    ? 'google/gemini-3.8-flash'
    : envAudioModel;

  const openRouterAudio = () => callOpenRouterDirect({
    role: 'vision',
    persona: 'builder',
    preferredKey: cfg.openRouterHint,
    messages: audioMessages,
    audioParts: [{ data: audioBase64, format }],
    model: audioOrModel,
    temperature,
    max_tokens,
    timeoutMs: Math.min(timeoutMs, 30000),
    totalBudgetMs: 38000,
  });

  const preferOpenRouterAudio = String(process.env.REEL_AUDIO_PREFER_OPENROUTER || 'false').trim().toLowerCase() === 'true';
  if (preferOpenRouterAudio && isBuilderOpenRouterEnabled()) {
    try {
      return await openRouterAudio();
    } catch (orErr) {
      console.warn(`[reelKeyRouter:transcribe] OpenRouter audio failed (${orErr.message}) -> falling back to Gemini slot ${cfg.geminiHint}`);
    }
  }

  return await geminiPool.callGeminiMultimodal({
    systemPrompt,
    prompt,
    mediaParts: [{ mimeType, data: audioBase64 }],
    model: 'gemini-3.8-flash',
    temperature,
    max_tokens,
    jsonMode: true,
    timeoutMs,
    preferredKey: cfg.geminiHint,
    openRouterFallbackFn: isBuilderOpenRouterEnabled() ? openRouterAudio : null,
  });
}

/**
 * Safe masked summary of which dedicated key each Reel Knowledge Web work uses.
 */
function getReelWorkKeyMap() {
  const builderEnabled = isBuilderOpenRouterEnabled();
  return Object.keys(REEL_WORK_DEFS).map((work) => {
    const cfg = getWorkConfig(work);
    const orKey = cfg.openRouterHint
      ? resolvePreferredOpenRouterKey('builder', cfg.openRouterHint, { allowCooldown: true })
      : null;
    const gemKey = cfg.geminiHint
      ? geminiPool.resolvePreferredGeminiKey(cfg.geminiHint)
      : null;
    return {
      work: cfg.work,
      label: cfg.label,
      primaryProvider: work === 'transcribe' && String(process.env.REEL_AUDIO_PREFER_OPENROUTER || 'false').toLowerCase() !== 'true'
        ? 'gemini -> unified_openrouter_bag'
        : (builderEnabled ? 'unified_openrouter_bag (turn-by-turn) -> gemini' : 'gemini (turn-by-turn) -> unified_openrouter_bag'),
      openRouterEnv: cfg.openRouterEnv,
      openRouterConfiguredHint: cfg.openRouterHint || 'turn-by-turn',
      openRouterKeyId: orKey ? orKey.keyId : 'ROTATING',
      openRouterLast4: orKey ? orKey.last4 : null,
      openRouterStatus: orKey ? orKey.status : 'rotating',
      geminiEnv: cfg.geminiEnv,
      geminiConfiguredHint: cfg.geminiHint || 'turn-by-turn',
      geminiKeyIndex: gemKey ? gemKey.index : null,
      geminiLast4: gemKey ? gemKey.keySuffix : null,
      geminiStatus: gemKey ? gemKey.status : 'rotating',
    };
  });
}

module.exports = {
  REEL_WORK_DEFS,
  isBuilderOpenRouterEnabled,
  getWorkConfig,
  callReelLLM,
  callReelBatchLLM,
  callReelVision,
  callReelAudio,
  getReelWorkKeyMap,
};
