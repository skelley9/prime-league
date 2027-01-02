# The season: schedule, playing time, stamina (D-094)

`packages/season` plays a league's whole season with the engine. It handles the
schedule, depth charts, who starts each day, rest and fatigue, and a
playing-time budget for every card. It also keeps standings and season totals.
The whole state is plain JSON, so a season can be stored after any day and
resumed exactly (tested).

```
createSeason(clubs, settings, seed)  ->  state
simDays(state, { days, context })     ->  state (plays the next N days)
table(state, among?)                  ->  standings with games behind, ties settled
runSeason(...)                        ->  a whole season in one call
```

## The question this answers

> Will a 900-PA season or a hot 30-PA season be unfairly good?

The answer has three parts. Each fixes a different half of the problem.

1. **Talent: every card is regularized** (D-041, D-049). A 30-PA hot streak is
   shrunk toward the player's neighboring seasons and then toward average. The
   less we saw, the harder it is shrunk. So a .450 hitter in 30 PA plays like
   the hitter he probably was, not like a .450 hitter. This was already true.

2. **Volume: every card has a playing-time budget.** Talent alone is not enough.
   A regularized 30-PA card can still be a good hitter, and without limits he
   would play 162 games, which the real player never did. With the league's
   playing-time cap, a card may play its real workload:
   - converted to a 162-game pace, so a 60-game Negro Leagues season or a
     60-game 2020 season is not punished;
   - capped at 750 PA and 260 innings, so a 1884 workload is not either;
   - multiplied by the cap (Standard: 1.25, so 25% over the real season);
   - scaled to the league's schedule.

   | Card | Real | Budget at 162 games, cap 1.25 |
   |---|---:|---:|
   | Everyday player | 650 PA | 812 PA (plays every day) |
   | 900-PA leadoff man (19th century) | 750 PA cap | 937 PA |
   | Half-time platoon bat | 300 PA | 375 PA (about 88 starts) |
   | 30-PA call-up | 30 PA | 37 PA (about 9 starts) |
   | Workhorse starter | 260 IP cap | 325 IP |
   | 70-inning reliever | 70 IP | 87 IP |

   A 900-PA season gains nothing past the cap: its rates are its rates, and the
   card can't play more than every game.

3. **Price: a card costs what it can actually give a club.** With a cap on,
   sim value counts only the share of a full job the card's budget fills. It
   also charges for the rest of that job. A 25-man roster has no free
   replacement waiting: the missing time goes to a bench bat or a tired arm
   playing past his own budget. That charge is `SHORTFALL` wins per full
   season of a job (hitters 2, starters 3, relievers 1.5; see the calibration
   below). So a 30-PA card
   with an MVP-level rate is priced near the minimum, as a pinch hitter. An
   everyday regular keeps his full price.

   Relievers are priced for how the season uses them (D-159): the daily
   manager gives the best arms more outs and the late, close innings, so a
   reliever's runs against average count twice (`RELIEF_LEVERAGE`, measured
   with `bench/price-audit.ts`).

The 30-PA card is still useful, as a pinch hitter or a platoon bat for a week.
He just isn't a free MVP, and he isn't worthless either.

## Playing time in the game

**The manager.** Each day the manager fills the depth chart from who is
available (`planDay`):

- **Budget.** A part-timer starts in proportion to his budget, spread over the
  season. He doesn't start while he is ahead of pace, and never past his budget
  while anyone else can play the spot. Pinch and platoon use comes out of the
  same budget.
- **Soft cap.** When no one else can play a spot, the player goes past his
  budget and plays tired: about 10% worse (more strikeouts, fewer walks, hits
  and homers; mirrored for a pitcher). The log notes it. Drafting a thin bench
  or thin bullpen therefore costs games, not legality.
- **Platoons.** A bench bat replaces the starter against a pitcher's hand only
  when he is clearly better that day (a win per 162 games).

**Roster minimums.** Standard keeps the familiar 4,800 real PA and 1,200 real
innings. They are counted at a 162-game pace, so short-schedule seasons are
not punished. At a 125% cap they cover a season: 4,800 × 1.25 = 6,000 PA
against the roughly 6,200 a club bats in 162 games, and 1,500 innings against
1,458. Validation warns when the minimums and the cap can't cover a season,
and offers the cap that would. Hall of Fame Difficulty plays at 100% of real
playing time, so its minimums rise to 5,600 PA and 1,350 innings.

