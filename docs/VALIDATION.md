# Validation harness

`pnpm validate` replays real seasons through the engine and compares the
results with what happened.

## Method

- One replay pack per season (`data/build/<version>/packs/<year>.json`, built
  by the ETL): league contexts, park factors, team info, player cards, real
  schedule, real starting lineups and starting pitchers, DH usage and game
  length.
- Each season replays game by game N times with seeds `<seed>:<year>:<rep>:<game>`.
  The engine decides bullpen usage, baserunning, everything in the game.
  Bullpen roles and weights come from real usage (saves, games finished,
  relief appearances); bunt rates from real team sacrifice rates.
- Results are averaged across replays and compared with reality.

## Metrics (`validation/targets.json`)

| Metric | Target |
|---|---|
| League R/G error | <= 3% |
| League K%, BB% error | <= 3% |
| League HR% error | <= 5% |
| Team runs scored and allowed RMSE per 162 | <= 30 |
| Batter OBP / SLG MAE (300+ PA, PA weighted) | <= .012 / .022 |
| Pitcher ERA / RA9 MAE (100+ IP, IP weighted) | <= 0.45 |
| SB, SH, GIDP volume (sim / real) | 0.85-1.15 (diagnostic) |
| Home W% | .52-.56 (diagnostic) |

Suite summaries use RMS across seasons for errors and the mean for ratios.
Team RMSE includes irreducible noise: real teams beat or miss their component
stats by ~20-25 runs a season (sequencing luck), and the sim mean carries
sampling noise (about 40/sqrt(reps) runs).

## Usage

```
pnpm validate                                  # quick suite, 20 reps, gate vs baseline
pnpm validate -- --suite full --reps 10        # 12 seasons, 1894-2025
pnpm validate -- --years 1930 --set eraWeight=1 --set pitcherWeights=1,1,1,1,1,1,1,1
pnpm validate -- --update-baseline             # after an intended improvement
pnpm validate -- --enforce-targets             # fail when any gated metric is out of band
```

Outputs: `validation/runs/<suite>-<timestamp>.json` and `<suite>-latest.md`.
Baselines: `validation/baselines/`.

## Earned runs (D-197)

The engine keeps, for each half-inning, the outs there would have been without
its errors, once for the club and once for each pitcher (from when he came
in). A run is unearned if its runner reached or scored on an error, or if it
came in after those outs reached three. Runners who only advanced on an error, and
passed balls, are still counted as earned: small, and the play-by-play the
engine makes doesn't tell a passed ball from a wild pitch. Pitcher ERA is off
by .450 runs on average over the full suite, from .556 before.

## Current baseline

See [validation/baselines/full.md](../validation/baselines/full.md) and
[quick.md](../validation/baselines/quick.md).
