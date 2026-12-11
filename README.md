# Prime League

A historical baseball simulation league. Draft real MLB and Negro Leagues
player-seasons (1871 to 2025) under a salary cap, manage lineups and pitching
staffs, and let games simulate on a schedule, backed by an engine that is
validated against real seasons on every change.

**Status: Phase 0 (foundations).** Data pipeline, player database, simulation
engine v0 and the validation harness are in place. The web app starts in
Phase 2. See [docs/PLAN.md](docs/PLAN.md).

## Repository layout

| Path | What |
|---|---|
| `etl/` | Python ETL: fetch (checksum-locked), build the versioned dataset, integrity checks |
| `packages/engine` | TypeScript simulation engine (deterministic, no dependencies) |
| `packages/validation` | Season replay harness and error report |
| `validation/` | Suites, targets, committed baselines |
| `docs/` | Plan, engine, value metric, park factors, validation |
| `DECISIONS.md` | Running log of design decisions |
| `DATA_LICENSE.md` | Sources, licenses, required notices |

## Quick start

Requirements: Node 22+, pnpm 10, Python 3.11+ with pandas and numpy.

```sh
pnpm install
pip install -r etl/requirements.txt

pnpm etl          # fetch sources (~135 MB), build data/build/<version>/, run integrity checks (~90 s)
pnpm test         # engine unit tests
pnpm bench        # engine throughput
pnpm validate     # replay 1927, 1968 and 2019 and compare with reality (gate vs baseline)
pnpm validate -- --suite full --reps 10
```

## Where things stand

**Dataset** (`pl1-lahman2025-75eb073d28bb-2222b14f`): 116,951 person-seasons
(98k batting, 53k pitching), 23,668 Prime cards, 381 league-season contexts,
2,805 park-season factor sets, 12 replay packs.

**True-talent cards**: every card is the player's real season, regularized
over years (per-outcome shrinkage toward his own neighboring seasons, with
constants estimated from each era's talent spread) and over eras (one
talent-spread factor per league-decade). It beats raw stats at predicting the
next season on all seven outcomes. See [docs/REGULARIZATION.md](docs/REGULARIZATION.md).

**Engine v0**: weighted multinomial odds-ratio PA model with era blending, park,
platoon, home and fatigue effects; baserunning, steals, bunts, errors, double
plays, starter stamina and hooks, bullpen roles; box scores and play-by-play.
About 12-14k games per second in Node.

**Validation baseline** (full suite: 12 seasons from 1894 to 2025, 10 replays each):

| Metric | Now | Target |
|---|---:|---:|
| League R/G error (RMS) | 1.6% | 3% |
| League K% / BB% / HR% error | 3.2% / 0.6% / 3.9% | 3% / 3% / 5% |
| Batter OBP / SLG MAE (300+ PA) | .006 / .011 | .012 / .022 |
| Pitcher RA9 / ERA MAE (100+ IP) | 0.44 / 0.53 | 0.45 / 0.45 |
| Team RS / RA RMSE per 162 | 42 / 38 | 30 / 30 |
| SB / SH / GIDP volume (sim / real) | 0.90 / 0.96 / 1.00 | 0.85-1.15 |

Closing the misses (team-level RMSE, unearned runs, early-era strikeouts, home
field) is Phase 1. Full report: [validation/baselines/full.md](validation/baselines/full.md).

## Data and attribution

Player statistics come from the Lahman Baseball Database (SABR, CC BY-SA 3.0;
Negro Leagues data licensed from Seamheads), schedules, lineups and park data
from Retrosheet, and ID cross-references from the Chadwick Baseball Bureau
Register (ODC-BY 1.0). Our derived database is released under CC BY-SA 3.0.

The information used here was obtained free of charge from and is copyrighted
by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.

Details and obligations: [DATA_LICENSE.md](DATA_LICENSE.md). No scraping of
sites whose terms forbid it; no logos, player photos or real franchise names
for user teams.

## Code license

Not yet chosen (all rights reserved until decided). The data license above is
separate and already fixed by the sources.
