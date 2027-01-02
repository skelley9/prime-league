# Handoff: read this first

You are picking up a historical baseball sim league. This file covers the
vision, where things stand, how to work in this repo, and what to do first,
in priority order. The owner is the product lead. You are the lead engineer
and product partner: make sound calls, write them down, keep going.

## The vision

A web game where you draft real major-league player-seasons (1871 to now,
Negro Leagues included) under a salary cap and play full simulated seasons
against friends and CPU clubs. It should beat WhatIfSports SimLeague Baseball
in every way.

- **Main game: the Standard league.** 12 clubs, 162 games, 25-man rosters, a
  salary cap, any real season of any player. It mirrors the WhatIfSports
  format and should be far better. The "Peak season" league (internal mode
  value `prime`, each player's best season) is a side mode.
- **Real stats at the core,** regularized over years and eras so a 30-PA hot
  streak or a 1884 workload doesn't break the game.
- **Realistic sim, no meta.** Many builds, parks and strategies can win. A
  little randomness.
- **Look and feel:** retro baseball, retro baseball cards, retro 80s pixel
  video games, and modern, fun and smooth. Distinctly human and artistic. Never
  generic AI UI: no gradient blobs, no emoji. Mobile first. Dense, beautiful
  stat tables (Savant / FanGraphs level). Great data visualization everywhere.
- **Easy and deep.** Creating, inviting and joining a league is effortless.
  Every league setting is customizable. Every control has inline help.
  Consequences are shown before saving.
- **Seasons and leagues are saved** and resumable, and the game is ready for
  online multiplayer.

## Hard rules

- **Data:** Lahman (CC BY-SA 3.0), Retrosheet (its notice must be shown
  prominently) and Chadwick (ODC-BY) only; see `DATA_LICENSE.md`. Do **not**
  scrape Baseball-Reference, FanGraphs or any site whose terms forbid it.
- **No MLB or team logos, no player photos, no real franchise names for user
  clubs** (`packages/league` refuses them).
- **No paid-entry cash contests.** Auth and payments stay stubbed until the
  owner says otherwise.
- **Downloaded data is untrusted:** keep it under `data/raw/`; the ETL is
  reproducible and pinned in `etl/sources.lock.json`.
- **Every decision goes in `DECISIONS.md`** (D-001 to D-211 so far; continue
  the numbering). Keep `README.md` and the `docs/` files current.
- **Salaries come from our own sim value** (D-085/D-088/D-094); reprice when the
  engine changes.
- **Validation runs on every engine change** (`pnpm validate`) and in CI. Don't
  regress it. Never skip or disable a test to get green.

## Repo map

| Path | What |
|---|---|
| `etl/` | Python ETL: fetch (checksum-locked), build the versioned dataset, checks and audits (`python3 -m etl.prime_etl.cli all`, about 4 minutes) |
| `packages/engine` | TypeScript sim engine: odds-ratio plate-appearance model, era blending, park, platoon, home, fatigue, baserunning, bullpens, box scores, play-by-play. Seeded and deterministic. |
| `packages/validation` | Season replays against reality, with an error report and gates |
| `packages/draft` | Card pool, search ("1986 red sox"), auto-fill in 19 styles, lineups, sim value and pricing, playing-time rules (`usage.ts`) |
| `packages/league` | Every league setting with help text, presets, validation with one-tap fixes, create/invite/join |
| `packages/season` | Season simulator: schedule, CPU depth charts, daily manager (rest, rotation, bullpen), playing-time budgets, standings, JSON save/resume |
| `packages/parks` | Ballpark builder model, SVG field, archetypes, "plays most like" |
| `apps/web` | The playable game (D-097): Vite + React static app. New-league wizard, open draft room with the GM player browser, club, season with its calendar, live game, playoffs, stats and award races, park builder and park library, U.S. town picker; saves in IndexedDB. `pnpm --filter @prime/web data` exports the data, then `build` |
| `design/canvas` | Design prototype boards (title screen, player card, draft board, box score and more) |
| `design/share` | Draws the link picture and app icons into `apps/web/public` (D-192) |
| `design/park-builder` | Interactive park builder page (`npx tsx design/park-builder/build.ts`) |
| `docs/` | `DESIGN.md` (tokens, type, rules), `SEASON.md`, `PARK_BUILDER.md`, `PARK_FACTORS.md`, `RATINGS.md`, `REGULARIZATION.md`, `VALUE_METRIC.md`, `LEAGUES.md`, `DRAFT.md`, `BALANCE.md`, `VALIDATION.md`, `GAME_DESIGN.md`, `PRODUCT.md`, `PLAN.md`, `DYNASTY.md` |

**Stack:** pnpm 10 monorepo, TypeScript strict, Vitest, tsx. Packages
resolve each other's source through the `@prime/source` export condition.
`apps/web` is a static single-page game today (D-097); the online server
(Postgres, a typed ORM, a job queue, accounts) comes next and reuses its game code.

## Setup

```sh
pnpm install
pip install -r etl/requirements.txt
pnpm etl            # builds data/build/<version>/ (git-ignored; ~135 MB download)
python3 -m etl.prime_etl.cli places   # U.S. towns + weather (~250 MB download, 1 min)
pnpm --filter @prime/web data && pnpm --filter @prime/web build   # the playable app in apps/web/dist
pnpm typecheck && pnpm test
pnpm validate       # engine vs real seasons
pnpm --filter @prime/season bench -- --cap 1.25          # one real season
npx tsx --conditions @prime/source packages/season/bench/style-check.ts --seeds 6   # balance by style
```

## Where things stand

- **Data.** 117,786 playable player-seasons; dataset
  `pl1-lahman2025-6503d5771e3b-594754a5`. Park factors cover 3,181
  major-league and 990 Negro Leagues park-seasons; 75% of Negro Leagues
  plate appearances use a real or borrowed park (D-093). Fielding grades by
  position (D-090) are on the cards; the engine doesn't use them yet.
- **Cards.** True-talent regularization (D-049), 20-80 ratings (D-045), and
  sim-value salaries (D-085/D-088).
- **Engine.** Validated on 12 seasons from 1894 to 2025. Known misses: team
  RS/RA RMSE (42/37 vs a target of 30), 1894's strikeouts, home field. Earned
  runs follow rule 9.16 (D-197).
- **League settings.** Standard is the default (D-091/D-092): open draft with
  no clock or deadline (rosters lock at the season start), rivals may share a player but a club can't carry one twice (D-096), 4,800 PA / 1,200 IP real minimums, playing-time cap 1.25.
- **Season sim and stamina (D-094).** Fatigue on/off; per-card playing-time
  budgets; priced shortfall; CPU fill meets the minimums. Open item: a priced
  win buys about 0.5 real wins in the season sim (`docs/SEASON.md`).
- **Park builder (D-095, D-099).** Physics model held to the real 1st-99th
  percentile (or mild, or off); 11 archetypes; an unlimited park library in
  the app; any U.S. town (83,134 places with real elevation and NOAA
  game-time weather) or a made-up place, and a park orientation that turns
  the town's wind into a field direction.
- **Era translation (D-098).** Cards are translated outcome by outcome to a
  league's environment, so dead-ball and Negro Leagues sluggers play great,
  not cartoonish.
- **Web app (D-097).** Playable end to end on one device: create (with home
  towns and parks), draft with no clock, season, live games, playoffs,
  stats, save codes. Balance open item: in the season sim the CPU style
  spread is about 5 wins RMS at 16 seeds (Control, Pen, Stars lead; Speed,
  Lefty trail), and priced value doesn't separate CPU clubs (D-102,
  docs/BALANCE.md). The style tournament is 18 of 19 in band, spread .057.
