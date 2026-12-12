# Phased plan

Product principles and their measurable targets: [PRODUCT.md](PRODUCT.md).

Each phase lists deliverables, the tests that prove them, and the acceptance
criteria that close it. "Validation" means the harness in
`packages/validation` (see [VALIDATION.md](VALIDATION.md)); every engine change
runs it, and CI fails on regressions against the committed baseline.

---

## Phase 0: Foundations (in progress, most items done)

**Deliverables**
- [x] pnpm TypeScript monorepo (`packages/engine`, `packages/validation`), Python ETL (`etl/`).
- [x] Reproducible ETL: checksum-locked sources (`etl/sources.lock.json`): Lahman 2025, Retrosheet game logs, Chadwick register. Versioned output `data/build/<version>/`; the version hashes both inputs and ETL code.
- [x] Player database: person-season batting and pitching cards (park-neutral per-PA rates plus league baselines), speed and steal tendencies, stamina, positions, ID crosswalk.
- [x] League-season contexts for all 381 league-seasons (1871-2025, Negro Leagues included).
- [x] Park factors by outcome for every park-season in the game logs (2,805), regressed and smoothed.
- [x] Prime Value v0 (WAR per 162), salaries v0, Prime season per person ([VALUE_METRIC.md](VALUE_METRIC.md)).
- [x] Engine v0: seeded RNG, weighted odds-ratio PA model, era blend, park/platoon/home/fatigue terms, baserunning, steals, bunts, errors, DPs, hooks, bullpen roles, box score and play-by-play.
- [x] Validation harness: replays real seasons game by game with real lineups and starters; reports league, team and player error vs targets; baselines committed; CI regression gate.
- [x] CI: typecheck, unit tests, benchmark, ETL build + integrity check, validation gate, nightly full suite.
- [x] Form layer (slight randomness) calibrated to real game-level variance; game-distribution metrics in the harness.
- [x] 20-80 ratings for every card (tools + Overall).
- [x] Design direction prototype with real data: style sheet, phone player card, draft board, era-balance monitor ([DESIGN.md](DESIGN.md)); awaiting owner review.
- [ ] Negro Leagues replay packs (Retrosheet Negro Leagues CSVs) and a synthetic-schedule replay mode for seasons without game logs.
- [ ] ETL unit tests on synthetic fixtures (contexts, park factor method, imputation).

**Tests**: engine unit tests (RNG determinism and stream pinning, odds-ratio identities, era-weight behavior, park and platoon direction, box-score consistency, run-environment sanity); `etl check` dataset invariants; validation quick suite in CI.

**Acceptance**: `pnpm etl && pnpm test && pnpm validate` works from a clean clone; the dataset check passes; the baseline report is committed (`validation/baselines/`).

---

## Phase 1: Engine accuracy pass

**Deliverables**
- Fit baserunning advancement, out-type mix, DP and error rates per era from Retrosheet play-by-play (`plays.csv`), replacing the modern constants in `RUNNING`.
- Reached-on-error rate per era from Retrosheet `b_roe` (replaces the 0.6 x errors constant); unearned-run handling via inning reconstruction.
- Handedness splits: league platoon effects per era, per-player splits regressed to them, handed park factors (L/R) from play-by-play.
- Pinch hitters, defensive substitutions, reliever rest and availability, starter rest days.
- Defense: range and arm ratings by position (Lahman fielding plus play-by-play where available), and separation of pitcher and defense on balls in play (calibrates the pitcher BIP weights).
- Fit per-outcome batter/pitcher weights and the home-field terms against validation.
- Engine-measured value: insert each card into an average team, measure run impact, recompute Prime Value and salaries ("recompute when the engine changes" becomes a pipeline step).
- Cross-era fairness tests: average teams from any two eras split ~.500 in a neutral context at era weight 1.

**Tests**: per-era advancement tables checked against play-by-play frequencies; validation full suite; cross-era fairness test; property tests (no negative stats, outs = 3 x innings, PA identity).

**Acceptance (full suite, gated in CI)**: league R/G error <= 3% RMS; K/BB within 3%, HR within 5%; team RS and RA RMSE <= 30 runs per 162; batter OBP MAE <= .012 and SLG MAE <= .022 (300+ PA); pitcher ERA and RA9 MAE <= 0.45 (100+ IP); SB, SH, GIDP volumes within 15%; home W% .52-.56. `--enforce-targets` turned on in CI.

