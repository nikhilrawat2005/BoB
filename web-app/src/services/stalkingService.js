// ---------------------------------------------------------------------------
// Bob HQ — Stalking Service (deep-dive intelligence)
// Builds a rich Profile Card for any person / site:
//   web search → scrape top results → GitHub discovery → repo read → LLM card
//
//   users/{uid}/stalkingProfiles/{profId} → { id, name, link, status,
//     profileData: { headline, bio, location, links[], socials[],
//       githubHandle, githubRepos[], tech[], summary, insights[],
//       lastResearchAt }, notes, chatSessionId, createdAt, updatedAt, error }
// ---------------------------------------------------------------------------
const { db } = require('../config/firebase');
const fetch = require('node-fetch');
const memory = require('./memoryService');
const crawler = require('./crawlerService');
const web = require('./webSearchService');
const repo = require('./repoService');
const devPlatforms = require('./developerPlatformsService');
const { callLLM } = require('./llmService');

const STALE_RESEARCHING_MS = 90 * 1000;

function coll(userId) {
  return db.collection('users').doc(userId).collection('stalkingProfiles');
}

function normalizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return `https://${s}`;
  return s;
}

function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function extractGitHubHandle(text) {
  const m = String(text || '').match(/github\.com\/([A-Za-z0-9_.-]+)/i);
  if (!m) return null;
  const h = m[1].replace(/\/.*$/, '');
  const reserved = new Set(['features', 'security', 'pricing', 'marketplace', 'about', 'contact', 'explore', 'blog', 'docs', 'topics', 'trending', 'sponsors', 'login', 'signup', 'settings', 'orgs', 'apps']);
  return reserved.has(h.toLowerCase()) ? null : h;
}

function extractCodingHandles(text, fallbackHandle) {
  const handles = {};
  const lc = text.match(/leetcode\.com\/(?:u\/|users?\/)?([A-Za-z0-9_.-]+)/i);
  if (lc && !['problemset', 'problems', 'contest', 'explore', 'discuss'].includes(lc[1].toLowerCase())) {
    handles.leetcode = lc[1];
  }
  const cf = text.match(/codeforces\.com\/profile\/([A-Za-z0-9_.-]+)/i);
  if (cf) handles.codeforces = cf[1];
  const hr = text.match(/hackerrank\.com\/(?:profile\/)?([A-Za-z0-9_.-]+)/i);
  if (hr && !['domains', 'challenges', 'skills-verification', 'dashboard'].includes(hr[1].toLowerCase())) {
    handles.hackerrank = hr[1];
  }
  const devto = text.match(/dev\.to\/([A-Za-z0-9_.-]+)/i);
  if (devto && !['t', 'top', 'latest', 'videos', 'podcasts'].includes(devto[1].toLowerCase())) {
    handles.devto = devto[1];
  }
  if (!Object.keys(handles).length && fallbackHandle && text.includes('leetcode.com/')) {
    handles.leetcode = fallbackHandle;
  }
  return handles;
}

async function recoverIfStale(userId, prof) {
  if (
    prof &&
    prof.status === 'researching' &&
    Date.now() - (prof.updatedAt || prof.createdAt || 0) > STALE_RESEARCHING_MS
  ) {
    const errMsg = 'Previous research timed out. Click Re-Research to try again.';
    await coll(userId).doc(prof.id).set({ status: 'error', error: errMsg, updatedAt: Date.now() }, { merge: true }).catch(() => {});
    return { ...prof, status: 'error', error: errMsg };
  }
  return prof;
}

async function getProfile(userId, profId) {
  const doc = await coll(userId).doc(profId).get();
  if (!doc.exists) return null;
  return recoverIfStale(userId, { id: doc.id, ...doc.data() });
}

async function listProfiles(userId) {
  const snap = await coll(userId).orderBy('createdAt', 'desc').limit(50).get();
  const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return Promise.all(list.map(p => recoverIfStale(userId, p)));
}

