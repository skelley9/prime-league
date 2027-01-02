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
| amber | `#F2B53A` | numerals on board; buttons and tiles in `onamber` ink |
| seam | `#B3362B` | errors and cap violations only, always labelled |
| above | `#1F4E8C` | above-average marks |
| below | `#C8692F` | below-average marks |

In the app every color is a pair, light and dark (`light-dark()` in
`apps/web/src/styles.css`), and dark mode follows the phone. Three are easy to get
wrong (D-207):

- **On amber, always `--onamber`**, never `--ink`: amber is the same in both modes and
  `--ink` turns light at night.
- **Green on the page itself is `--bar`** (meters, rules, counts). `--board` is for
  panels with chalk or amber on them; on a dark page it can't be seen.
- **Your own row is `--tint`**, and a losing score is dimmed no further than 78%.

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
6. Touch targets are at least 44px; text contrast is at least 4.5:1, in both modes, measured in a browser.
7. Running text is at least 13px and a label at least 10px. A year has four digits (`cardLabel`, `yearTag`).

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

## The little players (D-180)

Every card has a pixel ballplayer, part arcade football, part backyard
ball: a big head, a small body, a hard ink outline, no anti-aliasing
([apps/web/src/game/avatar.ts](../apps/web/src/game/avatar.ts) is the look,
[apps/web/src/game/sprite.ts](../apps/web/src/game/sprite.ts) the painter,
[apps/web/src/ui/Avatar.tsx](../apps/web/src/ui/Avatar.tsx) the components).

- **The era dresses him.** 1870s-80s: pillbox caps with stripes, bib shirts,
  knickers, handlebar mustaches. Dead ball: laced collars and short-billed
  caps. 1920s-40s: wool flannels, long dark undershirt sleeves, slicked hair.
  1950s: crew cuts, the first batting helmets (from 1956). 1970s: pullovers,
  two-tone caps, stirrups, big hair, sideburns, a few white shoes. 1980s:
  mustaches, mullets, eye black, batting gloves, one ear flap. 1990s: baggy
  pants, goatees. 2000s: arm guards, chinstraps. Today: high socks, arm
  sleeves, beards, chains.
- **The bio builds him:** height and weight set a slim, average or stocky
  frame. Bats or throws left: he's drawn mirrored.
- **The season marks him:** a pine-tar bat and big forearms for a slugger
  (30 HR, era-scaled), a dirty jersey for a base stealer (35 SB), a gold-laced
  glove for a +12-run fielder, a flame on an ace's glove (high K/9 for the era),
  closer's shades (25 saves), a gold star for a 6-WAR pace, and for a modern
  star a chain and sometimes gold cleats. The card's "Look" line says which.
- **One face per person.** Hair and features are dealt from the person's id,
  so a player looks the same in every season and every league. Skin comes from
  what is on record, never from a name or a birthplace (D-204): anyone who
  played in the Negro Leagues, and the 608 players written down by hand in
  [apps/web/src/game/looks.ts](../apps/web/src/game/looks.ts), is drawn from
  the darker half of the palette; players whose careers began in the
  segregated majors (before 1947) from the lighter half; everyone else gets a
  tone from the middle, which claims nothing. Made-up players use all of it.
  Hair goes gray at 37.
- **The kit is the club's.** On a league club he wears its uniform (home
  whites or road grays, cap, brim, trim, letters, pinstripes); otherwise a
  period kit dealt from his real club's id (no real club colors).
- **Where they appear:** the player card (a portrait on a backdrop tinted like
  a card photo of its era: sepia before 1920, hand-tinted to the 1960s, bright
  after), head-and-shoulders shots in the roster rows, the batter-vs-pitcher
  panel and every player on the field in the live game: the nine in the field
  at their positions (the starters from the box score, placed by the depth
  chart), the catcher in his crouch and mask, the pitcher in his windup, the
  batter in the box with a helmet from 1956 on, and runners who run the
  bases on each play ([apps/web/src/game/runners.ts](../apps/web/src/game/runners.ts)
  rebuilds who is on which base from the play-by-play).

**The live game's page (D-204, D-210).** The line score, the park, the radio and the
controls fit one phone screen, in that order, and the site's menu steps aside until the
game is left (✕). The call sits right under the field, where the eyes are. Turned sideways
the park takes the left half; on a desktop the call is above the field and the at-bat board
and the plays beside them. The whole field has to show at once, whatever the screen. Plays
are listed newest first by half inning.

- **Two beats.** The ball leaves the bat and the call starts; the score, the outs, the
  bases, the lists and the end of the sentence wait until it's down. Nothing on the page may
  know more than the person watching.
- **The "On the air" sign** (`.onair`) is seam red when lit, dark when the game is paused or
  over. The call box keeps its height from the first pitch to the last, so the page never
  jumps: at most three lines of 18px, or four of 15.5px.
- **The radio set** (`RadioSet` in `ui/Radio.tsx`) is a 20 by 26 pixel table model from
  about 1934.

**Waiting (D-211).** The one long wait, the players' first arrival, is a scoreboard with a
team picture that fills in (`ui/Arriving.tsx`): forty places, five rows of eight on a phone
and four of ten on anything wider, a face dropping into each as its men come in, and his
name under it. The picture stays up while the cards are priced. Every other wait is a board
with a few words of what the game is doing, drawn before the work starts (`ui/drawn.ts`), and
it stays until the next page is there: no page flashes by in between.

