# Bob & Builder — Design System (`DESIGN.md`)

Unified minimalist dark workstation aesthetic inspired by the monochrome Bob emblem, Linear, and Vercel Studio. Applies across **`web-app`**, **`mobile-app`**, and **`desktop-app`**.

---

## 1. Design Read & Three Dials
- **Design Read:** Personal AI workstation & developer studio for a technical founder, with a calm Obsidian Slate & Steel Indigo minimalist language.
- **Dials:** `DESIGN_VARIANCE: 5` · `MOTION_INTENSITY: 3` · `VISUAL_DENSITY: 4`

---

## 2. Color Tokens

### Surfaces (Dark Default)
| Token | Hex | Role |
|---|---|---|
| `--bg-canvas` / `bgVoid` | `#0b0d10` | App canvas & base backdrop |
| `--bg-rail` / `bgBase` | `#0f1217` | Sidebar rail, topbars, secondary panes |
| `--bg-surface` / `bgSurface` | `#141820` | Primary cards, chat panels, modals |
| `--bg-elevated` / `bgSurface2` | `#1a1f29` | Active rows, hover states, nested chips |

### Borders (1px Hairlines — No Heavy Neon Glows)
| Token | Hex | Role |
|---|---|---|
| `--border-subtle` | `#222733` | Card edges, dividers, input borders |
| `--border-strong` | `#2d3444` / `#323949` | Hover borders, active containers |

### Brand Accent (Restrained Steel Indigo)
| Token | Hex | Role |
|---|---|---|
| `--accent` | `#4f7df3` | Primary CTA, active indicators, focus rings |
| `--accent-2` | `#6b93f8` | Subtle secondary highlights, links |
| `--accent-dim` | `#93b4fa` | Muted inline tags & monospace accents |
| `--accent-soft` | `rgba(79, 125, 243, 0.12)` | Tinted pill & badge backgrounds |

### Semantic Status
| Token | Hex | Soft Tint |
|---|---|---|
| Success / Ready | `#22c55e` | `rgba(34, 197, 94, 0.12)` |
| Warning / Active | `#f59e0b` | `rgba(245, 158, 11, 0.12)` |
| Error / Critical | `#ef4444` | `rgba(239, 68, 68, 0.12)` |

### Typography & Contrast
- **Sans:** `Inter`, system-ui (`-0.011em` letter-spacing)
- **Mono:** `JetBrains Mono`, `Cascadia Code`, `Consolas` (`tabular-nums` for counts, scores, and timestamps)
- **Text Hierarchy:** Primary `#f3f4f6` · Secondary `#a1a1aa` · Muted `#71717a` (or `#868f9e` on `#1a1f29` for 4.5:1+ AA contrast)

---

## 3. Guardrails (Anti-Vibrant & Taste Rules)
1. **No Neon / AI-Slop Accents:** Never use `#00f2fe`, `#38bdf8`, `#8b5cf6`, `#a855f7`, `#ec4899`, or glowing neon borders/shadows.
2. **Hairlines Over Shadows:** Use `1px` borders (`#222733`) and subtle top-edge highlights (`inset 0 1px 0 rgba(255,255,255,0.04)`) for depth.
3. **Accessibility & Safety:**
   - Never use `outline-none` without `focus-visible:ring-2`.
   - Use `min-h-[100dvh]` / `h-[100dvh]` instead of `h-screen`.
   - Use `<button type="button">` instead of clickable `<div>`.
   - Include `rel="noopener noreferrer"` on all `target="_blank"` anchors.
   - Avoid em-dashes (`—`) and en-dashes (`–`) in UI copy; use hyphens (`-`), colons, or periods.
