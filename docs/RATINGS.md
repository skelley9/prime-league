# Ratings (20-80 scouting scale)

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
each position across all eras: 50 = average, 10 points = one standard
deviation. Lahman's main fielding table pools the outfield, so the OF grade
is listed at each of LF, CF and RF where the player had games there
(Appearances); a player is not graded at an outfield spot he never played.

Spread among regulars (runs per 150 games, 1 SD): 2B 10.7, SS 10.6, OF 9.8,
3B 7.2, 1B 4.5, C 3.5. Anchors checked on every build: Andruw Jones 1999 78,
Keith Hernandez 1984 75, Willie Mays 1954 74, Bill Mazeroski 1966 73, Ozzie
Smith 1980 71; arms: Pudge Rodriguez 1999 80, Johnny Bench 1972 80, Roberto
Clemente 1967 68; Derek Jeter 2005 37, Mike Piazza 1997 33.

Known limits: catcher steal data is partial for 1910-1959 (arm falls back to
passed balls and is regressed harder), and innings are estimated from games
where Lahman has none (mostly 1910s-1950s).

## Overall

Linear in Prime Value (WAR per 162): 50 = a 2-WAR regular; 80 = the top 0.1% of
Prime cards (about two dozen seasons). Current build: 28 cards at 80, 291 at
70+, 1,834 at 60+.

Spot checks: Ichiro 2004 Contact 77; Tony Gwynn 1984 Avoid K 80; Rickey
Henderson 1982 Speed 80; Ty Cobb 1911 Contact 80 / Speed 79; Bonds 2001
Power 80 / Eye 80 / Contact 39 (a .266 BABIP that year); Greg Maddux 1995
Control 80; Nolan Ryan 1987 Stuff 77 / Control 43; Mariano Rivera 2008
Stamina 21; Walter Johnson 1913 Stamina 80.