- **Standard as a GM game (D-100).** Real stats only on screen by default
  (`draft.scouting`: stats / grades / full); full real lines, OPS+, ERA+,
  FIP and bios on every card; a virtualized player browser with every stat
  sortable and filterable; MLB 26-man rosters (13 pitchers at most), DH
  toggle; a league calendar (scheduled N game days a day, or manual day /
  week / month / rest); our own WAR, wRC+, OPS+, FIP, ERA+ from the league's
  box scores, with award races. League scoring is calibrated to the
  environment at Opening Day (D-158: 4.97 R/G vs 4.85, was 5.88). Open item:
  club WAR vs wins r = 0.745 with fielding runs in WAR (D-142).
- **Many leagues and many seasons (D-101).** The My leagues hub (cards
  with record, phase and next action; search, sort, rename, "new league like
  this one", save codes), a local manager profile with a career, "Start
  season N" with an archive in the save (v3), and a record book (champions,
  all-time club lines, single-season records). Ideas backlog:
  `docs/IDEAS.md`.
- **Online and the manager (D-104 to D-109).** Per-club roster split with no
  forced backup catcher; an in-game manager in the engine (pinch hitters and
  runners, defensive subs, matchup relievers, IBB) and team defense from the
  fielding grades; the Manager's office (philosophies, lineups vs R/L,
  platoons, bench orders, rest, rotation, bullpen roles); online leagues on
  Supabase with email-and-password accounts, invite links and codes and live
  sync (`docs/ONLINE.md`, `supabase/schema.sql`); a help hub; park art v3 and
  the live game in the home park; Manager of the Year from beating the
  projection. Deploys to GitHub Pages from `main` (`.github/workflows/pages.yml`).
  Balance: relievers are now priced at 2x their runs against average for how
  the season uses them (D-159, `price-audit.ts`); style RMS 4.5 at 12 seeds,
  Gas and Stars lead, Lefty and Speed trail; high-strikeout starters still
  beat their price by about 0.4 wins (open).
