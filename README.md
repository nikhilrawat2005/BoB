# Bob & Builder Monorepo (`BoB`)

**One shared backend. Three purpose-built apps.**  
Bob & Builder is structured as a three-client monorepo so each platform stays focused, fast, and clutter-free—exposing only the workflows that belong on that device while sharing a single Express + Firebase + Supabase backend.

```text
bob-and-builder/
├── web-app/        # Express API backend (for all 3 apps) + streamlined Web UI (Vercel)
├── mobile-app/     # Expo / React Native pocket companion (Android & iOS)
├── desktop-app/    # Windows Electron local workstation powered by `agy` CLI
└── .github/        # Scheduled & on-demand 16 GB worker pipelines (Actions)
```

---

## 🎯 How Features Are Distributed Across Apps

Instead of cramming every experimental tool into every screen, user-facing modules are intentionally separated by where they work best:

| Capability | 🌐 `web-app` (Web UI) | 📱 `mobile-app` (Expo) | 🖥️ `desktop-app` (Electron) | ⚙️ `web-app/src` (Shared API) |
|---|:---:|:---:|:---:|:---:|
| **AI Chatbot & Sessions** | ✅ Bob Chat | ✅ Mobile Chat | ✅ `agy` CLI Chat | `/api/chat`, `/api/sessions` |
| **Bob HQ Cards** *(Keys, Hackathons, Dev Radar, Routines, Memory, Files, Live Radar)* | ✅ Bob HQ | ✅ Mobile Screens | — *(focused on dev/studio)* | `/api/hq`, `/api/*` |
| **YouTube Automation & Shorts Studio** | ✅ Automate HQ | — | ✅ YouTube Studio | `/api/clips`, `/api/studio` |
| **YT Cookies → Base64 Manager** | ✅ Automate HQ | — | — | Client-side converter |
| **Reel Knowledge Web** *(IG Reels → Mind Map)* | ✅ Automate HQ | ✅ Share-Intent + Map | ❌ Excluded by design | `/api/reel-web` |
| **Resume Audit & 1-Page ATS Builder** | — | ✅ Resume Screen | — | `/api/resume` |
| **SEO & Keyword Diagnostics** | — | ✅ SEO Screen | ✅ SEO Diagnostics | `/api/seo`, `/api/keywords` |
| **Builder & Planning** | — | ✅ Builder Screen | ✅ Builder & Plan *(local repo)* | `/api/builder` |
| **Taste-Builder / Autonomous Website QA** | — | — | ✅ Taste-Builder Lab | `/api/website-tester` |
| **Launch Video (`/brag`) Studio** | — | — | ✅ Video Studio | `/api/brag` |

> **Why keep all `/api/*` routes in `web-app/`?**  
> `web-app/` serves a dual role: it hosts the lightweight Web UI on Vercel **and** acts as the central REST API for both `mobile-app` and `desktop-app`. Removing a card from the Web UI keeps the browser clean while keeping every mobile and desktop API endpoint fully operational.

---

## 🌐 1. `web-app/` — Central Backend + Streamlined Web UI

**Role:** Everyday cloud dashboard, YouTube/Reels automation control center, cookie refresh utility, and the shared Express API server (`web-app/src/server.js`).

### Web UI Scope (`web-app/public/`)
The Web UI has two top-level workspaces (`#hq-switch`) alongside the unified **Bob Chatbot**:
- **🧑 Bob HQ (`Bob HQ`)**
  - **Keys Limit** — OpenRouter & Gemini pool health and usage monitoring (`/api/keys`)
  - **Hackathons** — Tracked competitions, deadlines, and isolated hackathon chat (`/api/hackathons`)
  - **Developer Radar** — Profile intelligence and stack tracking (`/api/stalking`)
  - **Routines** — Automated recurring prompts and tasks (`/api/routines`)
  - **Memory** — 5-pillar persistent memory editor and monthly archives (`/api/memory`)
  - **Files** — SHA-256 deduplicated Cloudinary File Vault + document generation (`/api/files`)
  - **Hackathon Radar** — Automated Devpost / Unstop / Devfolio discovery feed (`/api/live`)
- **⚡ Automate HQ (`Automate HQ`)**
  - **YouTube Automate Studio** — Channel status, niche weights, batch runs, and scheduled Shorts pipeline (`/api/clips`, `/api/studio`)
  - **Reel Knowledge Web** — Instagram Reel ingestion & Obsidian-style knowledge graph (`/api/reel-web`)
  - **YT Cookies → Base64** — Quick Netscape `cookies.txt` to UTF-8 Base64 converter for `YT_COOKIES_B64`

