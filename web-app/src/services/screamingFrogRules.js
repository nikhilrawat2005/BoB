const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/**
 * Estimate Google SERP pixel width for a title or meta description string,
 * mirroring Screaming Frog's character-width truncation checks (Title > 561px,
 * Meta Description > 985px).
 */
function estimateSerpPixelWidth(text, variant = 'title') {
  const str = String(text || '');
  if (!str) return 0;
  const scale = variant === 'title' ? 1 : 0.72;
  let width = 0;
  for (const ch of str) {
    if ('ilIjtf1.,:;|!'.includes(ch)) width += 4.2;
    else if ('WM@%&'.includes(ch)) width += 11.4;
    else if (ch >= 'A' && ch <= 'Z') width += 9.2;
    else if (ch === ' ') width += 3.8;
    else width += 7.2;
  }
  return Math.round(width * scale);
}

function normalizeComparableUrl(rawUrl, baseOrigin) {
  try {
    const u = new URL(rawUrl, baseOrigin);
    u.hash = '';
    const pathname = u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '/';
    return `${u.origin}${pathname}${u.search}`;
  } catch {
    return String(rawUrl || '').trim();
  }
}

/**
 * Inspect Screaming Frog page-level Validation, Directives, URL Hygiene,
 * Security, Headings (H2), and Form signals.
 */
function inspectPageHygiene(pageUrl, $, rawHeaders = {}, htmlBytes = 0, origin = '') {
  const xRobotsTag = String(rawHeaders['x-robots-tag'] || '').toLowerCase();
  const xRobotsNoindex = /\bnoindex\b/i.test(xRobotsTag);
  const xRobotsNofollow = /\bnofollow\b/i.test(xRobotsTag);

  const headCount = $('head').length;
  const bodyCount = $('body').length;
  const invalidInHead = $(
    'head div, head p, head span, head img, head section, head article, head h1, head h2, head h3, head ul, head table, head form',
  ).length;
  const htmlChildTags = $('html')
    .children()
    .map((_, el) => String(el.tagName || '').toLowerCase())
    .get();
  const headNotFirst =
    htmlChildTags.length > 0 && htmlChildTags.includes('head') && htmlChildTags[0] !== 'head';

  const h2Texts = $('h2')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
  const h2Over70 = h2Texts.filter((t) => t.length > 70).length;

  const insecureForms = $('form[action]')
    .filter((_, el) => /^http:\/\//i.test(String($(el).attr('action') || '').trim()))
    .length;

  const protocolRelativeLinks = $('[src^="//"], link[href^="//"]')
    .filter((_, el) => {
      const val = $(el).attr('src') || $(el).attr('href') || '';
      return val.startsWith('//');
    })
    .length;

  // URL structure flags
  let urlFlags = [];
  try {
    const u = new URL(pageUrl, origin || undefined);
    const pathAndQuery = `${u.pathname}${u.search}`;
    if (/[A-Z]/.test(u.pathname)) urlFlags.push('uppercase');
    if (u.pathname.includes('_')) urlFlags.push('underscores');
    if (/[^\x00-\x7F]/.test(pathAndQuery)) urlFlags.push('non-ascii');
    if (u.search && u.search.length > 1) urlFlags.push('parameters');
    if (u.pathname.includes('//')) urlFlags.push('double-slash');
    if (u.href.length > 115) urlFlags.push('over-115-chars');
  } catch {
    urlFlags = [];
  }

  return {
    xRobotsTag,
    xRobotsNoindex,
    xRobotsNofollow,
    headCount,
    bodyCount,
    invalidInHead,
    headNotFirst,
    htmlOver2Mb: htmlBytes > 2 * 1024 * 1024,
    h2Texts: h2Texts.slice(0, 12),
    h2Over70,
    insecureForms,
    protocolRelativeLinks,
    urlFlags,
  };
}

/**
 * Trace HTTP redirects manually up to maxHops so 3xx redirect chains & loops
 * are caught cleanly (SSRF-validated).
 */
async function traceRedirectChain(targetUrl, validatePublicUrl, fetchWithTimeout, maxHops = 5) {
  const hops = [];
  let current = targetUrl;
  const visited = new Set();

  for (let i = 0; i < maxHops; i++) {
    if (visited.has(current)) {
      return { hops, loopDetected: true, finalUrl: current };
    }
    visited.add(current);
    try {
      await validatePublicUrl(current);
      const res = await fetchWithTimeout(
        current,
        {
          redirect: 'manual',
          headers: { 'User-Agent': UA, Accept: 'text/html,*/*' },
        },
        6000,
      );
      const loc = res.headers?.location || '';
      hops.push({ url: current, status: res.status, location: loc || null });
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).href;
        continue;
      }
      return { hops, loopDetected: false, finalUrl: current };
    } catch (err) {
      hops.push({ url: current, status: 0, error: err.message });
      return { hops, loopDetected: false, finalUrl: current };
    }
  }
  return { hops, loopDetected: hops.length >= maxHops, finalUrl: current };
}

