# Dynasty: player development and generated players

A dynasty league keeps going season after season, so its players have to age,
and new players have to come in. This page covers the model that does both
(D-162, `packages/draft/src/dynasty/`) and how it measures against history.
The bench prints every number below:

```sh
npx tsx --conditions @prime/source packages/draft/bench/dynasty.ts --n 1500
```

## How a player ages

### What history says (`aging.ts`)

For every pair of real seasons a player played back to back, the model takes
the change in his true-talent card from one year to the next, by his age:

- each outcome's log-ratio to his own league (K, BB, HBP, 1B, 2B, 3B, HR), so
  era and league drop out;
- his speed, a starter's outs per start, and his Defense grade at his position.

Each pair is weighted by the smaller of the two seasons' playing time, and the
means are smoothed across neighboring ages. The model is built in the browser
from the season pool in about 0.7 seconds.

Measured, every season since 1871:

| Age | Hitter K | Hitter BB | Hitter HR | Speed | Pitcher K | Defense |
|---|---|---|---|---|---|---|
| 22 | -0.053 | +0.037 | +0.038 | +0.003 | -0.021 | +0.41 |
| 26 | -0.022 | +0.015 | +0.000 | -0.034 | -0.023 | -0.17 |
| 30 | -0.003 | +0.004 | -0.033 | -0.045 | -0.035 | -0.64 |
| 34 | +0.009 | -0.002 | -0.052 | -0.044 | -0.032 | -0.90 |
| 38 | +0.019 | -0.020 | -0.068 | -0.037 | -0.046 | -0.75 |

Young hitters cut strikeouts and add walks and power. From the late 20s
everything fades: power first, then speed and glove. A hitter's value peaks at
**27** (the one-year WAR change crosses zero).

This is the "delta method". It sees only players who came back, so it
understates decline a little: the ones who fell off a cliff retired.

**Lasting change.** Much of a season-to-season change is noise in measuring
each season, a change that undoes itself the next year. From three seasons in
a row, the lasting variance is var(change) + 2 cov(change, next change). Only
19-35% of a hitter's change in an outcome lasts, and 18-41% of a pitcher's.
A dynasty draws only the lasting part.

**Retirement.** History's share of players who came back within two seasons,
by age and by quality (under 0, 0-2, 2-4, 4+ WAR per 162):

| Age | < 0 | 0-2 | 2-4 | 4+ |
|---|---|---|---|---|
| 24 | 71% | 79% | 97% | 98% |
| 30 | 51% | 76% | 98% | 99% |
| 34 | 41% | 71% | 95% | 100% |
| 38 | 27% | 58% | 92% | 96% |

### Traits (`develop.ts`)

Every player in a dynasty carries traits:

- **Peak.** The age of his best seasons.
- **Decline.** The age his fade starts, at least his peak.
- **Growth.** How fast he improves before the peak; 1 is history's pace.
- **Fade.** How fast he declines after it.
- **Swing.** How far one season can move him.

A real player's traits come from his own career:

- His peak is the average age of his seasons within 80% (or 1 WAR) of his
  best.
- His decline starts after the last of those seasons.
- Growth and fade compare his rise and fall with history's pace of about 0.3
  WAR a year.

Each league jitters these traits a little: in one league a player peaks a year
early, in another he fades a little faster. That way no two dynasties age him
the same way.

### One offseason

A real player's change in a season is half his real arc and half history:

- **His real arc.** While his real career lasts, this is the change from this
  real season to his next one. A short next season counts for less: under 400
  PA (or batters faced), its weight shrinks toward 0, because a short season's
  card is mostly regressed to average.
- **History.** The average change at his age, moved to his own peak and
  decline ages and scaled by his growth or fade.

Then comes a random swing:

- Its size is history's lasting spread at his age.
- It is scaled by the league's randomness: 0 is by the book, 1 is history,
  2 is wild.
- It is also scaled by his own swing trait.

A player who outlives his real career ages by history alone.

Measured, every pair of hitter seasons since 1960 with 300+ PA in both: the
mean one-year WAR change by age, real against the model's history half (no
randomness).

| Age | 21 | 23 | 25 | 27 | 29 | 31 | 33 | 35 | 37 |
|---|---|---|---|---|---|---|---|---|---|
| Real | +0.53 | +0.28 | +0.18 | -0.07 | -0.16 | -0.34 | -0.34 | -0.46 | -0.52 |
| Model | +0.50 | +0.25 | +0.11 | -0.10 | -0.27 | -0.34 | -0.37 | -0.42 | -0.50 |

