# Draft tools: search, auto-fill, lineups

Code: [packages/draft](../packages/draft). Decisions: D-080 to D-084 in
[DECISIONS.md](../DECISIONS.md). Try it from a terminal with `pnpm autofill`
(examples in the README quick start).

## One search box

The box reads names, years and club-seasons together, and echoes back what it
understood so a misread is obvious.

| You type | It finds |
|---|---|
| `babe ruth` | every Babe Ruth card |
| `1986 red sox` | everyone who played for the 1986 Boston club |
| `86 sox` | both 1986 Sox clubs (Boston and Chicago) |
| `1984-86 tigers` | three Detroit seasons |
| `homestead grays` | every Homestead Grays season |
| `yanks 1961 maris` | Roger Maris on the 1961 Yankees |
| `red ruffing` | Red Ruffing (a name that looks like a club is read as a name) |

Every structured filter works alongside it: position eligibility, bats and
throws, salary, card wins, 20-80 grades, season and career games at a
162-game pace, age, era, league family. Club names here are factual labels for
real seasons, as in a record book; they are never offered as user team names.

## The GM's player browser (D-100)

In the app the draft room and the Players screen share one browser
([apps/web/src/ui/PlayerBrowser.tsx](../apps/web/src/ui/PlayerBrowser.tsx),
column registry in [apps/web/src/game/columns.ts](../apps/web/src/game/columns.ts)):

- **Every card in one scrolling table.** Only the rows on screen are drawn, so
  the full 117,786-card pool scrolls smoothly on a phone. The name column and
  the header stay put.
