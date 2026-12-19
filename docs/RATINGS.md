# Ratings: the scout's 20-80 and the 0-100 ratings

Two scales, two jobs (D-147). Neither one drives the sim: the engine plays the
regularized rates the ratings are read from, so a rating can never disagree
with what a player does in games.

- **20-80, the scout's read.** A rough look, shown in fives the way scouts
  write them (55, 60, 70), at the league's Scout's grades level. Fielding
  grades show at every level (D-146).
- **0-100, the video-game ratings.** Precise percentiles for every skill,
  shown only where the league's commissioner turns on `draft.ratings` (and on
  the Players page with its toggle). See "0-100 ratings" below.

Every card carries tool ratings on the classic scouting scale: **50 is league
average, each 10 points is one standard deviation among regulars** (300+ PA or
400+ BF, all eras), clipped to 20-80. Read it like a scout: 60 is plus, 70 is
plus-plus, 80 is elite.

Ratings come from the same true-talent card rates the sim plays (real stats regularized over years and eras, [REGULARIZATION.md](REGULARIZATION.md)) (see
[VALUE_METRIC.md](VALUE_METRIC.md)), measured **against the player's own
league**. A 70 Power in 1915 and a 70 Power in 2001 are equally dominant
relative to their leagues; the league's era-blend setting decides how that
dominance carries into another era.

## Hitters

| Tool | Measures |
|---|---|
| Contact | Hits per ball in play vs league |
| Power | Extra bases per ball in play (2B + 2x3B + 3xHR) vs league |
| Eye | Walk + HBP rate vs league |
| Avoid K | Strikeout rate vs league (inverted) |
| Speed | Speed score: steal attempts, triples share, runs per time on base |
| Defense | Fielding runs saved per 150 games at each position (see Defense below) |

## Pitchers

| Tool | Measures |
|---|---|
| Stuff | Strikeout rate vs league |
| Control | Walk + HBP rate vs league (inverted) |
| HR Avoid | Home run rate vs league (inverted) |
| Contact Mgmt | Hits per ball in play allowed vs league (inverted) |
| Stamina | Absolute: outs per outing, 20 = one inning, 80 = nine innings |

## Defense

Every position a player played gets four 20-80 grades: **Defense** (all
fielding runs), **Range**, **Hands** and **Arm**. Source: Lahman's fielding
table (putouts, assists, errors, double plays, innings; catchers' steals and
passed balls where recorded). There is no zone data before the 2000s, so this
is a range-factor method with context and regression, in the spirit of Total
Zone and Defensive Regression Analysis ([etl/prime_etl/fielding.py](../etl/prime_etl/fielding.py)):

| Grade | Measures |
|---|---|
| Range | Plays made above an average fielder at the position in that league-season, over the same defensive outs, scaled by the team's balls-in-play rate (a strikeout staff leaves fewer plays). First basemen get credit for assists only. Not rated for catchers. |
| Hands | Errors saved: chances x league error rate - errors |
| Arm | Outfield assists above league; catchers: runners caught above league rate on the same attempts, plus passed balls saved |
| Defense | Range + hands + arm + double plays turned, in runs per 150 games |

Runs per event: range 0.30, error 0.50, outfield assist 0.45, caught stealing
0.60, passed ball 0.27, double play 0.35. Each rate is regressed like the
hitting cards: toward the player's own seasons at the position within three
years (weight 0.7^gap), then toward league average, so a hot month at short is
not a Gold Glove. The scale is set among qualified fielders (2,000+ outs) at
each position in the same decade and the decades either side (D-137): 50 =
average, 10 points = one standard deviation, so a grade means "how much
better than the gloves of his time", like the batting ratings. (One all-era
scale squeezed modern fielders, since range and errors spread far wider in
the 1880s.) Every rating is checked against the real line on each build:
see the Ratings section of `docs/DATA_AUDIT.md`. Lahman's main fielding table pools the outfield, so each outfield
spot is graded against the regulars who played mostly there (D-146): the
pooled runs, less that spot's typical regular, on that spot's own spread. An
average regular is 50 at every position, center field included (the pooled
scale had center fielders at 60 and corner men at 45, because the best gloves
are sent to center). A player is graded only at the spots he played
(Appearances). The card shows the grades at every scouting level, in the
order Glove (the whole package), Range, Hands, Arm, with the runs per 150
games each grade is worth in the sim.