**CPU clubs** draft to the same rules:
- Auto-fill meets the minimums. It swaps in the cards that add the most real
  playing time for the least value until the club is legal, and its upgrades
  never drop the club below a minimum.
- A style's lean counts only for the share of the job a card can fill. A
  30-PA slugger brings his power to a week of games, not a season.
- A reliever stretched into the rotation is valued at half, as a starter in
  relief always was.

## Stamina and fatigue (on/off)

`rules.fatigue` is a league setting, on in Standard.

- **Starters** need four days of rest for a full start. On three days' rest
  one can go at 85% of his usual length, if no one else is rested. Otherwise
  the longest-rested reliever makes a spot start of 3 to 5 innings. Each
  card's stamina, its real innings per start, sets how deep he goes (D-085),
  and the engine's hook takes over from there.
- **Relievers** are unavailable after 30+ pitches yesterday, after pitching on
  each of the last two days, or after 60+ pitches in three days. The engine
  picks among the rest by role. A reliever ahead of his budget's pace is used
  less within his role.
- **Position players** need days off: catchers after six straight starts,
  everyone else after eighteen. An off day counts as rest.

- **In the playoffs (D-200)** nobody is given a day off, there is no
  playing-time budget left to save, and the rotation starts over: see "The
  playoffs" below.

With fatigue off nobody needs rest, a pure ratings game. With the cap at 0
nobody runs out of playing time. The two switches are independent. "No cap,
no fatigue" is the classic tabletop game where cards play every day.

## Scoring like the era (D-158)

A league of drafted stars is not an average league. In a CPU-built 12-club
Standard league the hitters who bat are about 10.5% better than average by
wOBA (their card rates against their own baseline), while the pitchers who
pitch are only about 1% better, so the odds-ratio matchup plays every game
against a much better lineup than the environment assumes: .359 wOBA and
5.88 runs a game against the modern environment's .334 and 4.85.

`calibrate(st, { clubs, context })` measures that at Opening Day. It plays a
30-day preseason of the real rosters on a copy of the season (its own seed,
no injuries), reads the league's per-PA rates of each outcome (K, BB, HBP,
1B, 2B, 3B, HR, out) and sets one multiplier per outcome to the
environment's rate over the league's, then plays a second round with them in
place and refines. Sacrifice bunts are in neither rate (D-201): counted in the
league's alone, they made every hit look scarcer than it was, and seasons full
of bunts hit 1 to 1.5% too well. The multipliers (each held to 0.5-2) live in
`SeasonState.calib`; `simDays` hands them to the engine as
`LeagueContext.calib`, which multiplies each outcome's weight on every plate
appearance. A constant per outcome is the same shift in odds for every
matchup, so who is better than whom is unchanged; the league just scores at
its environment's level, the level prices are set at. Playoffs carry the
regular season's multipliers.

| Standard league, 162 games | R/G | wOBA | K% | BB% | HR/PA | AVG |
|---|---|---|---|---|---|---|
| Environment (modern, neutral) | 4.85 | .334 | .230 | .085 | .0374 | |
| Uncalibrated | 5.88 | .359 | .179 | .104 | .0331 | .278 |
| Calibrated | 4.97 | .333 | .235 | .086 | .0355 | .251 |

Style bench (`style-check.ts --seeds 6`, add `--calib`): R/G 5.73 to 4.95,
style RMS 5.9 to 5.0 wins; Pen still leads (92) and value predicts wins
weakly (r 0.17 to 0.12), both still open.

New leagues play in the all-time average season (D-197,
[LEAGUES.md](LEAGUES.md)): over eight Standard seasons they scored 4.41 runs a
game for each club against the world's 4.37, hit .253 with home runs in 2.36%
of plate appearances (2.4%), and struck out in 16.1% (15.7%).
`packages/season/bench/leaders.ts` prints the league leaders of such seasons
next to the real leaders of the AL and NL since 1947.

A league setting, `rules.calibrate` ("Score like the era", on), turns it off; older saves
count as on but keep any season already under way uncalibrated. It costs
about half a second at Opening Day.

