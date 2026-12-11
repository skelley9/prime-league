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
| Defense | Phase 1 (range and arm by position) |

## Pitchers

| Tool | Measures |
|---|---|
| Stuff | Strikeout rate vs league |
| Control | Walk + HBP rate vs league (inverted) |
| HR Avoid | Home run rate vs league (inverted) |
| Contact Mgmt | Hits per ball in play allowed vs league (inverted) |
| Stamina | Absolute: outs per outing, 20 = one inning, 80 = nine innings |

## Overall

Linear in Prime Value (WAR per 162): 50 = a 2-WAR regular; 80 = the top 0.1% of
Prime cards (about two dozen seasons). Current build: 28 cards at 80, 291 at
70+, 1,834 at 60+.

Spot checks: Ichiro 2004 Contact 77; Tony Gwynn 1984 Avoid K 80; Rickey
Henderson 1982 Speed 80; Ty Cobb 1911 Contact 80 / Speed 79; Bonds 2001
Power 80 / Eye 80 / Contact 39 (a .266 BABIP that year); Greg Maddux 1995
Control 80; Nolan Ryan 1987 Stuff 77 / Control 43; Mariano Rivera 2008
Stamina 21; Walter Johnson 1913 Stamina 80.
