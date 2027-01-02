/**
 * Every setting, described for the settings screen. The app renders the
 * whole "Every setting" list from here: each one's name, what it is, its
 * control, and what the league's own value comes to; the advanced ones are
 * folded under "More options", and one that means nothing for a league (a
 * luxury tax without a soft cap) isn't shown at all. Nothing is written twice.
 */
import { ALL_STAR, type LeagueSettings } from "./settings.js";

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
  /** What the setting is, in plain English, shown between its name and its control. */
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
  /** What the league's own value comes to, worked out ("$7.7M a player on average."), shown under the control. */
  now?: (s: LeagueSettings) => string | undefined;
  /** Shown only when this holds (a setting that means nothing otherwise stays out of the way). */
  shownIf?: (s: LeagueSettings) => boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const money = (x: number) => `$${Number(x.toFixed(1))}M`;

/** A setting's value as people read it: "125%", "$200M", "162". */
export function say(f: Pick<Field, "kind" | "choices">, v: unknown): string {
  if (typeof v === "number") return f.kind === "share" ? pct(v) : f.kind === "money" ? `$${v}M` : v.toLocaleString("en-US");
  if (typeof v === "boolean") return v ? "on" : "off";
  if (Array.isArray(v)) return v.join(", ");
  return f.choices?.find((c) => c.value === v)?.label ?? String(v ?? "");
}

/** Conditions a setting needs before it means anything (D-200): the others stay off the screen. */
const on = {
  softCap: (s: LeagueSettings) => s.real.mode !== "manage" && s.economy.capType === "soft",
  dynasty: (s: LeagueSettings) => s.dynasty.on,
  develops: (s: LeagueSettings) => s.dynasty.on && s.dynasty.agingCards,
  /** The clubs are the league's own, not a real season's (D-161). */
  ownClubs: (s: LeagueSettings) => s.real.mode === "off",
  /** Somebody drafts a club under the cap. When people only run real clubs there's no draft, no cap and no pool. */
  drafted: (s: LeagueSettings) => s.real.mode !== "manage",
  /** Real players are drafted (not a made-up league, D-166). */
  realPlayers: (s: LeagueSettings) => s.real.mode !== "manage" && !(s.dynasty.on && s.dynasty.world === "created"),
  simPrices: (s: LeagueSettings) => s.real.mode !== "manage" && s.economy.scale !== "card",
  playoffs: (s: LeagueSettings) => s.playoffs.teams > 1,
  regularSeason: (s: LeagueSettings) => s.season.games > 0,
  schedule: (s: LeagueSettings) => s.season.advance === "scheduled",
  trades: (s: LeagueSettings) => s.moves.trades,
  signings: (s: LeagueSettings) => s.moves.freeAgency,
  allStar: (s: LeagueSettings) => s.basics.teams >= ALL_STAR.clubs && s.season.games >= ALL_STAR.games,
  /** Set somewhere else in the app, never on the settings sheet. */
  elsewhere: () => false,
};

export interface Section {
  key: keyof LeagueSettings;
  title: string;
  blurb: string;
}

export const SECTIONS: Section[] = [
  { key: "basics", title: "League", blurb: "The clubs, and who runs them." },
  { key: "pool", title: "Player pool", blurb: "Which players and seasons can be drafted." },
  { key: "economy", title: "Money", blurb: "The salary cap and what players cost." },
  { key: "roster", title: "Roster", blurb: "How many players, and what a legal club needs." },
  { key: "draft", title: "Draft room", blurb: "What managers see when they pick." },
  { key: "season", title: "Season", blurb: "How long it is and how fast it's played." },
  { key: "playoffs", title: "Playoffs", blurb: "Who gets in and how long the series are." },
  { key: "rules", title: "Rules of play", blurb: "The DH, the era you play in, injuries and fatigue." },
  { key: "parks", title: "Ballparks", blurb: "Where each club plays its home games." },
  { key: "moves", title: "Trades and moves", blurb: "What managers can change during the season." },
  { key: "dynasty", title: "Dynasty", blurb: "The same clubs, season after season." },
  { key: "social", title: "League life", blurb: "Chat, the newspaper, the All-Star Game and the Hall of Fame." },
];

