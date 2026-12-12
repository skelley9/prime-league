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
plays 40 games in the 2019 AL environment. 12 leagues make 82,080 games, and
the standard error on a style's win% is .005. Dataset
`pl1-lahman2025-75eb073d28bb-634f91fc`, wildness 0.35.

## Results

| Run | Prices | Curve ($M = a + bW + cW²) | Styles in band | Spread | Club value explains |
|---|---|---|---:|---:|---:|
| 1 | Dataset Prime Value | 0.5 / 3 / 0.3 (v0) | 12 of 19 | .112 | 1% of record |
| 2 | Sim value, first cut | 0.5 / 3 / 0.3 | 16 of 19 | .135 | 41% |
| 3 | Sim value, measured usage | 0.5 / 3 / 0.15 | 12 of 19 | .115 | 47% |
| 4 | Sim value, measured usage | 0.5 / 3.6 / 0.03 | **17 of 19** | **.083** | 33% |

"Club value explains" is the R² of club wins above .500 on the club's total
card wins. In run 4 the near-linear curve lets every style buy about the same
number of wins, so the remaining spread is mostly noise. That leaves less
variance for value to explain, which is why its R² is lower.

Run 4, by style:

| Style | W% | Card wins | Style | W% | Card wins |
|---|---:|---:|---|---:|---:|
| On-Base Machines | .554 | 50.8 | Hometown | .490 | 50.0 |
| Moneyball | .533 | 50.6 | Graybeards | .485 | 48.8 |
| Control Artists | .524 | 50.3 | Barnstormers | .484 | 50.1 |
| Lefty Heavy | .521 | 54.7 | Power Bats | .479 | 46.9 |
| Speed Kills | .519 | 53.1 | Time Machine | .478 | 49.5 |
| No Weak Links | .514 | 53.9 | Young Guns | .477 | 50.0 |
| By the Book | .511 | 57.2 | Stars & Scrubs | .477 | 47.0 |
| Bat Control | .509 | 47.8 | Ace Rotation | .473 | 49.7 |
| Lockdown Bullpen | .505 | 52.2 | Strikeout Staff | .471 | 49.6 |
| Wild Card | .498 | 48.8 | | | |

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

## Open items

- **Walk premium.** At equal value, each point of lineup Eye adds about 4 runs
  per 162 games, and contact about 3; power and speed come out slightly
  negative. On-Base Machines (.554) and Moneyball (.533) are the two styles
  outside the band. The likely cause is team-level run-scoring nonlinearity
  (on-base compounds), which a per-player linear price cannot see. The fix is
  the Phase 1 plan already noted in `value.py`: measure each card's marginal
  runs by inserting it into an average club in the engine.
- **Era-ratio outliers.** In a 2019 environment with era blend 0.8, extreme
  dead-ball and Negro Leagues sluggers become enormous in the sim. Ruth 1919
  is worth 25.2 sim wins (11.4 card wins) and Josh Gibson 1937 is worth 20.3.
  Sim pricing makes that fair (they cost what they are worth), but whether the
  sim should play them that strongly is the Phase 1 cross-era fairness test
  (D-031).
- **One environment.** All runs use the 2019 AL. Leagues set in dead-ball or
  high-offense environments need their own runs, and sim value is recomputed
  per league environment for exactly that reason.
- **Adoption.** Dataset salaries are unchanged (D-046: a pricing change must
  pass the harness). Recommendation: leagues price cards with sim value in
  their own environment on the curve 0.5 / 3.6 / 0.03, once the walk premium
  is addressed.
