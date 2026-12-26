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
  getFormatDimensions,
  getDurationTier,
  selectStoryArchetype,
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

function resolveDimensions(format, customWidth, customHeight) {
  const base = getFormatDimensions(format);
  const wNum = Number(customWidth);
  const hNum = Number(customHeight);
  if (Number.isFinite(wNum) && Number.isFinite(hNum) && wNum >= 480 && hNum >= 480) {
    const clampEven = (n) => Math.max(480, Math.min(2160, Math.round(n / 2) * 2));
    const width = clampEven(wNum);
    const height = clampEven(hNum);
    const isVertical = height > width;
    const isSquare = Math.abs(width - height) < 40;
    return {
      ...base,
      width,
      height,
      isVertical,
      isSquare,
      isLandscape: !isVertical && !isSquare,
      aspectLabel: `${width}x${height}`,
    };
  }
  return base;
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

  // Use configured Gemini model (gemini-3.5-flash-lite) + working OpenRouter Vision fallback
  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const visionOrFallbackModel = (process.env.VISION_MODEL || 'google/gemini-3.1-flash-lite').trim();
  const res = await geminiPool.callGeminiWithFallback(
    {
      messages,
      model: geminiModel,
      temperature,
      max_tokens,
      jsonMode: true,
      timeoutMs: 25000,
      totalBudgetMs: 30000
    },
    () =>
      llmService.callLLM({
        preferOpenRouter: true,
        model: visionOrFallbackModel,
        role: 'vision',
        messages,
        temperature,
        max_tokens: Math.min(max_tokens, 3600),
        timeoutMs: 14000,
        totalBudgetMs: 15000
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

  const raw = String(rawText || '');
  // Recover <template>...</template> even if LLM broke outer JSON escaping mid-string
  const tplMatch = raw.match(/<template\b[^>]*>[\s\S]*?<\/template>/i);
  if (tplMatch) {
    const cleanTpl = unescapeJsonStringFragment(tplMatch[0]);
    if (/<template\b/i.test(cleanTpl) && /<\/template>/i.test(cleanTpl)) {
      return { id: specId, html: cleanTpl, motionJson: null, sfxCues: [] };
    }
  }

  // Recover truncated <template>... containing a complete <script>...</script>
  const openTpl = raw.match(/<template\b[^>]*>[\s\S]*<\/script>/i);
  if (openTpl) {
    const cleanTpl = `${unescapeJsonStringFragment(openTpl[0])}\n</template>`;
    return { id: specId, html: cleanTpl, motionJson: null, sfxCues: [] };
  }

  // Recover JSON-escaped "html": "..." when trailing keys broke JSON syntax
  const htmlFieldMatch = raw.match(/"html"\s*:\s*"([\s\S]*?)"\s*,\s*"(?:motionJson|sfxCues)"/);
  if (htmlFieldMatch) {
    const unescaped = unescapeJsonStringFragment(htmlFieldMatch[1]);
    if (/<div\b/i.test(unescaped) && /<\/script>/i.test(unescaped)) {
      return { id: specId, html: unescaped, motionJson: null, sfxCues: [] };
    }
  }
  return null;
}

function normalizeSceneDurationsToBeats(rawScenes, totalDuration, musicCues, toneProfile, siteMeta = {}) {
  const tier = getDurationTier(totalDuration, toneProfile);
  const minCount = tier.sceneRange[0];
  const maxCount = tier.sceneRange[1];
  let scenes = Array.isArray(rawScenes) ? rawScenes.filter((s) => s && (s.headline || s.id)).slice(0, maxCount) : [];

  if (scenes.length < Math.min(3, minCount)) {
    return bragTemplates.buildFallbackPlanScenes(totalDuration, toneProfile.id, siteMeta);
  }

  // Ensure 40s (7-9) and 60s (9-12) films never ship under-populated scene counts
  if (scenes.length < minCount) {
    const fbPool = bragTemplates.buildFallbackPlanScenes(totalDuration, toneProfile.id, siteMeta);
    const existingIds = new Set(scenes.map((s) => String(s.id || '').toLowerCase()));
    const middleExtras = fbPool
      .slice(1, -1)
      .filter((s) => !existingIds.has(String(s.id || '').toLowerCase()));
    const outro = scenes.length >= 2 ? scenes.pop() : null;
    while (scenes.length + (outro ? 1 : 0) < minCount && middleExtras.length > 0) {
      scenes.push(middleExtras.shift());
    }
    if (outro) scenes.push(outro);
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
  width: customWidth,
  height: customHeight,
  durationSec = 20,
  noMusic = false,
  noSfx = false,
  siteMeta = {},
  musicCuesMap = {}
}) {
  const toneProfile = getToneProfile(tone);
  const dim = resolveDimensions(format, customWidth, customHeight);
  const { width, height, isVertical, isSquare } = dim;
  const tier = getDurationTier(durationSec, toneProfile);
  const archetype = selectStoryArchetype(toneProfile.id, durationSec, dim.format, customPrompt);

  const musicStemsSummary = Object.values(musicCuesMap || {})
    .filter((c) => !c.trackDurationSec || c.trackDurationSec >= durationSec - 0.1)
    .map((c) => ({
      stem: c.stem,
      trackDurationSec: c.trackDurationSec || 0,
      tempo: c.tempo,
      strongCues: (c.strongCues || []).slice(0, 64),
      beats: (c.beats || []).slice(0, 96)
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

  const sysPrompt = `You are a Principal Film & Creative Director creating a ${durationSec}s launch film (${width}x${height} ${dim.aspectLabel}) for a real product/brand.
Analyze the ATTACHED SCREENSHOTS & ASSET CONTACT SHEETS visually alongside extracted metadata, design system tokens, user flows, and music beat cues.

STORY ARCHETYPE FOR THIS RUN: **${archetype.label}** — ${archetype.premise}
DURATION TIER & PACING ARCHITECTURE (${durationSec}s · ${tier.tier.toUpperCase()}):
${tier.arcInstruction}

CRITICAL RESPONSIBILITIES:
1. INSPECT VISUALLY FIRST: Look at the actual screenshots and contact sheet images! Verify light vs. dark palette, exact accent hue, photography tone, frosted glass UI surfaces, real interactive features (configurators, builders, CLI/terminal, nutrition charts, daily routines, catalogs), and exact brand wordmark/logo.
2. NEVER USE BANNED CLICHÉS OR REPETITIVE LAYOUTS: Do NOT create consecutive identical 2-column (text left + single rounded photo right) slides! Alternate \`visualType\` across scenes: \`hero-hook\` -> \`editorial-split\` -> \`interactive-flow\` -> \`multi-card-proof\` -> \`daily-timeline\` -> \`brand-outro\`, and vary \`groundBg\` across extracted \`sectionGrounds\`. Preserve light-mode sites in crisp light grounds.
3. INTERACTIVE PRODUCT STORY: If the site/repo contains an interactive builder, live workflow, configurator, API, or multi-step user experience, dedicate scene(s) with \`visualType: "interactive-flow"\` as a simulated live interaction (\`entry -> animated SVG cursor -> pill selection clicks -> multi-card preview -> CTA morph\`) matching authentic site CSS tokens!
4. MATCH ASSETS STRICTLY BY TYPE & SUBJECT: Use \`[BACKDROP TEXTURE]\` assets ONLY for full-bleed scene backdrops, and \`[PRODUCT PHOTO]\` assets ONLY when the headline/card explicitly matches that exact product (e.g. never pair a Pecan photo with text about Afghan Mamra or Makhana!).
5. BEAT LOCK & SCENE COUNT: Plan **EXACTLY ${tier.sceneRange[0]} to ${tier.sceneRange[1]} scenes** (NEVER fewer than ${tier.sceneRange[0]}! ${tier.avgSceneSec} each) summing to EXACTLY ${durationSec}s, locking scene boundaries onto music \`strongCues\`, keeping copy concise (sublines <= 8 words so every line holds >= \`0.5 + 0.3 * words\` at full opacity!), NEVER repeating Scene 1's headline in Outro (Outro uses logo + tagline/value-line + crisp distinct domain CTA holding >= 2.2s, NEVER duplicating the brand name twice if logo image already contains the wordmark!).
6. CLEAN SOCIAL COPY: Match \`shareCopy\` strictly to requested tone (${toneProfile.id}) and story archetype (${archetype.label}) without spammy emoji clutter unless requested.`;

  const userPayloadText = `TARGET: ${targetUrl} (${siteMeta.sourceType || 'website'})
BRAND: ${siteMeta.brandName || siteMeta.title || ''}
TAGLINE: ${siteMeta.tagline || ''}
FORMAT: ${dim.format} (${width}x${height} · ${isVertical ? 'vertical 9:16 mobile safe zone' : (isSquare ? '1:1 square compact grid' : '16:9 widescreen')})
DURATION: ${durationSec}s (target ${tier.sceneRange[0]}-${tier.sceneRange[1]} scenes!)
REQUESTED TONE: ${toneProfile.id} (${toneProfile.label}) — ${toneProfile.description}
STORY DIRECTION: ${archetype.label} — ${archetype.premise}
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
${String(siteMeta.visibleText || '').slice(0, 9500)}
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
  "specMd": "Concise markdown SPEC.md covering exact palette, font stack, numeric aspect/duration targets, story archetype (${archetype.label}), interactive flow breakdown, factual constraints, SFX/music cue targets.",
  "bragPlanMd": "Markdown /brag launch plan answering: what it is, audience, hook, story angle, core flow, proof metrics, visual aesthetic, sound architecture, scene beat sheet.",
  "compositionBriefMd": "Shared CSS/motion engineering spec for scene authors (ground colors per scene, exact card/button glass or flat token styling, headline reveal styles, audio-reactive motif).",
  "shareCopy": "Ready-to-post authentic social launch copy (2-4 punchy lines matching tone + URL, zero AI slop).",
  "sceneSpecs": [
    {
      "id": "hook",
      "visualType": "hero-hook|editorial-split|interactive-flow|multi-card-proof|daily-timeline|brand-outro",
      "duration": 3.5,
      "beatGoal": "Sharp category tension & brand hook in first 2s",
      "groundBg": "#hex",
      "textColor": "#hex",
      "accentColor": "#hex",
      "eyebrow": "SHORT GROUNDED EYEBROW",
      "headline": "Crisp max 6-9 word headline",
      "subline": "Optional concise grounded line",
      "factualData": ["exact grounded metric/item 1", "item 2"],
      "layoutConcept": "Exact visual layout matching ${dim.format} geometry",
      "interactiveFlow": "Null OR exact simulated cursor/click/type sequence & UI state transition",
      "motionRecipe": "Specific GSAP choreography (e.g. word-blur + Ken Burns bg + cursor click + counter roll-up)",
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
      max_tokens: 6200,
      temperature: 0.35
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

  const fitsDuration = (stem) => {
    const entry = musicCuesMap[stem];
    return entry && (!entry.trackDurationSec || entry.trackDurationSec >= durationSec - 0.1);
  };
  const firstFittingStem = Object.keys(musicCuesMap).find(fitsDuration) || Object.keys(musicCuesMap)[0] || toneProfile.musicStem;
  const chosenStem = fitsDuration(plan.musicStem)
    ? plan.musicStem
    : (fitsDuration(toneProfile.musicStem) ? toneProfile.musicStem : firstFittingStem);
  const cues = musicCuesMap[chosenStem] || null;

  const sceneSpecs = normalizeSceneDurationsToBeats(plan.sceneSpecs, durationSec, cues, toneProfile, siteMeta);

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
  dim,
  toneProfile,
  plan,
  siteMeta,
  musicCues,
  sfxCatalogText,
  noSfx
}) {
  const { width, height, isVertical, isSquare, aspectLabel } = dim;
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
    .slice(0, 26)
    .map(([src, desc]) => `  - "${src}": ${desc}`)
    .join('\n');

  const designStylesSnippet = JSON.stringify({
    cards: (siteMeta.palette?.designStyles?.cards || []).slice(0, 2),
    buttons: (siteMeta.palette?.designStyles?.buttons || []).slice(0, 2),
    glass: (siteMeta.palette?.designStyles?.glass || []).slice(0, 2),
    backgrounds: (siteMeta.palette?.designStyles?.backgrounds || []).slice(0, 3),
    typography: (siteMeta.palette?.designStyles?.typography || []).slice(0, 4)
  }, null, 2);

  const maxWords = Math.max(4, Math.floor((Number(scene.duration || 4) - 1.0) / 0.35));
  const revealStyles = [
    'Word-by-word blur reveal (`span` per word: `{ opacity: 0.25, filter: "blur(7px)", y: 10 } -> { opacity: 1, filter: "blur(0px)", y: 0, stagger: 0.07, ease: "power4.out" }`)',
    'Clip-path masked sweep (`{ clipPath: "inset(0 100% 0 0)" } -> { clipPath: "inset(0 0% 0 0)", duration: 0.55, ease: "expo.out" }`) + rule draw (`scaleX: 0 -> 1`)',
    'Split kinetic arrival (`power4.out` headline slide + `back.out(1.35)` accent badge + tabular counter roll-up via `onUpdate`)',
    'Beat-locked card cascade (staggered cards entering on `localBeats` + subtle foreground lift)'
  ];
  const chosenRevealStyle = revealStyles[sceneIndex % revealStyles.length];
  const shapeLayoutNote = isVertical
    ? 'VERTICAL 9:16 SAFE ZONE: Keep ALL readable headlines, cards, cursors, CTAs inside x: 128..860, y: 305..1230 (padding: 305px 220px 690px 128px — usable inner box is ONLY 732px x 925px!). Stack cards VERTICALLY (grid-template-columns: 1fr / flex-direction: column), NEVER exceed width: 100% / 700px, and keep GSAP x offsets <= 20px!'
    : (isSquare
      ? 'SQUARE 1:1 GEOMETRY: Use `padding: 64px 68px`, balanced vertical/2-column stacked bento layout. NEVER squeeze 3 narrow columns side-by-side in 1080px width!'
      : 'LANDSCAPE 16:9 GEOMETRY: Use `padding: 68px 104px`, cinematic 2-column split or 3-column shelf with generous breathing room.');

  const visualTypeBlueprints = {
    'hero-hook': `HERO HOOK BLUEPRINT: Full-bleed atmospheric backdrop photo (\`.bg-wrap\` at \`z-index: 0\`) with semi-transparent gradient scrim (\`.bg-scrim\` at \`z-index: 0\`, \`rgba(14,20,32,0.70)\` — NEVER opaque solid hex, NEVER \`z-index: -1\`!) and foreground content wrapper at \`position: relative; z-index: 2;\` so contrast is >= 7:1 and NO text is ever occluded. Primary background, frosted card, and headline MUST already be visible at t=0.00s (\`opacity: 0.88 -> 1, y: 8 -> 0\` — NEVER \`clipPath: circle(0%)\` or \`scale: 0\` or \`opacity: 0\` at t=0!).`,
    'editorial-split': `EDITORIAL SPLIT BLUEPRINT: Edge-to-edge 50/50 split (on landscape) or crisp top-banner/bottom-panel (on vertical/square) pairing full-bleed product photo on one side with solid section ground + crisp rule/fact rows on the other — NO floating small rounded box inside empty void! Photo & primary headline MUST start at \`opacity: 0.88 -> 1\` at t=0.00s (NEVER blank at cut!) and hold through scene end. NEVER use \`repeat: -1\` or duplicate the same \`<img src>\` twice.`,
    'multi-card-proof': `MULTI-CARD PROOF / NUTRITION AUDIT BLUEPRINT: Render a structured 2x2 or 3-column shelf (1-column vertical stack on 9:16) of frosted glass cards (\`background: rgba(20,28,43,0.84);\`) using DISTINCT product thumbnails (\`secondaryAssetSrcs\`) and large \`tabular-nums\` counters rolling up cleanly via \`onUpdate\`. Background & headline start >= 0.88 opacity at t=0.00s.`,
    'daily-timeline': `DAILY TIMELINE / RITUAL BLUEPRINT: Render a horizontal (landscape) or vertical stacked (9:16/1:1 — NEVER horizontal multi-column wider than 700px on 9:16!) 3-step timeline strip with frosted dark glass cards (\`background: rgba(20,28,43,0.84);\`), time/stage badges (e.g. 07:30 AM / 04:30 PM), crisp connector rule drawing via \`scaleX/scaleY\` (NEVER \`drawSVG\`), and distinct product thumbnail chips.`,
    'brand-outro': `BRAND OUTRO BLUEPRINT: Subtle dark atmospheric backdrop texture with semi-transparent dark scrim (\`rgba(14,20,32,0.82)\`, \`z-index: 0\`) + foreground lockup (\`z-index: 2\`). ${siteMeta.logoSrc ? `ALWAYS render the verified brand logo image \`<img class="brand-logo" src="${siteMeta.logoSrc}" alt="${siteMeta.brandName || 'Logo'}" style="max-height: 96px; width: auto; object-fit: contain;">\` cleanly above the tagline!` : 'Render a crisp brand mark.'} NEVER include \`.sim-cursor\` or any cursor arrow in \`brand-outro\`! Keep outro text strictly to AT MOST 2 concise lines (tagline <= 5 words + domain CTA — NO extra footer bullet lines!) and finish ALL entrances by \`t <= 0.38s\` using ONLY \`x/y/scale/opacity\` (NEVER \`left:\` or \`top:\`!) so every line holds >= 2.2s! If logo already shows the brand wordmark, render tagline as headline instead of duplicating the brand name.`
  };

  const interactiveGeometryRule = isVertical
    ? 'VERTICAL 9:16 INTERACTIVE LAYOUT (STRICT): Studio panel MUST fit cleanly inside the 732px x 925px safe box (`width: 100%; max-width: 720px; padding: 24px; box-sizing: border-box;`). Stack the 3 option pills vertically OR in a wide single-column list (`min-height: 54px`), AND stack the 3 live preview cards in a **1-COLUMN VERTICAL LIST** (`display: flex; flex-direction: column; gap: 10px;`, NEVER 3 side-by-side columns!), each card as a compact horizontal row (`display: flex; align-items: center; gap: 14px; min-height: 76px; padding: 10px 14px;`) with 60x60 thumb left and short 2-3 word title right so ZERO text wraps or overflows! Keep inactive pill/card text crisp `#F6EFE2` on `rgba(255,255,255,0.08)` and active button text high-contrast (`#0E1420` on light/amber accent, NEVER low-contrast `1.13:1` opacity dimming!). Start `.sim-cursor` cleanly over the Option 1 pill area, NEVER overlapping the headline!'
    : (isSquare
      ? 'SQUARE 1:1 INTERACTIVE LAYOUT: Stack the 3 preview cards in a 1-column vertical row or clean 2x2 grid (NEVER 3 narrow side-by-side columns!) with >= 4.5:1 text contrast on all active and inactive pills/cards.'
      : 'LANDSCAPE 16:9 INTERACTIVE LAYOUT: 2-column studio split (option pills left, live preview stack right, CTA bottom) with >= 4.5:1 text contrast on all active and inactive pills/cards.');

  const interactiveRecipe = (scene.interactiveFlow && scene.interactiveFlow !== 'Null' && scene.interactiveFlow !== 'None') || scene.visualType === 'interactive-flow'
    ? `INTERACTIVE UI SIMULATION REQUIRED (DO NOT MAKE THIS A STATIC SLIDE OR A SINGLE TEXT+PHOTO CARD!):
- Build a real frosted dark glass UI studio panel (\`background: rgba(16, 22, 34, 0.88); backdrop-filter: blur(16px);\`) OVER a darkened backdrop scrim (\`rgba(14,20,32,0.78)\` so ALL text has >= 7:1 contrast!) recreating the interactive widget (3 selectable option pills, live preview cards, primary CTA button) + an inline SVG pointer \`<svg class="sim-cursor" data-layout-allow-overflow>...</svg>\` positioned comfortably INSIDE the studio panel (zero \`container_overflow\`).
- ${interactiveGeometryRule}
- Animate the timeline across the full ${scene.duration}s scene (MUST have >= 5 GSAP tweens, ZERO \`repeat: -1\`):
  1. Panel & headline settle by 0.32s (starting at opacity >= 0.86 at t=0 so frame 0 is never blank!).
  2. Cursor (\`.sim-cursor\`) travels (\`power2.inOut\`) to Option 1 -> click press (\`scale: 0.94 -> 1\`) -> Option 1 highlights in accent color (with crisp contrasting text color) -> Preview Card 1 slides in (\`expo.out\`).
  3. Cursor travels to Option 2 -> click -> Option 2 highlights -> Preview Card 2 slides in.
  4. Cursor travels to Option 3 -> click -> Option 3 highlights -> Preview Card 3 slides in.
  5. Cursor clicks primary CTA -> CTA morphs color & updates text via \`onUpdate\`/\`onComplete\` (e.g. "Added Trio ✓") and holds cleanly until scene end!`
    : `${visualTypeBlueprints[scene.visualType] || ''}
MULTI-LAYER MOTION REQUIRED (ZERO STATIC SLIDES!):
- Layer 1 (Background): \`.bg-wrap\` with \`data-layout-allow-overflow\` runs continuous slow Ken Burns drift \`tl.fromTo(q('.bg-wrap'), { scale: 1.06, x: -10 }, { scale: 1.0, x: 0, duration: ${scene.duration}, ease: 'none' }, 0)\`.
- Layer 2 (Audio-reactive glow): \`.audio-halo\` with \`data-layout-ignore\` subtly responds to \`window.__sampleAudio\` inside an \`onUpdate\` progress tween across \`0..${scene.duration}s\`.
- Layer 3 (Headline & Cards): Use "${chosenRevealStyle}" + staggered secondary elements/counters landing on \`localBeats\` + subtle exit ease before cut!`;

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
  8. ${shapeLayoutNote}`;

  const userPrompt = `PROJECT: ${siteMeta.brandName || siteMeta.title} (${siteMeta.url || ''})
CANVAS: ${width}x${height} (${aspectLabel}) @ 30fps
TONE: ${toneProfile.id} (${toneProfile.label}) — ${toneProfile.motionStyle} | Transitions: ${toneProfile.transitionStyle}
SHARED SPEC & DESIGN TOKENS:
Palette: ${JSON.stringify(plan.palette)}
Fonts: ${JSON.stringify(plan.chosenFonts)}
Real Site Surface CSS Styles:
${designStylesSnippet}
Brief Notes: ${String(plan.compositionBriefMd || '').slice(0, 1100)}
Grounded Product/Copy Excerpt:
${String(siteMeta.visibleText || '').slice(0, 1400)}

THIS SCENE (${sceneIndex + 1} of ${totalScenes}):
- ID: "${scene.id}" | Visual Type: "${scene.visualType || 'editorial-split'}"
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
- Interactive Simulated Flow (if any): ${scene.interactiveFlow || 'None'}
- Motion Recipe: ${scene.motionRecipe || chosenRevealStyle}
- Animation Plan & Transition: ${scene.animationPlan || ''} (Transition in: ${scene.transitionIn || 'clean-cut'})
- Primary Hero Asset: "${scene.heroAssetSrc || ''}"
- Secondary Assets: ${JSON.stringify(scene.secondaryAssetSrcs || [])}

${interactiveRecipe}

AVAILABLE GROUNDED ASSETS ON DISK (ONLY cite from this list; preserve exact orientation/aspect ratio; match [BACKDROP TEXTURE] to backgrounds and [PRODUCT PHOTO] to product cards):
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
      { "selector": ".s-${scene.id}-title", "appearsBy": 0.45, "staysInFrame": true, "label": "Primary headline" },
      { "selector": ".bg-wrap", "keepsMoving": true, "label": "Continuous camera drift" }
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
  width: customWidth,
  height: customHeight,
  durationSec = 20,
  noMusic = false,
  noSfx = false,
  musicDestRel = '',
  musicCues = null,
  siteMeta = {},
  plan = {}
}) {
  const toneProfile = getToneProfile(tone);
  const dim = resolveDimensions(format, customWidth, customHeight);
  const { width, height } = dim;
  const sceneSpecs = Array.isArray(plan.sceneSpecs) && plan.sceneSpecs.length
    ? plan.sceneSpecs
    : bragTemplates.buildFallbackPlanScenes(durationSec, toneProfile.id, siteMeta);

  const sfxCatalogText = formatSfxCatalogForPrompt(toneProfile.id);
  const tasks = sceneSpecs.map((scene, idx) => ({
    messages: buildSceneAuthorMessages({
      scene,
      sceneIndex: idx,
      totalScenes: sceneSpecs.length,
      dim,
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

  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const builderFallbackPrimary = (process.env.BUILDER_MODEL || 'deepseek/deepseek-v4.1-flash').trim();
  const builderFallbackAlt = (process.env.VISION_MODEL || 'google/gemini-3.1-flash-lite').trim();
  const dispatchSceneSafely = async (task, idx) => {
    if (idx > 0) await new Promise((r) => setTimeout(r, idx * 180));
    return geminiPool.callGeminiWithFallback(
      {
        messages: task.messages,
        model: geminiModel,
        temperature: task.temperature ?? 0.4,
        max_tokens: 5600,
        jsonMode: true,
        timeoutMs: 26000,
        totalBudgetMs: 30000
      },
      () =>
        llmService.callLLM({
          preferOpenRouter: true,
          role: 'builder',
          model: idx % 2 === 0 ? builderFallbackPrimary : builderFallbackAlt,
          messages: task.messages,
          max_tokens: 5200,
          temperature: 0.35,
          timeoutMs: 14000,
          totalBudgetMs: 15000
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
        visualType: spec.visualType || '',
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
      console.warn(`[bragDirector] Scene "${spec.id}" (${spec.visualType || 'scene'}) fell back to deterministic template (rawOk=${Boolean(rawRes?.text)}, parsed=${Boolean(parsed)}, scriptClean=${Boolean(isScriptClean)})`);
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
        visualType: spec.visualType || '',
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
    musicDurationSec: musicCues?.trackDurationSec || 0,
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
  width: customWidth,
  height: customHeight,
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
  const dim = resolveDimensions(format, customWidth, customHeight);
  const { width, height, isVertical, isSquare } = dim;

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
    console.warn('[bragDirector] reviewBragRenderWithVision QA call warning (continuing deterministic repair):', err.message);
    verdict = null;
  }

  const sceneIdsSet = new Set((currentScenes || []).map((s) => s.id));
  const normSceneId = (val) => {
    const stem = String(val || '').replace(/^compositions[\\/]/i, '').replace(/\.html$/i, '').trim();
    if (!stem) return '';
    if (sceneIdsSet.has(stem)) return stem;
    const withoutPrefix = stem.replace(/^scene-/, '');
    if (sceneIdsSet.has(withoutPrefix)) return withoutPrefix;
    const withPrefix = `scene-${stem}`;
    if (sceneIdsSet.has(withPrefix)) return withPrefix;
    return stem;
  };
  const issuesMap = new Map();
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
    'outside_safe_zone', 'first_frame_empty', 'escaped_container', 'console_warning',
    'negative_z_index', 'canvas_overflow', 'panel_out_of_canvas', 'duplicate_media_discovery_risk'
  ]);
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
  for (const s of (currentScenes || []).slice(0, -1)) {
    const htmlStr = String(s.html || '');
    const tweenCount = (htmlStr.match(/\.\s*(?:fromTo|to)\s*\(/g) || []).length;
    if (/clipPath\s*:\s*['"]circle\(\s*0/i.test(htmlStr) || /fromTo\([^)]*\{\s*[^}]*scale\s*:\s*0\b/i.test(htmlStr)) {
      if (!issuesMap.has(s.id)) {
        issuesMap.set(s.id, {
          sceneId: s.id,
          severity: 'P0',
          diagnosis: 'Frame 0 starts near-empty due to circle(0%) clipPath or scale:0 entrance',
          fixInstruction: 'Start background at opacity:1 and primary card/headline at opacity:0.86, scale:0.97 at t=0.00s so frame 0 is immediately populated.'
        });
      }
    } else if (s.visualType === 'interactive-flow' && (!/sim-cursor|<svg/i.test(htmlStr) || tweenCount < 4) && !issuesMap.has(s.id)) {
      issuesMap.set(s.id, {
        sceneId: s.id,
        severity: 'P1',
        diagnosis: `Interactive-flow scene lacks animated cursor/UI state sequence (tweens=${tweenCount})`,
        fixInstruction: 'Rebuild as a live frosted glass interactive studio panel with 3 selectable option pills, an animated <svg class="sim-cursor"> clicking each option in sequence, 3 preview cards sliding in, and a morphing CTA button.'
      });
    } else if (tweenCount < 2 && !issuesMap.has(s.id)) {
      issuesMap.set(s.id, {
        sceneId: s.id,
        severity: 'P1',
        diagnosis: `Static scene detected (${tweenCount} GSAP tweens) — lacks continuous motion & visual choreography`,
        fixInstruction: 'Add continuous background Ken Burns drift on .bg-wrap, varied headline reveal (blur/clipPath), staggered card/badge motion, and subtle audio-reactive glow.'
      });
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
          content: `CANVAS: ${width}x${height} (${isVertical ? 'vertical — keep safe margins 128..860 horizontal, 305..1220 vertical; stack cards in a 1-COLUMN VERTICAL LIST (`flex-direction: column` or `grid-template-columns: 1fr`), NEVER 3 side-by-side narrow columns!' : (isSquare ? 'square 1:1 — keep compact padding 64px; NEVER 3 narrow side-by-side columns!' : 'landscape 16:9')})
VALID ASSETS: ${JSON.stringify(validAssets)}
${scene.visualType === 'brand-outro' && siteMeta.logoSrc ? `REQUIRED LOGO IMAGE: "${siteMeta.logoSrc}" (include it in brand-outro; NEVER include .sim-cursor!)` : ''}
QA DIAGNOSIS (${iss.severity || 'P0'}): ${iss.diagnosis}
REQUIRED FIX: ${iss.fixInstruction}
CHECK REPORT ERRORS/WARNINGS: ${JSON.stringify(checkSummary.errors.concat(checkSummary.warnings).filter((w) => !w.file || normSceneId(w.file) === scene.id).slice(0, 8))}

CURRENT SCENE HTML:
${scene.html}`
        }
      ],
      temperature: 0.15,
      max_tokens: 7200
    }));

    try {
      const geminiModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
      const builderFallbackPrimary = (process.env.BUILDER_MODEL || 'deepseek/deepseek-v4.1-flash').trim();
      const builderFallbackAlt = (process.env.VISION_MODEL || 'google/gemini-3.1-flash-lite').trim();
      const repairSettled = await Promise.allSettled(
        repairTasks.map((task, idx) =>
          geminiPool.callGeminiWithFallback(
            {
              messages: task.messages,
              model: geminiModel,
              temperature: 0.15,
              max_tokens: 4800,
              jsonMode: true,
              timeoutMs: 26000,
              totalBudgetMs: 30000
            },
            () =>
              llmService.callLLM({
                preferOpenRouter: true,
                role: 'builder',
                model: idx % 2 === 0 ? builderFallbackPrimary : builderFallbackAlt,
                messages: task.messages,
                max_tokens: 4600,
                temperature: 0.15,
                timeoutMs: 14000,
                totalBudgetMs: 15000
              })
          )
        )
      );
      const repairResults = repairSettled.map((r) => (r.status === 'fulfilled' ? r.value : null));
      const p0ErrorFiles = new Set((flatCheck.errors || []).map((e) => normSceneId(e.file)).filter(Boolean));
      for (let i = 0; i < repairResults.length; i += 1) {
        const orig = repairTargets[i].scene;
        const txt = repairResults[i]?.text;
        const parsed = txt ? parseOrSalvageScenePayload(txt, orig.id) : null;
        const candidateHtml = parsed?.html ? sanitizeSceneHtml(parsed.html, orig.id, width, height, { fontFaceCss: siteMeta.fontFaceCss || '' }) : '';
        if (candidateHtml && validateSceneScriptsRunnable(candidateHtml)) {
          patchedScenes.push({
            id: orig.id,
            start: orig.start,
            duration: orig.duration,
            html: candidateHtml,
            motionJson: buildValidMotionJson(orig, parsed.motionJson || orig.motionJson)
          });
        } else if (p0ErrorFiles.has(orig.id)) {
          const fb = bragTemplates.buildSingleFallbackScene({
            scene: {
              id: orig.id,
              visualType: orig.visualType || (i === 0 ? 'hero-hook' : 'editorial-split'),
              duration: orig.duration,
              headline: orig.headline || siteMeta.brandName || '',
              subline: orig.subline || '',
              groundBg: siteMeta.palette?.background,
              textColor: siteMeta.palette?.text,
              accentColor: siteMeta.palette?.accent
            },
            sceneIndex: (currentScenes || []).findIndex((s) => s.id === orig.id),
            totalScenes: (currentScenes || []).length || 5,
            width,
            height,
            palette: {
              primaryBg: siteMeta.palette?.background,
              text: siteMeta.palette?.text,
              accent: siteMeta.palette?.accent
            },
            fonts: { display: siteMeta.fonts?.[0], sans: siteMeta.fonts?.[1] || siteMeta.fonts?.[0] },
            siteMeta
          });
          patchedScenes.push({
            id: orig.id,
            start: orig.start,
            duration: orig.duration,
            html: fb.html,
            motionJson: buildValidMotionJson(orig, fb.motionJson)
          });
        }
      }
    } catch (repairErr) {
      console.warn('[bragDirector] Targeted scene repair failed:', repairErr.message);
    }
  }

  return {
    passed: (verdict ? Boolean(verdict.passed) : flatCheck.errorCount === 0) && patchedScenes.length === 0,
    p0Count: Number(verdict?.p0Count ?? flatCheck.errorCount),
    p1Count: Number(verdict?.p1Count ?? flatCheck.warningCount),
    bestPosterTimeSec: Number(verdict?.bestPosterTimeSec || Math.min(durationSec - 2.2, Math.max(2.4, durationSec * 0.25))),
    reviewMd: String(verdict?.reviewMd || `Automated check completed (errors=${flatCheck.errorCount}, warnings=${flatCheck.warningCount}, repaired=${patchedScenes.length}).`),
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