## Schedule

`makeSchedule` builds a balanced schedule for any number of clubs (odd counts
get a bye each round). It works in series of the league's length, plays one
game per club per day, and adds an off day after every two series. Any two
clubs take turns hosting, and every club's home games come out even: exactly 81
of 162 for 2 to 30 clubs (D-199). No trip or homestand is longer than four
series. When clubs times games is an odd number, somebody has to sit one out:
one club plays a game fewer, and standings go by winning percentage. The
schedule is stored in the save, so a change here never touches a season under
way.

**The next game (D-199).** The Season page opens with a ticket: the opponent,
the park, when it's played, how the two clubs stand against each other and both
probable starters (`apps/web/src/game/nextgame.ts`, `ui/NextGame.tsx`).
`probableStarters(state, club, days)` runs the same `pickStarter` as the day
itself, so the starters are right unless a roster or a rotation changes first.
It works in the playoffs too, and on Opening Day it lists what to do before the
first pitch.

## The calendar (D-100)

A scheduled league plays one game day at each sim time, `simsPerDay` a day
([apps/web/src/game/clock.ts](../apps/web/src/game/clock.ts)). The save keeps
`clock: { start, done }`: when the calendar started and how many sim times
have been played. Opening the league (and every 30 seconds while it is open)
plays `slotsBetween(start, now, simHours) - done` game days, then playoff days.
Buttons still play a day, a week, a month or the rest at once. Paces offered
in one tap: Real season (1 a day), Three a day, A week a day (7), Every hour
(24), or Manual.

Online, any member with a club plays what's due, not only the commissioner
(D-118). Sim times are read on the league's clock: `clock.tz` holds the
commissioner's UTC offset when the calendar started, so devices in other
time zones agree on what's due.

## Standings and ties (D-200)

`table` orders clubs by winning percentage. Clubs with the same record are
settled as the league's "Clubs with the same record" setting says
(`playoffs.tiebreak`): **who won between them** (the default) counts only the
games those clubs played each other, starts again among whoever is still
level, and falls back on run difference; **run difference** goes straight to
that. A tie in a division is settled by the division's own games. The Season
page says how a tie that matters was settled ("Same record: ..."), and so does
the news when the seeds are set. Seasons begun before D-200 have no setting and
go by run difference, as they did.

Seeds: division winners first, best record first, then the best of the rest.
(Until D-200 the winner of the first-listed division was always seed 1,
whatever its record.)

**What is settled (D-205).** [`apps/web/src/game/race.ts`](../apps/web/src/game/race.ts)
works out what no result left on the schedule can change. In the standings `y-`
has won its division (or the league, without divisions), `x-` is sure of a playoff
spot and `e-` can't get one any more. Clubs that could still finish level are left
open, since a tie goes to the tiebreaker. The magic number is how many more of the
leader's wins and the runner-up's losses, in any mix, settle the race.

## The wire and the paper (D-164, D-205)

After each game day [`wire.ts`](../apps/web/src/game/wire.ts) scores what the
box scores and the play-by-play hold: each game puts forward its best line, and the
day adds races won and lost, streaks and round numbers. The best three run, and
anything worth 85 or more always does; a person's club is worth 15 more. Players'
days worth 50 or more go in the almanac whether they were printed or not. The
paper's front page is the biggest news of the last three days, or the closest story
in the best race. The day trades close is news too; the calendar counts down to it
from three weeks out, and `deadlineDay` is always a day with games on it.

**Skippers.** Every CPU club has a made-up skipper (`skippers.ts`), worked out from
the league's seed and the club, so every device agrees and nothing is stored. A
skipper who loses more than 60% of the games, or finishes alone at the bottom of the
league, is gone by the next season. They can win Manager of the Year; nothing in the
games depends on them.

## The All-Star Game (D-206)

Played the night of the halfway day, in a league of at least six clubs and 40 games
that hasn't turned it off ([`allstar.ts`](../apps/web/src/game/allstar.ts)). `starDay`
runs after each game day: it names the sides about a week ahead (five or six game
days in a 162-game season) and plays the game on the night.

