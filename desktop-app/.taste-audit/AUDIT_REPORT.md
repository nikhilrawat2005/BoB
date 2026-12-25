# Taste Beast Security, Taste, 3D & Multi-Device Audit Report

- **Project:** `bob-desktop-app` (React)
- **Timestamp:** 2026-12-25T11:50:30.628Z
- **Overall Readiness Score:** **84/100**
  - Security Posture: **96/100**
  - Frontend Taste, 3D & A11y: **61/100**
  - Responsive (Mobile / Tablet / Laptop): **88/100**
- **Severity Summary:** Critical: 0, High: 0, Medium: 31, Low: 4, Info: 0

---

## Regression Diff (vs 2026-12-25T11:49:53.379Z)

- **Score Deltas:** Overall +2, Security +0, Taste/A11y +6, Responsive +0
- **Resolved Findings:** 2
- **New Findings:** 0 (0 CRITICAL/HIGH)

---

## 1. Project Intelligence & Tailored Blueprint

- **Design Read:** Reading this as: existing production app/redesign in the Developer Tools / Cloud / Infrastructure domain, leaning toward vercel or linear.app tokens with Tailwind CSS and restrained motion.
- **Detected Niche:** Developer Tools / Cloud / Infrastructure
- **Recommended Dials:** `DESIGN_VARIANCE=7`, `MOTION_INTENSITY=6`, `VISUAL_DENSITY=4`
- **Recommended DESIGN.md Preset:** vercel or linear.app
- **Recommended 3D Architecture:** Tier B (cobe <5KB edge globe) + Tier A exploded architecture depth layers
- **Traps to Avoid:** Fake terminal divs, purple-cyan neural net cliches, or unrequested v0.1 badges.

### 3-Beat Scroll Storyboard
- 0% Hook: Asymmetric split hero pairing tight technical headline with interactive cobe edge network.
- 15%-75% Spatial Transformation: Scroll-linked Z-axis layer separation (Client -> Edge -> Storage).
- 75%-100% Resolution: Real interactive code/preview stage settling into single-intent CTA.

### Individual Device Architecture Plan (Mobile / Tablet / Laptop)
- **Mobile (375x812 (coarse pointer, touch)):**
  - Single-column stack (grid-cols-1) with px-4 container padding and zero horizontal overflow.
  - Minimum 44x44px hit targets on all buttons, nav links, and form inputs; touch-action: manipulation.
  - Use min-h-[100dvh] (never h-screen) and env(safe-area-inset-*) for notched screens.
  - Collapse heavy 3D tilt/hover shaders to static high-res visual or gentle touch-safe motion; respect user zoom.
- **Tablet (768x1024 portrait & 1024x768 landscape):**
  - Dedicated md:grid-cols-2 intermediate grids (never squeeze 3-4 desktop columns onto 768px).
  - Verify top nav fits on 1 clean line or transitions gracefully to drawer at <1024px without wrapping.
  - Keep comfortable reading measure (max-w-[65ch]) and spacious interactive controls for both touch and trackpad.
- **Laptop (1280x800 & 1440x900 (fine pointer)):**
  - Asymmetric split hero (50/50 or 7/5) fitting cleanly above the fold (pt-24 max, single-line nav <= 80px, CTA never wraps).
  - Asymmetric Bento grids with visual diversity and zero empty trailing grid cells.
  - Full subtle cursor physics (SpotlightCard, MagneticButton) via useMotionValue + 60fps GPU transforms.

### Predicted Mistakes & Risk Forecast
- **Flat Static Sections vs Over-Engineered Heavy 3D**
  - *Why it fails:* Adding full Three.js bundles when Tier A CSS 3D / cobe suffices inflates LCP past 2.5s on mobile 4G connections.
  - *Prevention:* Use Tier A PerspectiveCard3D / ScrollDepthStage or <5KB cobe before reaching for full R3F.
- **iOS Safari Address-Bar Viewport Jump**
  - *Why it fails:* 100vh / h-screen recalculates height when the mobile URL bar collapses on scroll, causing layout shifts.
  - *Prevention:* Use min-h-[100dvh] across all full-viewport hero and modal containers.

