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

## Coverage (D-089)

Every game in the logs has a final score, but box totals (AB, H, 2B and so on)
are missing for all of the 1880s and most of the 1870s and 1890s. So:

- **Runs use every scored game**, at 76 PA-equivalents per game, so the
  regression constants stay in PA units.
- **Outcome factors are regressed toward the value the park's run factor
  implies**, not toward 1.0. The slopes come from park-seasons with full box
  data (15,000+ PA in the window): a park whose run factor is 1 + x has
  outcome factors of about 1 + beta x, with beta K -0.245, BB 0.105, HBP 0.239,
  1B 0.196, 2B 0.771, 3B 0.587, HR 1.623, OUT -0.118. With box data the
  observed factor wins as exposure grows; with only scores the run-implied
  value stands.
- `pf_source` records which: `box` (2,819 park-seasons) or `runs` (362).

Result: 3,181 park-seasons across 264 parks, and every park that hosted a
logged game has factors (was 2,805 across 158). Modern factors barely moved
(mean absolute change: runs .009, HR .015).

Agreement with Lahman's own batting park factor (BPF), by era, as a sanity
check rather than a target (Lahman uses a different, runs-only method):
1871-89 0.67, 1890-1919 0.87, 1920-59 0.89, 1960-2025 0.93. The audit fails a
build below 0.6 ([docs/DATA_AUDIT.md](DATA_AUDIT.md)).

Gaps: 83 catalog parks never appear in the logs, mostly Negro Leagues home
grounds. Their games are not in Retrosheet's logs, so they play neutral (1.0)
and are flagged.

Ranges in the current build (1st/99th percentile of park-seasons): runs
.87/1.20, HR .42/1.88, 2B .81/1.23, 3B .57/1.64, 1B .95/1.08, K .88/1.12,
BB .95/1.05. References: Coors Field 2015-19 runs 1.19-1.27, triples 1.5-1.9;
Fenway Park 2015-19 doubles 1.13-1.24, HR about neutral.

Next: handed factors (L/R batters) from play-by-play, and the park builder,
which maps dimensions and conditions to factors inside these real ranges.
