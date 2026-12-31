# Validation: full suite

Dataset `pl1-lahman2025-6503d5771e3b-f3b96363`, 10 replays per season, generated 2026-12-31T15:10:27.037Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 1.54 | <= 3 | yes | 1.77 | same |
| League K% error % | 3.09 | <= 3 | no | 2.96 | same |
| League BB% error % | 1.02 | <= 3 | yes | 0.7463 | same |
| League HR% error % | 4.15 | <= 5 | yes | 4.76 | improved |
| Team RS RMSE per 162 | 41.5 | <= 30 | no | 42.0 | same |
| Team RA RMSE per 162 | 37.0 | <= 30 | no | 37.3 | same |
| Team W% RMSE (diag) | 0.0407 | <= 0.035 | no | 0.0411 | same |
| Batter OBP MAE (300+ PA) | 0.0058 | <= 0.012 | yes | 0.0060 | same |
| Batter SLG MAE (300+ PA) | 0.0108 | <= 0.022 | yes | 0.0108 | same |
| Pitcher ERA MAE (100+ IP) | 0.4499 | <= 0.45 | yes | 0.5558 | improved |
| Pitcher RA9 MAE (100+ IP) | 0.4341 | <= 0.45 | yes | 0.4396 | same |
| SB sim/real (diag) | 0.8937 | 0.85..1.15 | yes | 0.8989 | same |
| SH sim/real (diag) | 0.9575 | 0.8..1.2 | yes | 0.9600 | same |
| GIDP sim/real (diag) | 0.9999 | 0.85..1.15 | yes | 0.9975 | same |
| Home W% (sim) (diag) | 0.5129 | 0.52..0.56 | no | 0.5139 | same |
| Runs per team-game SD error % (diag) | 3.14 | <= 4 | yes | 3.17 | same |
| Shutout share error (pts) (diag) | 0.5439 | <= 1 | yes | 0.5437 | same |
| One-run game share error (pts) (diag) | 2.05 | <= 2 | no | 2.20 | improved |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1894 | 7.39 | 7.39 | -9.6 | 2.3 | 11.3 | 89.2 | 42.5 | 0.0067 | 0.0118 | 0.509 | 0.46 | 1.18 | n/a | 0.511 |
| 1908 | 3.33 | 3.39 | -1.4 | 0.1 | 7.9 | 36.5 | 39.4 | 0.0050 | 0.0078 | 0.455 | 1.00 | 0.97 | n/a | 0.508 |
| 1912 | 4.48 | 4.53 | -1.6 | 0.5 | 0.8 | 28.0 | 45.7 | 0.0059 | 0.0087 | 0.556 | 0.96 | 1.03 | n/a | 0.514 |
| 1927 | 4.71 | 4.75 | -0.6 | -0.1 | 2.5 | 27.4 | 31.4 | 0.0054 | 0.0101 | 0.405 | 0.95 | 1.03 | n/a | 0.508 |
| 1930 | 5.47 | 5.55 | -0.7 | 1.3 | 1.7 | 36.6 | 38.7 | 0.0059 | 0.0116 | 0.411 | 0.94 | 1.05 | n/a | 0.519 |
| 1950 | 4.87 | 4.85 | 1.0 | 0.1 | -0.7 | 39.2 | 33.5 | 0.0060 | 0.0104 | 0.397 | 0.97 | 1.05 | 1.21 | 0.513 |
| 1968 | 3.52 | 3.42 | 2.6 | 0.7 | 0.4 | 28.3 | 32.8 | 0.0057 | 0.0092 | 0.407 | 1.01 | 0.98 | 1.03 | 0.505 |
| 1987 | 4.86 | 4.72 | 0.8 | 0.5 | 0.3 | 41.0 | 39.8 | 0.0060 | 0.0107 | 0.415 | 0.90 | 0.89 | 1.01 | 0.512 |
| 2000 | 5.21 | 5.14 | 1.7 | 0.2 | -1.0 | 37.2 | 42.9 | 0.0057 | 0.0116 | 0.464 | 0.89 | 0.93 | 1.02 | 0.518 |
| 2019 | 4.81 | 4.83 | 2.2 | 0.6 | -1.4 | 38.7 | 35.4 | 0.0057 | 0.0123 | 0.426 | 0.90 | 0.87 | 0.90 | 0.513 |
| 2023 | 4.63 | 4.62 | 0.4 | 1.2 | -1.3 | 27.0 | 29.8 | 0.0055 | 0.0123 | 0.454 | 0.86 | 0.76 | 0.91 | 0.517 |
| 2025 | 4.52 | 4.45 | 0.3 | 1.6 | 0.8 | 30.5 | 27.1 | 0.0057 | 0.0115 | 0.470 | 0.89 | 0.76 | 0.92 | 0.516 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