Spread among regulars (runs per 150 games, 1 SD): 2B 10.7, SS 10.6, OF 9.8,
3B 7.2, 1B 4.5, C 3.5. Anchors checked on every build: Andruw Jones 1999 79,
Keith Hernandez 1984 76, Willie Mays 1954 73, Bill Mazeroski 1966 77, Ozzie
Smith 1980 77, Nolan Arenado 2015 80, Kevin Kiermaier 2015 79, Andrelton
Simmons 2017 70; arms: Pudge Rodriguez 1999 80, Johnny Bench 1972 76, Yadier
Molina 2013 73, Roberto Clemente 1967 73; Derek Jeter 2005 38.

Known limits: catcher steal data is partial for 1910-1959 (arm falls back to
passed balls and is regressed harder), and innings are estimated from games
where Lahman has none (mostly 1910s-1950s).

## Overall

Five points a win, as scouts and FanGraphs' future-value scale read it (D-147):
40 = a bench player (0 WAR per 162), 45 = platoon or utility (1), 50 = an
average regular (2), 55 = above average (3), 60 = an all-star (4), 70 = an MVP
candidate (6); above 6 wins it climbs half as fast, so 80 is a 10-win season.
The old scale was linear to the top 0.1% of cards, 3 points a win, and
crowded nearly every regular into 44-64.

## 0-100 ratings (D-147)

Each is a **percentile against regulars in history** (300+ PA for hitting and
running, 400+ batters faced for pitching), each measured against his own
league that season: 75 is better than 75% of them, 99 the top 1%. The tables
(101 quantiles per skill) are built from the season pool at data export and
ship in `meta.json`; `packages/draft/src/attributes.ts` reads a card against
them.

| Rating | From the card (against his league) |
|---|---|
| Overall | the 20-80 overall, against hitters or pitchers |
| Hit for average | hits per at-bat |
| Contact | hits per ball in play, homers aside |
| Avoid K | strikeouts per PA, fewer is better |
| Gap power | doubles and triples per ball in play |
| Home-run power | home runs per ball in play |
| Eye | walks and hit-by-pitches per PA |
| Speed | the speed score the engine runs with |
| Stealing | steal attempts per time on first, times success above 50% |
| Glove, Range, Hands, Arm | the 20-80 fielding grade at his main position as a percentile (it is already a standard score against regulars there) |
| Durability | games at a 162-game pace (99 is every day) |
| Strikeout stuff | strikeouts per batter faced |
| Control | walks and hit batters per batter faced, fewer is better |
| Keeps it in the park | home runs per batter faced, fewer is better |
| Weak contact | outs on balls in play |
| Stamina | outs per outing: 99 is nine innings, about 10 is one inning in relief |
| Workload | innings at a 162-game pace, against starters or relievers |

Checked on every test run (`packages/draft/test/attributes.test.ts`): Ruth
1927 power 97+, Bonds 2004 eye 98+, Gwynn 1994 hit and avoid-K 95+, Ichiro
2004 hit 95+, Henderson 1982 stealing 97+, Kingman 1979 avoid-K 25 or less,
Andruw Jones 1998 glove 97+, Jeter 2005 glove 20 or less, Pedro Martinez 2000
stuff 97+, Maddux 1997 control 95+; and the regulars spread across the scale
(about half above 50, 8%+ at 90 or more).

Spot checks: Ichiro 2004 Contact 77; Tony Gwynn 1984 Avoid K 80; Rickey
Henderson 1982 Speed 80; Ty Cobb 1911 Contact 80 / Speed 79; Bonds 2001
Power 80 / Eye 80 / Contact 39 (a .266 BABIP that year); Greg Maddux 1995
Control 80; Nolan Ryan 1987 Stuff 77 / Control 43; Mariano Rivera 2008
Stamina 21; Walter Johnson 1913 Stamina 80.

## Where the 0-100 ratings show (D-174)

When a league shows ratings, every list that names a player carries them in
one chip style (`apps/web/src/ui/Ratings.tsx`), colored on the same scale as
the 20-80 grades (a 50 rating sits on a 50 grade):

- the draft room's roster slots and the club page: the overall and the key
  skills (a hitter's contact, power, eye, speed and glove; a pitcher's stuff,
  control, home-run avoidance and stamina);
- the Manager's office (lineup and bench orders, rotation, bullpen) and trade
  rows: the overall alone, to keep tight rows tight;
- the player-season page: the overall and the key skills above the card.

In a dynasty a player is rated as he plays today: the chips read the card with
his in-season development (D-172) applied, so a rookie's ratings climb over
the summer.

Ratings are on by default in Dynasty, Sim vs CPU, Real Season and Manager,
where the club is the fun and made-up players have no real line to read.
Standard keeps them off (D-100: the GM game is about real stats); any
commissioner can switch them either way.

