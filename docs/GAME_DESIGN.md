# Game design: fun, challenging, meaningful

The sim is the engine; this document is the game. Every system below either
creates a real decision, makes the result feel earned, or gives the result a
place in history. If a feature does none of those, it does not ship.

## Three promises

1. **Real.** Every card is a real season, regularized but never invented
   ([REGULARIZATION.md](REGULARIZATION.md)). When Ruth homers in your park, it is
   because Ruth's 1921 rates met your pitcher's.
2. **Hard to master, easy to start.** A first-timer can auto-draft and win
   games tonight. A veteran wins pennants by reading park fit, platoons, era
   blend and price, and nobody can solve it.
3. **It matters afterward.** Seasons become history: records, awards, a Hall
   of Fame, rivalries and a GM reputation that follows you between leagues.

## The core loop

| Phase | The player decides | What makes it tense |
|---|---|---|
| Build | Which seasons, at what price | A convex cap: two superstars or six regulars? |
| Fit | Park, lineup, platoons, defense, rotation | Real fit gains are worth wins, within limits |
| Manage | Strategy dials: hook, steal, bunt, IBB, pinch-hit, closer use | Each dial previews its effect before you save |
| Watch | Daily results, box scores, the pennant race | Slight randomness: the better team wins about 58% of the time |
| Adjust | Trades, waivers, call-ups, the deadline | Contending vs retooling, with the cap as the constraint |
| Remember | Awards, records, Hall of Fame, history | Legacy accumulates across seasons and leagues |

## Where the strategy comes from

- **The cap curve.** Salary is convex in value, so stars cost a premium per win.
  Stars-and-scrubs and deep-and-balanced must both be viable. The balance harness
  holds every archetype's title share within .470–.530 win% (PRODUCT.md).
- **Fit beats raw talent at the margins.** The same card is worth more in the
  right context:
  - a deadball contact hitter on turf in a big park;
  - a fly-ball pitcher in a pitcher's park;
  - a left-handed platoon bat facing a right-handed rotation.
  The draft board shows a **Fit** column for your park and league, next to raw value.
- **Parks matter, but not too much.** A home park moves an average roster by at
  most 3 wins per 162. The real lever is building a roster that suits the park.
- **League environment is a setting.** Era blend, DH, ball and mound rules
  change who is valuable. A dead-ball league makes speed and contact precious; a
  live-ball league makes power cheap to find and pitching dear.
- **Durability is real.** Playing time comes from real games played and real
  innings. A player who was a 154-game iron man stays in the lineup, and a
  part-timer needs a platoon partner.
- **Pitching staffs are puzzles.** Stamina is absolute (an 1884 workhorse goes
  nine; a modern closer goes one). Rotation size, the hook dial and bullpen roles
  interact, and fatigue carries over between games.

## Anti-meta systems

A meta forms when one plan beats every other plan. Five systems prevent it:

1. **Price follows sim value.** Salary is recomputed whenever the engine
   changes, so the price is what the card does in the sim, not what its baseball
   card says.
2. **The Exchange.** Between seasons, each card's price floats by up to ±15%
   based on how often it is drafted across all leagues and how it performed
   relative to its price. Overused bargains get expensive and neglected cards get
   cheap. The market corrects any meta that slips past the harness.
3. **Balance harness.** It runs nightly over thousands of CPU leagues with
   deliberately different GM archetypes. It checks title share, card diversity,
   era share and park effects against the PRODUCT.md targets, and it blocks any
   pricing change that fails.
4. **Fit diversity.** Because value depends on park, league rules and teammates,
   the best card for one team is rarely the best card for every team.
5. **One person per league.** Each person can be drafted once per league, so the
   best Ruth season stops being an option once someone takes it.

## Luck, honestly

Baseball is noisy, and the game should feel that way without feeling unfair.

- A seeded, reproducible sim, plus a small daily form layer calibrated to real
  game-to-game variance (D-037).
- **The Luck Ledger** on every team page: actual record vs expected record from
  runs (Pythagorean) and from component stats (BaseRuns). It also shows close-game
  record and the opponents' luck. Players learn which part was skill.
- Playoff series length is a league setting, and the setup screen says how much
  a longer series favors the better team.

## Modes

- **Prime League (default).** 4–32 teams, a draft, a season, playoffs, history.
- **Era Leagues.** Draft only from a window, such as Dead Ball 1901–19 or the
  Expansion Era. Within an era the cards fit together naturally.
- **Barnstorming Tour (single player).** Your team plays a ladder of real
  historical clubs, each built from that club's actual season cards. The ladder
  gets harder as the opponents' real team value rises. Teams are labeled by
  city, league and year (for example "New York (AL) 1927"), never by trademarked
  names. Beat a club to unlock a commemorative pennant.
- **The Weekly Challenge.** One set of rules for everyone, for example "$150M
  cap, nothing after 1960, home park Huntington Avenue." Each entry is scored
  over 1,000 seeded seasons, so the leaderboard measures roster skill, not luck.
- **Shoebox.** A roguelike draft. Open a shoebox of random cards, keep a few,
  pass the rest, and build the best 26 from what you got. Short sessions, deep
  replay.
- **Head-to-head and the Tournament of Champions** (later phases).

## Meaning and legacy

- **Awards each season**, modeled on MLB's but our own:
  - MVP, Ace of the Year, Fireman of the Year (best reliever), Comeback;
  - Skipper of the Year (manager: wins above expectation from dial choices);
  - Executive of the Year (GM: value added through draft, trades and waivers);
  - Gold glove at each position from defensive runs; a Silver Bat for the
    batting champion.
- **Record book**: single-game, season and career records per league, with the
  real-life record shown alongside ("Your Hack Wilson drove in 171; the real one
  had 191").
- **League Hall of Fame**: induction by a voting model over career value,
  peaks, awards and titles within the league.
- **GM reputation**: an Elo-style rating across every league you have played,
  shown on your profile.
- **Feats** (achievements that reward style, not grind):
  - win a pennant with no card over $30M;
  - win 100 games with an all-dead-ball roster;
  - win with five Negro Leagues stars;
  - win a title in a park that suppresses home runs with a power-hitting roster.
- **Season stories**: auto-written recaps built from the play-by-play, such as
  walk-offs, no-hitters, streaks and pennant clinchers, written in a newspaper
  voice. Built as the News page (D-164, `apps/web/src/game/media.ts`): the
  front page, the race, the stars, transactions, a dynasty's offseason, every
  club's local paper, and the wire.

## Difficulty

CPU GMs come in archetypes, each with its own drafting logic: Moneyball, Big
Spender, Speed and Defense, Platoon Nerd, Park Fitter, Old-Timer and Modernist.
Difficulty levels (Rookie, Pro, Hall of Fame) change how well the CPU reads fit
and price, not how lucky it is.

## How we know it is working

- Session-level: time to first sim under 5 minutes.
- Season retention: share of leagues that finish a season.
- Strategy diversity: no draft archetype above 20% of title winners across live
  leagues.
- Player understanding: Luck Ledger views and dial-preview usage. Players who
  understand why they lost come back.
