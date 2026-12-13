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

## Negro Leagues (D-093)

Retrosheet publishes game-level data for the Negro Leagues (5,565 league games
with a park, most of them 1933-1949, with partial box totals). The same method
runs on those games, separately:

- **Normalized within the Negro Leagues.** Negro Leagues clubs never played
  major-league clubs in these records, so the two are separate networks of
  parks; each is normalized to its own league average.
- **The majors' run-to-outcome slopes** are reused (Negro Leagues samples are
  too small to fit them).
- **Shared parks lean on the majors.** Where the park also hosted major-league
  games within three seasons (Griffith Stadium, Forbes Field, Yankee Stadium,
  Comiskey Park, Sportsman's Park and ten more), the small Negro Leagues sample
  is regressed toward that park's MLB factor instead of toward 1.0
  (`pf_source = "shared"`). Griffith Stadium's home-run factor comes out at
  0.46, which is why Josh Gibson's 1942-46 Homestead Grays cards rose about one
  win each.
- **Borrowed factors for unlogged seasons.** A club-season with no logged home
  games (most of 1905-1932) borrows its home park's factor from the nearest
  season with one, regressed toward 1.0 by 0.85 per year, for at most ten
  years. The park comes from Lahman's park name, matched in Retrosheet's
  ballpark list: exact name, then a Lahman alias, then the name without a
  Roman numeral, and must be in the club's city (New York boroughs and a few
  suburbs count as their city). A name Retrosheet does not know falls back to
  the park where the club hosted the most logged games within three seasons,
  in its city.

Coverage of Negro Leagues plate appearances: own games 45.0%, borrowed 30.3%,
neutral 24.7%. Neutral club-seasons are almost all 1905-1932 clubs whose parks
have no game data anywhere; 1.0 is the honest value for them.

**Park codes.** Retrosheet owns its park codes, and Lahman's Parks.csv numbers
about twenty Negro Leagues grounds differently (Lahman's DET06 is Mack Park,
Retrosheet's is Hamtramck Stadium). The catalog therefore takes code, name and
city from Retrosheet's ballpark list, and uses Lahman's row for a code only
when it names the same park, or when the code hosted major-league games, where
the two agree up to renames (AT&T Park / Oracle Park). 671 parks in all.

The audit gates on: the share of Negro Leagues PA left neutral (30%), every
borrowed park in the club's own city, no major-league club borrowing, the
season mean factor within 0.97-1.03 in seasons with 10+ parks, and Griffith
Stadium's HR factor below 0.8.

Ranges in the current build (1st/99th percentile of park-seasons): runs
.87/1.20, HR .42/1.88, 2B .81/1.23, 3B .57/1.64, 1B .95/1.08, K .88/1.12,
BB .95/1.05. References: Coors Field 2015-19 runs 1.19-1.27, triples 1.5-1.9;
Fenway Park 2015-19 doubles 1.13-1.24, HR about neutral.

Next: handed factors (L/R batters) from play-by-play, and the park builder,
which maps dimensions and conditions to factors inside these real ranges.

## Splits by field and hand (D-120)

From Retrosheet's play-by-play (decade event files, 1900 on), each park-decade
gets, as home-vs-road ratios pulled toward 1 by measured reliability:

| Field | Meaning | Shrinkage k |
|---|---|---|
| LF, CF, RF | home runs hit to that field (hit location 7/8/9; 78 and 89 split) | 262 located HR |
| HR L, HR R | home runs by left- and right-handed batters | 409 HR |
| Run L, Run R | run value (wOBA squared) for each batter hand | 93,000 PA |
| LHP, RHP | run value against each pitcher hand | 93,000 PA |

The engine plays HR L / HR R (`ParkFactors.hrByHand`). The rest are shown in
the park picker. Real hand effects on run value are small (about 1%), and the
pitcher-hand effect is close to zero. Keys are `PARKID-decade` (D-121).
Build: `python3 -m etl.prime_etl.cli splits` writes `data/build/splits/<version>/park_splits.json`.
