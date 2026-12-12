# Decisions log

Newest first within each area. Each entry: what we decided, why, and what
would make us revisit it.

## Product assumptions (made instead of asking; revisit any time)

- **D-001 No blocking questions in Phase 0.** Proceeded on defaults: card modes Prime / Any season / Career average; default league environment is a single chosen season (commissioner picks) with "all-time neutral" as an option; monetization cosmetic or flat subscription only.
- **D-002 Negro Leagues statistics are first-class.** They follow SABR's major-league designations as carried in the Lahman 2025 release (Seamheads data). Small samples get the same regression rules as everyone (see D-030), not a separate discount.
- **D-003 Historical team names appear only as historical facts** (replays, validation, player history). User teams get user-chosen names; no logos, no photos.

## Product direction (owner brief, round 2)

- **D-004 Principles become measurable requirements** ([docs/PRODUCT.md](docs/PRODUCT.md)): realism (validation harness), slight randomness (calibrated form layer), no meta (balance harness with explicit targets), parks matter but bounded, 20-80 ratings, awards including Manager and GM of the Year.
- **D-005 Visual language: vintage baseball x classic video game, executed with modern precision.** Pixel type only for scoreboard-like accents; tables and body in highly legible type. The direction is prototyped with real data for owner review before Phase 2 builds on it.

## Data

- **D-010 Lahman 2025 release via SABR's official Box share** (stats 1871-2025, Negro Leagues included). The GitHub "baseballdatabank" mirror is stale and unreachable from our build environment.
- **D-011 Retrosheet game logs for Phase 0** (schedules, parks, starting lineups and pitchers, per-game team totals). Per-season CSVs with parsed play-by-play (`plays.csv`) arrive in Phase 1 for splits and baserunning fits. Retrosheet encodes "not recorded" as -1; the loader converts to missing.
- **D-012 Every source is checksum-locked** in `etl/sources.lock.json`; a changed upstream fails the build until the lock is reviewed and updated. Exception: the Chadwick register only offers a moving `master` URL here, so it is a *floating* source (warning, not failure). It feeds only the ID crosswalk, never stats or the sim, and the actual hashes are recorded per build. Revisit: pin to a commit URL once we can resolve a SHA.
- **D-013 Dataset version = schema + source fingerprint + ETL code fingerprint**, e.g. `pl1-lahman2025-75eb073d28bb-c11a08ba`. Leagues will pin to a dataset version.
- **D-014 Derived database is CC BY-SA 3.0** (share-alike with Lahman). `ATTRIBUTION.txt` ships inside every build; the Retrosheet notice is embedded in every replay pack and report.
- **D-015 Missing source fields are imputed at the league rate, never treated as zero.** Example: batter strikeouts were not recorded in the NL 1897-1909 / AL 1901-1912; those batters get the league K share of their non-hit outs, so their K talent reads as average.
- **D-016 Run environment from player data, not team rows.** Lahman Negro Leagues team rows count league games only while player lines cover all games; team-games are estimated as outs pitched / 26.6.

## Park factors

- **D-020 Park-season factors by outcome** (K, BB, HBP, 1B, 2B, 3B, HR, OUT, R), from home vs road per-PA rates of the clubs that host there, iterated to correct for the road-park mix, normalized to a league mean of 1, smoothed over +-1 season in the same park (center weighted 2x), then regressed: `PF = 1 + (PF_raw - 1) * n / (n + k)` with k from 4,000 PA (HR) to 50,000 PA (HBP). Details: [docs/PARK_FACTORS.md](docs/PARK_FACTORS.md).
- **D-021 Handedness park factors deferred to Phase 1** (need play-by-play). L/R columns exist and currently equal the overall factor (`hand_source = "none"`).
- **D-022 Player cards are park-neutralized at a 50% home share** (`rate / PF^0.5`), then the game's park is applied in odds space.

## Engine