- **League life (D-110 to D-119).** The live Supabase project is configured
  and its public key is in `apps/web/src/online/config.ts` (D-111). Trades
  (CPU and friends, cash, review or vote, deadline), releases, signings and
  waivers as a deterministic moves log (`apps/web/src/game/moves.ts`);
  injuries, off by default (`packages/season/src/injury.ts`); league chat and
  shared box scores (`chat` and `boxes` tables); a player-season page with
  game logs; a Hall of Fame by league career; a seven-game series mode
  (`season.games` 0, the "series" preset); a shareable season-recap PNG; one
  person running several clubs and self-trades, both off by default. Any
  member's device plays scheduled days that are due, on one league clock.
- **Parks, rosters and polish (D-120 to D-126).** Park splits from Retrosheet
  play-by-play: home runs to left, center and right, runs and home runs by
  batter and pitcher hand, per park-decade (`etl/prime_etl/splits.py`); the
  engine plays home runs by batter hand. Real parks are keyed by decade
  (`PARKID-1920`, `n` for Negro Leagues) and the park picker is a sortable
  table of every factor. CPU clubs never share a player. Missing caught stealing is
  estimated and shown with "~" (D-124, D-126: Negro Leagues batter strikeouts were filled-in zeros and are now imputed from the pitchers). Settings say what they do in games; sign-in
  leads the title screen; the invite sheet shows every club's seat.
- **Club builder (D-149, D-150, D-173).** One flow apart from the draft, opened right after a league is made: town (real or built), name and story with a persona (media and fans only), three club colors, a logo (badge, roundel, crest, script, crossed bats), home/road/alternate uniforms, the ballpark with the full park editor in place (`ui/ParkEditor.tsx`), and a club card, with a live look on screen.
- **0-100 ratings everywhere (D-174).** When `draft.ratings` is on (default in Dynasty, Sim vs CPU, Real Season and Manager; off in Standard), every player list shows rating chips (`ui/Ratings.tsx`), and a dynasty player is rated with his in-season development.
- **Game modes (D-161).** The new-league menu: Sim League (Standard), Sim vs
  CPU, Real Season (your drafted club in a real league-season), Manager (run a
  real club with its real roster, measured against its real record), Dynasty
  (beta). Over 40 replays the 1927 AL's average standings match the real ones at
  r = 0.98 (0.87 for one season alone), compressed: the Yankees win 96, not 110.
  `apps/web/src/game/real.ts`, `docs/LEAGUES.md`.
- **Dynasty engine (D-162).** Players age half by their real arc and half by
  history's aging at their age (within 0.1 WAR a year of history at every age),
  with traits (peak, decline, growth, fade, swing) and league-to-league
  randomness; generated players built on real careers, at random, or a mix,
  with their own names (`packages/draft/src/dynasty/`, `docs/DYNASTY.md`).
  The custom-league flow is built (D-163): rosters carry over (or keepers),
  players grow a year each offseason, veterans retire, a rookie draft of
  generated prospects into an 8-man reserve, call-ups. Real-league dynasties
  (D-165): run a real club, or put your club in a real league-season, and keep
  going; real clubs sign from their own league-season and the prospects (and
  made-up journeymen once it runs short, D-167), and retired players never
  come back. A made-up league (D-166): every player
  generated at every age, positions dealt so none runs short, free agents
  carried a year older and topped up with journeymen, CPU clubs spending
  their share of a finite pool.