/**
 * Build Screaming Frog-style multi-tab issues matrix across all crawled pages,
 * appending deduplicated deterministic issues.
 */
function buildScreamingFrogMatrix({ origin, homeUrl, home, pagesWithMeta, robots, redirectTrace }) {
  const all = [{ url: homeUrl, ...home }, ...pagesWithMeta].filter((p) => p && p.url);
  const okPages = all.filter((p) => p.status === 200);
  const samplePaths = (arr) =>
    arr.slice(0, 5).map((p) => {
      try {
        return new URL(p.url).pathname || '/';
      } catch {
        return p.url;
      }
    });

  // Page Titles checks
  const missingTitle = okPages.filter((p) => !p.title);
  const titleOver60 = okPages.filter((p) => p.title && p.title.length > 60);
  const titleOver561Px = okPages.filter((p) => (p.titlePx || estimateSerpPixelWidth(p.title, 'title')) > 561);
  const titleUnder30 = okPages.filter((p) => p.title && p.title.length < 30);
  const titleSameAsH1 = okPages.filter(
    (p) => p.title && Array.isArray(p.h1Texts) && p.h1Texts[0] && p.title.trim().toLowerCase() === p.h1Texts[0].trim().toLowerCase(),
  );

  // Meta Description checks
  const missingMeta = okPages.filter((p) => !p.metaDescription);
  const metaOver155 = okPages.filter((p) => p.metaDescription && p.metaDescription.length > 155);
  const metaOver985Px = okPages.filter(
    (p) => (p.metaDescriptionPx || estimateSerpPixelWidth(p.metaDescription, 'meta')) > 985,
  );
  const metaMap = new Map();
  for (const p of okPages) {
    const key = (p.metaDescription || '').trim().toLowerCase();
    if (!key) continue;
    metaMap.set(key, [...(metaMap.get(key) || []), p]);
  }
  const dupMetaPages = [...metaMap.values()].filter((g) => g.length > 1).flat();

  // Headings
  const missingH1 = okPages.filter((p) => !p.h1Count);
  const multipleH1 = okPages.filter((p) => (p.h1Count || 0) > 1);
  const missingH2 = okPages.filter((p) => !p.h2Count);
  const h2Over70 = okPages.filter((p) => (p.h2Over70 || 0) > 0);

  // Canonicals & Directives
  const missingCanonical = okPages.filter((p) => !p.canonical);
  const canonicalMismatch = okPages.filter(
    (p) =>
      p.canonical &&
      normalizeComparableUrl(p.canonical, origin) !== normalizeComparableUrl(p.url, origin),
  );
  const noindexPages = all.filter((p) => p.noindex || p.xRobotsNoindex);
  const nofollowPages = all.filter((p) => p.xRobotsNofollow);

  // Response codes
  const clientErrors4xx = all.filter((p) => p.status >= 400 && p.status < 500);
  const serverErrors5xx = all.filter((p) => p.status >= 500 || p.status === 0);
  const redirects3xx = all.filter((p) => p.status >= 300 && p.status < 400);

  // URL Hygiene
  const urlWithUppercase = all.filter((p) => (p.urlFlags || []).includes('uppercase'));
  const urlWithUnderscores = all.filter((p) => (p.urlFlags || []).includes('underscores'));
  const urlWithParams = all.filter((p) => (p.urlFlags || []).includes('parameters'));
  const urlOver115 = all.filter((p) => (p.urlFlags || []).includes('over-115-chars'));

  // Validation & Security
  const invalidHead = okPages.filter((p) => (p.invalidInHead || 0) > 0 || p.headNotFirst);
  const insecureForms = okPages.filter((p) => (p.insecureForms || 0) > 0);
  const protoRelative = okPages.filter((p) => (p.protocolRelativeLinks || 0) > 0);

  // Sitemaps cross-check
  const crawledSet = new Set(okPages.map((p) => normalizeComparableUrl(p.url, origin)));
  const sitemapNormalized = (robots.sitemapUrls || []).map((u) => normalizeComparableUrl(u, origin));
  const sitemapSet = new Set(sitemapNormalized);
  const crawledNotInSitemap = sitemapNormalized.length
    ? okPages.filter((p) => !p.noindex && !sitemapSet.has(normalizeComparableUrl(p.url, origin)))
    : [];
  const noindexSet = new Set(noindexPages.map((p) => normalizeComparableUrl(p.url, origin)));
  const nonIndexableInSitemap = (robots.sitemapUrls || []).filter((u) =>
    noindexSet.has(normalizeComparableUrl(u, origin)),
  );
  const uncrawledInSitemap = sitemapNormalized.filter((u) => !crawledSet.has(u));

  const matrix = [
    {
      tab: 'Response Codes',
      checks: [
        { label: 'Client Errors (4xx)', count: clientErrors4xx.length, severity: 'high', samples: samplePaths(clientErrors4xx) },
        { label: 'Server / Timeout Errors (5xx/0)', count: serverErrors5xx.length, severity: 'high', samples: samplePaths(serverErrors5xx) },
        { label: 'Redirects (3xx)', count: redirects3xx.length, severity: 'low', samples: samplePaths(redirects3xx) },
        {
          label: 'Homepage Redirect Hops',
          count: Math.max(0, (redirectTrace?.hops?.length || 1) - 1),
          severity: (redirectTrace?.hops?.length || 1) > 2 || redirectTrace?.loopDetected ? 'high' : 'info',
          samples: (redirectTrace?.hops || []).map((h) => `${h.status} ${h.url}`),
        },
      ],
    },
    {
      tab: 'Page Titles',
      checks: [
        { label: 'Missing Title', count: missingTitle.length, severity: 'high', samples: samplePaths(missingTitle) },
        { label: 'Over 60 Characters', count: titleOver60.length, severity: 'medium', samples: samplePaths(titleOver60) },
        { label: 'Over 561px SERP Width', count: titleOver561Px.length, severity: 'medium', samples: samplePaths(titleOver561Px) },
        { label: 'Below 30 Characters', count: titleUnder30.length, severity: 'low', samples: samplePaths(titleUnder30) },
        { label: 'Same as H1', count: titleSameAsH1.length, severity: 'info', samples: samplePaths(titleSameAsH1) },
      ],
    },
    {
      tab: 'Meta Descriptions',
      checks: [
        { label: 'Missing Meta Description', count: missingMeta.length, severity: 'medium', samples: samplePaths(missingMeta) },
        { label: 'Duplicate Meta Descriptions', count: dupMetaPages.length, severity: 'medium', samples: samplePaths(dupMetaPages) },
        { label: 'Over 155 Characters', count: metaOver155.length, severity: 'low', samples: samplePaths(metaOver155) },
        { label: 'Over 985px SERP Width', count: metaOver985Px.length, severity: 'low', samples: samplePaths(metaOver985Px) },
      ],
    },
    {
      tab: 'Headings',
      checks: [
        { label: 'Missing H1', count: missingH1.length, severity: 'medium', samples: samplePaths(missingH1) },
        { label: 'Multiple H1s', count: multipleH1.length, severity: 'low', samples: samplePaths(multipleH1) },
        { label: 'Missing H2', count: missingH2.length, severity: 'low', samples: samplePaths(missingH2) },
        { label: 'H2 Over 70 Characters', count: h2Over70.length, severity: 'info', samples: samplePaths(h2Over70) },
      ],
    },
    {
      tab: 'Canonicals & Directives',
      checks: [
        { label: 'Missing Canonical Tag', count: missingCanonical.length, severity: 'medium', samples: samplePaths(missingCanonical) },
        { label: 'Canonicalised (Non-Self)', count: canonicalMismatch.length, severity: 'info', samples: samplePaths(canonicalMismatch) },
        { label: 'Noindex (Meta or X-Robots-Tag)', count: noindexPages.length, severity: 'medium', samples: samplePaths(noindexPages) },
        { label: 'Nofollow Header Directive', count: nofollowPages.length, severity: 'low', samples: samplePaths(nofollowPages) },
      ],
    },
    {
      tab: 'URLs',
      checks: [
        { label: 'Uppercase Characters', count: urlWithUppercase.length, severity: 'low', samples: samplePaths(urlWithUppercase) },
        { label: 'Underscores in Path', count: urlWithUnderscores.length, severity: 'low', samples: samplePaths(urlWithUnderscores) },
        { label: 'Query Parameters', count: urlWithParams.length, severity: 'info', samples: samplePaths(urlWithParams) },
        { label: 'Over 115 Characters', count: urlOver115.length, severity: 'low', samples: samplePaths(urlOver115) },
      ],
    },
    {
      tab: 'Security & Validation',
      checks: [
        { label: 'Invalid Tags in <head> / Order', count: invalidHead.length, severity: 'high', samples: samplePaths(invalidHead) },
        { label: 'Insecure HTTP Form Action', count: insecureForms.length, severity: 'high', samples: samplePaths(insecureForms) },
        { label: 'Protocol-Relative Links (//)', count: protoRelative.length, severity: 'low', samples: samplePaths(protoRelative) },
        { label: 'Missing X-Content-Type-Options', count: home.xContentType ? 0 : 1, severity: 'low', samples: home.xContentType ? [] : ['/'] },
        { label: 'Missing Referrer-Policy', count: home.referrerPolicy ? 0 : 1, severity: 'low', samples: home.referrerPolicy ? [] : ['/'] },
      ],
    },
    {
      tab: 'Sitemaps',
      checks: [
        { label: 'URLs Discovered in Sitemap', count: sitemapNormalized.length, severity: 'info', samples: [] },
        { label: 'Indexable Pages Not in Sitemap', count: crawledNotInSitemap.length, severity: 'medium', samples: samplePaths(crawledNotInSitemap) },
        { label: 'Noindex URLs Inside Sitemap', count: nonIndexableInSitemap.length, severity: 'high', samples: nonIndexableInSitemap.slice(0, 5) },
        { label: 'Sitemap URLs Not Crawled in Budget', count: uncrawledInSitemap.length, severity: 'info', samples: uncrawledInSitemap.slice(0, 5) },
      ],
    },
  ];

  // Collect extra high-signal Screaming Frog issues for the flat issues list
  const extraIssues = [];
  if ((redirectTrace?.hops?.length || 1) > 2 || redirectTrace?.loopDetected) {
    extraIssues.push({
      severity: 'high',
      category: 'technical',
      text: `Redirect chain/loop detected on entry URL (${redirectTrace.hops.length} hops): ${redirectTrace.hops.map((h) => `${h.status} ${h.url}`).join(' -> ')}`,
    });
  }
  if (invalidHead.length) {
    extraIssues.push({
      severity: 'high',
      category: 'technical',
      text: `${invalidHead.length} page(s) have invalid HTML elements inside <head> or misplaced <head> tag (can break Googlebot meta/canonical parsing): ${samplePaths(invalidHead).join(', ')}`,
    });
  }
  if (insecureForms.length) {
    extraIssues.push({
      severity: 'high',
      category: 'technical',
      text: `${insecureForms.length} page(s) contain insecure HTTP form actions on HTTPS: ${samplePaths(insecureForms).join(', ')}`,
    });
  }
  if (dupMetaPages.length) {
    extraIssues.push({
      severity: 'medium',
      category: 'onpage',
      text: `${dupMetaPages.length} page(s) share duplicate meta descriptions: ${samplePaths(dupMetaPages).join(', ')}`,
    });
  }
  if (titleOver561Px.length) {
    extraIssues.push({
      severity: 'medium',
      category: 'onpage',
      text: `${titleOver561Px.length} page(s) exceed Google 561px SERP title width and will truncate: ${samplePaths(titleOver561Px).join(', ')}`,
    });
  }
  if (missingCanonical.length > 1) {
    extraIssues.push({
      severity: 'medium',
      category: 'technical',
      text: `${missingCanonical.length} internal page(s) are missing a rel="canonical" link tag: ${samplePaths(missingCanonical).join(', ')}`,
    });
  }
  if (nonIndexableInSitemap.length) {
    extraIssues.push({
      severity: 'high',
      category: 'technical',
      text: `${nonIndexableInSitemap.length} noindex URL(s) are listed inside XML sitemap (wasted crawl budget & conflicting signals).`,
    });
  }
  if (crawledNotInSitemap.length) {
    extraIssues.push({
      severity: 'medium',
      category: 'technical',
      text: `${crawledNotInSitemap.length} indexable page(s) are missing from sitemap.xml: ${samplePaths(crawledNotInSitemap).join(', ')}`,
    });
  }
  if (urlWithUppercase.length || urlWithUnderscores.length) {
    extraIssues.push({
      severity: 'low',
      category: 'technical',
      text: `URL hygiene: ${urlWithUppercase.length} uppercase URL(s) and ${urlWithUnderscores.length} underscore URL(s) found (use lowercase hyphenated slugs).`,
    });
  }
  if (clientErrors4xx.length || serverErrors5xx.length) {
    extraIssues.push({
      severity: 'high',
      category: 'links',
      text: `Crawl errors: ${clientErrors4xx.length} 4xx and ${serverErrors5xx.length} 5xx/timeout URLs encountered (${samplePaths([...clientErrors4xx, ...serverErrors5xx]).join(', ')}).`,
    });
  }

  return { matrix, extraIssues };
}

module.exports = {
  estimateSerpPixelWidth,
  inspectPageHygiene,
  traceRedirectChain,
  buildScreamingFrogMatrix,
};