const bool = (path: string, label: string, help: string, over: Partial<Field> = {}): Field => ({ path, label, help, kind: "bool", ...over });

/** What a player worth this many wins costs, on the sim's price lists. */
export const priceOf = (s: LeagueSettings, wins: number) => Math.max(s.economy.minSalary, s.economy.curveA + s.economy.curveB * wins + s.economy.curveC * wins * wins);

/**
 * How long a scheduled league takes, in real days. The regular season has a
 * day off after every six series, and with an odd number of clubs somebody
 * sits out each one; a playoff series is counted at its longest.
 */
export function seasonDays(s: LeagueSettings, perDay = s.season.simsPerDay): { season: number; playoffs: number } {
  const n = s.basics.teams, games = n % 2 ? Math.ceil((s.season.games * n) / (n - 1)) : s.season.games;
  const off = games ? Math.floor((Math.ceil(games / Math.max(1, s.season.seriesLength)) - 1) / 6) : 0;
  const post = s.playoffs.teams > 1 ? s.playoffs.rounds.reduce((a, g) => a + g, 0) : 0;
  return { season: Math.ceil((games + off) / Math.max(1, perDay)), playoffs: Math.ceil(post / Math.max(1, perDay)) };
}

/** "5 days", "about 9 weeks", "about 6 months". */
export const howLong = (days: number) => (days <= 10 ? `${days} day${days === 1 ? "" : "s"}` : days < 100 ? `about ${Math.round(days / 7)} weeks` : `about ${Math.round(days / 30.4)} months`);

/** From Opening Day to a champion, for a format's card: "About 9 weeks", "As fast as you like". */
export function lengthLine(s: LeagueSettings): string {
  if (s.season.advance === "manual") return s.season.games ? "As fast as you like" : "One evening";
  const d = seasonDays(s), all = howLong(d.season + d.playoffs);
  return `${all[0]!.toUpperCase()}${all.slice(1)}${s.dynasty.on ? " a season" : ""}`;
}

/** What the pace comes to: "162 games take about 8 weeks, and the playoffs up to 5 days more." */
export function paceLine(s: LeagueSettings, perDay = s.season.simsPerDay): string {
  const d = seasonDays(s, perDay), post = howLong(d.playoffs).replace("about ", "");
  if (!s.season.games) return `The playoffs take up to ${post}.`;
  return `${s.season.games} games take ${howLong(d.season)}${d.playoffs ? `, and the playoffs up to ${post} more` : ""}.`;
}