- **The sides.** Regulars are split at their middle year, by the cheapest of: how far
  from the middle the line is (dear past a tenth), spots nobody can fill, and how far
  apart the two sides' salaries are. Without 25 years between the 10th and the 90th
  percentile, or with a quarter of the regulars made up, they are split by age.
- **The votes.** A player's case is his WAR so far (a pitcher's as Cy Young voters
  see it), plus, for the nine starters, what his salary says he would have done by
  now. A traded man's old club counts. On the night a hurt man's place goes to the
  next best at his spot, and a traded man wears his new shirt.
- **The game.** With the DH and without a runner in extra innings, in the host's
  park, through `simulateGame` with planned substitutions (`TeamInput.swaps`). Its
  box and replay are kept and sent like any other game's, under the key
  `<league>:s:0`. It never touches `save.season`.
- **Afterwards** `save.star` holds both sides, the score and the MVP until the next
  season, when the archive keeps a line of it (`SeasonRecord.star`).

## The Hall of Fame (D-115, D-207)

Opened when a new season does ([`hall.ts`](../apps/web/src/game/hall.ts)). A career is
what a player did for one club in this league: every archived season keeps a line for
each player worth 0.5 WAR or more. He can go in after two seasons with 15 WAR scaled
to 162 games, or 10 with an MVP or a Cy Young. At most three go in each winter, the
best first, an award counting 5 WAR; the others wait in line, and a better career can
pass them. A manager (a person, never a CPU club) goes in with three championships, or
five seasons at .600. `ballot()` lists who is in line and who is close.

## The playoffs (D-179)

The playoffs play one game day at a time: every live series plays its next
game, the higher seed hosting games 1-2 and 6-7 of seven (2-2-1 for five,
1-1-1 for three), and a tie is replayed the next day.

**Days off and starters (D-200).** The playoffs open after five days off, so
every club can start its ace. There is a day off before each round, and one to
travel when a best-of-five or longer changes parks (`nextPostDay`). Nobody
waits his turn: the first man in a club's rotation who has had his four days
starts (`pickStarter` with `playoffs`). A manager whose starters go on three
days' rest gets the ace back sooner, at 85% of his usual length and tired by
half the full penalty for each day he's short (`SHORT_REST`). Before this the
playoffs played every day and went on with the regular season's turns, so a
fifth starter could open the final. Playoffs under way when the rule arrived
finish the old way.

The commissioner can:

- **Watch the next game**, theirs if their club is still alive, or any
  series' next game from its card in the bracket. The live screen shows the
  round, the game number and the series count, and when it ends offers
  "Watch the next playoff game" and "Back to the playoffs".
- **Play a day, the round** (`simPostRound`: every series in the current round
  decided) **or the rest**.

The bracket shows every round from the first day: rounds still to come are
empty slots ("Waiting on the semifinal"); each series has win pips, its
status ("Owls lead 2-1") and every game's score, which opens its box score.
`nextPostGames(save)` says who is home in each series' next game.

## Rivalries and divisions (D-183)

Every pair of clubs has a heat from 0 to 100 (`apps/web/src/game/rivals.ts`),
rebuilt from the save so every device agrees:

| What | Heat |
|---|---|
| Same town (within 25 miles) | 34 |
| Farther apart | 34 x e^-(miles - 25)/300: 26 at 100 miles, 14 at 300, 5 at 600 |
| Same state | +6 |
| Same division | +14 |
| Two clubs run by two people (D-204) | +24, or 72 / (people - 1) in a league with more than four of them |
| A manager picks the other club | +35 (and it is always at least Heated) |
| Close games (one run, extras or a walk-off) | +0.8 each, +0.7 more per walk-off, at most 10 a season |
| One club wins 75% of 8 or more meetings | +4 |
| Within 3 games near the top (this season, scaled by how much is played) or 4 (a past season) | +7 |
| A playoff series | +14, +6 if it went the distance, +6 if it was the final |

Past seasons count 0.75 times as much for every season since. Tiers:
Simmering (20), Heated (35), Bad blood (55), Blood feud (80). A rivalry is
named for its towns (the Seattle-Tacoma Series, the Springfield Crosstown
Classic, the Battle of Texas), for October (an October Grudge), or the
nicknames (a War inside a division once there is bad blood); a manager can
rename it.

