'use strict';

/**
 * Distilled engineering & creative specification compiled from:
 * - /brag & /brag-slim (9-question inspection, tones, working-app flows, beat sync)
 * - /hyperframes (SPEC discipline, look/color/font grounding, motion curves, transitions, contract, P0/P1 Vision QA)
 * - /hyperframes-cli & /hyperframes-registry (check, motion.json sidecars, review snapshots, registry blocks/transitions)
 * - /media-use (audio mix hierarchy, HF-risk SFX analysis, FFT build-time audio-reactivity)
 */

const TONE_PROFILES = {
  default: {
    id: 'default',
    label: 'Default (Sharp Launch)',
    description: 'Sharp, direct, zero-fluff product launch. Let the real interface/product act fast; skip corporate adjectives.',
    sceneRange: [4, 6],
    defaultDuration: 20,
    musicStem: 'happy-beats-business-moves-vol-12-by-ende-dot-app',
    musicVolume: 0.34,
    typographyStyle: 'Match brand display + sans verbatim; clean crisp contrast, zero decorative fluff.',
    motionStyle: 'Snappy expo.out entrances, staggered UI flow clicks, cursor-driven or card-reveal beats.',
    transitionStyle: 'Clean hard cuts on beat, zoom-throughs into detail views, morph transitions between shared cards.',
    sfxIntensity: 'medium'
  },
  polished: {
    id: 'polished',
    label: 'Polished (Editorial Studio)',
    description: 'Linear / Apple / Framer grade editorial launch film — architectural rhythm, breathing room, intentional spatial transitions.',
    sceneRange: [4, 5],
    defaultDuration: 22,
    musicStem: 'happy-beats-business-moves-vol-11-by-ende-dot-app',
    musicVolume: 0.34,
    typographyStyle: 'Exact brand hierarchy; understated tracking, refined contrast, generous whitespace on brand ground.',
    motionStyle: 'expo.out / power4.out smooth decelerations, 1.04-1.08 subtle camera drift, masked iris/clip reveals.',
    transitionStyle: 'Modal-morph shared-element continuity, color-flood band shifts matching site sections, clean beat cuts.',
    sfxIntensity: 'restrained'
  },
  'yc-parody': {
    id: 'yc-parody',
    label: 'YC Parody (Wry Demo Day)',
    description: 'High-conviction founder hype cut right into honest real-product execution. Punchy beat drops, witty restraint.',
    sceneRange: [5, 7],
    defaultDuration: 21,
    musicStem: 'happy-beats-business-moves-vol-10-by-ende-dot-app',
    musicVolume: 0.36,
    typographyStyle: 'Bold condensed/geometric headlines framed like demo-day slides, crisp mono badges where authentic.',
    motionStyle: 'Fast snap entrances (back.out(1.2) on badges, expo.out on hero screens), rapid-fire click sequences.',
    transitionStyle: 'Whip-pan horizontal kicks, punch-in zooms onto real metrics, hard beat drops.',
    sfxIntensity: 'punchy'
  },
  chaotic: {
    id: 'chaotic',
    label: 'Chaotic (Rapid Meme Cut)',
    description: 'Fast 0.4s-1.5s cuts, internet humor edge, kinetic type slams, glitch accents, ruthless pacing — never unreadable.',
    sceneRange: [6, 8],
    defaultDuration: 18,
    musicStem: 'happy-beats-business-moves-vol-9-by-ende-dot-app',
    musicVolume: 0.38,
    typographyStyle: 'Oversized slam headlines with tight line-height, high-contrast color flips per beat.',
    motionStyle: 'Instant snaps, back.out(1.6) overshoots, rapid typographic swaps locked strictly on audio strongCues.',
    transitionStyle: 'Whip-pans, hard chromatic cuts, rapid zoom slaps — zero slow fades.',
    sfxIntensity: 'high'
  },
  deadpan: {
    id: 'deadpan',
    label: 'Deadpan (Minimal Understated)',
    description: 'Stillness does the comedy and authority. Quiet framing, bare factual numbers, unhurried dry holds.',
    sceneRange: [3, 5],
    defaultDuration: 18,
    musicStem: 'happy-beats-business-moves-vol-1-by-ende-dot-app',
    musicVolume: 0.17,
    typographyStyle: 'Restrained medium weights, flat surfaces, matter-of-fact statements with exact units.',
    motionStyle: 'Crisp step/quick entrances landing dead still (`power3.out` short 0.25s then steady hold); NO bouncy fluff.',
    transitionStyle: 'Dry straight cuts strictly without flourishes.',
    sfxIntensity: 'minimal'
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic (Warm Tactile Film)',
    description: 'Rich atmospheric lighting anchored in brand palette, tactile product closeups, warm section-ground shifts, purposeful reveals.',
    sceneRange: [4, 6],
    defaultDuration: 21,
    musicStem: 'happy-beats-business-moves-vol-12-by-ende-dot-app',
    musicVolume: 0.36,
    typographyStyle: 'Brand display serif/sans at editorial scale, delicate eyebrow labels, subtle italic emphasis.',
    motionStyle: 'Word-by-word blur(7px)->0 reveals on display lines, slow parallax push-in, tactile interactive flows.',
    transitionStyle: 'Section-palette color shifts (from site colorStats!), smooth scale-throughs, iris/clip wipes, warm glow accents.',
    sfxIntensity: 'warm'
  },
  'app-store': {
    id: 'app-store',
    label: 'App Store (Device Hero Flow)',
    description: 'Crisp UI-first preview: tilted/centered product frame, real simulated user gestures (cursor, clicks, state changes), feature clarity.',
    sceneRange: [4, 6],
    defaultDuration: 20,
    musicStem: 'happy-beats-business-moves-vol-11-by-ende-dot-app',
    musicVolume: 0.35,
    typographyStyle: 'Clean sans UI hierarchy matching actual app typography + concise 3-5 word action captions.',
    motionStyle: 'Smooth cursor travel (`power2.inOut`), real button press scale (`0.96 -> 1`), live pill/toggle/cart state updates.',
    transitionStyle: 'Seamless zoomed-detail cut -> zoomed-out workspace -> clean badge lockup.',
    sfxIntensity: 'ui'
  }
};

/**
 * Curated SFX catalog derived directly from /brag/assets/sfx/sfx-analysis.json
 * Exact verified durations prevent `clip_media_fit` errors when composing <audio>.
 */
