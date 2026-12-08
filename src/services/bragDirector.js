'use strict';

/**
 * Autonomous Multimodal Director & Scene Composer for Bob /brag
 * -------------------------------------------------------------------
 * Translates captured site truth / GitHub codebase context + bundled audio cues
 * into studio-grade Hyperframes films via 3 bounded phases (<45s each):
 *  1. planBragFilm()              — Multimodal Vision inspection -> SPEC.md, brag-plan.md, sceneSpecs
 *  2. composeBragScenesInParallel — Parallel per-scene HTML/CSS/GSAP + motion.json via 22-key pool
 *  3. reviewBragRenderWithVision  — Multimodal QA over review-*.jpg + checkReport -> surgical repairs
 */

const vm = require('vm');
const llmService = require('./llmService');
const geminiPool = require('./geminiPoolService');
const bragTemplates = require('./bragTemplates');
const {
  HYPERFRAMES_CRAFT_RULES,
  VISION_DIRECTOR_RUBRIC,
  getToneProfile,
  formatSfxCatalogForPrompt,
  sanitizeSceneHtml,
  buildValidMotionJson,
  snapTimestampToCues,
  buildAudioClipsHtml,
  assembleCompositionIndexHtml,
  flattenCheckFindings
} = require('./bragSkillsKnowledge');

function extractJsonObject(rawText) {
  let s = String(rawText || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    s = s.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(s);
  } catch (_) {
    // Attempt cleanup of common trailing commas inside LLM JSON
    const cleaned = s.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(cleaned);
  }
}