---

## 2. Security Findings (SAST + Live White-Hat Probes) (2)

- **[LOW] AST-CLIENT-TABNABBING** - `src/pages/YouTubeStudioPage.tsx:816` (Client Security)
  - **Issue:** External <a target="_blank"> missing rel="noopener noreferrer"
  - **Evidence:** `<a target="_blank">`
  - **Fix:** Add rel="noopener noreferrer" to prevent reverse tabnabbing.
- **[LOW] CLIENT-TABNABBING** - `src/pages/YouTubeStudioPage.tsx:818` (Client Security)
  - **Issue:** External target="_blank" link missing rel="noopener noreferrer"
  - **Evidence:** `target="_blank"`
  - **Fix:** Add rel="noopener noreferrer" to all target="_blank" anchor elements.

## 3. Frontend Taste, 3D, Motion & Responsive Code Findings (33)

- **[MEDIUM] RESP-H-SCREEN** - `src/App.tsx:53` (Responsive / Mobile)
  - **Issue:** 100vh class (h-screen / min-h-screen) causes viewport height jumps on mobile browsers
  - **Evidence:** `className="h-screen w-screen flex items-center justify-center text-xs font-mono"`
  - **Fix:** Replace h-screen / min-h-screen with min-h-[100dvh].
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/components/AgyChatPane.tsx:468` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full resize-none bg-transparent outline-none text-[13.5px]"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/components/AgyChatPane.tsx:477` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="px-2 py-1 rounded border text-xs font-medium outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/components/AgyChatPane.tsx:493` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="px-2 py-1 rounded border text-xs font-medium outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] AST-A11Y-CLICKABLE-DIV** - `src/components/AppShell.tsx:329` (Accessibility)
  - **Issue:** Interactive <div onClick> used without semantic <button> or role/keyboard handler
  - **Evidence:** `<div onClick={...}>`
  - **Fix:** Use <button type="button"> for actions or <a href> for navigation.
- **[MEDIUM] AST-A11Y-CLICKABLE-DIV** - `src/components/AppShell.tsx:333` (Accessibility)
  - **Issue:** Interactive <div onClick> used without semantic <button> or role/keyboard handler
  - **Evidence:** `<div onClick={...}>`
  - **Fix:** Use <button type="button"> for actions or <a href> for navigation.
- **[MEDIUM] RESP-H-SCREEN** - `src/components/AppShell.tsx:89` (Responsive / Mobile)
  - **Issue:** 100vh class (h-screen / min-h-screen) causes viewport height jumps on mobile browsers
  - **Evidence:** `className="flex h-screen w-screen overflow-hidden"`
  - **Fix:** Replace h-screen / min-h-screen with min-h-[100dvh].
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/components/AuthModal.tsx:60` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/components/AuthModal.tsx:76` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/SeoPage.tsx:135` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="flex-1 px-2.5 py-1.5 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] TASTE-EM-DASH** - `src/pages/SeoPage.tsx:178` (Taste / Typography)
  - **Issue:** Forbidden em-dash or en-dash character found
  - **Evidence:** `{score ?? '—'}`
  - **Fix:** Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
- **[MEDIUM] TASTE-EM-DASH** - `src/pages/SeoPage.tsx:214` (Taste / Typography)
  - **Issue:** Forbidden em-dash or en-dash character found
  - **Evidence:** `{activeSite.audit?.score ?? activeSite.score ?? '—'}/100`
  - **Fix:** Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/SettingsPage.tsx:103` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="flex-1 px-3 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/SettingsPage.tsx:55` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/SettingsPage.tsx:72` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/SettingsPage.tsx:87` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/TasteBuilderPage.tsx:146` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="flex-1 px-3 py-1.5 rounded-md border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/TasteBuilderPage.tsx:177` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] TASTE-EM-DASH** - `src/pages/TasteBuilderPage.tsx:246` (Taste / Typography)
  - **Issue:** Forbidden em-dash or en-dash character found
  - **Evidence:** `{report.overallScore ?? '—'}`
  - **Fix:** Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/TasteBuilderPage.tsx:316` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="px-2 py-1 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] AST-A11Y-ICON-BUTTON-LABEL** - `src/pages/YouTubeStudioPage.tsx:350` (Accessibility)
  - **Issue:** Icon-only <button> lacks aria-label for screen readers
  - **Evidence:** `<button>...</button>`
  - **Fix:** Add aria-label="Descriptive action" on icon-only buttons.
