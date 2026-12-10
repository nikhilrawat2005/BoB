<div align="center">

# 🤖 BOB, 🏗️ BOB THE BUILDER & ⚡ AUTOMATE HQ
### Autonomous Personal AI Companion, Engineering Suite & YouTube Shorts Studio

**One Node.js backend. Three specialized HQs. Zero compromise.**  
Personal Companion • Memory Hub • File Vault • AI Resume/ATS Engine • CTO Architect • Reel Knowledge Web • Playwright Website Tester • SEO & Keyword Engine • `/brag` Launch Video Studio • YouTube Automate Shorts Clipper

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](package.json)
[![Express](https://img.shields.io/badge/Express-4.19-000000?logo=express&logoColor=white)](src/server.js)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)](src/config/firebase.js)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Storage-3ECF8E?logo=supabase&logoColor=black)](src/config/supabase.js)
[![Cloudinary](https://img.shields.io/badge/Cloudinary-Media%20%26%20File%20Vault-3448C5?logo=cloudinary&logoColor=white)](src/config/cloudinary.js)
[![OpenRouter](https://img.shields.io/badge/OpenRouter-Dual--Queue%20Key%20Bags-8A2BE2)](src/services/llmService.js)
[![Gemini](https://img.shields.io/badge/Google%20Gemini-Burst%20Pool-4285F4?logo=google&logoColor=white)](src/services/geminiPoolService.js)
[![Playwright](https://img.shields.io/badge/Playwright-Autonomous%20QA-2EAD33?logo=playwright&logoColor=white)](src/worker/testerCore.js)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel%20%2B%20GitHub%20Actions%20%2B%20Render-black?logo=vercel&logoColor=white)](vercel.json)
[![License](https://img.shields.io/badge/License-ISC-lightgrey)](package.json)

</div>

---

> **Bob** is a **single-owner personal AI, engineering, and content automation system** — built for one master user, not as a generic SaaS template. The app uses a **Dual-Brain architecture** with a topbar persona switcher (`🧑 Bob` ⇄ `🏗️ Builder`), isolated Firestore collections, dedicated OpenRouter key bags, and three specialized command dashboards: **Bob HQ**, **Builder HQ**, and **Automate HQ**.

---

## ⚡ Engineering & Resume Highlights (TL;DR)

- **Core Stack**: `Node.js`, `Express`, `Firebase (Auth + Firestore)`, `Supabase (Postgres + Storage)`, `Cloudinary`, `Playwright`, `@axe-core/playwright`, `OpenRouter LLM`, `Google Gemini`, `PDFKit`, `Cheerio`, `yt-dlp`, `FFmpeg`, `Hyperframes`, `GitHub Actions`, `Docker`, `Vercel`
- **Dual-Brain AI Orchestration & 3-Block Key Bags**: Isolated **Bob** and **Bob the Builder** personas backed by dual-queue OpenRouter bags (`Bob` + `Builder`, Queue A Active ⇄ Queue B Cooldown) and a 30-key **Gemini Burst Pool** with capability-aware model routing (`resolveModel()`), 5-pillar Memory Hub, and SHA-256 deduplicated Cloudinary File Vault.
- **Automate HQ — YouTube Trending Clipper & Shorts Uploader**: Daily multi-niche trending discovery + manual URL clipping rendered on 16 GB GitHub Actions runners (`yt-dlp` 4K/1440p capture + Vision AI facecam split-screen framing + Roman Hinglish ASS karaoke subtitles + `libx264` CRF 16 `bt709` encoding), uploaded to Supabase (`clips` bucket) and published via YouTube OAuth 2.0 with automated audience-response audits that optimize niche weights.
- **Launch Video (`/brag`) Studio**: Hyperframes-based automated launch video generator (`runBragJob.js`) with AI Director Brief refiner (`/api/brag/master-prompt`), Supabase `brag_jobs` / `brag-videos` persistence, and Cloudinary fallback.
- **Autonomous Playwright Website QA Tester**: 6-phase real Chromium audit pipeline running on 16 GB GitHub Actions runners (with stateless Render Docker fallback), combining `mail.tm` OTP/credential auth, desktop & mobile WebP capture, `@axe-core/playwright` WCAG 2.1 AA audits, dead-button/form-fuzzing forensics, Vision AI triage, and on-demand PDF bug reports.
- **Reel Knowledge Web (Zero-Retained-Media Mind Map)**: Ephemeral `yt-dlp` + `ffmpeg` Instagram Reel ingestion (including `/share/` & `instagr.am` links) with 7-stage per-work key routing (`reelKeyRouter`), Audio STT + Frame Vision OCR, GitHub/website enrichment, and incremental Obsidian-style Firestore Knowledge Graph Q&A.
- **1-Page ATS Resume Builder & Cap-Free SEO Engine**: Multi-source GitHub + OCR credential ingestion with Google X-Y-Z bullet synthesis, strict 1-page PDFKit layout, and deterministic self-healing audit alongside a parallel BFS SEO crawler, Google Ads/GSC keyword tracker, and safe Self-Edit engine.

---

## 🧭 Command Centers Overview: Bob HQ vs. Builder HQ vs. Automate HQ

| Dimension | 🤖 **Bob HQ** (Personal Companion) | 🏗️ **Builder HQ** (CTO, QA & SEO Suite) | ⚡ **Automate HQ** (YouTube & Video Studio) |
|---|---|---|---|
| **Role & Focus** | Daily companion: memory, resumes, hackathons, developer radar, files, routines, live data, research, self-edits | Senior technical co-founder, codebase generator, autonomous browser QA tester, Reel mind map, SEO & keyword engine | Automated YouTube Shorts pipeline: trending discovery, 4K split-screen editing, Hinglish karaoke captions, OAuth upload & performance audits |
| **Modules** | Resume Audit & Builder, Keys Limit, Hackathons, Developer Radar, Routines, Memory, Files, Hackathon Radar | Reel Knowledge Web, Autonomous AI Website Tester, SEO & Keyword Diagnostics, `/brag` Launch Video Studio (+ Builder Chat & `.zip` Workspace) | YouTube Automate System (OAuth Connect, Niche Weights, Daily Batch Trigger, Manual Clip Job, Public Response Audit) |
| **Storage & State** | Firestore (`sessions`, `facts`, `hackathons`, `stalking`, `routines`, `files`, `resume_profile`) + Cloudinary | Firestore (`builderSessions`, `builderProjects`, `reel*`, `websiteTests`, `seoSites`) + Supabase `brag_jobs` (`brag-videos`) | Firestore (`clipJobs`, `clipSettings`, `integrations/youtube`) + Supabase `clip_jobs` (`clips` bucket) |
| **OpenRouter Key Bag** | **Bob Key Bag** (`BOB_API_KEY` + first half of `OPENROUTER_API_KEY1..99`) | **Builder Key Bag** (`BUILDER_API_KEY*` + second half of `OPENROUTER_API_KEY1..99`) | Research & Vision lanes (`clipService` planner + `detectFacecamLayoutWithVision`) |
| **Cross-Brain Bridge** | Delegates planning tasks to Builder via `POST /api/builder/delegate` | Reads Bob's profile (`buildBobProfile`) and queries Bob via ````bobquery ...```` | Consumes Bob's LLM/Vision pools & GitHub 16 GB worker webhooks |

---

## 🤖 Part 1: Bob — Personal Engineering Companion

All personal productivity, career, research, and daily assistant modules live under **Bob** and **Bob HQ**.

### 1. 💬 Multimodal Chat, Live Data & Tool Orchestration
- **Routes**: `/api/chat`, `/api/sessions`
- **Smart Intent & Context Injection**:
  - **Live Data (`weatherService`, `newsService`, `stocksService`)**: Automatically detects weather, news, and NSE/BSE market queries and injects live Open-Meteo, RSS headline, and Yahoo Finance numbers so Bob answers from real-time data.
  - **Link & Media Intelligence (`crawlerService`, `mediaDetector`, `youtubeService`, `instagramService`)**: Scrapes shared URLs (SSRF-safe, with optional framework/styling/library architecture inspection) and extracts YouTube transcripts/metadata and Instagram media context.
  - **Multimodal & Multi-File**: Supports images, audio, video, PDFs, Office files, code files, clipboard image paste, and re-attaching files directly from the File Vault without re-uploading.
  - **Binary Document Creation (`filespec`)**: Detects `.xlsx`, `.docx`, `.pdf`, and `.pptx` generation requests and produces real downloadable Office/PDF files via `documentGenerator`.
  - **UX Features**: Proactive greeting (`GET /api/chat/proactive-greeting`), Hinglish voice TTS toggle, session rename/delete, and smart model selector (`Auto (Smart)` + capability-aware `resolveModel()`).

### 2. 📄 Autonomous Resume Builder & ATS Engine
- **Routes**: `/api/resume` (`resumeBuilderService`, `resumeIngestionService`, `resumeSelectionEngine`, `resumeAuditEngine`, `resumePdfCompiler`, `resumeMemoryService`, `resumeStoreService`, `developerPlatformsService`)
- **Multi-Source Evidence Ingestion**:
  - Syncs owned GitHub repositories (`POST /api/resume/github/sync`, `/sync/github`, `/github/repo-toggle`, `/github/reset`) with README and stack inspection.
  - Processes uploaded credentials, marksheets, and certificates (`POST /api/resume/document/upload`, `/upload/documents`) and stores persistent smart links (`POST/DELETE /api/resume/links`) and developer platform stats (LeetCode, Codeforces, HackerRank, DEV.to).
- **Selection, Google X-Y-Z Bullets & 1-Page PDFKit Compiler**:
  - Selects top non-overlapping projects across technical domains, generates quantified **Google X-Y-Z** bullets with unique starting action verbs, and compiles a **strict 1-page single-column ATS PDF** with hanging-indent bullets and clickable URI annotations.
- **Optional First-Priority Directives & Job Goal Tailoring**:
  - **Project & Freelancing Placement**: Pin specific repos to **Key Projects**, promote selected repos or custom client work directly into **Freelancing / Experience** (`POST /api/resume/github/repo-placement`), or supply free-text directives (`POST /api/resume/preferences` — `customInstructions`).
  - **Job Goal / Hiring Itinerary**: Optionally provide a target role, JD, or interview itinerary (`jobGoal`) — treated as **1st priority** to boost matching repos, reorder skills, tailor summary & X-Y-Z bullets, and check JD keyword alignment during audits.
- **Audit & Self-Healing**:
  - Upload a resume PDF/DOCX (`POST /api/resume/audit`) or audit raw text (`POST /api/resume/audit-text`) against institutional & ATS rules, build end-to-end (`POST /api/resume/build`), view build history (`GET /api/resume/history`), and download the compiled PDF (`GET /api/resume/download-generated`, `POST /api/resume/download-pdf-direct`).

### 3. 🧠 Bob's Memory Hub
- **Routes**: `/api/memory` (`memoryService`, `memoryManager`, `behaviorEngine`, `proactiveAdvisor`)
- **5 Domain-Isolated Memory Cards**:
  1. 🎯 **Habits & Preferences** (`habits`) — working style, tone, coding preferences, active goals
  2. 🧠 **Main Memory** (`main`) — core profile facts, life context, background
  3. 🏆 **Hackathons** (`hackathons`) — hackathon rules, tracks, learnings
  4. 🕵️ **Developer Radar** (`stalker`) — insights gathered from tracked developer profiles
  5. 🛠️ **Builder** (`builder`) — engineering preferences and technical notes
- **Document Editor & Rolling Summarization**:
  - Full-page bulk line editor, global & per-card search, category reassignment, consolidation (`POST /api/memory/consolidate`), weekly session summarization (`POST /api/memory/summarize-weekly`), and monthly/yearly memory archives (`GET /api/memory/months`, downloadable `.txt`/exports).

### 4. 📁 File Vault & Storage
- **Routes**: `/api/files` (`fileService`, `documentReaderService`, `documentGenerator`)
- **Cloudinary Storage + SHA-256 Deduplication**: Prevents duplicate uploads by hashing payloads; Firestore holds metadata and pointers while Cloudinary stores binaries.
- **Text Extraction & Binary Generation**: Extracts readable text from `.pdf` (`pdf-parse`), `.docx` (`mammoth`), `.xlsx` (`exceljs`), and source code files; generates real `.xlsx`, `.docx`, `.pdf`, and `.pptx` files via `POST /api/files/generate`.

### 5. 🏆 Hackathon Workspace & ⚡ Hackathon Radar
- **Hackathon Workspace (`/api/hackathons`, `hackathonService`)**:
  - **3-Column UI**: Tracked hackathons list (live countdown badges, `Participate` & `Track` toggles, smart sorting for Live / Upcoming / Past) + isolated per-hackathon AI chat + right-side Knowledge Panel (summary, dates, prizes, rules, links).
  - Supports paste-to-parse announcements (`POST /api/hackathons/parse`), URL scraping (`POST /api/hackathons/:id/scrape`), and text-to-knowledge extraction.
- **Hackathon Radar (`/api/live`, `hackathonDiscoveryService`)**:
  - Discovers new hackathons across Devpost, Unstop, and Devfolio on a 4-day cycle; supports manual runs, save-to-tracker, dismiss, pause/resume toggle, and live pulse (`GET /api/live/pulse`).
  - **Daily Briefing (`POST /api/live/briefing`)**: Cron-triggered morning briefing (`.github/workflows/briefing.yml` at 08:30 IST).

### 6. 🕵️ Developer Radar (Stalker Intelligence)
- **Routes**: `/api/stalking` (`stalkingService`, `crawlerService`)
- Deeply crawls GitHub, LinkedIn, X, Instagram, and portfolio URLs; extracts JSON-LD, headlines, bios, and detected tech stacks; provides an isolated Q&A chat per tracked profile.

### 7. ⏰ Routines, Scheduler & Proactive Notifications
- **Routines (`/api/routines`, `routineService`)**: Self-prompt recurring engine with configurable `intervalHours`, workspace scope, manual trigger (`POST /api/routines/:id/run`), and cron pump (`POST /api/routines/pump`).
- **Scheduler (`/api/scheduler`, `schedulerService`)**: One-time/recurring reminders and hourly cron tick (`POST /api/scheduler/tick` driven by `.github/workflows/tick.yml`) feeding proactive notifications.

### 8. 🔬 Deep Research & 🔧 Safe Self-Edit Engine
- **Research (`/api/research`)**: Crawl & LLM-analyze any URL (`POST /api/research/crawl`), generate structured study notes (`POST /api/research/study-notes`), and inspect GitHub repos (`POST /api/research/github`).
- **Self-Edit Engine (`/api/self-edit`, `selfEditService`)**:
  - Allows Bob to propose, review, approve/reject, and apply small diffs to its own codebase (`AUTO` vs `MANUAL` vs `BLOCKED`).
  - Protected by route-level `ALLOWED_PATH_PREFIXES` (`src/routes/`, `src/services/`, `src/middleware/`, `public/`), `BLOCKED_FILES` (`.env*`, `auth.js`, `llmService.js`, `package*.json`, `.github/`, `src/config/`), `SELF_EDIT_MAX_DIFF_CHARS` cap, syntax/boot checks, and automatic rollback on failure.

---

## 🏗️ Part 2: Bob the Builder — CTO, Architect & Autonomous Engineering Suite

Switching to **🏗️ Builder** activates an isolated persona, dedicated key bag, project workspace, and specialized autonomous engineering suites inside **Builder HQ**.

### 1. 🛠️ Builder Chat, 2-Phase CTO Workflow & Project Exporter
- **Routes**: `/api/builder` (`builderService`, `builderKnowledgeService`, `builderTaskService`, `repoService`)
- **Engineering Brain (`builderKnowledgeService`)**:
  - Resolves project taxonomy (`saas-product`, `commerce`, `service-business`, `local-service`, `lifestyle-brand`, `content-learning`, `showcase`, `community-cause`) and guides architecture, color palettes, typography, and stack choices.
- **Strict 2-Phase Workflow**:
  1. **Phase 1 — Architectural Consultation (Default)**: Refuses to blindly dump code. Proposes HEX palettes, typography, stack trade-offs, DB schemas, edge cases, and clarifying questions while persisting key decisions via `📌 NOTE / 📌 DECISION` markers.
  2. **Phase 2 — Full Codebase Generation (Explicit Trigger Only)**: When commanded (`"code banao"`, `"start building"`, `"generate files"`, `"prompt pack do"`), outputs complete runnable files in ````<lang> filename=<path>```` blocks.
- **Auto Pack Extraction & 1-Click ZIP Export**:
  - `extractPackFiles()` automatically parses generated file blocks, saves the virtual project in `builderProjects`, and serves a downloadable archive via `GET /api/builder/projects/:id/zip`.
- **GitHub Repo Self-Read (`repoService`)**:
  - Automatically detects GitHub URLs (or `"bob ki repo"`) in chat, reads the repo tree & key source files (supports private repos with `GITHUB_TOKEN`), and delivers architecture summaries, concrete code gaps, and improvement roadmaps.
- **Autonomous Background Research Tasks (`/api/builder/tasks`, `/tasks/pump`)**:
  - `detectTaskIntent()` queues multi-step GitHub search → top-repo analysis → final report jobs progressed every 5 minutes by `.github/workflows/task-pump.yml`.
- **Cross-Brain Collaboration**:
  - Reads Bob's personal memory snapshot and can live-query Bob via ````bobquery ...````; Bob can also delegate tasks directly to Builder via `POST /api/builder/delegate`.

### 2. 🕸️ Reel Knowledge Web ("Obsidian Mind Map")
- **Routes**: `/api/reel-web` (`reelWebService`, `reelGraphService`, `reelEnrichmentService`, `reelKeyRouter`)
- **Worker**: `.github/workflows/reel-ingest.yml` → `src/worker/runReelIngest.js`
- **How It Works**:
  1. **Smart URL Resolution**: Accepts Instagram `/reel/`, `/reels/`, `/p/`, `/tv/`, plus Android `/share/` and `instagr.am` redirect links (resolved to canonical shortcodes before dispatch).
  2. **Zero-Retained-Media Ephemeral Ingestion**: Dispatches a sequential GitHub Actions worker (`yt-dlp` + `ffmpeg` + optional Playwright/cookies fallback) that extracts compressed mono audio and deduplicated keyframes in a temp folder, streams chunks to `/api/reel-web/webhook` for Audio STT + Frame Vision OCR, and deletes all downloaded media in a `finally` block.
  3. **Graceful Fallbacks**: Supports Layer-4 RAM-only `.mp4` upload (`POST /api/reel-web/upload-fallback`, max 4.5 MB, never written to disk/Cloudinary) and metadata-only fallback (`POST /api/reel-web/jobs/:jobId/metadata-fallback`).
  4. **7-Stage Per-Work Key Routing (`reelKeyRouter`)**: Assigns dedicated OpenRouter Builder key slots (1–7) and Gemini key slots (1–7) across `transcribe`, `frames`, `extract`, `enrich`, `plan`, `merge`, and `chat` with automatic cross-pool failover (`GET /api/reel-web/keys`).
  5. **External Resource Enrichment & Topic Graph**: Resolves mentioned GitHub repos (`repoService`), websites (`crawlerService`), and unlinked tools (`webSearchService`), then incrementally merges entities and typed edges (`part_of`, `uses`, `integrates_with`, `alternative_to`, `builds_on`, `related_to`) into an interactive Mind Map.
  6. **Interactive Exploration & Q&A**: Inspect/edit nodes, save personal implementation notes, reprocess saved sources (`POST /api/reel-web/sources/:sourceId/reprocess`), quiz/ask a single node (`POST /api/reel-web/nodes/:nodeId/ask`), or query across the entire graph (`POST /api/reel-web/ask-all`).

### 3. 🧪 Autonomous AI Website Tester
- **Routes**: `/api/website-tester` (`websiteTesterService`)
- **Workers**: `.github/workflows/website-tester.yml` → `src/worker/runTesterJob.js` + `testerCore.js` (default 16 GB RAM / 4 vCPU GitHub Actions runner), with stateless Docker/Render fallback (`Dockerfile.render`, `render.yaml`, `testerWorkerServer.js`).
- **6-Phase Autonomous QA Pipeline**:
  - **Phase 0 (Transient Auth)**: Supports pre-crawl credential login, cookie/`localStorage` session injection, or `mail.tm` OTP auto-signup (credentials held transiently in memory only until pulled by the worker).
  - **Phase 1 (Browser Boot & Route Discovery)**: Headless Playwright Chromium boots, authenticates, and maps reachable routes.
  - **Phase 2 (Purpose & Journey Inference)**: LLM infers site purpose, user journeys, and dashboard capabilities to prioritize Tier-1 deep vs. Tier-2 sweep targets.
  - **Phase 3 (Desktop & Mobile Exploration)**: Captures compressed WebP screenshots (uploaded to Cloudinary), runs `@axe-core/playwright` WCAG 2.1 AA accessibility audits, detects click-verified dead buttons, fuzzes forms, and flags silent HTTP-200 API errors / stack-trace leaks.
  - **Phase 4 (4-Lane Parallel Vision & Forensics Triage)**: Analyzes screenshots with OpenRouter Vision AI alongside DOM, accessibility, and backend network telemetry.
  - **Phase 5 (Deep Synthesis & Claim Verification)**: Runs on `STRONG_MODEL` to verify live homepage claims against actual runtime behavior and eliminate false positives.
  - **Phase 6 (Evidence-Based PDF Bug Report)**: Generates and streams a structured PDF audit report (`GET /api/website-tester/:id/pdf`) with rerun support (`POST /api/website-tester/:id/rerun`).

### 4. 🔍 SEO Diagnostics & Keyword Research Engine
- **Routes**: `/api/seo`, `/api/keywords` (`seoService`, `keywordResearchService`)
- **Cap-Free SEO Audit (`seoService`)**:
  - Sitemap-seeded parallel BFS crawl up to wall-clock deadline (`parsePage` via Cheerio: title, meta description, canonical, robots, viewport, H1, word count, duplicate/thin/orphan detection).
  - **Honest Blocked-Site Handling**: Non-200 homepages record `siteAccessible: false` with zero fabricated scores and no hallucinated CWV metrics.
  - **4-Pillar 100-Scale Scoring**: `technical`, `onpage`, `content`, and `links` + mobile PageSpeed & broken-link checks.
  - **Parallel Multi-Key Diagnostics & Outputs**: Parallel Gemini/OpenRouter issue diagnostics, 3-panelist Action Plan (`POST /api/seo/:id/actionplan`), Fix Plan (`GET /api/seo/:id/fixplan`), self-contained HTML Report (`GET /api/seo/:id/report`), isolated per-site SEO chat, and scheduled re-audit pump (`POST /api/seo/pump`).
- **Keyword Research Layer (`/api/keywords`, `keywordResearchService`)**:
  - **Ideas & Expansion**: Seed extraction + modifier/niche expansion; uses **Google Ads Keyword Planner** (volume, CPC, competition) when configured, or degrades gracefully to clearly labeled deterministic estimates.
  - **Live Rank Tracking**: Integrates **Google Search Console** (OAuth refresh token or Firebase service-account token exchange + `POST /api/keywords/:siteId/verify-gsc`) and **SerpAPI** fallback, plus daily cron refreshes (`POST /api/keywords/refresh-all` via `.github/workflows/keyword-rankings.yml`).
  - **Competitor & Gap Insights**: Discovers competitors via `BRAVE_API_KEY` + scraping (`POST /api/keywords/:siteId/competitors`) and runs strategic brainstorm/gap insights on `SEO_STRONG_MODEL` (`STRONG` lane).

### 5. 🎬 Launch Video (`/brag`) Studio
- **Routes**: `/api/brag` (`bragService`)
- **Worker**: `.github/workflows/brag-video.yml` → `src/worker/runBragJob.js`
- **Storage & Persistence**: `supabase/brag_schema.sql` (`brag_jobs` table + public `brag-videos` bucket), with Firestore + Cloudinary fallback when Supabase is unset.
- **Capabilities**:
  - Converts rough descriptions or live URLs into structured Director Briefs (`POST /api/brag/master-prompt`).
  - Renders 15–60s launch videos via Hyperframes + headless Chromium + FFmpeg on 16 GB GitHub Actions runners (or optional Render orchestrator) in `landscape`, `vertical`, or `square` formats.

---

## ⚡ Part 3: Automate HQ — YouTube Trending Clipper & Shorts Studio

Switching to **⚡ Automate HQ** opens the **YouTube Automate System** for automated daily viral Shorts creation, rendering, publishing, and audience-response optimization.

### 1. 📺 YouTube OAuth 2.0 & Compliance Pages
- **Routes**: `GET /api/clips/youtube/auth`, `GET /api/clips/youtube/callback`, `GET /api/clips/youtube/status`, `POST /api/clips/youtube/disconnect` (`youtubeUploadService.js`)
- **Legal & OAuth Consent Pages**: Public `GET /privacy` ([`public/privacy.html`](public/privacy.html)) and `GET /terms` ([`public/terms.html`](public/terms.html)) served directly by Express.
- Connects the user's YouTube channel with `youtube.upload`, `youtube.readonly`, and `yt-analytics.readonly` scopes, persists encrypted/access-managed tokens in Firestore, and auto-refreshes tokens on upload/audit.

### 2. 🔥 Daily Trending Discovery & AI Highlight Planner
- **Routes**: `POST /api/clips/daily-run`, `POST /api/clips/cron-daily`, `POST /api/clips`, `GET /api/clips/settings`, `POST /api/clips/settings`
- **Trending Discovery (`youtubeTrendingService.js`)**:
  - Discovers 5–8 clip-worthy trending videos daily across 5 configurable niches (`tech_ai`, `podcasts_business`, `finance_money`, `motivation_mindset`, `trending_culture`) using `YOUTUBE_API_KEY` (with resilient HTML search fallback when unset), deduplicates recently clipped video IDs, and ranks candidates with LLM.
  - Triggered automatically every day at `04:00 UTC` (09:30 IST) via `.github/workflows/daily-clipper.yml` (`POST /api/clips/cron-daily`).
- **AI Segment & Hinglish Karaoke Subtitle Engine (`clipService.js`)**:
  - Normalizes YouTube VTT rolling captions (`parseVttToSegments` + `normalizeTranscriptSegments`) with strict non-overlapping timestamps.
  - Selects a continuous 32–54s mid-video highlight (avoiding early intros), crafts a punchy Shorts title, top hook banner, caption, hashtags, and performs a 1-to-1 transliteration pass to generate crisp **Roman-script Hinglish / English** karaoke subtitle chunks.

### 3. 🎥 4K Split-Screen Vertical Renderer (`runClipJob.js`)
- **Worker**: `.github/workflows/youtube-clipper.yml` → `src/worker/runClipJob.js` (16 GB GitHub Actions runner with FFmpeg, `fonts-dejavu-core`, and `yt-dlp`).
- **5-Phase Rendering & Publishing Pipeline**:
  1. **Phase 1 (Metadata & Captions)**: Fetches title and VTT subtitles (`hi,en,hi.*,en.*`) via `yt-dlp`.
  2. **Phase 2 (AI Segment Plan)**: Calls `/api/clips/webhook` (`plan_segment`) to select the highlight window, hook, hashtags, and synced Hinglish lines.
  3. **Phase 3 (4K / 1440p Section Download)**: Downloads only the target slice via `yt-dlp --download-sections --force-keyframes-at-cuts` with `bestvideo[height<=2160]+bestaudio/...` into `raw.mkv` — preserving 4K (`3840x2160`) / 1440p VP9/AV1 bitrate and crisp webcam resolution.
  4. **Phase 4 (Vision Facecam Split-Screen & Broadcast Encoding)**:
     - Extracts a probe frame and calls `detect_layout` (`detectFacecamLayoutWithVision`) to detect creator webcam bounding boxes.
     - **Split-Screen Mode** (when webcam is detected): Gold-bordered top creator facecam (`688x404`, adaptive `hqdn3d` denoise + `lanczos+accurate_rnd+full_chroma_int` + luma-only `unsharp`), cyan-bordered bottom gameplay (`1008x810`, clamped with a `3%` gap away from the webcam box so no webcam sliver enters gameplay), atmospheric blurred ambient background (`gblur=sigma=28`, soft `vignette=PI/6`), top niche badge + bold hook banner, close-to-screen ASS karaoke subtitles (`MarginV=445`), and an animated bottom progress bar.
     - **Single-Frame Mode** (podcasts/interviews/vertical sources): Centered cyan-bordered dynamic crop (`996x780` landscape or `996x1240` vertical) with subtle pan, blurred ambient backdrop, and Shorts-safe karaoke captions.
     - **Broadcast H.264 + Audio Polish**: Encodes `1080x1920` MP4 at source frame rate (up to 60 fps) using `libx264 -preset medium -crf 16 -maxrate 11M -bufsize 22M -aq-mode 3 -bf 3` with explicit `bt709` color tags (staying cleanly under Supabase's 100 MiB bucket limit) and `loudnorm=I=-14:TP=-1.5:LRA=11` stereo 48 kHz AAC audio.
  5. **Phase 5 (Storage & Resumable YouTube Upload)**: Uploads MP4 + poster JPEG to Supabase `clips` bucket (`supabase/clips_schema.sql`, with Cloudinary fallback) and publishes to the connected YouTube channel via `upload_youtube` (`private` / `unlisted` / `public`).

### 4. 📊 Public Response Audit & Auto-Niche Optimization
- **Routes**: `POST /api/clips/audit` (`youtubeAuditService.js`)
- Pulls live views, likes, comments, and top audience comments for uploaded Shorts, computes engagement-weighted scores, runs an AI audience-response summary, and automatically shifts `nicheWeights` toward winning niches after the exploration period.

---

## 🔑 3-Block Key Bag & Smart Model Routing

Managed in `src/services/llmService.js` and `src/services/geminiPoolService.js`, inspected via `GET /api/keys`:

1. **Block 1 — Bob Key Bag**: `BOB_API_KEY` + first half of `OPENROUTER_API_KEY1..99` (`Queue A: Active` ⇄ `Queue B: Cooldown/Rest`, persisted to Firestore `keyStates`).
2. **Block 2 — Builder Key Bag**: `BUILDER_API_KEY` / `BUILDER_API_KEY1..99` + second half of `OPENROUTER_API_KEY1..99` (isolated from Bob so heavy Builder/Reel/SEO/Clip workloads never starve Bob chat).
3. **Block 3 — Gemini Burst Bag**: Up to 30 `GEMINI_API_KEY1..30` keys (plus optional `geminikeys.txt`) with per-key rate-limit tracking, daily quota reset, parallel dispatch (`runParallelGemini`), and OpenRouter fallback.
- **Capability-Aware `resolveModel()`**: Checks `MODEL_CAPS` (vision support, context window up to 1M, cost tier) and `DEAD_MODELS` so attaching images to a text-only hint or exceeding context automatically shifts to a capable live slug.
- **Health & Inspection**: `GET /api/keys` (masked health), `GET /api/keys/verify-models`, `GET /api/keys/route-preview`, `POST /api/keys/reset`.

---

## 🏛️ Architecture

```
bob-backend/
├── src/
│   ├── server.js                      # Express entrypoint, security headers, static SPA, /privacy & /terms, 21 route mounts
│   ├── config/                        # firebase.js (Admin + Firestore), cloudinary.js, supabase.js (Postgres + Storage)
│   ├── middleware/auth.js             # Firebase ID token verification (requireAuth)
│   ├── routes/                        # 21 thin Express routers (chat, builder, brag, clips, reelWeb, websiteTester, seo, keywords, resume, ...)
│   ├── services/                      # 40+ service modules (LLM bags, Gemini pool, clip/YouTube services, brag, QA, SEO, Reel Web, ...)
│   └── worker/                        # Ephemeral GitHub Actions workers (excluded from Vercel lambda)
│       ├── package.json               # playwright, @axe-core/playwright, sharp, express
│       ├── runClipJob.js              # Ephemeral 4K yt-dlp + Vision facecam + FFmpeg ASS karaoke Shorts worker
│       ├── runBragJob.js              # Ephemeral Hyperframes launch video renderer
│       ├── runReelIngest.js           # Ephemeral yt-dlp + ffmpeg Instagram Reel extractor
│       ├── runTesterJob.js            # GitHub Actions CLI runner for Website Tester
│       ├── testerCore.js              # Headless Chromium crawler, Axe WCAG, click/form forensics
│       └── testerWorkerServer.js      # Stateless HTTP worker server (Render Docker fallback)
├── public/                            # Vanilla HTML5/CSS/JS SPA (Bob HQ, Builder HQ, Automate HQ, Mind Map, Resume, SEO, Tester)
│   ├── index.html & app.js            # Unified 3-HQ dashboard + Automate HQ UI
│   ├── privacy.html & terms.html      # Public Privacy Policy & Terms of Service (/privacy, /terms)
├── supabase/
│   ├── brag_schema.sql                # Postgres brag_jobs table + public brag-videos bucket + RLS policies
│   └── clips_schema.sql               # Postgres clip_jobs table + public clips bucket (100 MiB) + RLS policies
├── .github/workflows/                 # GitHub Actions cron pumps & 16 GB ephemeral dispatch workers
├── scripts/                           # Utility & maintenance scripts
├── Dockerfile.render                  # Docker image for Render Playwright fallback worker
├── render.yaml                        # Render service blueprint
├── vercel.json                        # Vercel serverless config (60s maxDuration, excludes src/worker/**)
├── .env.example                       # Annotated environment variables reference
├── AGENTS.md                          # Repository git & workflow rules
└── package.json
```

---

## 📊 Data Model

### Firestore (`users/{userId}/...`)
```
users/{userId}/
├── sessions/{sessionId}/messages      # Bob chat sessions & rolling weekly summaries
├── facts/{factId}                     # 5 domain-isolated Memory Hub pillars
├── memoryMonths/{monthId}             # Consolidated monthly memory chunks
├── monthlyFiles/{fileId}              # Cloudinary file pointers + SHA-256 hashes
├── hackathons/{hackId}                # Tracker + knowledge + isolated hackathon chat
├── stalking/{profileId}               # Developer Radar dossiers + isolated chat
├── routines/{routineId}               # Self-prompt recurring routines
├── notifications/{notifId}            # Proactive alerts & delegated results
├── resume_profile/{profileId}         # Candidate profile, smart links, GitHub repos, credentials
├── builderSessions/{sessionId}        # Bob the Builder isolated chats + 📌 project notes
├── builderProjects/{sessionId}        # Extracted virtual files for 1-click ZIP download
├── builderTasks/{taskId}              # Background GitHub research jobs
├── reelJobs/{jobId}                   # Reel Knowledge Web ingestion job state
├── reelSources/{sourceId}             # Saved transcripts, captions, OCR & enriched resources
├── reelNodes/{nodeId}                 # Mind map concept/tool nodes + userNotes
├── reelEdges/{edgeId}                 # Typed relationships between nodes
├── websiteTests/{testId}              # Website Tester progress, WebP evidence, findings & PDF link
├── seoSites/{siteId}                  # Audits, crawl metrics, score history, keywordData, SEO chat
├── bragJobs/{jobId}                   # /brag Launch Video Studio job state & rendered URLs
├── clipJobs/{jobId}                   # Automate HQ YouTube clip job state, plan, storage & YT upload URL
├── clipSettings/config                # Daily batch count, regionCode, privacyStatus, nicheWeights
└── integrations/youtube               # Connected YouTube channel metadata & OAuth refresh/access tokens
```

### Supabase (Optional Postgres + Public Storage)
- `public.brag_jobs` + `brag-videos` storage bucket (`supabase/brag_schema.sql`)
- `public.clip_jobs` + `clips` storage bucket (`supabase/clips_schema.sql`)

---

## 📡 API Endpoints

All `/api/*` endpoints (except `/api/health`, `/api/config`, `/api/auth/set-password`, worker webhooks `/api/website-tester/webhook`, `/api/reel-web/webhook`, `/api/brag/webhook`, `/api/clips/webhook`, `/api/clips/youtube/callback`, and `CRON_SECRET`-authenticated pump/tick/cron endpoints) require `Authorization: Bearer <firebase-id-token>`.

| Route Group | Purpose |
|---|---|
| `GET /privacy` • `GET /terms` | Public Privacy Policy & Terms of Service pages (for Google OAuth verification) |
| `GET /api/health` • `GET /api/config` | Service health check & public Firebase client SDK config |
| `POST /api/auth/set-password` | Set/reset password for `ALLOWED_EMAILS` and issue custom token |
| `/api/chat` • `/api/sessions` | Bob multimodal chat, proactive greeting, session CRUD & summaries |
| `/api/hq` | Aggregated Bob HQ & Builder HQ dashboard summary (`GET /api/hq/summary`) |
| `/api/memory` | 5-pillar facts CRUD, bulk page editor, consolidation, weekly/monthly archives |
| `/api/files` | Cloudinary upload (SHA-256 dedup), view/download/delete, `.xlsx`/`.docx`/`.pdf`/`.pptx` generation |
| `/api/resume` | Candidate profile, GitHub sync, credential upload, ATS audit, 1-page PDF build & download |
| `/api/hackathons` • `/api/live` | Hackathon tracker + scoped chat; Radar discovery pulse & daily briefing |
| `/api/stalking` | Developer Radar dossiers, deep profile crawl & per-profile chat |
| `/api/routines` • `/api/scheduler` | Recurring self-prompt routines & cron-driven reminders |
| `/api/research` • `/api/self-edit` | URL/GitHub research & study notes; safe codebase diff propose/approve/apply |
| `/api/keys` | 3-Block Key Bag health, `/verify-models`, `/route-preview`, `/reset` |
| `/api/builder` | Bob the Builder sessions, `/chat`, `/delegate`, `/projects/:id/zip`, `/tasks` & `/tasks/pump` |
| `/api/reel-web` | Reel ingestion, `/upload-fallback`, `/keys`, `/graph`, node/source CRUD, `/ask-all` & `/nodes/:id/ask` |
| `/api/website-tester` | Start/list/status/rerun/delete browser audits, `/webhook`, on-demand `/:id/pdf` |
| `/api/seo` • `/api/keywords` | Cap-free SEO audits, action/fix plans, HTML report, chat; keyword research, competitors & GSC |
| `/api/brag` | Launch Video (`/brag`) Studio jobs, `/master-prompt`, `/webhook`, render status |
| `/api/clips` | Automate HQ YouTube OAuth (`/youtube/auth`, `/callback`, `/status`, `/disconnect`), `/settings`, `/daily-run`, `/cron-daily`, `/audit`, `/webhook`, manual clip jobs |

---

## 🤖 GitHub Actions & Worker Automation

| Workflow | Trigger | Purpose |
|---|---|---|
| `.github/workflows/tick.yml` | Hourly cron (`0 * * * *`) | Hits `POST /api/scheduler/tick` for due reminders & proactive checks |
| `.github/workflows/briefing.yml` | Daily (`30 3 * * *` / 08:30 IST) | Hits `POST /api/live/briefing` for morning weather/news/markets/hackathon briefing |
| `.github/workflows/task-pump.yml` | Every 5 min (`*/5 * * * *`) | Advances `/api/builder/tasks/pump`, `/api/routines/pump`, and `/api/seo/pump` |
| `.github/workflows/keyword-rankings.yml` | Daily (`30 5 * * *`) | Hits `POST /api/keywords/refresh-all` for scheduled rank tracking |
| `.github/workflows/daily-clipper.yml` | Daily (`0 4 * * *` / 09:30 IST) | Hits `POST /api/clips/cron-daily` for daily 5–8 trending Shorts & response audit |
| `.github/workflows/youtube-clipper.yml` | `workflow_dispatch` | 16 GB `yt-dlp` 4K + Vision facecam + FFmpeg ASS karaoke renderer → Supabase/YouTube upload |
| `.github/workflows/brag-video.yml` | `workflow_dispatch` | 16 GB Hyperframes + Chromium + FFmpeg launch video renderer → Supabase/Cloudinary |
| `.github/workflows/reel-ingest.yml` | `workflow_dispatch` (sequential) | Ephemeral `yt-dlp` + `ffmpeg` Instagram Reel ingestion → webhook → immediate cleanup |
| `.github/workflows/website-tester.yml` | `workflow_dispatch` | 16 GB Playwright Chromium + `@axe-core/playwright` audit runner → webhook |

---

## 🚀 Quickstart

```bash
git clone https://github.com/nikhilrawat2005/BoB.git
cd bob-backend
npm install
cp .env.example .env   # fill Firebase, Supabase, Cloudinary, OpenRouter, Gemini, GitHub & YouTube keys
npm run dev            # or npm start
```

Open `http://localhost:3000`.

### Key Environment Variables (see [`.env.example`](.env.example) for the complete list)
- **LLM Pools & Models**: `OPENROUTER_API_KEY1..N`, `BOB_API_KEY`, `BUILDER_API_KEY1..N`, `BUILDER_API_KEY`, `GEMINI_API_KEY1..30`, `CHAT_MODEL`, `BUILDER_MODEL`, `VISION_MODEL`, `REVIEW_MODEL`, `SEO_MODEL`, `STRONG_MODEL`, `SEO_STRONG_MODEL`
- **Firebase & Auth**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_API_KEY` (+ client SDK vars), `ALLOWED_EMAILS`, `SHARED_ADMIN_ID`, `PRIMARY_USER_ID`
- **Storage & Cron**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BRAG_BUCKET`, `SUPABASE_CLIPS_BUCKET`, `CRON_SECRET`
- **Workers (Builder & Video Studio)**: `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH`, `TESTER_WORKER_MODE` (`github` | `render`), `TESTER_WORKER_SECRET`, `RENDER_TESTER_WORKER_URL`, `REEL_WORKER_SECRET`, `BRAG_WORKER_SECRET`, `GITHUB_BRAG_WORKFLOW`, `PUBLIC_BOB_BASE_URL`
- **Automate HQ (YouTube Clipper)**: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`, `YOUTUBE_API_KEY`, `GITHUB_CLIP_WORKFLOW`, `CLIP_WORKER_SECRET`
- **SEO & Keywords (Optional)**: `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`, `SERPAPI_KEY`, `BRAVE_API_KEY`

---

## 🚢 Deployment

1. **Main Backend (Vercel)**: Push `main` → import repo in Vercel → add `.env` variables (set `YOUTUBE_REDIRECT_URI=https://<your-domain>/api/clips/youtube/callback` and `PUBLIC_BOB_BASE_URL=https://<your-domain>`) → Vercel deploys `src/server.js` + `public/` (`vercel.json` excludes `src/worker/**`).
2. **Supabase Setup (for `/brag` & Automate HQ)**: Run [`supabase/brag_schema.sql`](supabase/brag_schema.sql) and [`supabase/clips_schema.sql`](supabase/clips_schema.sql) in the Supabase SQL Editor to create `brag_jobs`, `clip_jobs`, and public storage buckets (`brag-videos`, `clips`).
3. **GitHub Actions Secrets**: Set `BOB_URL` (`https://<your-domain>`), `CRON_SECRET`, `TESTER_WORKER_SECRET`, `REEL_WORKER_SECRET`, `BRAG_WORKER_SECRET`, `CLIP_WORKER_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BRAG_BUCKET`, `SUPABASE_CLIPS_BUCKET`, `CLOUDINARY_*`, and `IG_COOKIES_B64` (optional burner fallback) in GitHub Repository Secrets.
4. **Google Cloud Console (YouTube Automate)**: Enable **YouTube Data API v3** and **YouTube Analytics API**, configure OAuth Consent Screen (using `/privacy` and `/terms`), and register both local and production callback URLs under Authorized Redirect URIs.
5. **Optional Render Playwright Fallback**: Deploy `Dockerfile.render` / `render.yaml` and set `RENDER_TESTER_WORKER_URL` + `TESTER_WORKER_MODE=render` if needed.

---

## 🔐 Security Notes

- **Never commit `.env` or Firebase service-account JSON keys** — keep only `.env.example` placeholders in git.
- `ALLOWED_EMAILS` strictly gates `/api/auth/set-password`.
- `CRON_SECRET` protects `/api/scheduler/tick`, `/api/builder/tasks/pump`, `/api/routines/pump`, `/api/seo/pump`, `/api/keywords/refresh-all`, `/api/live/briefing`, and `/api/clips/cron-daily`.
- `TESTER_WORKER_SECRET` / `REEL_WORKER_SECRET` / `BRAG_WORKER_SECRET` / `CLIP_WORKER_SECRET` authenticate worker webhooks (`x-worker-secret`); Website Tester `authConfig` credentials remain transient in memory and are never persisted to Firestore.
- `/api/keys` returns masked `last4` metadata and health only — never raw secrets.

---

## 📜 Project Rules

See [`AGENTS.md`](AGENTS.md): commit after every set of changes, push to `origin/main`, and never commit `.env` or secrets.

---

<div align="center">

**Built for one master user. Engineered like production.**

</div>