**Divisions by geography** (`basics.divisionsBy`, default "geography"): at
Opening Day clubs are sorted west to east and cut into equal groups (West and
East; West, Central and East; four quadrants). Before Opening Day the League
page previews them. Clubs without a home town fill out groups last; with
fewer than half the clubs homed, club order is used. **Home towns
(D-183, D-196, D-204):** on Opening Day every club without a home town gets a
real city, near the clubs that have one (one crosstown neighbor when a city
sits within 30 miles) or across the country, and keeps its name. A person's
club named for a city gets that city (the Toledo Tomcats go to Toledo), and
its manager can still swap the town for their own that season
(`Place.late`): the map, neighbors and crowds follow at once, the park's air
and the division stay. Before Opening Day the commissioner can place the CPU
clubs from the League page, renamed for the town if wanted. A league of real
clubs has no map.

**Who comes first.** The Season page lists the viewer's own rivalries, then
friends against friends, then the hottest of the rest, four at a time; the
paper prefers two people's clubs the same way and tells one story a pair.

Heat is color, never a game effect: rivalry games draw up to 25% more fans
(by the heat at Opening Day) and make the paper's Rivalries section. The
"Rivalry" tag on the scoreboard and in the live game is for a pair a manager
picked, a pair at Heated or above, and two people's clubs in a league with at most
four of them (`flagged`, D-205): a tag on every second game said nothing. The archive keeps each
season's head to head, playoff meetings and divisions.

## Injuries (D-113)

Off by default (`rules.injuries`). Each game rolls injuries from its own
seeded stream, so a league with injuries off plays exactly as before. The
daily manager never plays an injured player; if no healthy player can fill a
spot he plays hurt and the log says so. Rates and lengths are in
[packages/season/src/injury.ts](../packages/season/src/injury.ts). Bench
(`packages/season/bench/injuries.ts`, 4 seeds, 48 club-seasons): 9.2
injuries a club (5.0 pitchers), median 11 game days out, 1.5 of 25+ days and
0.29 season-ending a club, 158 player-days lost; runs per game 5.70 with and
without; mean |wins on − off| 6.7.

## League analytics (D-100)

Every number on the Stats page comes from this league's own box scores
([apps/web/src/game/analytics.ts](../apps/web/src/game/analytics.ts)):

- **Batting runs**: linear weights (BB .33, HBP .34, 1B .47, 2B .78, 3B 1.09,
  HR 1.40) with the value of an out fit so the league's total equals its
  runs; above average they sum to zero in any run environment.
- **Park factors**: each club's home runs per game over its road runs per
  game, regressed toward neutral by home games / (home games + 81), applied
  half home, half road.
- **wOBA** (scaled to league OBP), **wRC+** and **OPS+** (park-adjusted).
- **FIP** with the league's constant, **ERA+**, **FIP-**, LOB%, BABIP.
- **WAR**, FanGraphs-style, sized to the league: 1,000 WAR per 2,430 games,
  57% to hitters; runs per win = 9 x R/IP x 1.5 + 3. Hitters: batting +
  stolen-base runs + fielding runs + positional adjustment + replacement.
  Fielding runs (D-142) are the runs the engine plays from the fielder's
  Defense grade at his position (`defRuns`, per 150 games) for the games he
  started, centered so the league sums to zero. Pitchers: FIP-based
  with a dynamic runs per win and replacement at .12 (starters) / .03
  (relievers) wins per nine.
- **Award races**, live all season: MVP (D-142: WAR, less 15% of pitching
  WAR, plus team (pct - .500) x 12 clamped to -1.5..+2.0, plus 1.0 for a
  playoff spot and 0.5 more for the best record, plus a sixth of WPA; the team
  terms grow with the share of the season played), Cy Young (half FIP WAR,
  half runs-allowed WAR, plus a quarter win in a playoff spot), Reliever of the Year, Rookie of the Year (cards from a
  player's debut season), the Time Traveler Award (best card from 1919 or
  before), Silver Sluggers by position, the Triple Crown, Manager and
  Executive of the Year.

