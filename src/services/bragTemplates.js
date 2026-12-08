function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Formats a headline with the final word(s) in brand accent color + italic serif,
 * matching high-craft editorial launch films (e.g., "PURE *SUPERFOODS.*").
 */
function formatTwoToneHeadline(text, accentColor, italicAccent = true) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const words = clean.split(/\s+/);
  if (words.length <= 1) {
    return `<span style="color:${accentColor};${italicAccent ? 'font-style:italic;' : ''}">${escHtml(clean)}</span>`;
  }
  const splitIdx = words.length >= 5 ? words.length - 2 : words.length - 1;
  const lead = words.slice(0, splitIdx).join(' ');
  const tail = words.slice(splitIdx).join(' ');
  return `${escHtml(lead)} <span style="color:${accentColor};${italicAccent ? 'font-style:italic;' : ''}">${escHtml(tail)}</span>`;
}

function collectVisualPool(siteMeta = {}) {
  const pool = [];
  const seen = new Set();
  for (const src of [...(siteMeta.screenshots || []), ...(siteMeta.images || [])]) {
    if (!src || typeof src !== 'string') continue;
    const clean = src.replace(/^\/+/, '');
    if (!seen.has(clean)) {
      seen.add(clean);
      pool.push(clean);
    }
  }
  return pool;
}

function pickAsset(pool, preferredIndex, fallbackIndex) {
  if (!pool.length) return '';
  if (Number.isInteger(preferredIndex) && preferredIndex >= 0 && preferredIndex < pool.length) {
    return pool[preferredIndex];
  }
  return pool[fallbackIndex % pool.length];
}

function isValidHex(hex) {
  return typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex.trim());
}

