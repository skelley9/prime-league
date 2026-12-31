/**
 * Every setting, described for the settings screen. The app renders the
 * whole "Customize everything" sheet from this list: a control per field,
 * its one-line help under it, limits enforced, and the advanced ones folded
 * under "More options". Nothing on the screen is hand-written twice.
 */
import type { LeagueSettings } from "./settings.js";

export type FieldKind = "int" | "number" | "money" | "share" | "bool" | "choice" | "text" | "list" | "hours" | "rounds";

export interface Choice {
  value: string;
  label: string;
  help: string;
  /** Only leagues that already have it: shown when it's the league's own, never offered to a new one. */
  old?: boolean;
}

export interface Field {
  path: string;
  label: string;
  /** One line, plain English, shown under the control. */
  help: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  choices?: Choice[];
  /** Folded under "More options" in its section. */
  more?: boolean;
  /** What it changes on the field, in a line ("In games: ..."). Only for settings that change play. */
  plays?: string;
  /** Shown only when this holds (a setting that means nothing otherwise stays out of the way). */
  shownIf?: (s: LeagueSettings) => boolean;
}

const softCap = (s: LeagueSettings) => s.economy.capType === "soft";

export interface Section {
  key: keyof LeagueSettings;
  title: string;
  blurb: string;
}

export const SECTIONS: Section[] = [
  { key: "basics", title: "League", blurb: "Name, size, who can join, and CPU clubs." },
  { key: "pool", title: "Player pool", blurb: "Which real players and seasons can be drafted." },
  { key: "economy", title: "Money", blurb: "Salary cap, prices and the payroll rules." },
  { key: "roster", title: "Roster", blurb: "How many players and what a legal club needs." },
  { key: "draft", title: "Draft", blurb: "How clubs are built on draft day." },
  { key: "season", title: "Season", blurb: "Length, sim times and playing-time caps." },
  { key: "playoffs", title: "Playoffs", blurb: "Who gets in and how long the series are." },
  { key: "rules", title: "Rules of play", blurb: "DH, eras, parks and how much luck." },
  { key: "parks", title: "Ballparks", blurb: "Where each club plays its home games." },
  { key: "moves", title: "Trades and moves", blurb: "What managers can change during the season." },
  { key: "dynasty", title: "Dynasty", blurb: "Keep players from one season to the next." },
  { key: "social", title: "League life", blurb: "Chat, the newspaper, awards and history." },
  { key: "activity", title: "Inactive managers", blurb: "What happens when someone stops showing up." },
];

const bool = (path: string, label: string, help: string, more = false): Field => ({ path, label, help, kind: "bool", more });

