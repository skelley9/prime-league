# Validation: quick suite

Dataset `pl1-lahman2025-6503d5771e3b-f3b96363`, 20 replays per season, generated 2026-12-31T15:09:44.742Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 1.61 | <= 3 | yes | 2.00 | improved |
| League K% error % | 2.13 | <= 3 | yes | 2.00 | same |
| League BB% error % | 0.3956 | <= 3 | yes | 0.4225 | same |
| League HR% error % | 1.73 | <= 5 | yes | 2.20 | improved |
| Team RS RMSE per 162 | 29.4 | <= 30 | yes | 31.1 | improved |
| Team RA RMSE per 162 | 30.8 | <= 30 | no | 30.9 | same |
| Team W% RMSE (diag) | 0.0297 | <= 0.035 | yes | 0.0291 | same |
| Batter OBP MAE (300+ PA) | 0.0043 | <= 0.012 | yes | 0.0045 | same |
| Batter SLG MAE (300+ PA) | 0.0079 | <= 0.022 | yes | 0.0084 | same |
| Pitcher ERA MAE (100+ IP) | 0.3995 | <= 0.45 | yes | 0.4574 | improved |
| Pitcher RA9 MAE (100+ IP) | 0.3851 | <= 0.45 | yes | 0.3814 | same |
| SB sim/real (diag) | 0.9517 | 0.85..1.15 | yes | 0.9542 | same |
| SH sim/real (diag) | 0.9624 | 0.8..1.2 | yes | 0.9633 | same |
| GIDP sim/real (diag) | 0.9608 | 0.85..1.15 | yes | 0.9597 | same |
| Home W% (sim) (diag) | 0.5128 | 0.52..0.56 | no | 0.5109 | same |
| Runs per team-game SD error % (diag) | 1.54 | <= 4 | yes | 1.79 | improved |
| Shutout share error (pts) (diag) | 0.2124 | <= 1 | yes | 0.2625 | same |
| One-run game share error (pts) (diag) | 1.13 | <= 2 | yes | 1.37 | improved |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1927 | 4.74 | 4.75 | -1.3 | -0.1 | 2.6 | 24.7 | 29.5 | 0.0042 | 0.0078 | 0.396 | 0.95 | 1.04 | n/a | 0.512 |
| 1968 | 3.51 | 3.42 | 2.6 | 0.4 | 0.1 | 27.9 | 29.2 | 0.0043 | 0.0063 | 0.389 | 1.01 | 0.98 | 1.03 | 0.512 |
| 2019 | 4.80 | 4.83 | 2.2 | 0.6 | -1.5 | 34.6 | 33.4 | 0.0044 | 0.0093 | 0.413 | 0.90 | 0.87 | 0.89 | 0.515 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