- **The league paper (D-164).** A News page in every league (`social.newspaper`):
  an edition rebuilt from the save (the race, streaks, award races, leaders,
  players beating their card, moves, the dynasty offseason, every club's local
  paper, the wire), with a "My club" filter (`apps/web/src/game/media.ts`).
- **Playoffs and the little players (D-179, D-180).** The playoffs play a
  game day, a round or the rest; any series' next game can be watched, game
  after game. Every card has a pixel ballplayer dressed by his era and marked
  by his season (pine-tar bat, dirty jersey, flame glove, gold star), on the
  card, the roster rows and the whole live game, where runners run the bases
  (`apps/web/src/game/avatar.ts`, `sprite.ts`, `runners.ts`).
- **Rivalries (D-183).** Heat for every pair of clubs from distance between
  towns, divisions, close games and walk-offs, races, playoff series and
  managers' picks, older seasons cooling; divisions by geography at Opening
  Day; real home towns for CPU clubs; a league map; tags, crowds and the
  paper (`apps/web/src/game/rivals.ts`, `docs/SEASON.md`).
- **Scouts and rookies (D-184, D-185).** Every card carries a scout's
  one-line take (six made-up scouts, sometimes wrong, judged once the
  season says enough; `apps/web/src/game/scouts.ts`); rookies' firsts and
  call-ups become moments in the paper and the trophy room, with a call-up
  card (`apps/web/src/game/rookies.ts`).
- **The almanac (D-186).** Every season archived with a day-by-day log of
  feats and best games; an Almanac tab in Stats with a page per season; an
  "on this date in your league" line on the Season page and in the paper
  (`apps/web/src/game/almanac.ts`, `ui/Almanac.tsx`).
- **Trades you can't fleece (D-187).** CPU clubs value stars above filler,
  count extra bodies as depth, won't open a hole at C, SS, CF or the
  rotation for free, charge for their best player, count cash at 75%, cap
  deals at two a month per club, and say why they pass.
- **Relocation and expansion (D-188).** Between seasons a club can move to
  any town (and take its name), and the league can add 1 to 4 clubs through
  an expansion draft with protected lists (`apps/web/src/game/expand.ts`,
  `ui/Offseason.tsx`).
- **Public leagues and the clock server (D-189).** A lobby of public leagues
  with open clubs on the Join page (`public_leagues()` in
  `supabase/schema.sql`); a scheduled GitHub Actions job (GitHub starts it
  about every 4 to 12 hours, D-191)
  (`.github/workflows/clock.yml`, `apps/web/scripts/run-clock.ts`) plays
  scheduled leagues' due days when nobody has them open. It needs the
  repository secret `SUPABASE_SERVICE_ROLE_KEY` and is off without it.
- **Awake, honest, and open seats (D-190).** The clock workflow keeps the
  free Supabase project from pausing (a public query each run, no secret);
  sign-in says plainly when the server isn't answering; a manager can give a
  club back and the commissioner can open a quiet friend's seat, with seat
  changes merged by time (`LeagueSave.seats`).
- **A league with friends, end to end (D-191).** Copies merge by what each
  device changed and hasn't sent (`apps/web/src/online/merge.ts`), rehearsed
  with four people on a local Supabase from invite to season 2; small live
  messages; trades between friends that fit under the cap (cash worked out,
  minimums eased to 90% in season); alerts for offers and chat; replays of
  recent games for everyone; mid-season takeovers, leaving, handing over and
  deleting a league. To rehearse again: `npx supabase start` with
  `supabase/schema.sql` loaded, and build with `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` pointing at it.
