<div align="center">

# 🤖 BOB — Autonomous AI Companion & Engineering System

**One Node.js backend. One master user. Zero compromise.**
LLM orchestration • Structured memory • File vault • AI Resume/ATS engine • Builder workspace • Live crawlers • Autonomous scheduler • Self-editing • SEO engine

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](#%EF%B8%8F-quickstart)
[![Express](https://img.shields.io/badge/Express-4.19-000000?logo=express&logoColor=white)](#)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)](#)
[![Cloudinary](https://img.shields.io/badge/Cloudinary-Storage-3448C5?logo=cloudinary&logoColor=white)](#)
[![OpenRouter](https://img.shields.io/badge/OpenRouter-Multi--Key%20LLM%20Pool-8A2BE2)](#)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel-black?logo=vercel&logoColor=white)](#%F0%9F%9A%80-deployment-vercel)
[![License](https://img.shields.io/badge/License-ISC-lightgrey)](#)

</div>

---

> Bob is a **single-owner personal engineering system** — not a SaaS template. Every module solves a real daily problem: chat with real context, remember everything, generate production-grade documents, and build a world-class ATS resume in one click.

## Core Capabilities

| # | Module | What it does |
|---|--------|--------------|
| 1 | 💬 **Chat & LLM Orchestration** | Multi-key OpenRouter rotation pool (up to 11 keys) with automatic failover; role-pinned keys; per-task model routing (`WRITER_MODEL`, `REVIEW_MODEL`, `AUDITOR_MODEL`, `VISION_MODEL`, `CHEAP_MODEL`) with capability-based fallback; tool-use + proactive insights |
| 2 | 🧠 **Structured Memory Bank** | Six Firestore-backed memory pillars: Habits & Preferences, Main Memory, Hackathons, Stalker Intelligence, Secret Vault, Builder & Codebase |
| 3 | 📁 **File Vault** | Cloudinary-backed storage with SHA-256 dedup; text extraction from PDF/DOCX/XLSX/code; real binary generation (`.xlsx` `.docx` `.pdf` `.pptx`); multi-file upload + clipboard paste |
| 4 | 🛠️ **Builder Workspace ("Bob the Builder")** | Dedicated persona with isolated key pool/model; reads GitHub repos (public/private) for self-aware context; planning, PRDs & prompt packs from an engineering knowledge base |
| 5 | 🕵️ **Stalker Intelligence** | Deep crawls LinkedIn, GitHub, X, Instagram, portfolio sites; extracts JSON-LD, tech-stack signals, bios |
| 6 | 🏆 **Hackathon Radar & Tracker** | Autonomous discovery feeds (Devpost/Unstop/Devfolio) via Google CSE + LLM enrichment, auto-expiry, live pulse; per-hackathon knowledge docs + scoped chat |
| 7 | ⏰ **Autonomous Routines & Scheduler** | Cron-driven hourly tick (GitHub Actions); reminders, daily routines, proactive notifications from vault/fact changes |
| 8 | 🔧 **Self-Edit Engine** | Bob proposes and logs diffs to its own codebase (`selfEditService`), capped by `SELF_EDIT_MAX_DIFF_CHARS` |
| 9 | 📈 **SEO Beast Engine** | Cap-free parallel crawl of every discoverable page (sitemap-seeded BFS, broken-link + PageSpeed checks, 4-pillar 100-scale scoring, keyword tracking, honest blocked-site detection, self-healing re-audit pump); multi-key AI analysis → Hinglish summary, action plan, deployable fix plan, HTML report |
| 10 | 📄 **Autonomous Resume Builder & ATS 100/100 Engine** | Flagship module — full autonomous pipeline: multi-source evidence ingestion (GitHub repos, credentials vault, marksheets, coding platforms), Google X-Y-Z action bullets, strict 1-page single-column PDFKit layout with hanging indents, and deterministic 100/100 ATS self-healing audit |
| 11 | ⚡ **Enhanced Clipboard & Multi-File** | SHA-256 dedup, multi-file clipboard paste, multi-chip preview UI, multi-modal vision/doc ingestion in `/api/chat` |

## Architecture (Condensed)

```
bob-backend/
├── src/
│   ├── server.js          # Express entrypoint, security headers, route mounting
│   ├── config/            # firebase.js, cloudinary.js
│   ├── middleware/auth.js # Firebase ID token verification (requireAuth)
│   ├── routes/            # 18 route groups (thin: parse + respond)
│   └── services/          # 35+ service modules (fat: business logic)
├── public/                # Frontend SPA (vanilla HTML5 + JS + CSS)
├── AI-Website-Engineering-System/  # Bob the Builder's reference playbooks
├── AGENTS.md              # Working rules (git workflow, etc.)
├── .env.example           # Full env var reference
├── vercel.json
└── package.json
```

**Design principles**
- 🧍 **Single-owner** — assumes one master user, so features stay radical and opinionated
- 🔥 **Firestore = source of truth** — everything lives in `users/{userId}/...`
- ☁️ **Cloudinary for binaries** — dedup'd via SHA-256, Firestore holds pointers
- 🧩 **Thin routes, fat services** — business logic is unit-testable in `src/services/`
- ⏱️ **Cron-by-call** — GitHub Actions hits authenticated tick endpoints; no always-on process

**Request lifecycle** — every call: `HTTPS + Bearer idToken → CORS/security headers → Firebase token verify → route → service (LLM/storage as needed) → Firestore/Cloudinary → JSON`.

## 🌟 Flagship: Autonomous Resume Builder & ATS 100/100 Engine

Complete autonomous ATS resume production pipeline: scattered multi-source evidence in → guaranteed one-page, ATS 100/100, Hiration 95%+ compliant PDF out.

```
Evidence Ingestion (GitHub deep repo crawl, OCR documents vault,
                   marksheets, certificates, smart links, coding stats)
   → Domain & Versatility Selection (cross-domain selection, flagship ranking,
       dedup guards, 100% unique Google X-Y-Z action verbs)
   → Strict PDFKit Single-Column Layout (hanging-indent bullets, 
       no right-margin overflow, clickable URI annotations, guaranteed 1 page)
   → Deterministic 100/100 ATS Audit & Auto-Heal (Check 1-12 deterministic rules,
       anti-nominalization, % metric coverage, zero repeated verbs, auto-repair loop)
```

**Highlights**
- **Multi-Source Evidence Ingestion (`resumeIngestionService`)**: Deep GitHub profile inspection (original owned repos, star count, deep README/package.json stack extraction), OCR document processing for educational marksheets and official credentials (with automatic participation-only filtering and hackathon classification), plus LeetCode/Codeforces rating value gates.
- **Versatile Selection & Google X-Y-Z Action Bullets (`resumeSelectionEngine`)**: Selects top non-overlapping flagship repositories spanning distinct technical domains. Enforces Google's X-Y-Z formula ("Accomplished [X] as measured by [Y]% by doing [Z]") with **100% unique starting action verbs** across the entire resume (`Engineered`, `Architected`, `Developed`, `Built`, `Optimized`, `Automated`, `Designed`, `Implemented`, `Accelerated`, `Spearheaded`, `Delivered`) and eliminates filler adverbs and weak nominalizations.
- **Pixel-Perfect Single-Column ATS Layout (`resumePdfCompiler`)**: PDFKit compiler that guarantees a single-page output. Uses dedicated hanging-indent bullet rendering (`renderBulletItem`) to prevent mid-word line overflows, with embedded clickable URI annotations for all live demo links and profile footprints.
- **Deterministic 100/100 ATS Self-Healing Loop (`resumeAuditEngine` & `resumeBuilderService`)**: Evaluates 12 rigorous deterministic checks (contact footprint, education chronology, hard technical skill clusters, quantified metric coverage $\ge 80\%$, verb uniqueness, and link accessibility). If score drops below threshold, the spec automatically heals and re-compiles until perfect.
- **Resume Notes & Directives ("Teach Bob")**: Free-text master instructions with deterministic directives to promote projects to experience, substitute repositories, or tune skill taxonomies.

**API Surface**:
- `POST /api/resume/autonomous/generate` — End-to-end autonomous build from ingested evidence
- `GET /api/resume/autonomous/download` — Direct 1-page ATS PDF download
- `POST /api/resume/autonomous/audit` — Standalone ATS audit report & score breakdown
- Legacy & Profile endpoints: `POST /api/resume/generate`, `/download-direct-pdf`, `/analyze`, `/analyze-generated`, `/download-audit-pdf`; `GET` `/profiles`, `/profile`, `/smart-links`; `POST` `/profile/sync/github`, `/upload/documents`.

## Deep Dives (short versions)

### 🏆 Hackathon Radar & Auto-Discovery
**Discovery:** Google CSE (Devpost/Unstop/Devfolio) → `quickCseFilter` → `llmFilterCse` (relevance scoring) → enrichment (deadline/prize/team/mode) → up to 10 cards, auto-expire.
- Cadence ~4 days (`DISCOVERY_INTERVAL_MS`), 15s per scrape, toggle persists
- `GET /api/live/pulse` → `{totalDiscovered, active, enabled, nextRunAt, lastRunAt}`
- **Tracker + scoped chat:** each hackathon holds `knowledge{summary, dates, prizes, links}`, participation flags, own session; `refreshKnowledge` re-scrapes but protects user-set dates; parses pasted announcements

### 🛠️ Bob vs. Bob the Builder & AI-WEOS System
Bob uses a strict dual-brain architecture designed to keep personal life context separate from deep software engineering:

| Dimension | 🤖 Bob (Personal Engineering Companion) | 🏗️ Bob the Builder (CTO / Architect) |
|---|---|---|
| **Identity & Scope** | Daily driver: routines, secret vault, stalking, resumes, live radar, general chat | Senior Technical Co-Founder & Principal Fullstack Architect |
| **Firestore Isolation** | `users/{uid}/sessions`, `memory/...`, `resume_profile/...` | `users/{uid}/builderSessions`, `builderProjects` (Zero crosstalk) |
| **Key & Model Pool** | Rotates standard OpenRouter pool (`BOB_API_KEY`) | Isolated dedicated key/model (`BUILDER_API_KEY`, `BUILDER_MODEL`) |
| **Context & Rules** | Ingests personal facts, habits, stalking profiles, vault items | Ingests `AI-Website-Engineering-System/` playbooks + GitHub repo code |
| **Cross-Query Bridge** | Serves personal requests directly | Can query Bob's memory via ````bobquery ...```` blocks when personal links/accounts are needed |

**How Master Uses Bob the Builder (2-Phase Workflow):**
1. **Phase 1: Architecture & Brainstorming (Default)** — Bob the Builder never blindly dumps code first. He acts as an elite CTO: analyzes project taxonomy, injects relevant `02_Industry_Systems/*.md` playbooks, recommends design systems (exact HEX palettes, font pairs, spacing), evaluates tech stacks, plans DB schemas, and aligns on technical decisions.
2. **Phase 2: Code Generation (Explicit Trigger Only)** — Triggered *only* when Master explicitly says `"code banao"`, `"start building"`, or `"generate prompt pack"`. Builder outputs full, runnable, production files using ````<lang> filename=<path>```` blocks (no `// TODO` placeholders), complete `package.json`, and DB models.
3. **Automated Pack Extraction & ZIP Export** — Backend parser (`extractPackFiles`) captures virtual files from chat, saves them under `builderProjects`, and allows 1-click ZIP generation and download (`GET /api/builder/sessions/:id/zip`).
4. **Autonomous Background Research Tasks** — Intent detector (`detectTaskIntent`) spawns asynchronous GitHub repo crawling and research tasks (`builderTaskService`), with status queries and automatic task summarization.

### 📈 SEO Beast Engine
**Crawl:** sitemap-seeded BFS (12 parallel fetches, 9s each) → every discovered page up to a wall-clock deadline (90s new / 110s re-audit, memory-guarded at 10K pages). Cheerio on-page audit: title/meta/H1, word count, dup detection, thin-content & orphan detection.
**Honest blocked sites:** non-200 homepage → `siteAccessible:false`, zero-fabricated score, no LLM pass, deterministic "fix access first" note. Never scores a 403 page or invents CWV numbers.
**Scoring:** `round((technical + onpage + content + links)/4)`, each capped at 100; mobile PageSpeed + broken-link probe.
**Parallel LLM diagnostics** (`callLLMParallel` → `geminiPoolService.runParallelGemini`): one task per issue category (load-balanced, `concurrencyPerKey=2`), ≤6 merged recommendations; 3-panelist action plan (Executive/Sprint/Architecture → 95/100 target); per-key in-flight + 60s quarantine on 429, model-try chain (`gemini-3.1-flash-lite` → `gemini-3.8-flash` → `gemini-2.5-flash-lite` → `gemini-2.5-flash`), OpenRouter fallback.
**Pump:** `POST /api/seo/pump` runs `processDueReAudits(3)` concurrently, 30-min stall guard, per-site `history{score, delta, at}`.
**Outputs:** action plan, deployable fix plan, self-contained HTML report (incl. crawl line), isolated audit-aware chat.

## Services Reference (key)

| Service | Responsibility |
|---|---|
| `llmService.js` / `geminiPoolService.js` | OpenRouter orchestration + multi-key Gemini pool with parallel dispatch & failover |
| `resumeBuilderService.js` / `resumePdfCompiler.js` | Flagship autonomous resume pipeline: multi-source orchestration, 1-page PDFKit compiler with hanging indents |
| `resumeSelectionEngine.js` / `resumeAuditEngine.js` | Flagship domain selection, unique Google X-Y-Z action bullets & deterministic 100/100 ATS self-healing audit |
| `resumeIngestionService.js` / `resumeStoreService.js` | OCR document parsing, GitHub profile crawler, credentials filtering & profile persistence |
| `fileService.js` / `documentReaderService.js` / `documentGenerator.js` | Cloudinary + SHA-256 dedup; text extraction; real office-file generation |
| `developerPlatformsService.js` | LeetCode / Codeforces / HackerRank / DEV.to extraction |
| `memoryService.js` / `behaviorEngine.js` / `proactiveAdvisor.js` | Memory pillars; trait detection; proactive notifications |
| `stalkingService.js` / `crawlerService.js` / `repoService.js` | Deep dossiers; generic scraping; GitHub repo reading |
| `builderService.js` (+ knowledge/task) | Bob the Builder persona |
| `selfEditService.js` | Self-edit propose/diff/history |
| `hackathonService.js` / `hackathonDiscoveryService.js` | Hackathon tracker + discovery feeds |
| `seoService.js` | Cap-free parallel crawl + 4-pillar scoring + multi-key LLM analysis |
| `routineService.js` / `schedulerService.js` / `statsService.js` | Routines, cron tasks, usage stats |

## API Endpoints

All `/api/*` routes (except `/api/health` and `/api/config`) require `Authorization: Bearer <firebase-id-token>`.

| Route | Purpose |
|---|---|
| `POST /api/auth/set-password` | Set/reset password for allow-listed email |
| `/api/chat` • `/api/sessions` | LLM chat w/ tool-use + streaming • sessions/history |
| `/api/memory` | CRUD for structured facts/memory |
| `/api/files` | Upload/view/download/delete/generate office files |
| `/api/research` | Crawl & LLM-analyze any URL |
| `/api/secret` | PIN-protected vault |
| `/api/notifications` | Proactive notifications |
| `/api/scheduler` • `/api/routines` | Cron tick + reminders • daily routines |
| `/api/live` | Weather/news/stocks + Hackathon Radar pulse |
| `/api/builder` | Bob the Builder workspace |
| `/api/hackathons` | Tracker + parse/scrape/knowledge/chat |
| `/api/stalking` | Profile list + deep crawl |
| `/api/hq` | Aggregated dashboard summary |
| `/api/self-edit` | Self-edit history/diffs |
| `/api/keys` | Anonymized OpenRouter key health |
| `/api/seo` | SEO audit/action plan/fix plan/report/chat |
| `/api/resume` | AI Resume & ATS Engine (see flagship) |

## Data Model

```
users/{userId}/
├── resume_profile/{profileId}    # personal, education, experience, projects[],
│                                  # skills, codingHandles/stats, certifications[],
│                                  # githubProjects[], smartLinks[], resumeNotes
├── sessions/{sessionId}
├── memory/...                    # 6 memory pillars
├── files/{fileId}                # Cloudinary pointer + SHA-256 hash + metadata
├── routines/...  notifications/...  seo_sites/...
```

## 🚀 Quickstart

```
git clone https://github.com/nikhilrawat2005/BoB.git
cd bob-backend && npm install
cp .env.example .env   # fill Firebase, Cloudinary, OpenRouter (see example)
npm run dev            # or npm start
```

Visit `http://localhost:3000`. Pure-logic services (incl. the offline PDF engine) run fine without Firebase keys in dev.

**Key env vars:** `OPENROUTER_API_KEY1..11`, `WRITER_MODEL`, `REVIEW_MODEL`, `AUDITOR_MODEL`, `VISION_MODEL`, `CHEAP_MODEL`, `GEMINI_API_KEY1+`, `ALLOWED_EMAILS`, `CRON_SECRET`, `SECRET_VAULT_PIN`. See `.env.example` for the full annotated reference.

## 🚢 Deployment (Vercel)

`git push origin main` → import repo in Vercel → copy every `.env` var → deploy → set `CRON_SECRET` in Vercel + GitHub Actions secrets → `tick.yml` calls the scheduler/SEO tick endpoints hourly.

> ⚠️ On serverless, the OpenRouter key pool is per-instance — prefer role-pinned keys (`BOB_API_KEY`, `CENTER_API_KEY`, `BUILDER_API_KEY`) and keep function memory/timeout generous for PDF + LLM calls.

## 🔐 Security Notes

- **Never commit `.env` or service-account JSON** — only `.env.example` placeholders. A leaked key = rotate immediately (Firebase Console → Settings → Service Accounts)
- `ALLOWED_EMAILS` is the single gate for `/api/auth/set-password` — keep tight
- `/api/keys` reports health only, never raw values
- `CRON_SECRET` protects tick endpoints; `SECRET_VAULT_PIN` gates the vault

## 📜 Project Rules

See `AGENTS.md`: commit after every change set → push `origin/main`; never commit `.env` (only `.env.example`); agents read `AI-Website-Engineering-System/` playbooks before building.

---

<div align="center">

**Built for one master user. Engineered like production.**

</div>