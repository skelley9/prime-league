# Validation: quick suite

Dataset `pl1-lahman2025-75eb073d28bb-c11a08ba`, 20 replays per season, generated 2026-12-11T22:43:41.589Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 1.18 | <= 3 | yes | 1.18 | same |
| League K% error % | 2.05 | <= 3 | yes | 2.05 | same |
| League BB% error % | 0.1496 | <= 3 | yes | 0.1496 | same |
| League HR% error % | 1.90 | <= 5 | yes | 1.90 | same |
| Team RS RMSE per 162 | 29.5 | <= 30 | yes | 29.5 | same |
| Team RA RMSE per 162 | 31.1 | <= 30 | no | 31.1 | same |
| Team W% RMSE (diag) | 0.0292 | <= 0.035 | yes | 0.0292 | same |
| Batter OBP MAE (300+ PA) | 0.0046 | <= 0.012 | yes | 0.0046 | same |
| Batter SLG MAE (300+ PA) | 0.0079 | <= 0.022 | yes | 0.0079 | same |
| Pitcher ERA MAE (100+ IP) | 0.4432 | <= 0.45 | yes | 0.4432 | same |
| Pitcher RA9 MAE (100+ IP) | 0.3631 | <= 0.45 | yes | 0.3631 | same |
| SB sim/real (diag) | 0.9538 | 0.85..1.15 | yes | 0.9538 | same |
| SH sim/real (diag) | 0.9627 | 0.8..1.2 | yes | 0.9627 | same |
| GIDP sim/real (diag) | 0.9582 | 0.85..1.15 | yes | 0.9582 | same |
| Home W% (sim) (diag) | 0.5129 | 0.52..0.56 | no | 0.5129 | same |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1927 | 4.73 | 4.75 | -2.1 | -0.1 | 3.3 | 28.3 | 32.2 | 0.0043 | 0.0077 | 0.477 | 0.95 | 1.04 | n/a | 0.508 |
| 1968 | 3.49 | 3.42 | 2.3 | -0.2 | -0.3 | 25.1 | 25.2 | 0.0045 | 0.0066 | 0.422 | 1.01 | 0.97 | 1.03 | 0.513 |
| 2019 | 4.84 | 4.83 | 1.7 | 0.1 | -0.2 | 34.4 | 35.0 | 0.0048 | 0.0093 | 0.428 | 0.90 | 0.88 | 0.89 | 0.518 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