async function createProfile(userId, { name, link, notes = '' }) {
  const ref = coll(userId).doc();
  const now = Date.now();
  const cleanLink = normalizeUrl(link);
  let fallbackName = 'Unknown';
  if (cleanLink) {
    try {
      const u = new URL(cleanLink);
      const segs = u.pathname.split('/').filter(Boolean);
      fallbackName = segs[segs.length - 1] || u.hostname.replace(/^www\./, '');
    } catch {
      fallbackName = cleanLink.slice(0, 50);
    }
  }
  const prof = {
    id: ref.id,
    name: String(name || '').trim() || fallbackName,
    link: cleanLink,
    status: 'idle',
    profileData: null,
    notes: String(notes || ''),
    chatSessionId: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(prof);
  return prof;
}

async function deleteProfile(userId, profId) {
  const p = await getProfile(userId, profId);
  if (p && p.chatSessionId) await memory.deleteSession(userId, p.chatSessionId).catch(() => {});
  await coll(userId).doc(profId).delete();
  return { success: true };
}

async function updateProfile(userId, profId, patch = {}) {
  const clean = {};
  for (const k of ['name', 'link', 'notes', 'profileData', 'status']) {
    if (k in patch) clean[k] = patch[k];
  }
  clean.updatedAt = Date.now();
  await coll(userId).doc(profId).set(clean, { merge: true });
  return getProfile(userId, profId);
}

// ── Helper: Probe 12+ tech & social platforms for handle ──
async function probePlatformProfiles(handle) {
  if (!handle || handle.length < 2) return [];
  const platforms = [
    { name: 'GitHub', url: `https://github.com/${handle}` },
    { name: 'LeetCode', url: `https://leetcode.com/u/${handle}` },
    { name: 'CodeChef', url: `https://www.codechef.com/users/${handle}` },
    { name: 'Codeforces', url: `https://codeforces.com/profile/${handle}` },
    { name: 'HackerRank', url: `https://www.hackerrank.com/profile/${handle}` },
    { name: 'DEV.to', url: `https://dev.to/${handle}` },
    { name: 'Medium', url: `https://medium.com/@${handle}` },
    { name: 'Hashnode', url: `https://hashnode.com/@${handle}` },
    { name: 'Kaggle', url: `https://www.kaggle.com/${handle}` },
    { name: 'ProductHunt', url: `https://www.producthunt.com/@${handle}` },
    { name: 'X / Twitter', url: `https://x.com/${handle}` },
    { name: 'Instagram', url: `https://www.instagram.com/${handle}` },
  ];

  const found = [];
  const probeOne = async (p) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(p.url, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
        },
        signal: controller.signal,
      }).catch(() => null);
      clearTimeout(timer);
      if (res && (res.status === 200 || res.status === 301 || res.status === 302)) {
        found.push({ url: p.url, label: `${p.name} (@${handle})`, source: 'Handle Hunter', highValue: true });
      }
    } catch (e) { /* ignore timeout/404 */ }
  };

  await Promise.allSettled(platforms.map(probeOne));
  return found;
}

// ── Helper: Targeted Search Operator for LinkedIn posts & GitHub discovery ──
async function runParallelDiscoverySearches(handle, name, needsGitHubSearch) {
  const snippets = [];
  const discoveredFromSearch = [];
  const queries = [];
  if (handle) {
    queries.push(`site:linkedin.com/in/${handle}`);
    if (needsGitHubSearch) queries.push(`"${handle}" site:github.com`);
  }
  if (name && name !== 'Unknown') {
    queries.push(`"${name}" site:linkedin.com/in/`);
    if (needsGitHubSearch) queries.push(`"${name}" site:github.com`);
  }
  if (!queries.length) return { snippetsText: '', discoveredFromSearch: [] };

  const results = await Promise.allSettled(
    queries.slice(0, 4).map(q => withTimeout(web.searchWeb(q, { count: 4 }), 6000, `search:${q}`))
  );

  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value?.results) continue;
    for (const item of r.value.results) {
      if (item.url) {
        discoveredFromSearch.push({ url: item.url, label: item.title || item.url, source: 'Web Search' });
      }
      if (item.snippet && item.snippet.length > 20) {
        snippets.push(`[SEARCH RESULT: ${item.title}]\nURL: ${item.url}\nContent: ${item.snippet}`);
      }
    }
  }
  return { snippetsText: snippets.join('\n\n'), discoveredFromSearch };
}

