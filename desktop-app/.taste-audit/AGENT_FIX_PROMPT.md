Read `.taste-audit/AUDIT_REPORT.md` and fix all CRITICAL, HIGH, MEDIUM, and LOW findings systematically without breaking existing routes or functionality.

Also apply the project blueprint from Section 1:
- Reading this as: existing production app/redesign in the Developer Tools / Cloud / Infrastructure domain, leaning toward vercel or linear.app tokens with Tailwind CSS and restrained motion.
- Dials: DESIGN_VARIANCE=7, MOTION_INTENSITY=6, VISUAL_DENSITY=4
- 3D Plan: Tier B (cobe <5KB edge globe) + Tier A exploded architecture depth layers
- Ensure individual dedicated UX across Mobile (375px), Tablet (768px/1024px), and Laptop (1440px).

Top priority items (35 total):
1. [LOW] src/pages/YouTubeStudioPage.tsx:816 - External <a target="_blank"> missing rel="noopener noreferrer" -> Add rel="noopener noreferrer" to prevent reverse tabnabbing.
2. [LOW] src/pages/YouTubeStudioPage.tsx:818 - External target="_blank" link missing rel="noopener noreferrer" -> Add rel="noopener noreferrer" to all target="_blank" anchor elements.
3. [MEDIUM] src/App.tsx:53 - 100vh class (h-screen / min-h-screen) causes viewport height jumps on mobile browsers -> Replace h-screen / min-h-screen with min-h-[100dvh].
4. [MEDIUM] src/components/AgyChatPane.tsx:468 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
5. [MEDIUM] src/components/AgyChatPane.tsx:477 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
6. [MEDIUM] src/components/AgyChatPane.tsx:493 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
7. [MEDIUM] src/components/AppShell.tsx:329 - Interactive <div onClick> used without semantic <button> or role/keyboard handler -> Use <button type="button"> for actions or <a href> for navigation.
8. [MEDIUM] src/components/AppShell.tsx:333 - Interactive <div onClick> used without semantic <button> or role/keyboard handler -> Use <button type="button"> for actions or <a href> for navigation.
9. [MEDIUM] src/components/AppShell.tsx:89 - 100vh class (h-screen / min-h-screen) causes viewport height jumps on mobile browsers -> Replace h-screen / min-h-screen with min-h-[100dvh].
10. [MEDIUM] src/components/AuthModal.tsx:60 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
11. [MEDIUM] src/components/AuthModal.tsx:76 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
12. [MEDIUM] src/pages/SeoPage.tsx:135 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
13. [MEDIUM] src/pages/SeoPage.tsx:178 - Forbidden em-dash or en-dash character found -> Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
14. [MEDIUM] src/pages/SeoPage.tsx:214 - Forbidden em-dash or en-dash character found -> Replace em-dashes and en-dashes with regular hyphens (-), commas, or periods.
15. [MEDIUM] src/pages/SettingsPage.tsx:103 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
16. [MEDIUM] src/pages/SettingsPage.tsx:55 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
17. [MEDIUM] src/pages/SettingsPage.tsx:72 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
18. [MEDIUM] src/pages/SettingsPage.tsx:87 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
19. [MEDIUM] src/pages/TasteBuilderPage.tsx:146 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.
20. [MEDIUM] src/pages/TasteBuilderPage.tsx:177 - outline-none used without focus-visible ring replacement -> Always provide focus-visible:ring-2 or visible outline styling for keyboard navigation.

After fixing, re-run `node frontend-taste-stack/bin/taste-beast.mjs audit . --live` until CRITICAL and HIGH findings reach 0.