async function callVisionMultimodal({ systemPrompt, userText, images = [], max_tokens = 4096, temperature = 0.25 }) {
  const userContent = [{ type: 'text', text: userText }];
  // Cap attached visual sheets to 3 crisp images to prevent payload bloat/timeouts on burst keys
  for (const img of (images || []).slice(0, 3)) {
    if (!img || !img.base64) continue;
    const mime = img.mimeType || 'image/jpeg';
    if (img.label) userContent.push({ type: 'text', text: `[Attached Visual: ${img.label}]` });
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${mime};base64,${img.base64}` }
    });
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent }
  ];

  // Use Gemini 3 Flash Preview primary + free high-capacity Vision/Code OpenRouter fallback (`nvidia/nemotron-3.5-super-vl:free`)
  const visionOrFallbackModel = 'nvidia/nemotron-3.5-super-vl:free';
  const res = await geminiPool.callGeminiWithFallback(
    {
      messages,
      model: 'gemini-3-flash-preview',
      temperature,
      max_tokens,
      jsonMode: true,
      timeoutMs: 34000,
      totalBudgetMs: 75000
    },
    () =>
      llmService.callLLM({
        preferOpenRouter: true,
        model: visionOrFallbackModel,
        role: 'vision',
        messages,
        temperature,
        max_tokens: Math.min(max_tokens, 3600),
        timeoutMs: 32000,
        totalBudgetMs: 36000
      })
  );

  return res?.text || '';
}

function unescapeJsonStringFragment(s) {
  let out = String(s || '');
  if (out.includes('\\n') || out.includes('\\"') || out.includes('\\t')) {
    out = out
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\//g, '/')
      .replace(/\\\\/g, '\\')
      .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  return out;
}

function validateSceneScriptsRunnable(html) {
  const scripts = [...String(html || '').matchAll(/<script\b(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!scripts.length) return false;
  for (const m of scripts) {
    try {
      new vm.Script(m[1]);
    } catch (_) {
      return false;
    }
  }
  if (/^\s*\\n|\\n\s*\./m.test(html)) return false;
  return /window\.__timelines/.test(html);
}

function parseOrSalvageScenePayload(rawText, specId) {
  try {
    const parsed = extractJsonObject(rawText);
    if (parsed && parsed.html) return parsed;
  } catch (_) {}

  // Recover <template>...</template> even if LLM broke outer JSON escaping mid-string
  const tplMatch = String(rawText || '').match(/<template\b[^>]*>[\s\S]*?<\/template>/i);
  if (tplMatch) {
    const cleanTpl = unescapeJsonStringFragment(tplMatch[0]);
    if (/<template\b/i.test(cleanTpl) && /<\/template>/i.test(cleanTpl)) {
      return { id: specId, html: cleanTpl, motionJson: null, sfxCues: [] };
    }
  }
  return null;
}

function normalizeSceneDurationsToBeats(rawScenes, totalDuration, musicCues, toneProfile) {
  const minCount = toneProfile.sceneRange[0];
  const maxCount = toneProfile.sceneRange[1];
  let scenes = Array.isArray(rawScenes) ? rawScenes.filter((s) => s && (s.headline || s.id)).slice(0, maxCount) : [];

  if (scenes.length < Math.min(3, minCount)) {
    return bragTemplates.buildFallbackPlanScenes(totalDuration, toneProfile.id);
  }

  // Clamp and proportionally normalize scene durations so they cleanly sum to exact totalDuration
  const rawDurs = scenes.map((s) => Math.max(1.2, Math.min(8.5, Number(s.duration || 4))));
  const rawSum = rawDurs.reduce((a, b) => a + b, 0) || totalDuration;
  const scaled = rawDurs.map((d) => Number(((d / rawSum) * totalDuration).toFixed(2)));

  // Enforce >= 2.0s hold for last outro scene cleanly
  if (scaled.length >= 2 && scaled[scaled.length - 1] < 2.2) {
    const deficit = Number((2.4 - scaled[scaled.length - 1]).toFixed(2));
    scaled[scaled.length - 1] = 2.4;
    const maxIdx = scaled.slice(0, -1).reduce((best, v, idx, arr) => (v > arr[best] ? idx : best), 0);
    if (scaled[maxIdx] - deficit >= 1.4) scaled[maxIdx] = Number((scaled[maxIdx] - deficit).toFixed(2));
  }

  // Compute start & snap internal cut boundaries to strong music cues within +/-0.15s
  const out = [];
  let cursor = 0;
  for (let i = 0; i < scenes.length; i += 1) {
    const s = scenes[i];
    const start = Number(cursor.toFixed(2));
    let end = i === scenes.length - 1 ? totalDuration : Number((cursor + scaled[i]).toFixed(2));
    if (i < scenes.length - 1 && musicCues) {
      const snappedEnd = snapTimestampToCues(end, musicCues);
      if (snappedEnd - start >= 1.2 && totalDuration - snappedEnd >= 1.5) {
        end = snappedEnd;
      }
    }
    const dur = Number((end - start).toFixed(2));
    cursor = end;
    const cleanId = String(s.id || `scene-${i + 1}`)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || `scene-${i + 1}`;
    out.push({
      ...s,
      id: cleanId,
      start,
      duration: Math.max(1.0, dur)
    });
  }
  return out;
}

/* ============================================================================
 * PHASE 1: MULTIMODAL VISION DIRECTOR PLANNING & SPEC
 * ========================================================================== */

async function planBragFilm({
  targetUrl,
  tone = 'cinematic',
  customTone = '',
  customPrompt = '',
  format = 'landscape',
  durationSec = 20,
  noMusic = false,
  noSfx = false,
  siteMeta = {},
  musicCuesMap = {}
}) {
  const toneProfile = getToneProfile(tone);
  const isVertical = format === 'vertical';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const musicStemsSummary = Object.values(musicCuesMap || {}).map((c) => ({
    stem: c.stem,
    tempo: c.tempo,
    strongCues: (c.strongCues || []).slice(0, 24),
    beats: (c.beats || []).slice(0, 36)
  }));

  const assetInventory = (siteMeta.showcaseImages || []).map((a) => ({
    src: a.src,
    dimensions: `${a.width}x${a.height}`,
    aspectRatio: a.aspectRatio,
    description: a.description
  }));

  const svgInventory = (siteMeta.brandSvgs || []).slice(0, 10).map((s) => ({
    src: s.src,
    description: s.description
  }));

  const sysPrompt = `You are a Principal Film & Creative Director creating a ${durationSec}s launch film (${width}x${height} ${format}) for a real product/brand.
Analyze the ATTACHED SCREENSHOTS & ASSET CONTACT SHEETS visually alongside extracted metadata, design system tokens, user flows, and music beat cues.

CRITICAL RESPONSIBILITIES:
1. INSPECT VISUALLY FIRST: Look at the actual screenshots and contact sheet images! Verify light vs. dark palette, exact accent hue, photography tone, UI surfaces, real interactive features (configurators, builders, CLI/terminal, charts, dashboards, catalogs), and exact brand wordmark/logo.
2. NEVER USE BANNED CLICHÉS: Do NOT create 4 identical dark slides with blurry background photos + pill chips. Preserve light-mode sites in crisp light grounds, or use extracted section grounds (\`sectionGrounds\`).
3. INTERACTIVE PRODUCT STORY: If the site/repo contains an interactive builder, live workflow, configurator, API, or multi-step user experience, make one core scene a simulated live interaction (\`entry -> animated cursor/typing -> live state click -> result counter/CTA morph\`) matching authentic site CSS tokens!
4. GROUND EVERY NUMBER & IMAGE: Never invent metrics/prices/testimonials. Explicitly pair each scene's \`heroAssetSrc\` and \`secondaryAssetSrcs\` with exact verified paths from ASSET INVENTORY matching subject description & orientation!
5. BEAT LOCK & CONCISE READING MATH: Plan ${toneProfile.sceneRange[0]}-${toneProfile.sceneRange[1]} scenes summing to EXACTLY ${durationSec}s, locking scene boundaries onto music \`strongCues\`, keeping copy concise (sublines <= 8 words so every line holds >= \`0.5 + 0.3 * words\` at full opacity!), NEVER repeating Scene 1's headline in Outro (Outro uses brand name + crisp distinct domain CTA holding >= 2.2s!).
6. CLEAN SOCIAL COPY: Match \`shareCopy\` strictly to requested tone (${toneProfile.id}) without spammy emoji clutter unless requested.`;

  const userPayloadText = `TARGET: ${targetUrl} (${siteMeta.sourceType || 'website'})
BRAND: ${siteMeta.brandName || siteMeta.title || ''}
TAGLINE: ${siteMeta.tagline || ''}
REQUESTED TONE: ${toneProfile.id} (${toneProfile.label}) — ${toneProfile.description}
${customTone ? `CUSTOM TONE DIRECTION: ${customTone}` : ''}
${customPrompt ? `USER CREATIVE BRIEF / MUST-SHOWS: ${customPrompt}` : ''}

DESIGN SYSTEM & COLOR TOKENS (extracted directly from DOM/CSS):
${JSON.stringify({
    colorScheme: siteMeta.palette?.colorScheme,
    primaryBg: siteMeta.palette?.background,
    sectionGrounds: siteMeta.palette?.sectionGrounds,
    text: siteMeta.palette?.text,
    accent: siteMeta.palette?.accent,
    secondaryAccent: siteMeta.palette?.secondaryAccent,
    rawColors: siteMeta.palette?.rawColors,
    identifiedFonts: siteMeta.fonts,
    designStyles: siteMeta.palette?.designStyles,
    logoSrc: siteMeta.logoSrc
  }, null, 2)}

SITE HEADINGS & CTAs:
${JSON.stringify({ headings: siteMeta.headings, ctas: siteMeta.ctas }, null, 2)}

EXTRACTED REAL COPY / CATALOG / FACTS:
${String(siteMeta.visibleText || '').slice(0, 2600)}
${siteMeta.codeSnippets?.length ? `\nKEY CODE SNIPPETS:\n${siteMeta.codeSnippets.slice(0, 4).map((c) => `--- ${c.file} ---\n${c.snippet.slice(0, 900)}`).join('\n')}` : ''}

GROUNDED ASSET INVENTORY (ONLY cite these paths!):
Images: ${JSON.stringify(assetInventory, null, 2)}
SVGs: ${JSON.stringify(svgInventory)}

AVAILABLE MUSIC TRACKS & CUES (${noMusic ? 'MUTED BY USER' : 'pick BEST trackStem & lock cuts'}):
${JSON.stringify(musicStemsSummary, null, 2)}

RETURN VALID JSON ONLY with exact shape:
{
  "musicStem": "exact-stem-id-from-available-music",
  "musicVolume": ${toneProfile.musicVolume},
  "palette": {
    "colorScheme": "light|dark",
    "primaryBg": "#hex",
    "sectionGrounds": ["#hex1", "#hex2", "#hex3"],
    "text": "#hex",
    "accent": "#hex",
    "secondaryAccent": "#hex"
  },
  "chosenFonts": {
    "display": "Exact primary display font family from identifiedFonts",
    "sans": "Exact sans UI font family from identifiedFonts",
    "mono": "monospace"
  },
  "specMd": "Concise markdown SPEC.md covering exact palette, font stack, numeric aspect/duration targets, interactive flow breakdown, factual constraints, SFX/music cue targets.",
  "bragPlanMd": "Markdown /brag launch plan answering: what it is, audience, hook, core flow, proof metrics, visual aesthetic, sound architecture, scene beat sheet.",
  "compositionBriefMd": "Shared CSS/motion engineering spec for scene authors (ground colors per scene, exact card/button glass or flat token styling, headline reveal styles, audio-reactive motif).",
  "shareCopy": "Ready-to-post authentic social launch copy (2-4 punchy lines matching tone + URL, zero AI slop).",
  "sceneSpecs": [
    {
      "id": "hook",
      "duration": 3.5,
      "beatGoal": "Sharp category tension & brand hook in first 2s",
      "groundBg": "#hex",
      "textColor": "#hex",
      "accentColor": "#hex",
      "eyebrow": "SHORT GROUNDED EYEBROW",
      "headline": "Crisp max 6-9 word headline",
      "subline": "Optional concise grounded line",
      "factualData": ["exact grounded metric/item 1", "item 2"],
      "layoutConcept": "Exact visual layout: split editorial / full-bleed product / simulated interactive flow UI / dual origins comparison / clean outro lockup",
      "interactiveFlow": "Null OR exact simulated cursor/click/type sequence & UI state transition",
      "animationPlan": "Exact entrance/exit motion curves & choreography (vary across scenes!)",
      "transitionIn": "hard-cut | iris-reveal | wipe-left | zoom-through | morph",
      "heroAssetSrc": "exact/path/from/inventory or empty string",
      "secondaryAssetSrcs": ["exact/path/if/needed"]
    }
  ]
}`;

  let plan = null;
  try {
    const raw = await callVisionMultimodal({
      systemPrompt: sysPrompt,
      userText: userPayloadText,
      images: siteMeta.visualSheets || [],
      max_tokens: 4500,
      temperature: 0.3
    });
    plan = extractJsonObject(raw);
  } catch (err) {
    console.warn('[bragDirector] planBragFilm vision fallback to deterministic plan:', err.message);
  }

  // Fallback gracefully if Vision LLM pool completely unavailable
  if (!plan || !Array.isArray(plan.sceneSpecs) || plan.sceneSpecs.length === 0) {
    return bragTemplates.buildFallbackPlan({
      targetUrl,
      toneProfile,
      customPrompt,
      durationSec,
      siteMeta,
      musicCuesMap
    });
  }

  const chosenStem = musicCuesMap[plan.musicStem]
    ? plan.musicStem
    : (musicCuesMap[toneProfile.musicStem] ? toneProfile.musicStem : Object.keys(musicCuesMap)[0] || toneProfile.musicStem);
  const cues = musicCuesMap[chosenStem] || null;

  const sceneSpecs = normalizeSceneDurationsToBeats(plan.sceneSpecs, durationSec, cues, toneProfile);

  return {
    musicStem: chosenStem,
    musicVolume: toneProfile.id === 'deadpan'
      ? Math.max(0.12, Math.min(0.22, Number(plan.musicVolume || 0.17)))
      : Math.max(0.26, Math.min(0.42, Number(plan.musicVolume || toneProfile.musicVolume))),
    palette: {
      colorScheme: plan.palette?.colorScheme || siteMeta.palette?.colorScheme || 'dark',
      primaryBg: plan.palette?.primaryBg || siteMeta.palette?.background || '#0E1420',
      sectionGrounds: Array.isArray(plan.palette?.sectionGrounds) && plan.palette.sectionGrounds.length
        ? plan.palette.sectionGrounds
        : (siteMeta.palette?.sectionGrounds || [siteMeta.palette?.background || '#0E1420']),
      text: plan.palette?.text || siteMeta.palette?.text || '#F6EFE2',
      accent: plan.palette?.accent || siteMeta.palette?.accent || '#DF7F25',
      secondaryAccent: plan.palette?.secondaryAccent || siteMeta.palette?.secondaryAccent || '#FFD59E'
    },
    chosenFonts: {
      display: plan.chosenFonts?.display || siteMeta.fonts?.[0] || 'Fraunces',
      sans: plan.chosenFonts?.sans || siteMeta.fonts?.[1] || siteMeta.fonts?.[0] || 'Inter',
      mono: plan.chosenFonts?.mono || 'ui-monospace, SFMono-Regular, Menlo, monospace'
    },
    specMd: String(plan.specMd || ''),
    bragPlanMd: String(plan.bragPlanMd || ''),
    compositionBriefMd: String(plan.compositionBriefMd || ''),
    shareCopy: String(plan.shareCopy || `${siteMeta.brandName || siteMeta.title} — ${targetUrl}`),
    sceneSpecs
  };
}

/* ============================================================================
 * PHASE 2: PARALLEL FRONTIER MULTI-SCENE COMPOSITION
 * ========================================================================== */

function buildSceneAuthorMessages({
  scene,
  sceneIndex,
  totalScenes,
  width,
  height,
  isVertical,
  toneProfile,
  plan,
  siteMeta,
  musicCues,
  sfxCatalogText,
  noSfx
}) {
  const localStrongCues = (musicCues?.strongCues || [])
    .filter((t) => t >= scene.start - 0.1 && t <= scene.start + scene.duration + 0.1)
    .map((t) => Number(Math.max(0, t - scene.start).toFixed(2)));
  const localBeats = (musicCues?.beats || [])
    .filter((t) => t >= scene.start - 0.05 && t <= scene.start + scene.duration + 0.05)
    .map((t) => Number(Math.max(0, t - scene.start).toFixed(2)));

  // Collect ONLY assets valid for this site & scene so LLM never hallucinates paths
  const validAssets = new Map();
  if (siteMeta.logoSrc) validAssets.set(siteMeta.logoSrc, `Logo mark (${siteMeta.brandName || ''})`);
  for (const a of siteMeta.showcaseImages || []) {
    validAssets.set(a.src, `${a.width}x${a.height} ar=${a.aspectRatio} — ${a.description}`);
  }
  for (const s of siteMeta.brandSvgs || []) {
    validAssets.set(s.src, `SVG — ${s.description}`);
  }

  const assetLines = [...validAssets.entries()]
    .slice(0, 24)
    .map(([src, desc]) => `  - "${src}": ${desc}`)
    .join('\n');

  const designStylesSnippet = JSON.stringify({
    cards: (siteMeta.palette?.designStyles?.cards || []).slice(0, 2),
    buttons: (siteMeta.palette?.designStyles?.buttons || []).slice(0, 2),
    typography: (siteMeta.palette?.designStyles?.typography || []).slice(0, 4)
  }, null, 2);

  const maxWords = Math.max(4, Math.floor((Number(scene.duration || 4) - 1.0) / 0.35));

  const systemPrompt = `You are a Principal Motion Graphics & Frontend Engineer writing ONE bespoke Hyperframes scene file (\`compositions/${scene.id}.html\`) plus its \`motionJson\` assertions and grounded \`sfxCues\`.

${HYPERFRAMES_CRAFT_RULES}

CRITICAL SUB-COMPOSITION CONTRACT & ZERO-DEFECT CHECKLIST:
- Return ONLY JSON with exact keys: \`{ "id": "${scene.id}", "html": "<template>...</template>", "motionJson": {...}, "sfxCues": [...] }\`.
- Wrap everything INSIDE \`<template> ... </template>\`:
  1. \`<style>\` styling \`#root { position: relative; inset: 0; width: 100%; height: 100%; overflow: hidden; background: ${scene.groundBg || plan.palette.primaryBg}; color: ${scene.textColor || plan.palette.text}; }\` (NEVER use a class on the root div!). ZERO CSS \`transition:\` rules! Use \`font-size >= 28px\` on EVERY visible text element (pills, eyebrows, badges, table labels, sublines)!
  2. \`<div id="root" data-composition-id="${scene.id}" data-width="${width}" data-height="${height}">...</div>\`.
  3. **ZERO EMPTY CUT FLASH**: At \`t = 0.00s\`, the background AND primary anchor / headline MUST already be emerging (\`opacity: 0.85 -> 1\` or fast transform starting \`0.00s\`, fully crisp by \`<= 0.32s\`) so frame 0 of the cut is NEVER blank!
  4. **NO STACKED OPAQUE OCCLUSION**: When swapping interactive cards in the same visual slot, tween inactive cards with \`autoAlpha: 0\` (or render inside separate non-overlapping cells) so hidden text/cards never trigger \`text_occluded\`!
  5. **INLINE VECTOR SVGS ONLY**: NEVER put \`data:image/svg+xml\` inside \`<img src>\` — write crisp inline \`<svg>...</svg>\` directly in HTML!
  6. Keep copy under ~${maxWords} words total per text block so every reader finishes comfortably with zero \`line_unread\` warnings!
  7. \`<script>\` inside \`</template>\` creates \`const tl = gsap.timeline({ paused: true });\` and assigns \`window.__timelines['${scene.id}'] = tl;\`!
${isVertical ? '- VERTICAL 9:16 SAFE ZONE: Keep ALL readable headlines, cards, cursors, CTAs inside top: 300px..1220px, left: 120px..870px (and below y=840 keep right <= 760px)!' : ''}`;

  const userPrompt = `PROJECT: ${siteMeta.brandName || siteMeta.title} (${siteMeta.url || ''})
CANVAS: ${width}x${height} (${isVertical ? 'vertical 9:16' : 'landscape 16:9'}) @ 30fps
TONE: ${toneProfile.id} (${toneProfile.label}) — ${toneProfile.motionStyle} | Transitions: ${toneProfile.transitionStyle}
SHARED SPEC & DESIGN TOKENS:
Palette: ${JSON.stringify(plan.palette)}
Fonts: ${JSON.stringify(plan.chosenFonts)}
Real Site Surface CSS Styles:
${designStylesSnippet}
Brief Notes: ${String(plan.compositionBriefMd || '').slice(0, 1200)}

THIS SCENE (${sceneIndex + 1} of ${totalScenes}):
- ID: "${scene.id}"
- Global Start: ${scene.start}s | Exact Duration: ${scene.duration}s
- Local Strong Cues (relative to 0s inside THIS scene): ${JSON.stringify(localStrongCues)}
- Local Beats (relative to 0s inside THIS scene): ${JSON.stringify(localBeats)}
- Beat Goal: ${scene.beatGoal}
- Ground Color: ${scene.groundBg || plan.palette.primaryBg} | Text Color: ${scene.textColor || plan.palette.text} | Accent: ${scene.accentColor || plan.palette.accent}
- Eyebrow: "${scene.eyebrow || ''}"
- Headline: "${scene.headline || ''}"
- Subline: "${scene.subline || ''}"
- Factual Grounded Data: ${JSON.stringify(scene.factualData || [])}
- Visual Layout & Composition Concept: ${scene.layoutConcept || ''}
- Interactive Simulated Flow (if any): ${scene.interactiveFlow || 'None — focus on clean visual choreography'}
- Animation Plan & Transition: ${scene.animationPlan || ''} (Transition in: ${scene.transitionIn || 'clean-cut'})
- Primary Hero Asset: "${scene.heroAssetSrc || ''}"
- Secondary Assets: ${JSON.stringify(scene.secondaryAssetSrcs || [])}

AVAILABLE GROUNDED ASSETS ON DISK (ONLY cite from this list; preserve exact orientation/aspect ratio via object-fit: cover or contain appropriately):
${assetLines || '  - (No raster images — craft rich typographic / SVG / authentic UI / terminal / vector visual showcase!)'}

${noSfx ? 'SFX DISABLED BY USER — return "sfxCues": [].' : `AVAILABLE SFX FILES ON DISK (times MUST be relative 0..${scene.duration}s, aligned to gestures/reveals/transitions; durations <= file max):\n${sfxCatalogText}`}

Return JSON ONLY:
{
  "id": "${scene.id}",
  "html": "<template>...</template>",
  "motionJson": {
    "composition": "${scene.id}",
    "duration": ${scene.duration},
    "elements": [
      { "selector": ".s-${scene.id}-title", "appearsBy": 0.45, "staysInFrame": true, "label": "Primary headline" }
    ]
  },
  "sfxCues": [
    { "start": 0.0, "src": "impact/impactSoft_medium_001.ogg", "duration": 0.18, "volume": 0.62, "reason": "scene entry hit" }
  ]
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];
}

async function composeBragScenesInParallel({
  targetUrl,
  tone = 'cinematic',
  format = 'landscape',
  durationSec = 20,
  noMusic = false,
  noSfx = false,
  musicDestRel = '',
  musicCues = null,
  siteMeta = {},
  plan = {}
}) {
  const toneProfile = getToneProfile(tone);
  const isVertical = format === 'vertical';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;
  const sceneSpecs = Array.isArray(plan.sceneSpecs) && plan.sceneSpecs.length
    ? plan.sceneSpecs
    : bragTemplates.buildFallbackPlanScenes(durationSec, toneProfile.id);

  const sfxCatalogText = formatSfxCatalogForPrompt(toneProfile.id);
  const tasks = sceneSpecs.map((scene, idx) => ({
    messages: buildSceneAuthorMessages({
      scene,
      sceneIndex: idx,
      totalScenes: sceneSpecs.length,
      width,
      height,
      isVertical,
      toneProfile,
      plan,
      siteMeta,
      musicCues,
      sfxCatalogText,
      noSfx
    }),
    temperature: 0.42,
    max_tokens: 7200
  }));

  const builderFallbackModel = 'nvidia/nemotron-3-ultra-550b-a55b:free';
  const dispatchSceneSafely = async (task, idx) => {
    if (idx > 0) await new Promise((r) => setTimeout(r, idx * 250));
    return geminiPool.callGeminiWithFallback(
      {
        messages: task.messages,
        model: 'gemini-3-flash-preview',
        temperature: task.temperature ?? 0.4,
        max_tokens: 4800,
        jsonMode: true,
        timeoutMs: 38000,
        totalBudgetMs: 48000
      },
      () =>
        llmService.callLLM({
          preferOpenRouter: true,
          role: 'builder',
          model: idx % 2 === 0 ? builderFallbackModel : 'nvidia/nemotron-3.5-lightning:free',
          messages: task.messages,
          max_tokens: 4600,
          temperature: 0.35,
          timeoutMs: 28000,
          totalBudgetMs: 28000
        })
    );
  };
  // Per-scene Promise.allSettled guarantees 1 failed scene never discards the other 4 rich LLM scenes!
  const settled = await Promise.allSettled(tasks.map((t, idx) => dispatchSceneSafely(t, idx)));
  const llmResults = settled.map((r, idx) => {
    if (r.status === 'fulfilled') return r.value;
    console.warn(`[bragDirector] Scene ${sceneSpecs[idx]?.id} LLM fail, using deterministic safety net:`, r.reason?.message || r.reason);
    return null;
  });

  const composedScenes = [];
  const allSfxClips = [];

  for (let i = 0; i < sceneSpecs.length; i += 1) {
    const spec = sceneSpecs[i];
    const rawRes = llmResults[i];
    const parsed = rawRes?.text ? parseOrSalvageScenePayload(rawRes.text, spec.id) : null;
    const candidateHtml = parsed?.html ? sanitizeSceneHtml(parsed.html, spec.id, width, height, { fontFaceCss: siteMeta.fontFaceCss || '' }) : '';
    const isScriptClean = candidateHtml && validateSceneScriptsRunnable(candidateHtml);

    if (parsed && candidateHtml && isScriptClean) {
      const validMotion = buildValidMotionJson(spec, parsed.motionJson);
      composedScenes.push({
        id: spec.id,
        start: spec.start,
        duration: spec.duration,
        trackIndex: 1,
        html: candidateHtml,
        motionJson: validMotion
      });
      for (const cue of parsed.sfxCues || []) {
        if (!cue || !cue.src) continue;
        const globalStart = Number((spec.start + Math.max(0, Math.min(spec.duration - 0.1, Number(cue.start || 0)))).toFixed(3));
        const snappedStart = Math.abs(Number(cue.start || 0)) < 0.12 && i > 0 && musicCues
          ? snapTimestampToCues(globalStart, musicCues)
          : globalStart;
        allSfxClips.push({
          src: cue.src,
          start: snappedStart,
          duration: cue.duration,
          volume: cue.volume || (toneProfile.id === 'deadpan' ? 0.38 : 0.62)
        });
      }
    } else {
      // Deterministic emergency fallback for THIS scene only — preserves palette/fonts/logo/flow cleanly
      const fb = bragTemplates.buildSingleFallbackScene({
        scene: spec,
        sceneIndex: i,
        totalScenes: sceneSpecs.length,
        width,
        height,
        palette: plan.palette,
        fonts: plan.chosenFonts,
        siteMeta
      });
      composedScenes.push({
        id: spec.id,
        start: spec.start,
        duration: spec.duration,
        trackIndex: 1,
        html: fb.html,
        motionJson: buildValidMotionJson(spec, fb.motionJson)
      });
      if (!noSfx && i > 0) {
        allSfxClips.push({
          src: i === sceneSpecs.length - 1 ? 'impact/impactBell_heavy_003.ogg' : 'impact/impactSoft_medium_001.ogg',
          start: snapTimestampToCues(spec.start, musicCues),
          volume: 0.62
        });
      }
    }
  }

  const audioClipsHtml = buildAudioClipsHtml({
    musicSrc: musicDestRel,
    musicVolume: plan.musicVolume ?? toneProfile.musicVolume,
    durationSec,
    sfxClips: allSfxClips,
    noMusic,
    noSfx
  });

  const indexHtml = assembleCompositionIndexHtml({
    compositionId: 'main',
    width,
    height,
    fps: 30,
    durationSec,
    title: `${siteMeta.brandName || siteMeta.title || 'Launch'} — ${toneProfile.label}`,
    fontFaceCss: siteMeta.fontFaceCss || '',
    primaryBg: plan.palette?.primaryBg || siteMeta.palette?.background || '#0E1420',
    compositionVariables: [
      { id: 'color-ground', type: 'color', label: 'Background', default: plan.palette?.primaryBg || '#0E1420' },
      { id: 'color-ink', type: 'color', label: 'Text', default: plan.palette?.text || '#F6EFE2' },
      { id: 'color-accent', type: 'color', label: 'Accent', default: plan.palette?.accent || '#DF7F25' }
    ],
    scenes: composedScenes,
    audioClipsHtml
  });

  return {
    indexHtml,
    scenes: composedScenes
  };
}

/* ============================================================================
 * PHASE 3: MULTIMODAL VISION DIRECTOR QA & SURGICAL SCENE REPAIR
 * ========================================================================== */

async function reviewBragRenderWithVision({
  attempt = 1,
  format = 'landscape',
  durationSec = 20,
  tone = 'cinematic',
  checkReport = {},
  reviewImages = [],
  specMd = '',
  bragPlanMd = '',
  siteMeta = {},
  musicDestRel = '',
  musicCues = null,
  currentIndexHtml = '',
  currentScenes = []
}) {
  const toneProfile = getToneProfile(tone);
  const isVertical = format === 'vertical';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;

  const flatCheck = flattenCheckFindings(checkReport);
  const checkSummary = {
    ok: flatCheck.ok,
    errorCount: flatCheck.errorCount,
    warningCount: flatCheck.warningCount,
    errors: flatCheck.errors.slice(0, 16),
    warnings: flatCheck.warnings.slice(0, 18),
    raw: checkReport?.raw ? String(checkReport.raw).slice(0, 1200) : undefined
  };

  const sceneManifest = (currentScenes || []).map((s) => ({
    id: s.id,
    start: s.start,
    duration: s.duration
  }));

  const qaSystemPrompt = `You are the Principal Vision QA Director performing pre-render signoff on a Hyperframes composition (${width}x${height} ${format}, ${durationSec}s, attempt ${attempt}).
${VISION_DIRECTOR_RUBRIC}

Respond ONLY with valid JSON:
{
  "passed": true|false,
  "p0Count": 0,
  "p1Count": 0,
  "bestPosterTimeSec": 3.4,
  "reviewMd": "Concise markdown REVIEW.md summarizing visual frame checks across beat sheet, mobile safe zone, transition seams, WCAG/craft lint, and poster selection reasoning.",
  "issuesToFix": [
    {
      "sceneId": "exact scene id from SCENES",
      "severity": "P0|P1",
      "diagnosis": "Exact visual/check defect seen",
      "fixInstruction": "Specific CSS/HTML/GSAP fix needed (without inventing non-existent files)"
    }
  ]
}`;

  const qaUserText = `TONE: ${toneProfile.id} (${toneProfile.label})
BRAND PALETTE GROUND: ${siteMeta.palette?.background || ''} (${siteMeta.palette?.colorScheme || ''})
SPEC SUMMARY:
${String(specMd || bragPlanMd).slice(0, 1600)}

SCENES:
${JSON.stringify(sceneManifest, null, 2)}

HYPERFRAMES CHECK REPORT:
${JSON.stringify(checkSummary, null, 2)}

Inspect EVERY frame inside the attached review sheets (review-beats.jpg, review-phone.jpg, review-seam-*.jpg). Note any cutoffs, overlapping labels, blank frames, safe-zone collisions, contrast issues, or check errors. Pick the best clean settled timestamp for \`bestPosterTimeSec\`.`;

  let verdict = null;
  try {
    const rawQa = await callVisionMultimodal({
      systemPrompt: qaSystemPrompt,
      userText: qaUserText,
      images: reviewImages || [],
      max_tokens: 2400,
      temperature: 0.15
    });
    verdict = extractJsonObject(rawQa);
  } catch (err) {
    console.warn('[bragDirector] reviewBragRenderWithVision QA call warning:', err.message);
    return {
      passed: (checkSummary.errors || []).length === 0,
      p0Count: (checkSummary.errors || []).length,
      p1Count: 0,
      bestPosterTimeSec: Math.min(durationSec - 2.2, Math.max(2.4, durationSec * 0.25)),
      reviewMd: `Automated check completed (errors=${(checkSummary.errors || []).length}, warnings=${(checkSummary.warnings || []).length}).`,
      patchedIndexHtml: '',
      patchedScenes: []
    };
  }

  const issuesMap = new Map();
  const normSceneId = (val) => String(val || '').replace(/^compositions[\\/]/i, '').replace(/\.html$/i, '').replace(/^scene-/, '').trim();
  if (Array.isArray(verdict?.issuesToFix)) {
    for (const x of verdict.issuesToFix) {
      const sid = normSceneId(x?.sceneId || x?.scene || x?.id || x?.file);
      if (sid && (x.diagnosis || x.fixInstruction)) {
        issuesMap.set(sid, { ...x, sceneId: sid });
      }
    }
  }
  // Deterministically ensure ALL check errors & actionable craft/layout/lint warnings targeting scene files trigger auto-repair
  const actionableWarnings = new Set([
    'text_below_floor', 'line_unread', 'css_transition_used',
    'container_overflow', 'gsap_timeline_set_initial_hide', 'contrast_aa_failure',
    'outside_safe_zone', 'first_frame_empty', 'escaped_container', 'console_warning'
  ]);
  const sceneIdsSet = new Set((currentScenes || []).map((s) => s.id));
  for (const f of [...flatCheck.errors, ...flatCheck.warnings.filter((w) => actionableWarnings.has(w.code))]) {
    let fileStem = normSceneId(f.file);
    if ((!fileStem || fileStem === 'index') && f.code === 'first_frame_empty' && currentScenes?.[0]?.id) {
      fileStem = currentScenes[0].id;
    }
    if (!fileStem || !sceneIdsSet.has(fileStem)) continue;
    const prev = issuesMap.get(fileStem);
    const note = `[${f.code}] ${f.message} ${f.fixHint || ''}`.trim();
    if (!prev) {
      issuesMap.set(fileStem, {
        sceneId: fileStem,
        severity: f.severity === 'error' ? 'P0' : 'P1',
        diagnosis: note,
        fixInstruction: `Resolve ${f.code} cleanly: ensure >=28px font floor, #root id with NO CSS transform: conflicts on GSAP targets, NO tl.set(...,{opacity:0},0), NO TextPlugin ({text:}), vertical #root padding: 305px 220px 690px 128px, frame t=0.00s visual anchor visible immediately, and concise copy.`
      });
    } else if (!prev.diagnosis.includes(f.code)) {
      prev.diagnosis = `${prev.diagnosis}; ${note}`;
    }
  }
  const issuesToFix = [...issuesMap.values()].slice(0, 5);

  if (!issuesToFix.length) {
    return {
      passed: verdict?.passed !== false && flatCheck.errorCount === 0,
      p0Count: Number(verdict?.p0Count || flatCheck.errorCount),
      p1Count: Number(verdict?.p1Count || flatCheck.warningCount),
      bestPosterTimeSec: Number(verdict?.bestPosterTimeSec || Math.max(2.4, durationSec * 0.25)),
      reviewMd: String(verdict?.reviewMd || 'All frames verified cleanly.'),
      patchedIndexHtml: '',
      patchedScenes: []
    };
  }

  // Parallel targeted scene repair for ONLY the affected scenes
  const sceneById = new Map((currentScenes || []).map((s) => [s.id, s]));
  const repairTargets = issuesToFix
    .map((iss) => ({ iss, scene: sceneById.get(iss.sceneId) }))
    .filter((pair) => pair.scene);

  const patchedScenes = [];
  if (repairTargets.length > 0) {
    const validAssets = [
      siteMeta.logoSrc,
      ...(siteMeta.showcaseImages || []).map((a) => a.src),
      ...(siteMeta.brandSvgs || []).map((s) => s.src)
    ].filter(Boolean);

    const repairTasks = repairTargets.map(({ iss, scene }) => ({
      messages: [
        {
          role: 'system',
          content: `You are fixing ONE Hyperframes scene file (\`compositions/${scene.id}.html\`) based on Vision QA + check report findings.\n${HYPERFRAMES_CRAFT_RULES}\nReturn JSON ONLY: { "id": "${scene.id}", "html": "<template>...</template>", "motionJson": {...} }.`
        },
        {
          role: 'user',
          content: `CANVAS: ${width}x${height} (${isVertical ? 'vertical — keep safe margins 120..870 horizontal, 300..1220 vertical, right<=760 below y=840!' : 'landscape'})
VALID ASSETS: ${JSON.stringify(validAssets)}
QA DIAGNOSIS (${iss.severity || 'P0'}): ${iss.diagnosis}
REQUIRED FIX: ${iss.fixInstruction}
CHECK REPORT ERRORS/WARNINGS: ${JSON.stringify(checkSummary.errors.concat(checkSummary.warnings).filter((w) => !w.file || w.file === `${scene.id}.html`).slice(0, 8))}

CURRENT SCENE HTML:
${scene.html}`
        }
      ],
      temperature: 0.15,
      max_tokens: 7200
    }));

    try {
      const builderFallbackModel = 'nvidia/nemotron-3-ultra-550b-a55b:free';
      const repairSettled = await Promise.allSettled(
        repairTasks.map((task, idx) =>
          geminiPool.callGeminiWithFallback(
            {
              messages: task.messages,
              model: 'gemini-3-flash-preview',
              temperature: 0.15,
              max_tokens: 4800,
              jsonMode: true,
              timeoutMs: 36000,
              totalBudgetMs: 48000
            },
            () =>
              llmService.callLLM({
                preferOpenRouter: true,
                role: 'builder',
                model: idx % 2 === 0 ? builderFallbackModel : 'nvidia/nemotron-3.5-lightning:free',
                messages: task.messages,
                max_tokens: 4600,
                temperature: 0.15,
                timeoutMs: 26000,
                totalBudgetMs: 26000
              })
          )
        )
      );
      const repairResults = repairSettled.map((r) => (r.status === 'fulfilled' ? r.value : null));
      for (let i = 0; i < repairResults.length; i += 1) {
        const orig = repairTargets[i].scene;
        const txt = repairResults[i]?.text;
        if (!txt) continue;
        const parsed = parseOrSalvageScenePayload(txt, orig.id);
        const candidateHtml = parsed?.html ? sanitizeSceneHtml(parsed.html, orig.id, width, height, { fontFaceCss: siteMeta.fontFaceCss || '' }) : '';
        if (candidateHtml && validateSceneScriptsRunnable(candidateHtml)) {
          patchedScenes.push({
            id: orig.id,
            start: orig.start,
            duration: orig.duration,
            html: candidateHtml,
            motionJson: buildValidMotionJson(orig, parsed.motionJson || orig.motionJson)
          });
        }
      }
    } catch (repairErr) {
      console.warn('[bragDirector] Targeted scene repair failed:', repairErr.message);
    }
  }

  return {
    passed: Boolean(verdict?.passed) && patchedScenes.length === 0,
    p0Count: Number(verdict?.p0Count || 0),
    p1Count: Number(verdict?.p1Count || 0),
    bestPosterTimeSec: Number(verdict?.bestPosterTimeSec || Math.max(2.4, durationSec * 0.25)),
    reviewMd: String(verdict?.reviewMd || ''),
    patchedIndexHtml: '',
    patchedScenes
  };
}

module.exports = {
  planBragFilm,
  composeBragScenesInParallel,
  reviewBragRenderWithVision,
  normalizeSceneDurationsToBeats,
  extractJsonObject
};
