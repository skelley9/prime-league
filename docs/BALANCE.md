# Balance: the style tournament

The first cut of the balance harness (PRODUCT.md section 3). Target: no
strategy's mean win% above .530 or below .470.

```sh
pnpm balance:styles -- --leagues 12 --games 40                      # dataset prices
pnpm balance:styles -- --leagues 12 --games 40 --price sim --curve 0.5,3.6,0.03
pnpm balance:styles -- ... --json out.json && python3 validation/balance_regress.py out.json
```

Each league has 19 clubs, one per auto-fill style ([DRAFT.md](DRAFT.md)). They
fill in a random order with no player on two clubs, under the same $200M cap,
from the default pool (careers of 100+ games at a 162 pace). Every pair then
plays 40 games, in the 2019 AL up to run 7 and in the average AL and NL season
since 1947 from run 8 on (`--pack average`, the default; `--pack 2019 --league
AL` for the old one). 12 leagues make 82,080 games, and
the standard error on a style's win% is .005. Dataset
`pl1-lahman2025-75eb073d28bb-634f91fc`, wildness 0.35.

## Results

| Run | Prices | Curve ($M = a + bW + cW²) | Styles in band | Spread | Club value explains |
|---|---|---|---:|---:|---:|
| 1 | Dataset Prime Value | 0.5 / 3 / 0.3 (v0) | 12 of 19 | .112 | 1% of record |
| 2 | Sim value, first cut | 0.5 / 3 / 0.3 | 16 of 19 | .135 | 41% |
| 3 | Sim value, measured usage | 0.5 / 3 / 0.15 | 12 of 19 | .115 | 47% |
| 4 | Sim value, measured usage | 0.5 / 3.6 / 0.03 | 17 of 19 | .083 | 33% |
| 5 | Sim value, hitters priced in a drafted lineup | 0.5 / 3.6 / 0.03 | 17 of 19 | .065 | 34%¹ |
| 6 | Run 5, running priced at the engine's 2.0 runs per unit of speed (D-102) | 0.5 / 3.6 / 0.03 | 18 of 19 | .057 | |
| 7 | Today's prices in the 2019 AL (D-197) | 0.5 / 3.6 / 0.03 | 18 of 19 | .083 | |
| 8 | The same prices in the average season since 1947 (D-197) | 0.5 / 3.6 / 0.03 | 19 of 19 | .056 | |
| 9 | Run 8, pitchers priced at the better of two jobs (D-197) | 0.5 / 3.6 / 0.03 | **19 of 19** | **.051** | |

¹ Recomputed from the saved club rows; the same calculation gives 29% for run 4.

"Club value explains" is the R² of club wins above .500 on the club's total
card wins. In run 4 the near-linear curve lets every style buy about the same
number of wins, so the remaining spread is mostly noise. That leaves less
variance for value to explain, which is why its R² is lower.

Run 5, by style (the two outside the band miss it by .002 and .003):

| Style | W% | Card wins | Style | W% | Card wins |
|---|---:|---:|---|---:|---:|
| By the Book | .532 | 57.1 | Graybeards | .498 | 48.9 |
| Lefty Heavy | .528 | 55.2 | On-Base Machines | .497 | 50.0 |
| Control Artists | .527 | 50.6 | Hometown | .497 | 50.1 |
| Lockdown Bullpen | .515 | 51.7 | Ace Rotation | .490 | 50.5 |
| Power Bats | .508 | 47.2 | Bat Control | .489 | 47.5 |
| Wild Card | .507 | 48.4 | Time Machine | .481 | 49.8 |
| Moneyball | .506 | 50.8 | Strikeout Staff | .479 | 50.1 |
| No Weak Links | .506 | 54.0 | Young Guns | .471 | 49.6 |
| Speed Kills | .505 | 52.9 | Barnstormers | .467 | 49.3 |
| Stars & Scrubs | .498 | 46.9 | | | |

At wildness 0.7 (more random fills), run 5's pricing puts all of By the Book
(.522), Power Bats, On-Base Machines, Moneyball, Ace Rotation and Barnstormers
(.480) in the band.

## What it found

