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
  const grounds = siteMeta.palette?.sectionGrounds || [siteMeta.palette?.background || '#0E1420'];
  const bg0 = grounds[0] || siteMeta.palette?.background || '#0E1420';
  const bg1 = grounds[1] || bg0;
  const bg2 = grounds[2] || bg1;
  const text = siteMeta.palette?.text || '#F6EFE2';
  const accent = siteMeta.palette?.accent || '#DF7F25';

  const d0 = Number((durationSec * 0.21).toFixed(2));
  const d1 = Number((durationSec * 0.27).toFixed(2));
  const d2 = Number((durationSec * 0.30).toFixed(2));
  const d3 = Number((durationSec - d0 - d1 - d2).toFixed(2));

  const sentenceHeadings = (siteMeta.headings || []).filter((h) => h && h.length >= 14 && h !== h.toUpperCase());
  const allHeadings = sentenceHeadings.length ? sentenceHeadings : (siteMeta.headings || []);

  return [
    {
      id: 'hook',
      start: 0,
      duration: d0,
      beatGoal: 'Open with immediate brand & category authority',
      groundBg: bg0,
      textColor: text,
      accentColor: accent,
      eyebrow: brand.toUpperCase(),
      headline: truncateCleanly(allHeadings[0] || tagline.split(/[.!?]/)[0] || brand, 48),
      subline: '',
      factualData: allHeadings.slice(1, 3),
      layoutConcept: 'Editorial hero frame with crisp edge typography and gentle motion drift',
      heroAssetSrc: imgs[0] || '',
      secondaryAssetSrcs: []
    },
    {
      id: 'reveal',
      start: d0,
      duration: d1,
      beatGoal: 'Show the real product showcase & key differentiation',
      groundBg: bg1,
      textColor: text,
      accentColor: accent,
      eyebrow: 'IN ACTION',
      headline: truncateCleanly(allHeadings[1] || tagline || 'Designed around the real workflow.', 56),
      subline: truncateCleanly(siteMeta.ctas?.[0]?.text || 'Explore more', 42),
      factualData: allHeadings.slice(2, 5),
      layoutConcept: 'Split workspace card with simulated cursor interaction & counter badge',
      interactiveFlow: 'Cursor travels to primary selector pill -> click scales pill -> status button updates',
      heroAssetSrc: imgs[1] || imgs[0] || '',
      secondaryAssetSrcs: imgs.slice(2, 4)
    },
    {
      id: 'highlights',
      start: Number((d0 + d1).toFixed(2)),
      duration: d2,
      beatGoal: 'Highlight grounded offerings & proof details without overlap',
      groundBg: bg2,
      textColor: text,
      accentColor: accent,
      eyebrow: 'HIGHLIGHTS',
      headline: truncateCleanly(allHeadings[2] || allHeadings[0] || 'Crafted in every detail.', 52),
      subline: '',
      factualData: (siteMeta.headings || []).slice(1, 4),
      layoutConcept: 'Staggered dual showcase panels grounded in real visual assets',
      heroAssetSrc: imgs[2] || imgs[0] || '',
      secondaryAssetSrcs: imgs.slice(3, 5)
    },
    {
      id: 'outro',
      start: Number((d0 + d1 + d2).toFixed(2)),
      duration: d3,
      beatGoal: 'Clean quiet outro hold with logo & URL CTA (>= 2.2s)',
      groundBg: bg0,
      textColor: text,
      accentColor: accent,
      eyebrow: brand.toUpperCase(),
      headline: brand,
      subline: String(siteMeta.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
      factualData: [],
      layoutConcept: 'Quiet authoritative brand lockup holding steady >= 2.2s',
      heroAssetSrc: siteMeta.logoSrc || imgs[0] || '',
      secondaryAssetSrcs: []
    }
  ];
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

function buildSingleFallbackScene({ scene, sceneIndex, totalScenes, width = 1920, height = 1080, palette = {}, fonts = {}, siteMeta = {} }) {
  const id = String(scene.id || `scene-${sceneIndex + 1}`).replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
  const isVertical = height > width;
  const dur = Number(scene.duration || 4);
  const bg = scene.groundBg || palette.primaryBg || '#0E1420';
  const text = scene.textColor || palette.text || '#F6EFE2';
  const accent = scene.accentColor || palette.accent || '#DF7F25';
  const isLightGround = /^#?[def]|^#?[89a-f][89a-f]/i.test(bg.replace('#', ''));
  const surfaceBg = isLightGround ? 'rgba(255, 255, 255, 0.86)' : 'rgba(18, 25, 38, 0.82)';
  const surfaceBorder = isLightGround ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.18)';
  const btnText = isLightGround ? '#FFFFFF' : '#0E1420';

  const displayFont = `'${fonts.display || siteMeta.fonts?.[0] || 'Georgia'}', Georgia, serif`;
  const sansFont = `'${fonts.sans || siteMeta.fonts?.[1] || siteMeta.fonts?.[0] || 'Inter'}', system-ui, -apple-system, sans-serif`;

  const padTop = isVertical ? 305 : 86;
  const padBottom = isVertical ? 685 : 86;
  const padLeft = isVertical ? 124 : 110;
  const padRight = isVertical ? 225 : 110;

  const isOutro = sceneIndex === totalScenes - 1 || id === 'outro';
  const heroSrc = scene.heroAssetSrc || siteMeta.showcaseImages?.[sceneIndex]?.src || '';
  const logoSrc = siteMeta.logoSrc || '';

  let innerMarkup = '';
  let tweenCode = '';

  if (isOutro) {
    innerMarkup = `
      <div class="${id}-wrap" style="display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;height:100%;gap:28px;">
        ${logoSrc ? `<div class="${id}-logo-box"><img src="${escHtml(logoSrc)}" alt="${escHtml(siteMeta.brandName || 'Brand')}" /></div>` : ''}
        <h1 class="${id}-title">${escHtml(scene.headline || siteMeta.brandName || 'Brand')}</h1>
        ${scene.subline ? `<div class="${id}-cta">${escHtml(scene.subline)}</div>` : ''}
      </div>`;
    tweenCode = `
      if (q('.${id}-logo-box')) tl.fromTo(q('.${id}-logo-box'), { opacity: 0.75, scale: 0.94, y: 8 }, { opacity: 1, scale: 1, y: 0, duration: 0.32, ease: 'back.out(1.3)' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.75, y: 12 }, { opacity: 1, y: 0, duration: 0.34, ease: 'power4.out' }, 0);
      if (q('.${id}-cta')) tl.fromTo(q('.${id}-cta'), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.32, ease: 'expo.out' }, 0.22);`;
  } else if (heroSrc) {
    innerMarkup = `
      <div class="${id}-grid">
        <div class="${id}-copy">
          ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
          <h1 class="${id}-title">${escHtml(scene.headline || '')}</h1>
          ${scene.subline ? `<p class="${id}-sub">${escHtml(scene.subline)}</p>` : ''}
        </div>
        <div class="${id}-media-card" data-layout-allow-overflow>
          <img class="${id}-hero-img" data-layout-allow-overflow src="${escHtml(heroSrc)}" alt="${escHtml(scene.headline || 'Feature')}" />
        </div>
      </div>`;
    tweenCode = `
      if (q('.${id}-eyebrow')) tl.fromTo(q('.${id}-eyebrow'), { opacity: 0.65, x: -10 }, { opacity: 0.92, x: 0, duration: 0.28, ease: 'expo.out' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.75, y: 12 }, { opacity: 1, y: 0, duration: 0.34, ease: 'power4.out' }, 0);
      if (q('.${id}-sub')) tl.fromTo(q('.${id}-sub'), { opacity: 0, y: 10 }, { opacity: 0.92, y: 0, duration: 0.35, ease: 'power3.out' }, 0.18);
      if (q('.${id}-media-card')) tl.fromTo(q('.${id}-media-card'), { opacity: 0.75, scale: 0.97 }, { opacity: 1, scale: 1, duration: 0.38, ease: 'expo.out' }, 0);
      if (q('.${id}-hero-img')) tl.fromTo(q('.${id}-hero-img'), { scale: 1.0 }, { scale: 1.06, duration: ${dur}, ease: 'none' }, 0);`;
  } else {
    innerMarkup = `
      <div class="${id}-center">
        ${scene.eyebrow ? `<div class="${id}-eyebrow">${escHtml(scene.eyebrow)}</div>` : ''}
        <h1 class="${id}-title">${escHtml(scene.headline || '')}</h1>
        ${scene.subline ? `<p class="${id}-sub">${escHtml(scene.subline)}</p>` : ''}
      </div>`;
    tweenCode = `
      if (q('.${id}-eyebrow')) tl.fromTo(q('.${id}-eyebrow'), { opacity: 0.7, y: -6 }, { opacity: 0.9, y: 0, duration: 0.25, ease: 'expo.out' }, 0);
      tl.fromTo(q('.${id}-title'), { opacity: 0.75, y: 12 }, { opacity: 1, y: 0, duration: 0.34, ease: 'power4.out' }, 0);
      if (q('.${id}-sub')) tl.fromTo(q('.${id}-sub'), { opacity: 0, y: 10 }, { opacity: 0.92, y: 0, duration: 0.35, ease: 'power3.out' }, 0.18);`;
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
    .${id}-grid {
      display: grid;
      grid-template-columns: ${isVertical ? '1fr' : '1.08fr 0.92fr'};
      align-items: center;
      gap: ${isVertical ? '32px' : '64px'};
      width: 100%;
      height: 100%;
    }
    .${id}-center {
      max-width: ${isVertical ? '100%' : '1160px'};
      margin: 0 auto;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 22px;
    }
    .${id}-eyebrow {
      font-size: 28px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      font-weight: 700;
      color: ${accent};
      margin-bottom: 14px;
    }
    .${id}-title {
      font-family: ${displayFont};
      font-size: ${isVertical ? (isOutro ? 76 : 64) : (isOutro ? 88 : 74)}px;
      line-height: 1.08;
      letter-spacing: -0.02em;
      font-weight: 600;
      color: ${text};
    }
    .${id}-sub {
      font-size: 32px;
      line-height: 1.38;
      color: ${text};
      opacity: 0.9;
      margin-top: 18px;
      max-width: 720px;
    }
    .${id}-media-card {
      width: 100%;
      max-height: ${isVertical ? '480px' : '680px'};
      border-radius: 18px;
      overflow: hidden;
      background: ${surfaceBg};
      border: 1px solid ${surfaceBorder};
      box-shadow: 0 28px 64px rgba(0, 0, 0, 0.34);
    }
    .${id}-hero-img {
      width: 100%;
      height: ${isVertical ? '460px' : '640px'};
      object-fit: cover;
      display: block;
    }
    .${id}-logo-box {
      width: 120px;
      height: 120px;
      border-radius: 24px;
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
  </style>
  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">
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
      elements: [{ selector: `.${id}-title`, appearsBy: 0.75, staysInFrame: true, label: 'Scene headline' }]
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
      totalScenes: storyboard.length,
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
