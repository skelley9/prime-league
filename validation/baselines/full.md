# Validation: full suite

Dataset `pl1-lahman2025-75eb073d28bb-c11a08ba`, 10 replays per season, generated 2026-12-11T22:44:17.908Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 1.62 | <= 3 | yes | 1.68 | same |
| League K% error % | 3.24 | <= 3 | no | 3.20 | same |
| League BB% error % | 0.6474 | <= 3 | yes | 0.6542 | same |
| League HR% error % | 3.90 | <= 5 | yes | 3.28 | same |
| Team RS RMSE per 162 | 42.0 | <= 30 | no | 42.4 | same |
| Team RA RMSE per 162 | 37.9 | <= 30 | no | 38.1 | same |
| Team W% RMSE (diag) | 0.0401 | <= 0.035 | no | 0.0402 | same |
| Batter OBP MAE (300+ PA) | 0.0060 | <= 0.012 | yes | 0.0060 | same |
| Batter SLG MAE (300+ PA) | 0.0108 | <= 0.022 | yes | 0.0108 | same |
| Pitcher ERA MAE (100+ IP) | 0.5284 | <= 0.45 | no | 0.5281 | same |
| Pitcher RA9 MAE (100+ IP) | 0.4373 | <= 0.45 | yes | 0.4379 | same |
| SB sim/real (diag) | 0.8977 | 0.85..1.15 | yes | 0.8976 | same |
| SH sim/real (diag) | 0.9559 | 0.8..1.2 | yes | 0.9550 | same |
| GIDP sim/real (diag) | 0.9984 | 0.85..1.15 | yes | 0.9984 | same |
| Home W% (sim) (diag) | 0.5123 | 0.52..0.56 | no | 0.5123 | same |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1894 | 7.28 | 7.39 | -9.8 | 1.6 | 6.7 | 96.0 | 53.7 | 0.0062 | 0.0097 | 0.808 | 0.46 | 1.17 | n/a | 0.526 |
| 1908 | 3.30 | 3.39 | -2.3 | 0.1 | 9.9 | 34.4 | 45.6 | 0.0059 | 0.0085 | 0.551 | 1.01 | 0.98 | n/a | 0.515 |
| 1912 | 4.51 | 4.53 | -2.4 | 0.4 | 3.7 | 21.6 | 42.1 | 0.0059 | 0.0095 | 0.708 | 0.96 | 1.03 | n/a | 0.506 |
| 1927 | 4.72 | 4.75 | -2.1 | 0.0 | 3.9 | 33.3 | 33.9 | 0.0059 | 0.0100 | 0.475 | 0.94 | 1.03 | n/a | 0.504 |
| 1930 | 5.45 | 5.55 | -1.6 | 0.1 | 2.4 | 38.2 | 44.1 | 0.0062 | 0.0113 | 0.468 | 0.95 | 1.05 | n/a | 0.510 |
| 1950 | 4.93 | 4.85 | -0.0 | 0.5 | 1.2 | 35.7 | 26.9 | 0.0062 | 0.0127 | 0.450 | 0.98 | 1.06 | 1.20 | 0.510 |
| 1968 | 3.48 | 3.42 | 2.5 | -0.5 | -1.0 | 26.5 | 26.4 | 0.0064 | 0.0098 | 0.422 | 1.01 | 0.97 | 1.03 | 0.509 |
| 1987 | 4.86 | 4.72 | 0.6 | -0.0 | 1.3 | 40.7 | 40.9 | 0.0064 | 0.0119 | 0.482 | 0.91 | 0.89 | 1.02 | 0.517 |
| 2000 | 5.18 | 5.14 | 1.4 | -0.2 | -0.7 | 36.8 | 35.4 | 0.0058 | 0.0110 | 0.435 | 0.90 | 0.91 | 1.03 | 0.514 |
| 2019 | 4.83 | 4.83 | 1.5 | 0.1 | -0.5 | 34.3 | 34.1 | 0.0055 | 0.0112 | 0.442 | 0.90 | 0.87 | 0.89 | 0.518 |
| 2023 | 4.66 | 4.62 | 0.3 | 0.4 | 0.3 | 25.9 | 30.5 | 0.0059 | 0.0118 | 0.458 | 0.87 | 0.75 | 0.91 | 0.513 |
| 2025 | 4.53 | 4.45 | -0.5 | 1.3 | 0.8 | 29.7 | 30.9 | 0.0059 | 0.0118 | 0.491 | 0.89 | 0.76 | 0.92 | 0.505 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