- **D-030 Weighted multinomial odds ratio.** `w_i = L_i * B_i^bb_i * P_i^bp_i * park_i * exp(platoon + home + fatigue)`, normalized. Default pitcher weights: 1.0 for K, BB, HBP, HR, OUT; 0.7 for 1B and 2B; 0.5 for 3B (DIPS: pitchers control balls in play only partly). Batter weights 1.0. Phase 1 fits these against validation once defense is separated.
- **D-031 Era blend default w = 0.8 era-adjusted / 0.2 raw.** Fully relative (w = 1) is the sabermetric standard but makes, say, a 1908 slugger's relative HR dominance translate 1:1 into modern HR totals; fully raw keeps 1890s .370 hitters dominant in any context. 0.8 keeps cross-era comparisons mostly fair while letting stat lines "feel" like the player. Configurable per league; the Phase 1 cross-era fairness test decides whether 0.8 stays.
- **D-032 TypeScript engine, no Rust/WASM.** Benchmark: ~12-14k full games/s single-threaded in Node 22. A 162-game, 30-team season (2,430 games) runs in ~0.2 s. Revisit only if Phase 3 job throughput needs >10x.
- **D-033 Deterministic RNG: sfc32 seeded by cyrb128 of a string seed** (32-bit integer ops only, identical on every JS engine). Game seed = league seed + game id; the stream is pinned by a snapshot test.
- **D-034 Platoon and home effects are applied relative to what a card already contains** (a righty's line already reflects ~72% same-side pitchers), so cards stay unbiased on average.
- **D-035 Phase 0 calibration constants (to be replaced by Phase 1 fits):** DP on ground ball with a force 0.48 (scaled by league GIDP/PA), steal attempts per PA = sbAtt / 1.1, bunt rate = team SH/PA / 0.12, 60% of fielding errors put the batter on base. These came from the first harness runs (SB, SH and GIDP volumes moved from 0.6-0.7x to 0.9-1.0x of real).
- **D-036 Fatigue applies only beyond stamina.** Real stat lines already include normal in-game fatigue; tested with fatigue disabled (no change in run bias), so it is not the source of the Phase 0 run excess.

- **D-037 Form layer (slight randomness), calibrated to real game-level variance.** Log-scale SDs: pitcher day 0.07 (per appearance), hitter form 0.03 (per game), game-day environment 0.02 (shared). Without it the sim was slightly too consistent (2019 runs-per-team-game SD 3.26 vs 3.32 real, shutouts 5.2% vs 5.5%); with it, 3.35 vs 3.32 and 5.4% vs 5.5%. Deadball-era under-dispersion (1908 SD 2.6 vs 2.8) is not a form effect (error clustering, Phase 1). Cost: pitcher ERA MAE +0.03 on the full suite. Commissioners can scale it within bounds.

## Value and salary

- **D-040 Prime Value v0 = wins above replacement per 162 team games**, from park-neutral custom linear weights (calibrated BaseRuns derivatives per league-season), positional adjustment by games share, baserunning, replacement at 20 runs/600 PA (era scaled); pitchers from a 50/50 blend of park-neutral RA9 and FIP vs a replacement RA9 (1.277x league for starters, 1.062x for relievers). Runs to wins with RPW = 0.75 x (both teams' R/G) + 3. Details: [docs/VALUE_METRIC.md](docs/VALUE_METRIC.md).
- **D-041 Price what the sim plays.** Draft cards regress small samples toward league average with weight `min(1, n/full)^0.5` (full = 500 PA / 650 BF). The same regressed rates drive both the sim and the value, so a 305-PA hot streak is neither underpriced nor overpowered.
- **D-042 Workload caps when scaling to 162 games:** 750 PA and 350 IP. Prevents 1880s 600-IP seasons from scaling to impossible workloads.
- **D-043 Salary v0 curve:** `$M = 0.5 + 3.0 x WAR + 0.30 x WAR^2` (convex: stars carry a premium). Recalibrated in Phase 2 with an auto-draft optimizer so no cap strategy dominates.
- **D-044 Prime season = max Prime Value across a person's seasons**, counting pitchers' hitting only for two-way seasons (300+ PA and 50+ IP).

- **D-045 Ratings on the 20-80 scouting scale**, era-relative tools from the regressed card, absolute Stamina, Overall linear in Prime Value with 80 anchored at the top 0.1% of Prime cards ([docs/RATINGS.md](docs/RATINGS.md)).
- **D-046 Salary curve is owned by the balance harness.** The v0 curve stands until the harness (Phase 2) can test "no meta"; pricing changes must pass its targets.
- **D-047 Elite-tier era skew: diagnose with the pool, fix with price.** v0 had the 1880s 4.2x over-represented among 70+ OVR cards and 2000-2025 at 0.16-0.23x. True-talent cards (D-049) and the 260-IP cap (D-048) restore modern stars (Bonds, Judge, Maddux at the top) while keeping the legends real (Ruth, Josh Gibson, Cobb, Williams). Early eras and the 1920s-30s Negro Leagues remain over-represented among elite cards (pool index 1.8-2.6x for the 1880s-90s, 1.7-1.9x for the 1920s-30s; 1870s 4.9x on 39 regulars). Top-to-bottom decade spread fell from 24x to 10x, and elite cards since 2000 rose from 16 to 40. We accept that: history is not evenly distributed, and a meta comes from mispricing, not from where great players came from. The binding target stays the PRODUCT.md title-winner share, measured by the Phase 2 harness, with price as the lever. The pool index is a diagnostic on the balance monitor.
- **D-048 Pitcher workload cap 260 IP per 162 games** (was 350). In the sim, rotation size comes from league rules, so a 600-IP 1884 season cannot actually be used at that volume; the cap is about a modern-era workhorse.
- **D-049 True-talent cards: real stats, regularized over years and eras** ([docs/REGULARIZATION.md](docs/REGULARIZATION.md)). Per-outcome shrinkage with k estimated from each league-decade's true-talent spread (method of moments), toward the player's own neighboring seasons (within 3 years, weight 0.7^gap) rather than league average; then one talent-spread factor per league-decade, (sd_ref/sd)^0.5 with AL/NL 1990-2025 as reference, scales every outcome's edge. Held-out test (predict next season, 26,417 pairs): beats raw rates on all 7 outcomes and the v0 single weight on 6 of 7. Lambda 0.5 rather than 1: full equalization cut Ruth 1921 to the level of an ordinary star.

## Validation

- **D-050 Replay with real lineups.** Each season replays game by game with real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides the rest. This isolates engine error from playing-time allocation. Pre-1901 game logs mostly lack lineups; those seasons use synthesized lineups (flagged in reports).
- **D-052 Game-distribution metrics** (runs SD, shutouts, one-run games, blowouts) are tracked as diagnostics, and the form layer is tuned against them.
- **D-051 Two suites.** `quick` (1927, 1968, 2019; 20 replays) gates every push; `full` (12 seasons, 1894-2025; 10 replays) runs nightly. Baselines live in `validation/baselines/`; CI fails if a gated metric worsens past its tolerance. Targets in `validation/targets.json` become hard gates (`--enforce-targets`) at the end of Phase 1.

## Stack

- **D-060 pnpm workspaces, TypeScript strict, Vitest, tsx.** The engine is consumed from source in-repo through a custom export condition (`@prime/source`), and from `dist` elsewhere.
- **D-061 Proposed for Phase 2:** Next.js (App Router) for the web app; Postgres with Drizzle ORM (typed, SQL-first, light migrations); pg-boss for scheduled sims, so Postgres is the only infrastructure dependency (no Redis); Auth.js and payments stubbed.

## Design

- **D-070 Visual direction "Scorecard & Scoreboard".** Scorecard paper ground (#F3EEE2) and pencil ink (#1B1D1A) for reading; hand-operated scoreboard green (#1E3B2F) with bulb amber (#F2B53A) for live moments (draft clock, line scores, OVR badges); seam red (#B3362B) reserved for problems, always with a label. Type: Big Shoulders Display (display), Silkscreen (pixel labels only), IBM Plex Sans Condensed (reading and tables), IBM Plex Mono (figures), VT323 (scoreboard numerals). 20-80 grades use an orange-gray-blue diverging tint centered on 50. Hard 2px borders and offset shadows, no blur, glow or gradients. Details in [docs/DESIGN.md](docs/DESIGN.md); pending owner review.
- **D-071 Show the regularization, and give it a game skin.** Player cards show the real season, the card the sim draws from, and the league average side by side, plus the run value at each adjustment step, so true-talent cards read as fair rather than as hidden nerfs. The front door is a title screen (pixel ballpark, game menu, league ticker) and league life is told through season stories built on real-data charts. Boards in `design/canvas/`; pending owner review.