const SFX_CATALOG = [
  // Low & medium HF-risk warm impacts (hard transitions & major reveals)
  { path: 'impact/impactSoft_medium_001.ogg', duration: 0.183, hfRisk: 'low', role: 'hard transition / major reveal' },
  { path: 'impact/impactSoft_medium_004.ogg', duration: 0.147, hfRisk: 'low', role: 'hard transition / crisp beat' },
  { path: 'impact/impactSoft_medium_002.ogg', duration: 0.135, hfRisk: 'low', role: 'sub-beat reveal' },
  { path: 'impact/impactSoft_heavy_003.ogg', duration: 0.544, hfRisk: 'medium', role: 'heavy hook drop / major scene punch' },
  { path: 'impact/impactPunch_heavy_002.ogg', duration: 0.457, hfRisk: 'medium', role: 'hook kinetic slam' },
  { path: 'impact/impactWood_light_001.ogg', duration: 0.266, hfRisk: 'medium', role: 'organic tactile settle' },
  { path: 'impact/impactGlass_medium_002.ogg', duration: 0.543, hfRisk: 'medium', role: 'crisp jar / glass reveal' },
  // Logo payoffs & confirmations
  { path: 'impact/impactBell_heavy_004.ogg', duration: 0.301, hfRisk: 'medium', role: 'short warm payoff chime' },
  { path: 'impact/impactBell_heavy_003.ogg', duration: 0.654, hfRisk: 'medium', role: 'medium brand payoff bell' },
  { path: 'impact/impactBell_heavy_000.ogg', duration: 1.480, hfRisk: 'medium', role: 'outro logo payoff bell' },
  // Interface clicks, selections, toggles, drops
  { path: 'interface/click_003.ogg', duration: 0.010, hfRisk: 'low', role: 'micro UI click / step tap' },
  { path: 'interface/click_002.ogg', duration: 0.010, hfRisk: 'low', role: 'micro UI tap' },
  { path: 'interface/click_005.ogg', duration: 0.010, hfRisk: 'low', role: 'selection tap' },
  { path: 'ui/click2.ogg', duration: 0.056, hfRisk: 'low', role: 'crisp button press' },
  { path: 'ui/click1.ogg', duration: 0.094, hfRisk: 'medium', role: 'confirm button press' },
  { path: 'interface/bong_001.ogg', duration: 0.123, hfRisk: 'low', role: 'soft notification confirmation' },
  { path: 'interface/drop_002.ogg', duration: 0.191, hfRisk: 'medium', role: 'UI pill / popover drop' },
  { path: 'interface/drop_003.ogg', duration: 0.191, hfRisk: 'medium', role: 'card settle accent' },
  { path: 'ui/rollover2.ogg', duration: 0.057, hfRisk: 'low', role: 'cursor hover glide' },
  { path: 'ui/switch28.ogg', duration: 0.205, hfRisk: 'medium', role: 'toggle / tab switch' },
  { path: 'interface/switch_007.ogg', duration: 0.614, hfRisk: 'medium', role: 'mode switch / state change' },
  // Card reveal & swipe
  { path: 'casino/card-slide-1.ogg', duration: 0.601, hfRisk: 'medium', role: 'card slide / swipe reveal' },
  { path: 'casino/card-place-1.ogg', duration: 0.689, hfRisk: 'high', role: 'snappy deck placement' },
  // Chaotic accents
  { path: 'interface/glitch_002.ogg', duration: 0.030, hfRisk: 'low', role: 'tiny glitch accent (chaotic)' },
  { path: 'interface/error_005.ogg', duration: 0.500, hfRisk: 'medium', role: 'comedic interruption (chaotic)' },
  // Keyboard typing (for live terminal/code/input typing sequences)
  { path: 'keyboard/keypress-001.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 1' },
  { path: 'keyboard/keypress-002.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 2' },
  { path: 'keyboard/keypress-003.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 3' },
  { path: 'keyboard/keypress-004.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 4' },
  { path: 'keyboard/keypress-005.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 5' },
  { path: 'keyboard/keypress-006.wav', duration: 0.080, hfRisk: 'low', role: 'typing keystroke 6' }
];

const SFX_DURATION_MAP = new Map(SFX_CATALOG.map((s) => [s.path, s.duration]));

function getToneProfile(toneId) {
  return TONE_PROFILES[String(toneId || 'default').toLowerCase()] || TONE_PROFILES.default;
}

function getFormatDimensions(rawFormat) {
  const f = String(rawFormat || 'landscape').trim().toLowerCase();
  if (f === 'vertical' || f === 'portrait' || f === '9:16') {
    return { format: 'vertical', width: 1080, height: 1920, aspectLabel: '9:16 vertical', isVertical: true, isSquare: false, isLandscape: false };
  }
  if (f === 'square' || f === '1:1') {
    return { format: 'square', width: 1080, height: 1080, aspectLabel: '1:1 square', isVertical: false, isSquare: true, isLandscape: false };
  }
  return { format: 'landscape', width: 1920, height: 1080, aspectLabel: '16:9 landscape', isVertical: false, isSquare: false, isLandscape: true };
}

function getDurationTier(durationSec = 20, toneProfile = TONE_PROFILES.cinematic) {
  const dur = Math.max(12, Math.min(60, Number(durationSec || 20)));
  if (dur >= 46) {
    return {
      tier: 'long',
      durationSec: dur,
      sceneRange: toneProfile.id === 'chaotic' ? [11, 14] : [9, 12],
      avgSceneSec: '4.5-6.5s',
      arcInstruction: '4-ACT MINI BRAND FILM (9-12 distinct scenes, NEVER fewer than 9!): Act 1 Hook & Category Tension -> Act 2 Brand Philosophy & Craft Standards -> Act 3 Deep Interactive Product Flow (2 connected scenes or multi-step UI build) + Signature Catalog Showcase -> Act 4 Grounded Data/Nutrition Proof + Real-Life Daily Moments / Use Cases + Resonant Outro.'
    };
  }
  if (dur >= 26) {
    return {
      tier: 'medium',
      durationSec: dur,
      sceneRange: toneProfile.id === 'chaotic' ? [8, 10] : [7, 9],
      avgSceneSec: '4.0-5.8s',
      arcInstruction: '2-ACT PRODUCT STORY (7-9 distinct scenes, NEVER fewer than 7!): Hook -> Core Brand World -> Live Interactive Flow Simulation -> Product/Catalog Depth -> Grounded Proof/Nutrition Metrics -> Daily Ritual / Use-Case -> Brand Outro.'
    };
  }
  return {
    tier: 'short',
    durationSec: dur,
    sceneRange: toneProfile.sceneRange || [4, 6],
    avgSceneSec: '3.2-4.8s',
    arcInstruction: 'TIGHT LAUNCH SPRINT (4-6 distinct scenes): Hook (first 2-3s tension) -> Core Product Reveal -> Live Interactive Flow Simulation -> Grounded Proof/Metrics -> Clean Outro Lockup.'
  };
}