Measured over three seeded Standard seasons (`m1`-`m3`): total WAR is 0.965,
0.968 and 0.970 of the 1,000-per-2,430 target, with 55% to hitters; runs per
win 11.7-12.0; park factors 0.83-1.22. Club WAR correlates with wins at
r = 0.70-0.77 without fielding runs; with them (D-142, 8 seeds `w0`-`w7`)
r = 0.745 against 0.696 without, and the Pythagorean record 0.887. The rest
is a season's luck and sequencing, which WAR leaves out by design. MVP winners had 10.0-13.0 WAR in a league scoring
5.7-6.0 runs a game.

## Splits (D-130)

Every player's sim stats are kept by situation as games are played
(`SeasonState.splits`, `packages/season/src/splits.ts`): vs left- and
right-handed pitchers (pitchers: vs the side the batter hit from), bases
empty, men on, scoring position and late and close (counted by the engine
plate appearance by plate appearance, `recordSplits`), plus home, away and
month (a real calendar from April 1). Every group adds up to the season line
(tested). The web app shows them on each player's season page, the club page
and the Stats screen's Splits table.


## Record splits (D-134)

Each game summary keeps its starting pitchers and line score (`sp`, `ls`), so
`clubRecords` (`packages/season/src/records.ts`) can cut a club's record:
home and away, by the opposing starter's hand, one-run games, 2+ runs, blowouts,
extra innings, low- and high-scoring games, who scored first, the score after
six innings, by month and by opponent, each with the Pythagorean record. Each
group of rows covers every game once (tested). The club page shows it with a
season-path chart: games over .500, with each game's margin as a bar.

## Checks

- Unit tests (`packages/season/test`): schedule balance for 4, 7 and 12 clubs;
  a schedule for 2 to 15 clubs at ten season lengths and series of 1 to 4;
  budgets; a 30-PA star capped against uncapped; starters on short rest under
  5% of starts; no reliever three days running; catchers rest; R/G in range;
  JSON resume equals a straight run; better clubs finish higher.
- `packages/draft/test/usage.test.ts`: budgets, pace scaling, the shortfall
  charge, hitters' mop-up innings not charged, and auto-fill meeting the
  minimums.
- `bench/real-season.ts` plays a full season on the real pool with
  auto-filled clubs. It prints scoring, the most-used players against their
  budgets, and how often a manager had to break a rule.
- `bench/style-check.ts` runs several seeded seasons per shortfall setting. It
  prints wins by auto-fill style, past-budget events per game, and how well
  priced value predicts wins.

## Calibration of the shortfall charge

`bench/style-check.ts`, 6 seeded seasons per setting, 12 auto-filled clubs in 12
styles, real pool, Standard rules (162 games, cap 1.25, fatigue on):

| Shortfall (bat / starter / reliever) | Past-budget plays per team-game | Spread of wins by style (RMS) |
|---|---:|---:|
| 0 / 0 / 0 (availability only) | 0.84 | 7.5 |
| 1 / 1 / 0.7 | 0.40 | 6.3 |
| 1.5 / 2 / 1 | 0.40 | 5.5 |
| **2 / 3 / 1.5 (chosen)** | **0.31** | **5.3** |

Before this work, auto-filled clubs started 3-PA cards for 700 PA. Now every
club meets the minimums, and the remaining past-budget plays come almost all
from deliberately thin rosters (Stars and Scrubs, Ace Rotation).

**Open item.** Across those seasons a priced win buys about half a real win
(slope 0.43-0.72). The value model spreads clubs further apart than the
season sim does. That is a calibration of sim value (D-085) for usage leagues,
next on the balance list.

## Win probability and WPA (D-135)

`winExp(inning, top, outs, bases, homeLead)` in `packages/engine/src/winexp.ts`
gives the home club's chance to win, built from the engine's own run
distribution by base-out state (`bench/win-exp.ts` regenerates it; rerun it if
scoring changes a lot). With `recordSplits` on, each plate appearance credits the
batter and charges the pitcher with the change (`BatLine.wpa`, `PitLine.wpa`),
and the season adds it up in `splits[id].bat.wpa` / `.pit.wpa`. Play-by-play
events carry `we`, the win expectancy after the play, for the charts. RE24
(`runExp`, `BatLine.re24`) is kept the same way: runs scored plus the change
in run expectancy over each plate appearance.
