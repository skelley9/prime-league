# Park factors

Source: Retrosheet game logs (per-game team totals and park IDs, 1871-2025).

Per park-season and outcome (K, BB, HBP, 1B, 2B, 3B, HR, OUT, R):

1. Pool both teams' events per PA in games at the park. Only games where the
   stat was recorded count toward that outcome's denominator (Retrosheet uses
   -1 for "not recorded"; early logs often lack strikeouts).
2. Compare with the road games of the clubs that host there (any club with
   10%+ of its home games at the park, so shared parks work).
3. Multiply by the PA-weighted factor of the parks those road games were in;
   iterate six times; normalize so the league's PA-weighted mean is 1.
4. Smooth over the previous, same and next season in the same park (same
   season weighted 2x).
5. Regress: `PF = 1 + (PF_raw - 1) * n / (n + k)`, n = PA in the window,
   k = 4,000 (HR), 6,000 (3B), 7,000 (K), 8,000 (R), 12,000 (2B),
   15,000 (1B, OUT), 25,000 (BB), 50,000 (HBP).

Checks (`etl check`): Coors Field 2019 runs > 1.08; factors in plausible
ranges. Real extremes kept on purpose: Braves Field 1915 and Griffith Stadium
HR ~0.36-0.39, Polo Grounds 1905 HR ~2.6.

Phase 1: handed factors (L/R batters) from play-by-play; the catalog gains
dimensions (Phase 2) and a custom park builder that maps dimensions to factors.