export const FIELDS: Field[] = [
  // League
  { path: "basics.name", label: "League name", help: "Shown on invites, standings and the record book. Your own name, not a real league's.", kind: "text" },
  { path: "basics.teams", label: "Clubs", help: "2 to 32. More clubs means a thinner talent pool per club and a harder pennant; 2 is a head-to-head series.", kind: "int", min: 2, max: 32 },
  { path: "basics.humanSeats", label: "Seats for people", help: "How many clubs real people run. The rest are CPU clubs you can hand to a friend later.", kind: "int", min: 1, max: 32 },
  {
    path: "basics.visibility", label: "Who can join", help: "Private needs an invite; Link lets anyone with the link ask to join; Public lists the league in the lobby.", kind: "choice",
    choices: [
      { value: "private", label: "Invite only", help: "Only people you invite by name or code." },
      { value: "link", label: "Anyone with the link", help: "Share one link in a group chat." },
      { value: "public", label: "Public lobby", help: "Strangers can find and join it." },
    ],
  },
  bool("basics.autoApprove", "Join instantly", "Off: you approve each person before they get a seat."),
  bool("basics.cpuFill", "Fill empty seats with CPU clubs", "At draft time, any open seat becomes a CPU club so the draft never waits."),
  {
    path: "basics.cpuDifficulty", label: "CPU skill", help: "How well CPU clubs read price and fit. Never luckier, only smarter.", kind: "choice",
    choices: [
      { value: "rookie", label: "Rookie", help: "Drafts by name value; leaves bargains on the table." },
      { value: "pro", label: "Pro", help: "Reads value per dollar and roster holes." },
      { value: "hof", label: "Hall of Fame", help: "Plays the whole draft: parks, platoons and price." },
    ],
  },
  bool("basics.coManagers", "Co-managers", "Two people can run one club together.", true),
  bool("basics.multiClub", "One person, several clubs", "A person may run more than one club in this league: two friends splitting twelve clubs, or one manager running a rival on the side. Off: one club per person."),
  { path: "basics.divisions", label: "Divisions", help: "0 puts everyone in one table. Divisions need at least 3 clubs each.", kind: "int", min: 0, max: 8, more: true },
  {
    path: "basics.divisionsBy", label: "Divisions by", help: "How clubs are split into divisions when the season starts.", kind: "choice", more: true,
    choices: [
      { value: "geography", label: "Geography", help: "Clubs near each other share a division (West, East, Central...), from their home towns. Neighbors become rivals." },
      { value: "order", label: "Club order", help: "Clubs are dealt into divisions in the order they were made." },
    ],
  },

  // Player pool
  {
    path: "pool.mode", label: "Card type", help: "What a drafted player is.", kind: "choice",
    choices: [
      { value: "season", label: "Any season", help: "Every season of every player is its own card: 1927 Ruth and 1935 Ruth are different cards." },
      { value: "prime", label: "Peak season", help: "Each player once, as his most valuable season." },
      { value: "career", label: "Career average", help: "Each player's whole career, averaged into one card." },
    ],
  },
  { path: "pool.yearFrom", label: "First year", help: "Earliest season in the pool. 1871 is the National Association.", kind: "int", min: 1871, max: 2025 },
  { path: "pool.yearTo", label: "Last year", help: "Latest season in the pool.", kind: "int", min: 1871, max: 2025 },
  bool("pool.includeMlb", "American and National Leagues", "The AL and NL from 1876 (NL) and 1901 (AL) to today."),
  bool("pool.include19th", "19th-century majors", "National Association, American Association, Union Association and Players' League."),
  bool("pool.includeFederal", "Federal League", "The 1914-15 third major league."),
  bool("pool.includeNegroLeagues", "Negro Leagues", "The seven major Negro Leagues, 1920-1948, recognized as major leagues."),
  { path: "pool.minCareerGames", label: "Career games at least", help: "Counted at a 162-game pace so short schedules count fully. 0 is everyone (23,882 people).", kind: "int", min: 0, max: 3000, unit: "games" },
  { path: "pool.minSeasonAb", label: "Season at-bats at least", help: "A hitter's season qualifies with this many at-bats (or the innings below).", kind: "int", min: 0, max: 600, more: true },
  { path: "pool.minSeasonIp", label: "Season innings at least", help: "A pitcher's season qualifies with this many innings.", kind: "int", min: 0, max: 300, more: true },
  {
    path: "pool.duplicates", label: "Same player on two clubs", help: "Whether rival clubs can draft the same real player.", kind: "choice",
    choices: [
      { value: "perClub", label: "Yes, once per club", help: "You and a rival can both take 1927 Ruth; you can't carry two Ruths." },
      { value: "perLeague", label: "No, one club each", help: "Once a player is drafted, in any season, he's gone for everyone." },
      { value: "allowed", label: "Anything goes", help: "A club may even carry two seasons of one player." },
    ],
  },
  { path: "pool.excluded", label: "Removed players", help: "People taken out of this league's pool.", kind: "list", more: true },

  // Money
  { path: "economy.cap", label: "Salary cap", help: "What a club may spend on its active roster. About $7.7M a player at the default 26.", kind: "money", min: 20, max: 1000, step: 5, unit: "$M" },
  {
    path: "economy.capType", label: "Cap type", help: "Hard: no payroll may pass the cap, and that's the whole rule. Soft (for leagues that last several seasons): a club may go over, and pays for it next season.", kind: "choice", more: true,
    choices: [
      { value: "hard", label: "Hard cap", help: "Every payroll stays at or under the cap. Release a player and his salary is off the books. Simple and even: the Standard game." },
      { value: "soft", label: "Soft cap", help: "For leagues that run several seasons. Go over to keep a star and pay for it: luxury tax off next season's cap, and while over you sign only minimum-salary players. Opens the tax, apron, dead money and rollover settings." },
    ],
  },
  { path: "economy.luxuryTax", label: "Luxury tax", help: "$M taken off next season's cap for every $1M a payroll ends the season over the cap. 1.5 means $10M over costs $15M of next year's budget (at most a quarter of the cap).", kind: "number", min: 0, max: 3, step: 0.25, more: true, shownIf: softCap },
  { path: "economy.apron", label: "Apron", help: "The furthest over the cap a payroll may go, as a share of the cap. 0.15 on a $200M cap stops at $230M. 0 = no limit.", kind: "share", min: 0, max: 1, step: 0.05, more: true, shownIf: softCap },
  { path: "economy.floor", label: "Payroll floor", help: "Every club must spend at least this share of the cap by Opening Day, and no trade may drop it below. Stops a club from tanking on the cheap. 0 is off.", kind: "share", min: 0, max: 1, step: 0.05, more: true },
  {
    path: "economy.deadMoney", label: "Dead money", help: "What a player released during the season still costs against the cap. Before Opening Day, a release always costs nothing.", kind: "choice", more: true, shownIf: softCap,
    choices: [
      { value: "prorated", label: "Rest of his salary", help: "His salary for the games left stays on the cap: cut a $20M star at the halfway mark and $10M stays. Like real contracts." },
      { value: "full", label: "All of it", help: "His whole salary stays on the cap for the season. In-season moves become big decisions." },
      { value: "none", label: "Nothing", help: "His salary comes off the books at once. Free swaps all year." },
    ],
  },
  { path: "economy.rollover", label: "Rollover", help: "The share of a club's unspent cap room that carries into next season's cap, up to 10% of the cap. Spend now or bank it for a bigger build next year. 0 is off.", kind: "share", min: 0, max: 1, step: 0.25, more: true, shownIf: softCap },
  { path: "economy.minSalary", label: "Minimum salary", help: "The cheapest any card can cost.", kind: "money", min: 0, max: 5, step: 0.1, unit: "$M", more: true },
  {
    path: "economy.scale", label: "Price list", help: "How cards are priced.", kind: "choice",
    choices: [
      { value: "value", label: "Sim value", help: "What the card is worth in this league's sim, at the job he does best (recommended: no style of club comes out a bargain)." },
      { value: "sim", label: "Sim value, first version", help: "The price list this league was made with. A starter with a short season is cheap, even if he could pitch relief all year.", old: true },
      { value: "card", label: "Real-season value", help: "What the season was worth in its own era." },
    ],
  },
  { path: "economy.curveA", label: "Price floor term", help: "$M every card costs before its value.", kind: "number", min: 0, max: 5, step: 0.1, more: true },
  { path: "economy.curveB", label: "Price per win", help: "$M per win of value.", kind: "number", min: 0.5, max: 10, step: 0.1, more: true },
  { path: "economy.curveC", label: "Star premium", help: "Extra $M per win squared. Higher makes stars dearer and depth cheaper.", kind: "number", min: 0, max: 1, step: 0.01, more: true },
  bool("economy.cashInTrades", "Cash in trades", "Clubs may add cash to a trade to stay under the cap. If one side wouldn't fit, the game works out the cash that makes it fit. Cash counts on this season's payroll only: it is gone when the next season opens.", true),

  // Roster
  { path: "roster.active", label: "Active roster", help: "Players on the club. MLB carries 26: 13 position players and 13 pitchers. 25 was the rule from 1968 to 2019.", kind: "int", min: 15, max: 40 },
  { path: "roster.minPositionPlayers", label: "Position players at least", help: "Hitters a club must carry.", kind: "int", min: 9, max: 30, more: true },
  { path: "roster.minPitchers", label: "Pitchers at least", help: "Pitchers a club must carry.", kind: "int", min: 5, max: 20, more: true },
  { path: "roster.maxPitchers", label: "Pitchers at most", help: "MLB allows 13 pitchers on a 26-man roster, so the other 13 are position players. 0 = no limit.", kind: "int", min: 0, max: 30, more: true },
  bool("roster.coverPositions", "Cover every position", "At least one player who can play each of C, 1B, 2B, 3B, SS, LF, CF and RF: real games there, or a shortstop at second or third, a center fielder in a corner."),
  { path: "roster.minRealPa", label: "Real plate appearances at least", help: "The hitters' real plate appearances, at a 162-game pace, must add up to this. Stops a club of 60-PA flukes. Once the season is on, moves only have to keep 90% of it.", kind: "int", min: 0, max: 8000, step: 100, more: true },
  { path: "roster.minRealIp", label: "Real innings at least", help: "The pitchers' real innings, at a 162-game pace, must add up to this. Once the season is on, moves only have to keep 90% of it.", kind: "int", min: 0, max: 2000, step: 50, more: true },
  { path: "roster.rotation", label: "Starting rotation", help: "Starters who take turns. Four-man rotations tire arms faster.", kind: "int", min: 3, max: 6, more: true },
  { path: "roster.reserve", label: "Reserve (AAA) slots", help: "Extra players outside the cap who can be called up. 0 is off.", kind: "int", min: 0, max: 15, more: true },

  // Draft
  {
    path: "draft.type", label: "Draft type", help: "How clubs are built.", kind: "choice",
    choices: [
      { value: "open", label: "Open draft", help: "Build at your own pace: add, drop and swap players as often as you like until rosters lock. Standard's draft." },
      { value: "snake", label: "Snake (beta)", help: "Take turns; the order reverses each round. Still being tuned." },
      { value: "auction", label: "Auction (beta)", help: "Bid on players with your cap as your budget. Still being tuned." },
      { value: "auto", label: "Instant", help: "Every club auto-drafts in its chosen style. Play today." },
    ],
  },
  { path: "draft.pickClock", label: "Pick clock", help: "Snake and auction: seconds per pick. 0 = no clock; the next manager is notified and picks when ready.", kind: "int", min: 0, max: 86400, unit: "s" },
  bool("draft.overnightPause", "Pause overnight", "The clock stops from 11 pm to 8 am in the league's time zone.", true),
  bool("draft.autoPickOnTimeout", "Auto-pick when time runs out", "Takes the top of your queue, then fills in your club's style. Nobody holds up the room."),
  {
    path: "draft.order", label: "Draft order", help: "Who picks first.", kind: "choice", more: true,
    choices: [
      { value: "random", label: "Random", help: "Drawn when the draft opens, shown to everyone." },
      { value: "commissioner", label: "Set by commissioner", help: "You arrange it." },
      { value: "reverseStandings", label: "Worst picks first", help: "Dynasty leagues: last season's standings, reversed." },
    ],
  },
  { path: "draft.minRaise", label: "Minimum raise", help: "Auction: the smallest bid increase.", kind: "money", min: 0.1, max: 5, step: 0.1, unit: "$M", more: true },
  { path: "draft.openHours", label: "Open draft deadline", help: "Open draft: hours until rosters lock. 0 = no deadline; you keep changing your club until the season starts.", kind: "int", min: 0, max: 336, unit: "h", more: true },
  {
    path: "draft.scouting", label: "Scouting report", help: "How much managers see when they pick, as a ladder: each level adds one layer. Prices always come from the sim.", kind: "choice",
    choices: [
      { value: "box", label: "Box scores", help: "Real season lines only: hits, homers, AVG, ERA, wins. The old-school GM." },
      { value: "stats", label: "Stat sheet", help: "Adds OPS+, ERA+, FIP, K% and other league-adjusted stats. Standard's setting." },
      { value: "grades", label: "Scout's grades", help: "Adds 20-80 grades for hitting, pitching and fielding." },
      { value: "full", label: "Front office", help: "Adds the sim's own numbers: translated stats and projected wins. Easiest; good for a first league." },
    ],
  },
  bool("draft.ratings", "0-100 ratings", "Video-game ratings for every skill: contact, power, eye, speed, stealing, glove, range, arm, durability, stuff, control, stamina and more. Each is a percentile against regulars in history, measured against his own league (99 is the top 1%). Off keeps the GM game about real stats; on makes the pool quicker to read."),
  { path: "draft.lockDate", label: "Roster lock date", help: "Open draft: the commissioner's lock date. Blank locks rosters when the season starts.", kind: "text", more: true },

  // Season
  { path: "season.games", label: "Games", help: "Per club. 162 is a full season; 40 finishes in two weeks. 0 skips the regular season and goes straight to the playoffs: with two clubs, a single series.", kind: "int", min: 0, max: 162 },
  {
    path: "season.advance", label: "Season advance", help: "Who moves the calendar.", kind: "choice",
    choices: [
      { value: "scheduled", label: "On a schedule", help: "The league plays itself at its sim times, so the season unfolds over days or weeks. Opening the league catches up on any days that are due." },
      { value: "manual", label: "Commissioner presses play", help: "Nothing happens until the commissioner sims a day, a week, a month or the rest of the season." },
    ],
  },
  { path: "season.simsPerDay", label: "Sim days per real day", help: "How fast a scheduled season moves. 1 is a real season, one game day a day; 7 plays a week a day (162 games in about 4 weeks); 24 plays a day every hour.", kind: "int", min: 1, max: 24 },
  { path: "season.simHours", label: "Sim times", help: "Hours (league time zone) when each day's games are played.", kind: "hours", more: true },
  { path: "season.seriesLength", label: "Series length", help: "Games in a row against the same club.", kind: "int", min: 1, max: 5, more: true },
  bool("season.allStarBreak", "All-Star Game", "A midseason game between the league's best, voted by managers.", true),
  { path: "season.usageCap", label: "Playing-time cap", help: "A card can play this share of its real season (at a 162-game pace), scaled to the schedule. 1.25 = 25% over; past it he plays tired. 0 = no cap.", kind: "share", min: 0, max: 2, step: 0.05, more: true },

  // Playoffs
  { path: "playoffs.teams", label: "Playoff clubs", help: "How many clubs get in. 0 crowns the best record.", kind: "int", min: 0, max: 16 },
  { path: "playoffs.rounds", label: "Series lengths", help: "Games per round, first round first: best of 3, 5, 7.", kind: "rounds", more: true },
  { path: "playoffs.byes", label: "First-round byes", help: "Top seeds that skip the first round.", kind: "int", min: 0, max: 8, more: true },
  bool("playoffs.reseed", "Reseed each round", "The best remaining seed always plays the worst.", true),
  {
    path: "playoffs.tiebreak", label: "Ties for a spot", help: "How a tie for the last spot is settled.", kind: "choice", more: true,
    choices: [
      { value: "game163", label: "Play a tiebreaker game", help: "Game 163, sudden death." },
      { value: "headToHead", label: "Head-to-head record", help: "Then run differential." },
      { value: "runDiff", label: "Run differential", help: "Simple and instant." },
    ],
  },

  // Rules
  bool("rules.dh", "Designated hitter", "Pitchers don't bat. Off plays the pre-1973 (NL pre-2022) game."),
  bool("rules.extraInningsRunner", "Runner on second in extras", "The 2020s rule that ends extra innings sooner.", true),
  bool("rules.threeBatterMin", "Three-batter minimum", "A reliever faces three batters or finishes the inning (MLB since 2020). Off brings back the one-batter lefty specialist.", true),
  {
    path: "rules.environment", label: "League environment", help: "The run-scoring world your league plays in.", kind: "choice",
    choices: [
      { value: "average", label: "All-time average", help: "The average big-league season since 1947: about 4.4 runs, 6 strikeouts and a home run a game for each club. Every era meets in the middle." },
      { value: "neutral", label: "Today's game", help: "The 2019 American League, from the year with more strikeouts and more home runs than any other." },
      { value: "season", label: "A real season", help: "Play in 1968's pitching world or 2000's slugging one." },
    ],
  },
  { path: "rules.environmentYear", label: "Environment season", help: "Used when the environment is a real season.", kind: "int", min: 1871, max: 2025, more: true },
  { path: "rules.eraBlend", label: "Era adjustment", help: "1 compares players to their own league; 0 plays raw stat lines (dead-ball hitters suffer, 1930 hitters soar).", kind: "share", min: 0, max: 1, step: 0.05, more: true },
  { path: "rules.parkStrength", label: "Park effects", help: "1 is the real effect. 0 makes every park neutral; 1.5 exaggerates them.", kind: "share", min: 0, max: 1.5, step: 0.05, more: true },
  { path: "rules.chaos", label: "Luck", help: "Game-to-game randomness. 1 matches real seasons; lower favors the better club.", kind: "share", min: 0.5, max: 1.5, step: 0.05, more: true },
  bool("rules.injuries", "Injuries", "Players miss games at real-life rates, more for heavy workloads.", true),
  bool("rules.fatigue", "Fatigue", "Tired pitchers lose stuff; catchers and everyday players need days off.", true),
  bool("rules.platoon", "Platoon splits", "Lefties hit righties better and the other way round.", true),
  bool("rules.calibrate", "Score like the era", "A league of drafted stars hits far better than an average league. On: at Opening Day the sim measures your league and scales every outcome so it scores like the environment (about 4.5 runs a game for each club in the all-time average). Who's better than whom doesn't change. Off: the talent decides, and every club scores about a run a game more.", true),

  // Parks
  {
    path: "parks.home", label: "Home parks", help: "Where each club plays.", kind: "choice",
    choices: [
      { value: "choose", label: "Each club chooses", help: "Any real park-season from 1871 on, or a custom park." },
      { value: "random", label: "Drawn at random", help: "Assigned before the draft, so you build for it." },
      { value: "neutral", label: "All neutral", help: "Parks don't matter in this league." },
    ],
  },
  bool("parks.customParks", "Custom parks", "Clubs may build their own park in the park builder."),
  {
    path: "parks.customParkLimit", label: "Custom park limits", help: "How extreme a custom park may play.", kind: "choice", more: true,
    choices: [
      { value: "realRange", label: "Within real history", help: "No factor beyond the most extreme real park." },
      { value: "mild", label: "Mild", help: "Inside real history, and every effect at half strength." },
      { value: "off", label: "No limits", help: "Truly anything: 150-foot fences or a 900-foot canyon, a 200-foot wall, the top of Everest, a 100-mph gale. The sim plays it exactly as the physics says." },
    ],
  },

  // Moves
  bool("moves.trades", "Trades", "Clubs may trade players (and cash, if allowed)."),
  {
    path: "moves.tradeReview", label: "Trade review", help: "Who can stop a lopsided trade.", kind: "choice",
    choices: [
      { value: "vote", label: "League vote", help: "Goes through unless a third of the league objects within 24 hours." },
      { value: "commissioner", label: "Commissioner", help: "You approve every trade." },
      { value: "none", label: "None", help: "Trades go through at once." },
    ],
  },
  { path: "moves.tradeDeadline", label: "Trade deadline", help: "Share of the season after which trades stop. 0.67 is about August 1.", kind: "share", min: 0, max: 1, step: 0.05, more: true },
  bool("moves.waivers", "Waivers", "A released player waits two game days, and the club with the worst record gets first claim. After that anyone can sign him.", true),
  bool("moves.freeAgency", "Free agents", "Sign undrafted players during the season.", true),
  bool("moves.selfTrades", "Trades between your own clubs", "When one person runs two clubs, they may trade between them. Off: your clubs trade only with other people's clubs and CPU clubs."),
  { path: "moves.movesPerWeek", label: "Moves per week", help: "Signings, claims and releases a club can make in any 7 game days. Adding one player for another is one move. 0 = unlimited.", kind: "int", min: 0, max: 50, more: true },

  // Dynasty
  // A real league (D-161) is picked on its own card in the new-league wizard (year, league, club); no section lists these.
  {
    path: "real.mode", label: "Real league", help: "Off: every club is drafted. Join: your drafted club takes one real club's place in a real league-season. Manage: you run one of the real clubs with its real roster.", kind: "choice",
    choices: [
      { value: "off", label: "Off", help: "The usual league: every club is drafted." },
      { value: "join", label: "Join a real season", help: "Real clubs with real rosters; yours is drafted under the cap." },
      { value: "manage", label: "Manage a real club", help: "You run one real club with the players it really had." },
    ],
  },
  { path: "real.year", label: "Real season", help: "The year of the real league-season the clubs come from.", kind: "int", min: 1871, max: 2025 },
  { path: "real.lg", label: "Real league", help: "Which league that year, as the record book codes it (AL, NL, NNL...).", kind: "text" },
  { path: "real.team", label: "Real club", help: "The club you replace or run, by its record-book id; blank picks the last-place club (join) or the champion (manage).", kind: "text" },
  bool("dynasty.on", "Dynasty league", "The league goes on season after season with the same clubs: rosters carry over, players age, and a rookie draft brings new ones."),
  {
    path: "dynasty.carry", label: "What carries over", help: "What each club keeps when a season ends. Anyone not kept goes back to the pool.", kind: "choice",
    choices: [
      { value: "all", label: "The whole roster", help: "A franchise: every player and prospect stays, a year older." },
      { value: "keepers", label: "Keepers only", help: "Each club keeps its best players (by WAR) up to the keeper count; the rest are let go." },
    ],
  },
  { path: "dynasty.keepers", label: "Keepers", help: "With keepers only: how many players each club keeps into next season.", kind: "int", min: 1, max: 40, more: true },
  bool("dynasty.agingCards", "Players develop", "Each offseason every player grows or ages a year: half by his real career's next season (while it lasts), half by history's average at his age, with a little luck. Off: cards stay as they are."),
  bool("dynasty.inSeason", "Develop during the season", "With players developing: half of each player's year shows during the season, in four steps (about every six weeks), so a rookie can break out by August and a veteran can fade down the stretch; the winter finishes the change. Salaries stay as signed until the offseason. Off: all of it happens in the offseason."),
  { path: "dynasty.rookieRounds", label: "Rookie draft rounds", help: "Each offseason, generated prospects are drafted worst record first, one per club a round, into the reserve. 0 = no rookie draft.", kind: "int", min: 0, max: 10 },
  {
    path: "dynasty.prospects", label: "Prospects", help: "What the made-up rookies are built from.", kind: "choice", more: true,
    choices: [
      { value: "blend", label: "A blend", help: "A third of each kind below." },
      { value: "real", label: "Built on real players", help: "Each is modeled attribute by attribute on a real player's career (his own name; the scouting report says who)." },
      { value: "random", label: "Random", help: "Every attribute drawn from the modern game's spread." },
      { value: "mix", label: "Half and half", help: "Each prospect is half a real player's career, half random." },
    ],
  },
  {
    path: "dynasty.world", label: "Players", help: "Who plays in the league. Made up: no real players at all. Every player is generated, built on real careers, at random or a mix (as Prospects says), at every age from rookies to veterans, and the rookie draft brings new ones each year.", kind: "choice",
    choices: [
      { value: "history", label: "Real players", help: "Real player-seasons, and made-up prospects from the rookie draft." },
      { value: "created", label: "All made up", help: "A league of generated players only, with their own names, ages and careers." },
    ],
  },
  { path: "dynasty.devRandom", label: "Development luck", help: "How far a season can swing a player's growth or decline. 0% is by the book, 100% is history's spread, 200% is wild.", kind: "share", min: 0, max: 2, step: 0.25, more: true },

  // League life
  bool("social.chat", "League chat", "A message board and draft-room chat."),
  bool("social.newspaper", "The newspaper", "A News page: the pennant race, streaks, award races, leaders, trades and signings, the offseason, and every club's local paper, written from this league's games. Off hides it. Never changes a game."),
  bool("social.awards", "Awards", "MVP, Ace of the Year, Gold Gloves, Skipper and Executive of the Year."),
  bool("social.hallOfFame", "Hall of Fame", "Great league careers go in when a season ends: players by WAR and awards with one club, managers by titles.", true),
  bool("social.publicBoxScores", "Public box scores", "Anyone with the link can read box scores and standings.", true),

  // Activity
  { path: "activity.autopilotAfterDays", label: "Autopilot after", help: "Days without a visit before the CPU sets the club's lineup and moves. 0 is never.", kind: "int", min: 0, max: 30, unit: "days" },
  bool("activity.replaceInactive", "Replace inactive managers", "You may hand a club that has gone quiet to a new person.", true),
];