const STORY_ARCHETYPES = [
  {
    id: 'interactive-ritual',
    label: 'Interactive Product Ritual',
    premise: 'Lead with the core consumer problem, spotlight the flagship interactive workflow/configurator in action with real clicks and state updates, and close with crisp proof.'
  },
  {
    id: 'origin-chronicle',
    label: 'Origin & Craft Chronicle',
    premise: 'Tell the geographic provenance & cleanroom craft story — where raw materials come from, what is intentionally left out, how it enters daily routines.'
  },
  {
    id: 'nutrition-audit',
    label: 'Spec Sheet & Transparency Audit',
    premise: 'Open with bold label-reading skepticism, audit real numbers/specs/per-100g metrics with animated tabular counters, compare pure vs. processed, and prove transparency.'
  },
  {
    id: 'daily-moments',
    label: 'Day-in-the-Life Rhythm',
    premise: 'Follow real time-of-day moments (morning ritual, afternoon break, kitchen/workstation prep) showing exactly how the product fits into real human hours.'
  },
  {
    id: 'founder-pitch',
    label: 'Founder Demo-Day Pitch',
    premise: 'Sharp dry-witted thesis statement, rapid live product walkthrough with cursor clicks, zero-fluff metrics proof, and authoritative domain lockup.'
  },
  {
    id: 'sensory-montage',
    label: 'Kinetic Sensory Montage',
    premise: 'High-tempo beat-locked showcase alternating macro textures, bold typographic statements, interactive snapshots, and rapid product pairings.'
  }
];

function selectStoryArchetype(toneId = 'cinematic', durationSec = 20, format = 'landscape', customPrompt = '') {
  const promptLower = String(customPrompt || '').toLowerCase();
  if (/origin|heritage|craft|story|chronicle|farm|harvest/.test(promptLower)) return STORY_ARCHETYPES[1];
  if (/audit|nutrition|metric|data|transparent|spec|compare/.test(promptLower)) return STORY_ARCHETYPES[2];
  if (/daily|morning|evening|routine|moment|lifestyle/.test(promptLower)) return STORY_ARCHETYPES[3];
  if (/pitch|founder|demo|yc|startup/.test(promptLower)) return STORY_ARCHETYPES[4];
  if (/montage|fast|chaotic|energy|kinetic/.test(promptLower)) return STORY_ARCHETYPES[5];

  if (toneId === 'yc-parody' || toneId === 'deadpan') return STORY_ARCHETYPES[4];
  if (toneId === 'chaotic') return STORY_ARCHETYPES[5];
  if (toneId === 'app-store') return STORY_ARCHETYPES[0];
  if (toneId === 'polished' && durationSec >= 45) return STORY_ARCHETYPES[1];
  if (durationSec >= 35 && format === 'vertical') return STORY_ARCHETYPES[3];
  if (durationSec >= 45) return STORY_ARCHETYPES[2];
  return STORY_ARCHETYPES[0];
}

/**
 * Formats SFX catalog compactly for LLM prompt grounding so generated <audio> tags
 * only cite real bundled files and valid clipped durations.
 */
function formatSfxCatalogForPrompt(toneId) {
  const tone = getToneProfile(toneId);
  const filtered = SFX_CATALOG.filter((s) => {
    if (tone.id === 'chaotic') return true;
    if (s.role.includes('chaotic')) return false;
    return s.hfRisk !== 'high';
  });
  return filtered.map((s) => `- ${s.path} (dur=${s.duration.toFixed(3)}s, ${s.role})`).join('\n');
}

/**
 * Core Creative & Technical Laws injected into Phase 1 (Plan + SPEC) & Phase 2 (Scene Composition)
 */
