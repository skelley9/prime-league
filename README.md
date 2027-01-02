# Pennant Chase

**Play it: https://skelley9.github.io/prime-league/** (no install; works on
phones). Online leagues with friends are already set up (D-111): make an
account in the game and share an invite link. See [docs/ONLINE.md](docs/ONLINE.md).

A historical baseball simulation league. Draft real MLB and Negro Leagues
player-seasons (1871 to 2025) under a salary cap, manage lineups and pitching
staffs, and let games simulate on a schedule, backed by an engine that is
validated against real seasons on every change.

**Status: playable, online-ready.** Data pipeline, player database,
simulation engine, validation harness, season simulator and a static web game
(`apps/web`, D-097) are in place: make a league, give your club any U.S. home
town, build parks, draft with no clock, run the club from the Manager's
office, and play the season and playoffs, watching games live in your park.
Online leagues (accounts, invite links, live sync, chat) run on Supabase
(D-106, D-111), with copies merged so nobody's changes are lost, recent
games to rewatch, a season that never waits on a missing friend and can start
by itself on a day the league sets (D-209), and a card that says what you missed
(D-191 to D-196); every player since 1871 comes to a phone in 4.3 MB, once (D-211); trades, signings, waivers, injuries, game logs, a Hall of
Fame, a seven-game series mode and a shareable season recap round out a
league's life (D-112 to D-119); park splits by field and hand, a sortable park picker and club seats for invites (D-120 to D-125). The site deploys to GitHub Pages from `main`. See [docs/PLAN.md](docs/PLAN.md).

## Repository layout

| Path | What |
|---|---|
| `etl/` | Python ETL: fetch (checksum-locked), build the versioned dataset, integrity checks, U.S. places and weather (D-099) |
| `packages/engine` | TypeScript simulation engine (deterministic, no dependencies) |
| `packages/validation` | Season replay harness and error report |
| `packages/draft` | Card search ("1986 red sox"), roster auto-fill with styles, lineup builder, playing-time rules |
| `packages/league` | League settings, presets, validation, create/invite/join |
| `packages/parks` | Ballpark builder: shape, air and surface to engine factors; SVG field; "plays most like" |
| `packages/season` | Season simulator: schedule, depth charts, daily manager, rest, playing-time budgets, standings |
| `apps/web` | The playable game: Vite + React, saves in the browser (D-097); GM player browser, league calendar and stats with our own WAR (D-100); My leagues hub, seasons and the record book (D-101); Manager's office, online leagues and the help hub (D-106); live game in the park (D-107); moves, chat, game logs, Hall of Fame, series, recap image (D-112 to D-119) |
| `supabase/` | Database schema and row-level security for online leagues, chat and shared box scores (D-106, D-116, D-117) |
| `validation/` | Suites, targets, committed baselines |
| `docs/` | Plan, engine, value metric, park factors, validation |
| `DECISIONS.md` | Running log of design decisions |
| `DATA_LICENSE.md` | Sources, licenses, required notices |

## Quick start

Requirements: Node 22+, pnpm 10, Python 3.11+ with pandas and numpy.

```sh
pnpm install
pip install -r etl/requirements.txt

pnpm etl          # fetch sources (~135 MB), build data/build/<version>/, run integrity checks and the catalog audit (~3 min)
pnpm test         # unit tests (engine, draft)
pnpm bench        # engine throughput
pnpm validate     # replay 1927, 1968 and 2019 and compare with reality (gate vs baseline)
pnpm validate -- --suite full --reps 10

pnpm autofill -- --styles                                  # list auto-fill styles
pnpm autofill -- --style power,lefty --wildness 0.4 --seed 7
pnpm autofill -- --team "1986 red sox"                     # fill from one club-season
pnpm autofill -- --style hometown --franch BOS --mode season
pnpm autofill -- --search "86 sox"

pnpm balance:styles                                        # one club per style, round robin (docs/BALANCE.md)
```

## Where things stand

**Dataset** (`pl1-lahman2025-6503d5771e3b-594754a5`): every one of the 117,786 playable
person-seasons from 1871 to 2025 (National Association and Negro Leagues
included) is carded, for 23,882 people; 396 league-season contexts, 3,181
major-league and 990 Negro Leagues park-season factor sets (every park that
hosted a logged game),
fielding grades at every position played, 12 replay packs. Each build is audited against the
source: every counting stat matches Lahman exactly, 39 record-book benchmarks
pass, and club totals reconcile. See [docs/DATA_AUDIT.md](docs/DATA_AUDIT.md).

**Draft tools** (`packages/draft`): one search box that understands names,
years and club-seasons ("babe ruth", "1986 red sox", "86 sox", "1984-86
tigers"); roster auto-fill for any open slots in 19 styles (Power Bats, Speed
Kills, Lefty Heavy, Ace Rotation, Stars & Scrubs, Time Machine, Hometown,
Barnstormers, Wild Card and more), blendable, seeded, with a wildness dial;
position assignment and four batting-order philosophies. See
[docs/DRAFT.md](docs/DRAFT.md).

