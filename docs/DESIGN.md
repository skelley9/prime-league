# Design direction: Scorecard & Scoreboard

Status: v2 prototype, awaiting owner review. The prototype lives on a design
canvas with eight boards, all built from real data in dataset
`pl1-lahman2025-75eb073d28bb-634f91fc`: title screen, style sheet, phone player
card, draft board, auto-fill sheet (styles, wildness and the "1986 red sox"
filter, with 210 precomputed fills), era-balance monitor, a simulated box score and a season story
(the real 1951 NL race). Board sources are kept in `design/canvas/`. Once
approved, these tokens become the `apps/web` design system.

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

## Signature pieces (v2)

- **Title screen.** A pixel-art night ballpark (72x46 cells, drawn from code,
  crowd seeded), a marquee wordmark with a hard ink shadow, a game-style menu
  with an amber pixel cursor, and an "Around the league" ticker. Motion stops
  under `prefers-reduced-motion`.
- **Real line to card.** On the player card, each outcome shows the real season
  (hollow dot), the card the sim draws from (green square) and the league
  average (orange tick), then a three-step strip: as played, after sample
  weighting, after era scaling. Regularization is shown, never hidden.
- **Consequence bar.** Draft actions show the cap after signing: signed money,
  this card, what's left, and what the remainder buys per open spot.
- **Game flow and race worms.** One line, filled above and below zero, with
  amber pins on the moments that matter and a scrub tooltip.
- **Story cards.** Three numbers that tell a season (37-7, 26-22, 5-4), the
  last one on a green board.
- **Dumbbells for before/after.** Hollow = before, solid = after, colored only
  when outside the target band.
