# Ideas: features to add, and some out-there ones

A working list, not promises. Each idea notes what it builds on and roughly
how big it is (S, M, L). The hard rules still hold: open data only, no logos
or photos, no real franchise names for user clubs, no paid-entry contests.

## Missing features worth adding next

| Idea | Why | Builds on | Size |
|---|---|---|---|
| League chat and a trash-talk wire on the season page | Online leagues (D-106) have accounts and realtime; a `messages` table is a small step. | D-106 | S |
| Scheduled sims on a server (a Supabase cron job running the sim) | Today the commissioner's device plays the days. A server job lets the league run while everyone sleeps, and makes the rules tamper-proof. | D-106, `packages/season` (pure TS) | M |
| Trade block and offers between people in an online league | Friends' leagues live on trades. | D-106 | M |
| Trades between clubs, with a fairness meter priced by sim value and a commissioner veto | Mid-season roster moves are half the fun of a long season. | `packages/draft` sim value | M |
| Waivers and a free-agent wire for released cards | Gives drops a cost and a story. | league rules | M |
| Injuries (off by default), from real games-missed rates by era and age | Depth matters; the bench earns its spots. | season sim, `rules.fatigue` | M |
| Fielding runs split to players in our WAR (team defense already plays, D-105) | Gloves show in the award races, not only in wins. | D-105, analytics.ts | S |
| A manager "personality" for CPU clubs (Old school, Analytics, Small ball) shown on their page | Rivals feel like people; the Manager's office philosophies already exist. | D-106 Manager's office | S |
| Live game: pitch-by-pitch counts and a radio-call mode | The live view (D-107) shows plays; counts need the engine to keep pitches. | engine pbp | M |
| Hall of Fame for a league: induction votes from career WAR across its seasons | Gives a multi-season league a long arc. | D-101 record book | S |
| Box-score search and a player-season page inside a league (game log, splits, streaks) | The stats nerds will live here. | stored games | M |
| Head-to-head "series" mode: your club against a friend's for 7 games, no league | A five-minute way in. | engine, save codes | S |
| Season recap card: a shareable image of your club's season (pennant, record, MVP, best game) | Word of mouth without logos or photos. | canvas pixel art | S |
| Push and email digests for scheduled leagues ("Your club won 5 of 7 this week") | Brings people back without a clock. | calendar (D-100) | M |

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

- Online leagues with accounts, invite links and codes, live sync (D-106).
- Defense in the engine from the fielding grades (D-105).
- The live game in the home park with arcade hit arcs (D-107).

- My leagues hub, manager profile, next season and the record book (D-101).