const HYPERFRAMES_CRAFT_RULES = `
### NON-NEGOTIABLE DESIGN & MOTION CRAFT RULES
1. **Color & Surface Grounding (ZERO DARK-MODE BIAS)**:
   - Light brand sites MUST produce light-mode videos on their exact white/cream ground; dark brand sites stay on their exact dark ground.
   - Multi-band sites: alternate scene grounds across extracted \`colorStats\` full-bleed \`areaBg\` surfaces so the video shifts mood cleanly across acts.
   - Never apply muddy dimming filters (\`brightness(0.45)\`) over clean product photography unless text contrast mathematically demands a localized dark gradient scrim.
   - Copy exact surface CSS from \`designStyles\` (card \`backdropFilter\`, \`border\`, \`borderRadius\`, \`boxShadow\`, button styling) when recreating UI components.
2. **Typography & Hard 28px Readability Floor**:
   - Load and prioritize the project's extracted \`@font-face\` brand fonts verbatim. NEVER default to Playfair + Outfit + Space Mono unless those exact families are in the brand's extracted fonts!
   - Every visible word MUST have >= 4.5:1 contrast with its immediate background.
   - **HARD MINIMUM FONT SIZE = 28px** (2.6% of 1080px short side — zero exceptions!):
     * Desktop (1920x1080) & Vertical (1080x1920): Eyebrows/pills/badges/captions >= 28px, UI/table rows/cards >= 30px-34px, sublines >= 32px, display headlines 68-128px. NEVER author any text smaller than 28px!
   - **Tabular Numbers**: Put \`font-variant-numeric: tabular-nums;\` on EVERY counter, badge, price, percentage, metric, and gram/mg readout so numbers never jitter mid-tween.
   - **Word Reading Floor & Cut-Seam Rule**: Keep any single text line concise (<= 6-8 words unless scene >= 5s) and finish ALL primary text entrances by \`t <= 0.50s\` (outro text & domain CTA MUST finish entering by \`t <= 0.45s\`!) holding steady through the cut (\`>= 0.5 + 0.3 * wordCount\` seconds)! Start primary hero frame/headline emerging at \`t = 0.00s\` (\`opacity: 0.85 -> 1\` or subtle \`y: 8 -> 0\` completing by \`0.32s\` — NEVER \`clipPath: circle(0%)\`, NEVER \`scale: 0\`, NEVER \`opacity: 0\` on the root wrapper or hero card at \`t = 0\`!) so NO cut boundary ever flashes an empty background! Final outro lockup holds >= 2.2s cleanly with AT MOST 2 concise lines (tagline <= 6 words + domain CTA), NEVER repeats Scene 1's hook headline, and if \`logoSrc\` already displays the brand wordmark inside the emblem, show the brand tagline + domain CTA instead of duplicating the brand word twice!
3. **BANNED CLICHÉS (FAIL QA IF PRESENT)**:
   - BANNED: Centered pulsing radial blur orb behind stacked italic display lines.
   - BANNED: Repeating the exact same 2-column (text left + single rounded square photo right) layout on consecutive scenes! Vary layout architecture across scenes (full-bleed frosted glass, 50/50 split, live interactive UI studio, 2x2 or 3-up card shelf, timeline strip, brand outro).
   - BANNED: Pill badges like \`· Handcrafted · Pure ·\` floating above headlines unless the actual site uses that exact badge pattern.
   - BANNED: Showing 3 generic static cards side-by-side when the product has an interactive builder, live code/terminal workflow, calculator, checkout flow, or multi-step UI! Show a LIVE SIMULATED WORKFLOW instead (\`entry -> animated cursor/typing -> live selection state -> morphing CTA/result\`).
   - BANNED: Repeating identical \`opacity: 0, y: 14 -> 0, power2.out\` fade-in across every element on every scene.
   - BANNED: Leaving contact-sheet collage images anywhere in the render, stretching/cropping real product photos awkwardly, or placing favicon thumbnails as main display logos when a real wordmark/SVG logo exists.
4. **Motion Variety & Transition-with-a-Cause (ZERO STATIC SLIDES!)**:
   - EVERY scene MUST animate at least 3 distinct layers — a scene that sits still after 0.5s fails QA!
   - Background \`.bg-wrap\` MUST run a continuous subtle Ken Burns drift (\`scale: 1.06 -> 1.0\` or slow pan \`x: -18 -> 0\`) across the entire scene duration (\`ease: "none"\` or \`"power1.out"\`).
   - Pair curves intentionally to role: \`expo.out\` (0.45-0.65s) for UI frames/panels, \`power4.out\` (0.55-0.75s) for bold display titles, \`back.out(1.35)\` sparingly for pill selections, \`power2.inOut\` for cursor travel & morphs, \`linear\` ONLY for slow background drift.
   - Mix headline reveal choreography ACROSS scenes: e.g. word-by-word \`blur(8px) opacity:0 y:12 -> blur(0) opacity:1 y:0\`, masked \`clipPath: inset(0 100% 0 0) -> inset(0 0% 0 0)\` wipe, SVG rule draw (\`scaleX: 0 -> 1\`), or tabular counter roll-up (\`onUpdate\`). NEVER repeat identical \`opacity: 0, y: 14\` fades on every scene!
   - Interactive Flow Scenes: Whenever the scene shows a builder/configurator/selector, render an actual animated SVG cursor (\`.sim-cursor\`), move it to each real button (\`power2.inOut\`), pulse click (\`scale: 0.92 -> 1\`), flip active button background/border color, populate live preview cards sequentially, and morph the CTA button (e.g. orange -> sage \`"Added 3 Jars ✓"\`)!
   - Transitions MUST follow beat cuts or cause-effect momentum (\`clip-path\` wipe / iris / zoom-through / color-flood / shared card continuity). NEVER dip scene container opacity down to 0.15-0.30 mid-scene!
5. **Shape-Specific Safe Zones & Geometry (\`landscape\`, \`vertical\`, \`square\`)**:
   - **Landscape (\`1920x1080\`)**: Generous 16:9 split grids, 3-column proof shelves, side-by-side interactive studio (\`padding: 72px 110px\`).
   - **Square (\`1080x1080\`)**: Compact 1:1 editorial canvas (\`padding: 68px 72px\`) — use centered lockups, 2-column splits, or 2x2 / stacked vertical grids. NEVER cram 3 narrow horizontal columns into 1080px width!
   - **Vertical (\`1080x1920\`)**: Reels / TikTok / Shorts chrome occludes Top \`0..288px\`, Left \`0..120px\`, Right \`870..1080px\`, Bottom \`1248..1920px\`. Style \`#root\` with **\`box-sizing: border-box; padding: 305px 220px 690px 128px;\`** (inner usable box is ONLY \`732px x 925px\`, \`x: 128..860, y: 305..1230\`)! ALWAYS stack cards vertically (\`flex-direction: column\` or \`grid-template-columns: 1fr\`), NEVER exceed \`width: 100%\` / \`700px\`, keep GSAP \`x\` offsets \`<= 20px\`, and put full-bleed backgrounds at \`position: absolute; inset: 0;\` with \`data-layout-allow-overflow\`.
6. **Hyperframes DOM & GSAP Runtime Contract (EXACT — FOLLOW TO THE LETTER)**:
   - Each scene file \`compositions/<id>.html\` MUST use \`<div id="root" data-composition-id="<id>" data-width="..." data-height="...">\` styled with \`#root { position: relative; inset: 0; width: 100%; height: 100%; overflow: hidden; ... }\` (NEVER style root via a class like \`.s-<id>-root\`, or lint throws \`subcomposition_root_styled_by_class\`). Wrap style, markup, AND script INSIDE \`<template> ... </template>\`:
     \`\`\`html
     <template>
       <style>
         #root { position: relative; inset: 0; width: 100%; height: 100%; overflow: hidden; }
         /* Prefix child selectors cleanly with .scene-<id>-... and NEVER use CSS transition:! */
       </style>
       <div id="root" data-composition-id="<id>" data-width="..." data-height="...">
         ...
       </div>
       <script>
         (function () {
           const root = document.querySelector('[data-composition-id="<id>"]');
           if (!root) return;
           const q = (sel) => root.querySelector(sel);
           const qAll = (sel) => Array.from(root.querySelectorAll(sel));
           const tl = gsap.timeline({ paused: true });
           // ONLY use tl.fromTo(...) or tl.to(...) on child elements — NEVER gsap.from(...)!
           // NEVER use CSS transition:, NEVER use GSAP { text: "..." } (TextPlugin is NOT loaded — animate typewriter/numbers cleanly via onUpdate setting el.textContent = str.slice(0, Math.round(obj.n)))!
           // NEVER use data:image/svg+xml in <img src> (inline <svg> instead), NEVER stack opaque cards covering sibling text!
           window.__timelines = window.__timelines || {};
           window.__timelines['<id>'] = tl;
         })();
       </script>
     </template>
     \`\`\`
   - CRITICAL: \`window.__timelines['<id>']\` MUST be the actual \`gsap.timeline({ paused: true })\` instance (with \`.getChildren\`), NOT an \`{ init }\` wrapper object!
   - CRITICAL: Keep frame \`t = 0.00s\` of EVERY scene populated cleanly (\`first_frame_empty\` fails QA if frame 0 is pure black background without an anchor element at opacity >= 0.75)!
   - NEVER animate CSS \`transform\` inside \`@keyframes\` or set CSS \`transform:\` on elements animated by GSAP \`x/y/scale/rotation\` (triggers \`gsap_css_transform_conflict\`), NEVER animate \`left\`, \`top\`, \`right\`, \`bottom\`, \`width\`, or \`height\` in GSAP (triggers \`gsap_non_transform_motion\` — use \`x\`, \`y\`, \`scale\`, \`opacity\` ONLY!), NEVER use \`drawSVG\` (DrawSVGPlugin is not loaded — use \`scaleX\`/\`scaleY\` or \`strokeDashoffset\`), and NEVER use CSS \`transition:\` (all timing MUST belong to GSAP!).
   - NEVER use \`z-index: -1\` (triggers \`negative_z_index\`). Keep \`#root { isolation: isolate; }\`, keep \`.bg-wrap\`/\`.bg-scrim\` at \`z-index: 0\` (with semi-transparent gradient scrim \`rgba(..., 0.72)\`, NEVER opaque solid color covering foreground!), and keep foreground content containers at \`position: relative; z-index: 2;\`.
   - NEVER render the exact same \`<img src="...">\` twice inside one scene (triggers \`duplicate_media_discovery_risk\`) — use a \`[BACKDROP TEXTURE]\` (or gradient) for \`.bg-wrap\` and distinct \`[PRODUCT PHOTO]\`s for cards.
   - NEVER call \`tl.set(..., { opacity: 0 }, 0)\` (triggers \`gsap_timeline_set_initial_hide\`). Use \`gsap.set(...)\` before the timeline or \`tl.fromTo(...)\` starting main elements visible or emerging at \`t = 0\`!
   - Keep ALL panels/cards/badges comfortably INSIDE the canvas padding bounds (\`64px\` inset desktop; 9:16 safe margins vertical) so zero \`container_overflow\` or \`panel_out_of_canvas\` findings occur! Put \`data-layout-allow-overflow\` ONLY on full-bleed background wrappers (\`.bg-wrap\`, \`.bg-media\`).
   - Use helper \`window.__sampleAudio && window.__sampleAudio(t)\` inside timelines ONLY for subtle ambient glow / equalizer bars — never jitter readable text or containers!
7. **Deterministic Grounding (ZERO FABRICATION)**:
   - ONLY reference asset file paths listed in \`AVAILABLE ASSETS\`, ONLY cite numbers/metrics/specs/ingredients/usernames actually found in \`EXTRACTED CONTENT\` or \`SITE FLOWS\` — NEVER invent fake dollar prices, fake star counts, fake "10,000+ users" claims, or wrong product pairings (match berry photos strictly to matching berry titles)!
`.trim();

