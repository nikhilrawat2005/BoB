'use strict';

/**
 * Palette-Faithful, Safe-Zone-Compliant Hyperframes Fallback Generator
 * ---------------------------------------------------------------------
 * Used ONLY when LLM parallel generation fails or as per-scene deterministic
 * safety net inside bragDirector. Complies strictly with:
 * - Light vs dark brand fidelity (never forces dark navy on light sites)
 * - Exact @font-face font stacks
 * - 9:16 Reels/TikTok/Shorts safe margins (x: 120..870, y: 300..1220)
 * - Hyperframes <template> + window.__timelines[id] contract
 * - Zero BANNED glowing blur orbs or muddy mid-scene opacity dips
 */

const {
  getToneProfile,
  buildAudioClipsHtml,
  assembleCompositionIndexHtml,
  buildValidMotionJson
} = require('./bragSkillsKnowledge');

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateCleanly(str, maxLen = 62) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const sub = s.slice(0, maxLen);
  const lastSpace = sub.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.45 ? sub.slice(0, lastSpace) : sub).replace(/[,;:\-]+$/, '').trim();
}

function buildFallbackPlanScenes(durationSec = 20, toneId = 'cinematic', siteMeta = {}) {
  const brand = siteMeta.brandName || siteMeta.title || 'Product Launch';
  const tagline = truncateCleanly(siteMeta.tagline || siteMeta.headings?.[0] || 'Built for clarity and speed.', 84);
  const imgs = (siteMeta.showcaseImages || []).map((a) => a.src);
  const backdropImgs = (siteMeta.showcaseImages || [])
    .filter((a) => /\[BACKDROP TEXTURE/i.test(a.description || ''))
    .map((a) => a.src);
  const productImgs = (siteMeta.showcaseImages || [])
    .filter((a) => !/\[BACKDROP TEXTURE/i.test(a.description || ''))
    .map((a) => a.src);
  const pickProd = (i) => productImgs[i % Math.max(1, productImgs.length)] || imgs[i % Math.max(1, imgs.length)] || '';
  const pickBg = (i) => backdropImgs[i % Math.max(1, backdropImgs.length)] || '';

  const grounds = siteMeta.palette?.sectionGrounds || [siteMeta.palette?.background || '#0E1420'];
  const bg0 = grounds[0] || siteMeta.palette?.background || '#0E1420';
  const bg1 = grounds[1] || bg0;
  const bg2 = grounds[2] || bg1;
  const text = siteMeta.palette?.text || '#F6EFE2';
  const accent = siteMeta.palette?.accent || '#DF7F25';

  const sentenceHeadings = (siteMeta.headings || []).filter((h) => h && h.length >= 14 && h !== h.toUpperCase());
  const allHeadings = sentenceHeadings.length ? sentenceHeadings : (siteMeta.headings || []);
  const cleanDomain = String(siteMeta.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

  const coreScenes = [
    {
      id: 'hook',
      visualType: 'hero-hook',
      weight: 0.18,
      beatGoal: 'Open with immediate brand & category authority',
      groundBg: bg0,
      textColor: text,
      accentColor: accent,
      eyebrow: brand.toUpperCase(),
      headline: truncateCleanly(allHeadings[0] || tagline.split(/[.!?]/)[0] || brand, 48),
      subline: '',
      factualData: allHeadings.slice(1, 3),
      layoutConcept: 'Editorial hero frame with crisp edge typography and gentle motion drift',
      heroAssetSrc: pickBg(0) || pickProd(0),
      secondaryAssetSrcs: []
    },
    {
      id: 'reveal',
      visualType: 'editorial-split',
      weight: 0.22,
      beatGoal: 'Show the real product showcase & key differentiation',
      groundBg: bg1,
      textColor: text,
      accentColor: accent,
      eyebrow: 'SIGNATURE LINE',
      headline: truncateCleanly(allHeadings[1] || tagline || 'Designed around real craft.', 56),
      subline: truncateCleanly(siteMeta.ctas?.[0]?.text || 'Explore more', 42),
      factualData: allHeadings.slice(2, 5),
      layoutConcept: 'Editorial split pairing grounded product visual with crisp copy',
      heroAssetSrc: pickProd(0),
      secondaryAssetSrcs: [pickProd(1), pickProd(2)].filter(Boolean)
    },
    {
      id: 'interactive-flow',
      visualType: 'interactive-flow',
      weight: 0.25,
      beatGoal: 'Simulate live product configurator / core user interaction',
      groundBg: bg2,
      textColor: text,
      accentColor: accent,
      eyebrow: 'INTERACTIVE FLOW',
      headline: truncateCleanly(allHeadings[2] || 'Build your daily ritual.', 52),
      subline: truncateCleanly(siteMeta.ctas?.[0]?.text || 'Confirm Selection', 28),
      factualData: (siteMeta.headings || []).slice(1, 4),
      layoutConcept: 'Interactive glass studio panel with animated cursor and live preview cards',
      interactiveFlow: 'Cursor clicks option pills in sequence -> preview cards appear -> CTA confirms',
      heroAssetSrc: pickBg(1) || pickBg(0),
      secondaryAssetSrcs: [pickProd(0), pickProd(1), pickProd(2)].filter(Boolean)
    },
    {
      id: 'highlights',
      visualType: 'multi-card-proof',
      weight: 0.19,
      beatGoal: 'Highlight grounded offerings & proof details without overlap',
      groundBg: bg1,
      textColor: text,
      accentColor: accent,
      eyebrow: 'PROOF & CLARITY',
      headline: truncateCleanly(allHeadings[3] || allHeadings[0] || 'Crafted in every detail.', 52),
      subline: '',
      factualData: (siteMeta.headings || []).slice(1, 4),
      layoutConcept: 'Staggered proof shelf grounded in real visual assets',
      heroAssetSrc: pickProd(2),
      secondaryAssetSrcs: [pickProd(3), pickProd(4)].filter(Boolean)
    }
  ];

  if (durationSec >= 26) {
    coreScenes.push(
      {
        id: 'provenance',
        visualType: 'editorial-split',
        weight: 0.14,
        beatGoal: 'Highlight sourcing and craft standards',
        groundBg: bg0,
        textColor: text,
        accentColor: accent,
        eyebrow: 'PROVENANCE',
        headline: truncateCleanly(allHeadings[4] || 'Single-origin sourcing.', 48),
        subline: '',
        factualData: allHeadings.slice(0, 3),
        layoutConcept: 'Editorial split showcasing sourcing craft',
        heroAssetSrc: pickProd(3),
        secondaryAssetSrcs: []
      },
      {
        id: 'daily-moments',
        visualType: 'daily-timeline',
        weight: 0.14,
        beatGoal: 'Show everyday ritual moments across the day',
        groundBg: bg2,
        textColor: text,
        accentColor: accent,
        eyebrow: 'DAILY MOMENTS',
        headline: truncateCleanly(allHeadings[5] || 'From morning bowl to evening break.', 52),
        subline: '',
        factualData: ['07:30 AM · Morning Ritual', '01:00 PM · Midday Crunch', '04:30 PM · Evening Break'],
        layoutConcept: 'Three-step daily timeline strip',
        heroAssetSrc: pickBg(0),
        secondaryAssetSrcs: [pickProd(1), pickProd(4), pickProd(5)].filter(Boolean)
      }
    );
  }

  if (durationSec >= 46) {
    coreScenes.push(
      {
        id: 'craft-standards',
        visualType: 'multi-card-proof',
        weight: 0.12,
        beatGoal: 'Reinforce quality checks and ingredient purity',
        groundBg: bg1,
        textColor: text,
        accentColor: accent,
        eyebrow: 'QUALITY STANDARDS',
        headline: 'Pure ingredients, zero shortcuts.',
        subline: '',
        factualData: ['Small-batch care', 'Zero added filler', 'Reusable glass jars'],
        layoutConcept: 'Structured proof cards with crisp spacing',
        heroAssetSrc: pickBg(1) || pickBg(0),
        secondaryAssetSrcs: [pickProd(4), pickProd(5), pickProd(0)].filter(Boolean)
      },
      {
        id: 'collection-lineup',
        visualType: 'editorial-split',
        weight: 0.12,
        beatGoal: 'Spotlight signature pantry pairings',
        groundBg: bg0,
        textColor: text,
        accentColor: accent,
        eyebrow: 'THE COLLECTION',
        headline: 'Whole harvests, ready to pair.',
        subline: '',
        factualData: allHeadings.slice(1, 4),
        layoutConcept: 'Clean split showcase',
        heroAssetSrc: pickProd(5),
        secondaryAssetSrcs: []
      }
    );
  }

  coreScenes.push({
    id: 'outro',
    visualType: 'brand-outro',
    weight: 0.16,
    beatGoal: 'Clean quiet outro hold with logo & URL CTA (>= 2.2s)',
    groundBg: bg0,
    textColor: text,
    accentColor: accent,
    eyebrow: '',
    headline: truncateCleanly(tagline.split(/[.!?]/)[0] || brand, 48),
    subline: cleanDomain,
    factualData: [],
    layoutConcept: 'Quiet authoritative brand lockup holding steady >= 2.2s',
    heroAssetSrc: pickBg(0),
    secondaryAssetSrcs: []
  });

  const weightSum = coreScenes.reduce((acc, s) => acc + (s.weight || 1), 0) || 1;
  let cursor = 0;
  return coreScenes.map((s, idx) => {
    const isLast = idx === coreScenes.length - 1;
    const rawDur = isLast
      ? Number((durationSec - cursor).toFixed(2))
      : Number(((durationSec * (s.weight || 1)) / weightSum).toFixed(2));
    const start = Number(cursor.toFixed(2));
    cursor += rawDur;
    const { weight, ...rest } = s;
    return { ...rest, start, duration: Math.max(1.8, rawDur) };
  });
}

function buildFallbackPlan({ targetUrl, toneProfile, customPrompt, durationSec, siteMeta, musicCuesMap }) {
  const stem = musicCuesMap?.[toneProfile.musicStem]
    ? toneProfile.musicStem
    : (Object.keys(musicCuesMap || {})[0] || toneProfile.musicStem);
  const sceneSpecs = buildFallbackPlanScenes(durationSec, toneProfile.id, siteMeta);
  const brand = siteMeta.brandName || siteMeta.title || 'Launch';
  return {
    musicStem: stem,
    musicVolume: toneProfile.musicVolume,
    palette: {
      colorScheme: siteMeta.palette?.colorScheme || 'dark',
      primaryBg: siteMeta.palette?.background || '#0E1420',
      sectionGrounds: siteMeta.palette?.sectionGrounds || ['#0E1420'],
      text: siteMeta.palette?.text || '#F6EFE2',
      accent: siteMeta.palette?.accent || '#DF7F25',
      secondaryAccent: siteMeta.palette?.secondaryAccent || '#FFD59E'
    },
    chosenFonts: {
      display: siteMeta.fonts?.[0] || 'Inter',
      sans: siteMeta.fonts?.[1] || siteMeta.fonts?.[0] || 'Inter',
      mono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
    },
    specMd: `# SPEC — ${brand}\n- Duration: ${durationSec}s | Palette: ${siteMeta.palette?.colorScheme || 'dark'} (${siteMeta.palette?.background || '#0E1420'})\n- Deterministic safe-zone fallback plan.`,
    bragPlanMd: `# ${brand} Launch Plan\n${sceneSpecs.map((s) => `- **${s.id}** (${s.start}s - ${(s.start + s.duration).toFixed(1)}s): ${s.headline}`).join('\n')}`,
    compositionBriefMd: `Fallback composition grounded in ${brand} palette (${siteMeta.palette?.background}) and fonts (${(siteMeta.fonts || []).join(', ')}).`,
    shareCopy: `${brand} — ${siteMeta.tagline || ''}\n${targetUrl}`,
    sceneSpecs
  };
}

function isLightHexColor(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum >= 0.45;
}

function buildSingleFallbackScene({ scene, sceneIndex, totalScenes, width = 1920, height = 1080, palette = {}, fonts = {}, siteMeta = {} }) {
  const id = String(scene.id || `scene-${sceneIndex + 1}`).replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
  const isVertical = height > width;
  const isSquare = Math.abs(width - height) < 40;
  const dur = Number(scene.duration || 4);
  const bg = scene.groundBg || palette.primaryBg || '#0E1420';
  const text = scene.textColor || palette.text || '#F6EFE2';
  const accent = scene.accentColor || palette.accent || '#DF7F25';
  const isLightGround = isLightHexColor(bg);
  const surfaceBg = isLightGround ? 'rgba(255, 255, 255, 0.88)' : 'rgba(18, 25, 38, 0.86)';
  const surfaceBorder = isLightGround ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.22)';
  const btnText = isLightGround ? '#FFFFFF' : '#0E1420';

  const displayFont = `'${fonts.display || siteMeta.fonts?.[0] || 'Georgia'}', Georgia, serif`;
  const sansFont = `'${fonts.sans || siteMeta.fonts?.[1] || siteMeta.fonts?.[0] || 'Inter'}', system-ui, -apple-system, sans-serif`;

  const padTop = isVertical ? 305 : (isSquare ? 68 : 76);
  const padBottom = isVertical ? 685 : (isSquare ? 68 : 76);
  const padLeft = isVertical ? 124 : (isSquare ? 72 : 104);
  const padRight = isVertical ? 225 : (isSquare ? 72 : 104);

  const isOutro = sceneIndex === totalScenes - 1 || id === 'outro' || scene.visualType === 'brand-outro';
  const vType = scene.visualType || (isOutro ? 'brand-outro' : (sceneIndex === 0 ? 'hero-hook' : 'editorial-split'));
  const logoSrc = siteMeta.logoSrc || '';
  const allImgs = (siteMeta.showcaseImages || []).map((a) => a.src).filter(Boolean);
  const backdropCandidate = (siteMeta.showcaseImages || []).find((a) => /\[BACKDROP TEXTURE/i.test(a.description || ''))?.src || '';
  const rawHeroSrc = scene.heroAssetSrc || siteMeta.showcaseImages?.[sceneIndex % Math.max(1, allImgs.length)]?.src || '';
  const heroSrc = (isOutro && rawHeroSrc === logoSrc) ? backdropCandidate : rawHeroSrc;
  const secondarySrcs = Array.isArray(scene.secondaryAssetSrcs) && scene.secondaryAssetSrcs.length
    ? scene.secondaryAssetSrcs.filter((s) => s && s !== logoSrc)
    : allImgs.filter((s) => s && s !== heroSrc && s !== logoSrc).slice(0, 4);
  const facts = Array.isArray(scene.factualData) ? scene.factualData.slice(0, 3).filter(Boolean) : [];
  // Keep background image strictly distinct from foreground card image(s) to avoid duplicate_media_discovery_risk
  const fgUsesHero = !isOutro && vType !== 'interactive-flow' && vType !== 'multi-card-proof' && vType !== 'daily-timeline' && Boolean(heroSrc);
  const bgImgSrc = fgUsesHero
    ? (backdropCandidate && backdropCandidate !== heroSrc ? backdropCandidate : '')
    : (heroSrc && !secondarySrcs.includes(heroSrc) ? heroSrc : (backdropCandidate && !secondarySrcs.includes(backdropCandidate) ? backdropCandidate : ''));
  const bgLayerHtml = bgImgSrc
    ? `<div class="${id}-bg-wrap" data-layout-allow-overflow><img src="${escHtml(bgImgSrc)}" alt="" /></div><div class="${id}-bg-scrim" data-layout-allow-overflow></div>`
    : `<div class="${id}-bg-wrap ${id}-bg-grad" data-layout-allow-overflow></div>`;
  const haloHtml = `<div class="${id}-halo" data-layout-ignore></div>`;

  let innerMarkup = '';
  let extraCss = '';
  let tweenCode = `
      if (q('.${id}-bg-wrap')) tl.fromTo(q('.${id}-bg-wrap'), { scale: 1.06, x: -8 }, { scale: 1.0, x: 0, duration: ${dur}, ease: 'none' }, 0);
      if (q('.${id}-halo')) {
        const proxy = { p: 0 };
        tl.to(proxy, {
          p: 1,
          duration: ${dur},
          ease: 'none',
          onUpdate: () => {
            const s = (window.__sampleAudio && window.__sampleAudio(tl.time())) || { rms: 0.2, bass: 0.2 };
            const h = q('.${id}-halo');
            if (h) h.style.opacity = String((0.28 + (s.bass || 0) * 0.42).toFixed(3));
          }
        }, 0);
      }`;

  if (isOutro) {
    const brandWord = String(siteMeta.brandName || '').trim();
    const rawHead = String(scene.headline || '').trim();
    const outroLine = (logoSrc && (!rawHead || rawHead.toLowerCase() === brandWord.toLowerCase()))
      ? truncateCleanly(siteMeta.tagline || 'Crafted for everyday rituals.', 68)
      : (rawHead || brandWord || 'Launch');
    const cleanDomain = String(scene.subline || siteMeta.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    innerMarkup = `
      <div class="${id}-wrap" style="position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;height:100%;gap:26px;">
        ${logoSrc ? `<div class="${id}-logo-box"><img src="${escHtml(logoSrc)}" alt="${escHtml(brandWord || 'Brand')}" /></div>` : ''}
        <h1 class="${id}-title" style="font-size:${isVertical ? 48 : (isSquare ? 54 : 62)}px;max-width:${isVertical ? 700 : 980}px;">${escHtml(outroLine)}</h1>
        ${cleanDomain ? `<div class="${id}-cta">${escHtml(cleanDomain)}</div>` : ''}
      </div>`;
    tweenCode += `
      if (q('.${id}-logo-box')) tl.fromTo(q('.${id}-logo-box'), { opacity: 0.85, scale: 0.94, y: 8 }, { opacity: 1, scale: 1, y: 0, duration: 0.36, ease: 'back.out(1.3)' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.85, y: 10 }, { opacity: 1, y: 0, duration: 0.38, ease: 'power4.out' }, 0);
      if (q('.${id}-cta')) tl.fromTo(q('.${id}-cta'), { opacity: 0, y: 8, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.36, ease: 'expo.out' }, 0.22);`;
  } else if (vType === 'interactive-flow') {
    const opts = facts.length >= 3 ? facts.slice(0, 3) : [
      facts[0] || 'Step 1 · Base Selection',
      facts[1] || 'Step 2 · Orchard Pairing',
      facts[2] || 'Step 3 · Roasted Finish'
    ];
    const cardImgs = [...new Set([secondarySrcs[0], secondarySrcs[1], secondarySrcs[2], heroSrc].filter((s) => s && s !== bgImgSrc && s !== logoSrc))];
    extraCss = `
    .${id}-studio { position: relative; z-index: 2; display: grid; grid-template-columns: ${isVertical ? '1fr' : '1.05fr 0.95fr'}; gap: ${isVertical ? 20 : 36}px; width: 100%; align-items: center; }
    .${id}-panel { background: ${surfaceBg}; border: 1px solid ${surfaceBorder}; backdrop-filter: blur(16px); border-radius: 16px; padding: ${isVertical ? 22 : 30}px; display: flex; flex-direction: column; gap: 16px; position: relative; }
    .${id}-pills { display: flex; flex-direction: column; gap: 12px; }
    .${id}-pill { font-size: 28px; font-weight: 600; padding: 14px 20px; border-radius: 10px; background: rgba(255,255,255,0.06); border: 1px solid ${surfaceBorder}; color: ${text}; display: flex; align-items: center; justify-content: space-between; }
    .${id}-preview { display: grid; grid-template-columns: repeat(${isVertical ? 1 : 3}, 1fr); gap: 14px; }
    .${id}-mini-card { background: ${surfaceBg}; border: 1px solid ${surfaceBorder}; border-radius: 12px; overflow: hidden; padding: 10px; display: flex; flex-direction: ${isVertical ? 'row' : 'column'}; align-items: center; gap: 10px; }
    .${id}-mini-card img { width: ${isVertical ? '76px' : '100%'}; height: ${isVertical ? 76 : 160}px; object-fit: cover; border-radius: 8px; flex-shrink: 0; }
    .${id}-mini-label { font-size: 28px; font-weight: 600; color: ${text}; text-align: center; }
    .${id}-action-btn { margin-top: 6px; padding: 16px 26px; border-radius: 10px; background: ${accent}; color: ${btnText}; font-size: 28px; font-weight: 700; text-align: center; }
    .${id}-cursor { position: absolute; width: 34px; height: 34px; left: 260px; top: 150px; z-index: 10; pointer-events: none; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.45)); }`;
    innerMarkup = `
      <div class="${id}-studio">
        <div class="${id}-panel">
          ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
          <h1 class="${id}-title" style="font-size:${isVertical ? 44 : 52}px;">${escHtml(scene.headline || '')}</h1>
          <div class="${id}-pills">
            ${opts.map((o, oi) => `<div class="${id}-pill ${id}-pill-${oi}"><span>${escHtml(truncateCleanly(o, 34))}</span><span style="color:${accent};">0${oi + 1}</span></div>`).join('')}
          </div>
          <div class="${id}-action-btn">${escHtml(truncateCleanly(scene.subline || 'Confirm Selection', 28))}</div>
          <svg class="${id}-cursor sim-cursor" viewBox="0 0 24 24" fill="${text}" stroke="#000" stroke-width="1.5"><path d="M4 2l15 10-6.5 1.8L16 20l-2.8 1.2-3.4-6.2L5 19z"/></svg>
        </div>
        <div class="${id}-preview">
          ${opts.slice(0, isVertical ? 2 : 3).map((o, ci) => `<div class="${id}-mini-card ${id}-mcard-${ci}">${cardImgs[ci] ? `<img src="${escHtml(cardImgs[ci])}" alt="" />` : ''}<div class="${id}-mini-label">${escHtml(truncateCleanly(o, 18))}</div></div>`).join('')}
        </div>
      </div>`;
    const tStep = Math.max(0.55, Math.min(1.0, (dur - 1.2) / 3.5));
    tweenCode += `
      tl.fromTo(q('.${id}-panel'), { opacity: 0.86, y: 12 }, { opacity: 1, y: 0, duration: 0.35, ease: 'expo.out' }, 0);
      ${opts.slice(0, 3).map((_, i) => `
      if (q('.${id}-cursor') && q('.${id}-pill-${i}')) {
        const tAt = ${(0.4 + i * tStep).toFixed(2)};
        tl.to(q('.${id}-cursor'), { x: ${i * 12}, y: ${i * 68 - 20}, duration: 0.32, ease: 'power2.inOut' }, tAt);
        tl.to(q('.${id}-pill-${i}'), { backgroundColor: '${accent}', color: '${btnText}', scale: 0.97, duration: 0.14, yoyo: true, repeat: 1 }, tAt + 0.32);
        if (q('.${id}-mcard-${i}')) tl.fromTo(q('.${id}-mcard-${i}'), { opacity: 0, y: 16, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.34, ease: 'expo.out' }, tAt + 0.35);
      }`).join('')}
      if (q('.${id}-action-btn')) {
        const tCta = ${(0.4 + 2.8 * tStep).toFixed(2)};
        tl.to(q('.${id}-action-btn'), { scale: 0.95, duration: 0.12, yoyo: true, repeat: 1, onComplete: () => { const b = q('.${id}-action-btn'); if (b) b.textContent = 'Added Trio ✓'; } }, Math.min(${(dur - 0.8).toFixed(2)}, tCta));
      }`;
  } else if (vType === 'multi-card-proof' || vType === 'daily-timeline' || (facts.length >= 2 && secondarySrcs.length >= 2)) {
    const cards = facts.length ? facts : [scene.headline, scene.subline].filter(Boolean);
    const cardImgs = [...new Set([heroSrc, ...secondarySrcs].filter((s) => s && s !== bgImgSrc && s !== logoSrc))];
    extraCss = `
    .${id}-stack { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 22px; width: 100%; }
    .${id}-cards { display: grid; grid-template-columns: repeat(${isVertical ? 1 : (isSquare ? 2 : Math.min(3, Math.max(2, cards.length)))}, 1fr); gap: 20px; width: 100%; }
    .${id}-card { background: ${surfaceBg}; border: 1px solid ${surfaceBorder}; backdrop-filter: blur(14px); border-radius: 14px; overflow: hidden; padding: 18px; display: flex; flex-direction: ${isVertical ? 'row' : 'column'}; align-items: ${isVertical ? 'center' : 'stretch'}; gap: 14px; }
    .${id}-card img { width: ${isVertical ? '110px' : '100%'}; height: ${isVertical ? '110px' : (isSquare ? '190px' : '260px')}; object-fit: cover; border-radius: 10px; flex-shrink: 0; }
    .${id}-card-txt { font-size: 28px; font-weight: 600; color: ${text}; line-height: 1.25; }`;
    innerMarkup = `
      <div class="${id}-stack">
        ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
        <h1 class="${id}-title" style="font-size:${isVertical ? 48 : 58}px;">${escHtml(scene.headline || '')}</h1>
        <div class="${id}-cards">
          ${cards.slice(0, isVertical ? 3 : 3).map((c, ci) => `<div class="${id}-card ${id}-card-${ci}">${cardImgs[ci] ? `<img src="${escHtml(cardImgs[ci])}" alt="" />` : ''}<div class="${id}-card-txt">${escHtml(truncateCleanly(c, 58))}</div></div>`).join('')}
        </div>
      </div>`;
    tweenCode += `
      if (q('.${id}-eyebrow')) tl.fromTo(q('.${id}-eyebrow'), { opacity: 0.78, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, clipPath: 'inset(0 0% 0 0)', duration: 0.34, ease: 'expo.out' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.85, y: 10 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power4.out' }, 0);
      ${cards.slice(0, 3).map((_, ci) => `if (q('.${id}-card-${ci}')) tl.fromTo(q('.${id}-card-${ci}'), { opacity: 0, y: 18, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.42, ease: 'expo.out' }, ${(0.18 + ci * 0.22).toFixed(2)});`).join('\n      ')}`;
  } else if (heroSrc) {
    const factsMarkup = facts.length
      ? `<div class="${id}-facts">${facts.map((f, fi) => `<div class="${id}-fact ${id}-fact-${fi}">${escHtml(f)}</div>`).join('')}</div>`
      : '';
    innerMarkup = `
      <div class="${id}-grid">
        <div class="${id}-copy">
          ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
          <h1 class="${id}-title">${escHtml(scene.headline || '')}</h1>
          ${scene.subline ? `<p class="${id}-sub">${escHtml(scene.subline)}</p>` : ''}
          ${factsMarkup}
        </div>
        <div class="${id}-media-card">
          <img class="${id}-hero-img" src="${escHtml(heroSrc)}" alt="${escHtml(scene.headline || 'Feature')}" />
        </div>
      </div>`;
    tweenCode += `
      if (q('.${id}-eyebrow')) tl.fromTo(q('.${id}-eyebrow'), { opacity: 0.78, clipPath: 'inset(0 100% 0 0)' }, { opacity: 0.96, clipPath: 'inset(0 0% 0 0)', duration: 0.36, ease: 'expo.out' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.85, y: 12 }, { opacity: 1, y: 0, duration: 0.42, ease: 'power4.out' }, 0);
      if (q('.${id}-sub')) tl.fromTo(q('.${id}-sub'), { opacity: 0, y: 10 }, { opacity: 0.94, y: 0, duration: 0.38, ease: 'power3.out' }, 0.2);
      ${facts.map((_, fi) => `if (q('.${id}-fact-${fi}')) tl.fromTo(q('.${id}-fact-${fi}'), { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.32, ease: 'expo.out' }, ${(0.34 + fi * 0.22).toFixed(2)});`).join('\n      ')}
      if (q('.${id}-media-card')) tl.fromTo(q('.${id}-media-card'), { opacity: 0.84, scale: 0.96, y: 10 }, { opacity: 1, scale: 1, y: 0, duration: 0.45, ease: 'expo.out' }, 0);
      if (q('.${id}-hero-img')) tl.fromTo(q('.${id}-hero-img'), { scale: 1.0 }, { scale: 1.07, duration: ${dur}, ease: 'none' }, 0);`;
  } else {
    innerMarkup = `
      <div class="${id}-center">
        ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
        <h1 class="${id}-title">${escHtml(scene.headline || '')}</h1>
        ${scene.subline ? `<p class="${id}-sub">${escHtml(scene.subline)}</p>` : ''}
      </div>`;
    tweenCode += `
      if (q('.${id}-eyebrow')) tl.fromTo(q('.${id}-eyebrow'), { opacity: 0.78, y: -6 }, { opacity: 0.95, y: 0, duration: 0.28, ease: 'expo.out' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.85, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power4.out' }, 0);
      if (q('.${id}-sub')) tl.fromTo(q('.${id}-sub'), { opacity: 0, y: 10 }, { opacity: 0.94, y: 0, duration: 0.36, ease: 'power3.out' }, 0.2);`;
  }

  const html = `<template>
  <style>
${siteMeta.fontFaceCss || ''}
    #root {
      position: relative;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${bg};
      color: ${text};
      font-family: ${sansFont};
      padding: ${padTop}px ${padRight}px ${padBottom}px ${padLeft}px;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .${id}-bg-wrap {
      position: absolute;
      inset: -32px;
      z-index: 0;
      opacity: ${isOutro ? '0.26' : '0.22'};
    }
    .${id}-bg-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .${id}-bg-grad {
      background: radial-gradient(circle at 30% 30%, ${accent}22 0%, transparent 65%);
      opacity: 1;
    }
    .${id}-bg-scrim {
      position: absolute;
      inset: 0;
      z-index: 0;
      background: radial-gradient(circle at 50% 48%, ${bg}B8 0%, ${bg}F2 82%);
    }
    .${id}-halo {
      position: absolute;
      left: 50%;
      top: 48%;
      width: ${isVertical ? 520 : 720}px;
      height: ${isVertical ? 520 : 720}px;
      margin-left: -${isVertical ? 260 : 360}px;
      margin-top: -${isVertical ? 260 : 360}px;
      border-radius: 50%;
      z-index: 1;
      background: radial-gradient(circle, ${accent}44 0%, transparent 70%);
      pointer-events: none;
    }
    .${id}-grid {
      position: relative;
      z-index: 2;
      display: grid;
      grid-template-columns: ${isVertical || isSquare ? '1fr' : '1.08fr 0.92fr'};
      align-items: center;
      gap: ${isVertical ? '24px' : (isSquare ? '28px' : '56px')};
      width: 100%;
      height: 100%;
    }
    .${id}-center {
      position: relative;
      z-index: 2;
      max-width: ${isVertical ? '100%' : (isSquare ? '920px' : '1160px')};
      margin: 0 auto;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 20px;
    }
    .${id}-eyebrow {
      font-size: 28px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      font-weight: 700;
      color: ${accent};
      margin-bottom: 12px;
    }
    .${id}-title {
      font-family: ${displayFont};
      font-size: ${isVertical ? (isOutro ? 70 : 54) : (isSquare ? (isOutro ? 78 : 58) : (isOutro ? 88 : 70))}px;
      line-height: 1.08;
      letter-spacing: -0.02em;
      font-weight: 600;
      color: ${text};
    }
    .${id}-sub {
      font-size: ${isVertical || isSquare ? 28 : 32}px;
      line-height: 1.35;
      color: ${text};
      opacity: 0.92;
      margin-top: 14px;
      max-width: 720px;
    }
    .${id}-facts {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 18px;
    }
    .${id}-fact {
      font-size: 28px;
      padding: 10px 16px;
      border-radius: 10px;
      background: ${surfaceBg};
      border: 1px solid ${surfaceBorder};
      font-variant-numeric: tabular-nums;
    }
    .${id}-media-card {
      width: 100%;
      max-height: ${isVertical ? '360px' : (isSquare ? '400px' : '660px')};
      border-radius: 18px;
      overflow: hidden;
      background: ${surfaceBg};
      border: 1px solid ${surfaceBorder};
      box-shadow: 0 28px 64px rgba(0, 0, 0, 0.34);
    }
    .${id}-hero-img {
      width: 100%;
      height: ${isVertical ? '340px' : (isSquare ? '380px' : '620px')};
      object-fit: cover;
      display: block;
    }
    .${id}-logo-box {
      width: ${isVertical ? 140 : 168}px;
      height: ${isVertical ? 140 : 168}px;
      border-radius: 26px;
      background: ${surfaceBg};
      border: 1px solid ${surfaceBorder};
      padding: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.28);
    }
    .${id}-logo-box img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .${id}-cta {
      display: inline-flex;
      align-items: center;
      padding: 18px 40px;
      border-radius: 12px;
      background: ${accent};
      color: ${btnText};
      font-size: 30px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    ${extraCss}
  </style>
  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">
    ${bgLayerHtml}
    ${haloHtml}
    ${innerMarkup}
  </div>
  <script>
    (function () {
      const root = document.querySelector('[data-composition-id="${id}"]');
      if (!root) return;
      const q = (sel) => root.querySelector(sel);
      const tl = gsap.timeline({ paused: true });
      ${tweenCode}
      window.__timelines = window.__timelines || {};
      window.__timelines['${id}'] = tl;
    })();
  </script>
</template>`;

  return {
    id,
    html,
    motionJson: buildValidMotionJson(scene, {
      elements: [
        { selector: `.${id}-title`, appearsBy: 0.75, staysInFrame: true, label: 'Scene headline' },
        { selector: `.${id}-bg-wrap`, keepsMoving: true, label: 'Background drift' }
      ]
    })
  };
}

/**
 * Legacy-compatible entrypoint used by fallback paths
 */
function normalizeStoryboardToArray(storyboard, totalDuration = 20) {
  if (Array.isArray(storyboard)) return storyboard;
  if (!storyboard || typeof storyboard !== 'object') return [];

  const dur = Math.max(12, Number(totalDuration || 20));
  const items = [];
  if (storyboard.hook) {
    items.push({
      id: 'hook',
      eyebrow: storyboard.hook.kicker || '',
      headline: storyboard.hook.headline || '',
      subline: storyboard.hook.subline || '',
      assetIndex: storyboard.hook.assetIndex
    });
  }
  if (storyboard.reveal) {
    items.push({
      id: 'reveal',
      eyebrow: storyboard.reveal.kicker || 'IN ACTION',
      headline: storyboard.reveal.headline || '',
      subline: storyboard.reveal.body || '',
      assetIndex: storyboard.reveal.assetIndex
    });
  }
  if (Array.isArray(storyboard.highlights) && storyboard.highlights.length) {
    const first = storyboard.highlights[0];
    items.push({
      id: 'highlights',
      eyebrow: 'HIGHLIGHTS',
      headline: first?.title || '',
      subline: first?.detail || '',
      assetIndex: first?.assetIndex
    });
  }
  if (storyboard.outro) {
    items.push({
      id: 'outro',
      eyebrow: '',
      headline: storyboard.outro.headline || '',
      subline: storyboard.outro.cta || storyboard.outro.subline || '',
      assetIndex: storyboard.outro.assetIndex
    });
  }

  if (!items.length) return [];
  const weights = items.length === 4 ? [0.21, 0.27, 0.30, 0.22] : items.map(() => 1 / items.length);
  let cursor = 0;
  return items.map((item, idx) => {
    const d = idx === items.length - 1
      ? Number((dur - cursor).toFixed(2))
      : Number((dur * weights[idx]).toFixed(2));
    const start = Number(cursor.toFixed(2));
    cursor += d;
    return { ...item, start, duration: Math.max(1.2, d) };
  });
}

function renderBragSceneTemplates(storyboard = [], siteMeta = {}, opts = {}, spec = { width: 1920, height: 1080 }) {
  const palette = siteMeta.palette || {};
  const fonts = { display: siteMeta.fonts?.[0] || 'Inter', sans: siteMeta.fonts?.[1] || siteMeta.fonts?.[0] || 'Inter' };
  const sbList = normalizeStoryboardToArray(storyboard, opts.durationSec);
  const scenes = sbList.map((sb, idx) => {
    const built = buildSingleFallbackScene({
      scene: {
        id: sb.id || `scene-${idx + 1}`,
        start: sb.start,
        duration: sb.duration,
        eyebrow: sb.eyebrow,
        headline: sb.headline,
        subline: sb.subline,
        heroAssetSrc: sb.assetSrc || siteMeta.showcaseImages?.[sb.assetIndex ?? idx]?.src || ''
      },
      sceneIndex: idx,
      totalScenes: sbList.length,
      width: spec.width,
      height: spec.height,
      palette,
      fonts,
      siteMeta
    });
    return { ...built, start: Number(sb.start || 0), duration: Number(sb.duration || 4), trackIndex: 1 };
  });

  const toneProfile = getToneProfile(opts.tone);
  const audioClipsHtml = buildAudioClipsHtml({
    musicSrc: opts.musicDestRel || '',
    musicVolume: toneProfile.musicVolume,
    durationSec: Number(opts.durationSec || 20),
    sfxClips: scenes.slice(1).map((s, idx) => ({
      src: idx === scenes.length - 2 ? 'impact/impactBell_heavy_003.ogg' : 'impact/impactSoft_medium_001.ogg',
      start: s.start,
      volume: 0.62
    })),
    noMusic: opts.noMusic,
    noSfx: opts.noSfx
  });

  const indexHtml = assembleCompositionIndexHtml({
    compositionId: 'main',
    width: spec.width,
    height: spec.height,
    fps: 30,
    durationSec: Number(opts.durationSec || 20),
    title: siteMeta.brandName || siteMeta.title || 'Launch Film',
    fontFaceCss: siteMeta.fontFaceCss || '',
    primaryBg: palette.background || '#0E1420',
    scenes,
    audioClipsHtml
  });

  return { indexHtml, scenes };
}

module.exports = {
  renderBragSceneTemplates,
  buildFallbackPlan,
  buildFallbackPlanScenes,
  buildSingleFallbackScene
};