1. **The dataset's prices and the sim disagree.** With Prime Value prices, a
   club's total card wins explained 1% of its record. Its rotation K/9 and
   BB/9 and its lineup's power and eye explained 64%. Prime Value prices a
   season in its own era, and half of a pitcher's price comes from actual runs
   allowed, defense and luck included. The sim plays only the true-talent card,
   through the odds-ratio model, with the era blend and DIPS weights, in the
   league's environment. Strikeout and control staffs won .54; Speed Kills and
   No Weak Links won .44-.46.
2. **Sim value fixes most of it** (D-085). Each card is priced with the
   engine's own plate-appearance model in the league's environment: a batter
   facing a league-average pitcher, a pitcher facing a league-average batter.
   Linear weights turn the result into runs, and the volume is how the engine
   actually uses players. Per-role coefficients came out at hitters 1.06,
   rotation 0.88 and bullpen 1.09 wins per card win (ideal 1.0).
3. **The engine uses pitchers differently from their cards.** Starters average
   about 85% of their card's outs per start (hooks, early pulls, the closer in
   save spots). An 8-man bullpen covers about 5-11 outs a game, roughly 140
   outs per reliever per 162 games, not 195. Before this correction, rotation
   wins were worth 0.54-0.65 of a hitter win.
4. **The v0 curve is too convex for a sim-priced pool.** At 0.3 W², Stars &
   Scrubs and Ace Rotation bought 14-20 fewer card wins than By the Book (run
   2) and finished .408-.433. A near-linear curve (0.03 W²) brings both into the band
   while stars still cost the most per win.
5. **The engine's own linear weights match the textbook table in proportion.**
   A regression over 39,313 games (78,626 team-games) gives K -0.11, BB +0.40,
   HBP +0.41, 1B +0.52, 2B +0.79, 3B +1.01, HR +1.42 and out -0.10 runs.
   Relative to an out, a walk is 0.33 of a home run, against 0.35 in the
   table. So the remaining walk premium is not a linear-weights error.
6. **The walk premium was lineup compounding, and pricing hitters in a
   drafted lineup removes it** (run 5, D-088). Drafted leagues score about 6
   runs a game, not 4.7. Measured in the engine
   (`pnpm --filter @prime/engine run bench:runvalues`), a walk is worth 38% of
   a home run in an average lineup, 46% in a star lineup (7.2 runs a game) and
   48% in a superstar one (9.6). BaseRuns with two coefficients fitted to the
   engine reproduces those values. Each hitter is now priced by what he adds
   to a lineup of the hitters a league of that size drafts. On-Base Machines
   fell from .554 to .497, Moneyball from .533 to .506, and the spread from
   .083 to .065. Turning the lineup off (`--env-teams 0`) brings the premium
   back (.549).
7. **Pricing against a drafted staff, or in a drafted league's runs per win,
   broke the hitting/pitching split.** Two attempts priced everyone against
   the league's best pitchers. Elite pitchers suppress home runs, so power
   looked cheap (Power Bats .676 and .572), and pitcher values rose 10-45%,
   which sank Ace Rotation to .397-.399. The kept version changes only the
   relative value of hitters: their total over the drafted hitters is
   rescaled to the linear-weight total, and pitchers keep run 4's pricing.

## Open items

- **Walk premium: resolved** in run 5 (finding 6). Left: By the Book .532
  and Barnstormers .467 sit .002-.003 outside the band; neither is a
  one-trait build, so neither is a meta.
- **Era-ratio outliers.** In a 2019 environment with era blend 0.8, extreme
  dead-ball and Negro Leagues sluggers become enormous in the sim. Ruth 1919
  is worth 25.2 sim wins (11.4 card wins) and Josh Gibson 1937 is worth 20.3.
  Sim pricing makes that fair (they cost what they are worth), but whether the
  sim should play them that strongly is the Phase 1 cross-era fairness test
  (D-031).
- **Two environments.** Runs 1 to 7 use the 2019 AL, 8 and 9 the average
  season. Leagues set in dead-ball or high-offense environments need their own
  runs, and sim value is recomputed per league environment for exactly that
  reason.
- **Adoption.** Dataset salaries are unchanged (D-046: a pricing change must
  pass the harness). Recommendation: leagues price cards with sim value in
  their own environment, hitters in the lineup a league of that size drafts
  (D-088), on the curve 0.5 / 3.6 / 0.03. It now passes the harness: 17 of
  19 in band, spread .065, no style above .532.
