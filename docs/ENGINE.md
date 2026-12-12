# Simulation engine

Package: `packages/engine` (TypeScript, no runtime dependencies). Runs
server-side for scheduled sims and in the browser for instant previews.

## Determinism

`Rng` is sfc32 seeded by cyrb128 of a string. Same `GameInput` (including
`seed`) produces the same `GameResult`, including play-by-play, on any
platform. A snapshot test pins the stream. Convention: game seed is
`<league seed>:<season>:<game id>`.

## Plate appearance model

Outcomes, in order: `K, BB, HBP, 1B, 2B, 3B, HR, OUT` (OUT = ball-in-play out,
including sacrifice flies). Every card stores park-neutral per-PA `rates` and
the `base` rates of the league-season it was produced in.

```
B_i = (rate_i / base_i)^w * (rate_i / L_i)^(1-w)        batter talent ratio (era blend, w = eraWeight)
P_i = same for the pitcher, against pitching baselines
w_i = L_i * B_i^bb_i * P_i^bp_i * park_i * exp(platoon_i + home_i + fatigue_i)
p_i = w_i / sum(w)
```

- `L` is the target league context (the season the game is played in).
- With all weights 1 and w = 1 this is the classic multinomial odds-ratio
  (log5) method; a unit test checks the identity.
- Default weights (`DEFAULT_CONFIG`): batters 1.0 everywhere; pitchers 1.0 for
  K/BB/HBP/HR/OUT, 0.7 for 1B/2B, 0.5 for 3B (DIPS).
- Park: multiplicative factor per outcome (handed factors in Phase 1).
- Platoon: per-outcome log effect, measured relative to the platoon mix the
  card's stats already contain (72% same-side for RHB, 28% for LHB), larger for
  left-handed batters; switch hitters always have the advantage.
- Home: half the effect added for home batters, half subtracted for visitors.
- Fatigue: after a pitcher passes his stamina (batters faced), each extra
  batter adds `fatiguePerBF` to the log-weights of non-out outcomes.

## Game flow

Base-out state machine. Before each PA: pitching change check, wild
pitch/passed ball/balk (league rate, runners on only), steal attempts (runner's
attempt rate and success rate x manager steal setting), sacrifice bunt (manager
bunt rate; pitchers 4x). Then the PA outcome:

- Hits: runner advancement probabilities by base and outs, adjusted on the logit
  scale by runner speed; a small chance of being thrown out taking the extra base.
- Ball-in-play outs: reached-on-error (league rate x fielding team error factor),
  else ground ball / fly / line drive. Ground balls: double plays (league GIDP
  rate x batter GIDP tendency x speed), fielder's choices, runner advancement.
  Flies: sacrifice flies and tag-ups, pop-ups hold runners. Line drives: rare
  double-offs.
- Earned runs: runners who reached on error and placed extra-inning runners
  score unearned (full inning reconstruction in Phase 1).

Pitching: starter stamina = card outs per start x batters per out, hook at
stamina x manager hook x per-game noise, early hook when hammered, pitch-count
limit option, closer to start the final inning of a save situation. Relievers by
role (CL, SU, MR, LR) and weight; inherited runners stay charged to the pitcher
who put them on. Wins, losses and saves follow simplified scoring rules.

Rules: DH on/off, extra-inning runner, scheduled innings (shortened games),
maximum innings (ties).

## Performance

`pnpm bench`: ~12-14k nine-inning games per second single-threaded (Node 22).
A full 30-team, 162-game season is ~0.2 s.

## Calibration constants

`RUNNING` in `src/game.ts` holds the Phase 0 baserunning, out-mix and
tendency constants. Phase 1 replaces them with per-era values fitted from
Retrosheet play-by-play.
