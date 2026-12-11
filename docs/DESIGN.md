# Design direction: Scorecard & Scoreboard

Status: v0 prototype, awaiting owner review. The prototype lives on a design
canvas (style sheet, phone player card, draft board, era-balance monitor) built
from real Prime cards in dataset `pl1-lahman2025`. Once approved, these tokens
become the `apps/web` design system.

## Idea

A ballpark scorecard you can read at a glance, lit by a hand-operated scoreboard
and an 8-bit game screen. Paper for reading, green boards for live moments,
pixels only for labels.

## Tokens

| Token | Value | Use |
|---|---|---|
| paper | `#F3EEE2` | page ground |
| paper-2 | `#E9E2D0` | tracks, selected rows |
| paper-input | `#FBF8F1` | inputs, table body |
| rule | `#CFC5AE` | hairlines |
| ink | `#1B1D1A` | text, borders, offset shadows |
| ink-2 | `#4A4A42` | secondary text |
| ink-3 | `#6B675A` | labels (4.8:1 on paper) |
| board | `#1E3B2F` | scoreboard panels, primary buttons |
| chalk | `#EDE6D3` | text on board |
| amber | `#F2B53A` | numerals on board only (6.6:1) |
| seam | `#B3362B` | errors and cap violations only, always labelled |
| above | `#1F4E8C` | above-average marks |
| below | `#C8692F` | below-average marks |

20-80 grade tints (dark ink text on all): 20 `#E39A6B`, 30 `#EDB894`,
40 `#F3D5BE`, 50 `#E2DDCF`, 60 `#C4D6EC`, 70 `#95B5DC`, 80 `#6E97CB`.

## Type

- Display: Big Shoulders Display 800/900, uppercase.
- Pixel labels: Silkscreen, uppercase, +0.04em. Never for running text.
- Reading and tables: IBM Plex Sans Condensed 400/500/600.
- Figures: IBM Plex Mono (tabular).
- Scoreboard numerals: VT323.

All are on Google Fonts under the SIL Open Font License.

## Rules

1. Every number has a scale next to it: a 20-80 grade, a rank, or a league average.
2. Hard 2px ink borders and offset shadows (4-6px, no blur). No gradients, glow or emoji.
3. Pixels are for labels and live moments; long reading stays in the condensed sans.
4. Show consequences before saving: e.g. a draft button states the cap result for the full roster and names a fix.
5. Charts: one axis, thin marks, baseline-anchored rounded data ends, a legend for two or more series, hover tooltips, and a table view.
6. Touch targets are at least 44px; text contrast is at least 4.5:1.
