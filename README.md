# Bob & Builder Monorepo (`BoB.git`)

Unified workspace for your personal AI, automation, and developer studio across three platforms:

- **`web-app/`** — Express backend + Web UI (Bob HQ dashboard cards, YouTube Automation & Reels, Cookies manager, Chatbot). Deployed on Vercel with **Root Directory = `web-app`**.
- **`mobile-app/`** — Expo / React Native companion app (Chatbot, Reel Knowledge Web, Resume Audit & Builder, SEO).
- **`desktop-app/`** — Local-first Windows Electron workstation powered by **`agy` CLI** (Builder & Planning without IG Reels, **Taste-Builder** QA/Security lab, SEO Diagnostics, `agy` Chatbot, and YouTube Automation + Audit + Video Studio).

## Vercel Monorepo Configuration
In **Vercel → Project Settings → General**:
1. Set **Root Directory** to `web-app`.
2. *(Optional)* In **Git → Ignored Build Step**, use:
   ```bash
   git diff --quiet HEAD^ HEAD -- web-app/
   ```
   so commits limited to `desktop-app/` or `mobile-app/` do not trigger unnecessary web deploys.

## Running Desktop App Locally
```powershell
cd desktop-app
npm install
npm run dev
```