/**
 * Generates clean @font-face CSS directly from hyperframes capture's fonts-manifest.json
 */
function buildFontFaceCss(fontsManifest, fontsRelPath = './assets/fonts') {
  if (!Array.isArray(fontsManifest) || !fontsManifest.length) return '';
  const rules = [];
  const seen = new Set();
  for (const f of fontsManifest) {
    if (!f || !f.file || !f.family || f.isIcon) continue;
    const key = `${f.family}|${f.weight || 400}|${f.style || 'normal'}|${f.file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hasWghtAxis = Array.isArray(f.variationAxes) && f.variationAxes.includes('wght');
    const weight = hasWghtAxis ? '100 900' : String(f.weight || 400);
    rules.push(
      `@font-face {\n` +
      `  font-family: '${String(f.family).replace(/'/g, '')}';\n` +
      `  src: url('${fontsRelPath}/${f.file}') format('woff2');\n` +
      `  font-weight: ${weight};\n` +
      `  font-style: ${f.style || 'normal'};\n` +
      `  font-display: block;\n` +
      `}`
    );
  }
  return rules.join('\n');
}

/**
 * Ensures any LLM-generated scene HTML complies strictly with Hyperframes sub-composition contract
 * (<template><style>...</style><div data-composition-id="...">...</div><script>...window.__timelines[id]=tl</script></template>)
 */