The model is within about 0.1 WAR of history at every age. It runs a little
steep at 28-30 and a little gentle past 37.

### During the season (D-172)

A year's change doesn't all wait for the winter. With `dynasty.inSeason` on
(the default whenever players develop), each player's whole change into next
season is worked out the first time the season passes a checkpoint. It is the
offseason's own draw, seeded by the player and the season, so the two always
agree. Then a share of it shows during the season:

- **Checkpoints** fall at a quarter, half, three quarters and the end of the
  regular season's game days (about every six weeks of a full season).
- **Half the change** shows by the last day, in even steps (an eighth, a
  quarter, three eighths, a half). The winter finishes the move to exactly the
  card he becomes.
- **What moves:** his batting and pitching rates (the year's log-ratio change
  per outcome, applied to his priced card), his speed and steal attempts, and
  his value. Fielding grades move only in the offseason.
- **What stays:** his card id, his stats so far and his salary. Contracts are
  set for the season; the offseason prices him again.
- **The season plays him as he is today** (`form.ts` `formCard`, applied in
  `seasonClubs`), the playoffs included. A player who joins a club mid-season
  is picked up at the next checkpoint.
- **News:** each checkpoint prints a development report (the league's top
  three risers and faders by overall, and each person's club's biggest
  movers). The player page says how far he has moved since opening day.

In a 30-game test season, the six biggest movers changed 4 to 7 overall points by
the season's end: a 24-year-old 40 to 44, a 22-year-old pitcher 40 to 33.

### Ratings

A grown or generated card is graded like a real one. The ETL grades every
card with one linear scale per rating (`etl/prime_etl/value.py`).
`ratings.ts` fits the same lines back from the real cards. Re-grading every
real card from its rates matches the ETL's own grades to within 0.04 points
on average.

## Generated players (`prospects.ts`)

There are three kinds, and a league sets the mix:

- **Real.** Built on a real player's career, attribute by attribute.
  - His ceiling is the average of that player's three best seasons, in modern
    units, nudged by 0.12 of the modern spread per outcome.
  - His traits are that career's.
  - He gets his own name. The scouting report says who he is built on.
- **Random.** Every attribute is drawn from the modern talent spread (AL/NL
  since 1990), with the real correlations between attributes. His quality
  comes from a tier drawn to match the real-template classes.
- **Mix.** Half of each, with the spread kept.

A prospect is drafted at 18 to 22 (most at 21-22). He starts raw: below his
ceiling by history's growth from his age to his peak, plus some rawness. Then
he grows toward his ceiling at his growth pace. At his peak he stays near it:
35% of any gap closes each season, so a lucky year partly wears off. Names
are common given names and surnames, never one a real player in the data
carried.

Measured, 1,500 prospects of each kind, grown to retirement with history's
retirement odds from age 23. The table compares the best season of those who
lasted 3+ seasons with the best season of real careers of 3+ seasons, in WAR
in a 2019 AL environment.

| | p10 | p50 | p90 | 2+ WAR | 4+ WAR |
|---|---|---|---|---|---|
| Real careers, hitters | 0.5 | 2.5 | 5.4 | 62% | 24% |
| Real-template hitters | -1.7 | 1.6 | 6.5 | 44% | 27% |
| Random hitters | -2.0 | 1.3 | 6.3 | 43% | 25% |
| Mix hitters | -2.4 | 0.9 | 6.2 | 37% | 21% |
| Real careers, pitchers | 0.2 | 2.2 | 5.5 | 54% | 25% |
| Real-template pitchers | -0.5 | 1.8 | 5.0 | 48% | 22% |
| Random pitchers | -0.8 | 1.6 | 4.8 | 46% | 21% |
| Mix pitchers | -1.0 | 1.6 | 5.4 | 45% | 24% |

About 57-66% of prospects last three seasons. Pitchers match history within
about 0.5 WAR at every percentile. Hitters match the share of 4+ WAR peaks
but spread wider at both ends, and mix hitters run about half a win low at
the median.

Random hitters used to draw the full modern spread, and their top tail ran
long: p90 7.8 and 30% at 4+ WAR (D-162). A made-up league showed it plainly,
with random hitters at 14 and 17 WAR. They now draw three quarters of the
spread from a slightly higher tier, and match real-template hitters within
0.3 WAR at every percentile (D-166). At 4,000 a kind: random p50 1.5 and p90
6.4 against 1.7 and 6.6.