- **Key stats first (D-178).** The browser opens on a short view, Hitting:
  key stats (year, club, position, price, PA, OPS+, AVG, OBP, SLG, HR, SB, BB,
  SO, sorted by OPS+) or Pitching: key stats (price, IP, ERA+, ERA, W, L, SV,
  SO, BB, WHIP, sorted by ERA+), so a phone shows the price and the line that
  matter without scrolling sideways. The full lines are one tap away ("Full
  line").
- **The spot decides who is listed (D-198).** Tap a lineup or bench spot and
  the list shows the hitters who can play there; tap a pitching spot and it
  shows pitchers, with pitching columns. With no spot chosen, a switch picks
  Hitters, Pitchers or Everyone. Filters that mean nothing for that kind of
  player wait until you come back to the other. The rules are in
  [apps/web/src/game/browse.ts](../apps/web/src/game/browse.ts).
- **Who is a pitcher (D-199):** a pitcher by trade, a two-way man, or a hitter
  who pitched 10 innings or more at a season's pace. The lists, auto-fill, the
  roster rules, the staff and the price all use the same rule (`isPitcher`), so
  a first baseman's inning in a blowout never fills a spot in the bullpen.
- **When the CPU clubs draft (D-199).** Where clubs may share a player
  (Standard) they build when the league is made. Where a player can be on one
  club only (Peak, Dynasty) people pick first and the CPU clubs draft on
  Opening Day. A CPU club whose roster breaks a rule mends it by itself, and
  never keeps a season from starting unless it is too short to take the field.
- **On a phone** the season, position and club sit under the name, so the price
  and the first stats fit beside it.
- **Column views:** Batting (every counting stat, the slash line, OPS+, TB,
  GDP, HBP, SH, SF, IBB), Batting+ (ISO, BABIP, K%, BB%, HR%, BB/K, AB/HR,
  XBH, SB%, and the card translated into this league's era: OBP, SLG, HR, BB
  and K per 600 PA), Pitching (W-L, ERA, G, GS, CG, SHO, GF, SV, IP, H, R, ER,
  HR, BB, SO, WHIP, ERA+, FIP, BF, HBP, WP, BK, IBB), Pitching+ (per-nine
  rates, K%, BB%, K-BB%, BABIP, translated K/BB/HR per nine), and Bio & glove
  (birthplace, height, weight, debut, season number, games by position,
  fielding runs). Grades and Sim value views appear only when the league's
  scouting report allows them.
- **Sort on any column**; tap again to flip. Rate stats rank seasons with at
  least 150 PA or 50 IP first, so a 12-PA .500 hitter doesn't top AVG.
- **Filter on anything:** position, hitters/pitchers, era chips and year
  range, major leagues or Negro Leagues and each league, bats and throws,
  salary and age ranges, minimum PA and IP (with qualified shortcuts), and any
  number of stat rules ("OPS+ at least 140", "SB at least 30", "K% at most
  12"). Active filters show as chips you can tap off.
- **Saved searches** (on the device) and **CSV download** of the current list.
- The player card shows the whole real season as a stat line, bio, games by
  position, and every other season of the player in the pool; tap one to
  switch.

The one search box below still reads names, years and club-seasons.

## The draft room and the player card (D-177)

The room is laid out in the order you use it:

- **Header:** your club, a club picker to look at rivals, Club builder and Invite.
- **Road strip:** one line, "Step 3 of 4", with the four steps and every club's seat folded inside.
- **Scoreboard:** payroll, money left, roster, and real PA and IP against the minimums.
- **Two panes:** the players, and your roster. On a wide screen they sit side by side; on a phone a switch shows one at a time, and tapping an open spot jumps to the players who can play there.
- **Next:** one card that always says what to do next, with its button. A roster that fails a check gets the swap that mends it (D-198): "Find a workhorse" opens the starter with the fewest innings on affordable pitchers with the most, "Find an everyday player" does the same for plate appearances, "Find a bargain" for a payroll over the cap.
- **The roster:** auto-fill (a style and a Fill button; which spots, eras, price and surprise fold under "More options"), the roster split, open spots as small tiles in each group with a count ("Lineup 3/9"), filled spots as rows, and an Opening Day box that lists only the checks still failing, with the start button.
- **How it works** (playing time, the cap, stamina, scouting) sits at the bottom.

The player card is a card face over tabs:

- **The face:** a band in the league's color (AL red, NL navy, Negro Leagues gold, 1800s brown, made-up green), the headline number (OVR, OPS+/ERA+ or OPS/ERA by scouting level), name, club, age and hands, a scoreboard of the key line (AVG, OBP, SLG, HR, RBI, SB; or W-L, ERA, IP, SO, BB, WHIP), salary, playing time, rating chips when ratings are on, and a one-line bio.
- **Tabs:** the season as a grid of numbers (no sideways scrolling), ratings (20-80 and 0-100), fielding, and career.
- **The sign, replace and drop buttons** are pinned at the bottom of the sheet.

## Pool depth

Everyone with a playable season is carded. A league chooses how deep the pool
goes, in career games at a 162-game pace so short schedules (National
Association, Negro Leagues) count fully. Default 100.

| Career games at a 162 pace, at least | People |
|---:|---:|
| everyone | 23,882 |
| 50 | 13,973 |
| 100 (default) | 11,261 |
| 250 | 7,427 |
| 500 | 4,357 |
| 1,000 | 2,091 |

## Auto-fill

Fills whatever is open: one slot, a few, or the whole club. Locked players
stay; players taken elsewhere in the league are never picked; the cap is a
hard limit, and money is held back so slots you didn't ask to fill can still
be filled at the minimum.

How it spends: salary is convex in wins, so the filler works out the price of
a win at which the open slots would spend exactly the money left, and fills
each slot with the card that gives the most (wins at that slot + style lean)
per dollar at that price. Position moves are priced in (a shortstop at DH
gives back his positional credit); starters used in relief count at 45%.

Randomness: the **wildness** dial (0 to 1, default 0.35) chooses among the few
best values for each slot, never among the dregs. Wildness 0 always gives the
same club. Every result has a seed: share it and anyone gets the same club;
reroll and you get a different, still sensible one.

Each pick says why, for example "Power 70 · +3.1 wins for $12.4M" or
"moves over from SS".

### Styles

Up to two styles blend (Power Bats + Lefty Heavy = left-handed sluggers). A
style is a lean measured in wins, never a quota: a great right-handed bargain
still beats a poor lefty in Lefty Heavy.

| Style | Chip | What it does |
|---|---|---|
| **By the Book** (`balanced`) | Best value at every spot | No lean. Spreads the budget the way most winning clubs do and takes the best value at each position. |
| **Power Bats** (`power`) | Home runs up and down the lineup | Leans toward hitters with Power grades; puts more of the budget into the lineup. |
| **Speed Kills** (`speed`) | Runners, contact, pressure | Leans toward fast hitters who make contact and steal. Steals and extra bases matter more in low-scoring eras. |
| **On-Base Machines** (`obp`) | Walks, patience, traffic | Leans toward hitters with Eye grades and high on-base skills. |
| **Bat Control** (`contact`) | Put it in play | Leans toward hitters who rarely strike out and hit for average. |
| **Lefty Heavy** (`lefty`) | Left-handed bats and arms | Leans hard toward left-handed hitters (switch hitters count half) and left-handed pitchers. Strong in a park with a short right field; exposed to left-handed relievers. |
| **Ace Rotation** (`ace`) | Spend on starters | Moves money into the rotation and leans toward starters with Stuff and Stamina. |
| **Lockdown Bullpen** (`pen`) | Shorten the game | Moves money into the closer and bullpen and leans toward relievers with Stuff. |
| **Strikeout Staff** (`gas`) | Missing bats | Leans toward pitchers with Stuff grades, starters and relievers alike. |
| **Control Artists** (`control`) | No free passes | Leans toward pitchers with Control and home-run avoidance. |
| **Stars & Scrubs** (`stars`) | Two or three superstars, minimum everywhere else | Picks three slots at random and pours the budget into them; the rest go near the minimum. Stars cost a premium per win, so this is a bet on the stars. |
| **No Weak Links** (`depth`) | Solid 1 through 26 | Spreads the budget flat so there's no hole in the lineup, rotation or bench. |
| **Moneyball** (`moneyball`) | Wins per dollar | Stars cost a premium per win, so this spreads money where wins are cheapest and leans toward walks and on-base skills. |
| **Time Machine** (`time`) | One decade, rolled at random | Rolls a decade from the seed and leans hard toward it. Reroll for a different decade. |
| **Hometown** (`hometown`) | One franchise, any era | Leans hard toward players who played for one franchise, in any season. Pick the franchise or let the seed choose. |
| **Barnstormers** (`barnstormers`) | Negro Leagues stars | Leans hard toward the Negro Leagues and the independent Black clubs before them. |
| **Young Guns** (`young`) | 25 and under | Leans toward seasons played at age 25 or younger. |
| **Graybeards** (`vets`) | 33 and over | Leans toward seasons played at 33 or older. |
| **Wild Card** (`wild`) | A new identity every roll | Rolls two random traits and leans toward them. Every reroll is a different club. |

### Fill from a club, an era or a league

Any search can be the source: "fill from the 1986 Red Sox" builds the club
from that roster, and a slot the filter cannot fill (no backup catcher, say)
goes outside it with a note.

### Hitters and pitchers apart (D-151)

In the draft room, auto-fill can fill every open spot, only the hitters or only
the pitchers; use one style for the club, or a hitting style and a pitching
style. With both sides open, "Money for hitters" (30-80%) sets the split: the
hitters' pass spends that share of the money left and the pitchers' pass the
rest. On the real pool the split lands within a point of what was asked.
"Only from" keeps the fill to one era (or the Negro Leagues) and "Most for one
player" caps any one salary; a spot the limits can't fill goes outside them,
with a note.

## Lineup card

Positions come from an exact search over assignments that maximizes wins at
each spot, honoring positions the manager locks; anyone out of position is
flagged with the cost. Batting order:

| Order | How |
|---|---|
| **The Book** (`modern`) | Best three hitters bat 1st, 2nd and 4th; the next two 3rd and 5th. Gets the most plate appearances to the best bats. |
| **Old School** (`classic`) | A table-setter leads off, a bat-control hitter 2nd, the best hitter 3rd and the slugger cleanup. |
| **Speed at the Top** (`speed`) | The two fastest on-base threats lead off, then the power. |
| **Zipper** (`zipper`) | The Book, then alternates left and right bats wherever it costs little, so a reliever can't face three lefties in a row. |

An optional platoon tilt uses the opposing starter's hand; batting spots can be
locked.

## Balance

`pnpm balance:styles` drafts one club per style into the same league (no
player on two clubs), plays a round robin and reports each style's win% against
the PRODUCT.md target band (.470-.530). Latest results are in
[BALANCE.md](BALANCE.md).