export const FIELDS: Field[] = [
  // League
  { path: "basics.name", label: "League name", help: "Shown on invites, standings and the record book. Your own name, not a real league's.", kind: "text" },
  {
    path: "basics.teams", label: "Clubs", help: "People and CPU clubs together, 2 to 32.", kind: "int", min: 2, max: 32, shownIf: on.ownClubs,
    now: (s) => `${s.basics.divisions > 1 ? `${s.basics.divisions} divisions` : "No divisions"}, and ${s.playoffs.teams > 1 ? `the top ${s.playoffs.teams} make the playoffs` : "the best record takes the pennant"}.`,
  },
  {
    path: "basics.visibility", label: "Who can join", help: "Set on the Invite friends sheet, once the league is online.", kind: "choice", shownIf: on.elsewhere,
    choices: [
      { value: "link", label: "By invite", help: "People with the league's link or code." },
      { value: "public", label: "Public lobby", help: "Listed on the Join page too: anyone signed in can take an open club until the season starts." },
    ],
  },
  {
    path: "basics.cpuDifficulty", label: "CPU clubs", help: "How well they build and trade. The games themselves are never tilted.", kind: "choice",
    choices: [
      { value: "rookie", label: "Rookie", help: "Drafts by name value and leaves bargains on the table." },
      { value: "pro", label: "Pro", help: "Reads value for money and fills its holes." },
      { value: "hof", label: "Hall of Fame", help: "Plays every angle: parks, platoons and price." },
    ],
  },
  bool("basics.multiClub", "One person, several clubs", "Two friends can split twelve clubs, or one can run a rival on the side. Off: one club per person."),
  { path: "basics.divisions", label: "Divisions", help: "0 puts everyone in one table. A division needs at least 3 clubs.", kind: "int", min: 0, max: 8, more: true, shownIf: on.ownClubs },
  {
    path: "basics.divisionsBy", label: "Divisions by", help: "How clubs are split when the season starts.", kind: "choice", more: true, shownIf: (s) => on.ownClubs(s) && s.basics.divisions > 0,
    choices: [
      { value: "geography", label: "Geography", help: "By home town: neighbors share a division (West, East, Central...) and become rivals." },
      { value: "order", label: "Club order", help: "In the order the clubs were made." },
    ],
  },

  // Player pool
  {
    path: "pool.mode", label: "What you draft", help: "Single seasons, or whole players.", kind: "choice", shownIf: on.realPlayers,
    choices: [
      { value: "season", label: "Any season", help: "Every season of every player is its own card: 1927 Ruth and 1935 Ruth are different cards." },
      { value: "prime", label: "Peak season", help: "Each player once, at his most valuable season." },
    ],
  },
  { path: "pool.yearFrom", label: "First year", help: "The earliest season in the pool. The first major league played in 1871.", kind: "int", min: 1871, max: 2025, shownIf: on.realPlayers },
  { path: "pool.yearTo", label: "Last year", help: "The latest season in the pool.", kind: "int", min: 1871, max: 2025, shownIf: on.realPlayers },
  bool("pool.includeMlb", "American and National Leagues", "The NL since 1876 and the AL since 1901.", { shownIf: on.realPlayers }),
  bool("pool.include19th", "19th-century majors", "National Association, American Association, Union Association and Players' League.", { shownIf: on.realPlayers }),
  bool("pool.includeFederal", "Federal League", "The third major league of 1914 and 1915.", { shownIf: on.realPlayers }),
  bool("pool.includeNegroLeagues", "Negro Leagues", "The seven major Negro Leagues, 1920 to 1948.", { shownIf: on.realPlayers }),
  { path: "pool.minCareerGames", label: "Career games at least", help: "Leaves out short careers. Counted at a 162-game pace, so short schedules count in full. 0 is everyone: 23,882 people.", kind: "int", min: 0, max: 3000, unit: "games", shownIf: on.realPlayers },
  { path: "pool.minSeasonAb", label: "At-bats at least", help: "What a hitter's season needs to be in the pool.", kind: "int", min: 0, max: 600, more: true, shownIf: (s) => on.realPlayers(s) && s.pool.mode === "season" },
  { path: "pool.minSeasonIp", label: "Innings at least", help: "What a pitcher's season needs to be in the pool.", kind: "int", min: 0, max: 300, more: true, shownIf: (s) => on.realPlayers(s) && s.pool.mode === "season" },
  {
    path: "pool.duplicates", label: "Same player on two clubs", help: "Whether you and a rival can both have him.", kind: "choice", shownIf: on.drafted,
    choices: [
      { value: "perClub", label: "Yes, once per club", help: "You and a rival can both take 1927 Ruth. Nobody can carry two Ruths." },
      { value: "perLeague", label: "No, one club each", help: "Once a player is drafted, in any season, he's gone for everyone else." },
      { value: "allowed", label: "Anything goes", help: "A club may even carry two seasons of one player." },
    ],
  },
  { path: "pool.excluded", label: "Players left out", help: "House rules: nobody can draft them, in any season.", kind: "list", more: true, shownIf: on.realPlayers },

  // Money
  { path: "economy.cap", label: "Salary cap", help: "What a club may spend on its roster.", kind: "money", min: 20, max: 1000, step: 5, shownIf: on.drafted, now: (s) => `${money(s.economy.cap / s.roster.active)} a player on average.` },
  {
    path: "economy.capType", label: "At the cap", help: "What happens to a club that wants to spend more.", kind: "choice", more: true, shownIf: on.drafted,
    choices: [
      { value: "hard", label: "Hard cap", help: "No payroll may pass it. Release a player and his salary is off the books. Simple and even: the Sim League's rule." },
      { value: "soft", label: "Soft cap", help: "For leagues that last several seasons: a club may go over to keep a star, and pays. A luxury tax comes off next season's cap, and while it's over it signs only minimum-salary players." },
    ],
  },
  {
    path: "economy.luxuryTax", label: "Luxury tax", help: "What comes off next season's cap for every $1M a club ends the season over it, never more than a quarter of the cap.", kind: "money", min: 0, max: 3, step: 0.25, more: true, shownIf: on.softCap,
    now: (s) => (s.economy.luxuryTax ? `$10M over costs ${money(Math.min(10 * s.economy.luxuryTax, s.economy.cap / 4))} of next season's cap.` : "No tax."),
  },
  {
    path: "economy.apron", label: "Furthest over the cap", help: "How far past the cap a payroll may go. 0% is no limit.", kind: "share", min: 0, max: 1, step: 0.05, more: true, shownIf: on.softCap,
    now: (s) => (s.economy.apron ? `No payroll passes ${money(s.economy.cap * (1 + s.economy.apron))}.` : "No limit."),
  },
  {
    path: "economy.floor", label: "Payroll floor", help: "The share of the cap every club must spend by Opening Day, so nobody tanks on the cheap. No trade may drop a payroll below it. 0% is off.", kind: "share", min: 0, max: 1, step: 0.05, more: true, shownIf: on.drafted,
    now: (s) => (s.economy.floor ? `At least ${money(s.economy.cap * s.economy.floor)}.` : undefined),
  },
  {
    path: "economy.deadMoney", label: "Released players", help: "What a player let go during the season still costs against the cap. Before Opening Day a release costs nothing.", kind: "choice", more: true, shownIf: on.softCap,
    choices: [
      { value: "prorated", label: "Rest of his salary", help: "Cut a $20M star at the halfway mark and $10M stays. Like real contracts." },
      { value: "full", label: "All of it", help: "His whole salary stays on the cap for the season, so every move is a big decision." },
      { value: "none", label: "Nothing", help: "His salary comes off the books at once. Free swaps all year." },
    ],
  },
  { path: "economy.rollover", label: "Unspent cap room", help: "How much of it a club carries into next season, up to 10% of the cap: spend now, or bank it for a bigger build next year. 0% is none.", kind: "share", min: 0, max: 1, step: 0.25, more: true, shownIf: on.softCap },
  { path: "economy.minSalary", label: "Minimum salary", help: "The least any player costs.", kind: "money", min: 0, max: 5, step: 0.1, more: true, shownIf: on.drafted },
  {
    path: "economy.scale", label: "Prices", help: "What a player's price is based on.", kind: "choice", shownIf: on.drafted,
    choices: [
      { value: "value", label: "Sim value", help: "What he's worth in this league's games, at the job he does best. Recommended: no style of club comes out a bargain." },
      { value: "sim", label: "Sim value, first version", help: "The price list this league was made with. A starter with a short season is cheap, even if he could pitch relief all year.", old: true },
      { value: "card", label: "Real-season value", help: "What his season was worth in its own time. Some styles of club come out as bargains." },
    ],
  },
  { path: "economy.curveA", label: "Base price", help: "What every player costs before his value is added.", kind: "money", min: 0, max: 5, step: 0.1, more: true, shownIf: on.simPrices },
  { path: "economy.curveB", label: "Price per win", help: "What each win of value adds.", kind: "money", min: 0.5, max: 10, step: 0.1, more: true, shownIf: on.simPrices },
  {
    path: "economy.curveC", label: "Star premium", help: "Extra on top, per win squared: higher makes stars dearer and depth cheaper.", kind: "money", min: 0, max: 1, step: 0.01, more: true, shownIf: on.simPrices,
    now: (s) => `A 2-win regular costs about ${money(priceOf(s, 2))}, a 5-win star ${money(priceOf(s, 5))}.`,
  },
  bool("economy.cashInTrades", "Cash in trades", "When a trade would put one side over the cap, the game works out the cash that makes it fit. Cash counts on this season's payroll only.", { more: true, shownIf: (s) => on.drafted(s) && s.moves.trades }),

  // Roster
  { path: "roster.active", label: "Roster size", help: "The majors carry 26 players: at least 13 hitters, at most 13 pitchers.", kind: "int", min: 15, max: 40 },
  { path: "roster.minPositionPlayers", label: "Hitters at least", help: "The fewest a club may carry.", kind: "int", min: 9, max: 30, more: true },
  { path: "roster.minPitchers", label: "Pitchers at least", help: "The fewest a club may carry.", kind: "int", min: 5, max: 20, more: true },
  { path: "roster.maxPitchers", label: "Pitchers at most", help: "The majors allow 13 on a 26-man roster. 0 is no limit.", kind: "int", min: 0, max: 30, more: true },
  bool("roster.coverPositions", "Cover every position", "Every club needs someone who can play each spot: real games there, or a shortstop at second or third, or a center fielder in a corner.", { shownIf: on.drafted }),
  { path: "roster.minRealPa", label: "Real plate appearances at least", help: "What your hitters' real seasons must add up to, at a 162-game pace, so nobody fields a club of 60-PA flukes. Once the season is on, moves only have to keep 90% of it.", kind: "int", min: 0, max: 8000, step: 100, more: true, shownIf: on.drafted },
  { path: "roster.minRealIp", label: "Real innings at least", help: "What your pitchers' real seasons must add up to, at a 162-game pace. Once the season is on, moves only have to keep 90% of it.", kind: "int", min: 0, max: 2000, step: 50, more: true, shownIf: on.drafted },
  { path: "roster.rotation", label: "Starting rotation", help: "How many starters take turns.", kind: "int", min: 3, max: 6, more: true },
  { path: "roster.reserve", label: "Reserve (AAA) spots", help: "Where drafted rookies wait, outside the cap, until they're called up.", kind: "int", min: 0, max: 15, more: true, shownIf: on.dynasty },

  // Draft room
  {
    path: "draft.scouting", label: "Scouting report", help: "How much managers see when they pick. Each level adds to the one before.", kind: "choice",
    choices: [
      { value: "box", label: "Box scores", help: "Real season lines only: hits, homers, AVG, ERA, wins. The old-school GM." },
      { value: "stats", label: "Stat sheet", help: "Adds OPS+, ERA+, FIP, K% and other league-adjusted stats. The Sim League's setting." },
      { value: "grades", label: "Scout's grades", help: "Adds 20-80 grades for hitting, pitching and fielding." },
      { value: "full", label: "Front office", help: "Adds the sim's own numbers: translated stats and projected wins. Easiest; good for a first league." },
    ],
  },
  bool("draft.ratings", "0-100 ratings", "Video-game ratings for every skill, from contact and power to stuff and stamina: 99 is the top 1% of regulars, each measured against his own league. Off keeps the screen to real stats."),

  // Season
  { path: "season.games", label: "Games", help: "For each club. 162 is a full season; 0 goes straight to the playoffs.", kind: "int", min: 0, max: 162 },
  {
    path: "season.advance", label: "Who plays the games", help: "Whether days are played by hand or by the calendar. You can change it any time during the season.", kind: "choice",
    choices: [
      { value: "manual", label: "I press play", help: "Nothing happens until the commissioner plays a day, a week, a month or the rest of the season." },
      { value: "scheduled", label: "On a schedule", help: "The league plays its game days by itself at set times. Opening the league catches up on anything due." },
    ],
  },
  { path: "season.simsPerDay", label: "Pace", help: "How many of the season's days are played each real day.", kind: "int", min: 1, max: 24, unit: "a day", shownIf: on.schedule, now: (s) => paceLine(s) },
  { path: "season.simHours", label: "Game times", help: "When each of them is played, by the commissioner's clock.", kind: "hours", more: true, shownIf: on.schedule },
  { path: "season.seriesLength", label: "Series length", help: "Games in a row against the same club.", kind: "int", min: 1, max: 5, more: true, shownIf: on.regularSeason },
  { path: "season.usageCap", label: "Playing-time cap", help: "How much of his real season a player can play here. 125% is a quarter more than he really did, at a 162-game pace; past it he plays tired. 0% is no cap.", kind: "share", min: 0, max: 2, step: 0.05, more: true, shownIf: on.regularSeason },

  // Playoffs
  {
    path: "playoffs.teams", label: "Playoff clubs", help: "How many get in. 0 gives the pennant to the best record.", kind: "int", min: 0, max: 16,
    now: (s) => (s.playoffs.teams > 1 && s.playoffs.byes > 0 ? `The top ${s.playoffs.byes === 1 ? "seed skips" : `${s.playoffs.byes} seeds skip`} the first round.` : undefined),
  },
  { path: "playoffs.rounds", label: "Series lengths", help: "Best of how many, round by round.", kind: "rounds", shownIf: on.playoffs },
  // Worked out from how many clubs get in: only one number of byes ever makes a bracket (`bracketFor`).
  { path: "playoffs.byes", label: "First-round byes", help: "Top seeds that skip the first round.", kind: "int", min: 0, max: 8, shownIf: on.elsewhere },
  bool("playoffs.reseed", "Reseed each round", "The best seed left always plays the worst one left. Off: a fixed bracket.", { more: true, shownIf: on.playoffs }),
  {
    path: "playoffs.tiebreak", label: "Clubs with the same record", help: "Who finishes ahead, in the standings and for a playoff spot.", kind: "choice", more: true, shownIf: on.regularSeason,
    choices: [
      { value: "headToHead", label: "Their own games", help: "The better record in the games between them, then run difference. How the majors do it now." },
      { value: "runDiff", label: "Run difference", help: "Runs scored less runs allowed, over the season." },
    ],
  },

  // Rules
  bool("rules.dh", "Designated hitter", "A ninth hitter bats for the pitcher. Off: pitchers bat, as they did in the NL until 2022."),
  {
    path: "rules.environment", label: "The era you play in", help: "How much scoring there is. Every player is translated into it, so 1908 pitchers and 2000 sluggers meet on even terms.", kind: "choice", shownIf: on.ownClubs,
    choices: [
      { value: "average", label: "All-time average", help: "The average big-league season since 1947: about 4.4 runs, 6 strikeouts and a home run a game for each club. Every era meets in the middle." },
      { value: "season", label: "A real season", help: "Play in 1968's pitching world, 2000's slugging one, or any other season since 1871." },
      { value: "neutral", label: "2019, as before", help: "The 2019 American League, where every league made before the all-time average played.", old: true },
    ],
  },
  { path: "rules.environmentYear", label: "Which season", help: "Your league scores, homers and strikes out like that season did. Tap one people remember, slide along the chart, or type a year.", kind: "int", min: 1871, max: 2025, shownIf: (s) => on.ownClubs(s) && s.rules.environment === "season" },
  // Picked together with its year, on the same control.
  { path: "rules.environmentLeague", label: "Which league", help: "The league of that season: the American, the National, a Negro League.", kind: "text", shownIf: () => false },
  bool("rules.injuries", "Injuries", "Players get hurt and miss games, more often under heavy workloads: about 9 injuries a club over a season, so depth matters.", { more: true }),
  bool("rules.fatigue", "Fatigue", "Tired pitchers lose stuff, and catchers and everyday players need days off, so rest, the rotation and the bullpen matter.", { more: true }),
  bool("rules.platoon", "Platoon splits", "Hitters do better against pitchers who throw with the other hand, and managers play to it. Off: hands make no difference.", { more: true }),
  bool("rules.extraInningsRunner", "Runner on second in extra innings", "Every extra inning starts with one, as in the majors since 2020, so long games end sooner.", { more: true }),
  bool("rules.threeBatterMin", "Three-batter minimum", "A reliever faces three batters or finishes the inning, as in the majors since 2020. Off brings back the one-batter lefty specialist.", { more: true }),
  { path: "rules.parkStrength", label: "Park effects", help: "How much parks matter. 100% is real life, 0% makes every park neutral, 150% exaggerates them.", kind: "share", min: 0, max: 1.5, step: 0.05, more: true },
  bool("rules.calibrate", "Score like the era", "A league of stars hits about a run a game better than a real one. On: Opening Day measures your league and sets its scoring to the era you picked. Who's better than whom doesn't change.", { more: true }),

  // Parks
  {
    path: "parks.home", label: "Home parks", help: "Who picks the park a club plays in.", kind: "choice", shownIf: on.drafted,
    choices: [
      { value: "choose", label: "Each club chooses", help: "Any real park since 1871, or one of its own." },
      { value: "random", label: "Drawn at random", help: "Every club is dealt a real park when the league is made, and builds for it." },
      { value: "neutral", label: "All neutral", help: "Parks make no difference in this league." },
    ],
  },
  bool("parks.customParks", "Parks of your own", "Clubs may build their own ballpark.", { shownIf: (s) => on.drafted(s) && s.parks.home === "choose" }),
  {
    path: "parks.customParkLimit", label: "How wild a built park may be", help: "How far it may push scoring.", kind: "choice", more: true, shownIf: (s) => on.drafted(s) && s.parks.home === "choose" && s.parks.customParks,
    choices: [
      { value: "realRange", label: "Within real history", help: "Nothing beyond the most extreme real park." },
      { value: "mild", label: "Mild", help: "Inside real history, and every effect at half strength." },
      { value: "off", label: "No limits", help: "Truly anything: 150-foot fences or a 900-foot canyon, a 200-foot wall, the top of Everest, a 100-mph gale. The sim plays it exactly as the physics says." },
    ],
  },

  // Moves
  bool("moves.trades", "Trades", "Clubs may trade players during the season."),
  {
    path: "moves.tradeReview", label: "Trade review", help: "Who can stop a lopsided trade.", kind: "choice", shownIf: on.trades,
    choices: [
      { value: "vote", label: "League vote", help: "Goes through on the next game day unless a third of the other managers object." },
      { value: "commissioner", label: "Commissioner", help: "You approve every trade." },
      { value: "none", label: "None", help: "Trades go through at once." },
    ],
  },
  { path: "moves.tradeDeadline", label: "Trade deadline", help: "How far into the season trades stay open. 67% is about August 1.", kind: "share", min: 0, max: 1, step: 0.05, more: true, shownIf: on.trades },
  bool("moves.selfTrades", "Trades between your own clubs", "A person who runs two clubs may trade between them.", { more: true, shownIf: (s) => s.moves.trades && s.basics.multiClub }),
  bool("moves.freeAgency", "Free agents", "Clubs may sign players during the season, and let players go."),
  bool("moves.waivers", "Waivers", "A released player waits two game days, and the club with the worst record gets first claim. After that anyone can sign him.", { more: true, shownIf: (s) => s.moves.freeAgency && s.pool.duplicates === "perLeague" }),
  { path: "moves.movesPerWeek", label: "Moves per week", help: "Signings, claims and releases a club may make in any 7 game days. Swapping one player for another is one move. 0 is no limit.", kind: "int", min: 0, max: 50, more: true, shownIf: on.signings },

  // A real league (D-161) is picked on its own card in the new-league wizard (year, league, club), so no section lists these.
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

  // Dynasty
  bool("dynasty.on", "Dynasty league", "The league goes on season after season with the same clubs: rosters carry over, players age, and a rookie draft brings new ones."),
  {
    path: "dynasty.world", label: "Players", help: "Who plays in the league.", kind: "choice", shownIf: (s) => s.dynasty.on && on.ownClubs(s),
    choices: [
      { value: "history", label: "Real players", help: "Real player-seasons, and made-up prospects from the rookie draft." },
      { value: "created", label: "All made up", help: "Every player is generated, at every age from rookies to veterans, with his own name and career. The rookie draft brings new ones each year." },
    ],
  },
  {
    path: "dynasty.carry", label: "What carries over", help: "What each club keeps when a season ends. Everyone else goes back to the pool.", kind: "choice", shownIf: on.dynasty,
    choices: [
      { value: "all", label: "The whole roster", help: "A franchise: every player and prospect stays, a year older." },
      { value: "keepers", label: "Keepers only", help: "Each club keeps its best few players, by WAR, and lets the rest go." },
    ],
  },
  { path: "dynasty.keepers", label: "Keepers", help: "How many players each club keeps into next season.", kind: "int", min: 1, max: 40, shownIf: (s) => s.dynasty.on && s.dynasty.carry === "keepers" },
  { path: "dynasty.rookieRounds", label: "Rookie draft rounds", help: "Each offseason clubs draft made-up prospects into the reserve, worst record first, one a round. 0 is no rookie draft.", kind: "int", min: 0, max: 10, shownIf: on.dynasty },
  bool("dynasty.agingCards", "Players develop", "Every offseason a player grows or ages a year: half by his real career's next season (while it lasts), half by history's average at his age, with a little luck. Off: players stay as they are.", { shownIf: on.dynasty }),
  bool("dynasty.inSeason", "Develop during the season", "Half of each year's change shows during the season, in four steps, so a rookie can break out by August and a veteran can fade down the stretch. Salaries stay as signed until the winter. Off: it all happens in the offseason.", { more: true, shownIf: on.develops }),
  { path: "dynasty.devRandom", label: "Development luck", help: "How far a season can swing a player's growth or decline. 0% goes by the book, 100% is history's spread, 200% is wild.", kind: "share", min: 0, max: 2, step: 0.25, more: true, shownIf: on.develops },
  {
    path: "dynasty.prospects", label: "Made-up players", help: "What they're built from.", kind: "choice", more: true, shownIf: (s) => s.dynasty.on && (s.dynasty.rookieRounds > 0 || s.dynasty.world === "created"),
    choices: [
      { value: "blend", label: "A blend", help: "A third of each of the other kinds." },
      { value: "real", label: "Real careers", help: "Each is modeled skill by skill on a real player's career, under his own name; the scouting report says whose." },
      { value: "random", label: "Random", help: "Every skill drawn from the modern game's spread." },
      { value: "mix", label: "Half and half", help: "Half a real player's career, half random." },
    ],
  },

  // League life
  bool("social.chat", "League chat", "A message board for the league."),
  bool("social.newspaper", "The newspaper", "A News page written from this league's games: the pennant race, streaks, awards, trades and every club's local paper."),
  bool("social.allStar", "All-Star Game", "Halfway through, the league's best play an exhibition: the Old-Timers against the Moderns, or the Veterans against the Kids where everyone is from one era. Nothing in it counts.", { shownIf: on.allStar }),
  bool("social.hallOfFame", "Hall of Fame", "Great league careers go in every winter: at most three players, the best by WAR and awards with one club, and managers by titles."),
];