function hexLuminance(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Ensures dark editorial ground, crisp cream ink, and vivid accent regardless of noisy tokens.json.
 */
function ensureEditorialPalette(colors = {}) {
  const rawBg = isValidHex(colors.background) ? colors.background.trim() : '#0E1420';
  const bg = hexLuminance(rawBg) > 0.25 ? '#0E1420' : rawBg;

  const rawInk = isValidHex(colors.text) ? colors.text.trim() : '#F6EFE2';
  const ink = hexLuminance(rawInk) < 0.55 ? '#F6EFE2' : rawInk;

  const rawAccent = isValidHex(colors.accent) ? colors.accent.trim() : '#DF7F25';
  const accentLum = hexLuminance(rawAccent);
  const accent = accentLum < 0.12 || accentLum > 0.88 ? '#DF7F25' : rawAccent;

  return { bg, ink, accent };
}

function buildSharedCss({ width, height, bg, ink, accent }) {
  const isVertical = height > width;
  const isSquare = Math.abs(width - height) < 80;
  const padTop = isVertical ? 112 : isSquare ? 72 : 76;
  const padBottom = isVertical ? 120 : isSquare ? 72 : 76;
  const padX = isVertical ? 68 : isSquare ? 72 : 96;
  const h1Size = isVertical ? 82 : isSquare ? 76 : 98;
  const h2Size = isVertical ? 54 : isSquare ? 52 : 64;
  const subSize = isVertical ? 32 : isSquare ? 30 : 34;

  return `
    #root {
      position: absolute;
      inset: 0;
      overflow: hidden;
      background: ${bg};
      color: ${ink};
      font-family: "Outfit", "Inter", sans-serif;
    }
    .bg-photo {
      position: absolute;
      inset: -4%;
      width: 108%;
      height: 108%;
      object-fit: cover;
      opacity: 0.48;
      filter: contrast(1.06) saturate(1.08);
      transform-origin: center center;
    }
    .scrim {
      position: absolute;
      inset: 0;
      background: ${
        isVertical
          ? 'linear-gradient(180deg, rgba(10,14,22,0.82) 0%, rgba(10,14,22,0.38) 46%, rgba(10,14,22,0.86) 100%)'
          : 'radial-gradient(circle at 50% 48%, rgba(10,14,22,0.36) 0%, rgba(10,14,22,0.84) 100%)'
      };
    }
    .accent-glow {
      position: absolute;
      width: ${isVertical ? '760px' : '900px'};
      height: ${isVertical ? '760px' : '900px'};
      left: 50%;
      top: 48%;
      transform: translate(-50%, -50%);
      border-radius: 999px;
      background: radial-gradient(circle, ${accent}48 0%, ${accent}18 44%, transparent 72%);
      filter: blur(30px);
      pointer-events: none;
      z-index: 1;
    }
    .stage {
      position: relative;
      z-index: 2;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      padding: ${padTop}px ${padX}px ${padBottom}px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 24px;
    }
    .brand-chip {
      display: inline-flex;
      align-items: center;
      gap: 14px;
      padding: 12px 24px;
      border-radius: 999px;
      background: rgba(14, 20, 32, 0.8);
      border: 1.5px solid rgba(255, 255, 255, 0.24);
      backdrop-filter: blur(14px);
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      object-fit: contain;
      border-radius: 8px;
      background: #ffffff;
      padding: 2px;
    }
    .kicker {
      font-family: "Space Mono", monospace;
      font-size: 28px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: ${ink};
      font-weight: 700;
    }
    .accent-kicker {
      font-family: "Space Mono", monospace;
      font-size: 28px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: ${accent};
      font-weight: 700;
    }
    .hero-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 26px;
      margin: auto 0;
    }
    .accent-rule {
      width: 160px;
      height: 3px;
      border-radius: 999px;
      background: ${accent};
      transform-origin: center center;
    }
    .h1 {
      margin: 0;
      font-family: "Playfair Display", Georgia, serif;
      font-size: ${h1Size}px;
      font-weight: 600;
      line-height: 1.05;
      color: ${ink};
      text-shadow: 0 10px 32px rgba(0, 0, 0, 0.55);
    }
    .h2 {
      margin: 0;
      font-family: "Playfair Display", Georgia, serif;
      font-size: ${h2Size}px;
      font-weight: 600;
      line-height: 1.12;
      color: ${ink};
    }
    .sub {
      margin: 0;
      font-size: ${subSize}px;
      line-height: 1.38;
      color: ${ink};
      opacity: 0.94;
      max-width: 1120px;
    }
    .sub-italic {
      margin: 0;
      font-family: "Playfair Display", Georgia, serif;
      font-style: italic;
      font-size: ${subSize + 4}px;
      line-height: 1.35;
      color: ${ink};
      opacity: 0.94;
    }
    .oat-sheet {
      background: rgba(16, 22, 34, 0.8);
      border: 1.5px solid rgba(255, 255, 255, 0.22);
      border-radius: 22px;
      padding: ${isVertical ? '30px 28px' : '32px 36px'};
      backdrop-filter: blur(18px);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.48);
    }
    .split-grid {
      display: grid;
      grid-template-columns: ${isVertical || isSquare ? '1fr' : '1.22fr 0.85fr'};
      gap: 28px;
      align-items: stretch;
      margin: auto 0;
    }
    .mini-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 22px;
    }
    .mini-pill {
      padding: 10px 18px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.18);
      font-size: 28px;
      font-weight: 500;
      color: ${ink};
    }
    .showcase-frame {
      width: 100%;
      height: ${isVertical ? '480px' : isSquare ? '340px' : '100%'};
      min-height: ${isVertical || isSquare ? '320px' : '420px'};
      border-radius: 22px;
      overflow: hidden;
      border: 1.5px solid rgba(255, 255, 255, 0.24);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
      background: rgba(14, 20, 32, 0.85);
    }
    .showcase-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform-origin: center center;
    }
    .cards {
      display: grid;
      grid-template-columns: ${isVertical ? '1fr' : isSquare ? '1fr' : 'repeat(3, 1fr)'};
      gap: 22px;
      margin: auto 0;
    }
    .hl-card {
      display: flex;
      flex-direction: ${isVertical || isSquare ? 'row' : 'column'};
      align-items: ${isVertical || isSquare ? 'center' : 'stretch'};
      gap: 20px;
      padding: 24px;
    }
    .hl-thumb {
      width: ${isVertical || isSquare ? '168px' : '100%'};
      height: ${isVertical || isSquare ? '168px' : '220px'};
      flex-shrink: 0;
      border-radius: 14px;
      object-fit: cover;
      border: 1px solid rgba(255, 255, 255, 0.2);
    }
    .hl-title {
      font-family: "Playfair Display", Georgia, serif;
      font-size: 34px;
      font-weight: 600;
      line-height: 1.22;
      color: ${ink};
      margin: 0 0 8px;
    }
    .hl-detail {
      font-size: 28px;
      line-height: 1.32;
      color: ${ink};
      opacity: 0.88;
      margin: 0;
    }
    .outro-logo-box {
      width: 112px;
      height: 112px;
      border-radius: 20px;
      background: #f8f5ef;
      padding: 12px;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .outro-logo-box img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .cta-pill {
      display: inline-flex;
      align-items: center;
      padding: 18px 40px;
      border-radius: 12px;
      background: ${accent};
      color: #111827;
      font-size: 30px;
      font-weight: 700;
      box-shadow: 0 14px 36px ${accent}55;
    }
    .progress-rail {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      overflow: hidden;
    }
    .progress-fill {
      width: 100%;
      height: 100%;
      background: ${accent};
      transform-origin: left center;
    }
    .film-grain {
      position: absolute;
      inset: 0;
      z-index: 3;
      pointer-events: none;
      opacity: 0.035;
      background-image: radial-gradient(rgba(255,255,255,0.45) 1px, transparent 0);
      background-size: 3px 3px;
    }
  `;
}

function wrapSceneTemplate({ id, width, height, css, bgPhoto, topBarHtml, bodyHtml, scriptBody, duration, fadeOut = true }) {
  const bgTag = bgPhoto ? `<img id="${id}-bg" class="bg-photo" src="${escHtml(bgPhoto)}" alt="Scene backdrop" />` : '';
  const exitAt = Math.max(0.5, Number((duration - 0.28).toFixed(2)));
  const exitTween = fadeOut
    ? `tl.to("#${id}-stage", { opacity: 0.18, duration: 0.26, ease: "power2.in" }, ${exitAt});`
    : '';

  return `<template>
  <style>${css}</style>
  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">
    ${bgTag}
    <div class="scrim"></div>
    <div id="${id}-glow" class="accent-glow"></div>
    <div id="${id}-stage" class="stage">
      ${topBarHtml || '<div></div>'}
      ${bodyHtml}
      <div class="progress-rail">
        <div id="${id}-prog" class="progress-fill"></div>
      </div>
    </div>
    <div class="film-grain"></div>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      if (document.getElementById("${id}-bg")) {
        tl.fromTo("#${id}-bg", { scale: 1.0, x: 0, y: 0 }, { scale: 1.08, x: -12, y: -10, duration: ${duration}, ease: "none" }, 0);
      }
      tl.fromTo("#${id}-glow", { scale: 0.94, opacity: 0.52 }, { scale: 1.07, opacity: 0.78, duration: ${Math.max(1.2, duration * 0.5).toFixed(2)}, yoyo: true, repeat: 1, ease: "sine.inOut" }, 0);
      tl.fromTo("#${id}-prog", { scaleX: 0 }, { scaleX: 1, duration: ${duration}, ease: "none" }, 0);
      ${scriptBody}
      ${exitTween}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>`;
}

/**
 * Renders a compact storyboard JSON into 4 high-craft Hyperframes scene templates.
 */
function renderBragSceneTemplates(storyboard, siteMeta = {}, opts = {}, spec = { width: 1080, height: 1920 }) {
  const width = spec.width || 1080;
  const height = spec.height || 1920;
  const dur = Number(opts.durationSec || 20);

  const s1 = Number((dur * 0.2).toFixed(2));
  const s2 = Number((dur * 0.28).toFixed(2));
  const s3 = Number((dur * 0.32).toFixed(2));
  const s4 = Number((dur - s1 - s2 - s3).toFixed(2));

  const { bg, ink, accent } = ensureEditorialPalette(siteMeta.colors);
  const host = (() => {
    try {
      return new URL(opts.url).hostname.replace(/^www\./, '');
    } catch {
      return opts.url || 'launch';
    }
  })();

  const pool = collectVisualPool(siteMeta);
  const logoSrc = (siteMeta.logos && siteMeta.logos[0]) ? siteMeta.logos[0].replace(/^\/+/, '') : '';
  const logoTag = logoSrc ? `<img class="brand-logo" src="${escHtml(logoSrc)}" alt="Brand logo" />` : '';
  const css = buildSharedCss({ width, height, bg, ink, accent });

  const hook = storyboard.hook || {};
  const reveal = storyboard.reveal || {};
  const highlights = Array.isArray(storyboard.highlights) ? storyboard.highlights.slice(0, 3) : [];
  const outro = storyboard.outro || {};

  const hookBg = pickAsset(pool, hook.assetIndex, 0);
  const revealBg = pickAsset(pool, reveal.assetIndex, 1);
  const hlBg = pickAsset(pool, 2, 1);
  const outroBg = pickAsset(pool, outro.assetIndex, pool.length > 2 ? 2 : 0);

  const revealPills = highlights
    .map((h) => String(h.title || h).slice(0, 30))
    .filter(Boolean)
    .slice(0, 3);

  return [
    {
      id: 'hook',
      duration: s1,
      html: wrapSceneTemplate({
        id: 'hook',
        width,
        height,
        css,
        bgPhoto: hookBg,
        duration: s1,
        topBarHtml: '<div></div>',
        bodyHtml: `
          <div class="hero-center">
            <div id="hook-chip" class="brand-chip">
              ${logoTag}
              <span class="kicker">${escHtml(hook.kicker || host)}</span>
            </div>
            <h1 id="hook-h1" class="h1">${formatTwoToneHeadline(hook.headline || siteMeta.title || 'Project Launch', accent, false)}</h1>
            <div id="hook-rule" class="accent-rule"></div>
            <p id="hook-sub" class="sub">${escHtml(hook.subline || siteMeta.tagline || '')}</p>
          </div>
        `,
        scriptBody: `
          tl.fromTo("#hook-chip", { opacity: 0.9, y: 10 }, { opacity: 1, y: 0, duration: 0.35, ease: "power3.out" }, 0);
          tl.fromTo("#hook-h1", { opacity: 0.85, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: "power4.out" }, 0.05);
          tl.fromTo("#hook-rule", { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.4, ease: "expo.out" }, 0.65);
          tl.fromTo("#hook-sub", { opacity: 0, y: 12 }, { opacity: 0.94, y: 0, duration: 0.42, ease: "power3.out" }, 0.82);
        `,
      }),
    },
    {
      id: 'reveal',
      duration: s2,
      html: wrapSceneTemplate({
        id: 'reveal',
        width,
        height,
        css,
        bgPhoto: revealBg,
        duration: s2,
        topBarHtml: `
          <div>
            <span class="accent-kicker">${escHtml(reveal.kicker || 'THE OFFERING')}</span>
          </div>
        `,
        bodyHtml: `
          <div class="split-grid">
            <div id="rev-sheet" class="oat-sheet">
              <div style="display:flex;align-items:center;gap:14px;margin-bottom:18px;">
                ${logoTag}
                <span class="kicker">${escHtml(siteMeta.title ? siteMeta.title.split('|')[0].trim().slice(0, 28) : host)}</span>
              </div>
              <h2 id="rev-h2" class="h2">${formatTwoToneHeadline(reveal.headline || siteMeta.tagline || 'Crafted for real quality', accent, true)}</h2>
              ${reveal.body ? `<p id="rev-body" class="sub" style="margin-top:16px">${escHtml(reveal.body)}</p>` : ''}
              <div class="mini-pills">
                ${revealPills.map((p, idx) => `<span id="rev-pill-${idx}" class="mini-pill">${escHtml(p)}</span>`).join('')}
              </div>
            </div>
            ${revealBg ? `<div id="rev-frame" class="showcase-frame"><img id="rev-img" class="showcase-img" src="${escHtml(revealBg)}" alt="Product showcase" /></div>` : ''}
          </div>
        `,
        scriptBody: `
          tl.fromTo("#rev-sheet", { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.42, ease: "expo.out" }, 0.05);
          if (document.getElementById("rev-frame")) {
            tl.fromTo("#rev-frame", { opacity: 0, x: 18 }, { opacity: 1, x: 0, duration: 0.45, ease: "expo.out" }, 0.12);
            tl.fromTo("#rev-img", { scale: 1.09 }, { scale: 1.0, duration: ${s2}, ease: "power2.out" }, 0);
          }
          ${revealPills
            .map((_, idx) => `tl.fromTo("#rev-pill-${idx}", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32, ease: "power3.out" }, ${(0.45 + idx * 0.48).toFixed(2)});`)
            .join('\n')}
        `,
      }),
    },
    {
      id: 'highlights',
      duration: s3,
      html: wrapSceneTemplate({
        id: 'highlights',
        width,
        height,
        css,
        bgPhoto: hlBg,
        duration: s3,
        topBarHtml: `
          <div>
            <span class="accent-kicker">WHAT STANDS OUT</span>
          </div>
        `,
        bodyHtml: `
          <div class="cards">
            ${highlights
              .map((h, idx) => {
                const thumb = pickAsset(pool, h.assetIndex, idx + 1);
                return `
                  <div id="hl-${idx}" class="oat-sheet hl-card">
                    ${thumb ? `<img class="hl-thumb" src="${escHtml(thumb)}" alt="Feature visual" />` : ''}
                    <div>
                      <h3 class="hl-title">${escHtml(h.title || h)}</h3>
                      ${h.detail ? `<p class="hl-detail">${escHtml(h.detail)}</p>` : ''}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `,
        scriptBody: highlights
          .map(
            (_, idx) =>
              `tl.fromTo("#hl-${idx}", { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.42, ease: "power3.out" }, ${(0.15 + idx * 0.72).toFixed(2)});`
          )
          .join('\n'),
      }),
    },
    {
      id: 'outro',
      duration: s4,
      html: wrapSceneTemplate({
        id: 'outro',
        width,
        height,
        css,
        bgPhoto: outroBg,
        duration: s4,
        fadeOut: false,
        topBarHtml: '<div></div>',
        bodyHtml: `
          <div class="hero-center">
            ${logoSrc ? `<div id="out-logo" class="outro-logo-box"><img src="${escHtml(logoSrc)}" alt="Brand logo" /></div>` : ''}
            <h1 id="out-h1" class="h1">${escHtml(outro.headline || siteMeta.title || 'Explore Now')}</h1>
            <p id="out-sub" class="sub-italic">${escHtml(outro.subline || siteMeta.tagline || '')}</p>
            <div id="out-pill" class="cta-pill">${escHtml(outro.cta || host)}</div>
          </div>
        `,
        scriptBody: `
          if (document.getElementById("out-logo")) {
            tl.fromTo("#out-logo", { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.35, ease: "expo.out" }, 0.05);
          }
          tl.fromTo("#out-h1", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35, ease: "power3.out" }, 0.14);
          tl.fromTo("#out-sub", { opacity: 0, y: 10 }, { opacity: 0.94, y: 0, duration: 0.3, ease: "power3.out" }, 0.28);
          tl.fromTo("#out-pill", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3, ease: "power3.out" }, 0.44);
        `,
      }),
    },
  ];
}

module.exports = {
  renderBragSceneTemplates,
};