function sanitizeSceneHtml(rawHtml, sceneId, width = 1920, height = 1080, opts = {}) {
  let html = String(rawHtml || '').trim();
  html = html.replace(/^```(?:html|xml)?\s*/i, '').replace(/\s*```$/i, '').trim();

  // Extract inner content if full <!DOCTYPE html> was mistakenly emitted
  if (/<!DOCTYPE/i.test(html) || /<html[\s>]/i.test(html)) {
    const tplMatch = html.match(/<template\b[^>]*>([\s\S]*?)<\/template>/i);
    if (tplMatch) {
      html = `<template>\n${tplMatch[1].trim()}\n</template>`;
    } else {
      const styleMatch = html.match(/<style\b[\s\S]*?<\/style>/i);
      const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const scriptMatch = html.match(/<script\b(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/i);
      const innerBody = (bodyMatch ? bodyMatch[1] : html).replace(/<script\b[\s\S]*?<\/script>/gi, '').trim();
      html = `<template>\n${styleMatch ? styleMatch[0] : ''}\n${innerBody}\n${scriptMatch ? scriptMatch[0] : ''}\n</template>`;
    }
  }

  // If <script> sits outside </template>, move it inside </template> so inlineSubCompositions evaluates it cleanly
  if (/<\/template>\s*<script\b[\s\S]*?<\/script>/i.test(html)) {
    const trailingScript = html.match(/<\/template>\s*(<script\b[\s\S]*?<\/script>)/i);
    if (trailingScript) {
      html = html.replace(/<\/template>\s*<script\b[\s\S]*?<\/script>/i, `${trailingScript[1]}\n</template>`);
    }
  }

  // Wrap bare markup inside <template> if missing
  if (!/<template\b/i.test(html)) {
    html = `<template>\n${html}\n</template>`;
  }

  // Ensure root element inside <template> carries id="root" + data-composition-id="${sceneId}" (avoids subcomposition_root_styled_by_class lint errors!)
  html = html.replace(
    /<div\b([^>]*data-composition-id=["'][^"']+["'][^>]*)>/i,
    (full, attrs) => {
      let updatedAttrs = attrs.replace(/data-composition-id=["'][^"']+["']/i, `data-composition-id="${sceneId}"`);
      const clsMatch = updatedAttrs.match(/\bclass=["']([^"']+)["']/i);
      if (clsMatch) {
        for (const cls of clsMatch[1].trim().split(/\s+/)) {
          if (cls && (cls.includes('root') || cls.includes(`scene-${sceneId}`) || cls.includes(`s-${sceneId}-root`))) {
            const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            html = html.replace(new RegExp(`\\.${escaped}\\b`, 'g'), '#root');
          }
        }
      }
      if (!/\bid=["']root["']/i.test(updatedAttrs)) {
        if (/\bid=["'][^"']+["']/i.test(updatedAttrs)) {
          updatedAttrs = updatedAttrs.replace(/\bid=["'][^"']+["']/i, 'id="root"');
        } else {
          updatedAttrs = ` id="root"${updatedAttrs}`;
        }
      }
      return `<div${updatedAttrs}>`;
    }
  );
  if (!new RegExp(`data-composition-id=["']${sceneId}["']`).test(html)) {
    html = html.replace(
      /(<\/style>\s*|<template[^>]*>\s*)<div\b([^>]*)>/i,
      `$1<div id="root"$2 data-composition-id="${sceneId}" data-width="${width}" data-height="${height}">`
    );
  }

  // Strip wall-clock CSS transitions that trigger css_transition_used warnings
  html = html.replace(/\btransition(?:-[a-z]+)?\s*:\s*[^;{}]+;?/gi, '');

  // Eliminate negative z-index rules (`negative_z_index`) that sink backgrounds/content behind #root
  html = html.replace(/\bz-index\s*:\s*-\d+\b/gi, 'z-index: 0');

  // Convert standalone `tl.set(target, props, 0);` to immediate `gsap.set(...)` (`gsap_timeline_set_initial_hide`)
  html = html.replace(/\btl\.set\(([^;\n]+),\s*0\s*\)\s*;/g, 'gsap.set($1);');

  // Enforce hard 28px font-size floor for readable text (avoids text_below_floor warnings)
  html = html.replace(/(\bfont-size\s*:\s*)(\d+(?:\.\d+)?)px/gi, (full, prefix, numStr) => {
    const n = Number(numStr);
    if (Number.isFinite(n) && n >= 10 && n < 28) return `${prefix}28px`;
    return full;
  });

  // Fix broken escaped quotes inside data:image/svg+xml URLs that cause HTTP 404s
  html = html.replace(/<img\b[^>]*src=["'][^"']*data:image\/svg\+xml[^"']*["'][^>]*>/gi, (m) => {
    const cls = (m.match(/\bclass=["']([^"']*)["']/i) || [])[1] || 'inline-vector';
    return `<span class="${cls}" style="display:inline-block;width:28px;height:28px;"></span>`;
  });

  // Replace fragile { init(root) { ... } } object wrapper if an LLM emitted old style instead of gsap.timeline
  html = html.replace(
    /window\.__timelines\[['"`][^'"`]+['"`]\]\s*=\s*\{\s*init\s*:\s*function\s*\(\s*(\w+)\s*\)\s*\{([\s\S]*?)\}\s*\};?/i,
    (_m, rootVar, body) =>
      `(function() {\n  var ${rootVar} = document.querySelector('[data-composition-id="${sceneId}"]') || document;\n${body.replace(/\breturn\s+(\w+)\s*;/, `window.__timelines = window.__timelines || {};\n  window.__timelines['${sceneId}'] = $1;\n  return $1;`)}\n})();`
  );

  // Strip infinite repeats that break finite Hyperframes composition timelines (`gsap_infinite_repeat`)
  html = html.replace(/\brepeat\s*:\s*-1\b/gi, 'repeat: 0');

  // Ensure bg-wrap / full-bleed background wrappers & sim-cursor have data-layout-allow-overflow
  html = html.replace(/<(div|section|figure|img|svg)\b([^>]*class=["'][^"']*\b(?:bg-wrap|bg-media|bg-photo|backdrop|hero-bleed|full-bleed|orb|glow|sim-cursor)[^"']*["'][^>]*)>/gi, (m, tag, attrs) => {
    if (/data-layout-allow-overflow/i.test(attrs)) return m;
    return `<${tag}${attrs} data-layout-allow-overflow>`;
  });

  // Fix accidental trailing backslashes inside src="..."/href="..." from unescaped JSON
  html = html.replace(/\b(src|href)=["']([^"']*?)\\+["']/gi, '$1="$2"');

  // Remove any external Google Fonts or CDN GSAP links / @import rules inside scene template
  html = html.replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/gi, '');
  html = html.replace(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)\s*;?/gi, '');
  html = html.replace(/<script[^>]+src=[^>]+gsap[^>]*>\s*<\/script>/gi, '');

  // Strip hallucinated @font-face rules referencing non-hashed/invented woff2 paths and inject verified extracted @font-face CSS so sub-composition lint passes font_family_without_font_face cleanly
  const fontFaceCss = String(opts?.fontFaceCss || '').trim();
  const baseLayeringCss =
    `#root { isolation: isolate; box-sizing: border-box; }\n` +
    `:where(#root > div, #root > section, #root > main, #root > header, #root > article) { position: relative; z-index: 2; }\n` +
    `:where(#root > [class*="bg-"], #root > [class*="scrim"], #root > [class*="backdrop"], #root > [class*="halo"], #root > [class*="glow"]) { z-index: 0; }`;
  const injectedHeadCss = fontFaceCss ? `${fontFaceCss}\n${baseLayeringCss}` : baseLayeringCss;
  html = html.replace(/@font-face\s*\{[\s\S]*?\}/gi, '');
  if (/<style\b[^>]*>/i.test(html)) {
    html = html.replace(/<style\b([^>]*)>/i, `<style$1>\n${injectedHeadCss}\n`);
  } else {
    html = html.replace(/<template\b[^>]*>/i, `<template>\n<style>\n${injectedHeadCss}\n</style>`);
  }

  // Ensure safe paused: true on gsap.timeline()
  html = html.replace(/gsap\.timeline\(\s*\)/g, 'gsap.timeline({ paused: true })');
  html = html.replace(/gsap\.timeline\(\s*\{(?![^}]*paused)/g, 'gsap.timeline({ paused: true, ');

  // Ensure window.__timelines[sceneId] registration uses exact sceneId
  html = html.replace(/window\.__timelines\[['"`]([^'"`]+)['"`]\]/g, `window.__timelines['${sceneId}']`);
  if (!/window\.__timelines\s*=/.test(html) && html.includes('window.__timelines')) {
    html = html.replace(/(window\.__timelines\[)/, 'window.__timelines = window.__timelines || {};\n  $1');
  }

  // Enforce vertical safe-zone container padding cleanly if a 1080x1920 vertical scene omitted top/right/bottom/left clearance
  if (height > width) {
    html = html.replace(/#root\s*\{([^}]*)\}/g, (m, inner) => {
      if (!/padding|width|height|background|position/i.test(inner)) return m;
      const padMatch = inner.match(/\bpadding\s*:\s*(\d+)px\s+(\d+)px\s+(\d+)px\s+(\d+)px/i);
      const hasAllSafe = padMatch && Number(padMatch[1]) >= 295 && Number(padMatch[2]) >= 210 && Number(padMatch[3]) >= 675 && Number(padMatch[4]) >= 120;
      if (hasAllSafe) return m;
      const cleanedInner = inner.replace(/\bpadding(?:-(?:top|right|bottom|left))?\s*:[^;]+;?/gi, '');
      return `#root { ${cleanedInner}; box-sizing: border-box; padding: 305px 220px 690px 128px; }`;
    });
  }

  return html;
}

/**
 * Ensures scene *.motion.json sidecar strictly matches Hyperframes schema
 */
function buildValidMotionJson(sceneSpec, rawMotionJson) {
  const duration = Number(sceneSpec.duration || 4);
  const id = String(sceneSpec.id || 'scene');
  let obj = rawMotionJson && typeof rawMotionJson === 'object' ? { ...rawMotionJson } : {};
  const elements = [];
  if (Array.isArray(obj.elements)) {
    for (const el of obj.elements) {
      if (!el || !el.selector) continue;
      const item = {
        selector: String(el.selector),
        appearsBy: Math.max(0.05, Math.min(duration - 0.1, Number(el.appearsBy ?? 0.6)))
      };
      if (el.label) item.label = String(el.label);
      if (el.before) item.before = String(el.before);
      if (el.after) item.after = String(el.after);
      if (typeof el.staysInFrame === 'boolean') item.staysInFrame = el.staysInFrame;
      if (typeof el.keepsMoving === 'boolean') item.keepsMoving = el.keepsMoving;
      if (typeof el.opacityAbove === 'number') item.opacityAbove = el.opacityAbove;
      elements.push(item);
    }
  }
  if (!elements.length) {
    elements.push({
      selector: '#root',
      appearsBy: 0.25,
      staysInFrame: true,
      label: `Scene ${id} primary container`
    });
  }
  if (!elements.some((el) => el.keepsMoving)) {
    elements.push({
      selector: '#root',
      keepsMoving: true,
      label: `Scene ${id} continuous motion`
    });
  }
  return {
    composition: id,
    duration,
    elements
  };
}

/**
 * Snap an arbitrary timestamp to nearest strongCue within +/-0.15s or beat within +/-0.10s
 */
function snapTimestampToCues(targetSec, cues) {
  const t = Number(targetSec || 0);
  if (!cues || typeof cues !== 'object') return Number(t.toFixed(2));
  const strongCues = Array.isArray(cues.windowStrongCues) && cues.windowStrongCues.length
    ? cues.windowStrongCues
    : (Array.isArray(cues.strongCues) ? cues.strongCues : []);
  let best = null;
  let bestDist = Infinity;
  for (const c of strongCues) {
    const ct = typeof c === 'number' ? c : Number(c?.time);
    if (!Number.isFinite(ct)) continue;
    const dist = Math.abs(ct - t);
    if (dist <= 0.15 && dist < bestDist) {
      bestDist = dist;
      best = ct;
    }
  }
  if (best !== null) return Number(best.toFixed(2));

  const beats = Array.isArray(cues.beats) ? cues.beats : [];
  for (const b of beats) {
    const bt = typeof b === 'number' ? b : Number(b?.time);
    if (!Number.isFinite(bt)) continue;
    const dist = Math.abs(bt - t);
    if (dist <= 0.10 && dist < bestDist) {
      bestDist = dist;
      best = bt;
    }
  }
  return Number((best !== null ? best : t).toFixed(2));
}

/**
 * Builds non-overlapping ascending data-track-index audio tags for index.html,
 * preventing any clip_media_fit or overlapping sibling audio errors.
 */
function buildAudioClipsHtml({ musicSrc, musicVolume, durationSec, musicDurationSec = 0, sfxClips = [], noMusic = false, noSfx = false }) {
  const tags = [];
  let trackIdx = 3;

  if (!noMusic && musicSrc) {
    const vol = Math.max(0.08, Math.min(0.45, Number(musicVolume || 0.34)));
    const safeMusicDur = musicDurationSec > 1
      ? Math.max(1, Math.min(durationSec, musicDurationSec - 0.05))
      : durationSec;
    tags.push(
      `  <audio id="bg-music" class="clip" data-start="0" data-duration="${safeMusicDur.toFixed(2)}" data-track-index="${trackIdx}" data-volume="${vol.toFixed(2)}" data-fade-in="0.35" data-fade-out="1.0" src="${musicSrc}"></audio>`
    );
    trackIdx += 1;
  }

  if (!noSfx && Array.isArray(sfxClips) && sfxClips.length) {
    // Sort and assign strictly non-overlapping time lanes so sibling audio clips never collide on same trackIndex
    const valid = sfxClips
      .map((c, idx) => {
        const srcPath = String(c.src || '').replace(/^\.?\/*(assets\/sfx\/)?/, '');
        if (!srcPath || (!SFX_DURATION_MAP.has(srcPath) && !c.allowCustom)) return null;
        const maxDur = SFX_DURATION_MAP.get(srcPath) || Number(c.duration || 0.25);
        const start = Math.max(0, Math.min(durationSec - 0.15, Number(c.start || 0)));
        const dur = Math.max(0.01, Math.min(maxDur - 0.002, Number(c.duration || maxDur), durationSec - start - 0.05));
        if (dur < 0.008) return null;
        const vol = Math.max(0.25, Math.min(0.85, Number(c.volume || 0.65)));
        return {
          id: `sfx-${idx}-${srcPath.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`,
          start: Number(start.toFixed(3)),
          duration: Number(dur.toFixed(3)),
          volume: Number(vol.toFixed(2)),
          src: `assets/sfx/${srcPath}`
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.start - b.start);

    // Pack into non-overlapping lanes (reuse lane if previous ended + 0.05s earlier)
    const lanes = [];
    for (const clip of valid) {
      let assigned = -1;
      for (let i = 0; i < lanes.length; i += 1) {
        if (lanes[i] + 0.05 <= clip.start) {
          assigned = i;
          lanes[i] = clip.start + clip.duration;
          break;
        }
      }
      if (assigned === -1) {
        assigned = lanes.length;
        lanes.push(clip.start + clip.duration);
      }
      const finalTrack = trackIdx + assigned;
      tags.push(
        `  <audio id="${clip.id}" class="clip" data-start="${clip.start}" data-duration="${clip.duration}" data-track-index="${finalTrack}" data-volume="${clip.volume}" src="${clip.src}"></audio>`
      );
    }
  }

  return tags.join('\n');
}

/**
 * Generates unified Hyperframes v2 root composition index.html wiring:
 * - local ./lib/gsap.min.js + ./lib/audio-data.js + window.__sampleAudio(t)
 * - extracted @font-face rules
 * - track-0 scene clips (data-composition-src="./compositions/<id>.html")
 * - track-indexed non-overlapping music + SFX <audio> tags
 */
function assembleCompositionIndexHtml({
  compositionId = 'main',
  width = 1920,
  height = 1080,
  fps = 30,
  durationSec = 20,
  title = 'Launch Film',
  fontFaceCss = '',
  primaryBg = '#0E1420',
  compositionVariables = [],
  scenes = [],
  audioClipsHtml = ''
}) {
  const safeVarJson = JSON.stringify(compositionVariables || []).replace(/'/g, '&#39;');
  const clipTags = (scenes || [])
    .map((s, idx) => {
      const id = String(s.id || `scene-${idx + 1}`).replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
      const start = Number(s.start ?? 0).toFixed(2);
      const dur = Number(s.duration ?? 4).toFixed(2);
      const track = Number(s.trackIndex ?? 1);
      return `  <div id="${id}" class="clip" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${start}" data-duration="${dur}" data-track-index="${track}" data-track-kind="graphics" data-width="${width}" data-height="${height}"></div>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en" data-composition-variables='${safeVarJson}'>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${width}, initial-scale=1" />
<title>${String(title || 'Launch Film').replace(/[<>&]/g, '')}</title>
<script src="./lib/gsap.min.js"></script>
<script src="./lib/audio-data.js"></script>
<script>
  window.__timelines = window.__timelines || {};
  window.__sampleAudio = function(sec) {
    var d = window.__BRAG_AUDIO_DATA;
    if (!d || !Array.isArray(d.frames) || !d.frames.length) return { rms: 0, bass: 0, mid: 0, high: 0 };
    var idx = Math.max(0, Math.min(d.frames.length - 1, Math.round((Number(sec) || 0) * (d.fps || 30))));
    var f = d.frames[idx] || [0, 0, 0, 0];
    return { rms: f[0] || 0, bass: f[1] || 0, mid: f[2] || 0, high: f[3] || 0 };
  };
</script>
<style>
${fontFaceCss || ''}
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    margin: 0;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${primaryBg};
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
  #root {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${primaryBg};
  }
  .clip {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .tabular-nums { font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div id="root" data-composition-id="${String(compositionId).replace(/[^a-z0-9-_]/gi, '-')}" data-start="0" data-duration="${Number(durationSec).toFixed(2)}" data-width="${width}" data-height="${height}">
${clipTags}
${audioClipsHtml ? '\n' + audioClipsHtml : ''}
</div>
<script>
  window.__timelines = window.__timelines || {};
  window.__timelines["${String(compositionId).replace(/[^a-z0-9-_]/gi, '-')}"] = gsap.timeline({ paused: true });
</script>
</body>
</html>
`;
}

/**
 * Vision Director P0 / P1 Review Rubric Prompt (from /hyperframes/references/review.md + /brag/references/step-4-deliver.md)
 */
const VISION_DIRECTOR_RUBRIC = `
Evaluate EVERY provided keyframe sheet (review-beats.jpg, review-phone.jpg, review-seam-*.jpg) AND checkReport output against this P0/P1 Production Quality Rubric:

### P0 CRITICAL FAILURES (MUST FIX):
1. Blank, near-black, whiteout, or stalled frame (stuck at opacity:0 or unrendered asset at any beat).
2. Visible image corruption, broken <img> placeholder, or contact-sheet collage accidentally rendered as a background/card photo.
3. Text clipped out of frame, clipped at edge, colliding/overlapping sibling labels, OR inside the 9:16 mobile safe-zone forbidden borders (y<288, y>1248, x<120, x>888 or x>780 below y=840).
4. Product photo mismatch or gross aspect distortion.
5. Contrast failure where foreground text blends into background (under 4.5:1) or dimmed murky screen (\`opacity:0.18\` mid-transition dip).
6. Wrong brand color regime (e.g., light-mode brand forced into dark void without brand basis) or completely off-brand/invented pricing/stats.

### P1 CRAFT FAILURES (FIX IF SPOTTED):
1. All scenes look visually identical or rely on BANNED clichés (glow orb + stacked serif lines + pill chips, or 3 static feature cards when interactive demo works better).
2. Unreadable micro text (< 18px on desktop / < 24px on vertical).
3. Dead-still hero frame over >1.5s without ambient drift or focal progression, or transition seam clipping half-revealed text mid-cut.
4. Poster/Thumbnail suitability: Identify the single sharpest, clearest, highest-brand-recognition timestamp (\`bestPosterTimeSec\`) where headline, hero visual/product, and brand logo are all cleanly settled at full opacity (NEVER mid-transition, NEVER a dim closing frame).
`.trim();

/**
 * Flattens Hyperframes v0.10.x nested check --json report across lint, runtime,
 * layout, motion, contrast, craft, and audio buckets.
 */
function flattenCheckFindings(checkReport) {
  if (!checkReport || typeof checkReport !== 'object') {
    return { ok: false, errorCount: 1, warningCount: 0, errors: [{ code: 'invalid_check_report', message: 'Missing check report' }], warnings: [] };
  }
  const buckets = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'];
  const errors = [];
  const warnings = [];
  for (const b of buckets) {
    const sec = checkReport[b];
    if (!sec) continue;
    const list = sec.findings || sec.issues || [];
    for (const f of list) {
      if (!f) continue;
      const item = {
        bucket: b,
        code: f.code || b,
        severity: f.severity || 'warning',
        file: f.sourceFile ? String(f.sourceFile).split(/[\\/]/).pop() : '',
        message: f.message || '',
        fixHint: f.fixHint || ''
      };
      if (item.severity === 'error') errors.push(item);
      else if (item.severity === 'warning') warnings.push(item);
    }
  }
  // Also preserve legacy top-level arrays if present
  for (const f of checkReport.errors || []) errors.push(f);
  for (const f of checkReport.warnings || []) warnings.push(f);

  return {
    ok: checkReport.ok === true && errors.length === 0,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings
  };
}

module.exports = {
  TONE_PROFILES,
  SFX_CATALOG,
  SFX_DURATION_MAP,
  STORY_ARCHETYPES,
  HYPERFRAMES_CRAFT_RULES,
  VISION_DIRECTOR_RUBRIC,
  getToneProfile,
  getFormatDimensions,
  getDurationTier,
  selectStoryArchetype,
  formatSfxCatalogForPrompt,
  buildFontFaceCss,
  sanitizeSceneHtml,
  buildValidMotionJson,
  snapTimestampToCues,
  buildAudioClipsHtml,
  assembleCompositionIndexHtml,
  flattenCheckFindings
};
