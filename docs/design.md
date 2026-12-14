# חוקר המניות — Design System

**"Terminal Forensics"** — rebuilt 21/07/2026 via ui-ux-pro-max
(query: "fintech trading terminal dashboard dark technical data-dense").
Replaces the earlier amber "noir dossier" system, which was rejected:
amber/orange accents are permanently out.

## Identity

OLED near-black instrument panel. Two accents with distinct jobs:

- **Violet `#8b7cff` — the brand.** Verdicts, CTAs, the story, brand art.
- **Cyan `#22d3ee` — the machine.** Eyebrows, chrome, meters, scan lines,
  anything that says "this is measured, not written."

Sharp 3px geometry, hairline gradient rules, data before decoration.

## Tokens (`app/globals.css` `:root`)

| Role | Value |
|---|---|
| Page / panel / raised / ink | `#04060d` · `#0a0f1c` · `#0e1424` · `#05080f` |
| Lines | `--line #18213a` · `--line-2 #232e4d` · `--hairline rgba(139,124,255,.32)` |
| Text | `--paper #f5f7ff` · `--text #e7ecf9` · `--muted #8a95b2` · `--faint #59648a` |
| Brand | `--accent #8b7cff` · `--accent-hi #bcb2ff` · `--accent-deep #5b4ad9` |
| Data | `--data #22d3ee` |
| Semantic | `--up #2de0a5` · `--down #ff5c6e` |
| Verdicts | company=violet · sector=cyan · macro `#f472b6` · technical `#94a3b8` |
| Radius | `--r 3px` · `--r-lg 5px` |

## Typography

- **Heebo** 700–900 — headings, verdict labels, the TL;DR. Geometric and
  technical; replaced Frank Ruhl Libre, whose serif read as dusty and dated.
- **Assistant** 300–700 — body. Crisper Hebrew than Rubik at small sizes.
- **JetBrains Mono** 400–700 — every number, ticker, eyebrow and machine label.
  `.num` adds `tabular-nums` + `direction: ltr` so digits never reflow.

## Signature components

- **Sticky glass topbar** with a violet→cyan hairline and an `ONLINE` pulse.
- **Console query card** — mono prompt caret, glowing ticker field, segmented
  range control with a sliding thumb.
- **Verdict block** (`app/e/[id]/page.tsx`) — replaced the rotated rubber
  stamp. Label + 3-segment confidence meter, tinted by verdict hue, which keys
  every other verdict-colored element on the page.
- **Diverging comparison bars** (`CompareBars` in `app/components/ui.tsx`) —
  replaced three flat stat cards. Stock / sector / SPY share one scale and one
  zero axis, so "did it move more than its sector?" is answered by bar length.
- **Archive verdict rails** — each row's leading edge carries its verdict hue.
- **Hero scene** (`app/components/detective.tsx`) — scope pinned on the anomaly
  candle, sweeping cyan analysis beam, instrument corner ticks, live readouts.

## Rules

- Full RTL (`<html dir="rtl">`); numbers and tickers isolated with `.num`.
- **Never use a directional glyph (`>` `›` `<`) as an icon** — it visually flips
  in RTL. Use CSS shapes, or physical (not logical) borders for chevrons.
  Same for SVG: `<text>` inherits the page direction, so readouts need
  `direction="ltr"`.
- SVG icons only, stroke 1.5–2. No emoji.
- 44px+ targets, cyan focus rings on buttons/links; text inputs use their own
  glow ring instead of doubling up.
- 150–300ms transitions; staggered `rise` entrance on `main > *`.
- `prefers-reduced-motion` disables every animation, including bar growth.
- No `scroll-behavior: smooth` — it fought tooling and bought nothing.

## Anti-patterns (do not reintroduce)

- Amber or orange accents anywhere.
- Light backgrounds.
- Skeuomorphic ornaments (rubber stamps, torn paper, serif "case file" props).
- Flat stat-card triplets where a comparison is the actual question.
