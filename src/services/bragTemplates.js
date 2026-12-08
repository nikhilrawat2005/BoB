function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

function buildSharedCss({ width, height, bg, ink, accent }) {
  const isVertical = height > width;
  const padTop = isVertical ? 112 : 76;
  const padBottom = isVertical ? 124 : 76;
  const padX = isVertical ? 72 : 104;
  const h1Size = isVertical ? 74 : 92;
  const h2Size = isVertical ? 54 : 68;
  const subSize = isVertical ? 32 : 34;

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
      opacity: 0.34;
      transform-origin: center center;
    }
    .scrim {
      position: absolute;
      inset: 0;
      background: ${
        isVertical
          ? 'linear-gradient(180deg, rgba(10,14,22,0.86) 0%, rgba(10,14,22,0.52) 45%, rgba(10,14,22,0.92) 100%)'
          : 'radial-gradient(circle at 42% 48%, rgba(10,14,22,0.52), rgba(10,14,22,0.92))'
      };
    }
    .accent-glow {
      position: absolute;
      width: ${isVertical ? '720px' : '820px'};
      height: ${isVertical ? '720px' : '820px'};
      left: 50%;
      top: 46%;
      transform: translate(-50%, -50%);
      border-radius: 999px;
      background: radial-gradient(circle, ${accent}44 0%, ${accent}14 45%, transparent 72%);
      filter: blur(28px);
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
      gap: 28px;
    }
    .top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
    }
    .brand-chip {
      display: inline-flex;
      align-items: center;
      gap: 14px;
      padding: 12px 22px;
      border-radius: 999px;
      background: rgba(14, 20, 32, 0.78);
      border: 1.5px solid rgba(255, 255, 255, 0.2);
      backdrop-filter: blur(14px);
    }
    .brand-logo {
      width: 38px;
      height: 38px;
      object-fit: contain;
      border-radius: 8px;
    }
    .kicker {
      font-family: "Space Mono", monospace;
      font-size: 24px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: ${accent};
      font-weight: 700;
    }
    .center-block {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 26px;
      my-auto: 0;
    }
    .h1 {
      margin: 0;
      font-family: "Playfair Display", Georgia, serif;
      font-size: ${h1Size}px;
      font-weight: 600;
      line-height: 1.06;
      color: ${ink};
      text-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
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
      max-width: 1240px;
    }
    .oat-sheet {
      background: rgba(16, 22, 34, 0.78);
      border: 1.5px solid rgba(255, 255, 255, 0.22);
      border-radius: 22px;
      padding: ${isVertical ? '34px 32px' : '32px 36px'};
      backdrop-filter: blur(18px);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .showcase-frame {
      width: 100%;
      height: ${isVertical ? '540px' : '360px'};
      border-radius: 22px;
      overflow: hidden;
      border: 1.5px solid rgba(255, 255, 255, 0.22);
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
      grid-template-columns: ${isVertical ? '1fr' : 'repeat(3, 1fr)'};
      gap: 22px;
    }
    .hl-card {
      display: flex;
      flex-direction: ${isVertical ? 'row' : 'column'};
      align-items: ${isVertical ? 'center' : 'stretch'};
      gap: 20px;
      padding: 24px;
    }
    .hl-thumb {
      width: ${isVertical ? '160px' : '100%'};
      height: ${isVertical ? '160px' : '210px'};
      flex-shrink: 0;
      border-radius: 14px;
      object-fit: cover;
      border: 1px solid rgba(255, 255, 255, 0.18);
    }
    .hl-title {
      font-size: 32px;
      font-weight: 600;
      line-height: 1.24;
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
    .pill {
      display: inline-flex;
      align-items: center;
      align-self: flex-start;
      padding: 18px 36px;
      border-radius: 12px;
      background: ${accent};
      color: #111827;
      font-size: 30px;
      font-weight: 700;
      box-shadow: 0 12px 32px ${accent}55;
    }
    .progress-rail {
      width: 100%;
      height: 6px;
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
  `;
}

function wrapSceneTemplate({ id, width, height, css, bgPhoto, logoSrc, host, kicker, bodyHtml, scriptBody, duration }) {
  const logoTag = logoSrc ? `<img class="brand-logo" src="${escHtml(logoSrc)}" alt="Brand logo" />` : '';
  const bgTag = bgPhoto ? `<img id="${id}-bg" class="bg-photo" src="${escHtml(bgPhoto)}" alt="Scene backdrop" />` : '';

  return `<template>
  <style>${css}</style>
  <div id="root" data-composition-id="${id}" data-width="${width}" data-height="${height}">
    ${bgTag}
    <div class="scrim"></div>
    <div id="${id}-glow" class="accent-glow"></div>
    <div class="stage">
      <div class="top-bar">
        <div class="brand-chip">
          ${logoTag}
          <span class="kicker">${escHtml(kicker || host)}</span>
        </div>
      </div>
      <div class="center-block">
        ${bodyHtml}
      </div>
      <div class="progress-rail">
        <div id="${id}-prog" class="progress-fill"></div>
      </div>
    </div>
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      if (document.getElementById("${id}-bg")) {
        tl.fromTo("#${id}-bg", { scale: 1.0, x: 0, y: 0 }, { scale: 1.08, x: -14, y: -10, duration: ${duration}, ease: "none" }, 0);
      }
      tl.fromTo("#${id}-glow", { scale: 0.94, opacity: 0.48 }, { scale: 1.06, opacity: 0.72, duration: ${Math.max(1.2, duration * 0.5).toFixed(2)}, yoyo: true, repeat: 1, ease: "sine.inOut" }, 0);
      tl.fromTo("#${id}-prog", { scaleX: 0 }, { scaleX: 1, duration: ${duration}, ease: "none" }, 0);
      ${scriptBody}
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

  const bg = siteMeta.colors?.background || '#0E1420';
  const ink = siteMeta.colors?.text || '#F6EFE2';
  const accent = siteMeta.colors?.accent || '#DF7F25';
  const host = (() => {
    try {
      return new URL(opts.url).hostname.replace(/^www\./, '');
    } catch {
      return opts.url || 'launch';
    }
  })();

  const pool = collectVisualPool(siteMeta);
  const logoSrc = (siteMeta.logos && siteMeta.logos[0]) ? siteMeta.logos[0].replace(/^\/+/, '') : '';
  const css = buildSharedCss({ width, height, bg, ink, accent });

  const hook = storyboard.hook || {};
  const reveal = storyboard.reveal || {};
  const highlights = Array.isArray(storyboard.highlights) ? storyboard.highlights.slice(0, 3) : [];
  const outro = storyboard.outro || {};

  const hookBg = pickAsset(pool, hook.assetIndex, 0);
  const revealBg = pickAsset(pool, reveal.assetIndex, 1);
  const outroBg = pickAsset(pool, outro.assetIndex, pool.length > 2 ? 2 : 0);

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
        logoSrc,
        host,
        kicker: hook.kicker || host,
        duration: s1,
        bodyHtml: `
          <div id="hook-sheet" class="oat-sheet">
            <h1 id="hook-h1" class="h1">${escHtml(hook.headline || siteMeta.title || 'Project Launch')}</h1>
            ${hook.subline ? `<p id="hook-sub" class="sub" style="margin-top:20px">${escHtml(hook.subline)}</p>` : ''}
          </div>
        `,
        scriptBody: `
          tl.fromTo("#hook-sheet", { opacity: 0.85, y: 18 }, { opacity: 1, y: 0, duration: 0.4, ease: "power3.out" }, 0);
          tl.fromTo("#hook-h1", { opacity: 0.9, filter: "blur(4px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.45, ease: "power4.out" }, 0.05);
          if (document.getElementById("hook-sub")) {
            tl.fromTo("#hook-sub", { opacity: 0, y: 14 }, { opacity: 0.94, y: 0, duration: 0.4, ease: "power3.out" }, 0.25);
          }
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
        logoSrc,
        host,
        kicker: reveal.kicker || 'THE OFFERING',
        duration: s2,
        bodyHtml: `
          ${revealBg ? `<div id="rev-frame" class="showcase-frame"><img id="rev-img" class="showcase-img" src="${escHtml(revealBg)}" alt="Product showcase" /></div>` : ''}
          <div id="rev-sheet" class="oat-sheet">
            <h2 id="rev-h2" class="h2">${escHtml(reveal.headline || siteMeta.tagline || 'Crafted for real quality')}</h2>
            ${reveal.body ? `<p id="rev-body" class="sub" style="margin-top:16px">${escHtml(reveal.body)}</p>` : ''}
          </div>
        `,
        scriptBody: `
          if (document.getElementById("rev-img")) {
            tl.fromTo("#rev-img", { scale: 1.08 }, { scale: 1.0, duration: ${s2}, ease: "power2.out" }, 0);
          }
          tl.fromTo("#rev-sheet", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.45, ease: "expo.out" }, 0.08);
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
        bgPhoto: pickAsset(pool, 2, 1),
        logoSrc,
        host,
        kicker: 'WHAT STANDS OUT',
        duration: s3,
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
              `tl.fromTo("#hl-${idx}", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.4, ease: "power3.out" }, ${(0.12 + idx * 0.45).toFixed(2)});`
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
        logoSrc,
        host,
        kicker: host,
        duration: s4,
        bodyHtml: `
          <div id="out-sheet" class="oat-sheet">
            <h1 id="out-h1" class="h1">${escHtml(outro.headline || siteMeta.title || 'Explore Now')}</h1>
            <p id="out-sub" class="sub" style="margin-top:18px">${escHtml(outro.subline || siteMeta.tagline || '')}</p>
            <div id="out-pill" class="pill" style="margin-top:28px">${escHtml(outro.cta || host)}</div>
          </div>
        `,
        scriptBody: `
          tl.fromTo("#out-sheet", { opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1, duration: 0.38, ease: "expo.out" }, 0.04);
          tl.fromTo("#out-h1", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32, ease: "power3.out" }, 0.12);
          tl.fromTo("#out-sub", { opacity: 0, y: 10 }, { opacity: 0.94, y: 0, duration: 0.28, ease: "power3.out" }, 0.26);
          tl.fromTo("#out-pill", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out" }, 0.42);
        `,
      }),
    },
  ];
}

module.exports = {
  renderBragSceneTemplates,
};