// ── Deep-dive research pipeline ──────────────────────────
async function researchProfile(userId, profId) {
  const doc = await coll(userId).doc(profId).get();
  if (!doc.exists) throw new Error('Profile not found');
  const prof = { id: doc.id, ...doc.data() };

  await coll(userId).doc(profId).set({ status: 'researching', error: null, updatedAt: Date.now() }, { merge: true });

  try {
    const raw = [];
    const collectedLinks = [];
    const seenUrls = new Set();
    const { isHighValueProfileUrl, isJunkUrl } = crawler;
    const primaryUrl = normalizeUrl(prof.link);
    if (primaryUrl) seenUrls.add(primaryUrl);

    // Extract handle from primary link or profile name
    let handle = '';
    if (primaryUrl) {
      const m = primaryUrl.match(/(?:linkedin\.com\/in\/|github\.com\/|twitter\.com\/|x\.com\/|instagram\.com\/)([A-Za-z0-9_.-]+)/i);
      if (m) handle = m[1];
    }
    if (!handle && prof.name && !prof.name.includes(' ') && prof.name !== 'Unknown') {
      handle = prof.name;
    }

    let primaryScrapeMeta = null;
    const directGitHubHandle = extractGitHubHandle(primaryUrl);

    // ── Step 1 + 2: Scrape primary link & run discovery searches in parallel ──
    const [scrapeRes, searchRes] = await Promise.allSettled([
      primaryUrl
        ? withTimeout(crawler.scrapeURL(primaryUrl, 7000), 8000, 'scrapeURL')
        : Promise.resolve(null),
      runParallelDiscoverySearches(handle, prof.name, !directGitHubHandle),
    ]);

    if (scrapeRes.status === 'fulfilled' && scrapeRes.value) {
      const s = scrapeRes.value;
      primaryScrapeMeta = s;
      raw.push(`[PRIMARY LINK: ${primaryUrl}]\nTitle: ${s.title}\nDescription: ${s.description}\nSnippet: ${s.contentSnippet}`);
      const candidateLinks = [
        ...(s.links || []),
        ...((s.sameAsLinks || []).map(u => ({ url: u, text: u }))),
      ];
      candidateLinks.forEach(l => {
        if (l.url && !seenUrls.has(l.url) && !isJunkUrl(l.url)) {
          seenUrls.add(l.url);
          collectedLinks.push({
            url: l.url,
            label: l.text || l.url,
            source: 'Primary Link',
            highValue: isHighValueProfileUrl(l.url),
          });
        }
      });
    } else if (primaryUrl) {
      const reason = scrapeRes.status === 'rejected' ? scrapeRes.reason?.message : 'unavailable';
      raw.push(`[PRIMARY LINK: ${primaryUrl}]\n(direct scrape skipped: ${reason})`);
    }

    if (searchRes.status === 'fulfilled' && searchRes.value) {
      if (searchRes.value.snippetsText) raw.push(searchRes.value.snippetsText);
      for (const l of searchRes.value.discoveredFromSearch || []) {
        if (l.url && !seenUrls.has(l.url) && !isJunkUrl(l.url) && isHighValueProfileUrl(l.url)) {
          seenUrls.add(l.url);
          collectedLinks.push({ ...l, highValue: true });
        }
      }
    }

    if (prof.notes) {
      raw.push(`[USER NOTES]\n${prof.notes}`);
    }

    const allText = raw.join('\n\n');
    const githubHandle =
      directGitHubHandle ||
      extractGitHubHandle(allText + ' ' + collectedLinks.map(l => l.url).join(' '));

    // ── Step 3: GitHub Deep API & README/package.json Mining (parallelized) ──
    const github = { handle: githubHandle, repos: [], analyzed: [], techStack: [] };
    let ghUserMeta = null;
    if (githubHandle) {
      try {
        const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
        const ghHeaders = {
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'bob-the-builder',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(GITHUB_TOKEN ? { 'Authorization': `Bearer ${GITHUB_TOKEN}` } : {}),
        };

        const [ghProfileRes, reposRes] = await Promise.all([
          withTimeout(
            fetch(`https://api.github.com/users/${encodeURIComponent(githubHandle)}`, { headers: ghHeaders }),
            5000,
            'GitHub profile',
          ),
          withTimeout(
            fetch(`https://api.github.com/users/${encodeURIComponent(githubHandle)}/repos?sort=updated&per_page=10&type=owner`, { headers: ghHeaders }),
            5000,
            'GitHub repos',
          ),
        ]);

        if (ghProfileRes.ok) {
          const ghUser = await ghProfileRes.json();
          ghUserMeta = ghUser;
          raw.push(`[GITHUB PROFILE]\nName: ${ghUser.name || ''}\nBio: ${ghUser.bio || ''}\nLocation: ${ghUser.location || ''}\nBlog: ${ghUser.blog || ''}\nTwitter: ${ghUser.twitter_username || ''}\nPublic Repos: ${ghUser.public_repos}\nFollowers: ${ghUser.followers}`);
          if (ghUser.blog) {
            const blogUrl = normalizeUrl(ghUser.blog);
            if (blogUrl && !seenUrls.has(blogUrl) && !isJunkUrl(blogUrl)) {
              seenUrls.add(blogUrl);
              collectedLinks.push({ url: blogUrl, label: `${ghUser.name || githubHandle}'s Portfolio/Website`, source: 'GitHub Profile', highValue: true });
            }
          }
          if (ghUser.twitter_username) {
            const twitterUrl = `https://x.com/${ghUser.twitter_username}`;
            if (!seenUrls.has(twitterUrl)) {
              seenUrls.add(twitterUrl);
              collectedLinks.push({ url: twitterUrl, label: `@${ghUser.twitter_username} on X/Twitter`, source: 'GitHub Profile', highValue: true });
            }
          }
        }

        if (reposRes.ok) {
          const reposList = await reposRes.json();
          github.repos = reposList.slice(0, 8).map(r => ({
            name: r.full_name,
            description: r.description || '',
            stars: r.stargazers_count || 0,
            url: r.html_url,
            homepage: r.homepage || null,
            language: r.language || null,
          }));

          for (const r of reposList) {
            if (r.language) github.techStack.push(r.language);
            if (r.homepage) {
              const hp = normalizeUrl(r.homepage);
              if (hp && !seenUrls.has(hp) && !isJunkUrl(hp)) {
                seenUrls.add(hp);
                collectedLinks.push({ url: hp, label: `${r.name} — Deployed Live Demo`, source: 'GitHub Repo Homepage', highValue: true });
              }
            }
          }

          // Scan READMEs and package.json of top 3 repos in parallel
          const topRepos = reposList.slice(0, 3);
          await Promise.allSettled(
            topRepos.map(async (r) => {
              const branch = r.default_branch || 'main';
              const [readmeRes, pkgRes] = await Promise.all([
                withTimeout(
                  fetch(`https://raw.githubusercontent.com/${r.full_name}/${branch}/README.md`, { headers: ghHeaders }),
                  4000,
                  `readme:${r.full_name}`,
                ).catch(() => null),
                withTimeout(
                  fetch(`https://raw.githubusercontent.com/${r.full_name}/${branch}/package.json`, { headers: ghHeaders }),
                  4000,
                  `pkg:${r.full_name}`,
                ).catch(() => null),
              ]);

              if (readmeRes && readmeRes.ok) {
                const readmeText = await readmeRes.text();
                raw.push(`[README: ${r.full_name}]\n${readmeText.slice(0, 2500)}`);
                const urlRe = /https?:\/\/[^\s\)\"\'<>\]]+/g;
                let m;
                while ((m = urlRe.exec(readmeText)) !== null) {
                  const url = m[0].replace(/[.,;!?]+$/, '');
                  if (!seenUrls.has(url) && !isJunkUrl(url)) {
                    seenUrls.add(url);
                    collectedLinks.push({ url, label: `${r.name} — README link`, source: 'README', highValue: isHighValueProfileUrl(url) });
                  }
                }
              }

              if (pkgRes && pkgRes.ok) {
                const pkg = await pkgRes.json().catch(() => null);
                if (pkg) {
                  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
                  github.techStack.push(...deps.slice(0, 10));
                }
              }
            })
          );
        }
      } catch (e) { console.error('[stalking] GitHub API error:', e.message); }
    }

    // ── Step 4: Coding Platform Stats (discovered across primary link, search & READMEs) ──
    let codingStats = {};
    const textToScan = (primaryUrl || '') + ' ' + raw.join('\n') + ' ' + collectedLinks.map(l => l.url).join(' ');
    const handlesToFetch = extractCodingHandles(textToScan, handle || githubHandle);
    if (Object.keys(handlesToFetch).length > 0) {
      try {
        codingStats = await withTimeout(
          devPlatforms.fetchAllDeveloperProfiles(handlesToFetch),
          5500,
          'codingStats',
        );
        if (Object.keys(codingStats).length > 0) {
          raw.push(`[CODING PLATFORM STATS]\n${JSON.stringify(codingStats, null, 2)}`);
        }
      } catch (e) {
        console.error('[stalking] Developer platform stats fetch error:', e.message);
      }
    }

    const allTextFinal = raw.join('\n\n');

    // ── Step 5: LLM → structured profile card (with deterministic fallback) ──
    let card = null;
    try {
      const res = await withTimeout(
        callLLM({
          role: 'review',
          messages: [
            { role: 'system', content: 'You build a concise intelligence Profile Card from scraped research about a person/org. Reply with clean JSON only (no markdown fences).' },
            { role: 'user', content: `RESEARCH:\n\n${allTextFinal.slice(0, 16000)}\n\nGITHUB TECH DEPS:\n${JSON.stringify([...new Set(github.techStack)])}\n\nReturn JSON: { "name" (the ACTUAL person's real name), "headline" (job title/role), "bio" (2-3 sentences), "location", "links" (array of key URLs), "socials" (array of strings like "github/username"), "tech" (array of technologies/skills), "certifications" (array of hackathons, badges, or certifications found), "summary" (5-6 bullet insights as array of strings) }` },
          ],
          temperature: 0.2,
          max_tokens: 1200,
        }),
        18000,
        'callLLM',
      );
      card = JSON.parse(res.text.replace(/```json|```/g, '').trim());
    } catch (e) {
      console.warn('[stalking] LLM profile card parse fallback:', e.message);
      card = null;
    }

    // Deduplicate and filter links
    const validLinks = collectedLinks.filter(l => l.url && !isJunkUrl(l.url));
    const isCleanName = (n) => n && typeof n === 'string' && n.trim() !== '' && !n.toLowerCase().includes('unknown');
    const resolvedName = isCleanName(card?.name)
      ? card.name.trim()
      : (isCleanName(ghUserMeta?.name) ? ghUserMeta.name.trim() : (isCleanName(prof.name) ? prof.name.trim() : (handle || githubHandle || 'Unknown Profile')));

    const fallbackSummary = [];
    if (ghUserMeta) {
      fallbackSummary.push(`GitHub @${githubHandle}: ${ghUserMeta.public_repos} public repos, ${ghUserMeta.followers} followers.`);
    }
    if (github.repos.length) {
      fallbackSummary.push(`Top recent repositories: ${github.repos.slice(0, 3).map(r => r.name).join(', ')}.`);
    }
    if (primaryScrapeMeta?.description) {
      fallbackSummary.push(primaryScrapeMeta.description.slice(0, 220));
    }

    const dedupTech = [...new Set([...(card?.tech || []), ...github.techStack])].slice(0, 16);

    const profileData = {
      headline: card?.headline || ghUserMeta?.bio || primaryScrapeMeta?.title || resolvedName,
      bio: card?.bio || ghUserMeta?.bio || primaryScrapeMeta?.description || 'Public profile indexed from available links and repositories.',
      location: (card?.location && card.location !== 'unknown') ? card.location : (ghUserMeta?.location || ''),
      links: (card?.links && card.links.length) ? card.links : (primaryUrl ? [primaryUrl] : []),
      discoveredLinks: validLinks.sort((a, b) => (b.highValue ? 1 : 0) - (a.highValue ? 1 : 0)).slice(0, 20),
      socials: card?.socials || (githubHandle ? [`github/${githubHandle}`] : []),
      tech: dedupTech,
      certifications: card?.certifications || [],
      summary: (card?.summary && card.summary.length) ? card.summary : fallbackSummary,
      githubHandle,
      githubRepos: github.repos,
      codingStats: codingStats || {},
      lastResearchAt: Date.now(),
    };

    await coll(userId).doc(profId).set({
      profileData,
      status: 'ready',
      name: resolvedName,
      link: primaryUrl || prof.link || '',
      error: null,
      updatedAt: Date.now(),
    }, { merge: true });

    await memory.addNotification(
      userId,
      `🔎 Deep Research complete: ${resolvedName}`,
      `Deep-dive done — ${profileData.summary.length ? profileData.summary[0].slice(0, 120) : 'Profile card ready.'}`
    );

    // Save points into memory under this target user's name page
    if (Array.isArray(profileData.summary) && profileData.summary.length > 0) {
      for (const pt of profileData.summary.slice(0, 4)) {
        if (pt && pt.length > 5) {
          await memory.addFactUnique(userId, `[Research: ${resolvedName}] ${pt}`, 'stalker', {
            sourceTitle: resolvedName,
            sourceType: 'stalker',
            sessionId: prof.chatSessionId || null,
          }).catch(() => {});
        }
      }
    }

    return getProfile(userId, profId);
  } catch (err) {
    await coll(userId).doc(profId).set({ status: 'error', error: err.message, updatedAt: Date.now() }, { merge: true });
    throw err;
  }
}

