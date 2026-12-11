# Prime Value (v0)

Prime Value is wins above replacement per 162 team games, computed for every
person-season. It picks each player's **Prime season** (his best), sets salaries,
and drives value per $1M. v0 is analytic; Phase 1 swaps the batting and pitching
run values for engine-measured run impact (insert the card into an average
team and simulate), keeping the structure below.

## Batters

1. **Custom linear weights per league-season.** BaseRuns with a multiplier `m`
   solved so it reproduces that league's actual runs:
   `R = A*B/(B+C) + D`, `A = H+BB+HBP-HR`, `B = m(1.4 TB - 0.6 H - 3 HR + 0.1(BB+HBP))`,
   `C = AB - H + SF`, `D = HR`. Each event's weight is the partial derivative.
   This adapts run values to every era, from 1871 to 2025.
2. **Batting runs above average** = sum over outcomes of weight x (park-neutral
   count - league-expected count).
3. **Baserunning** = (0.2 SB - 0.4 CS) x run-environment scale (CS estimated where unrecorded).
4. **Position** = games-share-weighted adjustment (C +12.5, SS +7.5, 2B/3B/CF +2.5,
   LF/RF -7.5, 1B -12.5, DH -17.5 per 650 PA), scaled by run environment.
5. **Replacement** = 20 runs per 600 PA, scaled by run environment.

## Pitchers

Park-neutral RA9 and FIP (FIP constant solved per league-season) blended 50/50,
against replacement RA9 = league RA9 x 1.277 for starters (a .380 team) and
x 1.062 for relievers (a .470 team), mixed by GS/G.

## Making seasons comparable

- **True-talent cards (v1):** real park-neutral season rates, regularized over
  years and eras. Each outcome is shrunk by its own reliability n/(n+k), with k
  estimated from that league-decade's true-talent spread, toward the player's
  own neighboring seasons; then each card's edge over its league is rescaled by
  the era's spread of talent (lambda 0.5). See [REGULARIZATION.md](REGULARIZATION.md).
  The sim plays these same rates, so price always matches performance.
- **Pitchers:** half from the card's component runs, half from actual park-neutral
  RA9 shrunk with 400 BF to half-signal and scaled by the era factor.
- **Schedule length:** scaled to 162 team games, capped at 750 PA or 260 IP
  (about a modern workhorse; D-048), with schedule length estimated from outs
  pitched (minimum 40 games).
- **Run environment:** runs to wins with RPW = 0.75 x (runs per game, both teams) + 3.

Two-way seasons (300+ PA and 50+ IP) count both sides; otherwise pitchers'
hitting is ignored. The Prime season is the person's maximum Prime Value.

## Salary and value per $1M

`salary ($M) = 0.5 + 3.0 x WAR + 0.30 x WAR^2` (v0). Value per $1M = Prime
Value / salary. The convex curve makes stars cost a premium; Phase 2 calibrates
it against an auto-draft optimizer so that no cap strategy dominates.

## Sanity anchors (v1 build)

Bonds 2001 12.3, Ruth 1919 11.1 (two-way; 1921 10.1), Bullet Rogan 1922 13.6
(two-way), Josh Gibson 1937 13.1, Ted Williams 1942 9.5, Ty Cobb 1915 9.5,
Aaron Judge 2024 10.2, Greg Maddux 1994 8.9, Pedro Martinez 2000 8.0,
Walter Johnson 1913 7.8, Bob Gibson 1968 7.5, Mike Trout 2018 8.1.