- **Best-use pricing and the season sim (D-097).** Season-sim style check
  (`style-check.ts --seeds 6 --shortfall "2,3,1.5"`, translation on):
  best-use pricing R/G 5.85, past-budget 0.20 per team-game, value-to-wins
  slope 0.23, style RMS 4.6 (Pen 87.8 and Stars 87.8 wins, Speed 72.0). The
  old bat + arm sum scored better (RMS 3.1, slope 0.18) only because cheap
  two-way 1870s aces were underpriced. Next: price relievers by leverage and
  starters by the innings they actually take from a bullpen, then rerun.
- **Reliever usage is not the lever (measured, D-097).** In the season sim a
  reliever card pitches 217 outs on average (3 seeds, 288 relievers), not
  the 140 sim value assumes; starters 520. Pricing relievers at 180 or 210
  outs did not tighten the styles (style RMS 4.5 and 4.8 vs 4.6; past-budget
  notes rose to 0.28-0.29). With 6 seeds a style's mean has about 2.5 wins
  of noise, so the real style spread is about 3.8 wins: Pen and Stars lead,
  Speed trails. Next candidates: baserunning value (Speed is last in every
  run) and how the daily manager spreads innings when starters are short.
- **Balance audit, D-102.** Steals: real steal runs in the season sim match
  their price within about 1 run per 600 times on first (`steal-check.ts`).
  Running: the engine pays 1.86-2.20 runs per unit of speed per 650 PA
  (`engine/bench/speed-value.ts`); sim value now prices 2.0 (was 1.5). Slot
  usage (`slot-share.ts`): lineup slots 584-720 PA, the four bench players 464
  PA together, starters 396-593 outs, relievers about 217 outs each, closer
  214. Style check at 16 seeds (`--shortfall "2,3,1.5"`): old running price
  RMS 5.1, R/G 5.87, past-budget 0.182; new price RMS 5.2, R/G 5.82,
  past-budget 0.147 (luck is about 1.6 wins on a style's 16-season mean).
  New: Control 89.9, Pen 89.3, Stars 87.8, Gas 82.6, Contact 81.8, Balanced
  79.3, Power 79.3, Depth 77.9, OBP 77.9, Ace 77.2, Speed 75.9, Lefty 73.4.
  Priced value doesn't predict wins between CPU clubs (r about 0) because
  every CPU club spends to the cap; the per-part regression in
  `style-check.ts` is reported, not acted on. Style tournament
  (`balance:styles --price sim --curve 0.5,3.6,0.03`) on today's dataset:
  old price 17 of 19 in band, spread .064 (Power Bats .537, Control Artists
  .531 out); new price 18 of 19, spread .057 (Power Bats .530, just over the line;
  Speed Kills .486 to .492). Next: the engine's run value of a pitcher's walk
  and strikeout, then reliever leverage.
- **Pitching or hitting, D-205.** One friends' league, its 12 clubs replayed for 56
  seasons: they average 77.4 to 84.8 wins. The club with $160M in pitching and $38M
  in hitting averages 79.6; the one with $194M in hitting and $7M in pitching, 79.9.
  A priced batting win buys 0.76 wins of runs scored (r .87), a priced pitching win
  0.64 wins of runs saved (r .85). Its four aces' 27-48 season was luck. No price
  changed.
- **Price audit, D-159 (`packages/season/bench/price-audit.ts --seeds 12`).**
  Each drafted card's WPA in calibrated seasons against his priced wins, by
  roster part. Relievers bought 1.80 wins per priced win (starters 0.69,
  bats 0.62): the best third pitch about 239 outs at leverage 1.21. Sim value
  now multiplies a reliever's runs against average by 2.0 (`RELIEF_LEVERAGE`).
  Same seeds: reliever slope 0.93, Pen 93.2 to 82.1 wins, style RMS 5.5 to
  4.5. Now: Gas 88.7, Stars 87.5, Ace 84.8, Pen 82.1, Control 81.7, OBP 80.9,
  Power 80.5, Contact 80.3, Depth 79.7, Balanced 79.4, Speed 74.0, Lefty 72.4.
  Style tournament: 17 of 19 in band at 1.0 and at 2.0 (spread .057 and .069,
  set by Power Bats moving .525 to .544 between runs; Lockdown Bullpen .506
  to .481, since single games have no daily manager). Open: high-strikeout
  starters beat their price by about 0.4 wins, low-strikeout ones fall 0.3
  short; not the calibration, team defense, lineup-based pricing or the
  strikeout's run value (all measured, D-159). Next: the manager's hooks and
  fatigue for strikeout pitchers; Lefty and Speed trail. The bench also
  splits each style's leftover WPA by part (per club-season, bat / SP / RP /
  bench) next to its lineup's glove runs: Lefty is short everywhere
  (-3.3 / -4.2 / -2.8) with a -15-run glove, but left-handed pitchers as a
  group are on price (SP +0.01, RP +0.06) and Power (-27) and Ace (-32 glove
  runs) pitchers beat their price, so neither hand nor defense explains it;
  next to check is how opponents' platoons treat an all-lefty staff. Gas's
  relievers are +7.0 (high-strikeout relievers, see above). Batter WPA leaves
  out baserunning and defense, so Speed's -5.8 on bats is mostly that.
