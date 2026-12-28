<div align="center">

# Bob & Builder (`BoB`)

### Distributed Personal AI OS, Multi-Client Engineering Workstation & Autonomous Pipeline Monorepo

**1 Shared Backend • 3 Native/Web Clients (Web, Mobile, Desktop) • 11 Ephemeral 16 GB Cloud Workers**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](web-app/package.json)
[![Express](https://img.shields.io/badge/Express-4.19-000000?logo=express&logoColor=white)](web-app/src/server.js)
[![Electron](https://img.shields.io/badge/Electron-35%20%2B%20React%2019-47848F?logo=electron&logoColor=white)](desktop-app/package.json)
[![Expo](https://img.shields.io/badge/Expo-54%20%2F%20RN%200.81-000020?logo=expo&logoColor=white)](mobile-app/package.json)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)](web-app/src/config/firebase.js)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Storage-3ECF8E?logo=supabase&logoColor=black)](web-app/src/config/supabase.js)
[![Docker](https://img.shields.io/badge/Docker-PentAGI%20Security%20Lab-2496ED?logo=docker&logoColor=white)](desktop-app/electron/security-lab.ts)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel%20%2B%20GitHub%20Actions%20%2B%20EAS%20OTA-black?logo=vercel&logoColor=white)](web-app/vercel.json)

</div>

---

## Key Engineering Highlights *(At a Glance)*

| Engineering Pillar | Problem Solved | Implementation |
|---|---|---|
| **Serverless-to-Runner Offloading** | Bypassed Vercel's 60s execution cap for scraping, 4K FFmpeg rendering & AST repo graphing | Dispatches 16 GB GitHub Actions runners (`Obscura` ~30 MB browser, `Agent Reach`, `Graphify` AST, Playwright) via `workflow_dispatch` + `crypto.timingSafeEqual` webhooks |
| **3-Block LLM & Quota Resilience** | Eliminated single-key rate limits & vision/context mismatches across workflows | Dual OpenRouter queues + 30-key Gemini burst pool with capability-aware `resolveModel()` failover |
| **Cross-Platform Sync (3 Clients)** | Unified state across Web, Android/iOS (`expo-updates` OTA + Share-Intent), and Windows Electron | Single `SHARED_ADMIN_ID` backend, sandboxed Electron IPC (`contextIsolation`, `sandbox: true`), and local `agy` / Ollama / Docker bridges |
| **Autonomous Teamwork & Security** | Replaced manual multi-prompt research and ad-hoc site checks with repeatable pipelines | `/dump` turn-by-turn brain-dump splitter + RDAP/Wayback/SEO-GEO auditor + `.xlsx`/`.pdf` File Vault delivery + Desktop PentAGI Docker Lab |

---

## Table of Contents

- [1. Overview & Design Philosophy](#1-overview--design-philosophy)
- [2. System Architecture](#2-system-architecture)
- [3. Cross-Platform Feature Distribution](#3-cross-platform-feature-distribution)
- [4. Monorepo Structure](#4-monorepo-structure)
- [5. Platform 1: `web-app/` — Central Backend & Web Command Center](#5-platform-1-web-app--central-backend--web-command-center)
- [6. Platform 2: `mobile-app/` — Expo Pocket Companion](#6-platform-2-mobile-app--expo-pocket-companion)
- [7. Platform 3: `desktop-app/` — Bob Studio (`agy` CLI Workstation)](#7-platform-3-desktop-app--bob-studio-agy-cli-workstation)
- [8. 3-Block AI Key Bag & Model Routing](#8-3-block-ai-key-bag--model-routing)
- [9. Background Automation (`.github/workflows/`)](#9-background-automation-githubworkflows)
- [10. Data Models & Storage Architecture](#10-data-models--storage-architecture)
- [11. Complete REST API Reference](#11-complete-rest-api-reference)
- [12. Design System (`DESIGN.md`)](#12-design-system-designmd)
- [13. Security & Access Control](#13-security--access-control)
- [14. Local Development & Deployment](#14-local-development--deployment)

---

## 1. Overview & Design Philosophy

**Bob & Builder (`BoB`)** is a **single-owner personal AI operating system, software engineering workstation, and content automation pipeline**. Rather than building a generic multi-tenant SaaS template or stuffing every experimental tool into one cramped screen, `BoB` uses:

1. **One Shared Backend (`web-app/src/`)**: An Express REST API + Dual-Brain AI orchestrator backed by Firebase Auth + Firestore, Supabase Postgres + Storage, and Cloudinary. All authorized accounts (`ALLOWED_EMAILS`) map to a single `SHARED_ADMIN_ID`, keeping chats, memory, files, audits, and pipelines synchronized across Web, Mobile, and Desktop.
2. **Three Purpose-Built Clients**:
   - **`web-app/public/`**: Fast cloud command center for **Bob Chat** (including `/dump` Morning Brain-Dump & `/task` Autonomous Research/Leads with `.xlsx`/`.pdf` File Vault delivery), **Bob HQ**, and **Automate HQ** (YouTube Studio Loop + 2-Level Reel Knowledge Web + Cookies converter).
   - **`mobile-app/`**: Expo / React Native pocket companion featuring unified **Bob Chat** (with `/dump` & `/task` quick-chips and live queue status), unified **HQ**, native Android/iOS **Share-Intent** ingestion for Instagram Reels, **Reel Cosmic Map**, on-the-go **Resume ATS Audits**, and **Builder**.
   - **`desktop-app/`**: Local-first Windows **Electron 35 + React 19 + Tailwind** workstation (`Bob Studio`) wired to the **`agy` CLI**, **Ollama + VS Code (Roo Code)**, **3-Mode Frontend Taste-Builder**, **Local/URL Website Tester + Exposure/Google Dork + PentAGI Docker Cybersecurity Lab**, **SEO Diagnostics**, and **YouTube / `/brag` Video Studio**.
3. **Offloaded 16 GB Compute Workers (`.github/workflows/`)**: Heavy tasks—`/dump` & `/task` multi-source scraping + RDAP/Wayback/SEO-GEO audits (`agent-task.yml`), 4K `yt-dlp` + FFmpeg Shorts rendering, Hyperframes `/brag` video builds, and ephemeral Instagram Reel audio/frame extraction—execute on GitHub Actions runners and report results back via authenticated webhooks.

---

## 2. System Architecture

### End-to-End Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["1. Purpose-Built Clients"]
        WEB["Web App SPA\n(web-app/public - Vercel)\nBob Chat | Bob HQ | Automate HQ"]
        MOB["Mobile App\n(mobile-app - Expo RN)\nShare Intent | Reel Web | Resume | SEO | HQ"]
        DESK["Desktop Workstation\n(desktop-app - Electron 35 + React 19)\nAGY CLI | Taste-Builder | Builder | SEO | YT Studio"]
    end

    subgraph Auth["2. Identity & Access Layer"]
        FBA["Firebase Authentication\nEmail/Password + Google OAuth + Custom Tokens"]
        MW["requireAuth Middleware\nALLOWED_EMAILS -> SHARED_ADMIN_ID"]
    end

    subgraph Core["3. Central Express Backend (web-app/src/server.js)"]
        API["22 Express Route Modules\n(/api/chat, /agent-tasks, /builder, /clips, /studio,\n/reel-web, /seo, /keywords, /resume, /brag, ...)"]
        SVC["45+ Domain Services\nAgent Task Teamwork | RDAP/Wayback/SEO-GEO Audit | Live Data\nCrawler | Resume Engine | SEO/Keywords | Studio Loop | Reel Graph"]
        KEYS["3-Block AI Key & Model Router\nBlock 1: Bob OpenRouter Bag (Queue A/B)\nBlock 2: Builder OpenRouter Bag (Queue A/B)\nBlock 3: Gemini 30-Key Burst Pool + resolveModel()"]
    end

    subgraph LocalTools["Local Desktop Binaries & Docker"]
        AGY["agy CLI\n(--output-format stream-json)"]
        TASTE["Taste-Builder CLI + 3-Mode Builder\n(taste-beast.mjs + React Bits/Vanta/R3F)"]
        OLLAMA["Local Ollama + VS Code (Roo Code)"]
        PENTAGI["PentAGI Docker Security Lab\n+ Exposure / Google Dork Scanner"]
    end

    subgraph Workers["4. Ephemeral 16 GB Compute & Cron Workers (.github/workflows/)"]
        GH_CRON["Scheduled Cron Workflows\ntick | task-pump | keyword-rankings\ndaily-clipper | studio-loop | youtube-audit"]
        GH_DISP["On-Demand 16 GB Dispatch Workers\nagent-task (runAgentTask.js)\nyoutube-clipper (runClipJob.js)\nbrag-video (runBragJob.js) | reel-ingest (runReelIngest.js)"]
        RENDER["Optional Render Fallback\nDockerfile.render (testerWorkerServer.js)\n+ bob-backend-orchestrator"]
    end

    subgraph Storage["5. Persistence & Media Stores"]
        FS["Firebase Firestore\nusers/{SHARED_ADMIN_ID}/*\n(Sessions, 5-Pillar Memory, Builder, Reels, SEO, Clips, Studio)"]
        SB["Supabase Postgres + Storage\nbrag_jobs + brag-videos bucket\nclip_jobs + clips bucket (100 MiB)"]
        CLD["Cloudinary\nSHA-256 Deduplicated File Vault\nWebP QA Screenshots & Fallback Media"]
        YT["YouTube Data API v3\nSingle Server-Configured Channel"]
    end

    WEB -->|Bearer Firebase ID Token| MW
    MOB -->|Bearer Firebase ID Token| MW
    DESK -->|Electron IPC -> backend-client| MW
    DESK <-->|Child Process Stream| AGY
    DESK <-->|Local Audit & Builder| TASTE
    DESK <-->|Local LLM + Roo Code| OLLAMA
    DESK <-->|Docker Security Lab| PENTAGI

    WEB -.-> FBA
    MOB -.-> FBA
    DESK -.-> FBA
    FBA --> MW --> API --> SVC --> KEYS

    SVC -->|workflow_dispatch| GH_DISP
    GH_CRON -->|CRON_SECRET Bearer| API
    GH_DISP -->|x-worker-secret Webhooks| API
    SVC -.->|TESTER_WORKER_MODE=render| RENDER

    SVC <--> FS
    SVC <--> SB
    GH_DISP -->|MP4 + Poster Upload| SB
    SVC <--> CLD
    GH_DISP -->|Resumable Video Upload| YT
    SVC <--> YT
```

### Dual-Brain + Automate Request Flow

```mermaid
sequenceDiagram
    participant U as User (Web / Mobile / Desktop)
    participant S as Express API (web-app/src)
    participant K as 3-Block Key Router
    participant W as GitHub 16 GB Runner
    participant DB as Firestore / Supabase / Cloudinary

    U->>S: Authenticated Request (Firebase ID Token)
    alt Synchronous / Serverless (< 60s)
        S->>S: Inject Live Data / Memory / Crawler / Resume Engine
        S->>K: Route to Bob Bag, Builder Bag, or Gemini Pool
        K-->>S: Structured LLM / Vision Response
        S->>DB: Persist state & artifacts
        S-->>U: JSON / File Download / Stream
    else Heavy Compute (Clips, Brag Video, Reel Ingest, Playwright QA)
        S->>DB: Create job record (status: queued)
        S->>W: Trigger GitHub workflow_dispatch (inputs + callbackUrl)
        S-->>U: Return jobId immediately
        W->>W: Run yt-dlp / FFmpeg / Hyperframes / Chromium
        W->>DB: Upload MP4 / WebP media to Supabase or Cloudinary
        W->>S: POST /api/*/webhook (x-worker-secret)
        S->>DB: Update job phase, findings, or YouTube URL
        U->>S: Poll status / open result
    end
```

---

## 3. Cross-Platform Feature Distribution

Each client exposes only the workflows suited to its form factor, while `web-app/src/` hosts the full REST API for all three apps:

| Capability | `web-app` (Web UI) | `mobile-app` (Expo RN) | `desktop-app` (Electron) | Shared Backend (`web-app/src`) | Compute Worker |
|---|---|---|---|---|---|
| **AI Chatbot & Sessions** | Bob Chat (multimodal, TTS, `filespec`, `/dump`, `/task`) | Unified Bob Chat & Sessions (`/dump`, `/task` chips + live queue) | `agy` CLI local repo chat | `/api/chat`, `/api/sessions` | — |
| **Autonomous `/dump` & `/task` Teamwork** | Brain-dump splitter + dedicated per-task sessions + `.xlsx`/`.pdf` | Brain-dump + `/task` quick-chips + File Vault links | — | `/api/agent-tasks` | `agent-task` (`runAgentTask.js`) |
| **Bob HQ** *(Keys, Hackathons, Dev Radar, Memory, Files, Radar)* | Bob HQ (`#bob-hq`) | Unified HQ + dedicated screens *(SEO card removed)* | — *(focused on dev/studio)* | `/api/hq`, `/api/memory`, `/api/files`, `/api/hackathons`, `/api/stalking`, `/api/live`, `/api/keys` | `tick`, `task-pump` |
| **YouTube Studio & Shorts Loop** | Automate HQ | — | YouTube Studio tab | `/api/clips`, `/api/studio` | `daily-clipper`, `studio-loop`, `youtube-clipper`, `youtube-audit` |
| **YT Cookies → Base64 Converter** | Automate HQ (client-side) | — | — | Client-side converter | Used by `yt-dlp` workers |
| **Reel Knowledge Web** *(IG Reels, Repos & Websites → 2-Level Map)* | Automate HQ (2-level map + used-reel purge counters) | Native `expo-share-intent` + Cosmic Map | Excluded by design | `/api/reel-web` | `reel-ingest` |
| **Resume Audit & 1-Page ATS Builder** | — *(API-backed)* | Resume Screen + Audit View | — | `/api/resume` | — |
| **SEO & Keyword Diagnostics** | — *(API-backed)* | — *(removed from Mobile HQ)* | SEO Diagnostics + CSV + AGY fix | `/api/seo`, `/api/keywords` | `keyword-rankings`, `task-pump` |
| **Builder & Architecture Planning** | — *(API-backed)* | Builder Screen | Builder & Plan (local `frontend-taste-stack`, LootDrop validation, Test-Ready QA + `agy` bridge) | `/api/builder`, `/api/research/repo-graph` | `task-pump`, `repo-graph` |
| **3-Mode Taste-Builder & Cybersecurity Lab** | — *(moved to Desktop)* | — | Local/URL Website Tester + Exposure/Google Dork + PentAGI Docker Lab + 3-Mode Builder | — | Local CLI + Docker |
| **Local Ollama + VS Code (`Roo Code`)** | — | — | Ollama Studio tab + VS Code Roo Code bridge | — | Local Ollama |
| **Launch Video (`/brag`) Studio** | — *(API-backed)* | — | YouTube & `/brag` Studio | `/api/brag` | `brag-video` |

---

## 4. Monorepo Structure

```text
bob-and-builder/
├── DESIGN.md                           # Unified Obsidian Slate & Steel Indigo design tokens & guardrails
├── README.md                           # Monorepo architecture & full documentation (this file)
├── .gitignore                          # Excludes node_modules, .env, service accounts, cookies, local builds
│
├── .github/workflows/                  # 11 GitHub Actions cron pumps & 16 GB ephemeral compute runners
│   ├── agent-task.yml                  # workflow_dispatch -> /dump & /task scraper (Obscura + Agent Reach + RDAP/Wayback/SEO-GEO)
│   ├── brag-video.yml                  # workflow_dispatch -> Hyperframes /brag launch video renderer
│   ├── daily-clipper.yml               # Daily cron (20:30 UTC) -> trending Shorts batch + audit
│   ├── keyword-rankings.yml            # Daily cron (05:30 UTC) -> GSC/SerpAPI keyword rank refresh
│   ├── reel-ingest.yml                 # workflow_dispatch -> ephemeral Instagram Reel extractor
│   ├── repo-graph.yml                  # workflow_dispatch -> 16 GB Graphify AST knowledge-graph analyzer
│   ├── studio-loop.yml                 # Recurring cron -> autonomous YouTube Studio Loop ticks
│   ├── task-pump.yml                   # Periodic cron -> Builder tasks & SEO re-audits
│   ├── tick.yml                        # Periodic cron -> Scheduler reminders & proactive checks
│   ├── youtube-audit.yml               # Periodic cron -> YouTube Shorts performance analytics audit
│   └── youtube-clipper.yml             # workflow_dispatch -> 4K yt-dlp + Vision facecam + FFmpeg Shorts worker
│
├── web-app/                            # Express API Backend (Vercel/Render) + Streamlined Web UI
│   ├── public/                         # Web SPA (index.html, app.js, style.css, privacy.html, terms.html)
│   ├── scripts/                        # Maintenance & UI patching helpers
│   ├── supabase/
│   │   ├── brag_schema.sql             # Postgres brag_jobs table + brag-videos public bucket + RLS
│   │   └── clips_schema.sql            # Postgres clip_jobs table + clips public bucket (100 MiB) + RLS
│   ├── src/
│   │   ├── server.js                   # Express entrypoint, CORS, security headers, static SPA, 22 route mounts
│   │   ├── config/                     # firebase.js, cloudinary.js, supabase.js
│   │   ├── middleware/auth.js          # Firebase ID token verification & SHARED_ADMIN_ID mapping
│   │   ├── routes/                     # 22 thin Express route modules
│   │   ├── services/                   # 46 domain services (LLM, Gemini pool, Studio, Clips, Brag, QA, SEO, Resume, Reel Web...)
│   │   ├── utils/hinglishTransliterate.js # Devanagari -> Roman Hinglish transliteration for Shorts karaoke
│   │   └── worker/                     # Ephemeral compute scripts (excluded from Vercel serverless bundle)
│   │       ├── package.json            # Worker-only deps (playwright, @axe-core/playwright, sharp, express)
│   │       ├── runAgentTask.js         # /dump & /task autonomous scraper + RDAP/Wayback/SEO-GEO worker
│   │       ├── runBragJob.js           # Hyperframes launch video worker
│   │       ├── runClipJob.js           # 4K yt-dlp + Vision split-screen + FFmpeg ASS karaoke Shorts worker
│   │       ├── runReelIngest.js        # Zero-retained-media Instagram Reel ingestion worker
│   │       ├── runTesterJob.js         # GitHub Actions CLI runner for Website Tester
│   │       ├── testerCore.js           # 6-phase Playwright crawler, WCAG 2.1 AA, form/button forensics
│   │       └── testerWorkerServer.js   # Stateless HTTP server for Render Docker fallback
│   ├── Dockerfile.render               # Playwright Docker image for Render worker
│   ├── render.yaml                     # Render blueprint (orchestrator + Playwright tester services)
│   ├── vercel.json                     # Vercel @vercel/node config (60s maxDuration, excludes src/worker/**)
│   ├── AGENTS.md                       # Repository git workflow rules
│   └── .env.example                    # Complete annotated environment variables reference
│
├── mobile-app/                         # Expo 54 / React Native 0.81 Pocket Companion (Android & iOS)
│   ├── App.tsx                         # Navigation stack, deep linking & ShareIntentProvider overlay
│   ├── app.config.js / app.json        # Expo app config & Android intent filters
│   ├── eas.json                        # EAS Build profiles
│   ├── SETUP.md                        # Mobile Google Sign-In & Expo Go setup guide
│   └── src/
│       ├── components/                 # ReelCosmicMap, ReelNodeReaderModal, ReelGrandChatModal, ResumeAuditReportView, MarkdownText, StarDotsBg
│       ├── lib/                        # api.ts, cache.ts (5-min TTL), constants.ts, firebase.ts, reelWebUtils.ts, shareHandler.ts, theme.ts
│       └── screens/                    # 14 screens (Login, Sessions, Chat, HQ, ReelWeb, Resume, Seo, Research, Builder, Hackathons, LivePulse, Stalker, Memory, FileVault, Keys)
│
└── desktop-app/                        # Bob Studio — Windows Electron 35 + React 19 + Tailwind v4 Workstation
    ├── electron/
    │   ├── main.ts                     # Window lifecycle, secure IPC, path sandboxing & file dialogs
    │   ├── preload.ts                  # Context-isolated window.bobDesktop bridge
    │   ├── agy-bridge.ts               # Streaming `agy` CLI process manager + taskkill cleanup
    │   ├── ollama-bridge.ts            # Local Ollama status, model listing & VS Code Roo Code integration
    │   ├── security-lab.ts             # Exposure/Google Dork scanner + PentAGI Docker Lab & auto-launch
    │   ├── taste-runner.ts             # Local Taste-Builder CLI (`taste-beast.mjs`) & 3-mode builder runner
    │   ├── backend-client.ts           # Authenticated proxy to Bob cloud REST API
    │   ├── settings-store.ts           # Persistent local desktop settings JSON store
    │   └── types.ts                    # Shared TypeScript IPC & UI contracts
    ├── scripts/build-electron.mjs      # esbuild bundler for Electron main & preload
    └── src/
        ├── App.tsx                     # Root tab shell & Firebase desktop auth state
        ├── components/                 # AppShell (Ctrl/Cmd+K palette), AgyChatPane, AuthModal
        ├── lib/                        # api.ts, firebaseClient.ts
        ├── pages/                      # HomePage, BuilderPlannerPage, TasteBuilderPage, OllamaPage, SeoPage, YouTubeStudioPage, SettingsPage
        └── styles/tokens.css           # Desktop theme tokens (dark/light)
```

---

## 5. Platform 1: `web-app/` — Central Backend & Web Command Center

`web-app/` serves a dual role: it hosts the streamlined **Web UI** on Vercel **and** acts as the central REST API backend (`src/server.js`) consumed by Web, Mobile, and Desktop.

### A. Web UI (`web-app/public/`)
The browser UI renders a deep-space starfield backdrop (`Space Grotesk` + `Plus Jakarta Sans` + `JetBrains Mono`) organized around the unified **Bob Chat** and two workspace modes (`#hq-switch`):

1. **Bob HQ (`Bob HQ`)**
   - **Keys Limit**: Live health, rotation state, and usage telemetry for all 3 key bags (`/api/keys`).
   - **Hackathons**: 3-column workspace with countdown badges, `Participate`/`Track` toggles, URL scraping, announcement paste-parser, and isolated per-hackathon AI chat (`/api/hackathons`).
   - **Developer Radar**: Profile dossiers across GitHub, LinkedIn, X, Instagram, and portfolios with JSON-LD/stack extraction and per-profile Q&A (`/api/stalking`).
   - **Memory**: Modernized 5-pillar editor and search (`habits`, `main`, `hackathons`, `stalker`, `builder`) + weekly summaries and monthly archives (`/api/memory`).
   - **Files**: SHA-256 deduplicated Cloudinary File Vault with text extraction (`.pdf`, `.docx`, `.xlsx`, code) and binary generation (`/api/files`).
   - **Hackathon Radar**: Automated discovery feed across Devpost, Unstop, and Devfolio (`/api/live`).
2. **Automate HQ (`Automate HQ`)**
   - **YouTube Automate Studio**: Single-channel status, Studio Loop start/pause/resume/tick controls, collected source videos, generated Shorts previews, schedule slot labels, upload queue, and audience-response audit metrics (`/api/studio`, `/api/clips`).
   - **Reel Knowledge Web**: Instagram Reels, GitHub Repos, and Websites ingestion into a 2-level Main Box → Sub-Box Mind Map with used-reel purge counters and Q&A (`/api/reel-web`).
   - **YT Cookies → Base64**: Client-side Netscape `cookies.txt` to UTF-8 Base64 converter for `YT_COOKIES_B64`.

### B. Backend Service Suites (`web-app/src/services/`)

#### 0. Autonomous `/dump` & `/task` Teamwork Engine (`agentTaskService.js`)

```mermaid
flowchart LR
    IN["User Message in Web or Mobile Chat\n(/dump multi-task OR /task single)"] --> DEC{"Intent Router"}
    DEC -->|"/dump"| SPLIT["Task Splitter (LLM)\nDecodes messy dump into N single-topic tasks"]
    DEC -->|"/task"| ONE["Single Task Record\n(leads | competitors | repos | planning | research)"]
    SPLIT --> Q["Turn-by-Turn Queue\nTask 1: queued | Task 2..N: waiting_turn"]
    ONE --> W
    Q -->|"Starts 1 at a time"| W["GitHub 16 GB Worker (agent-task.yml)"]

    subgraph Team["3-Stage Autonomous Teamwork"]
        S1["Stage 1: Planner\nStrategic questions + comparison criteria"]
        S2["Stage 2: Researcher & Auditor\nWeb + OSM Places + Repos + RDAP Age + Wayback + SEO/GEO"]
        S3["Stage 3: Solution Creator\nComparison + Roadmap + .xlsx & .pdf"]
        S1 --> S2 --> S3
    end

    W --> Team
    S3 --> FV["Save .xlsx + .pdf in File Vault"]
    S3 --> CHAT["Create Dedicated Chat Session per /dump Task\nPost 3 Step-by-Step Messages + Download Links"]
    CHAT -->|"Triggers next waiting_turn task"| Q
```

- **Routes**: `/api/chat` & `/api/agent-tasks` (`pull`, `complete`, `error` webhooks + `GET /api/agent-tasks`) + `.github/workflows/agent-task.yml` (`runAgentTask.js`).
- **Real Domain & SEO/GEO Audit (`auditDomainSignals`)**: Checks free **RDAP** registration age, **Wayback Machine** snapshot history, SPA empty-body detection (`bodyTextLen`), H1, canonical, JSON-LD Schema, `robots.txt`, `sitemap.xml`, and `llms.txt`.

#### 1. Multimodal Chat, Live Data & Document Generation
- **Intent & Live Context Injection**: Detects weather (`weatherService` via Open-Meteo), news (`newsService` via RSS), and NSE/BSE stock queries (`stocksService` via Yahoo Finance) to inject real-time numbers.
- **Link & Media Intelligence**: SSRF-safe crawling (`crawlerService`), framework/media detection (`mediaDetector`), YouTube transcripts (`youtubeService`), and Instagram context (`instagramService`).
- **Binary Document Creation**: Detects `filespec` requests to generate real `.xlsx` (`exceljs`), `.docx` (`docx`), `.pdf` (`pdfkit`), and `.pptx` (`pptxgenjs`) files (`documentGenerator`).
- **Safe Self-Edit Engine (`selfEditService`)**: Proposes, reviews, approves, and applies bounded codebase diffs restricted by `ALLOWED_PATH_PREFIXES`, `BLOCKED_FILES`, `SELF_EDIT_MAX_DIFF_CHARS`, syntax checks, and automatic rollback.

#### 2. Autonomous Resume Builder & 1-Page ATS Engine
- **Routes**: `/api/resume` (`resumeBuilderService`, `resumeIngestionService`, `resumeSelectionEngine`, `resumeAuditEngine`, `resumePdfCompiler`, `resumeMemoryService`, `resumeStoreService`, `developerPlatformsService`).
- **Capabilities**:
  - Syncs owned GitHub repositories (`README` + tech stack inspection), parses uploaded marksheets/certificates, and pulls stats from LeetCode, Codeforces, HackerRank, and DEV.to.
  - Supports **Key Projects** pinning, **Freelancing / Experience** placement overrides, free-text `customInstructions`, and first-priority `jobGoal` / JD tailoring.
  - Synthesizes quantified **Google X-Y-Z** bullets with unique starting action verbs and compiles a strict **1-page single-column ATS PDF** via `PDFKit` with hanging-indent bullets and clickable URI links.
  - Audits uploaded PDFs/DOCX or raw text deterministically against ATS and institutional rules.

#### 3. Bob the Builder (2-Phase CTO Architect & Project Exporter)
- **Routes**: `/api/builder` (`builderService`, `builderKnowledgeService`, `builderTaskService`, `repoService`).
- **2-Phase Workflow**:
  - **Phase 1 (Architectural Consultation)**: Proposes stack trade-offs, DB schemas, design tokens, and edge cases while recording `NOTE` / `DECISION` markers.
  - **Phase 2 (Codebase Generation)**: Emits runnable multi-file `filename=...` blocks parsed by `extractPackFiles()` into `builderProjects` for **1-click `.zip` export** (`GET /api/builder/projects/:id/zip` via `jszip`).
- **Repo Self-Read & Background Tasks**: Automatically inspects GitHub repo trees/files (with `GITHUB_TOKEN` support for private repos), queues background research tasks pumped by `task-pump.yml`, and collaborates with Bob via `POST /api/builder/delegate`.

#### 4. Reel Knowledge Web (2-Level Mind Map: Reels + Repos + Websites)

```mermaid
flowchart LR
    SRC["Inputs: IG Reel URL | GitHub Repo | Website URL"] --> ING["Ephemeral Worker (reel-ingest.yml)\nyt-dlp + ffmpeg -> zero retained media"]
    ING --> K7["7-Stage Key Router (reelKeyRouter)\ntranscribe | frames | extract | enrich | plan | merge | chat"]
    K7 --> ENR["Repo & Website Enrichment\nTopic Matching + Duplicate Detection"]
    ENR --> MAP["2-Level Mind Map\nMain Topic Boxes -> Sub-Box Map on Click"]
    MAP -->|"Purge used items"| CNT["Used vs Total Processed Counters"]
```

- **Routes**: `/api/reel-web` (`reelWebService`, `reelGraphService`, `reelEnrichmentService`, `reelKeyRouter`) + `.github/workflows/reel-ingest.yml` (`runReelIngest.js`).

#### 5. Website QA & Cybersecurity Lab *(Moved to `desktop-app/`)*
- Website Tester was moved out of the Web App into **Bob Studio (`desktop-app`)** so users can switch between **Local Project** and **External URL** audits, run **Exposure / Google Dork** checks, and launch the **PentAGI Docker Security Lab** directly on the workstation.

#### 6. Cap-Free SEO Diagnostics & Keyword Research Engine
- **Routes**: `/api/seo`, `/api/keywords` (`seoService`, `screamingFrogRules`, `keywordResearchService`).
- **Capabilities**: Sitemap-seeded parallel BFS crawl (`cheerio`) with Screaming-Frog-grade checks (pixel-width titles/metas, canonicals, robots, H1s, thin/duplicate/orphan pages), honest non-200 blocked-site handling (zero fabricated scores), 4-pillar 100-scale scoring (`technical`, `onpage`, `content`, `links`), HTML & Fix Plan exports, Google Ads Keyword Planner + Google Search Console + SerpAPI rank tracking, and Brave competitor gap insights.

#### 7. Launch Video (`/brag`) Studio
- **Routes**: `/api/brag` (`bragService`, `bragDirector`, `bragPromptMaster`, `bragSkillsKnowledge`, `bragTemplates`) + `.github/workflows/brag-video.yml` (`runBragJob.js`).
- **Capabilities**: Converts rough prompts or live URLs into structured Director Briefs (`/api/brag/master-prompt`) and renders 15–60s `landscape`, `vertical`, or `square` launch videos using **Hyperframes** + headless Chromium + FFmpeg on 16 GB runners, storing MP4s and posters in Supabase `brag-videos` (or Cloudinary fallback).

#### 8. Automate HQ — Autonomous YouTube Studio Loop & 4K Shorts Clipper
- **Routes**: `/api/clips`, `/api/studio` (`studioService`, `clipService`, `youtubeTrendingService`, `youtubeSeoService`, `youtubeUploadService`, `youtubeAuditService`, `hinglishTransliterate`).
- **Single Server-Configured Channel**: Uses `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN` server-side with automatic token refresh (`GET /api/clips/youtube/status`).
- **Autonomous Studio Loop (`studioService.js`)**: State machine (`collect` → `generate-clips` → pre-scheduled `upload-next` slots in `Asia/Kolkata` IST → `audit`) driven by `.github/workflows/studio-loop.yml` and local background ticks (`setInterval` when `!process.env.VERCEL`), with concurrent upload locks, stale job recovery, cookie-expiry pause/resume, and automatic YouTube `quotaExceeded` / `uploadLimitExceeded` cooldown scheduling.
- **YouTube SEO & Trend Mining (`youtubeSeoService.js`)**: Combines live YouTube autocomplete suggestions, competitor Shorts mining, and trending hashtags across 5 niches (`tech_ai`, `podcasts_business`, `finance_money`, `motivation_mindset`, `trending_culture`), plus ready-clip SEO refresh endpoints.
- **4K Split-Screen Vertical Renderer (`runClipJob.js`)**:
  1. Fetches metadata & VTT captions (`yt-dlp`), normalizes non-overlapping rolling segments (`clipService`).
  2. Plans 32–54s mid-video highlight, hook banner, hashtags, and 1-to-1 **Roman Hinglish** karaoke chunks.
  3. Downloads target slice via `yt-dlp --download-sections --force-keyframes-at-cuts` up to 4K (`2160p`).
  4. Runs Vision AI webcam detection (`detectFacecamLayoutWithVision`):
     - **Split-Screen Mode**: Gold-bordered top webcam (`688x404`, `hqdn3d` + `lanczos` + `unsharp`) + cyan-bordered bottom gameplay (`1008x810`, 3% safe gap) + blurred atmospheric backdrop + niche badge + hook banner + ASS karaoke subtitles + animated progress bar.
     - **Single-Frame Mode**: Centered cyan-bordered dynamic crop (`996x780` landscape or `996x1240` vertical) for podcasts/interviews.
  5. Encodes `1080x1920` broadcast H.264 (`libx264 -preset medium -crf 16 -maxrate 11M -bufsize 22M`, `bt709`, `loudnorm=I=-14`), uploads MP4 + poster to Supabase `clips` bucket (`< 100 MiB`), and publishes to YouTube.
  6. **Public Response Audit (`youtubeAuditService.js`)**: Pulls live views/likes/comments, skips unpublished scheduled clips, scores engagement, and tunes `nicheWeights`.

---

## 6. Platform 2: `mobile-app/` — Expo Pocket Companion

Built with **Expo 54 / React Native 0.81** (`bob-mobile`, `eas update` OTA on `preview`), sharing the central `web-app` backend (`BACKEND_URL`) and Firebase Auth.

```mermaid
flowchart LR
    IG["Instagram Share Sheet\n(expo-share-intent)"] --> RW["ReelWebScreen\n2-Level Cosmic Map"]
    USER["Phone User"] --> CHAT["Unified ChatScreen\n/dump + /task Quick-Chips\n+ Live Queue Badge"]
    USER --> HQ["Unified HQScreen\n(No SEO Card)"]
    CHAT -->|"/api/chat & /api/agent-tasks"| API["Shared Backend (web-app)"]
    RW -->|"/api/reel-web"| API
    HQ -->|"Resume ATS | Hackathons | Dev Radar | Memory | File Vault | Keys"| API
```

- **Unified Single Bob Chat (`ChatScreen.tsx`, `SessionsScreen.tsx`)**: `/dump` and `/task` quick-chips above the input bar, live background queue polling (`listAgentTasks`), and Android edge-to-edge keyboard height handling.
- **Native Share-Intent & 5-Min Cache (`shareHandler.ts`, `cache.ts`)**: Direct Reel sharing from Instagram + 5-minute TTL cache across tabs.
- **Screens (`mobile-app/src/screens/`)**: `LoginScreen`, `SessionsScreen`, `ChatScreen`, `HQScreen`, `ReelWebScreen` (`ReelCosmicMap`), `ResumeScreen`, `ResearchScreen`, `BuilderScreen`, `HackathonsScreen`, `LivePulseScreen`, `StalkerScreen`, `MemoryScreen`, `FileVaultScreen`, `KeysScreen`.

---

## 7. Platform 3: `desktop-app/` — Bob Studio (`agy` CLI Workstation)

Built with **Electron 35 + React 19 + Vite + Tailwind CSS v4** (`Bob Studio`), uniting local coding, local LLMs, UI taste-building, and cybersecurity auditing.

```mermaid
flowchart TB
    SHELL["Bob Studio AppShell (Ctrl/Cmd+K Palette)"]
    SHELL --> AGY["AGY Chat (agy-bridge.ts)\nLocal Repo Streaming CLI"]
    SHELL --> BLD["Builder & Plan\n3-Mode Frontend Taste Stack\n(React Bits | Vanta | R3F)"]
    SHELL --> OLL["Ollama + VS Code (ollama-bridge.ts)\nLocal Models + Roo Code Sync"]
    SHELL --> SEC["Taste-Builder & Cybersecurity Lab\n(taste-runner.ts + security-lab.ts)"]
    SHELL --> SEO["SEO Diagnostics\nCSV + AGY Fix"]
    SHELL --> YT["YouTube & /brag Studio\nShorts Loop + Launch Video"]

    SEC -->|"Local Project OR External URL"| QA["Playwright + SAST/AST/DAST Audit"]
    SEC -->|"Public Exposure Check"| DORK["Exposure / Google Dork Scanner"]
    SEC -->|"Auto-Launch Docker Desktop"| PENT["PentAGI Docker Security Lab"]
    QA & DORK & PENT -->|"1-Click Remediate"| AGY
```

### Electron IPC & Local Bridges (`desktop-app/electron/`)
- `main.ts` & `preload.ts`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, canonical path containment checks for local image previews and file opening, and `BLOCKED_OPEN_EXTS` protection against launching executables.
- `agy-bridge.ts`: Spawns local `agy --output-format stream-json --add-dir <workspace>` child processes with streaming token/tool events and clean Windows `taskkill /T /F` abort handling.
- `ollama-bridge.ts`: Connects to local **Ollama** models (`localhost:11434`) and syncs configuration with **VS Code (`Roo Code`)** for offline/local coding workflows.
- `security-lab.ts`: Runs **Exposure / Google Dork** checks on target URLs/repos and orchestrates the **PentAGI Docker Security Lab** (`pentagi-lab`, with Docker Desktop status detection and auto-launch).
- `taste-runner.ts`: Executes the local **Taste-Builder** engine (`frontend-taste-stack/bin/taste-beast.mjs`) and **Local/URL Website Tester**, streaming live logs and normalizing `security`, `frontend`, `buildAssets`, and `browser` findings into a structured `TasteReport`.
- `backend-client.ts`: Proxies authenticated REST calls from the desktop renderer to `web-app` using the desktop Firebase session.

### Studio Pages (`desktop-app/src/pages/` & `AppShell.tsx`)
1. **Overview (`HomePage.tsx`)**: Studio telemetry, active workspace selector, `agy` CLI status, and quick launchpad.
2. **AGY Chat (`AgyChatPane.tsx`)**: Direct streaming `agy` CLI conversation bound to the active local repository folder (`--mode`, `--effort`, `--model`, `--conversation`).
3. **Builder & Plan (`BuilderPlannerPage.tsx`)**: 3-Mode Frontend Builder (Taste Stack with React Bits / Vanta.js / R3F recipes), architecture specs, and cloud project sync *(Instagram Reels excluded by design)*.
4. **Taste-Builder & Cybersecurity Lab (`TasteBuilderPage.tsx`)**: Local/URL **Website Tester** switch, SAST/AST/DAST security + responsiveness + UI/UX taste audits, **Exposure / Google Dork** scanner, **PentAGI Docker Lab** launcher, live screenshots, severity filters, and 1-click "Send to AGY" remediation.
5. **Ollama + VS Code (`OllamaPage.tsx`)**: Local Ollama model status, chat/testing, and one-click VS Code (`Roo Code`) integration.
6. **SEO Diagnostics (`SeoPage.tsx`)**: Screaming-Frog-grade crawl diagnostics, pixel-width title/meta checks, CSV export, and direct AGY remediation prompts.
7. **YouTube Studio (`YouTubeStudioPage.tsx`)**: Studio Loop automation controls, pipeline counters, ready/uploaded clip inspector, analytics audit metrics, and `/brag` Launch Video Studio workflows.
8. **Settings (`SettingsPage.tsx`)**: Default local workspace, `agy` CLI path, Taste-Builder binary path, backend URL, dark/light theme toggle, `Ctrl/Cmd+K` Command Palette, and Firebase `AuthModal`.

---

## 8. 3-Block AI Key Bag & Model Routing

Managed in `web-app/src/services/llmService.js` and `web-app/src/services/geminiPoolService.js` (inspectable via `GET /api/keys`):

```mermaid
flowchart LR
    REQ["LLM / Vision Request\n(persona, role, attachments, prompt tokens)"] --> RES["resolveModel()\nChecks MODEL_CAPS + DEAD_MODELS"]
    RES -->|persona = bob| BOB["Block 1: Bob OpenRouter Bag\nBOB_API_KEY + 1st half OPENROUTER_API_KEY1..99\nQueue A (Active) <-> Queue B (Cooldown)"]
    RES -->|persona = builder / seo / clip / reel| BLD["Block 2: Builder OpenRouter Bag\nBUILDER_API_KEY1..99 + 2nd half OPENROUTER_API_KEY1..99\nQueue A (Active) <-> Queue B (Cooldown)"]
    RES -->|Burst / Parallel / Fallback| GEM["Block 3: Gemini Burst Pool\nGEMINI_API_KEY1..30 (+ geminikeys.txt)\nPer-key RPM tracking + daily reset"]
    BOB -.->|Pool exhausted| GEM
    BLD -.->|Pool exhausted| GEM
    GEM -.->|Fallback| BOB
```

- **Capability-Aware `resolveModel()`**: Inspects `MODEL_CAPS` (vision capability, up to 1M context window, cost tier) and `DEAD_MODELS`. Attaching images to a text-only model or exceeding context automatically shifts to a live capable slug.
- **Role Lanes**: `CHAT_MODEL`, `FAST_MODEL`, `WRITER_MODEL`, `REVIEW_MODEL`, `AUDITOR_MODEL`, `RESUME_MODEL`, `REPO_MODEL`, `SEO_MODEL`, `RESEARCH_MODEL`, `VISION_MODEL`, `CHEAP_MODEL`, `BUILDER_MODEL`, `SEO_STRONG_MODEL`, and `STRONG_MODEL`.

---

## 9. Background Automation (`.github/workflows/`)

All 10 workflows run on `ubuntu-latest` GitHub Actions runners:

| Workflow | Trigger / Schedule (UTC) | Target | Purpose |
|---|---|---|---|
| `agent-task.yml` | `workflow_dispatch` | `web-app/src/worker/runAgentTask.js` | `/dump` & `/task` multi-source scraper + RDAP/Wayback/SEO-GEO auditor |
| `tick.yml` | `35 3,9,14,18 * * *` + manual | `POST /api/scheduler/tick` | Processes due reminders & proactive checks |
| `task-pump.yml` | `32 3,9,14,18 * * *` + manual | `/api/builder/tasks/pump`, `/api/seo/pump` | Advances background repo research & scheduled SEO audits |
| `keyword-rankings.yml` | `30 5 * * *` + manual | `POST /api/keywords/refresh-all` | Refreshes GSC / SerpAPI keyword rankings |
| `daily-clipper.yml` | `30 20 * * *` + manual | `POST /api/clips/cron-daily` | Triggers daily multi-niche trending Shorts batch |
| `studio-loop.yml` | `30 0 * * *`, `15 6,8,10,12,14,16 * * *`, `*/30 * * * *` + manual | `POST /api/studio/cron-tick` | Drives autonomous YouTube Studio Loop state machine |
| `youtube-audit.yml` | `30 3,9,14,18 * * *` + manual | `POST /api/clips/cron-audit` | Pulls live Shorts stats & updates niche weights |
| `youtube-clipper.yml` | `workflow_dispatch` | `web-app/src/worker/runClipJob.js` | 4K `yt-dlp` + Vision facecam + FFmpeg ASS karaoke Shorts render & upload |
| `brag-video.yml` | `workflow_dispatch` | `web-app/src/worker/runBragJob.js` | Hyperframes + Chromium + FFmpeg `/brag` launch video render |
| `reel-ingest.yml` | `workflow_dispatch` | `web-app/src/worker/runReelIngest.js` | Ephemeral `yt-dlp` + `ffmpeg` Instagram Reel extraction & cleanup |

---

## 10. Data Models & Storage Architecture

### Firebase Firestore (`users/{SHARED_ADMIN_ID}/...`)

```text
users/{SHARED_ADMIN_ID}/
├── sessions/{sessionId}/messages      # Bob chat history, /dump dedicated task sessions & rolling weekly summaries
├── agentTasks/{taskId}                # /dump & /task queue state, batch order, RDAP/SEO-GEO audits & File Vault links
├── facts/{factId}                     # 5 domain-isolated Memory Hub pillars (habits, main, hackathons, stalker, builder)
├── memoryMonths/{monthId}             # Consolidated monthly memory archives
├── monthlyFiles/{fileId}              # Cloudinary file vault pointers + SHA-256 hashes
├── hackathons/{hackId}                # Tracked hackathons, scraped rules & isolated chat
├── stalking/{profileId}               # Developer Radar dossiers & per-profile chat
├── routines/{routineId}               # Recurring self-prompt routines
├── notifications/{notifId}            # Proactive alerts & delegated task outputs
├── resume_profile/{profileId}         # Candidate profile, GitHub repos, smart links, credentials & build history
├── builderSessions/{sessionId}        # Bob the Builder isolated chats + pinned decisions
├── builderProjects/{sessionId}        # Extracted virtual files for 1-click ZIP download
├── builderTasks/{taskId}              # Background GitHub research queue
├── reelJobs/{jobId}                   # Reel Knowledge Web ingestion job progress
├── reelSources/{sourceId}             # Saved transcripts, OCR & enriched GitHub/web links
├── reelNodes/{nodeId}                 # Mind map entity/concept nodes + userNotes
├── reelEdges/{edgeId}                 # Typed relationships between knowledge nodes
├── websiteTests/{testId}              # Website Tester phases, WebP evidence, findings & PDF link
├── seoSites/{siteId}                  # Crawl metrics, score history, keywordData & SEO chat
├── bragJobs/{jobId}                   # /brag Launch Video Studio job state & media URLs
├── clipJobs/{jobId}                   # Shorts clip job state, plan, schedule slot & YouTube URL
├── clipSettings/config                # Batch limits, regionCode, privacyStatus & nicheWeights
└── studioSettings / studioVideos      # Studio Loop state machine, collected videos & lock metadata
```

### Supabase (Postgres + Public Storage Buckets)
- [`web-app/supabase/brag_schema.sql`](web-app/supabase/brag_schema.sql): `public.brag_jobs` table + RLS deny-anon policy + `brag-videos` public bucket (`100 MiB` limit).
- [`web-app/supabase/clips_schema.sql`](web-app/supabase/clips_schema.sql): `public.clip_jobs` table + RLS deny-anon policy + `clips` public bucket (`100 MiB` limit).

### Cloudinary
- Stores deduplicated Vault documents (`SHA-256`), Website Tester desktop/mobile WebP screenshots, and serves as fallback media storage when Supabase is unconfigured.

---

## 11. Complete REST API Reference

All `/api/*` routes require `Authorization: Bearer <firebase-id-token>` except `/api/health`, `/api/config`, public legal pages (`/privacy`, `/terms`), worker webhooks (`x-worker-secret`), and cron routes (`Authorization: Bearer <CRON_SECRET>`):

| Route Mount | Source File | Capabilities |
|---|---|---|
| `GET /privacy`, `GET /terms` | `server.js` | Public Privacy Policy & Terms of Service pages |
| `GET /api/health`, `GET /api/config` | `server.js` | Service health check & public Firebase Web SDK config |
| `POST /api/auth/set-password`, `/mobile-handoff` | `server.js` | Password setup for `ALLOWED_EMAILS` & custom token minting for mobile handoff |
| `/api/chat`, `/api/sessions` | `chat.js`, `sessions.js` | Multimodal chat, `/dump` & `/task` triggers, proactive greeting, session CRUD & rolling summaries |
| `/api/agent-tasks` | `agentTasks.js` | Autonomous `/dump` & `/task` status list & GitHub Actions `pull`/`complete`/`error` webhooks |
| `/api/hq` | `hq.js` | Aggregated Bob HQ & Builder HQ telemetry (`GET /api/hq/summary`) |
| `/api/memory` | `memory.js` | 5-pillar facts CRUD, bulk page editor, consolidation & monthly archives |
| `/api/files` | `files.js` | Cloudinary SHA-256 upload, view/download/delete & Office/PDF binary generation |
| `/api/resume` | `resume.js` | GitHub/credential ingestion, preferences/job goal, ATS audit, 1-page PDF build & history |
| `/api/hackathons`, `/api/live` | `hackathons.js`, `live.js` | Hackathon tracker, paste-parse, URL scrape, scoped chat, discovery feed & daily briefing |
| `/api/stalking` | `stalking.js` | Developer Radar deep profile crawl & per-profile chat |
| `/api/routines`, `/api/scheduler` | `routines.js`, `scheduler.js` | Recurring self-prompt routines, cron pumps & scheduled reminders |
| `/api/research`, `/api/self-edit` | `research.js`, `selfEdit.js` | URL/GitHub study notes & safe path-restricted self-edit workflow |
| `/api/keys` | `keys.js` | 3-Block Key Bag health, `/verify-models`, `/route-preview`, `/reset` |
| `/api/builder` | `builder.js` | Builder sessions, `/chat`, `/delegate`, `/projects/:id/zip`, `/tasks` & `/tasks/pump` |
| `/api/reel-web` | `reelWeb.js` | Reel ingestion, `/upload-fallback`, `/keys`, `/graph`, node/source CRUD, `/ask-all`, `/nodes/:id/ask` |
| `/api/website-tester` | `websiteTester.js` | Start/list/status/rerun/delete browser QA audits, `/webhook`, `/:id/pdf` |
| `/api/seo`, `/api/keywords` | `seo.js`, `keywords.js` | Cap-free SEO audits, action/fix plans, HTML report, chat, keyword research, GSC & competitors |
| `/api/brag` | `brag.js` | Launch Video (`/brag`) Studio jobs, `/master-prompt`, `/webhook`, rerun & status |
| `/api/clips`, `/api/studio` | `clips.js`, `studio.js` | Single-channel YouTube status, manual/daily Shorts jobs, Studio Loop control, `cron-tick` & response audit |

---

## 12. Design System (`DESIGN.md`)

Unified aesthetic defined in [`DESIGN.md`](DESIGN.md) and applied across Web, Mobile, and Desktop:
- **Design Tokens**: Deep Obsidian / Pitch-Black canvas (`#0b0d10` / `#000000`), elevated slate cards (`#141820`), crisp `1px` hairline borders (`#222733`), and Steel Indigo accent (`#4f7df3`).
- **Typography**: `Space Grotesk` / `Inter` / `Plus Jakarta Sans` UI copy paired with `JetBrains Mono` (`tabular-nums`) for scores, counts, and timestamps.
- **Guardrails**: Zero emojis as UI iconography (vector Lucide/SVG icons only), no neon glows, accessible `focus-visible:ring-2` outlines, `100dvh` layouts, and `4.5:1+` contrast.

---

## 13. Security & Access Control

- **Single-Owner Allowlist**: `ALLOWED_EMAILS` strictly gates `requireAuth` (`web-app/src/middleware/auth.js`) and `/api/auth/set-password`, mapping authorized users to `SHARED_ADMIN_ID`.
- **Timing-Safe Webhook & Cron Auth**: Cron triggers (`CRON_SECRET`) and worker callbacks (`TESTER_WORKER_SECRET`, `REEL_WORKER_SECRET`, `BRAG_WORKER_SECRET`, `CLIP_WORKER_SECRET`) use `crypto.timingSafeEqual` over SHA-256 digests.
- **Zero-Persistence QA Credentials**: Website Tester `authConfig` login/OTP credentials stay transiently in memory until pulled by the worker and are never stored in Firestore.
- **Self-Edit Guardrails**: `selfEditService` enforces `ALLOWED_PATH_PREFIXES`, blocks `.env*`, `auth.js`, `llmService.js`, `package*.json`, `.github/`, and `src/config/`, and automatically rolls back failed syntax/boot checks.
- **Electron Sandboxing**: `desktop-app` isolates renderer context (`sandbox: true`, `contextIsolation: true`) and restricts local file access to active workspace/temp roots.
- **Git Hygiene**: `.gitignore` blocks all `.env*`, Firebase admin JSONs, `google-services.json`, `geminikeys.txt`, `*cookies*.txt`, keys, and build artifacts.

---

## 14. Local Development & Deployment

### Prerequisites
- **Node.js 18+** and npm
- **Firebase Project** (Auth + Firestore)
- **Cloudinary** account (and optional **Supabase** project for `/brag` & `/clips` 100 MiB storage)
- **OpenRouter** / **Google Gemini** API keys
- **Desktop only**: `agy` CLI installed in `PATH` and optional `taste-beast.mjs` (`frontend-taste-stack`)

### Running Locally

```powershell
# 1. Backend API + Web UI (http://localhost:3000)
cd web-app
npm install
Copy-Item .env.example .env   # Fill Firebase, LLM keys, Cloudinary, Supabase, GitHub & YouTube env vars
npm run dev

# 2. Desktop Workstation (Vite :5179 + Electron)
cd desktop-app
npm install
npm run dev

# 3. Mobile Companion (Expo Go / Dev Client)
cd mobile-app
npm install
npx expo start
```

### Building Desktop Windows Package

```powershell
cd desktop-app
npm run typecheck
npm run dist:win   # Outputs portable Windows build under desktop-app/release/
```

### Production Deployment Checklist
1. **Vercel (`web-app`)**: Set Vercel **Root Directory** to `web-app` (configured via `web-app/vercel.json`, which sets `maxDuration: 60` and excludes `src/worker/**`). Add all `.env` variables plus `PUBLIC_BOB_BASE_URL=https://<your-domain>`.
2. **Optional Render Services (`web-app/render.yaml`)**: Deploy `bob-backend-orchestrator` (avoids Vercel 60s timeout for long ticks) and `bob-playwright-tester` (`web-app/Dockerfile.render`) for Docker-based Playwright fallback.
3. **Supabase SQL Setup**: Run [`web-app/supabase/brag_schema.sql`](web-app/supabase/brag_schema.sql) and [`web-app/supabase/clips_schema.sql`](web-app/supabase/clips_schema.sql) in the Supabase SQL Editor.
4. **GitHub Actions Repository Secrets**: Configure `BOB_URL`, `CRON_SECRET`, `TESTER_WORKER_SECRET`, `REEL_WORKER_SECRET`, `BRAG_WORKER_SECRET`, `CLIP_WORKER_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BRAG_BUCKET`, `SUPABASE_CLIPS_BUCKET`, `CLOUDINARY_*`, and optional `IG_COOKIES_B64`.
5. **YouTube Data API v3**: Enable **YouTube Data API v3** in Google Cloud Console for the OAuth credentials behind `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN`.

---

<div align="center">

**Built for one master user. Engineered across Web, Mobile, Desktop, and Cloud Workers.**

</div>
