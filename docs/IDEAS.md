# Ideas: features to add, and some out-there ones

A working list, not promises. Each idea notes what it builds on and roughly
how big it is (S, M, L). The hard rules still hold: open data only, no logos
or photos, no real franchise names for user clubs, no paid-entry contests.

## Missing features worth adding next

| Idea | Why | Builds on | Size |
|---|---|---|---|
| A manager "personality" for CPU clubs (Old school, Analytics, Small ball) shown on their page | Rivals feel like people; the Manager's office philosophies already exist. | D-106 Manager's office | S |
| Live game: pitch-by-pitch counts and a radio-call mode | The live view (D-107) shows plays; counts need the engine to keep pitches. | engine pbp | M |
| A real club's platoons and its real schedule | The game logs already name who started against lefties and righties, every date and opponent, and the crowd. A Manager league could play the 1927 Yankees' own 154 games, with the real gate to beat. | D-208, `etl/prime_etl/lineups.py` | M |
| Your own club in an exhibition | Draft a club in a league, then see how it does against the 1927 Yankees. | D-208 | S |
| A Home Run Derby the night before the All-Star Game | The league's eight biggest bats, a pixel swing at a time. | D-206, the live game's hit arcs | S |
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
| A radio call for the live game | Backyard Baseball, Super Mega Baseball, classic radio | Written play-by-play with a voice per era ("a long drive... gone!"), a crowd that swells with win probability, and quick replays of the big plays. | M |
| The ballpark and town that grow | Stardew Valley, city builders, Retro Bowl facilities | Spend part of the gate on the park (lights, a bigger upper deck, a scoreboard, a kids' section); the town's paper, crowd and skyline change as the club wins over the years. | L |
| Difficulty that adapts | Super Mega Baseball (Ego) | One slider for CPU clubs: how well they draft, trade and manage, from sandlot to front office. | S |
| Quick-play moments | Retro Bowl | In a watched game, step in at a big at-bat: call the pitch or the swing, three choices, the odds shown; the engine still decides. | M |
| Collections | baseball cards, Stardew Valley | A binder of every card you've drafted, by era and franchise, with sets to complete (a 1927 Yankees set, every 500-homer season). | S |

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

- Rivalries (D-183), scouts with opinions (D-184), rookie moments (D-185), the
  almanac and "on this date" (D-186), trades you can't fleece (D-187), relocation
  and expansion (D-188), public leagues and days played on a server (D-189),
  fielding runs in WAR (D-142), the All-Star Game (D-206), and a dream game between
  any two real clubs (D-208).
- League chat (D-116); trades with friends and CPU clubs, waivers, free agents
  (D-114); injuries, off by default (D-113); a Hall of Fame (D-115); a
  player-season page with game logs (D-117); the seven-game series (D-112);
  the season recap picture (D-119). Scheduled days now play on any member's
  device (D-118).
- Online leagues with accounts, invite links and codes, live sync (D-106).
- Defense in the engine from the fielding grades (D-105).
- The live game in the home park with arcade hit arcs (D-107).

- My leagues hub, manager profile, next season and the record book (D-101).
