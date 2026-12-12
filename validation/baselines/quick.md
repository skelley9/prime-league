# Validation: quick suite

Dataset `pl1-lahman2025-75eb073d28bb-c11a08ba`, 20 replays per season, generated 2026-12-11T22:53:06.186Z.
Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.

## Summary (RMS across seasons for errors, mean for ratios)

| Metric | Value | Target | In band | Baseline | Change |
|---|---:|---:|:---:|---:|---|
| League R/G error % | 2.00 | <= 3 | yes | 1.18 | same |
| League K% error % | 2.00 | <= 3 | yes | 2.05 | same |
| League BB% error % | 0.4225 | <= 3 | yes | 0.1496 | same |
| League HR% error % | 2.20 | <= 5 | yes | 1.90 | same |
| Team RS RMSE per 162 | 31.1 | <= 30 | no | 29.5 | same |
| Team RA RMSE per 162 | 30.9 | <= 30 | no | 31.1 | same |
| Team W% RMSE (diag) | 0.0291 | <= 0.035 | yes | 0.0292 | same |
| Batter OBP MAE (300+ PA) | 0.0045 | <= 0.012 | yes | 0.0046 | same |
| Batter SLG MAE (300+ PA) | 0.0084 | <= 0.022 | yes | 0.0079 | same |
| Pitcher ERA MAE (100+ IP) | 0.4574 | <= 0.45 | no | 0.4432 | same |
| Pitcher RA9 MAE (100+ IP) | 0.3814 | <= 0.45 | yes | 0.3631 | same |
| SB sim/real (diag) | 0.9542 | 0.85..1.15 | yes | 0.9538 | same |
| SH sim/real (diag) | 0.9633 | 0.8..1.2 | yes | 0.9627 | same |
| GIDP sim/real (diag) | 0.9597 | 0.85..1.15 | yes | 0.9582 | same |
| Home W% (sim) (diag) | 0.5109 | 0.52..0.56 | no | 0.5129 | same |
| Runs per team-game SD error % (diag) | 1.79 | <= 4 | yes |  |  |
| Shutout share error (pts) (diag) | 0.2625 | <= 1 | yes |  |  |
| One-run game share error (pts) (diag) | 1.37 | <= 2 | yes |  |  |

## Per season

| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1927 | 4.76 | 4.75 | -1.6 | -0.7 | 3.7 | 25.3 | 27.5 | 0.0043 | 0.0089 | 0.482 | 0.95 | 1.04 | n/a | 0.508 |
| 1968 | 3.54 | 3.42 | 2.3 | -0.2 | 0.7 | 31.0 | 31.9 | 0.0046 | 0.0072 | 0.436 | 1.01 | 0.97 | 1.03 | 0.512 |
| 2019 | 4.84 | 4.83 | 2.0 | 0.2 | -0.4 | 36.1 | 33.0 | 0.0044 | 0.0090 | 0.453 | 0.90 | 0.88 | 0.89 | 0.513 |

The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.