A random hitter's bat is also centered on what real regulars at his position
hit (`posBat`, 0.85 of the way: all the way ran first basemen's tail long).
Before, a random shortstop hit like any regular and a random first baseman
had to make up a first baseman's positional penalty with an average bat. Mean
best season (WAR, 300 a position, real template against random):

| | C | SS | 2B | CF | 3B | 1B | LF | RF |
|---|---|---|---|---|---|---|---|---|
| Real template | 3.1 | 1.8 | 1.6 | 2.3 | 2.6 | 2.5 | 2.5 | 2.5 |
| Random, before | 3.2 | 2.5 | 2.1 | 2.2 | 2.3 | 0.9 | 1.5 | 1.0 |
| Random, now | 2.8 | 1.4 | 1.4 | 1.6 | 2.7 | 2.5 | 2.0 | 1.9 |

Random outfielders still run about half a win below real ones (open item).

Part of the spread is the comparison itself: a real career that lasted three
seasons was good enough to stick. History's retirement odds, by contrast,
keep about 60-70% of below-replacement players around each year.

Two constants are tuned on this bench:

- `SWING.bat = 0.5`: hitters draw half of history's measured lasting swing.
  True-talent cards share a prior from year to year, which makes the measure
  run high.
- `RANDOM_TIER`: the quality of random ceilings (`mean`, `sd`) and, for
  hitters, how much of the modern spread they draw (`spread` 0.75).

## The league: a custom dynasty (D-163)

The Dynasty mode in the new-league menu is a Sim League that goes on year
after year (`apps/web/src/game/dynasty.ts`, `apps/web/src/ui/Dynasty.tsx`).

| Setting | Default | What it does |
|---|---|---|
| `dynasty.carry` | all | Every club keeps its whole roster, or only its best `keepers`. |
| `dynasty.agingCards` | on | Players develop: a year older every offseason, by the model above. |
| `dynasty.rookieRounds` | 3 | Rounds of the rookie draft; 0 is none. Needs `roster.reserve` of 1+. |
| `dynasty.prospects` | blend | Prospects built on real careers, random, a mix of the two, or a blend of all three. |
| `dynasty.devRandom` | 1 | How far a player's year can stray from his arc; also how far the league jitters each real player's traits. |

Each player is on one club at most (`pool.duplicates` perLeague), since the
league follows each person.

**The offseason** (`openDynastySeason`), when the commissioner starts the next
season:

1. The season goes into the record book, as in any league.
2. Keepers, if the league uses them: the best by sim value.
3. Retirement: from age 30, history's odds that a player his age and quality
   comes back. Before 30, not coming back in the record books is mostly a trip
   to the minors, so the club keeps him.
4. Every rostered and reserve player becomes a card of his own one year older,
   `person~season`. A Peak card carries over unchanged.
5. A rookie class of (rounds + 1) x clubs prospects. Each gets a scouting
   report of his potential: the sim value of his ceiling in this league's
   environment, plus noise of about half a win.
6. The pool is priced again (grown players are worth what they are now), the
   CPU clubs make their picks and call up reserves who beat their worst
   eligible starter by half a win. They fill their open spots on Opening Day,
   after the people have signed theirs (D-199); in a real league at once.

**The rookie draft** is in the draft room: worst record first, one pick a club
a round, into the drafting club's reserve, outside the cap. A person picks,
lets the scout pick, or passes; the season can't start until the draft ends.
In a league with friends the draft moves on every phone as each pick lands.
Undrafted prospects stay in the pool as free agents.

**The reserve**: call a player up into any slot he can play (the man he
replaces goes down if there's room, or is let go), or release him.

**On screen**, a dynasty player has no real year: his label is "Name (30)",
his card says "season 3, age 30" and shows his grades at every scouting level,
and a grown real player's stat line is labeled as the real season he grew
from.

## Real-league dynasties (D-165)

The Dynasty mode asks what kind of dynasty to play:

| Kind | `real.mode` | Season 1 |
|---|---|---|
| Custom league | off | A Sim League of your clubs and CPU clubs. |
| Run a real club | manage | A real league-season; you run one real club with its real roster. |
| Your club, real league | join | A real league-season; your drafted club takes one club's place. |

From season 2 a real league goes on as its own history:

- A club's real record was that one season's, so it is dropped: there is no
  "Real" column and no record to beat.
- A real club signs free agents from its league that season (anyone who
  played in it and is on no roster) and the league's undrafted prospects,
  never from another era. A person's created club still drafts from any
  season, under the cap.
- A league-season runs short as its players retire, of pitchers and catchers
  first. Each offseason, if fewer than 3 unsigned pitchers and 2 hitters per
  club are left, or fewer than half a club's worth of free players at any
  position (a club's worth at catcher), made-up journeymen (23 and older)
  make up the floor (D-167). The 1927 AL's second season: 6 pitchers and 48
  hitters still unsigned, 25 journeymen. Before, auto-fill reached into
  another era when the league ran dry: a 1980 starter, a 1957 catcher.
- A CPU club calls up a prospect only if the roster still meets the real PA
  and IP minimums: prospects' flat innings in place of real arms left one
  full roster 95 innings short, which no fill could fix.
- A club run by a person waits for its person in the rookie draft. They're
  told it's their pick: a badge on Roster, a line in the inbox and the card at
  the top of the draft room (D-194). If they stay away, the commissioner can
  let their scout make that pick (D-191).

In every dynasty a retired player is gone for good (`dyn.gone`): no season of
his can be signed again.

## A made-up league (D-166)

The fourth kind of dynasty, "All made up" (`dynasty.world` "created"): no
real player at all (`apps/web/src/game/dynasty.ts` `createWorld`).

- **The players.** 40 per club (more where rosters are bigger than 26, D-199), dealt rather than drawn so no position runs
  short: per club 20 pitchers, 3 catchers, 3 first basemen, 2 second
  basemen, 3 shortstops, 2 third basemen, 2 left fielders, 3 center fielders,
  2 right fielders. A dealt position takes a career played there (a first
  baseman's bat doesn't become a shortstop). Each is made as a rookie is (built on a real career, at
  random or a mix, as the Prospects setting says) at his draft age, then grown
  year by year by the development model to an age drawn from modern regulars'
  ages (AL/NL since 1990, 200+ PA or 40+ IP). A 31-year-old has had his peak.
  Players 25 and under get a scouting report on their ceiling.
- **Rookies.** `dyn.debut` is the league season of a made-up player's first
  pro year (0 or less: before the league began). Rookie of the Year goes to
  players in their debut season.
- **Free agents.** A real league sends its unsigned players back to the
  record book; a made-up league has none. Unsigned players age with everyone
  else, history's retirement odds apply, and the best 15 per club (by value)
  stay; the rest leave the game. Then the market is topped up to 15 per club
  with made-up journeymen (23 and older), as baseball never runs out of them.
  The journeymen fill the positions short first (D-168): a free catcher per
  club and a free player at every other position per two clubs.
- **The money.** A history pool's salary is endless; a made-up pool's is not.
  CPU clubs that spend to the cap took every star and left the last club
  $20M under the payroll floor. A CPU club in a made-up league spends no more
  than its share of what the league's best players (one roster per club)
  cost (`cpuHoldBack`).
- **Settings.** The real pool's settings (years, leagues, minimums) and the
  real league say "Not used". Validation asks for Any-season cards and no
  real league, and warns when development is off.

Measured, three 12-club worlds priced in one pool with the 2019 majors (30
clubs), so each made-up rank k is compared with real rank 2.5k:

| Rank | 1 | 10 | 50 | 100 | 150 | 300 |
|---|---|---|---|---|---|---|
| Made up (WAR, three worlds) | 15.5 / 15.4 / 10.7 | 6.1-6.3 | 3.7-3.8 | 2.3-2.6 | 1.5-1.6 | -0.1 to -0.2 |
| 2019 majors at 2.5k | 8.3 | 5.2 | 2.9 | 1.6 | 0.8 | -0.7 |

The stars run about a win above the majors' (rank 10: 6.1-6.3 against 5.2),
and the best 50 players' median age is 28 against 29. From rank 50 down a
made-up league runs 0.7-0.9 WAR deeper: every made-up player is cut from a
career that stuck, and there are no fringe players. The league prices its
players against each other, so the depth makes the bench and the market
better, not the stars cheaper. The 15.4 is a shortstop built on Honus Wagner
1908, and his scouting report says so; the 15.5 is a random first baseman,
a tail draw (he was 10.2 before position-centered bats). Each world has one
or two such players: the top of a made-up league is wider than the majors'
(open item).

## Open items

- The mix kind's median.
- Prospects' playing-time budgets are flat: 620 PA for a hitter, 190 IP for a
  starter, 70 for a reliever.
- Prospects have no real stat line, so the app shows their grades at every
  scouting level (D-163).
- Made-up hitters play one position each (`posG` of 140 at one spot); real
  players cover several.
- The top of a made-up league: its best player is 10.7-15.5 WAR against
  the majors' 8.3, and rank 10 runs about a win high.
- Random outfielders run about half a win below real-template ones.
- A news and media feed for the offseason and the season.