- **The link and the database file (D-192).** A preview picture, icons and a
  manifest for shared links (`design/share/build.ts` draws them from the
  game's sprites); `supabase/schema.sql` and its access rules run in the test
  suite on an in-process Postgres (`apps/web/test/schema.test.ts`).
- **Opening Day waits for nobody (D-193).** A commissioner can remind friends
  who aren't done or start without them (`finishClub`, `readyClubs`); seat
  news; a net under every page (`ui/Safety.tsx`), a note when a new version is
  out (`game/version.ts`), and a page from before an update that recovers by
  itself (`index.html`).
- **Whose turn, who's free, what it costs (D-194).** The New league buttons
  stay in reach on phones and "play with friends" comes first when signed in;
  rookie-draft picks are announced; Moves is three tabs (free agents, trade,
  log) with costs shown before the tap; waiver claims work while days are
  being played (name who you'd drop, take it back, private until settled); one
  rule for who is taken; a swap is one move and both halves happen or neither.
  Save version 8 (`apps/web/src/game/moves.ts`).
- **What you missed (D-195).** A "Since your last look" card on the Season
  page after games were played without you (`apps/web/src/game/since.ts`,
  `ui/Since.tsx`).
- **Back, invites and a league that's gone (D-196).** The phone's Back button
  closes what's open on top (`ui/back.ts`: never call `history.back()` when
  something closes); an invite left for later waits on the main menu; a
  deleted league says so and can be kept as a league of one's own
  (`ui/Gone.tsx`); CPU clubs get home towns by themselves on Opening Day
  (`game/homes.ts`, `cities.json`).
- **An average season to play in (D-197).** New leagues play in the average AL
  and NL season since 1947 (`rules.environment` "average",
  `packages/draft/src/average.ts`), not the 2019 AL, so leaders look like
  baseball (319 strikeouts and 55 homers lead, not 416 and 80). Pitchers are
  priced at the better of two jobs (`economy.scale` "value", price list 2).
  Leagues made before keep "neutral" and "sim". Balance: 19 of 19 styles in
  the tournament's band, spread .051; season sim RMS 3.0 wins at 24 leagues.
  Measure with `packages/season/bench/leaders.ts`; every bench takes
  `--env average|2019|<year>`.
- **The right players for the spot (D-198).** Tapping a spot in the draft room
  lists who can play there, pitchers for a pitching spot (it listed hitters who
  pitched until this); who the list shows is in `apps/web/src/game/browse.ts`,
  tested spot by spot. "Your roster needs a fix" opens the swap that mends it
  (`remedy`). Two-line rows on phones.
- **Any league can be played (D-199).** Random leagues from every wizard control,
  played to a champion, found the ones nobody could start: odd clubs times odd
  games froze the schedule maker, and every Peak League had a CPU club one
  pitcher short. One rule for who is a pitcher (`isPitcher`), CPU clubs mend
  their own rosters and never hold up Opening Day, people pick before the CPU
  where a player can be on one club only, even home games, and a "Next game"
  ticket with the probable starters on the Season page (`ui/NextGame.tsx`).
- **Every setting does something (D-200).** Settings that were listed and never
  built are gone (snake and auction drafts, clocks, approvals, co-managers,
  autopilot); the rest say what their value comes to, follow each other
  (`packages/league/src/change.ts`) and hide when they mean nothing. The
  playoffs have days off and start the rested ace; ties are settled as set and
  seeds go by record; "platoon off" is off; dealt parks are dealt; a real
  league keeps the schedule, DH and playoffs its people chose; the live game's
  words and runners match the play. Save version 10.
- **Every season plays in its own scoring (D-201).** Twelve seasons had numbers
  and any other year got the nearest; now every big league since 1871 has its
  own (`leagueSeasons()` in `packages/draft/src/node.ts`, `environments.json` in
  the app), named by `rules.environmentYear` and `rules.environmentLeague`, and
  picked on a chart of runs a game (`ui/SeasonPicker.tsx`). A Real Season or
  Manager league always plays in its own. The big leagues and their years are
  in `packages/league/src/seasons.ts`. Steals come from the players, not the
  season. Save version 11: leagues under way stay where they really played.
  All 343 real leagues play to the end (majors since 1920 within 2.4% in runs,
  Negro Leagues 8.6% low). `seasonNews()` in `game/model.ts` says which news is
  this season's: the wire runs on from one season to the next.
- **The builders save as you go (D-202).** The club builder and the park library
  save by themselves (`apps/web/src/ui/keep.ts`, `game/clubedit.ts`) and send
  only what changed; Undo is one step at a time; the new-league wizard survives
  a reload. A new page with work in it should use `useKeep` too.
- **iPhones (D-203).** The page draws under the notch and the home bar: anything
  at the bottom edge adds `var(--sab)`, `.wrap` keeps clear at the sides, and a
  sheet's height is a share of the screen that shows, never `vh`.
- **The last rehearsal (D-204).** Three brand-new friends played a league from the
  invite to its third week. Two people's clubs are rivals from the start and come
  first (`pull()` in `game/rivals.ts`); every club has a home town from Opening
  Day, and one the league found can still be swapped that season (`Place.late`);
  the live game fits a phone screen; the little players' skin comes from
  `game/looks.ts`, never from chance; records in running text go through
  `whole()` so they can't break over two lines. On screen the main game has one
  name, Sim League (preset id `standard`).
- **Two whole seasons with friends (D-205).** The wire scores every day's games and
  runs the best lines (`game/wire.ts`); clinching, elimination and magic numbers come
  from `game/race.ts`; CPU clubs have made-up skippers (`game/skippers.ts`, never
  stored); the Rivalry tag is for `flagged` pairs only; a player is a rookie once
  (`veterans()` in `game/rookies.ts`); `deadlineDay` is always a day with games.
  Tables with a pick in them use `table.t.plan-t`, which fits a phone.
- **The All-Star Game (D-206).** The night of the halfway day, Old-Timers against
  Moderns (or Veterans against Kids), named about a week ahead, in leagues of six
  clubs and 40 games or more (`social.allStar`). Everything is in
  `game/allstar.ts` and comes from the save and its seed; the game's key is
  `<league>:s:0`, and its two sides are clubs only through `withStars(save)`. It
  counts for nothing. The engine takes planned substitutions
  (`TeamInput.swaps`). The star of any box score is `gameStar` in `game/boxes.ts`.
- **Easy to read (D-207).** Dark mode was measured on every page: text on amber is
  `--onamber`, green on the page is `--bar`, your own row is `--tint` (`docs/DESIGN.md`).
  Names carry the whole year (`cardLabel`). The Hall of Fame takes at most three players
  a winter, best first (`game/hall.ts`, plaques in `ui/Hall.tsx`).
- **Any two real clubs (D-208).** An exhibition from the title screen or the menu, with no
  account: one game or a best of seven, and a link (`?vs=1998NYA.1927NYA.k3f9x2`) that plays
  the same game on every device (`game/exhibition.ts`, `screens/Exhibition.tsx`). Real clubs
  everywhere field the men who really played most (`packages/draft/src/regulars.ts`), in the
  order they batted and under their manager (Retrosheet's line-ups, `etl/prime_etl/lineups.py`:
  `Card.spot`, `TeamSeason.mgr`), in their own park, found by `parkId` (by name only
  where a club has no code). In a league of real clubs a man of the league's own season goes without his year (`Card.native`).
  The live page is `GameView` (any game) inside `Live` (a league's); what it shows before the
  last out must be as the game began (`goingIn` in `game/rivals.ts`).
- **A day for Opening Day (D-209).** The commissioner of an online league can name the day and
  the hour (`LeagueSave.opening`, not a setting); everyone counts down to it (`ui/OpeningDay.tsx`)
  and the season starts by itself on whichever device is there, or on the clock server.
  Every season starts through `openSeason` in `game/opening.ts`.
- **Every club has a voice on the radio (D-210).** The live game is called in two beats: what
  the field shows (`game/flight.ts`, which draws it too), then how it ends, once the ball is
  down. `game/booth.ts` makes the call, every word is in `game/boothwords.ts`, and a manager
  sets the voice in the club builder (`identity.radio`, `ui/Radio.tsx`). A call may know only
  what has happened so far, and no line may be a real announcer's (`test/booth.test.ts`); nothing
  on the live page may change before the ball lands (`seen` in `GameView`). `gateOf` is the
  crowd at one game.
- **The players arrive sooner, and once (D-211).** All 117,786 cards are 4.3 MB in 41 parts
  under `data/players/`, named after what is in them and kept on the device. They are whole
  numbers in columns, each stored as how far it is from a guess: `src/data/layout.ts`
  describes the file once for both ends, `pack.ts` writes it (the export and tests only),
  `players.ts` reads it, `load.ts` brings it in, part by part and by itself (`readAhead`). Raise
  `FORMAT` when a column is added, moved or guessed another way. Only `shipped()` rounds a
  card, and a Peak League's cards are `peakOf(season)`. Tests get the real players from
  `test/gamedata.ts`. A page that needs only the clubs, the scoring or the parks uses
  `loadTeams`, `loadEnvs` or `loadParks`. Say what the game is doing, then `await drawn()`, then
  do it.
- **Not built yet:** the league's rules running on the server (members'
  browsers still run them, D-189). Standard keeps a plain hard cap; soft-cap rules (luxury tax, apron, dead money, rollover) exist for multi-season leagues like Dynasty (D-138, D-139).

## Priorities, in order

### 1. Make the park builder much better
- Even better visuals: a richer field and stadium drawing (stands, scoreboard,
  skyline, lights, day/night), smooth and pixel-art touches, true to
  `docs/DESIGN.md`.
- More, and more interesting, customizations: more fence points, wall
  segments and shapes, bullpens in play, terraces and hills, a roof that opens
  by weather, seating that blocks the wind, unusual walls.
- **The "held to history" limits become a league option:** on, mild or off.
  Today `parks.customParkLimit` has "realRange" and "mild"; add "off" and make
  the model respect it. With limits off, extreme parks must still be
  numerically sane in the engine (rates stay valid probabilities).
- **Pick a city: any U.S. city, town or ZIP code.** Fill in elevation and
  climate (game-time temperature, humidity, prevailing wind) from an openly
  licensed source: check terms first and pin a versioned snapshot in the ETL;
  no scraping. Census gazetteer places and ZIP areas plus a climate-normals
  dataset are likely candidates.

### 2. Fix the Standard league draft
Standard means **unlimited time to build your team**: no clock, no timed
online snake. Pick players, drop them, swap them and change things as much as
you like until the season starts, within the cap and roster rules, the way
WhatIfSports works.
- Done: Standard's draft is the open draft with no deadline. The "lock" is the
  season start, or a commissioner's date if the league sets one (D-209).
- Done: the open draft is the only draft (D-096, D-200). Snake, auction and
  timed drafts were listed as options until D-200 but never built. A real
  snake draft night is still a good idea; build it before listing it.

### 3. Keep raising the look, feel and UX
Retro baseball meets retro baseball cards meets 80s pixel games meets modern
fun. Follow and extend `docs/DESIGN.md`:
- paper and scoreboard-green palette with amber numerals;
- Big Shoulders Display, Silkscreen, IBM Plex Sans Condensed / Mono, VT323;
- hard 2px ink borders and offset shadows;
- 44px touch targets and 4.5:1 contrast.

Be creative, artistic and human. No generic AI look.

### 4. Get it ready for online play
Build `apps/web` (Next.js), accounts (stubbed provider is fine), Postgres
persistence, and a job queue for scheduled sims (the league's sim hours).
Create, invite by link or code, join, chat, and live standings.

### 5. Saves
Every league and season persists and resumes exactly. The season state is
already plain JSON (`packages/season`, tested). Store it with versioned
migrations.

### 6. Audit everything and improve
- **Every player, park, stat and rating:** extend the ETL audit gates
  (`etl/prime_etl/audit.py`, `docs/DATA_AUDIT.md`).
- **The sim:** close the validation misses.
- **The balance engine:** fix the sim-value vs season-sim slope; rerun
  `pnpm balance:styles` and `style-check.ts`.
- **The engine:** use the fielding grades (balls-in-play defense) and take
  defense out of pitcher cards.

### 7. Stamina and the WhatIfSports comparison
Keep refining fatigue and playing-time rules against how WhatIfSports handles
them, using its public player guide and FAQ, read but not scraped. Tune with
the season benches, not by feel.

### 8. Optimize everything
- Performance: about 12-14k games per second today; a 162-game, 12-club season
  takes about 1 second.
- Bundle size, mobile smoothness, accessibility, test coverage.

## How to work

- Small, verified steps. After any change: `pnpm typecheck`, `pnpm test`, and
  `pnpm validate` if the engine changed.
- Run the ETL if the data changed. Audit failures block a build.
- Write the why in `DECISIONS.md`. Update the docs you touched.
- Prefer measured tuning (benches, validation, seeded seasons) over guesses,
  and report numbers honestly, including misses.