export const FIELD_BY_PATH = new Map(FIELDS.map((f) => [f.path, f]));

/** Is this setting worth showing for these settings? */
export const shown = (f: Field, s: LeagueSettings) => !f.shownIf || f.shownIf(s);

/** What a setting changes on the field (D-125), for settings that change play in a way their own help doesn't say. */
const PLAYS: Record<string, string> = {
  "basics.teams": "More clubs make a pennant harder to win, and spread the stars thinner when each player goes to one club only.",
  "pool.duplicates": "Shared players let every club chase the same great seasons; one club each turns the draft into a race for the few best.",
  "economy.cap": "More money buys more stars. A tight cap rewards bargains, platoons and smart parks.",
  "roster.minRealPa": "Without enough, regulars run out of playing time and the bench plays more.",
  "roster.minRealIp": "Without enough, starters run out of innings and the bullpen covers more.",
  "roster.rotation": "With fewer, your best arms start more often, but with fatigue on they tire sooner.",
  "draft.scouting": "Only what you see. Players play exactly the same.",
  "draft.ratings": "Only what you see. The sim plays the real rates the ratings come from.",
  "season.games": "Short seasons are closer to a coin flip; over 162 games the better club usually wins out.",
  "season.usageCap": "A low cap makes a deep bench and rotation matter. With no cap your stars play every day, however little they really played.",
  "playoffs.teams": "More playoff clubs keep more races alive into September; fewer make every regular-season game count.",
  "playoffs.rounds": "A short series is close to a coin flip; a best-of-seven favors the better club.",
  "rules.dh": "With it, more runs, and pitchers are never pinch-hit for.",
  "parks.home": "A club's park changes the runs, homers, doubles and triples in its home games, so it suits some rosters better than others.",
};
for (const f of FIELDS) if (PLAYS[f.path]) f.plays = PLAYS[f.path];