**Exhibition** (in `apps/web`): any two of 3,613 real clubs since 1871, one game
or a best of seven, with no account: the men who really played most, in the order
they really batted, under their real managers, at the home club's park. A link
plays the same game for a friend.

**Leagues** (`packages/league`): every league setting in one typed model with
plain-language help, limits, what each value comes to in this league,
settings that follow each other, validation with one-tap fixes, and a "what
this means" summary before saving; presets from Standard to Dynasty, Real
Season, Manager and the peak-season league. A league can play in the scoring of
any big-league season since 1871. Friends join by link or code, and
clubs can be given back or taken over mid-season. See
[docs/LEAGUES.md](docs/LEAGUES.md).

**Season simulator** (`packages/season`): a whole league season on the engine
(12 clubs, 162 games in about a second). It covers the schedule, CPU depth
charts and a daily manager that rests catchers and regulars, keeps starters on
four days' rest and doesn't burn out relievers. Every card has a playing-time
budget from its real workload. A 30-PA hot streak is a regularized card that
can start about nine games. A 900-PA season plays every day and no more.
Prices charge for the time a card can't play. Stamina/fatigue and the
playing-time cap are separate league switches. See [docs/SEASON.md](docs/SEASON.md).

**Ballpark builder** (`packages/parks`): draw a park (fences and walls at five
points, elevation, weather, wind, roof, humidor, turf, foul ground, odd
corners, batter's eye) and get the factors the engine plays, explained in
plain English and held inside what real parks have produced. It names the
real park-seasons yours plays most like. Eleven original archetypes, from the
Bandbox to the Cathedral. See [docs/PARK_BUILDER.md](docs/PARK_BUILDER.md).

**Club builder** (D-150, D-173): one flow apart from the draft, opened as soon
as a league is made and always in the menu. Eight steps, in the order a club is
made: a real U.S. town or one you build; the name, story and persona (media and
fans only); three club colors; a logo (badge, roundel, crest, script wordmark or
crossed bats, with pixel icons); home, road and alternate uniforms (cap with
letters or the logo, sleeve patch, number, pants stripe); the ballpark, with
every park-builder tool right there; the voice that calls its games on the radio,
with a home run call of its own (D-210); and the club card. A live look at the club
stays on screen while you work.

**Balance harness v1** (`pnpm balance:styles`): 19 auto-filled clubs, one per
style, play a round robin under one cap. Over 82,080 games it showed the
dataset's prices disagree with the sim (club value explained 1% of record), and
that pricing every card with the engine's own model in the league's
environment brings 17 of 19 styles inside the .470-.530 target. Pricing
hitters by what they add to a drafted lineup (where walks compound) then
removed the on-base premium: best style .532, worst .467. See
[docs/BALANCE.md](docs/BALANCE.md).

**True-talent cards**: every card is the player's real season, regularized
over years (per-outcome shrinkage toward his own neighboring seasons, with
constants estimated from each era's talent spread) and over eras (one
talent-spread factor per league-decade). It beats raw stats at predicting the
next season on all seven outcomes. See [docs/REGULARIZATION.md](docs/REGULARIZATION.md).

**Engine v0**: weighted multinomial odds-ratio PA model with era blending, park,
platoon, home and fatigue effects; baserunning, steals, bunts, errors, double
plays, starter stamina and hooks, bullpen roles; box scores and play-by-play.
About 12-14k games per second in Node.

**Validation baseline** (full suite: 12 seasons from 1894 to 2025, 10 replays each):

| Metric | Now | Target |
|---|---:|---:|
| League R/G error (RMS) | 1.5% | 3% |
| League K% / BB% / HR% error | 3.1% / 1.0% / 4.2% | 3% / 3% / 5% |
| Batter OBP / SLG MAE (300+ PA) | .006 / .011 | .012 / .022 |
| Pitcher RA9 / ERA MAE (100+ IP) | 0.43 / 0.45 | 0.45 / 0.45 |
| Team RS / RA RMSE per 162 | 42 / 37 | 30 / 30 |
| SB / SH / GIDP volume (sim / real) | 0.89 / 0.96 / 1.00 | 0.85-1.15 |

Closing the misses (team-level RMSE, early-era strikeouts, home field) is
Phase 1. Full report: [validation/baselines/full.md](validation/baselines/full.md).

## Data and attribution

Player statistics come from the Lahman Baseball Database (SABR, CC BY-SA 3.0;
Negro Leagues data licensed from Seamheads), schedules, lineups and park data
from Retrosheet, and ID cross-references from the Chadwick Baseball Bureau
Register (ODC-BY 1.0). Our derived database is released under CC BY-SA 3.0.

The information used here was obtained free of charge from and is copyrighted
by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.

Details and obligations: [DATA_LICENSE.md](DATA_LICENSE.md). No scraping of
sites whose terms forbid it; no logos, player photos or real franchise names
for user teams.

## Code license

Not yet chosen (all rights reserved until decided). The data license above is
separate and already fixed by the sources.
