# Product principles

The owner's brief, restated as requirements we can build and test. When a
principle can be measured, it has a harness and a number; when it can't, it has
a review ritual.

## 1. Extremely realistic and accurate sim

- Measured by the validation harness ([VALIDATION.md](VALIDATION.md)): league,
  team, player and game-distribution errors vs real seasons, gated in CI.
- Game-level texture is validated too: runs-per-game spread, shutouts,
  10-run games, one-run games and blowouts match the real season.

## 2. A slight layer of randomness

- Form layer in the engine: a pitcher's good or bad day, a hitter's daily form,
  and a shared game-day environment (wind, weather, umpire). Defaults are small
  (log-scale SD 0.07 / 0.03 / 0.02).
- The defaults aren't a taste call: with them, the sim's game-to-game variance
  matches real baseball (2019 runs SD 3.32 sim vs 3.32 real). Without them the sim
  was slightly too predictable. Commissioners can turn the dial ("Chaos" setting)
  within a bounded range.

## 3. No meta: many players, builds, parks and strategies all work

Measured by a **balance harness** (built with CPU drafting, see PLAN Phase 2):
thousands of simulated leagues where CPU GMs draft with deliberately different
strategies (stars and scrubs, balanced, pitching-first, power, speed and
defense, platoon-heavy, park-fitted, era-concentrated, bargain-hunting) under
the same cap, then play full seasons.

Targets (all over 2,000+ simulated league-seasons):
- **Strategy spread:** no strategy's mean win% exceeds .530 or falls below .470;
  every strategy wins at least 4% of championships in 12-team leagues.
- **No must-own players:** no single card's ownership raises its team's
  title odds by more than 1.5x; the top 1% of cards by win impact are priced so
  that their win impact per $ is within 10% of the median card's.
- **Diversity:** the set of cards appearing on title winners spans at least
  60% of all draftable regulars; no card appears on more than 3% of title winners.
- **Era balance:** in all-era leagues, no era's players are over-represented on
  title winners by more than 1.25x their share of the player pool. (The pool
  itself is not evenly distributed: see D-047. The fix for a meta is price,
  not erasing history.)

Levers when a target fails: price (salary curve and per-card market feedback
from draft frequency), usage caps (PA/162 and IP/162), regression of small
samples, and era blend. The harness runs nightly once Phase 2 lands, and
pricing changes must pass it.

## 4. Ballparks matter, but not too much

- Real parks use measured factors (Coors Field 2019: +16% runs, Oracle Park
  -8%); they shape roster construction without dominating it.
- Balance-harness target: for an average roster, the choice of home park moves
  expected wins by at most 3 per 162; a roster fitted to its park may gain up
  to about 2 more. The custom park builder is bounded to the historical range
  of real parks, and its factors are regressed like real ones.

## 5. Fun, challenging, competitive; easy to use, deep and strategic

- Every setting has inline plain-English help and shows its consequence
  before saving ("this rotation needs 1,350 IP; you have 1,210").
- Depth is optional: sensible defaults and auto-draft for casual players;
  splits, usage caps, park fit, platoons, bullpen roles and manager tendencies
  for those who want them.
- CPU managers play competently (no free wins), with a difficulty setting.

## 6. Easy-to-understand stats and ratings

- **20-80 scouting scale** for every tool (50 average, 60 plus, 70 plus-plus,
  80 elite) plus an Overall, computed from the same card the sim plays
  ([RATINGS.md](RATINGS.md)).
- Stats show both raw and era-adjusted views, with plain-English tooltips
  ("OPS+ 160: 60% better than his league").

## 7. Unbelievably good drafting: filters and setup

- Filter on any stat, rating, era, league, position eligibility, handedness,
  salary, PA/IP, park fit, and computed metrics (era-adjusted OBP/SLG, WAR per
  $1M, runs saved per $1M). Saved searches, compare up to 4, draft queue,
  auto-draft with an explained strategy.
- Draft board shows roster holes and cap math live; the draft assistant explains
  value per dollar in plain English.
- Search returns in under 150 ms (p95) across all 117k player-seasons.

## 8. League and user stats as advanced and interesting as possible

- Standard and advanced stats for players, teams and users: wRC+-style and
  ERA- style indexes, WAR, WPA, leverage, clutch, run expectancy, park-neutral
  lines, splits by hand, home/road, month, leverage.
- **User (GM) career stats:** titles, win% over expected, draft value captured,
  trade value won, cap efficiency, head-to-head records, all-time GM rankings.

## 9. Incredibly good data visualization, everywhere

- Charts are a first-class part of every page, not an add-on: standings race,
  playoff odds (Monte Carlo of the rest of the season), win probability and WPA
  per game, run expectancy, ratings bars, salary-vs-value scatter (draft
  efficient frontier), park factor "shape" profiles, team fingerprints, era
  heatmaps, spray charts (engine emits hit zones from Phase 3).
- One chart system with shared color, type and interaction rules, legible on a
  phone, accessible (colorblind-safe, data tables behind every chart).

## 10. League history, awards and records

Awards parallel to MLB each season, plus our own:
- MVP, Cy Young, Reliever of the Year, Newcomer of the Year (first season in
  the league), Silver Slugger and Gold Glove by position, All-League first and
  second teams, Playoff and Series MVP, Comeback Player.
- **Manager of the Year:** wins over the preseason projection, adjusted for
  in-season roster changes.
- **GM / Executive of the Year:** wins added through the draft, trades and
  waivers relative to payroll.
- Statistical honors: batting and pitching triple crowns, the Iron Man, the
  Bargain of the Year (most WAR per $1M).
- League history: champions, records (single game, season, career), milestones
  (no-hitters, cycles, 50-HR seasons), franchise and GM pages, Hall of Fame for
  user GMs and their teams.

## 11. Look and feel

Vintage baseball (scorecards, pennants, letterpress programs, ballpark
scoreboards) meets classic video game (crisp pixel-era scoreboards and menus),
executed with modern precision: distinctly human, professional, high
resolution, fast and smooth on phones and desktops.
- Not "AI-generic": no gradient blobs, no emoji, no glassmorphism, no stock
  rounded-card dashboards.
- Pixel accents are used sparingly (scoreboards, line scores, small badges);
  body text and tables are set in highly legible type.
- Performance budget: first load under 2 s on mid-range phones, 60 fps
  scrolling on 1,000-row virtualized tables.
- Every screen is reviewed against a design checklist before it ships.