---

## Phase 2: Draft, search, rosters, settings, single league with CPU teams

**Deliverables**
- `apps/web`: Next.js (App Router) mobile-first UI; design system with dense data tables (sticky headers, column pinning, virtualized rows); no gradients, no emoji, no logos.
- Postgres schema with a typed ORM (Drizzle); loader from `data/build/<version>` into versioned tables; leagues pinned to a dataset version.
- League creation: 4-32 teams, CPU fill, season length, playoff format, rule era (DH, extra-inning runner, pitch-clock era), league environment (a specific season or all-time neutral), era weight, card mode (Prime, Any season, Career average).
- Draft modes: salary cap (budget + roster size), snake, auction; one person per league (enforced in the DB with a unique constraint on league + person).
- Player search: filter by any stat, era, position, handedness, salary, PA/IP, era-adjusted OBP/SLG, value per $1M, runs saved per $1M; saved searches; side-by-side compare; draft queue with auto-draft.
- Roster validation with fixes (duplicates, positions, PA/IP shortfalls: "this rotation needs 1,350 IP; you have 1,210").
- Ballpark catalog (every park, dimensions, factors by outcome and hand) and custom park builder.
- **Design system**: tokens, type scale, table and chart components, scoreboard and pixel accents, motion rules; reviewed against the design checklist in PRODUCT.md.
- **CPU GMs** with distinct draft strategies and difficulty levels.
- **Balance harness** (headless): thousands of CPU-drafted leagues across strategies, parks and eras, full seasons simulated; reports strategy spread, must-own players, title-winner diversity, era balance and park impact against the targets in PRODUCT.md. Runs nightly; salary and usage-cap changes must pass it.
- Salary curve and per-card pricing calibrated by the balance harness.

**Tests**: DB constraint tests (duplicate person rejected); search performance (p95 < 150 ms over all 117k player-seasons with 5 filters); draft state machine tests (snake order, auction bidding, cap math); optimizer test (no cap strategy beats a balanced field by more than 3 games per 162 on average); Playwright mobile smoke tests; accessibility checks.

**Acceptance**: create a 12-team league with CPU fill, complete a salary cap draft on a phone viewport, get a valid roster, run an instant preview game in the browser.

---

## Phase 3: Season play

**Deliverables**
- Scheduler (balanced schedules for any team count and length), job queue (pg-boss on Postgres) running sims on a cadence, idempotent and replayable from seeds.
- Manager AI driven by user settings: lineup vs L/R, rotation, bullpen roles, hook, pitch limits, bunt, steal, hit-and-run, closer usage; fatigue tied to real PA/162 and IP/162.
- Box scores, play-by-play, standings, league leaders, team and player stat pages, playoffs (configurable formats), league history and record book.
- Advanced stats for players, teams and GMs (WAR, WPA, leverage, park-neutral lines, splits); GM career stats and rankings.
- Visualizations: standings race, playoff odds (Monte Carlo rest-of-season), win probability and WPA per game, run expectancy, spray charts (engine emits hit zones), team fingerprints, salary-vs-value frontier.
- Awards each season: MVP, Cy Young, Reliever, Newcomer, Silver Slugger, Gold Glove, All-League teams, Playoff and Series MVP, Comeback, Manager of the Year (wins over projection), GM of the Year (wins added per payroll), triple crowns, Iron Man, Bargain of the Year. Records, milestones, Hall of Fame for user GMs and teams.

**Tests**: schedule generator invariants; job idempotency (re-running a day changes nothing); replay test (re-simulating a stored game seed reproduces the box score exactly); usage caps enforced over a season.

**Acceptance**: a 162-game, 30-team league simulates a season in under 2 minutes of job time; standings, leaders and box scores are consistent with the game log.

---

## Phase 4: Depth and polish

Trades (user-user and CPU with fairness checks), waivers, AAA roster with call-ups and options, injuries toggle, platoon-aware CPU managers, dynasty mode with keepers, awards and Hall of Fame, head-to-head single games, tournament of champions, draft assistant that explains value per dollar and roster holes in plain English. Monetization: cosmetic or flat subscription only.

**Acceptance**: each feature ships with its own tests and an inline-help pass; trade fairness checks validated against engine-measured value.