- **[MEDIUM] AST-A11Y-ICON-BUTTON-LABEL** - `src/pages/YouTubeStudioPage.tsx:376` (Accessibility)
  - **Issue:** Icon-only <button> lacks aria-label for screen readers
  - **Evidence:** `<button>...</button>`
  - **Fix:** Add aria-label="Descriptive action" on icon-only buttons.
- **[MEDIUM] AST-A11Y-ICON-BUTTON-LABEL** - `src/pages/YouTubeStudioPage.tsx:407` (Accessibility)
  - **Issue:** Icon-only <button> lacks aria-label for screen readers
  - **Evidence:** `<button>...</button>`
  - **Fix:** Add aria-label="Descriptive action" on icon-only buttons.
- **[MEDIUM] TASTE-EM-DASH** - `src/pages/YouTubeStudioPage.tsx:500` (Taste / Typography)
  - **Issue:** Forbidden em-dash or en-dash character found
  - **Evidence:** `{stats.avgScore ?? '—'}`
  - **Fix:** Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
- **[MEDIUM] RESP-NO-MOBILE-COLLAPSE** - `src/pages/YouTubeStudioPage.tsx:517` (Responsive / Mobile)
  - **Issue:** Multi-column grid lacks explicit mobile single-column base (grid-cols-1)
  - **Evidence:** `<div className="grid grid-cols-5 gap-2">`
  - **Fix:** Start with grid-cols-1 for mobile (<768px), add md:grid-cols-2 for tablet, and lg:grid-cols-* for laptop.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/YouTubeStudioPage.tsx:672` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] RESP-NO-MOBILE-COLLAPSE** - `src/pages/YouTubeStudioPage.tsx:681` (Responsive / Mobile)
  - **Issue:** Multi-column grid lacks explicit mobile single-column base (grid-cols-1)
  - **Evidence:** `<div className="grid grid-cols-3 gap-2">`
  - **Fix:** Start with grid-cols-1 for mobile (<768px), add md:grid-cols-2 for tablet, and lg:grid-cols-* for laptop.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/YouTubeStudioPage.tsx:687` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-2 py-1.5 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/YouTubeStudioPage.tsx:704` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-2 py-1.5 rounded border text-xs outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/YouTubeStudioPage.tsx:726` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-2 py-1.5 rounded border text-xs font-mono outline-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[MEDIUM] A11Y-OUTLINE-NONE** - `src/pages/YouTubeStudioPage.tsx:777` (Accessibility)
  - **Issue:** outline-none used without focus-visible ring replacement
  - **Evidence:** `className="w-full px-3 py-2 rounded border text-xs outline-none resize-none"`
  - **Fix:** Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
- **[LOW] PERF-GOOGLE-FONTS-LINK** - `index.html:1` (Performance / Typography)
  - **Issue:** External Google Fonts <link> detected in index.html
  - **Evidence:** `fonts.googleapis.com`
  - **Fix:** Self-host fonts via @fontsource/* or next/font with font-display: swap.
- **[LOW] PERF-TRANSITION-ALL** - `src/components/AppShell.tsx:94` (Web Guidelines)
  - **Issue:** transition-all / transition: all animates expensive layout properties
  - **Evidence:** `className="flex flex-col border-r transition-all duration-150 shrink-0"`
  - **Fix:** List animated properties explicitly (e.g., transition-colors, transition-transform, transition-opacity).

## 4. Build Output & Asset Weight Findings

Zero findings detected in this category.

## 5. Live Multi-Device Browser QA Findings (Mobile / Tablet / Laptop)

Zero findings detected in this category.
