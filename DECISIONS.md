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
- **D-017 Lahman's league code "NA" is the National Association, not a missing value.** Pandas read it as null and silently dropped 1871-75 (737 batting rows, Spalding and Barnes among them). Every Lahman and build CSV is now read with `keep_default_na=False`. Thin league-seasons (Eastern and Western Colored Leagues, independent clubs under 500 PA) borrow their run environment from neighboring seasons of the same league or league family and say so in a `pooled` column.
- **D-018 The catalog audit gates every build** (`etl audit`, part of `etl all`; report in [docs/DATA_AUDIT.md](docs/DATA_AUDIT.md)). It fails the build if any playable person-season (a PA or a recorded out) lacks a card, any card lacks a source season, any counting stat differs from Lahman, any of 39 record-book benchmarks misses, or either draft pool drops a playable person. Club-total reconciliation and field coverage are reported, not gated (Lahman's own team and player tables disagree slightly).
- **D-019 Unrecorded handedness is "?", never guessed.** 2,551 carded people have no recorded bats (mostly the 1870s-90s and early Negro Leagues; 108 of 25,876 seasons with 300+ PA). The engine applies no platoon split when either side is "?". Retrosheet's biofile would fill 3, so it is not added as a source.

## Park factors

- **D-020 Park-season factors by outcome** (K, BB, HBP, 1B, 2B, 3B, HR, OUT, R), from home vs road per-PA rates of the clubs that host there, iterated to correct for the road-park mix, normalized to a league mean of 1, smoothed over +-1 season in the same park (center weighted 2x), then regressed: `PF = 1 + (PF_raw - 1) * n / (n + k)` with k from 4,000 PA (HR) to 50,000 PA (HBP). Details: [docs/PARK_FACTORS.md](docs/PARK_FACTORS.md).
- **D-021 Handedness park factors deferred to Phase 1** (need play-by-play). L/R columns exist and currently equal the overall factor (`hand_source = "none"`).
- **D-022 Player cards are park-neutralized at a 50% home share** (`rate / PF^0.5`), then the game's park is applied in odds space.
- **D-089 Every park that hosted a logged game has factors.** Box totals are missing for the 1880s and most of the 1870s and 1890s, but every game has a score. Runs use every scored game (76 PA-equivalents per game); outcome factors are regressed toward the value the park's run factor implies, with slopes fitted on park-seasons with full box data (HR 1.62, 2B 0.77, 3B 0.59, K -0.25 per unit of run factor), so a scores-only park gets outcome factors and `pf_source` says which kind it has. 3,181 park-seasons across 264 parks (was 2,805 across 158); modern factors moved by .009 (runs) and .015 (HR) on average. Agreement with Lahman's BPF is a build gate (0.67 in 1871-89 up to 0.93 since 1960; fail below 0.6). Details: [docs/PARK_FACTORS.md](docs/PARK_FACTORS.md).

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
- **D-093 Negro Leagues park factors from Retrosheet's Negro Leagues game data; Retrosheet owns park codes.** The same method runs on 5,565 Negro Leagues league games, normalized within the Negro Leagues (they never met major-league clubs in these records), with the majors' run-to-outcome slopes; where a park also hosted major-league games within three seasons, the Negro Leagues sample is regressed toward that park's MLB factor. Club-seasons with no logged home games borrow their park's nearest-season factor (regressed 0.85 per year, at most ten years), matched by name in the club's own city. Coverage of Negro Leagues PA: 45% own games, 30% borrowed, 25% neutral (1905-1932 parks with no game data anywhere). Lahman's Parks.csv numbers about twenty Negro Leagues grounds differently from Retrosheet, so the catalog takes code meaning from Retrosheet's ballpark list. Major-league cards are unchanged; Gibson's 1942-46 Grays cards rose about a win (Griffith Stadium HR factor 0.46). Details: [docs/PARK_FACTORS.md](docs/PARK_FACTORS.md).
- **D-095 Build-your-own ballpark from physics, held to history** ([packages/parks](packages/parks), [docs/PARK_BUILDER.md](docs/PARK_BUILDER.md)). Fences and walls at five points (drawn as a smooth curve and evaluated slice by slice), elevation, temperature, humidity, wind, roof, humidor, surface, infield, foul ground, corners and batter's eye become outcome factors. The mechanisms are carry from air density and wind, a fly-ball distance tail, wall-ball doubles, room in the gaps, and runs from BaseRuns. Every factor is held to the 1st-99th percentile of real park-seasons. Runs past that range tone every effect down together, so the engine's factors always match the shown run factor. No public park-dimension dataset could be used for calibration (the parks catalog's dimension columns are empty, and Wikipedia rate-limits this environment), so the constants are physical and checked against our real factors for Coors-, Fenway- and Oakland-like shapes. Rejected: setting factors directly with sliders (that is just picking numbers; the builder's fun is cause and effect).
- **D-090 Fielding: runs saved and 20-80 grades by position** ([etl/prime_etl/fielding.py](etl/prime_etl/fielding.py), [docs/RATINGS.md](docs/RATINGS.md)). Lahman has putouts, assists, errors, double plays and (mostly) innings for every season, and no zone data before the 2000s, so defense is a range-factor method with context: plays made above an average fielder at the position in that league-season over the same outs, scaled by the team's balls-in-play rate; errors saved; outfield assists, catchers' caught stealing and passed balls; double plays. Each rate is regressed toward the player's neighboring seasons at the position, then toward average. A range play is weighted 0.30 runs, which sets the spread at shortstop and center field to about 9-11 runs per 150 games, as zone systems find. Cards carry `def` (Defense, Range, Hands, Arm at each position played) and `fldRuns`. Ten anchors gate every build (Andruw Jones 1999 78, Mays 1954 74, Ozzie Smith 1980 71, Bench 1972 arm 80; Jeter 2005 37, Piazza 1997 33). The engine does not use these yet (next: balls-in-play defense, with defense removed from pitcher cards).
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

## Draft

- **D-080 Catalog everyone; pool depth is a league setting.** All 23,882 people with a playable season are carded (117,786 seasons). Regularization (D-049) already makes a 40-PA season fair, so a minimum exists only to cut clutter. It is measured in games at a 162-game pace (`g162`, `careerG162`), so the National Association's 60-game seasons and the Negro Leagues' short league schedules count fully: a raw 100-game career minimum keeps 46.6% of MLB players but only 20.7% of Negro Leagues players, while 100 games at a 162 pace keeps 47.6% and 43.4%. Defaults: Prime League draws from careers of 100+ games at a 162 pace (11,261 people); options are Everyone, 50, 100, 250, 500 and 1,000.
- **D-081 Auto-fill fills any open slots, in a style, with seeded randomness** ([packages/draft](packages/draft)). Salary is convex in wins, so the filler solves for the price of a win at which the open slots would spend exactly the money left, takes the card that maximizes importance x (wins at the slot + style lean) - price x salary + noise, and re-solves after every pick; an upgrade pass spends leftovers. Styles are leans measured in wins, never quotas, so a great right-handed bargain still beats a poor lefty in Lefty Heavy. Up to two styles blend. Themed styles (Time Machine, Hometown, Wild Card) roll their theme from the seed. Noise is a Gumbel draw keyed by (seed, slot, card): the same seed reproduces a club and a reroll changes it. Wildness 0 removes the noise entirely; the default is 0.35. Locked slots, people taken elsewhere in the league and the cap are hard constraints. A filter (one club-season, an era, a league) restricts candidates, and a slot the filter cannot fill goes outside it with a note.
- **D-082 Real club names as factual labels.** Search understands "1986 red sox", "86 sox" (both clubs), "1984-86 tigers" and "homestead grays", and shows the club-season the way a record book does. Club names never become user team names and never come with logos or colors. Opponents in the Barnstorming Tour keep the city, league and year label, because there the club is a game opponent rather than a fact being looked up.
- **D-083 Default roster and cap (provisional):** 9 starters with a DH, 4 bench including a backup catcher, 5 starters, 8 relievers including a closer; cap $200M; minimum salary $0.5M. The balance harness (D-046) owns the final numbers.
- **D-084 Cards carry the two halves of their value** (`batWar`, `pitWar`). Without them, a second baseman's one inning on the mound made his hitting value count at closer. A pitcher's own hitting counts as 0 except in two-way seasons (D-044).
- **D-085 Sim value: price what the engine plays, in the league's environment** ([packages/draft/src/simvalue.ts](packages/draft/src/simvalue.ts)). The style tournament found the dataset's Prime Value explains 1% of a club's sim record: it prices seasons in their own era, and half of a pitcher's price comes from actual runs allowed. Sim value runs each card through the engine's own plate-appearance model against a league-average opponent in the league's environment, turns outcomes into runs with linear weights, and uses the engine's measured usage (starters about 85% of their card's outs per start; about 140 outs per reliever per 162 games). Per-role coefficients came out at 0.88-1.09 wins per card win. It is recomputed whenever the engine or the league environment changes, as the original brief asked for salaries.
- **D-086 Balance harness v1 is the style tournament** (`pnpm balance:styles`, [docs/BALANCE.md](docs/BALANCE.md)). Over 82,080 games: 12 of 19 styles in the .470-.530 band on dataset prices; 17 of 19 on sim prices with a near-linear curve (0.5 + 3.6 W + 0.03 W²), spread .083. The two outside (On-Base Machines .554, Moneyball .533) reflect a walk premium the engine pays beyond linear value, most likely team-level run-scoring nonlinearity: the engine's measured linear weights match the textbook table in proportion. Dataset salaries stay on the v0 curve until the walk premium is addressed by measuring marginal runs in an average club (Phase 1); then sim value on the near-linear curve becomes the league default.
- **D-087 Prime cards carry their career's club-seasons** (`clubs`), so "1986 red sox" in a Prime league finds everyone who played for that club, each on his Prime card (Rice 1978, Boyd 1985). Pinch-hit-only seasons are labeled DH, not C (Lahman's position columns are all zero, and `idxmax` picked the first; 940 seasons), and a generic "OF" becomes the most-played outfield spot.
- **D-088 Price hitters in the lineup a league drafts** ([packages/draft/src/simvalue.ts](packages/draft/src/simvalue.ts), [docs/BALANCE.md](docs/BALANCE.md)). The walk premium in D-086 was lineup compounding: drafted leagues score about 6 runs a game, and the engine values a walk at 38% of a home run in an average lineup but 46-48% in star lineups. Sim value now turns a hitter's outcomes into runs by what he adds to a lineup of the league's best `clubs x 9` hitters, with BaseRuns fitted to the engine (B = (1.4 TB - 0.8 H - 3.7 HR + 0.1 BB) x k, k calibrated to the league's run level). That lineup sets only the relative value of hitters: their total over the drafted hitters is rescaled to the linear-weight total, and pitchers keep D-085's pricing, because pricing everyone against a drafted staff or in a drafted league's runs per win broke the hitting/pitching split (Power Bats .676, Ace Rotation .397). Result over 82,080 games: 17 of 19 styles in band, spread .065 (was .083), On-Base Machines .497 (was .554), Moneyball .506 (was .533). This is the pricing leagues should adopt once the owner approves (D-046).

## Leagues

- **D-091 League settings, presets and membership are one typed model** ([packages/league](packages/league), [docs/LEAGUES.md](docs/LEAGUES.md)). Every setting has a label, plain help text, limits and a "more" flag that keeps the first screen short; `validate` returns problems with a one-tap fix each, and `consequences` turns the settings into plain sentences (when the draft ends, how many players each club can choose from, when the champion is crowned) shown before saving. Joining is a short code (`WORD-NNNN`, no 0/1/O/I) or a link; an invite can hold a specific seat; a commissioner can require approval; anyone joining before the draft takes a CPU seat, and after the draft takes over a club on autopilot. User club names that match a real major-league or Negro Leagues nickname are refused, with suggestions.
- **D-092 The full-season Standard league is the main game.** Defaults are the Standard league: any real season of any player, 12 clubs, 162 games, 25-man rosters that cover all eight positions with 12+ hitters and 6+ pitchers and real seasons adding up to 4,800 PA and 1,200 IP, open draft over 72 hours, a 4-club playoff. It is the first preset and every other preset is a change from it. The best-season mode, previously "Prime", is labeled "Peak season" (card type) and "Peak League" (preset); its internal value stays `prime` so stored leagues and the dataset's `prime_pool.json` keep working. The product name is the owner's call; the code's `@prime/*` package names are internal.

- **D-094 Playing time: regularized talent, real-volume budgets, and prices that charge for missing time** ([packages/season](packages/season), [docs/SEASON.md](docs/SEASON.md)). Small samples were already fair on rate (D-041, D-049); this makes them fair on volume. With the league's playing-time cap on, a card may play its real PA or outs, at a 162-game pace (capped at 750 PA / 260 IP), times the cap, scaled to the schedule. Past it, a player plays only when no one else can, and plays tired (about 10% worse). Sim value multiplies a card by the share of a full job its budget fills and charges `SHORTFALL` wins (hitters 2, starters 3, relievers 1.5 per full job-season, the setting that left the fewest overused players and the tightest style balance in a 4-way calibration) for the rest, because a 25-man roster has no free replacement. Roster minimums (Standard 4,800 PA / 1,200 IP) are counted at a 162-game pace, and Standard's cap is 1.25 so that the minimums cover a season. Validation warns, and offers the cap that fixes it, when they don't. Auto-fill meets the minimums, its style leans count only for the share of a job a card fills, and a reliever in a rotation slot is valued at half. Fatigue (rest days, short rest, bullpen availability) is a separate on/off switch. Considered and rejected: a hard per-card PA floor for eligibility (it throws away the real 30-PA cards people enjoy) and pricing on rate alone (a 30-PA card becomes a cheap MVP who plays 162 games).
- **D-096 Standard's draft has no clock, and rivals may share a player** ([packages/league](packages/league), [docs/LEAGUES.md](docs/LEAGUES.md)). The owner's rule: Standard means unlimited time to build a club, the way WhatIfSports open leagues work. `draft.openHours` 0 now means no deadline; rosters lock when the season starts, or on `draft.lockDate` if the commissioner sets one. `pool.uniquePeople` (a yes/no) became `pool.duplicates`: `perClub` (Standard: you and a rival can both take 1927 Ruth, you can't carry two Ruths), `perLeague` (one club per person; Peak League and Dynasty use it, where scarcity is the point) or `allowed` (a club may carry two seasons of one person). The pool-depth check only applies to `perLeague`. No preset runs a timed draft; Quick Play uses a 24-hour open draft and Solo an untimed one. The CPU fill and the season benches follow the setting (`--dupes`). The custom-park limit gains `off`: the model skips the history clamps but stops each factor at 0.25x-4x, and the engine's renormalized weights keep every rate a valid probability (tested). Rejected: keeping a 72-hour first-come race as the default (it rewards being online, not building well).
- **D-097 The playable web app is a static single-page game that saves in the browser** ([apps/web](apps/web)). Vite + React, not the Next.js app of D-061 yet: the whole season sim already runs client-side (a 162-game, 12-club season takes about a second), so a static build can be played and shared today, and the server (accounts, invites, scheduled sims) adds on later without changing the game code. Data ships as plain JSON (`pnpm --filter @prime/web data`): the artifact host refuses `.gz`, and static hosts compress text anyway. Leagues, box scores and the park library live in IndexedDB (`prime-league` v2: leagues, index, games, parks) with an in-memory fallback, and every league exports as a save code. Cards are priced at their best use: a card's war is the larger of its bat, its arm, or both, instead of bat + arm, because adding a negative bat to a strong arm made 1870s pitchers listed in the outfield (Golden 1878, Moffet 1884) bargain aces that every auto-filled club took. Measured with 6 seeds of 12 styles at shortfall 2/3/1.5: best-use pricing gives R/G 5.85, 0.20 past-budget notes per team-game, style RMS 4.6 wins; the old sum gives R/G 5.36, 0.02 and RMS 3.1, but only because clubs exploited the cheap two-way aces. The remaining spread is the open sim-value slope item (a priced win buys about 0.2-0.4 real wins in these runs; elite starters overvalued, deep bullpens undervalued). Coverage uses each card's fielding positions; extra innings follow the league's runner rule. Working title on screen: "Pennant Chase" (owner's call).
- **D-098 Era translation for cross-era leagues** ([packages/draft/src/translate.ts](packages/draft/src/translate.ts), [docs/REGULARIZATION.md](docs/REGULARIZATION.md) section 3). Era-spread normalization (D-049) shrinks a card's overall edge, but it uses one factor for every outcome, and the engine plays outcomes as ratios to the card's own league. In a low-home-run league the HR spread is huge (the 1920s AL's HR talent sd is 1.12 in log-ratio units against 0.56 for 1990-2025), so Ruth 1920 or Josh Gibson 1943, dropped into a modern environment, hit 100+ home runs (Gibson .459/.543/1.079, 105 HR). Now each outcome's log-ratio is scaled by `clip((sd_target / sd_card)^0.75, 0.35, 1.15)`, with sd per league-decade and outcome from the ETL's `talent_spread.csv`; the target is the league's environment (or the 1990+ reference in a neutral league). Gibson '43 plays 79 HR per 600 PA (.584 wOBA), Bonds '01 76 (.574), Ruth '20 70 (.555): still the best hitters ever, no longer cartoons. Outcomes a league didn't record (HBP before 1884) play as average. Validation replays are untouched (cards there play in their own league, where every factor is 1). Auto-fill caches its eligible lists per pool and slot, which with the translation took league creation in the browser from 16 s to 8 s.
- **D-099 Every U.S. town as a home, with its real ballpark weather** ([etl/prime_etl/places.py](etl/prime_etl/places.py), [docs/PARK_BUILDER.md](docs/PARK_BUILDER.md)). Sources are U.S. Government works in the public domain, pinned in `etl/sources.lock.json`: Census Gazetteer 2024 (32,041 places, 17,451 towns and townships from county subdivisions, 33,642 ZIP codes), Census 2024 population estimates (search ranking only), NOAA 1991-2020 hourly climate normals (461 stations), and the GHCN-Daily station list (elevations; floating upstream). Game-time weather is the 6-9 pm local standard time normal, April-September, from the three nearest hourly stations moved to the town's elevation (3.6 F per 1,000 ft for temperature, 1.1 for dew point) and weighted by inverse distance squared; humidity from dew point; the prevailing wind is the nearest station's resultant (vector-mean) wind, the steady push a park feels night after night, not the gusty average (Chicago 1.0 mph from the east at that hour; San Francisco 14 mph from the west). Elevation is the nearest of 78,000 GHCN stations, usually inside the town. Puerto Rico and the Pacific territories are left out until a climate source covers them (the nearest hourly station is 1,600 km away). A park's orientation turns the town's wind into a field direction. Anyone can instead make up a place: a pin anywhere on the map, a name, and every number by hand. In the app a club has a home town and a home park, chosen when the league is made or later in club settings, and one tap builds a neutral park in the town's air. Rejected: an online geocoding or weather API (rate limits, terms, and the game must work offline), and averaging the wind's speed regardless of direction (it makes every windy plains town a wind tunnel).
- **D-100 Standard is a full GM game: real stats on screen, MLB rosters, a real calendar, and our own analytics** ([apps/web](apps/web), [docs/DRAFT.md](docs/DRAFT.md), [docs/LEAGUES.md](docs/LEAGUES.md), [docs/SEASON.md](docs/SEASON.md)). (1) **Scouting report.** Showing every manager the sim's projected wins next to each card made Standard too easy: sort by value per dollar and you are done. WhatIfSports shows real stats and you judge the player. `draft.scouting` is now `stats` in Standard (every real line, OPS+, ERA+, FIP, bio, fielding history; the card's translation into the league's era stays visible because the sim plays it), `grades` adds the 20-80 grades, `full` adds the sim's wins for beginners. The price is always shown and always comes from the sim: the skill is finding the players who outplay their price in this league's park, era and lineup. (2) **Full real lines.** The ETL adds G, CS, HBP, SH, SF, IBB, GIDP and OPS+ (league-adjusted, not park-adjusted, because pre-1900 and Negro Leagues park factors are thin) to batting lines; CG, SHO, GF, R, ER, WP, HBP, BK, BF, IBB, FIP and ERA+ to pitching lines; birthplace, height, weight and debut (the first season in our data when that is earlier than Lahman's major-league debut, as for 1908 Jose Mendez) to bios. Web pool format `pl-pool/3`. (3) **The GM browser**: one virtualized table of every card with five column views, sort on any column (rate stats rank 150 PA / 50 IP seasons first), filters on every stat, saved searches and CSV. (4) **MLB roster rules**: 26 active, at least 13 position players, at most 13 pitchers (`roster.maxPitchers`, 0 = no limit), DH on by default and one tap off; old saves migrate to v2 with no pitcher limit and a manual calendar so nothing changes under them. (5) **Calendar**: `season.advance` scheduled (Standard, 3 game days a day) or manual; a scheduled league catches up on open; paces from a real season (1 a day) to every hour; play a day, a week, a month or the rest at any time. (6) **Analytics**: batting runs with the out's value fit to the league, park factors from home and road scoring, wOBA, wRC+, OPS+, FIP, ERA+, FIP-, WAR sized to 1,000 per 2,430 games; award races on them. Measured: WAR totals 0.965-0.970 of target over three seasons, club WAR vs wins r = 0.70-0.77 (no fielding yet). Rejected: hiding prices (the cap would be guesswork), and keeping the sim's wins visible by default (it turns drafting into sorting).
- **D-101 Many leagues, easy to find: the My leagues hub, a manager profile, and seasons that build a record book** ([apps/web](apps/web), [docs/LEAGUES.md](docs/LEAGUES.md)). (1) **Hub.** "Load league" listed names and a saved time; a person with five leagues couldn't tell which needed them. Each league is now a card with the person's pennant and club, record and place, the phase, one line on what to do next, the preset, size and cap, and when it was last played; one button opens it on the right screen. Search (league, club, preset), sort (recent, live first, A-Z), and a More sheet: rename, new league like this one (its settings go to the wizard), save code (copy or download), delete. Import folds away below. The index row carries these fields (`LeagueSummary`), so the list never loads whole leagues; rows written before this are summarized again once. (2) **Manager profile.** A name and pennant color kept on the device, put on every new league's first club, with a career (leagues, seasons, record, titles) read from the index. It is the stand-in for the online account (D-061), not a login. (3) **Seasons and the archive.** A finished league could only be looked at. Now "Start season N" files the season in `LeagueSave.history` (champion, runner-up, best record, final table with seeds, awards, top five in twelve stats, league R/G, AVG, ERA) and reopens the build with the same clubs, settings and parks and a new seed; people keep their rosters, CPU clubs rebuild by default. Save version 3 (migration adds `seasonNo: 1`, `history: []`). (4) **Record book** (Stats tab, and on the build screen): champions by season, all-time club lines, single-season records (top five per stat) and club records, every season's table, awards and leaders; a finished but unarchived season shows with an asterisk. (5) A layout bug fixed on the way: `.section` reset `.wrap`'s side padding, so every page touched the screen edge on phones. Rejected: a separate history page in the top bar (seven tabs is enough on a phone; the record book is a stat), and loading every save to build the hub (slow with many leagues).
- **D-102 Balance audit: steals are priced right, running was underpriced, and the style spread is about 5 wins** ([packages/draft/src/simvalue.ts](packages/draft/src/simvalue.ts), [docs/BALANCE.md](docs/BALANCE.md)). New benches: `engine/bench/speed-value.ts` (an average lineup with every hitter at speed s against speed 0, same seeds, 8,000 games), `season/bench/steal-check.ts` (real steal attempts and success against the card, by attempt rate) and `season/bench/slot-share.ts` (playing time by roster slot); `style-check.ts` now also fits wins on lineup, rotation, bullpen and bench value. Findings: (a) steal runs in the season sim match their price within about 1 run per 600 times on first at every attempt rate; (b) the engine pays 1.86-2.20 runs per unit of speed per 650 PA, and sim value priced 1.5, so running is now 2.0; (c) a bench player bats about 116 times (0.17 of a lineup slot, auto-fill weighs 0.25) and a reliever gets about 0.37 of a starter's outs, so slot weights are not the lever; (d) every CPU club spends to the cap, so priced value barely varies between clubs and does not predict wins (r about 0); the part regression is dominated by that collinearity and is reported, not acted on. At 16 seeds the style RMS is 5.1 wins with the old running price and 5.2 with the new one (luck alone is about 1.6 wins on a style's 16-season mean); Speed rose from 73.2 to 75.9 wins and past-budget playing-time notes fell from 0.182 to 0.147 per team-game. The style tournament with sim prices (run 6 in BALANCE.md) improves: 18 of 19 styles in the .470-.530 band and spread .057, from 17 of 19 and .064 with the old price on the same dataset. Control, Pen and Stars lead (88-90 wins) and Lefty and Speed trail (73-76) in both runs; why is not measured yet. These are CPU auto-fill styles, so the gap is first a CPU-strength problem; a person who builds a Control-and-Pen club would get the same edge, so it is also the meta to close. Next: measure the engine's run value of a pitcher's walk and strikeout the same way as speed, and price relievers by leverage.
- **D-103 Parks: truly no limits, a real ballpark drawing, and wind in plain words** ([packages/parks](packages/parks), [apps/web/src/ui/WindControl.tsx](apps/web/src/ui/WindControl.tsx), [docs/PARK_BUILDER.md](docs/PARK_BUILDER.md)). The owner asked why "No limits" still had limits. It did: D-096 capped sliders (200-ft lines, 80-ft walls, 35-mph wind) and held every factor to 0.25x-4x. Now "No limits" means it: 150 to 900-ft fences, 0 to 200-ft walls, -1,400 to 29,000 ft, -20 to 130 F, 0 to 100 mph, and no factor clamp. Only a numeric guard stays (finite, not negative), because the engine renormalizes weights; tests play a moon park and a vault park through the engine and check the box scores. This supersedes the caps in D-096. The field drawing was rebuilt as a full ballpark (stands, decks, lights, scoreboard, roof, terrain, day and night, animated wind) because the old diagram did not sell the feature. Wind was confusing: two sliders (degrees and mph) plus compass words. It is now a 3x3 pad of plain choices and a strength slider, with one sentence that says what the wind does; the town's wind and the plate orientation sit together under "Why this direction?". This also fixed a bug: wind blowing in toward the third-base side was called "in from left" when it comes from right field (`windWhere`).
- **D-104 Roster split per club; no reserved backup-catcher spot; handedness on every row** ([apps/web/src/game/rules.ts](apps/web/src/game/rules.ts)). The owner found "mandatory backup catcher" excessive and wanted to trade bullpen spots for bench bats. Each club now picks how many pitchers it carries (within the league's limits; MLB's 13 of 26 in Standard) and how many of them start (3 to 6); every other spot is a bench spot for any hitter. Auto-fill still suggests a backup catcher when the bench has none, and the checklist warns (soft) when a club has only one catcher, since he rests about one game in seven with fatigue on. Changing the split never drops a player: it refuses and names who to release. Save v4 renames "BN-C" to an ordinary bench spot. Bats and throws show as L / R / S badges in the draft room, the player browser, My club and the card.
- **D-105 The in-game manager, team defense, and the manager's plan** ([packages/engine/src/game.ts](packages/engine/src/game.ts), [packages/season/src/manager.ts](packages/season/src/manager.ts)). Until now a bench never left the bench and pitchers batted all game. The engine now has a manager: pinch hitters (for the pitcher when his day is done, and late in close games for a better bat against this pitcher, only if the position stays covered), pinch runners (eighth inning on, the tying or go-ahead run, a much faster bench player), defensive replacements (late with a one-to-three-run lead, a glove at least 6 runs per 150 games better), platoon matchup relievers, a "leverage" closer mode, intentional walks (late, close, first base open, a much weaker hitter on deck) and the three-batter minimum as a league rule. Each tendency is 0 (never) to 2 (aggressive), 1 by default. Judgments use the engine's own PA model with linear weights, cached per game (no speed loss). Team defense: the fielders' runs saved per 150 games, from the Defense grades (D-090), turn balls in play into outs at 0.75 runs per hit (and the reverse for bad gloves), so a glove man and a defensive sub matter, and the sim value now prices fielding runs. Pitcher cards still carry their real team's defense (the double count is about mean zero; the ETL fix is open). Measured: about 1.6 pinch hitters per team-game in a no-DH league (modern NL is about 1.7). Validation (quick suite) improved: R/G error 2.00 to 1.62%, team RS RMSE 31.1 to 29.4, no regressions. The season's daily manager takes a plan: platoon pairs, hand-set batting orders against righties and lefties (a fill-in bats in his man's spot), backups by position, rest after N starts per player (0 = never, at a cost: a player past his rest point wears down, 6% of the "tired" penalty per extra start, 15% for a catcher), starter rest days, skip-the-fifth after off days, reliever days in a row, and the bench order for pinch hitting, running and defense. Anything unset stays the manager's call.
- **D-106 Online leagues on Supabase, accounts with email and password, the Manager's office, and a help hub** ([apps/web/src/online](apps/web/src/online), [supabase/schema.sql](supabase/schema.sql), [docs/ONLINE.md](docs/ONLINE.md)). The owner asked for a public link, accounts, and inviting friends that is "simple, easy, and inviting". (1) **Hosting:** the static app deploys to GitHub Pages from `main` (`.github/workflows/pages.yml`, which builds the data from the pinned ETL). (2) **Server:** Supabase (hosted Postgres, auth and realtime, free tier) rather than our own server: no machine to run, and row-level security keeps a public anon key safe. One row per league (the save as JSON, a version, an invite code), plus `members` and `profiles`. Visitors reach no table, only `peek_league` (name, commissioner, open clubs). Members read and write their leagues; only the owner deletes; a trigger makes the creator a member. Tested on Postgres 16 with Supabase's roles stubbed. (3) **Accounts: email and password, no confirmation email.** Magic links were built first and dropped: Supabase's built-in mailer only delivers to the project's own team, at about 2 emails an hour, so friends could never sign in without the owner setting up a mail provider. With confirmation off, an account works the moment it's made, on any device. Password resets need SMTP (optional, documented). Emails are never shown to other players; a name comes from the profile, never the email. (4) **Invites:** a 6-character code with no look-alikes and a link `?join=CODE` that lands on the Join screen (and comes back to it after sign-in). Join shows the league, its commissioner and the open clubs; one tap claims a club (one per person, before Opening Day). (5) **Who does what:** each person runs their own club; the commissioner starts the season and plays the days (by hand or on the calendar, on their device), and their start auto-fills friends' open spots. (6) **Sync:** every move saves locally first, then pushes after 1.2 s with an optimistic version check; on conflict the two copies merge: the copy further along the schedule is the base (days are seeded, so a day plays the same everywhere), each person's club fields come from their own copy, and rosters stay locked after Opening Day. Realtime tells open screens to fetch. Members are trusted to write the row (the rules run in the browser): right for friends' leagues; a public competitive mode would move sims to a server job. Without Supabase variables the site runs fully offline and says how to play with friends (one device, or save codes). (7) **The Manager's office** (new tab) gathers D-105's plan: philosophies (Recommended, Analytics, Old school, Small ball, Hands off), the in-game dials, lineups against right- and left-handers, platoons, bench orders, rest, the rotation and bullpen roles, each with "Back to recommended". Club settings in the draft room keep only identity and park. (8) **Help hub:** How to play in nine steps, an FAQ and a searchable glossary of every stat and term on screen, linked from the title screen and the top bar.
- **D-107 Park art v3 and the live game in the home park** ([packages/parks/src/svg.ts](packages/parks/src/svg.ts), [apps/web/src/ui/LiveField.tsx](apps/web/src/ui/LiveField.tsx)). The owner found the fences and background weird and the live view generic. The park now sits in a neighborhood (a street grid, rooftops, trees, a striped lot behind the plate; lit windows at night) instead of a noisy lot pattern; the bowl's depth changes smoothly and its rim is a moving max, so there are no corners at the foul poles; seats are drawn in rows (blue box seats, an upper deck with a cream facade, wooden bleachers in fair territory, aisles, a sprinkle of crowd); the wall is a solid band outside the fence line, as thick as it is tall (3.5 ft plus 0.22 per foot of height), with seams, a lighter face on tall stretches, the yellow line and foul poles; the giant wind arrow is gone in favour of thin streamers, the flag and a badge in words ("WIND 10 MPH, OUT TO LEFT"); night is one soft light over the field. "Watch my game" now plays in the home club's park (custom parks as built; a real park-decade, which has factors but no blueprint in our data, gets a sketch that plays the part: shorter fences where homers flew, deeper alleys for triples, taller walls for doubles), zoomed to the field, with nine fielders and the runners in club colours and every ball in play drawn to fit its outcome: fly balls arc with a shadow, liners stay low, grounders skip, doubles and triples bounce to the wall, homers leave the yard, a fielder runs to the catch, and arcade callouts pop. The engine decides outcomes, not trajectories, so paths are seeded per play (the same replay looks the same) and pulled by the batter's hand. Rejected: putting spray angles into the engine now (no validation data for them yet).
- **D-108 Leverage and pitcher style measured; not priced yet** ([packages/engine/bench/leverage.ts](packages/engine/bench/leverage.ts), [pitch-style.ts](packages/engine/bench/pitch-style.ts)). The 8-seed style check after D-105 had Pen 90.6 wins and Gas 71.3 (RMS 4.8). Same-seed engine benches, 30,000 games: a run saved is worth 1.8 of a starter's when the closer saves it, 1.0 for setup men, 0.8 for middle and long men, 1.0 for the whole pen (10.2 runs per win for starters, 5.6 for the closer, 12.8 for middle relief). At equal linear-weight runs per batter, a control starter (K x0.8, BB x0.6) goes 0.7 outs deeper and wins 1.5% more than a power starter (K x1.4, BB x1.3), about 0.3 wins a season per card. Pricing relievers by the leverage their quality earns (0.85 middle, 1.0 setup at the pool's p90, 1.6 at closer quality, p97) moved Pen to 86.5 and Gas to 73.8 but left the RMS at 4.8 and raised past-budget plays from 0.30 to 0.43 per team-game, so it was not shipped. Open: the bigger problem is that priced value doesn't predict club wins in the season sim (r -0.1 to -0.2 with every club at the cap), which points at playing-time value, not leverage.
- **D-109 Manager of the Year, the way voters think** ([apps/web/src/game/stats.ts](apps/web/src/game/stats.ts)). It was wins above the Pythagorean record, which is mostly luck. Now a score in wins: 55% against a preseason projection from the roster's priced value (half a real win per priced win, docs/SEASON.md), 30% against the run differential (where the bullpen, the bench and late calls show), 15% against last season's pace from season two on; one-run records are shown. The Award races tab shows every manager's line, and the award says why ("Projected 79 wins, won 91 (+12); +3.1 against the run differential; 24-15 in one-run games"). The stats help no longer says the sim has no defense.
- **D-110 Pin the one file we read inside Retrosheet's biodata.zip** ([etl/prime_etl/sources.py](etl/prime_etl/sources.py)). After PR #1 merged, Deploy and CI failed on main: Retrosheet rewrote `biodata.zip` (1,430,600 to 1,506,791 bytes) because player bios changed. The ETL reads only `ballparks0.csv` from it, and that file is byte-identical (sha256 1bbbdd96…, 26,938 bytes). A source can now name a `member`, and the lock pins that file's hash instead of the whole archive, so bio edits upstream no longer break deploys while a real ballpark change still stops the build. The data is unchanged; only the lock fingerprint moved, so the dataset id is now `pl1-lahman2025-6503d5771e3b-5c35e2b7` (check and audit pass). Rejected: marking the archive floating (a ballpark change would slip through silently).
- **D-111 The league server is set up, and its public key lives in the code** ([apps/web/src/online/config.ts](apps/web/src/online/config.ts), [docs/ONLINE.md](docs/ONLINE.md)). The owner found the ten-step Supabase guide impossible to follow, and this session's GitHub access can't set Actions variables. With a personal access token entered through a secure form, the Management API loaded `schema.sql` into the owner's project, turned off email confirmation, set the site and redirect URLs, and read the publishable key; a two-account test on the live project (sign up, create, peek, join, sync, outsider sees nothing, member can't delete) passed and was cleaned up. The project URL and publishable key are committed: they are public by design (every visitor's browser gets them) and row-level security is the guard. The build still accepts `VITE_SUPABASE_*` overrides, and `off` builds a one-device site; unit tests run with online play off. Rejected: asking the owner to add GitHub variables and run SQL by hand.
- **D-112 One person, several clubs; trades between them; the seven-game series** ([packages/league/src/settings.ts](packages/league/src/settings.ts), [apps/web/src/online/merge.ts](apps/web/src/online/merge.ts)). Two new settings, both off by default as the owner asked: `basics.multiClub` lets one account run more than one club in an online league (offline, every human club is already run from the device), and `moves.selfTrades` lets a person trade between their own clubs. With self-trades off, a trade between two clubs one person runs is refused, so nobody can funnel talent between their teams. In a multi-club league a member can take another open club before Opening Day from the Season screen. Giving a club back to the CPU isn't offered on screen yet: the merge rule takes a club's owner from the copy where it's yours, so a release could be undone by a stale copy; `releaseClub` exists for when merges carry explicit hand-offs. The series: `season.games` may be 0, which skips the regular season and goes straight to the postseason with seeds drawn by a seeded shuffle; `basics.teams` may be 2. A new "Seven-Game Series" preset sets up two clubs, a best-of-7 and no trades. Pricing uses a 12-club league when there are fewer than 4 clubs (with 2 clubs the replacement level made every star unaffordable), and the usage cap is off for a series. The Season screen and recap show the series game by game instead of an empty standings table.
- **D-113 Injuries, off by default** ([packages/season/src/injury.ts](packages/season/src/injury.ts)). When `rules.injuries` is on, each game rolls injuries from its own seeded stream (`seed|inj`), so a season with injuries off plays exactly as before. Per-game chances: 0.3% for a starting hitter, 0.08% for a sub, 0.42% for a pitcher plus 0.006% per pitch and 0.06% per pitch past 110, ×1.5 when he was already worn out. Lengths: 2% season-ending, 12% 25-74 days, 41% 10-21 days, the rest 3-9. The day's manager never plays an injured player; if no healthy player can fill a spot, he plays hurt and the log says so. Bench (`packages/season/bench/injuries.ts`, 4 seeds, 48 club-seasons): 9.2 injuries a club (5.0 pitchers), median 11 game days out, 1.5 of 25+ days and 0.29 season-ending a club, 158 player-days lost; runs per game 5.70 on and off; mean |wins on − off| 6.7. Rejected: a body-part table and real IL minimums (detail without decisions for the player).
- **D-114 In-season moves are a log, carried out deterministically** ([apps/web/src/game/moves.ts](apps/web/src/game/moves.ts)). Trades, releases, signings and waiver claims are entries in `save.tx`; `save.done` lists those carried out on this copy. Before each game day, `settle()` carries out what's ready, in order, and `fillOpenSpots` fills a spot left empty with the CPU's pick. Online, both copies' logs are unioned (a trade's later revision wins; objections add up), so a move made on one device while another plays days is carried out once, the same way everywhere. Cash in a trade moves cap room (`capAdj`). CPU clubs answer at once by the sim's price, wanting 8% more value than they give (15% for Hall of Fame CPU clubs) plus $0.5M. Review: none, the commissioner, or a vote (a third of the other managers vetoes); offline, review is skipped. Waivers apply only in one-club-per-player leagues: two game days on the wire, worst record claims. `moves.movesPerWeek` counts signings and releases over 7 game days. The trade deadline is a share of the schedule. A traded player's playing time and rest go with him; his stats stay with the club he earned them for.
- **D-115 Hall of Fame by league career with one club** ([apps/web/src/game/hall.ts](apps/web/src/game/hall.ts)). Each archived season keeps a short line for every player at 0.5 WAR or better and every MVP and Cy Young. A player goes in after 2+ seasons with a club and 15 WAR scaled to 162-game seasons, or 10 WAR with an MVP or Cy Young; a manager (people only) with 3 championships or 5 seasons at .600. Inductions happen when the next season starts, with a news item; the record book shows plaques and the nearest names on the ballot. Careers are per club because rivals can carry the same real player (D-096). The thresholds are a first cut; seasons archived before this change carry no player lines and don't count. Rejected: a vote by the managers (a league of four friends would induct everyone).
- **D-116 League chat on the league server** ([supabase/schema.sql](supabase/schema.sql), [apps/web/src/screens/Chat.tsx](apps/web/src/screens/Chat.tsx)). A `chat` table, members-only by row-level security: members read and post as themselves, delete their own messages, and the league owner can delete any. A trigger allows 20 messages a minute per person and bodies are capped at 1,000 characters. Messages arrive live through Supabase realtime. Applied to the live project through the Management API. Offline leagues show how to put the league online.
- **D-117 Box scores shared online; a player-season page with game logs** ([apps/web/src/game/boxes.ts](apps/web/src/game/boxes.ts), [apps/web/src/ui/PlayerSeason.tsx](apps/web/src/ui/PlayerSeason.tsx)). Every game a device plays is kept on that device; online it also uploads a compact box (one row of counting stats per player) to a members-only `boxes` table, so every member can open any player's game log even for days another device played. Tapping a player on My club or in the leaders opens the season page: the season line, the postseason line, injuries, a strip of every game and the full game log, with the real card one tab away.
- **D-118 Scheduled sims: any member's device plays what's due, on one league clock** ([apps/web/src/game/clock.ts](apps/web/src/game/clock.ts), [apps/web/src/screens/Season.tsx](apps/web/src/screens/Season.tsx)). Until now only the commissioner's device caught a scheduled league up, so a league stalled when the commissioner was away. Now any member with a club plays the game days that are due when they open the league; days are played from their seeds after the same moves, so every device plays them the same way and the copy further along wins the merge. Sim times are read on the league's clock (`clock.tz`, the commissioner's UTC offset when the calendar started; a fixed offset, so daylight-saving changes shift it an hour), not each device's, so members in other time zones agree on what's due. This isn't a true server job: nothing plays while nobody has the league open. A server job needs either a scheduled runner with a secret the owner adds (GitHub Actions; this session can't set Actions secrets) or a worker with more CPU than a Supabase Edge Function's limit (about 2 s, and a game day takes longer). That's the next step for online play.
- **D-119 A shareable season recap picture** ([apps/web/src/ui/Recap.tsx](apps/web/src/ui/Recap.tsx)). One 1080 × 1350 PNG drawn on a canvas in the scoreboard style: the champion's pennant, the final table (or the series game by game), MVP, Cy Young and Manager of the Year, three leaders, and your club's finish. It downloads, or goes to the phone's share sheet where the browser can share files. Under the champions when a season ends, and on every season in the record book. Drawn on the device: no server, no upload. The archive now keeps the final series game by game (`SeasonRecord.final`).
- **D-120 Park splits from Retrosheet play-by-play: home runs by field, by batter hand, run value by hand** ([etl/prime_etl/splits.py](etl/prime_etl/splits.py), [packages/parks/src/node.ts](packages/parks/src/node.ts)). The park picker showed runs and HR only; the owner asked for LF, CF and RF home runs, singles, doubles, triples and left/right batter and pitcher effects for every park. Source: Retrosheet's decade event files 1900-2029 (13 zips, about 173 MB, checksum-locked, Retrosheet notice) in the places tier, so the player dataset id doesn't move. For each park-decade we compare a club's home games with its road games in the same years: home runs located by hit field (7, 8, 9; 78 and 89 split half and half; 92% of home runs carry a location), home runs and wOBA by batter hand (a switch hitter bats opposite the pitcher; `badj`/`padj` honoured) and by pitcher hand. Each ratio is pulled toward 1 by n/(n+k), with k from split-half reliability (even vs odd years): k 262 located homers for field shares, 409 homers for hand, 93,000 PA for run value by hand, so the hand run-value effects come out within about 1% and pitcher hand within 1% (the data shows almost nothing there, and the picker says so). 344 park-decades, 15.6 million PA, 11 seconds. Checks: old Yankee Stadium RF 1.5-1.6 and lefty HR 1.28, Fenway RF about 0.75 and lefty HR 0.89, Polo Grounds CF 0.4, Houston's Crawford Boxes LF 1.30. The engine now plays home runs by batter hand in parks that have the split (`ParkFactors.hrByHand`, relative to the park's HR factor, scaled by the park-strength dial); built parks get it from the builder's own by-hand factors. Validation: no regressions (team RA RMSE 30.8 and ERA MAE .460 are the same known misses). Parks without play-by-play (before 1900, the Federal League, the Negro Leagues) show a dash.
- **D-121 One key per real park-decade** ([packages/parks/src/node.ts](packages/parks/src/node.ts), [apps/web/src/game/parks.ts](apps/web/src/game/parks.ts)). The catalog had one row per park-decade but keyed them by park id alone, so 377 rows shared 127 keys. The picker's rows collided (why sorting looked broken), and a club that picked the Polo Grounds of the 1930s was played in its first decade. Keys are now `PARKID-1930` (`n` appended for a Negro Leagues park-decade). Old saves stored the bare id; `findRealPark` reads it as before (the first decade) so no league changes mid-season. The picker loads the 55 KB park file on its own instead of waiting for the player pool, which is why it showed only the neutral park before the pool was downloaded.
- **D-122 CPU clubs never share a player** ([apps/web/src/game/league.ts](apps/web/src/game/league.ts)). In Standard, rivals may carry the same player (D-096), and every CPU club ran the same value search, so a 12-club league had five 1999 Pedro Martinezes and the award races were one man. A CPU club now skips any person already on another club's roster (human or CPU) whatever the league's duplicate rule; people can still take anyone, including a player a CPU club has. Tested in `apps/web/test/league.test.ts`.
- **D-123 Negro Leagues cards keep 93% of their edge in a major-league league** ([packages/draft/src/translate.ts](packages/draft/src/translate.ts)). The owner felt Negro Leagues stars played a little too well. Their ratios are measured against Negro Leagues fields, which were thinner than the majors (smaller rosters, more replacement-level players), so the edge over the league overstates the edge over a major-league field. On top of the spread translation (D-098), a Negro Leagues card translated into a major-league or neutral environment has every outcome's log-ratio scaled by 0.93. Effect, wOBA over league: 1937 Josh Gibson 1.33 to 1.30, 1924 Oscar Charleston 1.28 to 1.26, 1926 Turkey Stearnes 1.25 to 1.22; major-league cards unchanged. Prices follow, because each league prices its pool from sim value. In a Negro Leagues environment nothing changes. A first, deliberately small step; the size is a judgment call, not a fit.
- **D-124 Estimated stats are shown, and marked** ([apps/web/src/game/columns.ts](apps/web/src/game/columns.ts)). Caught stealing wasn't recorded for most seasons before 1920 in the AL and 1951 in the NL. The engine already played those runners from an estimate (the league's caught-per-steal ratio of the era, 0.55 where even that is missing, then regressed toward .68 with 10 attempts), but the tables showed blanks. CS and SB% now show that same estimate with a ~ and an "Estimated" tooltip, so what's on screen is what the sim plays. Other missing columns (hitter strikeouts before 1913, sacrifice flies before 1954) stay blank on the stat line: the engine treats an unrecorded outcome as league average, and there's no per-player evidence to estimate them from.
- **D-125 Say what each setting does in games; seats; sign-in first** ([packages/league/src/fields.ts](packages/league/src/fields.ts), [apps/web/src/ui/ClubSeats.tsx](apps/web/src/ui/ClubSeats.tsx), [apps/web/src/screens/Title.tsx](apps/web/src/screens/Title.tsx)). The owner asked that league and club settings say what they change on the field without cluttering the screen. Settings that change play carry a one-line "In games" note under the help (24 of them); the text says only what the engine does (for example, injuries: about 9 a club a season, from the D-113 bench). Leagues show every club as a seat: you, a friend, a person on this device, an open seat waiting for a friend (with "Invite out" once the code was shared or copied on this device) or a CPU club, and how far its roster is (not started, drafting, set), in the invite sheet and the draft room. Online play needs an account, so the title screen opens with the sign-in form (create or sign in, no email to confirm) and a "not now" that keeps the solo game one tap away; the header's Sign in button is filled amber until you are signed in. Club name ideas are matched town-and-nickname pairs, or the home town with a nickname that fits its altitude and game-time weather. The draft's stat tabs follow who's listed (hitters see hitting tabs, pitchers pitching ones), a pitching filter lists pitchers, the name badge shows the throwing hand for pitchers, and the any-stat filter shows the all-time average, middle and top 10% for the stat picked.
- **D-126 Negro Leagues batter strikeouts aren't a record; the D-123 haircut goes** ([etl/prime_etl/contexts.py](etl/prime_etl/contexts.py), [etl/prime_etl/cards.py](etl/prime_etl/cards.py), [packages/draft/src/translate.ts](packages/draft/src/translate.ts)). Chasing why Negro Leagues stars still played a bit too well, and why Josh Gibson '37 showed 0 strikeouts in 183 PA: Lahman's Negro Leagues batter lines carry an SO value of 0 or a few for most batters, about 0.5% of PA league-wide, while the same leagues' pitchers struck out about 11% of the batters they faced (330 team-seasons; median team batter K/PA .003 against pitcher K/BF .109). The cards took those zeros as real, so every Negro Leagues hitter was an extreme contact hitter (Gibson '37: 31 K per 600 PA, against Ruth '19's 59), and era translation spread the missing strikeouts over every other outcome, hits included. Rule: when a league-season's batter K per PA, on the lines that have an SO value, is under half its pitchers' K per batter faced, batter SO counts as missing; the league rate comes from the pitchers and each card's strikeouts are imputed from it, as for seasons with no SO column (55 league-seasons, all Negro Leagues or independent Black baseball, no major-league season). The player browser and cards show those strikeouts with "~" (also for HBP; BABIP, K% and BB/K use them). Measured, wOBA over league after translation to the reference environment: Gibson '37 1.329 before D-123, 1.261 now (K per 600: 68); Stearnes '26 1.246 to 1.206; Charleston's best card 1.285; MLB cards unchanged (Ruth '19 1.232, Bonds '01 1.660). That is the "ever so slightly" the owner felt, now from the data, so D-123's blanket 93% edge is removed rather than stacked on top. `pnpm validate`: 0 regressions (MLB seasons only; the same two misses). Tested in `etl/tests/test_contexts.py`.
- **D-127 Wind in baseball words, one wind per park** ([apps/web/src/ui/WindControl.tsx](apps/web/src/ui/WindControl.tsx), [apps/web/src/game/place.ts](apps/web/src/game/place.ts)). The owner: wind only in baseball terms, and "why do towns and parks have different wind?" Before, a town showed a compass wind ("from the SSW"), the park had its own blows-toward pad and mph slider that could disagree with the town, and a "home plate faces NNE (25°)" slider and north arrow turned one into the other. Now no screen uses compass words or degrees. A park with no town sets its wind directly (out to left, in from center, across...). A park in a town has one wind: its strength is the town's (the slider is gone; the town's weather sets it) and the direction pad turns the park so the town's wind blows where you tap (`orientFor`), which is how real parks were laid out. The town's steady push is shown next to its average wind (Chicago: a steady 1.0 mph, averaging about 10 but shifting day to day), because the steady part is what moves fly balls over a season. A made-up town sets only its wind strength. The data model (town `windFrom`, park orientation) is unchanged, so saves and the engine are unaffected.
- **D-128 One name per thing; a club's town is where its park stands** ([apps/web/src/ui/HomeFields.tsx](apps/web/src/ui/HomeFields.tsx), [apps/web/src/screens/NewLeague.tsx](apps/web/src/screens/NewLeague.tsx), [apps/web/src/App.tsx](apps/web/src/App.tsx)). The owner counted "like 10 different places" to enter a name, a town or a park. Manager name: one name. Signed in, the account name is the device profile too (synced on sign-in and on either edit), so My leagues no longer asks "Who's the skipper?" after sign-up, and New League shows your name instead of asking for it (only extra people on the device type theirs). Town and park: they were independent, so a park built in Denver could be the home of a Boston club and play Denver's air. Now a club's town is where its park stands: picking a town moves a built park there (the town's air, temperature and wind strength; the park keeps its shape and its wind keeps blowing the same way on the field, `siteIn`; a park still named for its old town takes the new name); picking a built park for a club with no town brings the park's town; using a park from the builder for a club brings its town or moves it to the club's. A real park plays the way it really did, and the screen says the town's weather doesn't change it. "Play in Denver's air" became "Build a park in Denver". Tested in `apps/web/test/place.test.ts` and in the browser.
- **D-129 What you see when you pick: a four-rung scouting ladder** ([packages/league/src/settings.ts](packages/league/src/settings.ts), [apps/web/src/game/columns.ts](apps/web/src/game/columns.ts), [apps/web/src/ui/ScoutLadder.tsx](apps/web/src/ui/ScoutLadder.tsx)). The owner wanted levels from "stats only" to "everything", easy for commissioners and GMs to understand. `draft.scouting` is now a ladder, each rung showing everything below it plus one layer: **Box scores** (real season lines, bio, positions), **Stat sheet** (plus OPS+, ERA+, FIP, rate stats and fielding runs; Standard's default, as before), **Scout's grades** (plus 20-80 grades), **Front office** (plus the sim's own numbers: projected wins, wins per $1M, and the "·lg" lines that show how a card plays translated into this league, which moved up from Stat sheet because they are sim output, not the record). Every player-browser column says which rung it needs (`needs`; unmarked means Box scores) and the player card's headline follows the rung (OPS or ERA, then OPS+/ERA+, then OVR). The same ladder, with this league's rung tagged and the hidden rungs marked, is shown in the league settings, in the draft room ("Scouting: Stat sheet. What you can see") and on the Players screen. Prices are shown at every rung, and the rung changes nothing on the field. Old saves keep "stats"; an unknown value reads as Stat sheet. Tested in `packages/league/test/settings.test.ts` and in the browser at each rung.
- **D-130 Sim splits: every stat cut by situation, from the league's own games** ([packages/engine/src/game.ts](packages/engine/src/game.ts), [packages/season/src/splits.ts](packages/season/src/splits.ts), [apps/web/src/ui/Splits.tsx](apps/web/src/ui/Splits.tsx)). The owner wanted sim stats (not real-life ones) split vs LHP and LHB, month by month, home and away, "logical and in line with the actual stats from the sim". The engine now counts each plate appearance into situations when asked (`recordSplits`): the pitcher's hand (for a pitcher, the side the batter hit from; a switch hitter bats opposite the pitcher), bases empty, men on, runners in scoring position, late and close (7th inning on, within a run). It reads the batter's line before and after the plate appearance (walks, intentional walks and bunts included), so a split is exactly what the box score recorded. The season adds home, away and month (a real calendar from April 1, one game day a day, late games in Sep/Oct) by game, and keeps it all in the save (`SeasonState.splits`, compact arrays), so every group adds up to the season line; a test checks that L+R and empty+on equal the season's PA, H and HR, and that home+away and the months equal G, PA, H, HR, RBI and SB (and a pitcher's outs, ER, K and wins). Box scores drop the per-PA arrays after they're counted, so stored games don't grow. Shown: a Splits tab on every player's season page (slash line, tOPS+ against his own season with a bar, K%, BB%; a pitcher's slash line against, with IP and ERA by game), club splits on the club page, and a league-wide sortable Splits table under Stats (OPS vs L and R and the gap, RISP, late and close, home and away; pitchers' OPS against and home/away ERA). Small samples are faded or blank. Cost: off by default in the engine, so `pnpm validate` and the benches are unchanged (14.3k games/s); on in league seasons, 11.4k games/s. Engine results are identical with it on or off (it draws no random numbers); `pnpm validate`: 0 regressions. Seasons saved before this keep their stats and start splits from the next game, and the page says how many PA they cover.
- **D-131 Saved towns, seats and crowds: color, never a game effect** ([apps/web/src/game/gate.ts](apps/web/src/game/gate.ts), [apps/web/src/ui/Gate.tsx](apps/web/src/ui/Gate.tsx), [apps/web/src/ui/PlacePicker.tsx](apps/web/src/ui/PlacePicker.tsx)). The owner asked for park attendance, a savable build-your-own city, and crowd size and fanbase with "minimal if not 0 effect on the game". Zero it is: nothing here reaches the engine, the cap or prices. **Towns:** every made-up place goes into a town library on the device (IndexedDB `towns`, like the park library), listed under "Your towns" when you make your own; pick one to reuse or change it (clubs already there keep their copy), or copy it. A place now carries its population (Census for a real town; a log slider from 500 to 9 million for your own). **Seats:** a built park has seats (3,000 to 80,000), which size the stands in the drawing and cap the crowd; a real park gets a typical size for its era (10,000 before 1900, 15,000 in the 1900s, 32,000 to 1949, 45,000 to 1989, 42,000 since, 9,000 for Negro Leagues parks) because no openly licensed capacity list exists. **Crowds:** each home game's attendance comes from the town's size (8,000 + 11,000 × log10(1 + pop/20,000) a game: a hamlet about 8,000, a town of 50,000 about 14,000, Chicago about 31,000), fan fervor (0-100, 50 a .500 club: this season's winning, shrunk toward .500 early, and last season's finish), opening day, Friday and Saturday crowds, cold April, summer, a cold town, the visitors' record, a September race, and a little seeded noise, capped by the seats. It is computed from the save, so every member of an online league sees the same crowds, and nothing is stored. Shown in each box score (park, town, attendance, sellouts) and in "At the gate" on the club page (market, fervor, seats, per game, % full, sellouts, total, league rank, a bar per home game), which says plainly that crowds never change a game. Tested in `apps/web/test/gate.test.ts` and in the browser.
- **D-132 The park's look: seats, walls, poles, mowing, bullpens, a hill, a gridiron, your own words** ([packages/parks/src/svg.ts](packages/parks/src/svg.ts), [packages/parks/src/model.ts](packages/parks/src/model.ts), [apps/web/src/screens/Parks.tsx](apps/web/src/screens/Parks.tsx)). The owner asked for stands size, branding and colors, bullpen locations, wall look, foul-pole design, grass patterns, hills, football fields and irregularities "mirroring past and present real ball parks". A park now has an optional `look`: seat color (12 swatches; the upper deck a shade darker, dimmer at night), the outfield wall's finish (padded, ivy, brick, wood, chain-link), foul poles (yellow, orange, white, or with a net screen), mowing (diagonal, stripes, checkerboard, diamonds, rings from home plate, plain; turf has none), bullpens (behind the fence, in foul ground and in play, or out of sight), a hill in deep center with a flagpole in play, football yard lines across the outfield from a shared stadium, and up to 40 letters painted behind the plate and lit on the scoreboard. Seats (D-131) size the stands. All of it is paint, except the two things that changed real games: a center-field hill (+0.15) and bullpens in play (+0.05) add to the park's odd bounces (`quirkOf`, capped at 1), which raise triples and a few doubles, and the "Why" list says so. A test checks that every other look option leaves the park factors exactly equal. Real parks keep their data-driven factors; this is for built parks.
- **D-133 Club logos: a built-in designer, no uploads** ([apps/web/src/ui/Logo.tsx](apps/web/src/ui/Logo.tsx)). The owner asked whether people can design or upload their own team logos. Design, yes: Club settings has "Design a logo" with six shapes (circle, shield, diamond, square, hexagon, pennant), a monogram of up to three letters in block, old-style or pixel lettering, ten pixel-art icons drawn for this game (ball, bat, star, crown, bird, anchor, bolt, cap, pine), and field, letter and trim colors from twelve swatches, previewed at 120, 48 and 24 px. The logo replaces the pennant everywhere a club shows (club page, standings, the draft room, the Manager's office, moves, the record book, archived seasons), is a few bytes in the save (`ClubSave.logo`), syncs in online leagues with the club's other fields, and "Use the pennant" goes back. Uploads, no: the hard rules forbid real team logos, an uploaded image can't be checked for one (or for anything else unfit to show other members), and images would bloat saves and the shared league. Every piece of the designer is original, so a logo made here can't be a real club's mark.
- **D-134 A club's record, split; the season's path** ([packages/season/src/records.ts](packages/season/src/records.ts), [apps/web/src/ui/Record.tsx](apps/web/src/ui/Record.tsx)). Following D-130, the owner asked for more sim data in that spirit. Each game summary now keeps its two starting pitchers and its line score (`GameSummary.sp`, `.ls`, a few dozen bytes a game). From those, `clubRecords` cuts a club's record: home and away, against right- and left-handed starters, one-run games, games decided by 2+, blowouts (5+), extra innings, scoring 2 or fewer and 6 or more, who scored first, leading, trailing or tied after six, by month, and against each club. Each row has W-L, pct, runs scored and allowed, the Pythagorean record (exponent 1.83) and wins above or below it. The club page shows the table under "Record splits", above a chart of games over .500 with each game's margin as a bar. Tap a row and its games light up on the chart, so "one-run games" or "vs lefties" shows where in the season they fell. Streak, longest streaks and last 10 are underneath. Everything is read from games the sim played; nothing is estimated. A test checks that home+away, starter hand, months, opponents and the after-six rows each add up to the club's standing line. Older saves have no starters or line scores, so those rows fill in from the next game played, and the page says so.
- **D-135 Win probability and WPA, from the sim's own scoring** ([packages/engine/src/winexp.ts](packages/engine/src/winexp.ts), [packages/engine/bench/win-exp.ts](packages/engine/bench/win-exp.ts), [apps/web/src/ui/WinProb.tsx](apps/web/src/ui/WinProb.tsx)). This continues "the more advanced, interesting and interactive the sim data, the better". **Win expectancy** is the home club's chance to win from any inning, half, outs, bases and score. A dynamic program builds it from one measured input: how often the batting side scores 0, 1, ... 10+ more runs from each of the 24 base-out states before the half ends. That input was measured from this engine (`bench/win-exp.ts`: 60,000 games of league-average clubs in the 2019 environment, 4.70 R/G, halves that can end on a walk-off left out) and is embedded as `RUN_DIST`. So win probability follows how the sim actually scores, not an outside table, and no outside data is used. Both clubs are treated as average and there's no home edge, so the first pitch is .500. The table follows the league's innings and the extra-innings runner rule. It is built once per rule set, in about a millisecond. **WPA:** when splits are recorded (league seasons), each plate appearance credits the batter, and charges the pitcher, with the change in his club's win expectancy, so league WPA sums to zero (tested). Steals, wild pitches and other plays between plate appearances move win expectancy but are credited to nobody, so a club's WPA is close to, not exactly, half its wins minus losses. In a 60-game test season, clubs at W-L/2 of 1, 0, -4 and +3 had WPA of +2.1, -0.3, -3.9 and +2.2. **Shown:** play-by-play carries the win expectancy after every play, which gives a win-probability chart in box scores and in the live game (across by innings and outs, so a live game doesn't reveal how long it runs), the game's three biggest plays, and a WPA column in box scores, the Stats tables, the leaderboards and the player's season line. Recording WPA draws no random numbers: results are identical (tested), `pnpm validate` has 0 regressions, and the engine still runs about 13.8k games/s with splits off. **RE24** comes from the same distribution: expected runs for the rest of the half from each base-out state (0.52 with nobody on and none out, 0.90 with a man on first, 2.33 with the bases loaded, 0.12 with two out and nobody on, close to the real 2010s matrix). Each plate appearance credits the batter, and charges the pitcher, with the runs that scored plus the change in expected runs. A test checks that a club's batter RE24 adds up to its runs less what each half starts with; the -0.06 runs a team-game left over is steals, caught stealing and wild pitches. It shows next to WPA in the Stats tables and on the player's line, with a glossary entry. **Leverage (LI)** for pitchers is the realized kind: the average size of the win-probability swing over the batters he faced, against the league's average per plate appearance (each line keeps its total swing, `swing`). In a month of a 12-club league, starters averaged 1.01 and relievers 0.98, and the closers ran 1.3 to 2.5. It is a column in the pitching table and has a glossary entry. The pennant race chart is now interactive: tap a club to light its line, with its high and low. Also fixed: a live game's final line score showed "NaN" for a home half that wasn't played.
- **D-136 Every card has a hand and a real fielding line** ([etl/prime_etl/hands.py](etl/prime_etl/hands.py), [etl/prime_etl/fielding.py](etl/prime_etl/fielding.py), [apps/web/src/ui/PlayerCard.tsx](apps/web/src/ui/PlayerCard.tsx)). The owner saw 1871 players with "?" for bats and throws and a card whose Fielding section showed only "CF 25" next to a stale note that the engine doesn't use fielding. Three fixes. (1) **Handedness:** 2,847 people never had bats recorded and 2,146 never had throws, almost all before 1890 or in the Negro Leagues. Throws are now estimated from the real share of left-handers at the player's fielding group (P, C, 1B, other infield, OF) in his debut decade, and bats from the real L/R/switch mix given throws and decade; draws are deterministic (a hash of the player id), so a rebuild never changes them. The share of estimated lefty throwers lands where the recorded ones are (P .285, 1B .31, OF .21-.24, C .025, SS .027). Every estimate is marked: "~R" in tables, a dashed badge with "estimated: never recorded" on cards. 4,979 cards carry one; none shows "?". The Retrosheet biofile adds only about 20 of these people and its zip is rewritten on every bio edit, so it isn't pinned for this. Validation packs keep the raw record. (2) **Real fielding lines:** every card now carries its fielding line by position from Lahman ([G, PO, A, E, DP], plus PB, SB and CS for catchers where kept), pitchers included (52,950 of 52,950 pitcher cards). The card shows it at every scouting rung with Fld% and range factor; the player browser's Bio & glove view adds Fld%, E and RF/G columns. The 20-80 grades were already on nearly every position player but only showed at the Scout's grades rung; the card now says so. (3) **The stale note** is replaced with what the engine does: a club's defense comes from its fielders' grades at the positions they play (D-105).
- **D-137 Ratings audit, and fielding grades against their own era** ([etl/prime_etl/audit.py](etl/prime_etl/audit.py), [docs/DATA_AUDIT.md](docs/DATA_AUDIT.md)). The owner asked for a ratings and stats audit. The data audit now has a seventh section, gated on every build. (1) **Each rating against the real line it summarizes:** rank correlation among regulars between the 20-80 rating and the real season's rate over the same league baseline the card uses: contact .89, power .97, eye .99, avoid K .99, speed .76 (against steal attempts, which it only partly measures); stuff .99, control .99, HR avoidance .86, contact management .67. Each has a floor gate. They are below 1 by design: ratings come from regressed true-talent rates, so a 300-PA fluke agrees less. (2) **Spread by era:** every league-relative rating sits within 3 of 50 in every era (gated). Stamina is absolute and falls from 75 to 58 as workloads did. Reported honestly: contact management is nearly flat after 1947 (SD about 1), because balls in play regress hard toward league once defense is the fielders' (DIPS), while before 1920 it still spreads wide. (3) **Anchors:** 14 famous seasons (Ichiro 2004 contact, Ruth 1927 power, Bonds 2004 eye, Henderson 1982 and Coleman 1985 speed, Pedro 2000 and Ryan 1973 stuff, Ryan's control low, Maddux 1995 control and HR avoidance, Kingman's contact and Dunn's avoid K low) all land. (4) **Coverage:** no card lacks a hand; no card lacks a fielding line at a position it played 5+ games, except four seasons where Lahman's own Appearances and Fielding tables disagree, listed by name. **Fielding grades now compare a fielder with his era.** The audit found the all-era scale squeezed modern gloves: range and errors spread far wider in the 1880s, so the 90th-percentile shortstop graded 68-73 before 1947 and 57 after 1993, and Ozzie Smith 1987 graded 57. Grades now come from qualified fielders at the position in the same decade and the decades either side (widened until there are 60), mean 50 and SD 10 in every era, like the league-relative batting ratings, and consistent with era translation (D-098). Arenado 2015 is 80, Kiermaier 2015 79, Molina 2013 75, Simmons 2017 70, Ozzie 1980 77 (was 71), Jeter 2005 38; four modern anchors were added to the fielding gate. The engine reads grades as runs at each position's spread, so defense now matters as much in a modern lineup as in a dead-ball one. Validation is unaffected (packs carry no grades).
- **D-138 The cap as a game: soft cap with luxury tax and apron, dead money, rollover, an enforced floor** ([apps/web/src/game/money.ts](apps/web/src/game/money.ts), [packages/league/src/fields.ts](packages/league/src/fields.ts), [docs/LEAGUES.md](docs/LEAGUES.md)). The owner asked for cap logic that is "enhanced, innovated and effective", meaning the salary cap as a set of game rules. (An earlier note here talked about salaries predicting wins; that is the pricing question of D-102 and was the wrong reading.) Before this, only the hard cap did anything: a soft cap had no consequence, the luxury tax was a stub counted in "draft slots" an open draft doesn't have, and the payroll floor was never checked. Now: (1) **Soft cap:** a club may go over, up to an apron (default 15%). While over, it signs only minimum-salary players and can't take on salary in a trade, the way real over-the-cap clubs live. (2) **Luxury tax:** $1.50 off next season's cap per $1 a payroll ends the season over, bounded at a quarter of the cap; a news line names every taxpayer. (3) **Dead money:** a player released in season keeps the rest of his salary on the cap (default), all of it, or none; releases before Opening Day stay free. It shows in the release list ("$9.4M dead") and in the club's payroll. (4) **Rollover:** a share of unspent room carries into next season, up to 10% of the cap (off by default; half in Dynasty). (5) **Floor:** people's clubs must reach it by Opening Day and no trade may drop below it. One module, `money.ts`, keeps a club's books (cap with carry; payroll = salaries + trade cash + dead money); legality, signings, trades, auto-fill and the season rollover all read it. Auto-fill never spends past a club's own cap, so a tax is always a person's choice. Standard keeps a hard cap and gains only dead money; Dynasty gets the soft cap, a 60% floor and half rollover. Old saves migrate (v5) keeping the rules they were played under, and leagues fetched from the cloud now run the same migrations (they skipped them before). Balance is unchanged for Standard: CPU clubs build and fill exactly as before under a hard cap.
- **D-139 Standard keeps a plain hard cap; the D-138 money rules belong to the soft cap** ([apps/web/src/game/money.ts](apps/web/src/game/money.ts), [packages/league/src/fields.ts](packages/league/src/fields.ts)). The owner: the new cap rules "make no sense for the 1-season Standard league type, which is the heart of the game. Hard cap and lack of confusion in the main game mode is important." Right: tax, apron and rollover only mean something when seasons connect, and dead money in a one-season build-anything league only punishes a fix. D-138 had made prorated dead money Standard's default and showed the tax, apron, dead money and rollover settings in every league. Now a hard cap is one number and nothing else: a released player's salary leaves the books at once, nothing carries between seasons, and the code ignores those four settings under a hard cap even if a save holds them (so a Standard league that released someone while D-138's default was live is made whole). The four settings appear in the league settings only once a league picks a soft cap; the consequences text and the glossary say they are soft-cap rules. Dynasty keeps all of them (soft cap, tax, apron, prorated dead money, half rollover, a 60% floor). The payroll floor stays available under either cap, off by default.
- **D-140 Every league is backed up to the signed-in account** ([apps/web/src/online/backup.ts](apps/web/src/online/backup.ts), [docs/ONLINE.md](docs/ONLINE.md)). The owner made an account, cleared their history and lost their leagues: only a league put online with Invite friends reached the server; every other league lived in the browser's IndexedDB, which clearing history wipes. Hosting was not the cause (GitHub Pages serves the files; Netlify would change nothing). Now, signed in, each change to an offline league is sent to the account a few seconds later (with its box scores), and every app start and sign-in runs a sync: leagues missing here come down, leagues newer here go up, the newer `updated` stamp wins, and online leagues the device lacks return to My leagues too. A backup is a private row in the existing `leagues` table (id `bk:<league>`, owned by the account, which the server's trigger makes its only member), so no server migration was needed; its 32-character lowercase code can never match an invite lookup (lookups upper-case what is typed), so nobody can peek at or join it. The league stays offline in every way that matters to play (seats, trade review). Putting a league online moves its box scores to the online row and drops the backup; deleting a league drops its backup, and an online league deleted from a device isn't brought back by the next sync. `App.commit` now stamps `updated` on every change so the comparison is exact. My leagues says plainly whether the leagues are backed up or live only in this browser. Rejected: a new backups table (needs a schema change on the live project), and making every league an online league (open seats and trade review would change solo play).
- **D-141 A scoreboard for every game, and a fuller box score** ([apps/web/src/screens/Scores.tsx](apps/web/src/screens/Scores.tsx), [apps/web/src/ui/BoxScore.tsx](apps/web/src/ui/BoxScore.tsx)). The owner wanted every game's score easy to find and a tap away from an in-depth box score; the Season page showed only the last 24 games. A **Scores** tab (every league once the season starts) shows each day's games as scoreboard cards: inning line score, R/H/E, each club's record after the game, and W/L/SV. A day strip (scrolls sideways only, so the page never jumps) moves through the season; a club filter lists one club's whole schedule with wins and losses edged green and red; the playoffs have their own board with round, game number and series state. The box score now opens with a big final-score header (records, park, crowd), pitching decisions, a **star of the game** (the winning side's largest WPA, or a bases-and-runs score when WPA wasn't kept), totals rows, pinch-hitters and defensive subs marked and indented, and the classic notes (2B, 3B, HR, RBI, SB, CS, SF, SH, GIDP, HBP, reached on error). Every regular-season and playoff game already keeps its box on the device that played it; a game played on another device, or a league restored from the account (D-140), opens from the server's compact copy (batting and pitching lines; errors show "–").
- **D-142 WAR counts fielding, and the MVP vote weighs the pennant race** ([apps/web/src/game/analytics.ts](apps/web/src/game/analytics.ts)). The owner: "A guy who's 1st in WAR on a terrible team shouldn't be ahead of #2 in WAR carrying his team to a pennant." Two fixes. (1) WAR had no fielding although the engine plays each fielder's Defense grade as runs on balls in play (D-105). A hitter now gets those runs (`defRuns` per 150 games, for his starts plus 0.3 of a game per bench appearance), centered so the league's fielders sum to zero. Over 8 seeded Standard seasons, club WAR vs wins went from r = 0.696 to 0.745 (Pythagorean record: 0.887). Regulars' fielding runs run from -27 to +27, 10th to 90th percentile -8.6 to +10.1. (2) The MVP race is now points, and every row shows how they add up: WAR; minus 15% of pitching WAR (voters give pitchers the Cy Young); team, (pct - .500) x 12 wins clamped to -1.5..+2.0; pennant race, +1.0 in a playoff spot by the league's own seeding and +0.5 more for the best record; big moments, a sixth of WPA. Team and pennant scale with the share of the season played, so April is mostly WAR. In the 8 seasons the WAR leader lost the vote 6 times, each time to a player close behind on a contender. The Cy Young adds a quarter win for a pitcher in a playoff spot. Award text says why in words ("11.4 WAR on an 87-75 club in a playoff spot"). Rejected: WPA at a third (it swamped the team terms, up to 3.7 points) and a flat contender nudge (the old 0.1 win per 100 points of winning percentage did nothing).
- **D-143 Pomp: Awards Night, the championship, pixel trophies** ([apps/web/src/ui/Ceremony.tsx](apps/web/src/ui/Ceremony.tsx), [apps/web/src/ui/Trophy.tsx](apps/web/src/ui/Trophy.tsx)). The end of the regular season opens Awards Night: one award at a time on a full-screen scoreboard stage, a 16x16 pixel trophy (a star for the MVP, a baseball on a stand for pitching awards, a bat for hitting awards), the winner, the line, why, and the rest of the ballot with silver trophies. The title opens the champions' stage: the cup, falling pixel confetti, the club, its record, which title number it is, the final series result and a Playoffs MVP (the champion's best postseason WAR plus a third of its WPA). Each opens once per season per device, in order (awards, then the title), and can be replayed from the Season page; reduced motion turns off the confetti and animation. Award cards carry their trophies.
- **D-144 A personal trophy room** ([apps/web/src/game/room.ts](apps/web/src/game/room.ts), [apps/web/src/screens/Room.tsx](apps/web/src/screens/Room.tsx)). The owner asked to "save seasons/teams/etc to personal hall of fame". The trophy room is one hall across every league: when a season ends, the titles, best records and awards won by clubs this person runs are added on their own (ids are deterministic, so each lands once, and one taken out stays out); **Keep this season** on My club and on any of your players' season cards keeps a club season (record, finish, runs, its best bats and arms) or a player season. Shelves by kind, search, pixel trophies, remove. It lives in this browser and, signed in, in the account (a private row `bk:~room`, merged as a union with the device's copy, sent a moment after each change). It is on the main menu and the hub's top bar. The league-career Hall of Fame (D-115) stays as it is: that one honors every player in a league; this one is yours.
- **D-145 Stat tables explain themselves: a league row, shading and a glossary** ([apps/web/src/ui/StatTable.tsx](apps/web/src/ui/StatTable.tsx), [apps/web/src/game/glossary.ts](apps/web/src/game/glossary.ts), [apps/web/src/ui/PlayerBrowser.tsx](apps/web/src/ui/PlayerBrowser.tsx)). The owner found the sim stats hard to follow and the player filters hard to read without a baseline. Every sim stat table (batting, pitching, team stats) now pins a **League** row under its header: rate stats show the league's own value (AVG, OBP, ERA and the like from the league's box scores), and counting stats show the typical qualified player (the median). Rate columns are shaded by how far each player is from the league: red is better, blue is worse, up to about two standard deviations, so a good season jumps out at a glance; a Shade toggle turns it off. Each table opens a "What the columns mean" glossary that says what each stat is and what the league's value is. The sortable team page is now called **Team stats** and gains fielding runs; batting gains a Fld column (D-142). The player browser pins a **Typical** row for the era and leagues in its filters (1901-1919, Negro Leagues only and so on), filter sliders state the era's average, middle and top 10%, and each filter group says in one line what it does. Rejected: the mean for counting stats (part-timers drag it to nothing) and a single all-time baseline in the browser (a .280 hitter means something else in 1930 and 1968).
- **D-146 Fielding grades that make sense, at every scouting level** ([etl/prime_etl/fielding.py](etl/prime_etl/fielding.py), [apps/web/src/ui/PlayerCard.tsx](apps/web/src/ui/PlayerCard.tsx), [apps/web/src/game/columns.ts](apps/web/src/game/columns.ts)). The owner: "Fielding stuff still makes no sense." Three faults, all fixed. (1) A display bug: grades are stored [defense, range, hands, arm], but the card labeled the columns Range, Hands, Arm, Overall, so every card showed each grade under the wrong heading, and the browser's Def column read the arm grade (blank for every infielder). (2) The outfield scale: Lahman pools LF, CF and RF, and the pooled grade was listed at each spot, so an average regular center fielder graded 60 and an average left fielder 45; the engine then credited the average center fielder with +11 runs a season, and sim value counted the center-field premium twice (positional adjustment plus glove), about 1.5 wins too much against a left fielder. Each spot is now graded against its own regulars (60%+ of outfield games there, 2,000+ outs): regulars average 49-51 at all eight positions, SD 10. Andruw Jones 1998 CF 80, Kiermaier 2015 77, Mays 1954 65, Griffey 1996 61, Bernie Williams 2005 37; Trout 2012 is average in center and 80 in left. The audit gates those anchors and each position's regular mean (46-56). Validation: team runs-scored RMSE 31.1 to 29.4, now in band, no regressions. (3) Visibility: the owner wants a glove report on draft day at any scouting level, so the fielding grades are no longer behind the Scout's grades rung. The card's fielding panel leads with a scout's word (Gold Glove 70+, Plus 60, Above average 55, Average 45-54, Fringe 40, Poor 30, Liability), the grade, and the runs per 150 games it is worth in the sim, then each position's Glove, Range, Hands, Arm and runs. The browser has a Glove view (grades, sim runs, real fielding runs, fielding percentage, errors, range factor, games by position). Every position player with a game in the field has grades (only pure DHs have none). Rejected: keeping the pooled outfield grade and adding a fixed center-field bonus in the engine (it would leave the card saying 60 for an average center fielder).
- **D-147 Two rating scales: a rough scout's 20-80 and precise 0-100 ratings** ([packages/draft/src/attributes.ts](packages/draft/src/attributes.ts), [etl/prime_etl/value.py](etl/prime_etl/value.py), [docs/RATINGS.md](docs/RATINGS.md)). The owner: the 20-80 scale "should be a rough scouting look ... not the end all be all", and asked for 0-100 video-game ratings for every skill, based on real evidence and era, that a commissioner can turn on. Neither scale drives the sim: the engine plays the regularized rates the ratings are read from, so a rating can never disagree with the games (said plainly in the app, rather than claiming the ratings make the sim more accurate). (1) The 20-80 grades now show in fives, as scouts write them; sorting and the sim keep the exact values. The overall grade is 5 points a win (40 bench, 50 regular, 60 all-star, 70 MVP; above 6 wins half as fast, 80 at 10), replacing a line to the top 0.1% of cards that gave 3 points a win: regulars' 5th-95th percentile went from 44-64 to 43-66, as wide as real WAR allows. (2) 0-100 ratings: 19 skills (overall; hit for average, contact, avoid K, gap power, home-run power, eye; speed, stealing; glove, range, hands, arm, durability; strikeout stuff, control, keeps it in the park, weak contact, stamina, workload). Each is a percentile against regulars in history (300+ PA, 400+ BF), measured against his own league that season; fielding converts the position-and-era fielding grade; stamina is absolute (99 = nine innings). The percentile tables, 101 quantiles per skill, ship in meta.json (13 KB). Tests hold famous anchors (Ruth power, Bonds eye, Gwynn and Ichiro hit, Henderson stealing, Kingman avoid-K, Andruw Jones and Jeter glove, Pedro stuff, Maddux control) and the spread (half the regulars above 50). A league setting `draft.ratings` (off by default) shows them on cards and as a Ratings tab in the browser; the Players page has its own toggle. Rejected: percentiles within a decade (the league-relative rates already remove the era) and a 0-100 that rescales 20-80 linearly (it would be the same scale twice).
- **D-148 The road to Opening Day, and Standard first** ([apps/web/src/screens/Draft.tsx](apps/web/src/screens/Draft.tsx), [packages/league/src/presets.ts](packages/league/src/presets.ts)). The owner found starting a league confusing and described the flow they want: create, invite, draft while the league fills, see that everyone is done, start. The draft room now opens with four steps, each with its state and its one action: League created; Invite friends (open seats, or "solo so far"; opens the invite sheet); Draft (who is still drafting, and an "I'm done drafting" button online); Opening Day (unlocks when every club run by a person is done, says how many open seats become CPU clubs, and has the start button for the commissioner). A club's `ready` flag travels with the club in the online merge, and any roster change clears it, so "done" always means done with this roster. Offline, a legal roster counts as done. The commissioner can still start without waiting, behind a "Start without waiting" fold that says auto-fill finishes friends' open spots. Standard is the main game: every other preset is marked Beta, greyed and grouped under "Other formats (beta)" in the wizard; snake and auction drafts say beta too. Rejected: hiding the other formats (they work, and leagues already use them).
- **D-149 Wall shapes: curve, straight or step, stretch by stretch** ([packages/parks/src/model.ts](packages/parks/src/model.ts), [packages/parks/src/svg.ts](packages/parks/src/svg.ts), [apps/web/src/screens/Parks.tsx](apps/web/src/screens/Parks.tsx)). The owner: "Wall shape on stadium builder is always rounded." `ParkSpec.shape` (optional, so every saved park still loads as before) sets each of the four stretches between the five fence points (`lf-lcf`, `lcf-cf`, `cf-rcf`, `rcf-rf`) to `curve` (the old Catmull-Rom spline, the default), `straight` (the ray meets the chord between the two points: sharp corners, a little shallower than the curve) or `step` (flat at the first point's depth to the stretch's middle angle, a jog, then flat at the second's: a notch or a porch). One function, `fenceAt(fence, angle, shape)`, feeds the home run model slice by slice, the fair-area foul and triples terms and the SVG, so what you see is what plays: in a test, a City block park with the same five points plays HR 1.18 against the bowl's, and a Center notch 1.06. The builder has four kits (Bowl, City block, Center notch, Short porch) and a Curve / Straight / Step switch under each stretch. Unknown values read as a curve, so a bad save can't break a park. Tests: `packages/parks/test/shapes.test.ts`.
- **D-150 The club studio: town, identity, uniform and park in one flow, apart from the draft** ([apps/web/src/screens/Studio.tsx](apps/web/src/screens/Studio.tsx), [apps/web/src/game/identity.ts](apps/web/src/game/identity.ts), [apps/web/src/ui/Uniform.tsx](apps/web/src/ui/Uniform.tsx), [packages/parks/src/svg.ts](packages/parks/src/svg.ts)). The owner: "Stadium/Town/Team creation still seems to be not cohesive... Make that one cohesive process, separate from player selection. Create or select a fake or real city... then make a team including logo/uniform/name/identity (lovable loser/cursed blue blood/powerhouse/dynasty/etc., minimal gameplay effect, should just affect media/fan stuff), then build a stadium." The draft room's Club settings sheet is replaced by a five-step Club studio screen (a league view, a tab during the build phase, and buttons in the draft room, its Opening Day steps and My club): **1 Home town**: a real town or one you build; the town builder adds climate presets (temperate, Gulf heat, desert, mountain air, foggy coast, lake breeze, prairie wind, north woods), a scene, a nickname, what the town is known for and its founding year. **2 Name and story**: name with town-fitting suggestions, scoreboard letters, what the papers call them, founded, motto, and a persona (8: upstarts, lovable losers, cursed blue bloods, powerhouse, dynasty, blue-collar grinders, glamour club, mavericks), with a live front page. **3 Colors**: pennant or logo (D-133) and a drawn uniform: home and road jerseys, letters, trim, cap and brim from 16 colors, 7 patterns (plain, piping, pinstripes, vest, sash, yoke, chest stripes), 4 letterings (script, block, arched, pixel), chest word, sleeves and socks, and 7 one-tap looks in the club's colors; lettering shrinks and squeezes to fit and falls back to a readable color against the jersey. **4 Ballpark**: the park picker, a one-tap park in the town's air, and the park builder opened on the club's park. **5 Club card**. Edits are staged and saved together (Undo, a sticky bar). The town and park lock at Opening Day because they play in games; everything else can change any time. **What a persona does**: only color. The local paper (on My club and in the studio) writes a headline in the persona's voice from the club's record and place, picked by a seeded draw per week so every member sees the same one; and the gate (D-131) passes fan fervor through the persona (fervor = 50 + base + swing x (fervor - 50), clipped to 0-100: lovable losers +10 and swing 0.55, a powerhouse +4 and 1.35...), so loyal crowds hold up and demanding ones turn. Never a game, a price or the cap. **Around the park**: a new `ParkLook.setting` (town, downtown, waterfront, farm, desert, woods, mountains) draws the neighborhood; a park built in a town takes the town's scene (its own, or guessed from population, elevation and climate). Saves: `ClubSave.identity` and the new `Place` fields are optional, so old saves load unchanged; `identity` joins the fields a person owns in online merges. Uniform colors from another member's save are checked as hex before drawing. Tests: `apps/web/test/identity.test.ts`.
- **D-151 Auto-fill: hitters and pitchers in their own styles, a money split, an era and a price limit** ([apps/web/src/game/league.ts](apps/web/src/game/league.ts) `fillSplit`, [apps/web/src/screens/Draft.tsx](apps/web/src/screens/Draft.tsx)). The owner asked for separate pitching and hitting auto-fill with more options. The draft room's auto-fill now picks what to fill (every open spot, hitters only, pitchers only), one style for the club or a hitting style and a pitching style (pitching-only styles are left out of the hitting list and the other way round), and with both sides open a "Money for hitters" slider (30-80%, default 58%). It runs two passes of the same filler: the hitters' pass gets the cap less a hold-back sized so it spends the chosen share of the money left; the pitchers' pass then spends the rest, plus anything the hitters left. Measured on the real pool (empty Standard club, By the Book both sides): asking 35 / 50 / 58 / 65 / 75% put 0.35 / 0.50 / 0.58 / 0.65 / 0.75 of payroll on hitters, all $200M spent. New options for either mode: "Only from" an era (eight eras or the Negro Leagues; a slot the era can't fill goes outside it, with a note) and "Most for one player" ($30M / $20M / $12M / $6M). Each pass reports only its own side's playing-time minimum. Test: `apps/web/test/league.test.ts` (shares within 4 points, hitters-only leaves the pitching spots open, a dead-ball fill is 85%+ dead-ball cards).
- **D-152 Skip ahead to a moment, and stop any time** ([apps/web/src/screens/Season.tsx](apps/web/src/screens/Season.tsx)). The owner asked for better sim and skip-ahead options. Beside Play a day / week / month / to the end, a "Skip to" menu plays up to (not into) the All-Star break (55% of the calendar), the trade deadline (when trades are on, so there is still time to deal), September 1 (on a full calendar) and the last week; or day by day until your club loses ("The Bolts lost, 9-3. Stopped there.") or until it is in first. Every long sim shows a Stop button; it takes effect after the current week of games (a day at a time for the until-modes), and everything played so far is saved. Checked in the browser: Skip to the All-Star break on a 170-day Standard calendar stopped before day 94; until-we-lose stopped on the first loss; Stop on Play to the end halted at day 168 of 170 (a whole season sims in about a second).
- **D-153 Playing time on two gauges, with a verdict in words** ([apps/web/src/ui/PlayingTime.tsx](apps/web/src/ui/PlayingTime.tsx)). The owner still found stamina and the PA/IP rules confusing. The draft room now shows, for hitters and for pitchers, one bar with four things on it: the real PA (or IP) the roster brings at a 162-game pace, how much it can play under the league's playing-time cap (striped), what a season takes (about 6,200 PA and 1,450 IP over 162 games, scaled to the schedule; amber line) and the league's minimum to start (dashed red line). A badge says Covered, Thin or Short, and one sentence says what it means: "Not enough yet: 1,200 more real IP to start the season", "Legal, but thin: about 400 PA (6% of the season) will go to players past their limit, who play tired, about 10% worse" (the engine's overuse penalty, packages/season manager.ts), or "Covered: ... 2,454 PA to spare for rest days and platoons". The long explanation stays one tap away below it. Display only: no rule changed.
- **D-154 Sliders never move the page** ([apps/web/src/ui/kit.tsx](apps/web/src/ui/kit.tsx) `useSteady`, [apps/web/src/styles.css](apps/web/src/styles.css) `.sl`). The owner: "Make sure sliders/etc don't make the page jump or skip up and down." Two causes, both measured with a browser script that presses Home / End on every slider at phone width and records how far the slider itself moves on screen: (1) a value too wide for its fixed 4.6em column ("Carom maze", a population like "8,336,817") wrapped to a second line, so the row grew and everything below moved; the value now shares the label's row, right-aligned, never wraps, with tabular figures, and the track runs full width beneath; (2) text or drawings above a slider change size as it moves (the manager's philosophy line turns into "your own mix", the park drawing redraws). Every slider (the shared `Slider`, the manager's dials, the league settings sliders) now calls `useSteady`: it notes where the slider sat as the value changes and, after the render and once more a frame later, scrolls its nearest scroller by however far it moved. `html { scrollbar-gutter: stable }` stops the sideways shift when a scrollbar comes and goes. Before / after, worst move of any slider: park builder 48px -> 0px, Manager's office 21px -> 1px.
- **D-155 Real season beside the season here, on the player page** ([apps/web/src/ui/PlayerSeason.tsx](apps/web/src/ui/PlayerSeason.tsx) `VsReal`). The owner: "Player cards need to be easier to read and navigate. Real life stats, sim stats, game log." A player's page in a running season now opens with one small table: his real year and his season in this league on the same columns (hitters: PA, AVG, OBP, SLG, OPS, HR, SB, OPS+, wRC+, WAR; pitchers: IP, ERA, FIP, WHIP, K/9, BB/9, HR/9, ERA+, WAR), his rank in league WAR among all hitters or pitchers, and one sentence on the plus stat ("OPS+ -23 against his real year: below his real season", with "a small sample so far" under 60 PA or 20 IP). Raw lines can't be compared across eras (a 5.40 ERA in 1963 was worse than a 7.94 ERA in a 5.8 runs-a-game league), so the verdict reads the plus stats, each against its own league, and the page says so. Under it, as before: the season line, the game strip, form and streaks, the game log, then Splits and the Real card one tap away. Numbers come from the same `analyze` as the Stats page, so the page and the leaderboards always agree.
- **D-156 Moves the fantasy way: add / drop, a value meter, shop a player, and CPU clubs that read form** ([apps/web/src/game/moves.ts](apps/web/src/game/moves.ts) `addDrop`, `suggestDeal`, `formOf`, `cpuView`; [apps/web/src/screens/Moves.tsx](apps/web/src/screens/Moves.tsx)). The owner: "Better upgraded waiver/trade system that's easier and better, use great fantasy football systems as inspo." **Free agents**: position chips (C, 1B, 2B, 3B, SS, OF, SP, RP), a search, a sort (best real OPS+ / ERA+ with at least 300 PA or 70 IP, most playing time, salary, and sim value where the league's scouting shows it), each row with his real season in one line. One button: **Add** signs him into an open spot he can play; with none, **Add / drop** asks who to drop (only players whose spot he can take, each marked if the swap would break the cap) and does both as one move: if the signing would fail, the release isn't kept either. Releasing without signing moved under a fold. Waivers list the claim order (worst record first, as claims settle). **Trades**: a value meter (salary out and in on one scale, salary being the sim's own price, plus each side's WAR so far this season); with a CPU club, pick only your side and tap **What would they give?** (the package, one player or two, that nets you the most by price less any cash you add, never under 60% of what you send; if this club has nothing, every CPU club is asked and the best offer is shown), or only theirs and tap **What would it take?** (the least of yours, counting cash). With cash in trades on (the Standard default), the finder adds the least cash that keeps both payrolls under the cap. **Why CPU clubs changed how they value players**: every club is built to the hard cap, and a CPU club asked for more than it gave by price (8% and $0.5M); with no cap room on either side that premium could never be paid, so the only deals it took were ones where you lost value. A CPU club now values a player at his price times his form this season (1 + 0.35 x (sim OPS+ or ERA+ - 100)/100, capped at +/-60 points, weighted up to full at 250 PA or 60 IP: 0.79 to 1.21; 1 before games) and asks no premium (Rookie), 4% (Pro) or 8% (Hall of Fame), with no fixed $0.5M. So deals happen the fantasy way: sell a hot player, buy a cold one. Measured on a 12-club Standard league after 70 game days (12 of my top-salaried players, two CPU partners): 16 of 24 got a suggestion, mostly 88-95% of the price back plus $0.4-1.7M of cash; about 90 ms per suggestion. Checked in the browser: a $15.3M outfielder, refused by one club, shopped to the league and traded for a $15.0M third baseman plus $0.26M cash; an add / drop on a full roster signed the free agent into the dropped player's spot. Tests: `apps/web/test/moves.test.ts` (find a deal both ways and propose it: accepted; add / drop as one move).
- **D-157 Lineup tools: this season beside each bat, order by it, copy between hands** ([apps/web/src/screens/Manager.tsx](apps/web/src/screens/Manager.tsx) `Lineups`). The owner asked for lineup and roster options that are easier to understand. The batting order now shows each hitter's real OBP/SLG and, once games are played, his OPS in this league ("here"). Three one-tap tools above the order: **Order by this season's OPS** (hottest bat leads off, then down the list), **Copy the order against righties / lefties** (the other hand's order, for the same starters; a platoon starter keeps his place at the end), and **Back to the recommended order**. On a phone the stats go on a second line under the name, so nothing is cut off. The recommended style (classic, modern, speed, zipper) still sets the default. Checked in the browser: the OPS sort and the copy gave the same nine in the same order on both hands; no console errors.
- **D-158 Score like the era: a league calibrates its scoring at Opening Day** ([packages/season/src/season.ts](packages/season/src/season.ts) `calibrate`, [packages/engine/src/probability.ts](packages/engine/src/probability.ts) `LeagueContext.calib`, [apps/web/src/game/league.ts](apps/web/src/game/league.ts) `startSeason`, setting `rules.calibrate`). The owner asked to improve sim logic and parity, and league scoring ran about 5.8 a game (an open item since D-100). Measured on a CPU-built Standard league: the drafted hitters who bat are about 10.5% better than average by wOBA (card .347 against their baseline .314), the drafted pitchers who pitch only about 1% better (.314 against .317), so the odds-ratio matchup plays every game at .359 wOBA and 5.88 runs against the modern environment's .334 and 4.85. Rather than move any card or the engine's matchup, the league measures itself: `calibrate` plays a 30-day preseason of the real rosters on a copy (its own seed, no injuries), compares each outcome's per-PA rate with the environment's and sets one multiplier per outcome (two rounds, each held to 0.5-2), stored in `SeasonState.calib` so every device plays the same; the engine multiplies each outcome's weight by it. One constant per outcome is the same odds shift for every matchup: who is better than whom is unchanged, the league scores at its environment's level, which is the level prices are set at (`repriceForSim` uses the environment's 4.85). Result on a full 162-game season: 4.97 R/G, wOBA .333, K .235, BB .086, HR/PA .0355, AVG .251 (environment 4.85, .334, .230, .085, .0374); multipliers K 1.35, BB 0.84, HBP 1.28, 1B 0.87, 2B 1.02, 3B 0.72, HR 1.07, out 0.94. Style bench (`style-check.ts --seeds 6 --calib`): R/G 5.73 to 4.95, style RMS 5.9 to 5.0 wins; Pen still leads (92 wins) and priced value still predicts wins weakly (r 0.17 to 0.12), both open. Opening Day takes about half a second longer. Real-season replays never set it: `pnpm validate` shows 0 regressions. A new setting, **Score like the era** (`rules.calibrate`, on by default; older saves count as on), turns it off for a league that wants the talent to decide; a season already under way stays uncalibrated. Playoffs use the regular season's multipliers. Tests: `apps/web/test/league.test.ts` (eight multipliers in range, the same on a second start, a full season within 0.45 runs of the environment).
- **D-159 Relievers are priced by how the season uses them** ([packages/draft/src/simvalue.ts](packages/draft/src/simvalue.ts) `RELIEF_LEVERAGE`, bench [packages/season/bench/price-audit.ts](packages/season/bench/price-audit.ts)). The owner asked for more parity, and bullpen-heavy CPU clubs led the styles in every run since D-097. A new bench answers whether a card wins what its price says: it auto-fills 12 clubs in 12 styles, plays calibrated 162-game seasons (as a web league does, D-158) with splits on, and fits each drafted card's WPA, which carries the leverage he pitched or batted in, on his priced wins, part by part. At 12 seeds relievers bought 1.80 wins of WPA per priced win, against 0.69 for starters and 0.62 for lineup bats: the daily manager gives the best third of relievers about 239 outs (sim value assumed 140) at leverage 1.21, the bottom two thirds about 0.87. Sim value now multiplies a reliever's runs against average by 2.0 (about 1.65 times the outs at 1.2 leverage); replacement level and the playing-time shortfall are unchanged. Same 12 seeds: reliever slope 1.80 to 0.93, Pen 93.2 to 82.1 wins (first to fourth), style RMS 5.5 to 4.5 (Gas 88.7 now leads; Lefty 72.4 and Speed 74.0 trail). 1.5 left Pen second (87.6) and the slope at 1.22. The single-game style tournament (`balance:styles --price sim --curve 0.5,3.6,0.03`, new `--relief-leverage` flag) has no daily manager, so its relievers are worth less there: Lockdown Bullpen .506 to .481, two styles out of band either way, spread .057 to .069 (Power Bats moves .525 to .544 between runs, which sets the spread). The Standard game is the season, so the season bench decides. Measured and not acted on: high-strikeout starters still beat their price by about 0.4 wins and low-strikeout ones fall 0.3 short. It is not the calibration (the same with it off), not team defense (the same with defense off), not pricing pitchers against the drafted lineup (tried, no change) and not the strikeout's run value: in the engine alone, two starters of equal price allow runs the other way round (a contact arm 4.28 RA9, a strikeout arm 4.48). Next: how the daily manager's hooks and fatigue treat strikeout pitchers. Bench also reports hitters by speed, walks, power, bats and era; batter WPA leaves out baserunning and defense, so the speed and power rows are not read as mispricing.
- **D-160 A faster league start, and phone fixes from a full screen audit** ([packages/draft/src/autofill.ts](packages/draft/src/autofill.ts), [apps/web/src/game/columns.ts](apps/web/src/game/columns.ts) `baseline`, [apps/web/src/ui/scrollhint.ts](apps/web/src/ui/scrollhint.ts), [apps/web/src/styles.css](apps/web/src/styles.css)). The owner asked to perfect the Standard league before new modes. On a mid-range phone (Pixel 7 profile, CPU slowed 4x, local server) "Create league" took 36.2 s, a club's Fill 8.3 s and Start season 7.4 s. Auto-fill was most of it: every slot scanned every card it could afford and looked each one's style lean up in a map. Now each card's lean is computed once per position group (the nine lineup spots share one), the playing-time share it uses is cached per pool and usage rules (the same for every club in a league), the cheapest-floor price walks the salary-sorted lists instead of copying and sorting the whole pool for each slot, and `choose` skips blocks of 32 cards whose best wins-plus-lean at their cheapest salary can't make the top K. Each step is exact: 63 fills (every style at wildness 0, 0.35 and 1, a style blend, a team filter, an era filter, a locked slot, a partial fill, 3,000 people taken) give the same picks, wins, notes and payroll as before, 2.2x faster; 11 CPU clubs go 5.1 s to 2.6 s in Node. An empty filter (the draft room's "Any era") now counts as no filter: it was copying the pool and rebuilding every candidate list on each Fill (only an exact tie can pick differently). Filtered searches are cached per pool, and the stat browser's baseline row is cached per card list and column and sorts a typed array. Same phone profile now: create 20.7 s, Fill 1.0 s, Start season 2.1 s; what's left in create is loading and pricing the pool (about 2.5 s unthrottled) and the CPU fills. Screen audit (every league view at 390 px and 1280 px; no errors, no page-wide sideways scroll): the draft's Real PA / Real IP tallies shared the Hall of Fame's `.keep` class and drew as broken white boxes on phones (renamed `.tally`); name buttons in tables were 21 px tall because an inline `all: unset` beat the CSS (now a `rowname` class, 32 px, 40 px on touch); the trade checkboxes sit in 44 px cells; segmented controls wrap into a grid on phones; sortable headers are 36 px tall on touch; tables that scroll sideways and the top tab bar fade at the edge that has more, and the current tab scrolls into view.
- **D-161 Game modes, and real leagues: Real Season and Manager** ([apps/web/src/game/real.ts](apps/web/src/game/real.ts), [apps/web/src/ui/RealPicker.tsx](apps/web/src/ui/RealPicker.tsx), [packages/league/src/presets.ts](packages/league/src/presets.ts) `GAME_MODES`, [docs/LEAGUES.md](docs/LEAGUES.md)). The owner asked for modes beyond the Standard league: Sim vs CPU, a drafted club dropped into a real season, a Manager mode that takes over a real team ("can you run it better than they did?"), and dynasties. The wizard's first screen is now a mode menu; each mode is a preset, so everything stays customizable. Sim vs CPU is the old Solo Season, out of beta. A new settings block `real` (mode off / join / manage, year, league, club) turns a league into one real league-season: `applyReal` sizes it from the record book (its clubs; the median club's decisions as the schedule, 154 for 1927; that year's environment; the DH as it was; the era's playoff shape inside one league, none before 1969). Real clubs fill only from their own players that season, best value first at wildness 0; a player who appeared for two of the league's clubs plays for the one where he played most; the roster split follows how many pitchers the club carried; every card of that league-season enters the pool whatever its sample; and the spots a club's carded players can't fill go to the cheapest available replacement, never upgraded. The first build of this let an uncapped real club "upgrade" its replacement spot to 1943 Josh Gibson; the new `replacementOutside` auto-fill option stops that. Real clubs have no cap and no playing-time minimums. In Manager mode your club is the real club (its real name as a historical label, as the record book uses it; people still can't name their own clubs after real franchises), and the draft room lists only its players. Trades, waivers and free agency start off. The standings add each real club's real record and the pace against it; a "You vs history" board tracks your club. Measured on a full 1927 American League replay: real and sim win percentages correlate at 0.98, with the spread compressed (Yankees 97-57 vs 110-44, Red Sox 59 wins vs 51), as expected from regularized talent and one season of luck. Found on the way and fixed for every league: a league with 0 playoff clubs crashed at the end of the season (the seed list was empty), and the wizard lost its state when the player file's loading screen replaced it (it now keeps its state across that). Not yet: trades in real leagues, a next season that moves to the following real year, and the dynasty modes.
- **D-162 Dynasty, part 1: players age, and new players are made** ([packages/draft/src/dynasty/](packages/draft/src/dynasty/), bench [packages/draft/bench/dynasty.ts](packages/draft/bench/dynasty.ts), [docs/DYNASTY.md](docs/DYNASTY.md)). The owner asked for dynasty modes, with player development "50% based off players' real-life arc, 50% based off historical league-wide metrics, randomness league to league", traits like max ratings, development speed, peak and regression ages, and generated rookies "based off real-life guys attribute-wise, some fully random, some a mix". This is the engine underneath; the league flow comes next. (1) **Aging from history** (`aging.ts`): every back-to-back pair of real seasons gives the change in a player's true-talent card by age, per outcome as a log-ratio to his own league, plus speed, outs per start and Defense grade; weighted by playing time and smoothed. Built in the browser from the season pool in 0.7 s. Only the lasting part of a year's change is drawn: from three seasons in a row, var + 2 cov of the changes, 19-41% depending on the outcome. Retirement odds by age and quality come from who came back. (2) **Traits** (`develop.ts`): peak age, decline age, growth, fade and swing; a real player's from his own career, jittered per league. (3) **One offseason** for a real player: half his real change to his next real season (less when that season was short, its card being mostly regression), half history's average at his age moved to his peak and decline ages and scaled by his growth or fade, plus a swing scaled by the league's randomness. Past his real career, history alone. Measured: the mean one-year WAR change by age is within about 0.1 of history at every age from 21 to 38. (4) **Ratings** for grown and generated cards are fitted back from the ETL's own scales (`ratings.ts`); re-grading every real card matches within 0.04 points. (5) **Generated players** (`prospects.ts`): "real" ones are built on a real career's three best seasons and its traits, with their own names and a "built on" line; "random" ones draw every attribute from the modern spread with its real correlations; "mix" is half of each. Names never match a real player's. Of prospects who last three seasons, pitchers' best seasons match real careers within about 0.5 WAR at every percentile; hitters match the 4+ WAR share (24% vs 24%) but spread wider. Two constants are tuned on the bench and named in the code (`SWING.bat`, `RANDOM_TIER`). Rejected: one aging curve for everyone (no player is "his own"); random walks for the yearly swing (measured: generated hitters peaked at 11 WAR at the 90th percentile until only the lasting part of the swing was drawn and peak players were pulled back toward their ceiling). Card gains an optional `dyn` field ({from, season, gen}); nothing else in the app changes yet.
- **D-163 Dynasty, part 2: a custom league that goes on year after year** ([apps/web/src/game/dynasty.ts](apps/web/src/game/dynasty.ts), [apps/web/src/ui/Dynasty.tsx](apps/web/src/ui/Dynasty.tsx), [docs/DYNASTY.md](docs/DYNASTY.md)). The owner asked for "Custom league: same as standard league except it continues year after year", with "Draft generated created rookies every year" in every dynasty mode. This adds the league flow on top of the D-162 engine. (1) **Settings.** `dynasty` is now {on, carry: all or keepers, keepers, agingCards ("Players develop"), rookieRounds (0-10), prospects (blend, real, random, mix), devRandom (0-2)}; `keeperRaise` is gone because salaries are set again from sim value each season (D-085). Validation: a dynasty needs one club per player (it follows each person) and, with a rookie draft, at least one reserve spot; keepers must be fewer than the roster; a dynasty in a real league is refused for now with a one-tap fix. The Dynasty preset is the Standard open draft plus the soft cap (D-138), every roster carried over, players develop, a 3-round rookie draft and an 8-man reserve. Saves migrate to v6. (2) **The offseason** (`openDynastySeason`): the season is archived as in any league; every rostered and reserve player becomes a card of his own one year older (`person~season`), grown by his traits (D-162); from age 30 a player retires on history's odds for his age and quality (before 30, not coming back in the record books is mostly a trip to the minors, so a club keeps him; measured 13 of 156 retired in a test league); a Peak card carries over unchanged. (3) **The rookie draft.** A class of (rounds + 1) x clubs generated prospects, worst record first, one pick a club a round, into the reserve, outside the cap. Each prospect has a league scouting report of his potential: the sim value of his ceiling in this league's environment, plus scout noise of about half a win. CPU clubs pick the best potential (younger on a tie) and drop their weakest reserve for a better one; a person picks, lets the scout pick, or passes. The season can't start until the draft is done. With full scouting a prospect shows the real player he was built on. (4) **The reserve.** Call up a reserve into any eligible slot (the man he replaces goes down if there's room, else is let go), or release him. CPU clubs call up reserves who beat their worst eligible starter by half a win, trim salary to leave room for the minimum on every open spot, then fill as before. (5) **On screen.** A dynasty player has no real year: labels read "Name (30)" and "season 3, age 30" instead of "'27"; his card shows grades at every scouting level and calls his real line "the card he grew from". Prospects still in the draft, and a club's own reserves, are left out of the player browser. Rejected: keeping each player's real card as he ages (a 1927 card can't be a 33-year-old in season 7); free agency for prospects before the draft (the draft is the fun). Open: real-league dynasties, a created club in a real league over many seasons, a fully generated league, and a news feed.
- **D-164 The league paper** ([apps/web/src/game/media.ts](apps/web/src/game/media.ts), [apps/web/src/screens/News.tsx](apps/web/src/screens/News.tsx)). The owner asked for "news, media, etc (fun additional feature to scroll thru, nothing crazy)". A News tab in every league, behind the existing `social.newspaper` switch (on by default; it had no effect until now). Each visit prints today's edition from the save alone, so every device shows the same paper and nothing is stored: the front page (spring payrolls, the leader and his margin, October, the champion); the race (streaks of 5 or more, a last-place club under .400 after 20 games); the stars (the MVP and Cy Young race leaders, merged when one pitcher leads both; HR, AVG, ERA and K leaders; the player most above and most below his real season's OPS+, real cards only); transactions that happened (accepted trades, and releases, signings and won claims this copy carried out); a dynasty's offseason (the first pick, retirements); every club's local paper (D-150), with no line used twice in one edition while others are left; and the wire (the existing game and league news). A "My club" filter keeps the stories about your clubs. Also: Rookie of the Year and the Time Traveler award now read dynasty cards right (a grown real player is never a rookie or a pre-1920 card; a drafted prospect is a rookie in the season he was drafted for), the generic local-paper lines grew from 2 to 5 per mood, and a club with no home town is named in its paper by its name less the nickname ("The Salt Flats Herald", was "The Salt Herald"). Rejected: storing stories as they happen (a second copy of what the save already says, and it would drift between devices); stories that reveal sim value, which would break the league's scouting level (D-100), so the spring preview talks about payroll.
- **D-165 Dynasty, part 3: real-league dynasties** ([apps/web/src/game/dynasty.ts](apps/web/src/game/dynasty.ts), [apps/web/src/game/rules.ts](apps/web/src/game/rules.ts) `realPool`, [apps/web/src/screens/NewLeague.tsx](apps/web/src/screens/NewLeague.tsx)). The owner asked for "Real league: take over a real team from any season, run them indefinitely season after season" and "Custom team, real league: your created and custom drafted team dropped into a real league year, continues year after year". Both are a dynasty with `real.mode` "manage" or "join" (D-161): the Dynasty mode now asks what kind (Custom league, Run a real club, Your club in a real league), and the D-163 refusal is gone. Season 1 is the real league-season as before. Each offseason works as in any dynasty: every player a year older (a real player's arc follows his own next real season half the way, D-162), retirements, a rookie draft for every club. What a real league adds: (1) the real record was that one season's, so from season 2 a club's `real` keeps its year, club and league but drops the wins and losses (no "Real" column, no record to beat); (2) a real club signs free agents from its whole league that season (anyone who played in the 1927 AL, say, and is on no roster) and the league's undrafted prospects, never from another era, in the draft room and in CPU fills; a person's created club in "join" still drafts from any season under the cap, as it did in season 1; (3) a club run by a person waits for its person in the rookie draft even when it is a real club (the CPU used to pick for a Manager-mode club). Retired players are now gone for good in every dynasty (`dyn.gone`): no club can sign any season of a retired person again. Before, he went back to the pool, and in a custom league any of his younger seasons could be signed. Tested: the 1927 Yankees run into season 2, with no retired player back, every hole filled from the 1927 AL or the prospects, and one person per club. Rejected: bringing in each real player in his real debut year as the seasons pass (the league would stop being its own history after one season, and the record book has no players past 2025); letting real CPU clubs sign from all of history (the 1927 Yankees signing a 2019 starter). Open: a fully generated league.
- **D-166 Dynasty, part 4: a made-up league** ([apps/web/src/game/dynasty.ts](apps/web/src/game/dynasty.ts) `createWorld`, [docs/DYNASTY.md](docs/DYNASTY.md)). The owner asked for a "Fully Created League: No real players or leagues, autogenned players". It is the fourth kind of dynasty in the new-league menu, "All made up" (`dynasty.world` "created"; save v7 fills "history" into older saves). (1) The players: 40 per club, made the way a rookie is (D-162) at his draft age and grown year by year by the development model to an age drawn from modern regulars' ages, so a veteran has had his peak and is past it. Positions are dealt from a deck (per club 20 pitchers; 3 C, 3 1B, 2 2B, 3 SS, 2 3B, 2 LF, 3 CF, 2 RF) because drawn at random, two seeds of six started a league with no shortstop or first baseman to be had; a dealt position takes a real career played there, after the first try put a Josh Donaldson bat at shortstop as the league's best player. (2) The pool holds no real card (`inPool`), and the real pool's settings show "Not used". (3) A real league's unsigned players go back to the record book; a made-up league has none, so its free agents age with everyone, retire by history's odds, the best 15 per club stay, and journeymen top the market back up to 15 per club. Without them a CPU club came up a hitter short in season 2. (4) The money: a history pool's salary is endless, a made-up pool's is finite, and CPU clubs spending to the cap left the last club $20M under the payroll floor. A CPU club in a made-up league spends no more than its share of what the best clubs-times-roster players cost. (5) `dyn.debut` marks a made-up player's first pro season, for Rookie of the Year. Measured on three 12-club worlds against the 2019 majors in one pool (made-up rank k against real rank 2.5k): the best 50's median age is 28 against 29, and from rank 50 down a made-up league runs 0.7-0.9 WAR deeper, since every made-up player is cut from a career that stuck. Prices are within the league, so depth makes the bench and the market better, not the stars cheaper. Also: random hitters' ceilings drew the full modern spread, and a made-up league showed random hitters at 14 and 17 WAR (bench p90 7.8, 30% at 4+ WAR, against 6.3 and 24% for real-template hitters); they now draw 0.75 of it at tier mean -0.4 and match within 0.3 WAR at every percentile (`RANDOM_TIER`). Bugs this turned up and fixed, in every dynasty: a person's auto-fill could sign a player from his own reserve, so one player sat in two places (D-163); CPU fills could sign prospects still on the rookie-draft board (D-163); a real club's CPU fill couldn't sign the league's undrafted prospects although D-165 says it can (a `gen` flag on the filters now lets made-up players past the year and league filters); auto-fill left a bench spot empty when it wanted a backup catcher and none was to be had, though D-104 makes the backup catcher a wish, not a rule; and under a soft cap a person's carried roster, repriced a few million over the cap, couldn't be finished by auto-fill although the start check says to let auto-fill finish it. Auto-fill still never goes over a cap on purpose (D-138), but under a soft cap it now fills open spots at the minimum salary, the least tax a club can owe. Tested: a 6-club made-up league over two seasons on nine seeds and a 12-club league on two, every one able to start both seasons. Rejected: rescaling a made-up league's salaries to its cap (it changes what a win costs, and every other league prices on one curve); letting a made-up league keep every free agent (the market grows without end). Random hitters' bats are now centered on what real regulars at their position hit (`posBat`, 0.85 of the way; all the way put first basemen's p90 at 7.8 against 6.8 for real ones): before, a random shortstop's best season averaged 2.5 WAR against 1.8 for a real-template one, and a random first baseman's 0.9 against 2.5; now 1.4 and 2.5. Measured after it: the stars run about a win above the majors' (rank 10: 6.1-6.3 WAR against 5.2; rank 1: 15.5 / 15.4 / 10.7 against 8.3). Open: made-up hitters play one position each; the top of a made-up league is wider than the majors' (one or two players of 10-15 WAR a world, rank 10 about a win high); random outfielders run about half a win below real ones.
- **D-167 A real league that runs dry, and CPU call-ups that keep the minimums** ([apps/web/src/game/dynasty.ts](apps/web/src/game/dynasty.ts) `openDynastySeason`, `cpuOffseason`). Sweeping the dynasty tests over more seeds after D-166 found two faults the fixed seeds had hidden. (1) A real league-season (D-165) is finite: its retirees are gone for good, and the rookie class and the league's unsigned players are all a real club may sign. When they ran out, auto-fill's last resort, a minimum-salary replacement from outside the filter (D-161), put a 1980 starter and a 1957 catcher in the 1927 American League's second season, which D-165 promises never happens. Every unsigned 1927 pitcher left was a reliever, and clubs that filled earlier took them. Now each real-league offseason keeps a floor on the free market: if fewer than 3 unsigned pitchers and 2 hitters per club are left, or fewer than half a club's worth of free players can play any position (a club's worth at catcher), made-up journeymen, 23 and older and built like any made-up player (D-166), make up the difference (`JOURNEY_FLOOR`). The 1927 AL's second season had 6 pitchers and 48 hitters unsigned, and 25 journeymen joined. Real players stay first choice wherever they are better. (2) A CPU club called up any prospect who beat the worst player at a spot by half a win, whatever his innings: prospects' flat budgets (190 IP for a starter, 70 for a reliever) in place of real arms left one full roster 95 innings under the 1,200 minimum, which no fill can fix. A call-up now has to leave the club at the real PA and IP minimums. Tested: the three dynasty league tests on seven seeds each (they passed on one before), and the 1927 test checks the journeymen. Rejected: letting a real club sign from any era once its league runs dry (the 1927 Yankees with a 2019 starter, D-165); a journeyman crop every year whatever the market (made-up players would push out real ones the league still has).
- **D-168 A stress run of every mode, and what it found** ([apps/web/bench/stress.ts](apps/web/bench/stress.ts), [packages/draft/src/autofill.ts](packages/draft/src/autofill.ts), [apps/web/src/game/league.ts](apps/web/src/game/league.ts)). The owner asked to audit everything. Fixed-seed tests had hidden the D-167 bugs, so a new bench plays every game mode (Sim League, Sim vs CPU, series, dead-ball, Real Season, Manager, and the three kinds of dynasty) on random seeds and random settings (4 to 16 clubs, 20 to 40 games, DH, injuries, hard or soft cap), two seasons each, the second opened the way the app opens it. A person makes mid-season moves in season one (a found trade with a CPU club, an add/drop, a release). It checks every step: settings validate, every club can start, no club carries a player twice, CPU clubs never share one, no retired player plays, a real club's players come from its own era, every club plays its schedule, wins equal losses, no stat or WAR is NaN, and the stats, award races, league paper and record book all build. It found four bugs. (1) A real club's replacement, for a spot its own players can't fill (D-161), came from anywhere in history: the 1940s Memphis Red Sox fielded seven players from 1971 to 2019, the 1953 Reds Jason Castro 2021. A replacement now comes from the same family of leagues within five years of the club's season first (`replacementFilters`), and from anywhere only if nobody there is left. (2) Cash in a trade counts for that season only (`capAdj` clears in the offseason), so a CPU club that took salary with cash started season 2 over a hard cap, and with "CPU clubs keep their rosters" nothing trimmed it: the start check blocked Opening Day. The dynasty offseason's trim (let the least value per dollar go until there is room to fill every open spot) is now `cpuTrim`, run by `cpuBuild` for every CPU club in every league. (3) Under a soft cap, D-166 let auto-fill go over the cap by the minimum salary per open spot, but auto-fill floors a spot at the third-cheapest card that fits (a catcher for a backup-catcher spot), and in a made-up league nobody may be left at the minimum, so a carried roster stayed a hitter short. Auto-fill now takes `fillOverCap` and, when the money left can't cover the cheapest available players, spends that much anyway; its own floors decide, so nothing outside it re-derives them. (4) A made-up league's offseason topped its free agents up to a count but not by position: the best ones kept can all be pitchers and outfielders, and in one league every catcher was on a roster when a club's starting catcher retired, so it couldn't start season 2. The top-up now deals a free catcher per club and a free player at every other position per two clubs first, as the real-league journeymen do (D-167). The bench's era check skips players the person traded to a real club: theirs to send from any era. Measured: 10 seeds of each of the 9 modes, two seasons each (180 seasons), clean after the fixes. Also measured and written down (docs/BALANCE.md): the strikeout-starter gap is at the low end (starters striking out 0.69 of their league's rate fall 0.54 wins short at 12 seeds), and it is not innings, the strikeout's run value in the engine (0.031 runs over a ball-in-play out, 100,000 games), calibration or defense. Rejected: generated replacement players for real clubs (a real league-season should look like its era, and its own era has the players); keeping cash on the next season's books (a trade's cash is a one-season deal; the Cash in trades help text now says so).
- **D-169 A browser pass through a whole Standard season** ([apps/web/src/game/media.ts](apps/web/src/game/media.ts), [apps/web/src/ui/Press.tsx](apps/web/src/ui/Press.tsx), [apps/web/src/ui/Ceremony.tsx](apps/web/src/ui/Ceremony.tsx)). A headless phone (390 px) and desktop (1280 px) played a new Standard league from the wizard through the draft, a full season, the awards, the playoffs and into season 2, visiting every screen: no script errors, no page wider than the screen. It found two slips. The league paper's masthead and the club page's local paper counted days with `season.next`, which counts games, so on day 14 of a 12-club league the paper said "Day 85" and "Week 13". Both now use the game day last played, as the Season page does. On the awards ballot a candidate's points wrapped onto their own line starting with "·"; the points now sit under the name. Also checked, as the awards had two dead-ball strikeout pitchers at 15.6 and 13.7 WAR: starters show no era bias in the price audit (leftover wins against price by era -0.04 / 0.00 / -0.29 / +0.12 at 6 seeds), so those were hot seasons from expensive cards, not a translation fault.
- **D-170 Steals priced at what the engine pays** ([packages/draft/src/simvalue.ts](packages/draft/src/simvalue.ts), [packages/engine/bench/steal-value.ts](packages/engine/bench/steal-value.ts)). The Speed style trails (about 74 wins at 12 seeds), and at club level a faster lineup won fewer games for its money (-2 wins per SD of lineup speed or of steal attempts). Running (extra bases) still pays what it is priced at: 1.8 to 2.0 runs per unit of speed per 650 PA against 2.0 priced. Steals did not: a new bench fits the engine's run value per attempt, and a stolen base gains 0.135 runs, a caught stealing costs 0.430 (break-even 76%), at 0.94 of the attempts sim value counts. Sim value priced them at 0.2 and 0.42 (break-even 68%), so a 75% base stealer was paid about +2 runs per 650 PA for a skill the engine scored at -0.2. Steals are now priced with the engine's numbers (rule: salaries come from our own sim value). Measured honestly: style RMS 4.5 to 4.2 at 12 seeds, but Speed did not move (74.0 to 72.8, inside the noise), and a faster lineup still trails at club level; the cause is still open (running and steals are now each priced as the engine pays them, so the next suspect is what fast hitters' bats are, or where they play). Not changed: the engine's own steal value (0.135 a base is below modern MLB's roughly 0.17-0.2); validation passes as it is, and an engine change would reprice everything.
- **D-171 Real modes take one person, several, or a full league** ([apps/web/src/game/real.ts](apps/web/src/game/real.ts) `realTargets`, [apps/web/src/screens/NewLeague.tsx](apps/web/src/screens/NewLeague.tsx)). Real Season, Manager and a real-league Dynasty were one person against the CPU. The owner asked that every mode after the first two be playable with the CPU, without it, or a mix. `real.team` stays the first person's club and a new `real.more` lists the clubs the 2nd, 3rd... person runs (Manager) or replaces (Real Season); a missing or taken id falls to the next free club (from the top in Manager, from the bottom in Real Season), and `basics.humanSeats` is set from the list, so old saves and links read as one person. The people step is one list for every mode, with a club picker per person and a line that says how many clubs are people and how many are CPU. Custom and made-up Dynasty leagues already took any number of people. Checked: a test seats four people in the 1927 AL (with a duplicate and an unknown id that fall to free clubs) and an all-people 1927 AL with no real clubs left; the stress run now seats 1, 2, 3 or every club in the real modes (manager, realseason, dynasty-real: 10 runs, no problems).
- **D-172 Dynasty players develop during the season** ([apps/web/src/game/form.ts](apps/web/src/game/form.ts), [apps/web/src/game/dynasty.ts](apps/web/src/game/dynasty.ts) `growInSeason`, `yearOn`). The owner asked for in-season development. Each player's whole change into next season (D-162) is now one draw seeded by the player and the season (`yearOn`, used by the offseason too), so the season can show part of it ahead of time and the winter lands on exactly the same card. Half the change shows during the regular season, in four even steps at a quarter, half, three quarters and the end of its game days; the season and playoffs play the moved card (`formCard` in `seasonClubs`), while ids, stats and salaries stay as they were (a contract is for the season; the offseason prices him again). Fielding grades still move only in the offseason. The stored delta per player is about 17 numbers, worked out once at the first checkpoint (and for anyone who joins a club later). A new setting `dynasty.inSeason`, on by default (old saves read as on), turns it off. Each checkpoint prints a development report and each person's club's movers; the player page shows overall on opening day and now. Why half: the other half is what a winter of work, and the spring's new card, have always meant in the game; showing all of it by September would double the swing a player sees in a year. Checked: a dynasty test plays a season and finds every checkpoint passed with half the change showing, a moved card's value at opening value plus half its year, the salary unchanged, and the grown card next season equal to the stored whole-year change; stress runs of every dynasty kind show no problems.
- **D-173 The club builder: one flow, in order, with the real tools** ([apps/web/src/screens/Studio.tsx](apps/web/src/screens/Studio.tsx), [apps/web/src/ui/Logo.tsx](apps/web/src/ui/Logo.tsx), [apps/web/src/ui/Uniform.tsx](apps/web/src/ui/Uniform.tsx), [apps/web/src/ui/ParkEditor.tsx](apps/web/src/ui/ParkEditor.tsx)). The owner asked where the team builder with jerseys and logos was; the town and park felt like the whole thing. They were right about the flow. The club studio (D-150) existed, but only as a tab during the draft, after a wizard that asked for the town and park itself, with colors, logo and uniform crammed into one step whose preview sat at the bottom of a long phone page, and a ballpark step that only linked out to another page. Now:
  - **Order and place.** The new-league wizard asks only for each club's name; creating the league opens the Club builder (any league where a person runs a club of their own), and it stays in the menu in every phase (a real club in Manager mode keeps its real look). Seven steps: town, name and story, colors, logo, uniforms, ballpark, club card.
  - **Club colors** (`identity.colors`): three colors, from 16 plain pairings (no franchise's) or any color. They paint the logo and the uniforms' letters, trim and caps, and are offered as seat colors in the park.
  - **Logos** gain layouts (badge, roundel with words around the ring and a year, crest with a ribbon, script wordmark with a tail, letters over crossed bats), seven more pixel icons (16 in all), and any color. Still drawn here, still no uploads (the no-logos rule).
  - **Uniforms** gain an alternate jersey, a cap with the letters or the logo, the logo as a sleeve patch, a front number, a pants stripe and a belt color, and a fresh kit list (powder-blue road, modern two-tone). Every new field is checked on load (`uniformOf`).
  - **A live look** (logo, home, road, alternate) stays in view while colors, logo and uniforms change: a strip under the header on a phone, a panel beside the controls on a wide screen.
  - **The ballpark step holds the park builder itself**: the editor was lifted out of the Parks page into one component both use, so a club's park is built in place, in its town's air; saving the club saves the park to the person's library.
  Nothing here changes a game except the park and its town, as before. Checked: typecheck and tests; a browser pass of every step on a phone and a desktop (no errors, no sideways scroll); the all-modes browser audit (seven game modes created and played 30 days) with no errors.

## D-174: 0-100 ratings in every player list, on by default outside Standard (2026-12-19)

- **Why.** The 0-100 ratings (D-147) lived on the Players page and the card
  tab; the screens where a person actually manages a club (draft slots, the
  club page, the Manager's office, trades) showed none, so turning them on
  barely changed the game. The owner asked for them to be incorporated better.
- **What.** One chip component, `apps/web/src/ui/Ratings.tsx`: the overall and
  the key skills (hitters: contact, power, eye, speed, glove; pitchers: stuff,
  control, home-run avoidance, stamina), colored on the 20-80 grade scale. It
  shows in the draft room's roster slots, the club page (a Ratings column),
  the player-season page, and as the overall alone in the Manager's office
  (lineup, bench, rotation, bullpen) and trade rows. A dynasty player is rated
  from his card with in-season development applied (D-172), so ratings move
  during the season.
- **Defaults.** `draft.ratings` is now on in the Dynasty, Sim vs CPU, Real
  Season and Manager presets: those modes are about running a club, and
  made-up dynasty players have no real line to read. Standard stays off
  (D-100). Display only: the sim plays the same rates either way.
- **Checked.** Typecheck and tests; a browser pass of a Sim vs CPU league
  (draft slots and club page at 390px and 1280px, no errors).

## D-175: the grandstand blocks the wind (2026-12-19)

- **Why.** AGENTS priority 1 asks for "seating that blocks the wind", and the
  park builder's seating had no say in how a park plays. Real parks show it:
  an open park takes the full lake or bay wind, a tall closed bowl calms it.
- **What.** `ParkSpec.stands`: bleachers, one deck, two decks (unset), three
  decks or an enclosed bowl. `conditions()` multiplies the wind by
  `STAND_SHIELD` (1.15, 1.08, 1, 0.9, 0.75) before the roof, so carry, the
  factors, the "why" text and the wind control all agree. Two decks is 1 so
  every park built before plays exactly as it did. A dome ignores it; a bad
  saved value plays as two decks.
- **Measured.** 8 mph out to center, limits off: HR factor 1.42 / 1.39 / 1.36
  / 1.32 / 1.26 across the five. Within "held to history" the factors are still
  clamped to the real range.
- **Drawn.** The stands show the decks: bleachers all around, one deck, two,
  three with a second facade, or a bowl that carries the upper deck over the
  outfield bleachers.
- **Checked.** Parks tests (the order of effects, unchanged two decks, dome,
  bad value, every grandstand drawn day and night without NaN); a browser pass
  at 390 and 1280 px with no errors or sideways scroll.

## D-176: a retractable roof opens by the weather (2026-12-19)

- **Why.** AGENTS priority 1 asks for "a roof that opens by weather". A
  retractable roof played as half open air and half dome everywhere, so a
  desert park and a mild coastal one got the same roof.
- **What.** `roofOpen(spec)`: game-time temperatures spread 9 F (one standard
  deviation) about the park's average; the roof is open for a game at 60 to
  85 F and closed otherwise. Conditions mix the open games (their own average
  temperature, the humidity, the wind after the stands) with the closed ones
  (72 F, 50%, still air). Towns carry no rain normals, so rain does not close
  it; the temperature window stands in for bad weather.
- **Measured** (8 mph out to center, limits off, HR factor retractable vs open
  air): 50 F open 13% of games, 1.04 vs 1.17; 72 F 83%, 1.29 vs 1.36; 90 F
  29%, 1.11 vs 1.51; 100 F 5%, 1.02 vs 1.61.
- **Changes saved parks.** A park already built with a retractable roof plays
  by the new rule from the next game; open-air parks and domes are unchanged,
  and no real park uses the builder.
- **Shown.** The roof help and the wind note say how often this park's roof
  is open.

## D-177: the draft room and the player card, reorganized (2026-12-19)

- **Why.** The owner found the draft screen "confusing and busy and poorly
  organized" and the player cards in need of work. Measured on a phone, the
  room stacked eight boxes (four step cards, league clubs, the scoreboard,
  two playing-time bars, two explainers) before the first player, and 26
  two-line dashed rows for empty spots: the page was 6,107 px tall. The card
  printed the name twice, put the swap buttons above the stats, and showed the
  season as a table that scrolled sideways on a phone.
- **What.** See docs/DRAFT.md, "The draft room and the player card".
  - **Room:** a road strip in place of the four step cards; one scoreboard; a
    players / roster switch on a phone; auto-fill cut to a style and a button;
    open spots as tiles; an Opening Day box with only the failing checks; the
    explainers at the bottom. The empty-room phone page went from 6,107 px to
    2,466 px tall.
  - **Card:** a face (league band, headline number, key line, price and
    playing time, ratings, bio), then tabs and a pinned action bar. Sheets
    that hold a card hide their duplicate title for sighted users (`Sheet
    bare`).
  - **Also fixed:** the commissioner's "Start without waiting" was
    unreadable on the dark Opening Day box, and the real PA and IP figures in
    the phone scoreboard ran into each other (now "7.1k ✓" once met).
- **Checked.** Typecheck and tests; screenshots at 390 and 1280 px (empty and
  filled rosters, the card); the all-modes browser audit (every game mode
  created, drafted and played 30 days) with no errors.

## D-178: key stats first, and a shorter leaders page (2026-12-19)

- **Why.** The owner still found stat organization confusing. The player
  browser opened on the full batting line (25 columns), so on a phone the
  price and OPS+ sat off screen to the right. The league's Stats leaders tab
  printed 25 boards of 10 rows, 10,066 px tall on a phone.
- **What.**
  - **Browser:** two new default views, Hitting: key stats and Pitching: key
    stats (docs/DRAFT.md). The old Batting and Pitching views stay, labeled
    "Full line".
  - **Leaders:** a Show control (Everything, Hitting, Pitching) and a Rows
    control (Top 5, the default, or Top 10). Most valuable always shows. With
    the defaults the phone page is 6,268 px; Hitting alone is about half that.
- **Checked.** Typecheck and tests; screenshots of the browser and the leaders
  page at 390 and 1280 px after a month of a Sim vs CPU season, with no page
  errors.

## D-179: the playoffs play a game, a round or the rest, and every game can be watched (2026-12-19)

- **Why.** The owner: "playoffs sim features make no sense, why can't I watch
  playoff games or sim one round at a time?" The season screen offered only
  "Play a day" and "Play the playoffs"; "Watch my next game" was hidden once
  the playoffs began, and the bracket was a static list of series scores.
- **What.** See docs/SEASON.md, "The playoffs".
  - Controls: Watch the next game, Play a day, Play the round
    (`simPostRound`), Play the rest.
  - Bracket: every round from day one, win pips, the series status, every
    game's score (tap for the box score), and a "Watch game N: X at Y" button
    on each live series.
  - Live screen: the round, game number and series count; "Watch the next
    playoff game" when a game ends (and "Watch the next game" in the season),
    without going back to the season screen.
- **Checked.** league.test.ts plays a day (one game per series, each with its
  play-by-play), then a round (every series in it decided), then the rest.
  Browser run at 390 and 1280 px: draft, a season, then the playoffs watched
  game to game and played by the round, with no page errors.

## D-180: the little players (2026-12-19)

- **Why.** The owner's idea: little players on the cards and in the watched
  game, a cross between Retro Bowl and backyard ball, each era with its own
  look and stars with signature touches.
- **What.** See docs/DESIGN.md, "The little players". A look model (era,
  build, the season's signature) and a pixel painter: a 24 x 32 card portrait
  and a 12 x 17 field sprite in nine poses, both drawn as SVG runs of one
  color. Shown on the player card (with a "Look" line), the roster rows, the
  batter-vs-pitcher panel and the whole live game, where the fielders,
  batter and runners are the real players and runners run the bases.
- **Cartoons, not likenesses.** No photos, no real features. Each person's
  face is dealt from his id and stays the same across seasons. The one
  demographic input is the documented makeup of the leagues: dealing tones at
  random put Josh Gibson and Oscar Charleston in light tones, which
  misrepresents a segregated league, so Negro Leagues players are dealt from
  the darker half of the palette and players whose careers began in the
  segregated majors from the lighter half; integrated-era players are dealt
  from all of it. An editor for a player's look is a natural next step if
  people want to correct a cartoon.
- **Runners.** The engine logs the base state as a bitmask and who scored,
  not who is where. `basesBefore` follows runners by id; where the log can't
  say who was put out, it takes the trailing runner (the lead runner on a
  caught stealing). In the test league's playoff games the rebuilt bases
  match the logged mask on every play, with at most 2% of runners unknown.
- **Checked.** avatar.test.ts (era dress, signatures, one face per person,
  the tone rule over 200 players each, every sprite and pose inside its
  grid); league.test.ts (the runner rebuild against real play-by-play);
  screenshots of the gallery across 19 seasons from 1875 to 2022, the card,
  the roster, the matchup and the live field at 390 and 1280 px.



## D-181: Who's playing comes first, and the invite opens itself

- **Why.** The owner: "The league set up is still a confusing flow. Adding
  other players needs to be easier and more prominent." Friends were a
  small "Someone else is here" link and an Invite button in the header; an
  online league took a separate trip to the invite sheet after creating it.
- **What.** Step 2 of a new league is "Who's playing": Just me, Me and
  friends online (marked best with friends), or Pass this device, as three
  large cards. Online shows what happens next and how many seats friends
  get; the create button says "Create league and invite friends", and the
  invite sheet opens over the club builder by itself, signing in first if
  need be and then putting the league online. The draft room's small Invite
  button became a yellow "Playing with friends?" banner while there are
  clubs a friend could take (open seats online; CPU clubs before the league
  is online). The invite sheet now sets its own ink color (it had taken the
  header's light text, fading its title).
- **Checked.** A browser run at 390 and 1280 px: the three cards, a second
  person on this device, online create into the sign-in sheet, the draft
  banner; no page errors. Typecheck and every test.


## D-182: Fewer pages, same reach

- **Why.** The owner: "Remove pages/features/etc that have been made useless
  and redundant by new features."
- **What.**
  - About and data is now Help's "Data and sim" tab (old #about links land
    there); the main menu loses an item. The Retrosheet notice stays on
    every page's footer and in that tab.
  - The old How to play page (`HowTo`, unreachable since the Help hub) is
    deleted; #howto opens Help.
  - In a league with a club you build, the Parks tab is gone: the club
    builder has the full park editor (D-173), and the park library stays on
    the main menu. Leagues where you run a real club keep Parks.
  - The Club builder tab shows until Opening Day; after that it's the
    button on My club. The season nav is two tabs shorter.
  - The draft room's small Invite button gave way to the D-181 banner.
- **Kept on purpose.** The Trophy room (yours across every league; the
  record book is one league's), Player cards (browse every season without a
  league), and My leagues inside a league (the way back out).
- **Next.** docs/IDEAS.md has a new list from what the best sports games
  and sims do for a living world.


## D-183: Rivalries from the map, the divisions, the results and the people

- **Why.** The owner: "a more in-depth rivalry thing shaped by divisions and
  real results and geography (or just user preference)". Rivals are why a
  long season feels like a world, in every sports game people love.
- **What.**
  - A heat for every pair of clubs from distance (same town 34, fading over
    about 300 miles, same state +6), the same division (+14), close games
    and walk-offs, one club owning the other, races near the top, playoff
    series (more for the distance and the final), and a manager's pick (+35).
    Old seasons count 0.75x per season. Full table in docs/SEASON.md.
  - Tiers Simmering, Heated, Bad blood, Blood feud; names from the towns,
    October or the nicknames; managers can rename.
  - My club: the club's rivals with heat, all-time and season records,
    close games, playoff meetings, why; pick up to 3 rivals, drop a pick,
    name a rivalry, or "Only my picks".
  - The League page: the hottest rivalries and a pixel map of the U.S. (from
    Census places) with every club at its town and rivalries drawn between.
  - Divisions by geography, a new setting `basics.divisionsBy` (default
    "geography"): set at Opening Day, previewed before it. Older leagues
    keep club order.
  - The commissioner can give CPU clubs real home towns, near the people's
    clubs or across the country, renamed for the town if wanted.
  - Tags on rivalry games (scoreboard, scores, live game banner), a
    Rivalries section in the paper, and up to 25% more fans at rivalry
    games (by the heat at Opening Day).
  - The archive keeps each season's head to head, playoff meetings and
    divisions, so rivalries carry across seasons.
- **No game effect.** Heat never changes a plate appearance: rivalries are
  for the world, the crowds and the stories. The engine is untouched.
- **Checked.** rivals.test.ts (distance, divisions by map and quadrants,
  walk-offs, head to head, names, heat from results and cooling, picks and
  "mine", CPU towns); a browser run at 390 and 1280 px through towns,
  a full season, My club, the League page and the paper, with no page
  errors.
- **Next.** An unbalanced schedule (more games inside a division) as a
  league option, which needs the season package's scheduler.


## D-184: Scouts with opinions

- **Why.** The owner: "Scouts with opinions: a one-line take on each player,
  and sometimes the scout is wrong." Every great sports game has a voice in
  the front office; a take you can't fully trust is a reason to look at the
  numbers yourself.
- **What.** Six made-up scouts, each with a track record (right 78% to 90%
  of the time) and the tools they love. Every card gets one line from one
  of them, chosen by the league seed, the player and the year, so a take
  is the same every time in a league and differs between leagues. The take
  reads the 0-100 attributes (bat, starter or reliever) into a few phrases
  and a verdict. A wrong take misreads one trait and calls the verdict a
  tier off.
- **Shown.** On the player card and the player-season page. Once the season
  has said enough (250 PA, 60 IP, or the season is over) the season page
  shows "Called it" or what the scout missed.
- **No game effect.** Takes never change a rating, a price or a game.
- **Checked.** scouts.test.ts (a line from the best and worst tools with a
  verdict, the same take in one league and different ones across leagues,
  misses at about each scout's rate, and waiting for enough of a season).

## D-185: Rookie moments

- **Why.** The owner: "a call-up card with fanfare, and his first hit kept
  in the trophy room."
- **What.** A rookie is a real card in his debut season, or a generated
  dynasty player 26 or younger who has never played a season in the
  league. For the people's clubs only, each sim day looks for a rookie's
  first hit, first home run, first win and first strikeout and keeps the
  moment in the save (`moments`) and the paper (milestone news). Calling a
  player up from the reserve in a dynasty shows a call-up card (the little
  player in the club's uniform, age, overall and ceiling, the scout's take)
  and records a "Called up" moment.
- **Trophy room.** A "Rookie moments" shelf; the moments are collected
  automatically on the Season page, with a toast.
- **No game effect.**
- **Checked.** rookies.test.ts (who is a rookie, a first hit and homer found
  once, CPU clubs skipped, a call-up recorded once).

## D-186: The almanac and "on this date in your league"

- **Why.** The owner: "An almanac of every past season, and an 'on this date
  in your league' line." A league with a past people can browse, and that
  talks back on today's date, feels like a world.
- **What.**
  - Each archived season now keeps a day-by-day log (`SeasonRecord.days`):
    the season's feats (no-hitters, three-homer games, 14-strikeout days,
    rookies' firsts), kept as they happen in `save.notes`, and the best game
    of every day (walk-offs, marathons, 1-0 duels, routs and slugfests rated
    by `gameStory`), plus the final's games and October's walk-offs and
    marathons. About 300 short lines a season.
  - The Almanac tab in Stats: a page per season with the champion and the
    final, the league's environment, the final table by division, October's
    bracket, the awards, the rivalry of the year (from head to head), the
    top three of every leader list, the year in moments and every day's log.
    The record book's "Season by season" list is gone; its button opens the
    almanac.
  - "On this date": the same day of the schedule in a past season, a feat
    when there is one, else that day's best game, picked by the league seed
    so every device shows the same line. On the Season page (Opening Day
    before the season) and in the paper's wire.
- **Older saves.** Seasons archived before this have no day log; the almanac
  says so and still shows everything else.
- **Checked.** almanac.test.ts (game ratings, the day log, on this date); a
  browser run at 390 px through a full season, the almanac, season 2's
  Opening Day and a week, with the line on the Season page and in the paper,
  and no page errors.

## D-187: Trade logic you can't fleece

- **Why.** The owner: "Trade logic you can't fleece: CPU clubs refuse
  lopsided deals and say why." D-156 valued a player by price times form,
  which a person could game with quantity for quality, cash, or a deal that
  empties a key position.
- **What (`cpuView` in `apps/web/src/game/moves.ts`).**
  - Worth: price over the league minimum, times form (D-156), times age in a
    dynasty (24 and under 1.15, to 34 and over 0.78), made convex
    (20 x (x/20)^1.2), so two $5M players don't buy a $10M one and
    minimum-salary filler is worth nothing.
  - Depth: players coming in beyond the number going out count half.
  - Holes: sending away the regular at catcher, shortstop or center field
    with nobody coming back who can play there costs 25% of that player
    again; a rotation arm with no starter coming back, 15%.
  - The face of the franchise (the club's best player by worth) takes a
    12% overpay. In the race (within 4 games of the last playoff spot, after
    a third of the schedule) a club asks 5% more to sell; 10 back, 5% less.
  - Cash counts at 75 cents on the dollar ("What would they give?" works the
    cash out with that).
  - Two accepted deals with the same club in 30 game days: the next one
    waits, whatever the value.
  - The skill premium stays: none, 4%, 8%.
- **Say why.** A refusal names the value gap and the two main reasons, and
  the trade screen lists every reason as the offer is built.
- **Checked.** moves.test.ts: two for one counts the second as depth and
  says so, exactly one face of the franchise, a hole at a key spot is named,
  cash counts 75%, the third deal in a month is refused; the D-156 tests (a
  fair deal accepted, a lopsided one declined, find a deal) still pass.

## D-188: Moving clubs and adding new ones between seasons

- **Why.** The owner: "Moving clubs and adding new ones: relocation and
  expansion drafts between seasons (NBA 2K's MyLeague)."
- **When.** The build phase after at least one season (the offseason); never
  in a real league-season, whose clubs are history (`offseason()` in
  `apps/web/src/game/expand.ts`). An "Offseason" card on the League page.
- **Relocation.** A person moves their own club; the commissioner also moves
  CPU clubs. Pick any U.S. town or a made-up place; the club can take the
  town's name and keep its nickname. Game-time weather follows the town (it
  comes from the home), rivalries by distance and geographic divisions
  follow the map, the park stays (change it in the club builder). The club
  keeps its id and so its history, and remembers `formerly` (old name and
  town, through which season); the archive's standings already keep each
  season's names. A news item says it.
- **Expansion.** The commissioner plans 1 to 4 new clubs (32 at most), the
  picks each makes (6, 9 or 12) and how many players every club protects
  (12, 15 or 18). People set their own protected lists; CPU clubs protect
  their priciest. The draft runs in snake order: each new club takes the
  priciest unprotected player who fits its roster spots and leaves the
  minimum salary for every open spot under the cap, and never a second card
  of the same person. Each existing club loses at most ceil(new clubs x picks /
  clubs). Then the CPU fills every CPU club's holes (new and old, as any
  offseason), and people fill theirs in the draft room. `basics.teams`
  follows the club count; the expansion log keeps every pick.
- **Online.** Each person's roster lives on their device, so online the new
  clubs draft from CPU clubs only; relocations of a person's club travel with
  that person's copy (`formerly` joins the fields a club's owner carries),
  and a copy with more clubs counts as further along when copies meet.
- **Checked.** expand.test.ts: a move with a new name, the old one kept, a
  taken name refused; a 2-club expansion of a 6-club league with 6 picks
  each: no protected player taken, no club over the loss limit, every CPU
  club legal, the person's protected players kept, the 8-club season plays,
  and the merge keeps the expanded copy. A browser run at 390 px: a season,
  a move to Boise, a 2-club expansion of 12 (24 picks), the news, and a week
  of the 14-club season with no page errors.

## D-189: Public leagues and the league clock server

**Context.** Public leagues anyone can join, the way WhatIfSports runs them,
need two things: a place to find them, and a league that keeps playing on its
calendar while nobody has it open (D-118 played due days only on a member's
device).

**Decision.**
- **The lobby.** A league whose Who can join is Public lists itself on the
  Join page while it is building its rosters and has a club without a
  manager: name, format (Standard, Dynasty, Real Season and so on),
  commissioner, open clubs, games, cap and pace, filterable by format. "Take a
  club" looks the league up by its code and joins as any invite does
  (`join_league`). The list comes from a new security-definer function,
  `public_leagues()` in `supabase/schema.sql`, which returns those summary
  fields and the invite code of public leagues only (60 most recent), to
  visitors and players alike; no save is exposed. The commissioner lists or
  unlists an online league from the invite sheet ("List it in the public
  lobby", visibility public or link). If the database lacks the function the
  lobby hides itself.
- **The clock server.** `apps/web/scripts/run-clock.ts`, run every half hour
  by `.github/workflows/clock.yml`, reads every online league on a
  scheduled calendar in season or the playoffs, and plays its due sim times
  with the game's own code (`apps/web/src/game/server.ts`: carry out ready
  moves, then a week at a time in the season, a day at a time in the
  playoffs, as a device catching up does). It loads the deployed site's own
  data files, so it prices and plays exactly what members' devices do; days
  are seeded, so whoever plays a day first, the league comes out the same.
  It writes back only if the version hasn't moved (else it reads again), and
  stores the box scores in `boxes`. It needs the Supabase service-role key as
  the repository secret `SUPABASE_SERVICE_ROLE_KEY` (never in the code);
  without it, it logs that it is off and does nothing, and devices keep
  catching up as before. GitHub may start a scheduled run some minutes late,
  so a game day can land up to about 40 minutes after its sim time when
  nobody is online.
- **Trust.** The league's rules still run in each member's browser, so a
  public league trusts its members as a friends' league does. Moving the
  rules themselves to the server is the step after this one.

**Why.** GitHub Actions is already where the site builds and costs nothing
for a public repository; a Supabase edge function would need the game code
bundled for Deno and the data on hand. Reusing the web game's own modules
keeps one engine and one set of rules.

**Checked.** server.test.ts: a scheduled 4-club league owes nothing before
its first sim time, plays exactly 3 game days a day later (the same games
`simulate` plays), owes nothing a minute after, and a month later has played
the season and the playoffs out. The runner loads the live data files in Node
(117,786 cards in about 2 s) and refuses to start without the key.

## D-190: A league server that stays awake, says when it isn't, and seats that can be given back

**Context.** On 2026-12-27 the live Supabase project stopped answering: its
host no longer resolves in public DNS, the sign of a free project paused
after a week without database use. Sign-in then failed with a bare "Failed to
fetch". Separately, nobody could give a club back to the CPU on screen, which
a public league with strangers needs (someone takes a seat and goes quiet).

**Decision.**
- **Keep awake.** The league clock workflow (D-189) now starts with one tiny
  public query (the invite lookup `peek_league`, with the site's public key)
  every run, which counts as database use. It needs no secret, so it works
  even while the clock itself is off, and it warns in the run log, without
  failing, when the server doesn't answer. Restoring a paused project is a
  button in the Supabase dashboard (docs/ONLINE.md); only the owner can.
- **Say it plainly.** The game's Supabase client uses a fetch that turns a
  network failure into "The league server isn't answering right now. Leagues
  on this device keep working, and online leagues catch up when it's back."
  Every sign-in form checks the server's health once a minute at most and
  shows that note up front.
- **Seats.** Before Opening Day a manager can give their club back, and the
  commissioner can open a friend's seat (the commissioner keeps one club).
  The club becomes an open seat with its roster as a starting point, and
  shows up again in the lobby. Who holds each seat is now a record with a
  time (`LeagueSave.seats`); when two copies meet, the latest seat change
  wins, so a freed seat stays free even if the old manager's device saves
  later, and a new manager's claim sticks from either side. Leagues without
  the record merge as before.

**Checked.** online.test.ts: a freed seat survives the old manager's stale
copy from both sides, a new claim sticks from both sides, only the manager or
the commissioner can free a seat, and not after Opening Day (9 tests). A
browser run with every request to the project failing at the network shows
the note on the sign-in form and hides the lobby, with no page errors. The
seat buttons need a signed-in online league, which the paused server didn't
allow testing in a browser this time.


## D-191: A league you can hand to friends: nobody's work is lost, and nobody is left guessing

**Context.** The first full rehearsal of an online league with several people
(four browsers against a local Supabase: phones and a computer, from invite
link to season 2) turned up faults that would have ruined a friends' league:

- Since D-190 a club with a seat record was always merged from *this device's*
  copy, so friends' roster changes never showed on other devices and the next
  save could put the old roster back.
- Every change sent the whole save to everyone watching (up to 0.9 MB late in
  a season), who then fetched it again.
- Fair trades between friends were almost never legal: 1 of 853 one-for-one
  swaps of players within $3M of each other. Clubs are built right up to the
  cap, the draft-day playing-time minimums still applied in full, a shortfall
  a club already had counted as new, and nobody shuffled to make room.
- Nobody was told about a trade offer or a message, a friend's own club wasn't
  first on their screens, an invite link opened on a form instead of the
  league, and "Delete" on an online league only hid it on one device while a
  gone friend's club stayed taken.

**Decision.**
- **Merge by what each device changed.** Each device notes what it changed and
  hasn't sent (`editsOf`), kept in the browser until the server has it.
  When copies meet (`mergeLeague`, `reconcile`), everything comes from the
  server except those changes; the copy further along the schedule is the
  base. Another person's club is always theirs. Rosters don't cross Opening
  Day or a new season; in season a roster changes only through the moves log,
  while its order (lineup, rotation) stays its manager's. When two people
  take one open seat at once, the one the server heard first keeps it.
- **Small live messages.** A change tells the others only its version number
  (364 bytes measured); they fetch the league once, and look again every half
  minute, on waking and on reconnecting. A sign in the header says live,
  sending, waiting for a connection, or no longer in the league. Playing days
  always starts from the server's latest copy, or not at all.
- **Trades that fit.** Once the season is on, the real PA and IP minimums ease
  to 90%; a trade is refused only for a problem it opens or makes worse; a
  newcomer's spot is found by moving someone who can play elsewhere; and the
  cash that fits both clubs under the cap is worked out for you (the club
  sending the pricier player keeps paying part of his salary, at most a tenth
  of the cap). The same test: 776 of 876 legal (88.6%); most of the rest leave
  nobody to play a position. Offers nobody answers end at the deadline.
- **Tell people.** Offers, trades to approve and new messages show in the
  header, on the tabs, on the Season page and in the page title; what a newer
  copy brings (an offer, an answer, a trade gone through, Opening Day, new
  results) is said in a line on screen.
- **The friend's side.** An invite link leads with the league: pick a club,
  one short form, one button. Your own club comes first everywhere; the draft
  room says what to do next. A friend can take over a CPU club in mid-season,
  give one back, leave a league, or be made its commissioner. The commissioner
  can delete a league for everybody. Renaming is the commissioner's. A save
  code of an online league arrives as an offline copy of your own.
- **Watch any game.** The device (or clock) that plays a day stores each
  people's game and playoff game whole, about 3 KB gzipped, in a ring of rows
  that is reused (at least 72 a league, twelve game days), so everyone can
  watch the recent games. Box scores go up only once the server has the days.
- **Rookie draft.** "Scout makes my picks" covers only that person's club, for
  the rest of that draft, and the commissioner can let an absent friend's
  scout make the pick on the clock.
- **Own things stay own.** The trophy room and backups have one row per
  account. The lobby function (D-189) used a reserved word, so it never loaded;
  its column is `real_mode` now.

**The clock, corrected.** D-189 says the clock runs every half hour. GitHub
starts scheduled jobs when it has room: on this repository about every 4 to
12 hours. That is enough to keep the project awake, but a league that should
move while nobody looks can be that late; it still catches up the moment any
member opens it.

**Checked.** With four people on a local Supabase: sign up and take a club
from a link before and during the season; three people drafting, changing
lineups and playing days at once; one offline for two days with changes
waiting; an app closed right after a change; a trade offered, accepted,
reviewed and settled; chat; leaving; handing over the league; 972 games,
playoffs, awards and season 2. After each step every device's copy equalled
the server's (rosters, depth charts, results, moves, news). Changes reached
the others in about 2 seconds. New tests cover the merge, seats, trades,
alerts, replays, save-code copies and rookie picks.

## D-192: The link looks like the game, and the database file is tested

**Context.** The owner will text the link to friends. It showed up as a bare
address: no picture, no icon in the browser tab or on a phone's home screen.
And `supabase/schema.sql`, which guards everybody's leagues, was only ever
checked by hand, which is how the lobby function could be broken since D-189
without anybody noticing.

**Decision.**
- **A picture for the link** (`apps/web/public/share.png`, 1200 x 630): the
  title screen's night park with seven little players from 1884 to 2025,
  drawn by the game's own sprite code (`design/share/build.ts`). None is a
  real person. Open Graph tags in `index.html`, without `og:url`, because
  some apps would follow that address and drop the invite code.
- **An icon:** a pixel pennant with a P, for the tab, the home screen and
  Android's app list (`manifest.webmanifest`). The display mode is
  `minimal-ui`, so an older iPhone keeps opening it in Safari, where the
  leagues saved without an account are.
- **The database file runs in the test suite** (`apps/web/test/schema.test.ts`):
  on an in-process Postgres (PGlite) with Supabase's roles stubbed, twice in
  a row, then every rule in docs/ONLINE.md from both sides: visitors,
  strangers, members, the commissioner.

**Checked.** 13 tests, 2 seconds. Breaking the file on purpose in 13 ways
(the reserved word, each access rule opened up, the rate limit raised, row
security off on a table) fails the suite every time.

## D-193: Opening Day waits for nobody, and a bad moment never loses a league

**Context.** Rehearsing a league with friends turned up the ordinary ways it
goes wrong. One friend never finishes a roster and everybody waits. Two
friends tap the same club at the same second. Somebody's seat is opened and
their screen just changes. And the site itself had no net: a page that failed
to draw left a blank screen, a tab left open across an update kept running the
old code, and a signal that dropped for a second while the game opened
switched online play off until a reload.

**Decision.**
- **A missing friend doesn't hold up the season.** Once the commissioner is
  done, the "Next" card says who isn't and offers "Remind them" (the phone's
  share sheet, or a message with the link copied), "Start without them" and
  "Reopen my draft". Starting fills the open spots of every unfinished club in
  its own style (`finishClub`, `readyClubs` in `game/league.ts`). If the rules
  still refuse the roster it lets go of as few players as possible: over the
  cap, the one player whose leaving makes enough room and whom the club misses
  least. The paper says who came and who went, and that manager's phone opens
  on "Play ball!" with the same news.
- **You hear what happened to your club.** A seat opened, taken, given back or
  handed to a new commissioner is said in a sentence (`seatNews` in
  `game/inbox.ts`), and somebody without a club sees a bar that leads to the
  open ones.
- **The same club at the same second:** the server's first writer has it. The
  other hears who got there first and picks again from what is open.
- **A page that breaks** shows "Error on the play" with Reload and Main menu,
  and the header keeps working (`ui/Safety.tsx`). Leagues are saved as they
  go, so nothing is lost.
- **A tab left open across an update** (`game/version.ts`): the page compares
  its own script's name with the site's when it comes back to the front. Back
  after 10 minutes or more, on a page with nothing half done and nothing
  unsent, it loads the new version by itself; otherwise a note offers it. A
  league saved by a newer version shows the same note.
- **An old copy of the page** whose script is gone after an update fetches the
  new page once, invite code kept, and says what to do if that doesn't help
  (a small inline script in `index.html`, since the game itself can't run).
- **A dropped signal while opening:** the league server's library is asked for
  again, after 2 seconds and then less often.
- **Phones that did the same thing don't write twice.** When three phones play
  the same due day, the two that arrive late find their copy says the same as
  the server's and leave it alone (`sameLeague` in `online/merge.ts`).
- **Older phones:** the build writes `light-dark()` out for them, but it can't
  do that for `color-mix()`, so tints are plain `rgba()`; `dvh` and
  `overflow: clip` have fallbacks.
- **Deploys and checks reuse the built dataset** when neither the ETL's code
  nor its locked sources changed (`actions/cache`); the nightly run still
  builds it from the sources.

**Checked.** On a local copy of the league server with six people: seats
opened and taken back, a season started without three of them, three phones
opened at once owing three days (played once, copies equal). 18 kinds of
unfinished roster all became legal with 0 to 6 players let go. An old page, a
script that never comes, a slow phone, a dropped signal, a tab left open an
hour and a page broken on purpose were each tried in a browser.

## D-194: Whose turn it is, who is free, and what a move costs

**Context.** Two more rehearsals with friends, one a Dynasty league into its
second season and one a signed-in person making a league on a phone, turned up
places where the game knew something and didn't say it, and places where a
move could go wrong once two phones were involved.

- A waiver claim could not be won while days were being played: the coach
  filled the empty spot before the claim cleared.
- That same fill could sign back the player the club had just put on waivers.
  When somebody else's claim then won, he was on two clubs.
- Two friends could sign the same free agent at the same moment, and both
  kept him after their copies met.
- A phone that last looked at the league in one season brought that season's
  moves into the next, and made them again: a release or a trade from last
  year, carried out on this year's rosters and sent to everybody.
- The page called an add and drop "one move", but the weekly limit counted
  two, and nobody heard about the limit until a tap was refused.
- Nobody was told when their pick came up in the rookie draft.
- On a phone, free agents started two screens down the Moves page and
  waivers three, and New league's buttons sat under the fold.

**Decision.**
- **One rule for who is taken** (`takenProblem` and `offLimits` in
  `game/moves.ts`): your own roster and reserve, other clubs when players
  belong to one, retired players, prospects during the rookie draft, and
  anybody on waivers. It is asked when the button is drawn, when the move is
  made and again when the move is carried out.
- **A swap is one move.** A signing or a claim can name who makes way; both
  halves happen or neither does, on one phone or after copies meet. The
  weekly limit counts a signing or a won claim once, a plain release once,
  and a failed move not at all.
- **Claims work while days are being played.** The coach's stopgap steps
  aside for the claimed player, free of charge and off the limit. A claim can
  be taken back, and only its club sees it until it's settled.
- **The copy further along decides.** A signing or claim that the server's
  copy hasn't carried out is decided there, so the first one it heard has the
  player. The other manager keeps whoever they'd have dropped, and is told.
- **What was done in a season stays in it.** The moves log is cleared when a
  season ends, and when copies from two seasons meet, the later one's moves,
  settings and calendar stand as they are.
- **Costs before the tap.** Moves is three tabs (free agents, trade, log)
  with cap room, open spots and moves left on top. Picking who makes way
  shows dead money, waivers and the payroll after. The log and the paper give
  a swap one line.
- **Whose pick it is:** a badge on Roster, a line in the inbox and the card
  at the top of the draft room, and everybody else sees who they're waiting
  for and when their own pick comes.
- **New league on a phone:** the Next and Create buttons stay in reach, each
  step opens at its top, and "play with friends" comes first for somebody
  who's signed in.
- **Save version 8.** The shape didn't change, but the rules for carrying out
  moves did, and every device in a league has to carry them out the same way.
  A page from before the update reloads itself first (D-193).

**Checked.** Tests for claims, the weekly limit, two friends after the same
player, claims from two devices, a phone from last season (which failed on the
old code) and the rookie draft's notices. On a local league server with three phones: a player released, claimed by two clubs, one
claim taken back and put in again, a day played, the claim settled by record,
the loser told why, and the copies equal at every step. A swap on a phone in a
Standard league and the same page on a desktop.

**Known limit.** A signing into a spot that was already open can still lose to
a day played on another phone at that moment ("That spot was filled
meanwhile"). The manager is told, and nothing else changes.

## D-195: What you missed

**Context.** A league with friends plays three game days a day whether or not
you're looking. Coming back meant working out from the standings, the scores
and the wire what happened to your club.

**Decision.** The Season page opens with a card, "Since your last look": your
record over the stretch, where that leaves you and where you stood before,
each score (tap one for the box), the star of the stretch, how your friends
did, and what happened to your club: trades, claims, injuries, milestones.
Days you play by hand get the same card for the stretch just played. "Got it"
puts it away. Each device remembers for itself how far it has shown you
(`game/since.ts`), so nothing new is stored in the league. A league a device
has never seen starts from now, not from Opening Day.

Ties are said the way a paper says them ("tied for 2nd"), the place goes by
winning percentage, and claims you took back aren't news.

**Checked.** Three tests, and in a browser after days played by friends and
by hand, on a phone and a desktop.

## D-196: Back, invites, a league that's gone, and a map on Opening Day

**Context.** More of a friends' league played through on a local server, with
phones. On an invite link, tapping Menu led straight back to the invite, so an
invited friend could never see the main menu. An invite looked at and left for
later pulled its owner back to it at every visit, and a dead one did so once
more. The Back button with a player's card open left the page instead of
closing the card. A friend whose league was deleted saw a small "Not in this
league" by a green light, on a page that still welcomed them to it. And no
CPU club had a home town unless the commissioner found a button before the
season, so most leagues had no map, no neighbors and no geographic divisions.

**Decision.**
- **Back closes what's on top** (a card, a dialog, a ceremony) and stays on
  the page. The first thing opened on a page adds one step to the browser's
  history and the page keeps it: the next thing opened uses it, going to
  another page takes its place, and Back with nothing open passes over it.
  Taking the step out when something closes was tried first and thrown away:
  browsers do that a moment later, and "Play ball" was pulled back to the
  draft room.
- **An invite waits on the main menu** ("Join ...: your invite is waiting").
  Only signing in on the spot goes straight to it. Leaving the invite takes
  its code out of the address; joining, a dead code, or asking for another
  code forgets it.
- **A league that's gone says so,** and what to do: keep playing on your own
  from where the season stands, or take it off the device; for somebody who
  left on another device, join again. A copy of a league you run a club in is
  your club against the CPU; other people's clubs are no longer yours to run
  by accident.
- **CPU clubs move into real cities on Opening Day** by themselves, near the
  people's clubs, and keep their names. The start dialog says so. The list is
  the 670 places of 60,000 people or more (20 KB), and a season never waits
  more than six seconds for it.
- **The Season page on a phone** starts with your club: the latest day's
  scores two to a row with your game first, then the wire, then rivalries
  (7,200 pixels tall before, 5,300 after). The pennant race chart's scale
  covers every club's high and low, not only where they stand today; lines
  used to run off the top.
- **The club builder ends somewhere:** the last step leads on to the draft
  room (or back to the club, in season), and on phones messages show at the
  top of pages that keep their Next button at the bottom.

**Checked.** Tests for the Back button (with a browser's delay in going back),
for the copy of a league and for the towns. In a browser on a local server:
a public league listed, found in the lobby and joined; the club builder from
end to end; the season started without a friend who wasn't done; a friend
joining mid-season; the season and the playoffs played out with two others
watching, to the title and season 2; a league deleted under a friend, who
carried on alone with the box scores.

## D-197: An average season to play in, pitchers priced at their best job, and earned runs by the book

**Context.** Stat lines in our leagues didn't look like baseball. Over eight
CPU-built Standard seasons the strikeout leader averaged 416 (best 456; the
real leaders since 1947 average 253 and top out at 383), the home-run leader
80 (best 101) and the hitter who struck out most 277. The engine wasn't the
reason. "All-time neutral" was in fact the 2019 American League, from the
year with the most home runs (6,776) and the most strikeouts (42,823) the
majors have ever had, and every player in history was carried into it.

Looking at why some pitchers were bargains turned up two holes in the price
list. A good starter with a short season (Christy Mathewson in 1916, 74
innings) was priced as a starter who misses most of his turns, $0.5M, while
clubs used him as a full-time reliever: a bullpen of such arms allowed 3.69
runs per nine innings for about $1.3M each. And starters who walk nobody were
cheap by about a quarter of a win: their results were priced right, but the
hook counts batters, so a pitcher who keeps men off base gets more outs than
his card's outs per start says.

**Decision.**
- **New leagues play in the all-time average season**: every AL and NL season
  from 1947 to 2025, each counted once (158 of them): 4.37 runs a game for
  each club, a .257 average, strikeouts in 15.7% of plate appearances and home
  runs in 2.4%. It starts in 1947, when the majors began to integrate; older
  players and the Negro Leagues are translated into it as before (D-098). The
  numbers are kept in the code (`packages/draft/src/average.ts`) so every
  device plays the same season, and a test works them out again from the data.
  "Today's game" (the 2019 AL) and any real season are still one tap away.
- **A pitcher is priced at the better of his two jobs** (price list 2,
  `economy.scale` "value"): as a starter, for the outs a start really gets him
  (from his outs per start and how many batters he lets on, fitted on 1,388
  drafted starters' seasons), or as a full-time reliever. The average starter
  costs what he did before. The card carries both values, and auto-fill and
  the CPU depth charts use the one for the job.
- **Earned runs by rule 9.16.** The engine charged every run as earned unless
  its runner had reached, or scored, on an error. It now also rebuilds the
  inning without its errors: after the outs that should have ended it, nothing
  is earned, and a reliever is judged from when he came in. A walk-off
  counts only the runs it takes to win, unless it's a home run.
- **Leagues already made don't change.** They keep their world, their price
  list and every price. Only earned runs are counted the new way, from the
  next game on. "New league like this one" from an older league gets the new
  world and prices.
- Save version 9: a page from before this can't play a league that uses it.

**Measured.** Leaders, average of eight Standard seasons, next to the real
leaders of the AL and NL since 1947:

| | 2019 world, old prices | Average world, new prices | Real leaders |
|---|---:|---:|---:|
| Pitcher strikeouts (best) | 416 (456) | 319 (367) | 253 (383) |
| Home runs (best) | 80 (101) | 55 (69) | 45 (73) |
| Batter strikeouts (best) | 277 | 204 (211) | 159 (223) |
| Wins / ERA | | 21 / 2.38 | 22 / 2.33 |
| RBI / hits / steals | | 134 / 220 / 60 | 129 / 208 / 57 |
| Batting average | | .340 | .343 |

The leader of a league of all-time greats should beat a real one, and now
does by a believable margin. Runs scored still run high (156, best 177;
real leaders average 123 and the record since 1901 is 177), because great
hitters bat behind great hitters.

- Balance: in the tournament all 19 styles are inside .470 to .530, spread
  .051 (2019 world: .083 and Power Bats out at .556). In the season sim, 24
  leagues, styles spread 3.0 wins RMS (3.1 on the old prices in the same
  world), of which about 1.3 to 1.6 is noise. A pitcher's priced wins now
  predict the wins he adds better (slope .64 to .75, r .70 to .78), and the
  leftover by walk rate went from +.28 / -.05 / -.23 wins to +.11 / 0 / -.10.
- Validation, 12 real seasons: pitcher ERA is off by .450 on average (was
  .556), inside its target for the first time; nothing got worse by more than
  its tolerance. Still outside: team runs (41.5 / 37.0 against 30), strikeouts
  in 1894, home field.
- Four saved leagues priced and played for 12 days on the code before and
  after gave the same prices, payrolls and scores; only earned runs moved
  (736 to 720 of 770 runs in one of them).

A price list that cost starters about 6% more was tried first and thrown
away: it put three styles outside the tournament's band.

Two small things in the same batch: after a long stretch played at once, the
"Star of the stretch" was picked from the last seven games without saying so
(it now says "Star of the last week"), and switches with two or three choices
no longer fold into a column next to a heading on a phone.

## D-198: Tapping a pitcher's spot lists pitchers, and a roster that falls short says how to mend it

Tapping SP1, CL or RP on your roster listed only hitters who had also pitched:
582 seasons for SP1 instead of 22,467, under batting columns. The spot never
told the player list to show pitchers, so the list stayed on its default,
hitters. It had been that way since D-100, unnoticed because auto-fill picks
pitchers by its own rules. In Manager mode the switch that would have shown a
real club's pitchers was hidden as well.

- **The spot decides.** A lineup or bench spot lists hitters, a pitching spot
  lists pitchers, each with its own columns and sort. Who the list shows now
  lives apart from the table (`apps/web/src/game/browse.ts`), and a test holds
  every spot to exactly the cards that fit it. It fails on the old behavior.
- **Filters per kind of player.** "Bats left" or "OPS+ at least 140" stops
  counting while you fill a pitching spot and is still there when you come
  back. The panel hides the parts that mean nothing for that spot.
- **Two-line rows on phones.** The season, position and club sit under the
  name, so price and four stats show without scrolling sideways.
- **Faster.** With a computer slowed six times, the time from tapping a spot to
  its list went from 2.1 s to 0.84 s for SP1 and 2.2 s to 1.0 s for the closer.
- **"Your roster needs a fix" has a button.** A roster built by hand often
  comes up short of 1,200 real innings, and "Add workhorses" left a new manager
  to work out which of 13 pitchers to give up, and for whom. "Find a workhorse"
  opens the soft spot (the starter with the fewest innings) on affordable
  pitchers with the most innings, and says who would make way and what can be
  spent. The same goes for plate appearances, a payroll over the cap (the
  smallest contract that covers it, so the stars stay) and a payroll floor. A
  test signs a short roster by hand and mends it with the button alone, under
  the cap all the way.
- **Two jobs on the card.** A starter whose real innings cover less than a
  rotation spot says "Can start 39%, or relieve 100%", since D-197 prices him
  at the better of the two.

## D-199: Any league the wizard can make can be played, and the next game is on the front page

A script made hundreds of random leagues from every control in the wizard,
many of them near the ends of their ranges, and played each to a champion,
half of those into a second season. It found leagues nobody could start.

- **An odd number of clubs could freeze the game.** The schedule maker looped
  forever whenever clubs times games is odd: 5 clubs playing 81 games, 13 after
  an expansion, and 10 of the 342 real league-seasons (1891 AA and 1943 NN2
  among them). One club then has to play one game fewer, so now it does, the
  wizard says so beforehand, and standings go by winning percentage.
- **Home games come out even.** Two clubs could play all 18 of their games in
  one park. Every club now hosts half its games (exactly 81 of 162 for 2 to 30
  clubs), any two clubs take turns, and no trip or homestand is longer than
  four series (it was six).
- **A pitcher is someone who pitches.** Auto-fill counted a first baseman who
  threw an inning in a blowout as a pitcher and the roster rules didn't, so in
  the Peak League, where a club needs 13, every league had a CPU club with 12
  and nobody could mend it: the mode could not be played. Now one rule
  (`isPitcher`) goes for the lists, auto-fill, the roster rules, the staff and
  the price: a pitcher by trade, a two-way man, or a hitter who pitched 10
  innings or more at a season's pace. The 262 hitters whose price had a little
  pitching in it cost up to $0.9M less; no price went up.
- **A CPU club never holds up Opening Day.** If its roster breaks a rule it lets
  go of whoever it loses least by and signs others, by the book if its own
  style can't do it; if a narrow pool runs dry it shares players where the
  league allows that; the last club of a thin pool goes over the cap for the
  cheapest players left; and if a rule is still broken, the season starts
  anyway. Only a club too short to take the field stops it.
- **People pick before the CPU** where a player can be on one club only (Peak
  and Dynasty). The CPU clubs used to build the moment the league was made and
  had the best bargains before anyone looked. They now draft on Opening Day,
  every season, after an expansion too.
- **A league nobody could play is refused before it's made,** with the reason:
  too few players, from a count of the real pool, spot by spot, or rules no
  club can meet with that pool (one is built to see). The wizard's own warning
  goes by estimates.
- **A real league keeps its players** whatever the pool's years and leagues say:
  a 1993 league with the pool set to end in 1873 had thirteen empty clubs.
- **A made-up league with big rosters has enough people.** It made 40 players a
  club however big the roster; with 40-man rosters it ran out.
- **A one-tap fix fixes.** "29 hitters and 13 pitchers" offered a roster of 42
  when the most is 40, round and round; a pool too small for one club per
  player offered nothing.

The Season page opens with **the next game**: the opponent, the park, when it's
played, how the two clubs stand against each other, and both probable starters
(tap one for his season). The starters come from the same code that picks them
when the game is played (`probableStarters`), so the card is right unless
somebody changes a roster or a rotation first. Before the first pitch it says
Opening Day and lists what to do until then.

Small things in the same batch: an open spot tapped on a phone always opens the
player list; the invite code looks itself up at the sixth character and takes a
pasted link or the whole message; a cap the color of a player's face is drawn
darker (he looked bald); innings read 13.1 everywhere, where the player browser
and the cards had 13.3 for thirteen and a third.

## D-200: Every setting does something, and the playoffs are played like playoffs

A read through every setting, page by page and against the code that uses it,
found settings that did nothing and rules that didn't do what they said.

**Settings**

- **What never did anything is gone:** snake, auction and instant drafts, pick
  clocks, draft deadlines and lock dates, seats for people, approvals, CPU fill,
  co-managers, the all-star break, era blending, "chaos", public box scores,
  private visibility, career cards and the whole inactive-managers section.
  Each was on screen with a line on what it does, and nothing read it.
  A league's settings are rebuilt from today's list when they're copied.
- **"Platoon splits: off" is off.** The manager stopped using platoons, but the
  games still gave the batter his edge.
- **"Clubs with the same record" is used.** Ties always went by run
  difference. Now the games between the tied clubs settle them, unless the
  league says run difference, and the Season page and the paper say how.
- **Seeds go by record.** With divisions, the winner of the first one listed was
  always seed 1 and hosted, whatever its record.
- **"Drawn at random" and "All neutral" parks are enforced.** The club builder
  let anyone pick a park in both.
- **Settings follow each other** (`change()`): the pace sets the game times, the
  number of playoff clubs sets the byes and the rounds (only one bracket ever
  fits, so byes are no longer asked), fewer clubs shrinks the divisions and the
  playoffs, Dynasty brings its own. Turning any one control to either end of its
  range, on every preset, leaves nothing wrong that a one-tap fix can't mend
  (tested).
- **Each setting says what its value comes to here:** how many weeks the season
  takes, what a regular and a star cost, who plays in which round. The old
  season lengths were written by hand and too short; now they're worked out
  from the schedule (162 games at 3 a day: 57 days, not 54).
- **A setting that means nothing for this league isn't shown.** Manager leagues,
  where every club is a real one, no longer ask about the cap, the pool or parks.
- **A real league keeps what its people chose.** Real Season and Manager leagues
  put back that season's games, DH and playoffs when the league was made, so
  changes on the review step were lost. A drafted club starts in the park of the
  club whose place it takes, not a neutral one.

**The playoffs**

- They open after five days off, with a day off before each round and one to
  travel when a long series changes parks. The first man in a club's rotation
  who is rested starts. They used to run every day on the regular season's
  turns, so a fifth starter could open the final while the ace waited.
- Starting a man early costs something: 85% of his usual length, and half the
  full "tired" penalty for each day he's short. In season the innings budget
  pays for it; in October there is none.
- Nobody is given a day off, and what's left of a playing-time budget doesn't
  hold a regular back.

**The live game and the pages**

- The words match the play: bunts, fielder's choices, errors, pinch runners and
  replacements are named with who they came in for, the fielders shown are the
  ones playing, and a runner no longer vanishes on a pinch runner or a double
  play. The box score lists every man where he played.
- A trade shows both sides as cards; in a league that votes, managers are told
  once that there's a trade to vote on.
- Season 2 waits for everybody. It opened with everyone already "done", from
  the year before.
- A game of 11 innings or more no longer makes the Scores page wider than a
  phone: the innings after the tenth share a column.
- The pace buttons on the calendar say how long the rest of the season takes.
- The paper knows when it's October: the series lead it, game by game, and every
  club's local paper is watching, beaten or done for the year (it had last-place
  clubs "still in it" during the playoffs). The award cards say how far out of a
  playoff spot a club is, or that it missed the playoffs, where anything over
  .450 used to be "in the hunt", in last place or not.

Saves move to version 10. A season already under way keeps the rules it began
with: ties by run difference, and playoffs that have started play every day.

## D-201: Every season plays in its own scoring, and last season's news stays in last season

**The problem.** A league can be set in a real season, and a Real Season or
Manager league always is. The app had the scoring of twelve seasons, and any
other year got the nearest one: a league in the 1943 Negro National League
played in the 1950 AL (5.1 runs a game, not 6.2), and the 1884 Union Association
in the 1894 NL (7.6, not 5.8). Over the 343 big-league seasons since 1871 that
was 14% off in runs on average, 17% off in strikeouts and 48% off in home runs,
and it said nothing.

**What changed**

- **Every big league of every year has its own scoring**: the AL and NL, the
  seven major Negro Leagues, and the Federal League, Players League, Union
  Association, American Association and National Association.
  `leagueSeasons()` makes `environments.json` (155 KB, 40 KB on the wire) from
  the data build. A league's world is `rules.environmentYear` and
  `rules.environmentLeague`; the league follows the year.
- **It's picked on a chart** of runs a game since 1871, with a few famous years
  as buttons and that season's runs, average, homers, walks and strikeouts
  beside the average season's. When the season's DH rule isn't the league's, a
  button matches it.
- **Real leagues always play in their own season's scoring**, so the question
  isn't asked.
- **The DH was missed in the 2020 NL**, and with the DH off in a year that had
  it, pitchers batted like average hitters. They bat like the last pitchers who
  did.
- **The 1932 Negro Southern League can be played.** One of its clubs has no
  player on record, which refused the whole league; that club is left out.
- **Leagues already made keep the world they've really been playing in** (save
  version 11 writes down the season they got).

**Two mistakes found by playing all of them**

- **Negro Leagues errors.** Their club records count league games, and their
  errors come from every game on record, so errors a game ran from 0.6 to 10.6
  (the 1928 Eastern Colored League folded in the spring). Over the games they
  were made in they are 1.3 to 2.3, steady from year to year. Nobody kept
  fielding in 1925: those two leagues take the mean of the seasons either side.
  The data build now fails on errors that jump from one season to the next.
  Cards, prices and parks don't change.
- **Sacrifice bunts.** Opening Day's scoring (D-158) counted them as plate
  appearances and the real rates don't, so seasons full of bunts hit 1 to 1.5%
  too well. Leagues that start from now on use the right count.

**Checked by playing them.** All 343 real leagues, with their own clubs and
whole schedules, play to the end. Against the real season, by era:

| | Seasons | Runs | Average | Homers | Strikeouts | Walks |
|---|---|---|---|---|---|---|
| 1871-75 | 5 | -12.2% | +1.3% | +13.3% | +0.2% | -2.1% |
| 1876-1900 | 37 | -4.5% | +1.8% | -1.2% | +0.3% | -1.5% |
| 1901-19 | 40 | +4.4% | +1.2% | +0.2% | -0.4% | 0.0% |
| 1920-72 | 106 | +2.4% | 0.0% | -0.5% | +0.1% | -1.0% |
| 1973-2025 | 106 | +2.4% | -0.6% | -2.0% | +0.6% | -1.0% |
| Negro Leagues | 49 | -8.6% | +0.3% | -2.4% | -0.3% | +0.9% |

One simulated season's club records follow the real ones at r = 0.62 on
average.

Drafted leagues (12 Standard clubs, 54 games) were played in all 343 as well,
and none was refused or broke. Over a third of a season their runs are 5.8% off
on average, 4.9% since 1920, and more than 10% off in 57 of them.

**Known misses.** 43 leagues are more than 10% off in runs (57 before the two
fixes): 19 in the Negro Leagues, 7 before 1901, 10 from 1901 to 1919 and 7
since. Where errors were common, runs come out low with the hitting right; the
engine has no errors that only move a runner up, which is the likely reason.
Steals come from the players, not from the season a league is set in.

**Found while playing season 3 of a friends' league**

- **Last season's news came back.** The wire runs on from season to season, and
  a new season starts again at day 1, so "Since your last look", the wire and
  the paper mixed last year's strikeouts and walk-offs into this year's.
  `seasonNews()` is the one rule for what belongs to this season.
- **No signal is said right away.** An online league looks at the server before
  it plays a day. Without a signal the button spun for seven seconds; now it
  says so at once, and the sign at the top says "No signal" when nothing is
  waiting to go out ("Not sent yet" is for when something is).

## D-202: The builders save as you go, and every paper has its own name

**The problem.** The club builder held everything until "Save the club" was
pressed on its last step, and any other page threw the work away without a
word. It opens right after a league is made or joined, so a friend who picked a
town, a name and colors and then tapped "Draft" had nothing to show for it. The
park library lost edits the same way when another park was tapped. Every other
page already saved each change.

**What changed**

- **Both builders save by themselves**: two seconds after the last change, on
  the way to another step or page, and when the phone is put away. Only what
  was changed is sent, so a change made to the club on another device isn't
  written over (`apps/web/src/game/clubedit.ts`, `ui/keep.ts`).
- **Undo takes back one step at a time**, typing or dragging counting as one.
  It used to throw everything away at once.
- **A name that can't be used waits**, the rest is saved, and leaving says the
  old name stands.
- **The new-league wizard survives a reload.** Phones reload a tab that sat in
  the background; the answers are kept for the visit.
- **Local papers have their own names** (the Duluth Whistle, the Bay Ridge
  Broadside) where every club's paper was the Herald, and the wire's "on this
  date in season 1" says what happened.
- **Small ones**: the park scoreboard cuts a long name between words ("Lift
  Bridge", not "Lift Bridge Fiel"), and a manager who gives no name is Skipper,
  not Manager 1.

## D-203: Clear of the notch, the home bar and Safari's toolbar

Most friends will open the link on an iPhone, and the game is tested in Chrome's
engine. This was a read of every style and browser feature against what Safari
does, checked with an iPhone's screen edges emulated; no real iPhone was used.

- **Sheets fit the part of the screen that shows.** They were 92% of a height
  that on an iPhone includes what Safari's toolbar covers, so a long player card
  put its own close button above the top of the screen.
- **Close stays in reach** at the corner of a sheet however far it is scrolled,
  and the page behind stays where it was.
- **Bars at the bottom edge keep clear of the home bar** (the club builder's
  steps, a card's buttons, the wizard, messages), and text keeps clear of the
  notch when the phone is turned. The page has drawn under both since D-097, and
  only two bars left room.
- **Turned sideways**, the menu is one row that scrolls away. It was two rows
  that stayed, two fifths of the screen.
- **Phone habits**: a quick second tap presses again instead of zooming, fields
  keep square corners, and turning the phone doesn't enlarge the text.
- **Saves in Safari.** It clears a site's saves after a week without a visit, so
  My leagues and the FAQ say so, and the browser is asked to keep them when a
  league is made. Signed in, every league is on the account anyway.
- **Words**: a rivalry's record is told for the club that leads it ("BRF 18-16",
  not "16-18 CVD"), a card says "OPS+ down 70 points" where "OPS+ −70" read like
  a score, and "first meeting" is this season's.

## D-204: The last rehearsal, with three brand-new friends

Three people who had never seen the game (on the local server) signed up, joined
by link and by code, drafted, started a season, watched a game, chatted, traded
and played two weeks: one on a phone, one on a small phone, one on a desktop.
Everything worked. This is what still got in the way.

- **Friends are rivals from the start.** The Season page listed six feuds
  between CPU clubs, because friends had picked no home towns and nothing knew
  that two clubs were run by people. Two people's clubs now start at 24 heat
  (less with more than four people), your own rivalries come first, then your
  friends', four at a time; the paper tells them first too.
- **Everybody is on the map.** On Opening Day a person's club without a home town
  gets one like the CPU clubs do (D-196): a club named for a city gets that city.
  Whoever runs it can still pick their own that season; the page used to say
  "pick one" and the builder then refused. Crowds, the map and neighbors follow
  at once, the park's air and the division stay, so nothing about the games
  changes (`Place.late`, `townOpen()` in `apps/web/src/game/homes.ts`).
- **The live game fits a phone.** What just happened was written below the fold,
  and once the play list filled up it showed the first innings and hid the newest.
  Now the words sit right under the field, plays are listed newest first by half
  inning, the menu steps aside, and after the last out the buttons lead on
  instead of going grey.
- **Trades say who pays.** An offer with cash told the club that would pay that
  "they keep paying". It names the payer, says it counts on this season's payroll,
  and whoever answers sees what each side is worth, as the one who offered did.
- **The little players' faces (changes D-180).** Since 1947 tones were dealt at
  random, so Hank Aaron came out pale. 608 players are now written down by hand
  (`apps/web/src/game/looks.ts`), a Negro Leagues career counts wherever he is
  drawn, and everyone not written down gets a middle tone that claims nothing. A
  face is the same in every league.
- **The paper knows the season has begun.** Clubs 5 games in were still "ready
  for the opener", rivals who had never met were "0-0 against them", and twelve
  clubs shared five lines. There is a first-week voice for every persona and
  twice the lines.
- **One name for the main game.** The menu said Sim League and the next page
  Standard. On screen it is Sim League everywhere; the preset's id stays
  `standard`.
- **Small ones**: "counts as 68" beside a short season's real innings; the town
  picker keeps its button in sight; crowd numbers were amber on cream; dark
  pennants get an edge on the scoreboard; a record such as 3-4 no longer breaks
  over two lines; a 16-inning walk-off is one line on the wire, not two; a pop-up
  no longer covers the welcome.

## D-205: Two whole seasons with three friends

The three friends of D-204 played on, from week 3 through the trade deadline, a
pennant race, awards night, two Octobers and two winters. Nothing broke. What
was missing was the story of the season, and a few pages that stopped making
sense once it got long.

- **A wire that reports the day.** It printed every walk-off and little else.
  Each game now puts forward what happened in it (`apps/web/src/game/wire.ts`):
  a no-hitter, a three-homer day, a comeback, how the last run scored. The day
  adds races, streaks and round numbers, and the three best lines run, plus
  anything too big to leave out. A person's club counts for a little more.
  Replaying the friends' season gives 183 lines over 162 game days.
- **The race, worked out** (`apps/web/src/game/race.ts`). The standings mark who
  has won a division (y-), is in (x-) or is out (e-), and the leader's magic
  number is given in words ("any mix of 13 Prospectors wins and Anglers losses").
  Nothing is marked while a tie could still undo it. The front page is the
  biggest news of the last three days, or else the best race.
- **"Rivalry" has to be earned.** Every second game carried the tag. It now
  shows for a pair a manager picked, a pair at Heated or above, and two friends'
  clubs in a small league (`flagged()` in `apps/web/src/game/rivals.ts`).
- **CPU clubs have skippers** (`apps/web/src/game/skippers.ts`). "CPU · Bat
  control" won Manager of the Year. Each CPU club has a made-up skipper, worked
  out from the league's seed, never a real player's name; one who loses 60% of
  his games, or finishes alone in last, is let go over the winter.
- **A rookie once.** The same card was Rookie of the Year in both seasons. A
  player with a season behind him in this league is a veteran.
- **The trade deadline is announced**: on the calendar three weeks out, and on the
  wire the day it passes. It is always a day with games on it; "play ahead to the
  trade deadline" stopped one day too late when it fell on a day off.
- **My club in October** still shows the season, with a switch to the playoffs.
  It showed zeros to everyone who had missed them, until the next Opening Day.
- **What a signing does to playing time** is said before the swap ("He can take
  about 540 PA a season, against 610 for" the man he replaces, and whether the club
  still covers the season).
- **Phones.** Every Stats tab is in sight (four of the eight were past the edge),
  a roster row is three lines instead of five, the manager's tables fit, an
  extra-inning line score stays on its card, and a bench player's speed is a word
  instead of "+0.1".
- **Small ones**: Silver Sluggers are a list by position; friends' clubs are
  black in the race chart; "until we're in first" means first in our division; a
  club in last place on a losing streak is one story, not two; in spring the paper
  starts from the champions.
- **Four aces finished 27-48: luck, not prices.** The same 12 clubs, replayed for 56
  seasons, average 77.4 to 84.8 wins, and the club that spent $160M on pitching
  averages 79.6 (`docs/BALANCE.md`). No price changed.

## D-206: The All-Star Game

A season of 162 games had nothing in the middle of it. Now its best players meet
the night of the halfway day, and the sides settle the argument every league in
this game starts: were they better then, or now?

- **The Old-Timers against the Moderns** (`apps/web/src/game/allstar.ts`). The
  line is drawn at the middle year of the league's own regulars, moved by up to a
  tenth of them where that makes a fairer fight or finds somebody to catch. A
  league that is all of one era (a real season), or mostly made-up players, splits
  by age: the Veterans against the Kids. The series is kept from season to season.
- **Who goes.** The sides are named about a week ahead. Fans elect the nine, half
  on this season and half on the name (what he costs); the reserves and the
  pitchers go by this season alone. Twenty-one a side, twenty-six in a league of
  twenty clubs or more, and every club sends at least one. The vote so far is on
  its page from the time a tenth of the season is played, and so is who was left
  out.
- **Nothing in it counts.** No standings, no stats, no tired arms: a test plays
  the same league with and without it and every other game comes out the same.
  Sides and game come from the save and its seed, so every device and the league
  clock get the same one. People's parks take turns as host.
- **It plays like an exhibition.** The engine can now be told who goes in for whom
  and when (`TeamInput.swaps`, `packages/engine`): a starter goes two innings or
  so, everyone else one, and the reserves come in from the fifth. In 800 games over
  four leagues, 98 to 99% of those named got in (90% in a league of 24 clubs). A
  game without planned swaps plays exactly as it did.
- **The old side is a little better.** Over eight leagues of 200 games each the
  Old-Timers (or Veterans) won 948 of 1,600, 59%. They cost more, and they earn
  it. Evening it out would mean calling 1933 modern.
- **The star of a game has to have had a game.** In every box score the star was
  whoever moved the win probability most, which gave it to a man who doubled in a
  four-run first and did nothing else. It now goes by what he did (linear weights,
  runs and runs batted in, or runs kept off the board) and by how much he swung the
  game. The All-Star MVP homered in 59% of the 742 games a hitter won it, and a
  pitcher won it in 7%.
- **Where it is.** A card on the Season page with the bunting out, a page for both
  sides with their team photos, the vote and every past game, the live game with
  each man in his own club's uniform, the scoreboard, the box score, the paper's
  front page, the almanac, the trophy room, the Hall of Fame plaques and a tag on
  the player's page.
- **The setting** is `social.allStar`, on unless a league turns it off. It takes six
  clubs and 40 games (`ALL_STAR` in `packages/league`).

## D-207: Easy to read, years in full, and a Hall of Fame that means something

Half of everybody's friends have their phone in dark mode, and the game had only
been looked at closely in light.

- **Contrast, measured.** A script opened 45 views of a league under way and about
  30 along a newcomer's first hour (the invite, sign-up, the wizard, the club
  builder, the draft, a live game, awards night, the title), in dark and light, on a
  phone and a desktop, and listed every kind of text below 4.5:1 (3:1 when large). A
  dark phone had 24 kinds in the league alone: light text on amber, counts like "9/9"
  in a green that vanished, the losing side's score, a player's own row. None are
  left apart from buttons that can't be pressed. They were fixed at the source, with
  three new colors in `styles.css`: `--onamber` (ink on amber, in both modes),
  `--tint` (your own row) and `--bar` (the green that is used on the page itself,
  where the board's dark green would vanish at night).
- **Nothing tiny.** The smallest labels (8 to 10 px: the draft room's payroll strip,
  the trophy room's counts, the bracket, the card's small print, the charts) are 10 to
  12 now, and a park's wall heights can be read on a phone.
- **Years in full.** "Fred Carroll '90" is 1890 and "Noodles Hahn '99" is 1899, and
  in a game with every season since 1871 two digits say nothing. Every name carries
  its whole year, and `whole()` keeps the two on one line. What a league has already
  written in its news and its history keeps the short form.
- **The Hall of Fame takes three players a winter** (`HALL_BAR.perWinter`), the best
  careers first, each MVP or Cy Young worth the 5 WAR it takes off the bar. Left
  alone, two 12-club leagues put 29 and 31 players in over six seasons, a league where
  every club keeps its roster 61, and one of 24 clubs 47. The rest wait on the ballot,
  which says who is in line and, once a season is over, who goes in when the next one
  opens. Nobody who is in comes out. Plaques are bronze, with the player's bust in his
  club's cap; the class is on the League page and in the paper, and your own players'
  plaques hang in your trophy room.
- **Small ones**: three-word club names take two lines in the standings, not three;
  news from before Opening Day says "Spring" instead of "Day 1"; the race chart no
  longer calls a line black that dark mode draws white; "Honus Wagner 1908 (2)" in a
  box score's notes, so the count isn't read as part of the year.

## D-208: Any two real clubs, and real clubs as they really were

The title screen had nothing to play without an account and a league. Now it has
tonight's game: the 1998 Yankees at the 1927 Yankees, or any two clubs that ever
were, playing in a few seconds. Building it showed that our real clubs weren't
very real, so that was fixed for every league that has them.

**The exhibition**

- **Any two clubs, one game or a best of seven** (`apps/web/src/game/exhibition.ts`,
  `screens/Exhibition.tsx`), at the home club's park, in its season's scoring and by
  its DH rule, with only each club's own men. 3,613 club-seasons can play: all but
  one (the 1932 Columbus Turf Club, which didn't leave enough men on file). Every one
  of them was played once and none failed; seven can need a borrowed man at a spot
  nobody on file played.
- **A link is the game.** `?vs=1998NYA.1927NYA.k3f9x2` holds the clubs and the luck,
  so a friend who opens it watches the same game, play by play, with no account.
- **Fourteen dream games** (`DREAMS`) take turns as tonight's game, the same for
  everybody on a given day. Every number on their cards is checked against the data
  by a test.
- **Who's better?** plays it 500 times with other luck and counts.
- The live page is split in two (`Live` for a league, `GameView` for any game), so a
  new kind of game gets the whole show for free.

**Real clubs, in every league that has them**

- **The men who really played** (`packages/draft/src/regulars.ts`). Real clubs were
  filled by auto-fill, which picks the best bats, so a man with a hot month played
  ahead of the regular. Now the eight, the DH, the rotation, the closer and the bench
  go by who played there most. Against the real starters at 22,960 positions of 2,870
  clubs it names the same man 93% of the time, and a man within 15% of his starts
  95%.
- **In the order they really batted** (`etl/prime_etl/lineups.py`, `Card.spot`, order
  style "As they batted"). Retrosheet's line-ups were already in the files we
  download; nobody had read them. A club's most-used bats share out its order the way
  that fits the most of their starts, because going man by man put both Griffey and
  Concepcion second for the 1975 Reds. A man's starts are in the exact spot 57% of the
  time and within one 83%, against 28% and 63% when the order went by trips to the
  plate; no fixed order could do better than 62% and 84%. Before 1898, and in the 40%
  of Negro Leagues league games without a full line-up, the men who came up most often
  bat first.
- **Under the man who managed them.** All 3,105 big-league clubs have theirs, and 231
  of 509 in the Negro Leagues. A CPU-run club keeps him until he'd be fired (D-205).
- **In their own parks.** Parks were matched by name, and the two sources don't agree
  on names ("Fenway Park II"), so a third of all real clubs, the Red Sox included,
  played in a neutral park. They're found by code now: 88% have their own, under the
  name it had that year. The rest keep the name and play neutral, because nobody kept
  the numbers.
- **What it did to the standings: not much, and that's the honest answer.** 26 real
  leagues, 4 or 6 seasons each, before and after: who bats is off by 20% of plate
  appearances (was 22%), who starts by 38% (was 45%), who pitches by 31% of innings
  (was 37%). Clubs' records against the real ones went from r .80 and 9.0 wins off to
  r .81 and 8.6. Over 40 replays of the 1927 American League the average standings
  match at r .98, one season alone at .87, and the Yankees win 96 (they won 110). The
  test that guards it took one season's luck for the truth and failed on a bad one; it
  plays three now and asks for more.
- **No year where it says nothing.** In the 1927 American League he's Babe Ruth, not
  Babe Ruth 1927. A man from any other year keeps his (`Card.native`, set when the
  league's pool is made).

**Found on the way**

- A watched rivalry game told who won it: the banner at the first pitch already
  counted it. Records are as the game began until it's over (`goingIn`).
- On All-Star night the card offers to play the day and watch it, before the score is
  on any page.
- The live page drew the win probability twice once a game was over; rating chips in
  the batting order were cut off on phones; "4 double"; "At Astrodome"; "100%, 0.0 of
  0.0 MB"; a score in the "On this date" line that broke in two; an invitation to
  "draft" in a league where nobody does.
- Searches understand nicknames and apostrophes ("redsox", "bosox", "a's", "’98").

---

## D-209: A day for Opening Day, and the season starts by itself

The brief said the draft locks at "the season start, or a commissioner's date if the
league sets one". There was no such date: a league of friends started when the
commissioner pressed a button, so somebody had to chase everybody and then be there.

**What it does.** In an online league the commissioner names the day and the hour, in
the draft room, on the League page or on the invite sheet (the invite's text then says
when, with the time zone). Everyone sees a scoreboard counting down to it in their own
time and can put it in their phone's calendar, with an alarm an hour before: the game
can't ring a phone, the calendar can. At that hour the season starts by itself. Nothing
locks before it, and the day can be moved, dropped or beaten to it by pressing start.

**How it starts with no server running the league.**

- Whichever device has the league open does it, three seconds after the hour: the
  commissioner's first, then the other managers' in turn from fifteen seconds, in case it
  isn't there. Each reads the newest copy first, so the second one finds it done. In
  a rehearsal with three people on a local server the season was on a friend's phone
  5.7 seconds after the hour, and 17.6 seconds after it when the commissioner was away.
- If nobody is there, it starts when the first one comes by, or when the league clock
  runs (`scripts/run-clock.ts`, if the owner has switched it on). A scheduled league's
  calendar counts from the hour that was set, not from when somebody looked, so it
  catches up on the games since.
- **A phone with a wrong clock can't start it early.** The device asks the game's own
  address what time it is (`askTime()`, the `Date` header) before it does anything, and
  its countdown runs on that clock too. So do a scheduled league's game days now: a
  friend's phone that ran fast used to play them ahead of their time, for everybody.
- **It can't get stuck.** Unfinished clubs keep the players they have and the scouts
  fill the rest (D-193), the commissioner's own included, since nobody is there to mend
  it; picks left in a rookie draft are made first. 53 random leagues with empty, overspent,
  clashing and bargain-bin rosters all opened. If one ever can't, the commissioner is told
  why, once.

**Choices**

- The date is the league's (`LeagueSave.opening`), not one of its settings: "New league
  like this one" shouldn't copy last month's Friday. It travels like the league's name
  does (D-191): a friend's save at the same moment loses neither.
- One way to start a season (`openSeason` in `game/opening.ts`) for the button, the hour
  and the clock server. It was written out in the draft room before.
- It's offered, not asked: one line on the invite sheet and one in the draft room, no new
  step when a league is made.
- The quick picks are evenings (tonight, tomorrow, Friday, Sunday, in a week), one to a
  day, and never one less than two hours away.

---

## D-210: Every club has a voice on the radio

The live game showed a pretty field and said "Babe Ruth 1928 flies out." under it. The
plays arrived on a timer, the score changed before the ball came down, and nobody
sounded like they cared who won.

**What it does.** Every club has a made-up voice on the radio: a name, one of six ways
of talking (the painter, the siren, the old ballplayer, the true believer, the
storyteller, the scorekeeper), a local shop that pays for the broadcast and a home run
call. You hear your own club's voice, or the home club's when neither club is yours. In
the club builder ("Radio") a manager renames it, picks how it talks and writes the home
run call, and hears a few moments of an evening before closing the page. Friends hear
it when they watch in that park.

**How a call is made** (`game/booth.ts`; the words are in `game/boothwords.ts`).

- In two beats. The first is what you see as the ball leaves the bat ("That one has a
  chance, to left-center…"), the second how it ends, and it waits until the ball is
  down. So do the score, the outs, the bases and the list of plays. The field and the
  voice read one plan of the play (`game/flight.ts`), so a ball called to short goes to
  short.
- Then what it means: who scores, the score, the outs, a third hit, a tenth strikeout,
  a pitcher nobody has touched, who is up with the winning run on second. What matters
  most goes first, and what doesn't fit three lines on a phone isn't said, except a run,
  the score, a man thrown out and your club's home run call, which always are.
- It knows only what has happened so far, so it can't give a game away.
- It's the same every time: the lines are dealt from the game's key and the voice, and
  nothing is stored but what a manager writes. No line of a voice's own comes back
  before the sixth inning.
- **No real announcer.** A test holds every line against a list of famous calls, and the
  name maker can't land on a player's name, nor on any of sixteen real announcers' it could
  otherwise have put together.

**Measured.** Over 360 simulated games (34,419 calls) every call is a whole sentence, 70
letters on average; 220 run past 140, all for something that has to be said, the longest
171. Every run comes with the right score, every out count is right, and every batter's
and pitcher's line on the at-bat board equals his box score. At Normal a play takes about
2.8 seconds and a game about four and a half minutes; Fast about 0.8 seconds, Slow about
5. The speed is remembered on the device.

**The page around it.**

- The whole field shows at once on all eleven screens measured, from a 360-wide phone to a
  1920-wide desktop, upright or on its side; on a desktop it used to run below the fold.
  The site's menu steps aside during a game on tablets too. The call has its own box under
  an "On the air" sign, which goes dark when the game is paused or over, and no call in
  four whole games made that box grow.
- The at-bat board has both men's day so far ("2-for-3, HR", "5.2 IP, 4 H, 2 R, 6 K").
- The game waits when the phone is put away.
- Screen readers get each call once, when the play is over.
- Every step of the club builder starts at its top, with its number in view on a phone.

**Found on the way**

- After a man was thrown out at the plate on a single, the log still had him on base.
- Made-up players and voices called McCall, McCoy and LeBlanc were written Mccall,
  Mccoy and Leblanc.

---

## D-211: The players arrive sooner, once, and in a team picture

Before a friend could do anything the game fetched all 117,786 player-seasons: 10.8 MB,
and 2.6 more for a Peak League. On a phone at 9 Mbps the first list of players took 17
seconds, on slow 4G 70, and every update of the game sent everybody for all of it again,
because the host marks every file as new. The bar ran to 87%, jumped back to 27% and
started over.

**What it does**

- **4.3 MB instead of 10.8,** a Peak League included.
- **Once.** The file comes in 41 parts, each named after what is in it and kept on the
  device. An update of the game sends nobody for the same players twice, only for the
  parts that changed. Where a browser keeps nothing, it works as before.
- **While you read.** The download starts by itself a second and a half after the page
  opens, on the title page or an invite, unless the phone is saving data or on 2G.
- **A team picture to wait for.** The best man of each part (since 1901) takes his place
  as it comes in: forty ballplayers, from Hank Aaron to Cy Young. The bar counts
  player-seasons, and says the megabytes only when there are any to fetch.
- **Over a bad signal.** Each part is asked for three times, and one cut short is fetched
  again. A page opened before an update, whose list names parts the site no longer has, asks
  for the new list by itself.

**How it's so small** (`apps/web/src/data/`)

- The file holds whole numbers in columns, and not the numbers but how far each is from
  a guess made from what was read before it. A man steals about as often as he did last
  year; his hits follow from his at-bats; his price is what his wins cost. What is left
  is small, and gzip packs it.
- **One description for both ends** (`layout.ts`): the export runs it over the cards and the
  page over the bytes, so the two can't drift apart. Its number (`FORMAT`) goes up when a
  column changes, and a page never reads a file it wasn't made for.
- **Exact.** The export reads its own file back and stops if any figure of any card came
  out different. Prices and rates in eleven kinds of league are the same to the last bit,
  so leagues under way and old exhibition links play on as they were. What the file rounds
  is in one place (`shipped` in `pack.ts`).
- The parts are bytes, but named `.json`: the host compresses by the name, and every
  browser unpacks that by itself, back to the older iPhones of D-193. All of it is plain
  arithmetic, the logarithm included, so every browser reads the same numbers.
- A Peak League has no file of its own any more: its cards are each man's best season.
  289 of its 11,262 prices moved, 230 of them by $0.01M and the most by $0.36M, because its
  old file kept the league averages a figure finer.

**Measured** on a phone-sized page signed out, to the whole list of players on screen. Before
is the live site; after is this version on a local server that compresses as the host does.

| | Before | After |
|---|---:|---:|
| 9 Mbps, half this machine's speed, first visit | 17 s | 8 s |
| the same, after nine seconds on the title page | | 2 s |
| the same, a later visit | 12 to 13 s | 5 s |
| Slow 4G (1.6 Mbps), a quarter of the speed, first visit | 70 s | 30 s |
| the same, a later visit | 43 s | 11 s |
| A friend's exhibition link at 9 Mbps, on the air | 15 s | 8 s |

Reading the file takes as long as it did (1.3 s here) with half the memory, and in slices:
on the title page, at half this machine's speed, none held the page up for more than 71 ms.
Pricing a Sim League's cards went from 1.3 to 0.9 seconds: every card used to work out its
league's averages again.

**Found on the way**

- "Create league" with too few players for its clubs came back to the same page without
  a word. The reason was written on a screen the loading one had replaced.
- After Create, the wizard's first step flashed by before the club builder opened.
- "Pricing every card" came on screen when the pricing was over, on a slow phone. What the
  game says it is doing is now drawn before it starts (`ui/drawn.ts`).
- Choosing a real club for a Real Season or Manager league waited for every player. It needs
  the clubs alone (80 KB), and says so if they don't come through.