- **Strikeout starters, measured again (D-168).** Split by strikeouts against
  the pitcher's own league (the engine's odds ratio), the gap is at the bottom:
  at 12 seeds starters at 0.69 of the league K rate fall 0.54 wins short of the
  fit, those at 0.93 and 1.61 beat it by 0.31 and 0.23 (by raw K rate, an era
  proxy, it reads -0.37 / -0.07 / +0.45). Not innings: by the card's outs per
  start (15.4, 18.4, 20.6, 25.0) the sim gives 14.1, 17.9, 18.6 and 21.0 a
  start, close to the 0.85 sim value assumes, and the leftovers (+0.23 /
  -0.03 / +0.11 / -0.31) don't follow strikeouts. Not the strikeout's run
  value: in the engine a strikeout in place of a ball-in-play out is worth
  0.031 runs (100,000 games), close to real baseball and to sim value's 0.02.
  The same with calibration off (-0.18 / -0.23 / +0.41 by raw K) and with
  defense off. Still open; next candidate is how a contact pitcher's card,
  which carries his real fielders, plays behind a drafted defense.
- **Steals, priced as the engine pays them (D-170).** `engine/bench/steal-value.ts`
  fits the engine's run value per steal attempt: +0.135 runs a stolen base,
  -0.430 a caught stealing (break-even 76%), at 0.94 of the attempts sim value
  counts. Sim value had 0.2 and 0.42 (break-even 68%) and now uses the
  engine's numbers. Running (extra bases) already matched: 1.8 to 2.0 runs per
  unit of speed per 650 PA against 2.0 priced (`speed-value.ts`). At 12 seeds
  style RMS went 4.5 to 4.2, but Speed did not move (74.0 to 72.8, noise), and
  at club level a faster lineup still wins fewer games for its money (-4 wins
  per SD of lineup speed in a regression that holds the lineup's outcomes,
  glove and priced wins). Still open.
- **Pitchers priced at the better of two jobs (D-197).** Two holes, both about
  innings and not about results. Priced by the batter, every kind of pitcher
  allows the runs his price says (slope .99 to 1.02). But a good starter with a
  short season cost $0.5M and was used as a full-time reliever, and a starter
  who walks nobody got more outs than his card's outs per start says, because
  the hook counts batters. `outsAStart` (`packages/draft/src/simvalue.ts`), from
  1,388 drafted starters' seasons in 24 leagues: 6.29 + 0.598 x the card's outs
  - 37 x (his on-base rate - the league's), off by 1.22 outs, then scaled so the
  average starter costs what he did. At 24 leagues, starters' leftover wins by
  walk rate went from +.28 / -.05 / -.23 to +.11 / 0 / -.10 and by strikeout
  rate from -.12 / -.15 / +.27 to .01 / -.06 / .06, which closes the strikeout
  question above. Styles, wins in the season sim: Stars 86.3, Control 85.2,
  Contact 83.2, Ace 82.7, Speed 82.5, OBP 82.3, Pen 80.4, Power 79.5, Depth
  78.0, Gas 77.9, Balanced 77.1, Lefty 77.1 (RMS 3.0; the old prices gave 3.1
  with Control at 88.4; noise is 1.3 to 1.6). Four other price curves gave RMS
  3.7 to 4.2 at 12 seeds, inside the noise, so the curve stays.
  `--old-prices` on `style-check.ts`, `price-audit.ts` and the tournament plays
  the first price list.