### Shared Express Backend (`web-app/src/`)
Serves static `public/` assets plus all API routes used across Web, Mobile, and Desktop:
- Core & HQ: `/api/health`, `/api/config`, `/api/auth/set-password`, `/api/hq`, `/api/chat`, `/api/sessions`, `/api/memory`, `/api/files`, `/api/research`, `/api/scheduler`, `/api/live`, `/api/hackathons`, `/api/stalking`, `/api/routines`, `/api/keys`, `/api/self-edit`
- Mobile & Desktop Suites: `/api/builder`, `/api/resume`, `/api/seo`, `/api/keywords`, `/api/website-tester`, `/api/reel-web`, `/api/brag`, `/api/clips`, `/api/studio`

---

## 📱 2. `mobile-app/` — Pocket Companion & On-the-Go Audits

**Role:** Expo / React Native companion app (`bob-mobile`) built for quick mobile access, receiving shared Instagram Reels directly from your phone, and checking resumes or SEO on the go.

### Included Screens (`mobile-app/src/screens/`)
- **Chat & Sessions:** `ChatScreen.tsx`, `SessionsScreen.tsx`, `LoginScreen.tsx`
- **Reel Knowledge Web (`ReelWebScreen.tsx`):** Native `expo-share-intent` integration (`src/lib/shareHandler.ts`) so sharing an Instagram Reel to Bob on your phone immediately queues ingestion into your cosmic mind map (`ReelCosmicMap.tsx`, `ReelNodeReaderModal.tsx`, `ReelGrandChatModal.tsx`).
- **Resume Audit & Builder (`ResumeScreen.tsx`):** Upload/audit resumes, view structured ATS findings (`ResumeAuditReportView.tsx`), sync GitHub/links, and compile 1-page ATS PDFs.
- **SEO & Research (`SeoScreen.tsx`, `ResearchScreen.tsx`):** Run site SEO audits and inspect URL/repo research from mobile.
- **Companion HQ (`HQScreen.tsx`):** `BuilderScreen.tsx`, `HackathonsScreen.tsx`, `LivePulseScreen.tsx`, `StalkerScreen.tsx`, `MemoryScreen.tsx`, `FileVaultScreen.tsx`, `KeysScreen.tsx`.

---

## 🖥️ 3. `desktop-app/` — Local-First Windows Studio Workstation

**Role:** Electron + React + Tailwind workstation (`Bob Studio`) powered locally by the **`agy` CLI** for engineering tasks that need direct filesystem, terminal, and local repo access.

### Included Tabs (`desktop-app/src/pages/` & `AppShell.tsx`)
1. **Overview (`HomePage.tsx`)** — Workspace launcher, `agy` CLI status, and studio entry points.
2. **AGY Chat (`AgyChatPane.tsx`)** — Direct local agent conversation tied to your selected project folder.
3. **Builder & Plan (`BuilderPlannerPage.tsx`)** — Local engineering planning and architecture workspace *(without Instagram Reels)*.
4. **Taste-Builder (`TasteBuilderPage.tsx`)** — QA & security testing lab backed by the autonomous website tester pipeline.
5. **SEO Diagnostics (`SeoPage.tsx`)** — Screaming Frog-style SEO auditor with pixel-width title/meta checks, issue matrix, and CSV export.
6. **YouTube Studio (`YouTubeStudioPage.tsx`)** — YouTube Automation controls, channel audit, and `/brag` launch video studio workflows.
7. **Settings (`SettingsPage.tsx`)** — Default local workspace folder, backend URL, theme toggle (`dark`/`light`), and Firebase / `/api/auth/set-password` account linking (`AuthModal.tsx`).

---

## ⚙️ 4. Background Automation (`.github/workflows/`)

Heavy compute jobs (Playwright headless Chromium, `yt-dlp`, FFmpeg 4K rendering, Hyperframes video builds, and scheduled crons) run on GitHub Actions runners and write results back to Firestore / Supabase:
- `daily-clipper.yml`, `youtube-clipper.yml`, `youtube-audit.yml`, `studio-loop.yml` — YouTube Shorts discovery, rendering & channel audit
- `reel-ingest.yml` — Instagram Reel transcription & knowledge graph extraction
- `website-tester.yml` — Autonomous Playwright browser QA worker
- `brag-video.yml` — Hyperframes `/brag` launch video rendering
- `keyword-rankings.yml`, `briefing.yml`, `task-pump.yml`, `tick.yml` — SEO rankings, morning briefings, routines & scheduler ticks

---

## 🚀 Deployment & Local Development

### Vercel Deployment (`web-app/`)
In **Vercel → Project Settings → General**:
1. Set **Root Directory** to `web-app`.
2. Enable **Skip deployments when there are no changes to the root directory or its dependencies** *(or use Ignored Build Step: `git diff --quiet HEAD^ HEAD -- web-app/`)*.

### Running Locally

```powershell
# 1. Web App & Backend API
cd web-app
npm install
npm run dev

# 2. Desktop App (Electron + Vite)
cd desktop-app
npm install
npm run dev

# 3. Mobile App (Expo)
cd mobile-app
npm install
npm start
```
