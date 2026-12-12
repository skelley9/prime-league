# Validation: full suite

Dataset `pl1-lahman2025-75eb073d28bb-c11a08ba`, 10 replays per season, generated 2026-12-11T22:53:45.066Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 1.77 | <= 3 | yes | 1.62 | same |
| League K% error % | 2.96 | <= 3 | yes | 3.24 | improved |
| League BB% error % | 0.7463 | <= 3 | yes | 0.6474 | same |
| League HR% error % | 4.76 | <= 5 | yes | 3.90 | same |
| Team RS RMSE per 162 | 42.0 | <= 30 | no | 42.0 | same |
| Team RA RMSE per 162 | 37.3 | <= 30 | no | 37.9 | same |
| Team W% RMSE (diag) | 0.0411 | <= 0.035 | no | 0.0401 | same |
| Batter OBP MAE (300+ PA) | 0.0060 | <= 0.012 | yes | 0.0060 | same |
| Batter SLG MAE (300+ PA) | 0.0108 | <= 0.022 | yes | 0.0108 | same |
| Pitcher ERA MAE (100+ IP) | 0.5558 | <= 0.45 | no | 0.5284 | same |
| Pitcher RA9 MAE (100+ IP) | 0.4396 | <= 0.45 | yes | 0.4373 | same |
| SB sim/real (diag) | 0.8989 | 0.85..1.15 | yes | 0.8977 | same |
| SH sim/real (diag) | 0.9600 | 0.8..1.2 | yes | 0.9559 | same |
| GIDP sim/real (diag) | 0.9975 | 0.85..1.15 | yes | 0.9984 | same |
| Home W% (sim) (diag) | 0.5139 | 0.52..0.56 | no | 0.5123 | same |
| Runs per team-game SD error % (diag) | 3.17 | <= 4 | yes |  |  |
| Shutout share error (pts) (diag) | 0.5437 | <= 1 | yes |  |  |
| One-run game share error (pts) (diag) | 2.20 | <= 2 | no |  |  |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1894 | 7.40 | 7.39 | -9.2 | 1.1 | 12.9 | 91.2 | 44.7 | 0.0078 | 0.0126 | 0.871 | 0.47 | 1.18 | n/a | 0.516 |
| 1908 | 3.34 | 3.39 | -1.6 | -0.1 | 8.4 | 36.5 | 39.0 | 0.0053 | 0.0081 | 0.576 | 1.01 | 0.97 | n/a | 0.513 |
| 1912 | 4.52 | 4.53 | -1.8 | 0.5 | 3.5 | 26.8 | 44.3 | 0.0056 | 0.0086 | 0.729 | 0.96 | 1.03 | n/a | 0.513 |
| 1927 | 4.74 | 4.75 | -1.2 | -0.7 | 3.7 | 25.6 | 29.0 | 0.0053 | 0.0101 | 0.484 | 0.96 | 1.04 | n/a | 0.507 |
| 1930 | 5.47 | 5.55 | -0.8 | 0.6 | 2.1 | 36.7 | 38.3 | 0.0058 | 0.0123 | 0.508 | 0.95 | 1.05 | n/a | 0.519 |
| 1950 | 4.89 | 4.85 | 0.6 | -0.3 | -0.1 | 36.6 | 33.7 | 0.0065 | 0.0107 | 0.469 | 0.98 | 1.06 | 1.20 | 0.517 |
| 1968 | 3.54 | 3.42 | 2.4 | -0.1 | 0.9 | 32.6 | 34.5 | 0.0060 | 0.0096 | 0.460 | 1.01 | 0.97 | 1.03 | 0.509 |
| 1987 | 4.86 | 4.72 | 0.7 | 0.1 | 0.4 | 40.2 | 40.6 | 0.0058 | 0.0105 | 0.479 | 0.91 | 0.89 | 1.01 | 0.515 |
| 2000 | 5.22 | 5.14 | 1.3 | -0.1 | -0.5 | 35.3 | 42.0 | 0.0059 | 0.0112 | 0.487 | 0.90 | 0.93 | 1.02 | 0.518 |
| 2019 | 4.85 | 4.83 | 1.9 | 0.4 | -0.3 | 40.1 | 35.0 | 0.0060 | 0.0126 | 0.465 | 0.90 | 0.88 | 0.89 | 0.510 |
| 2023 | 4.68 | 4.62 | 0.0 | 1.2 | -0.2 | 28.6 | 29.1 | 0.0056 | 0.0111 | 0.487 | 0.86 | 0.77 | 0.91 | 0.518 |
| 2025 | 4.56 | 4.45 | -0.3 | 1.6 | 1.9 | 32.7 | 32.7 | 0.0058 | 0.0108 | 0.491 | 0.89 | 0.76 | 0.92 | 0.512 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