// ── Per-profile chat (context-isolated) ───────────────────
async function ensureChatSession(userId, prof) {
  if (prof.chatSessionId) return prof.chatSessionId;
  const s = await memory.createSession(userId, `🔎 ${prof.name}`, 'stalker');
  await coll(userId).doc(prof.id).set({ chatSessionId: s.id }, { merge: true });
  return s.id;
}

function buildProfileContext(prof) {
  const p = prof.profileData || {};
  const lines = [
    `PROFILE: ${prof.name}`,
    prof.link ? `Link: ${prof.link}` : '',
    p.headline ? `Headline: ${p.headline}` : '',
    p.location && p.location !== 'unknown' ? `Location: ${p.location}` : '',
    p.bio ? `Bio: ${p.bio}` : '',
    p.tech && p.tech.length ? `Tech/Topics: ${p.tech.join(', ')}` : '',
    p.socials && p.socials.length ? `Socials: ${p.socials.join(', ')}` : '',
    p.githubRepos && p.githubRepos.length ? `GitHub repos:\n${p.githubRepos.map(r => `- ${r.name} (${r.stars}★) ${r.description || ''}`).join('\n')}` : '',
    p.analyzedRepos && p.analyzedRepos.length ? `Analyzed repo:\n${p.analyzedRepos.map(r => `${r.full_name}: ${(r.context || r.message || '').slice(0, 1500)}`).join('\n')}` : '',
    p.summary && p.summary.length ? `Key insights:\n${p.summary.map(s => '- ' + s).join('\n')}` : '',
    prof.notes ? `My notes:\n${prof.notes}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

// ── Command detection ─────────────────────────────────────
function detectChatCommand(msg) {
  const m = String(msg || '').trim();
  const low = m.toLowerCase();

  // re-research / research again
  if (/^(re[- ]?research|research (again|phir se|dubara)|phir se research|dubara research)/i.test(m))
    return { type: 're_research' };

  // clear links / remove links / links hatao / clear all links
  if (/^(clear|remove|delete|hatao) (all )?(discovered )?links?/i.test(m) || /(links|link) (clear|remove|delete|hatao)/i.test(m) || /sab links (remove|hatao|delete)/i.test(m))
    return { type: 'clear_links' };

  // clear insights / remove insights
  if (/^(clear|remove|delete|hatao) (all )?insights?/i.test(m) || /insights (clear|remove|delete|hatao)/i.test(m))
    return { type: 'clear_insights' };

  // find more links / aur links dhundo
  if (/^(find more links|aur links (dhundo|dhoond)|more links|links dhundo)/i.test(m))
    return { type: 'find_links' };

  // deep dive / deep study / aur study karo
  if (/^(deep[- ]?dive|deep[- ]?study|aur (zyada|jyada|deep|aur) (study|research) karo?|aur study karo?|aur research karo?)/i.test(m))
    return { type: 'deep_study' };

  // add insight / add this
  const addInsight = m.match(/^(add (insight|this|fact|info|information):?)\s+(.+)/is);
  if (addInsight) return { type: 'add_insight', value: addInsight[3].trim() };

  // add tech / add skills
  const addTech = m.match(/^add (tech|skill|technology|stack):?\s+(.+)/i);
  if (addTech) return { type: 'add_tech', value: addTech[2].trim() };

  // add link
  const addLink = m.match(/^add link:?\s+(https?:\/\/\S+)/i);
  if (addLink) return { type: 'add_link', value: addLink[1].trim() };

  // edit bio
  const editBio = m.match(/^(edit|update|correct|change) bio:?\s+(.+)/is);
  if (editBio) return { type: 'edit_bio', value: editBio[2].trim() };

  // edit headline
  const editHL = m.match(/^(edit|update|correct|change) headline:?\s+(.+)/is);
  if (editHL) return { type: 'edit_headline', value: editHL[2].trim() };

  // edit location
  const editLoc = m.match(/^(edit|update|correct|change) location:?\s+(.+)/is);
  if (editLoc) return { type: 'edit_location', value: editLoc[2].trim() };

  // correct name
  const editName = m.match(/^(correct|fix|update|change) name:?\s+(.+)/is);
  if (editName) return { type: 'edit_name', value: editName[2].trim() };

  // correct this: field = value
  const correctThis = m.match(/^correct this:?\s+(\w+)\s*=\s*(.+)/is);
  if (correctThis) return { type: 'correct_field', field: correctThis[1].toLowerCase().trim(), value: correctThis[2].trim() };

  return null; // no command — normal chat
}

// ── Patch profile data from a chat command ────────────────
async function patchProfileFromChat(userId, profId, command) {
  const prof = await getProfile(userId, profId);
  if (!prof) throw new Error('Profile not found');
  const pd = prof.profileData || {};

  let patch = {};
  let reply = '';

  switch (command.type) {
    case 'clear_links': {
      patch = { profileData: { ...pd, discoveredLinks: [] } };
      reply = `✅ Profile ke saare Discovered Links clear/remove kar diye hain!`;
      break;
    }
    case 'clear_insights': {
      patch = { profileData: { ...pd, summary: [] } };
      reply = `✅ Profile ke saare Insights clear/remove kar diye hain!`;
      break;
    }
    case 'add_insight': {
      const existing = pd.summary || [];
      if (!existing.includes(command.value)) existing.push(command.value);
      patch = { profileData: { ...pd, summary: existing } };
      reply = `✅ Insight add ho gaya profile card me:\n"${command.value}"`;
      break;
    }
    case 'add_tech': {
      const existing = pd.tech || [];
      const newItems = command.value.split(/[,،]+/).map(t => t.trim()).filter(Boolean);
      const merged = [...new Set([...existing, ...newItems])];
      patch = { profileData: { ...pd, tech: merged } };
      reply = `✅ Tech stack update ho gaya: ${newItems.join(', ')} add kiya.`;
      break;
    }
    case 'add_link': {
      const existing = pd.links || [];
      if (!existing.includes(command.value)) existing.push(command.value);
      const discoveredLinks = pd.discoveredLinks || [];
      const alreadyInDiscovered = discoveredLinks.some(l => l.url === command.value);
      if (!alreadyInDiscovered) {
        discoveredLinks.unshift({ url: command.value, label: command.value, source: 'User Added', highValue: true });
      }
      patch = { profileData: { ...pd, links: existing, discoveredLinks } };
      reply = `✅ Link add ho gaya profile card me:\n${command.value}`;
      break;
    }
    case 'edit_bio': {
      patch = { profileData: { ...pd, bio: command.value } };
      reply = `✅ Bio update ho gaya:\n"${command.value}"`;
      break;
    }
    case 'edit_headline': {
      patch = { profileData: { ...pd, headline: command.value } };
      reply = `✅ Headline update ho gaya:\n"${command.value}"`;
      break;
    }
    case 'edit_location': {
      patch = { profileData: { ...pd, location: command.value } };
      reply = `✅ Location update ho gaya: ${command.value}`;
      break;
    }
    case 'edit_name': {
      const updatedPd = { ...pd };
      if (!updatedPd.headline || updatedPd.headline === 'Unknown' || updatedPd.headline === prof.name) {
        updatedPd.headline = command.value;
      }
      patch = { name: command.value, profileData: updatedPd };
      reply = `✅ Name fix ho gaya: "${command.value}"`;
      break;
    }
    case 'correct_field': {
      if (command.field === 'name') {
        const updatedPd = { ...pd };
        if (!updatedPd.headline || updatedPd.headline === 'Unknown' || updatedPd.headline === prof.name) {
          updatedPd.headline = command.value;
        }
        patch = { name: command.value, profileData: updatedPd };
      } else {
        patch = { profileData: { ...pd, [command.field]: command.value } };
      }
      reply = `✅ "${command.field}" correct ho gaya:\n"${command.value}"`;
      break;
    }
    default:
      reply = 'Command samajh nahi aaya — please phir se try karo.';
  }

  if (Object.keys(patch).length) {
    patch.updatedAt = Date.now();
    await coll(userId).doc(profId).set(patch, { merge: true });
  }

  return { reply, updatedProfile: await getProfile(userId, profId) };
}

// ── Find more links (fresh search + merge) ────────────────
async function findMoreLinks(userId, profId) {
  const prof = await getProfile(userId, profId);
  if (!prof) throw new Error('Profile not found');

  const pd = prof.profileData || {};
  const existingUrls = new Set([
    ...(pd.links || []),
    ...(pd.discoveredLinks || []).map(l => l.url),
  ]);

  const { isHighValueProfileUrl, isJunkUrl } = crawler;
  const newLinks = [];

  // Extract handle from primary link or githubHandle
  let handle = pd.githubHandle || '';
  if (!handle && prof.link) {
    const m = prof.link.match(/(?:linkedin\.com\/in\/|github\.com\/|twitter\.com\/|x\.com\/|instagram\.com\/)([A-Za-z0-9_.-]+)/i);
    if (m) handle = m[1];
  }

  // Targeted search queries
  const queries = [];
  if (handle) {
    queries.push(`"${handle}"`);
    queries.push(`"${prof.name}" "${handle}"`);
    queries.push(`"${handle}" portfolio OR github OR linkedin OR twitter OR blog`);
  } else {
    queries.push(`"${prof.name}" developer profile OR portfolio OR github`);
    queries.push(`"${prof.name}" site:linkedin.com OR site:github.com OR site:twitter.com`);
  }

  const searchResults = await Promise.allSettled(
    queries.map(q => withTimeout(web.searchWeb(q, { count: 5 }), 6000, `findLinks:${q}`))
  );

  for (const res of searchResults) {
    if (res.status !== 'fulfilled' || !res.value?.results) continue;
    for (const r of res.value.results) {
      if (!r.url || existingUrls.has(r.url) || isJunkUrl(r.url)) continue;

      const isHV = isHighValueProfileUrl(r.url);
      const lowerUrl = r.url.toLowerCase();
      const lowerTitle = (r.title || '').toLowerCase();
      const lowerHandle = handle ? handle.toLowerCase() : '';

      // Strict relevance check: must be a high-value profile URL OR contain the handle/name
      const isRelevant = isHV || (lowerHandle && (lowerUrl.includes(lowerHandle) || lowerTitle.includes(lowerHandle)));

      if (isRelevant) {
        existingUrls.add(r.url);
        newLinks.push({ url: r.url, label: r.title || r.url, source: 'Find More Search', highValue: isHV });
      }
    }
  }

  // Also try scraping top 2 new high-value links in parallel
  const toScrape = newLinks.filter(l => l.highValue).slice(0, 2);
  await Promise.allSettled(
    toScrape.map(async (item) => {
      try {
        const s = await withTimeout(crawler.scrapeURL(item.url, 4000), 5000, 'findMoreCrawl');
        if (s.links) {
          s.links.filter(l => isHighValueProfileUrl(l.url)).slice(0, 4).forEach(l => {
            if (!existingUrls.has(l.url) && !isJunkUrl(l.url)) {
              existingUrls.add(l.url);
              newLinks.push({ url: l.url, label: l.text || l.url, source: 'Find More Crawl', highValue: true });
            }
          });
        }
      } catch (e) { /* best effort */ }
    })
  );

  if (newLinks.length === 0) {
    return { reply: 'Bhai maine kafi dhundha — koi naye links nahi mile jo already profile me na ho. Koi specific link paste karo `add link: [url]` se!', updatedProfile: prof };
  }

  // Merge new links into discoveredLinks
  const merged = [...(pd.discoveredLinks || []), ...newLinks];
  await coll(userId).doc(profId).set({
    profileData: { ...pd, discoveredLinks: merged },
    updatedAt: Date.now(),
  }, { merge: true });

  const highV = newLinks.filter(l => l.highValue);
  const reply = `🔍 ${newLinks.length} naye links mile!\n\n${highV.length ? `**High-value links:**\n${highV.map(l => `• ${l.url}`).join('\n')}\n\n` : ''}Profile card me "Discovered Links" section me dekho.`;
  return { reply, updatedProfile: await getProfile(userId, profId) };
}

// ── Deep study on existing data ───────────────────────────
async function deepStudyProfile(userId, profId) {
  const prof = await getProfile(userId, profId);
  if (!prof) throw new Error('Profile not found');

  const pd = prof.profileData || {};
  const raw = [];
  const { isJunkUrl } = crawler;

  // Re-crawl existing primary + high-value links and run deep search in parallel
  const toCrawl = [
    ...(pd.links || []).map(u => ({ url: u, label: 'Primary Link' })),
    ...(pd.discoveredLinks || []).filter(l => l.highValue).slice(0, 3),
  ].slice(0, 5);

  const q = `${prof.name} ${pd.tech && pd.tech.length ? pd.tech.slice(0, 3).join(' ') : ''} projects work achievements`;

  const [crawlSettled, searchSettled] = await Promise.all([
    Promise.allSettled(
      toCrawl.map(async (item) => {
        const target = normalizeUrl(item.url || item);
        if (!target) return null;
        const s = await withTimeout(crawler.scrapeURL(target, 5000), 6000, 'deepStudyCrawl');
        return s.contentSnippet ? `[RE-CRAWL: ${target}]\nTitle: ${s.title}\nContent: ${s.contentSnippet.slice(0, 3000)}` : null;
      })
    ),
    withTimeout(web.searchWeb(q, { count: 5 }), 6000, 'deepStudySearch').catch(() => null),
  ]);

  for (const cRes of crawlSettled) {
    if (cRes.status === 'fulfilled' && cRes.value) raw.push(cRes.value);
  }
  if (searchSettled?.results?.length) {
    raw.push(`[DEEP SEARCH]\n${searchSettled.results.map(r => `- ${r.title}\n  ${r.snippet}`).join('\n')}`);
  }

  if (!raw.length) {
    return { reply: 'Deep study ke liye koi crawlable links nahi mile. Pehle kuch links add karo `add link: [url]` se!', updatedProfile: prof };
  }

  // LLM — extract additional insights from fresh data
  const context = buildProfileContext(prof);
  let newInsights = [];
  try {
    const res = await withTimeout(
      callLLM({
        role: 'review',
        messages: [
          { role: 'system', content: 'You are a deep intelligence analyst. Given existing profile data and newly scraped content, extract NEW insights not already in the profile. Return JSON array of insight strings only.' },
          { role: 'user', content: `EXISTING PROFILE:\n${context}\n\nNEW SCRAPED DATA:\n${raw.join('\n\n').slice(0, 12000)}\n\nReturn JSON array of 3-6 NEW specific insights (things not already covered). Each insight should be a complete sentence.` },
        ],
        temperature: 0.3,
        max_tokens: 800,
      }),
      15000,
      'deepStudyLLM',
    );
    newInsights = JSON.parse(res.text.replace(/```json|```/g, '').trim());
    if (!Array.isArray(newInsights)) newInsights = [];
  } catch (e) { newInsights = []; }

  // Merge new insights with existing
  const existingInsights = pd.summary || [];
  const merged = [...new Set([...existingInsights, ...newInsights])];

  await coll(userId).doc(profId).set({
    profileData: { ...pd, summary: merged, lastResearchAt: Date.now() },
    updatedAt: Date.now(),
  }, { merge: true });

  const reply = newInsights.length
    ? `🧠 Deep study complete! **${newInsights.length} naye insights** mile:\n\n${newInsights.map(i => `• ${i}`).join('\n')}`
    : '🧠 Deep study kiya — sab existing data already covered tha. Koi genuinely naya nahi mila. Aur specific angle chahiye toh bolo!';

  return { reply, updatedProfile: await getProfile(userId, profId) };
}

async function chatSend(userId, profId, message) {
  const prof = await getProfile(userId, profId);
  if (!prof) throw new Error('Profile not found');

  // ── Command Detection ────────────────────────────────────
  const command = detectChatCommand(message);

  if (command) {
    // Await deep_study / re_research inside request so serverless hosts (Vercel) complete them cleanly
    if (command.type === 'find_links') {
      const result = await findMoreLinks(userId, profId);
      const sid = await ensureChatSession(userId, prof);
      await memory.addMessage(userId, sid, 'user', message);
      await memory.addMessage(userId, sid, 'assistant', result.reply);
      return { reply: result.reply, action: 'data_updated', updatedProfile: result.updatedProfile };
    }

    if (command.type === 'deep_study') {
      const sid = await ensureChatSession(userId, prof);
      await memory.addMessage(userId, sid, 'user', message);
      const result = await deepStudyProfile(userId, profId);
      await memory.addMessage(userId, sid, 'assistant', result.reply);
      return { reply: result.reply, action: 'data_updated', updatedProfile: result.updatedProfile };
    }

    if (command.type === 're_research') {
      const sid = await ensureChatSession(userId, prof);
      await memory.addMessage(userId, sid, 'user', message);
      const updated = await researchProfile(userId, profId);
      const reply = '✅ Re-research complete! Profile card refresh kar di gayi hai.';
      await memory.addMessage(userId, sid, 'assistant', reply);
      return { reply, action: 'data_updated', updatedProfile: updated };
    }

    // Synchronous data patch commands
    const patchTypes = ['clear_links','clear_insights','add_insight','add_tech','add_link','edit_bio','edit_headline','edit_location','edit_name','correct_field'];
    if (patchTypes.includes(command.type)) {
      const result = await patchProfileFromChat(userId, profId, command);
      const sid = await ensureChatSession(userId, prof);
      await memory.addMessage(userId, sid, 'user', message);
      await memory.addMessage(userId, sid, 'assistant', result.reply);
      return { reply: result.reply, action: 'data_updated', updatedProfile: result.updatedProfile };
    }
  }

  // ── Normal conversational chat ───────────────────────────
  const sid = await ensureChatSession(userId, prof);
  await memory.addMessage(userId, sid, 'user', message);
  const recent = await memory.getRecentMessages(userId, sid, 20);
  const context = buildProfileContext(prof);

  const systemPrompt = `You are Bob inside Master Nikhil's STALKING WORKSPACE for "${prof.name}".
This chat is STRICTLY about this person/profile only. Help analyze their work, find opportunities, prepare outreach, or figure out how to approach/collaborate.
Never bring up vault, hackathons, or other chats.

PROFILE KNOWLEDGE:
${context}

COMMANDS USER CAN USE (mention these when relevant):
- "clear links" or "remove links" → removes all junk discovered links from profile card
- "clear insights" → removes all insights from profile card
- "re-research" → re-runs full clean deep research on this person
- "add insight: [text]" → adds to profile card insights
- "add tech: [skill1, skill2]" → adds to tech stack
- "add link: [url]" → adds a link to profile
- "edit bio: [text]" → updates bio
- "edit headline: [text]" → updates headline
- "edit location: [place]" → updates location
- "correct name: [name]" → fixes the name
- "find more links" → Bob searches for more links
- "deep dive" → Bob does deeper research on this person

IMPORTANT: NEVER claim you have removed or modified links or profile data unless you used an actual command. If user wants to remove bad/junk links, tell them to type "clear links" or "re-research"!
Be sharp, specific, and honest about what is known vs guessed. Use Hinglish when natural.`;

  const { text, model } = await callLLM({
    role: 'chat',
    messages: [
      { role: 'system', content: systemPrompt },
      ...recent.filter(m => m.role === 'user' || m.role === 'assistant').map(m => ({ role: m.role, content: m.content })),
    ],
  });
  await memory.addMessage(userId, sid, 'assistant', text);
  return { reply: text, model, sessionId: sid, action: 'chat' };
}

async function chatList(userId, profId) {
  const prof = await getProfile(userId, profId);
  if (!prof) throw new Error('Profile not found');
  if (!prof.chatSessionId) return [];
  return memory.getRecentMessages(userId, prof.chatSessionId, 100);
}

module.exports = {
  createProfile, getProfile, listProfiles, updateProfile, deleteProfile,
  researchProfile, chatSend, chatList, ensureChatSession,
};
