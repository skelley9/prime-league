# Ideas: features to add, and some out-there ones

A working list, not promises. Each idea notes what it builds on and roughly
how big it is (S, M, L). The hard rules still hold: open data only, no logos
or photos, no real franchise names for user clubs, no paid-entry contests.

## Missing features worth adding next

| Idea | Why | Builds on | Size |
|---|---|---|---|
| Scheduled sims on a server (a scheduled runner playing due days) | Today any member's device plays what's due when they open the league (D-118); Edge Functions are too short on CPU for a game day. A server job lets the league run while everyone sleeps, and makes the rules tamper-proof. | D-106, `packages/season` (pure TS) | M |
| Fielding runs split to players in our WAR (team defense already plays, D-105) | Gloves show in the award races, not only in wins. | D-105, analytics.ts | S |
| A manager "personality" for CPU clubs (Old school, Analytics, Small ball) shown on their page | Rivals feel like people; the Manager's office philosophies already exist. | D-106 Manager's office | S |
| Live game: pitch-by-pitch counts and a radio-call mode | The live view (D-107) shows plays; counts need the engine to keep pitches. | engine pbp | M |
| Push and email digests for scheduled leagues ("Your club won 5 of 7 this week") | Brings people back without a clock. | calendar (D-100) | M |

## A living world: what the best sports games and sims get right (D-182)

What players come back for in the games this one is measured against, and
the version of it that fits here. Ordered by how much immersion each buys for
the work.

| Idea | Inspired by | What it looks like here | Size |
|---|---|---|---|
| Player personalities and moods (leader, hothead, clubhouse cancer, veteran presence) | Football Manager, OOTP | A few traits per card from the real season's story (a rookie, a holdout, a 40-year-old), shown on the card; mood moves with playing time and winning and nudges the sim only a little, behind a setting. | M |
| Press conferences and choices | Retro Bowl, Football Manager | After a big win, a slump or a trade, a reporter asks one question with three answers; the answer moves fans, mood or the paper's tone. Never stats. | M |
| Owner goals and job security | OOTP, Football Manager, Retro Bowl (coach credibility) | Optional in Dynasty: an owner with a budget and a goal (contend, rebuild, draw fans); meet it for more money, miss it for a warning; a career page across clubs. | M |
| Rivalries that build themselves | MLB The Show, NBA 2K MyLeague | Two clubs that meet in a close race, a playoff series or a lopsided trade become rivals: a banner on the schedule, louder crowds, a rivalry record in the record book. | S |
| A radio call for the live game | Backyard Baseball, Super Mega Baseball, classic radio | Written play-by-play with a voice per era ("a long drive... gone!"), a crowd that swells with win probability, and quick replays of the big plays. | M |
| The ballpark and town that grow | Stardew Valley, city builders, Retro Bowl facilities | Spend part of the gate on the park (lights, a bigger upper deck, a scoreboard, a kids' section); the town's paper, crowd and skyline change as the club wins over the years. | L |
| Scouts with opinions | OOTP, Football Manager | In the grades and full scouting levels, a named scout writes one line per player ("plus arm, can't hit a curve"), sometimes wrong in a way you learn to read. | S |
| Difficulty that adapts | Super Mega Baseball (Ego) | One slider for CPU clubs: how well they draft, trade and manage, from sandlot to front office. | S |
| Rookie stories and a call-up moment | MLB The Show RTTS, Retro Bowl | A prospect's minor-league line, a call-up card with fanfare, his first hit kept in the trophy room. | S |
| An almanac and "this day in your league" | OOTP, Baseball Mogul | Every season's leaders, awards and transactions in one browsable book, and a daily "on this date" line on the league page. | S |
| Relocation and expansion | NBA 2K MyLeague, Madden, Baseball Mogul | Between seasons, move a club to another town (with its new park and weather) or add two expansion clubs with an expansion draft. | M |
| Trade logic you can't fleece | everyone's top complaint about sports-game AI | CPU clubs value by need and contract, refuse lopsided deals, and say why ("we need pitching, not another first baseman"). Partly built (D-112). | M |
| Quick-play moments | Retro Bowl | In a watched game, step in at a big at-bat: call the pitch or the swing, three choices, the odds shown; the engine still decides. | M |
| Collections | baseball cards, Stardew Valley | A binder of every card you've drafted, by era and franchise, with sets to complete (a 1927 Yankees set, every 500-homer season). | S |
| Public leagues | WhatIfSports | Open leagues anyone can join by format, starting when full. Needs the server runner. | M |

## Out there

- **Time machine draft.** Every club gets one random year, and its whole roster
  must come from that season (1906 Cubs against 1998 Yankees against 1931
  Homestead Grays). The cap still applies, and era translation makes it fair.
- **Barnstorming tour.** One club travels town to town across the real U.S.
  map, playing local all-star clubs built from players born in each state,
  with each park's real elevation and weather. It's a road trip campaign.
- **Rookie scout mode.** Draft only first-season cards (the debut is in the
  bio). The sim plays them as the players they became that year.
- **Fog of war.** Scouting off: you see only age, position, height and
  weight, the club and one random stat until the player has a few games in
  your league. Pure GM instinct.
- **Ghost leagues.** Replay a real season (say 1941 AL) with real rosters and
  swap in one club of yours. Did your club beat the Yankees to the pennant?
- **Weather that shapes the season.** April in the north is cold; August in
  Phoenix is a launch pad; a park's roof opens by forecast. Already half
  built (D-099).
- **The 80s cabinet.** A pixel-art arcade mode for the live game: a pitch-by-
  pitch view where you choose the pitch and the swing, scored against what
  the sim would have done.
- **Dynasty contracts.** Cards age a season per league year using the real
  player's next season. Your 1985 Gooden becomes the 1986 Gooden whether you
  like it or not.
- **Commissioner's chaos deck.** Optional random league events each month: a
  juiced-ball week, a dead-ball week, a heat wave, an expansion draft.
- **Club history wall.** Retired numbers, a club timeline and a pixel
  scoreboard of the club's best games, written from the league archive.
- **Fantasy ballparks with physics.** A moon park (low gravity), a park on a
  ship, a park with a hill in center. The park model is held to sane numbers
  even with limits off (D-095).

## Shipped from this list

- League chat (D-116); trades with friends and CPU clubs, waivers, free agents
  (D-114); injuries, off by default (D-113); a Hall of Fame (D-115); a
  player-season page with game logs (D-117); the seven-game series (D-112);
  the season recap picture (D-119). Scheduled days now play on any member's
  device (D-118).
- Online leagues with accounts, invite links and codes, live sync (D-106).
- Defense in the engine from the fielding grades (D-105).
- The live game in the home park with arcade hit arcs (D-107).

- My leagues hub, manager profile, next season and the record book (D-101).