export const FIELD_BY_PATH = new Map(FIELDS.map((f) => [f.path, f]));

/** What a setting changes on the field (D-125), for the settings that change play. */
const PLAYS: Record<string, string> = {
  "basics.teams": "More clubs spread the stars thinner (when each player goes to one club) and make a pennant harder to win.",
  "basics.cpuDifficulty": "Smarter CPU clubs build better rosters for the same money and drive harder trade bargains. The games themselves are never tilted.",
  "pool.duplicates": "Shared players let every club chase the same great seasons; one club each turns the draft into a race for the few best cards.",
  "economy.cap": "More money buys more stars per club: deeper lineups and staffs. A tight cap rewards bargains, platoons and smart parks.",
  "roster.minRealPa": "Makes sure your hitters have real seasons behind them. Without enough, regulars run out of playing time and the bench plays more.",
  "roster.minRealIp": "Makes sure your staff has real innings behind it. Without enough, starters run out of innings and the bullpen covers more.",
  "roster.rotation": "Fewer starters means your best arms start more often, but with fatigue on they tire sooner.",
  "draft.scouting": "Only changes what you see while building. Players play exactly the same.",
  "draft.ratings": "Only changes what you see. The sim plays the real rates the ratings come from, so they never disagree with games.",
  "season.games": "Short seasons are closer to a coin flip; over 162 games the better club usually wins out.",
  "season.usageCap": "Lower makes a deep bench and rotation matter; 0 lets your stars play every day no matter how little they played for real.",
  "playoffs.teams": "More playoff clubs keep more races alive into September; fewer make every regular-season game count.",
  "playoffs.rounds": "A short series is close to a coin flip; a best-of-seven favors the better club.",
  "rules.dh": "With the DH a ninth real hitter bats instead of the pitcher: more runs, and pitchers are never pinch-hit for.",
  "rules.extraInningsRunner": "A runner starts on second base in every extra inning, so extra-inning games end sooner.",
  "rules.threeBatterMin": "Relievers must face three batters (or finish the inning), so one-batter matchup lefties lose value.",
  "rules.environment": "Sets how many runs the whole league scores. Every card is translated into it, so a pitcher's world shrinks every lineup and a slugger's world lifts them.",
  "rules.eraBlend": "Lower lets raw era numbers through: 1930 hitters and dead-ball pitchers play bigger than their peers would allow.",
  "rules.parkStrength": "Scales every park's effect on runs, homers and hits. 0 makes your choice of park irrelevant.",
  "rules.chaos": "Lower makes the better club win more often; higher gives underdogs more days.",
  "rules.injuries": "Players miss games (about 9 injuries a club a season in our tests), so depth matters.",
  "rules.fatigue": "Tired hitters and pitchers play a little worse: rest days, rotation size and bullpen use start to matter.",
  "rules.platoon": "Batters hit better against opposite-hand pitchers, as in real life, so lefty-righty balance and platoons pay off.",
  "rules.calibrate": "Scoring stays at the environment's level, so stat lines look like real ones and a run is worth what prices assume. Off, a league of stars scores about a run a game more for each club.",
  "parks.home": "Each club's park changes runs, homers, doubles and triples in its home games, which favors some kinds of rosters.",
  "parks.customParkLimit": "How far a built park can push scoring. Held to history keeps it inside the most extreme real park.",
};
for (const f of FIELDS) if (PLAYS[f.path]) f.plays = PLAYS[f.path];
