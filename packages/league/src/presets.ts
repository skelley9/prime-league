/**
 * Presets: a whole league in one tap. Creating a league is three steps
 * (pick a preset, name it, invite people); every preset is a starting point
 * the commissioner can change field by field, and the screen shows what was
 * changed from it.
 */
import { DEFAULTS, withDefaults, type DeepPartial, type LeagueSettings } from "./settings.js";

export interface Preset {
  id: string;
  name: string;
  /** One line on the preset card. */
  tagline: string;
  /** Two or three lines: what playing it is like. */
  pitch: string;
  /** Rough time to a finished season at its default pace. */
  length: string;
  over: DeepPartial<LeagueSettings>;
  /** Not the main game yet (D-148): offered, marked Beta, and greyed in the wizard. Standard is the focus. */
  beta?: boolean;
  /** Which game mode's menu card it sits under (D-161). Unset: a Sim League format. */
  mode?: GameMode;
}

/** The game modes on the new-league menu (D-161). */
export type GameMode = "league" | "cpu" | "real" | "manager" | "dynasty";
export const GAME_MODES: { id: GameMode; name: string; tagline: string; pitch: string; preset: string; badge?: string }[] = [
  { id: "league", name: "Sim League", tagline: "Draft against friends. The main game.", pitch: "Build a club from any real season since 1871 under a salary cap, invite friends (empty seats go to CPU clubs), and play a full season and a playoff. Every setting is yours to change.", preset: "standard" },
  { id: "cpu", name: "Sim vs CPU", tagline: "The same league, every rival a CPU club.", pitch: "Standard rules, no waiting on anyone: the CPU clubs build in seconds, and you sim a day, a week or the whole season whenever you like.", preset: "solo" },
  { id: "real", name: "Real Season", tagline: "Drop your club into a real season.", pitch: "Pick a real league-season, 1927 American League or 1986 National, and your drafted club takes one team's place against the real clubs with their real rosters, in that year's game.", preset: "realseason", badge: "New" },
  { id: "manager", name: "Manager", tagline: "Take over a real team. Beat history.", pitch: "Run a real club from a real season with its real roster: your lineups, your rotation, your bullpen. Finish ahead of its real record?", preset: "manager", badge: "New" },
  { id: "dynasty", name: "Dynasty", tagline: "A league that lasts for years.", pitch: "Your club, season after season: players grow and age, stars retire, and a rookie draft brings made-up prospects into your reserve. Play a league of your own, take over a real club, drop your club into a real league-season, or play a league where every player is made up, and keep going. In beta.", preset: "dynasty", badge: "Beta" },
];

export const PRESETS: Preset[] = [
  {
    id: "standard",
    name: "Standard",
    tagline: "The full season. Any player, any year, 162 games.",
    pitch: "Twelve clubs draft from every real season since 1871, Negro Leagues included. Rosters follow MLB: 26 players, at most 13 of them pitchers, a designated hitter (or turn it off). A legal club covers all eight positions and its real seasons add up to 4,800 plate appearances and 1,200 innings. You scout from the real stats, like a GM. Build your club at your own pace: add, drop and swap players as often as you like until the season starts. Rival clubs can take the same player; you can't carry him twice. Then a 162-game season and a playoff.",
    length: "About 8 weeks",
    over: {},
  },
  {
    id: "peak",
    beta: true,
    name: "Peak League",
    tagline: "Every player once, at his best season.",
    pitch: "Each career becomes one card: the player's peak season, and each player goes to one club only. 11,261 careers of 100+ games, a snake draft with no clock (you're told when it's your turn), 26-man rosters and a six-club playoff.",
    length: "About 8 weeks",
    over: {
      pool: { mode: "prime", minCareerGames: 100, minSeasonAb: 0, minSeasonIp: 0, duplicates: "perLeague" },
      roster: { active: 26, minPositionPlayers: 13, minPitchers: 13, minRealPa: 0, minRealIp: 0 },
      draft: { type: "snake", pickClock: 0 },
      playoffs: { teams: 6, rounds: [3, 5, 7], byes: 2 },
    },
  },
  {
    id: "quick",
    beta: true,
    name: "Quick Play",
    tagline: "Draft tonight, champion in two weeks.",
    pitch: "Eight clubs, a 40-game season at four sim days a day, a short playoff. Build your club tonight: the open draft locks after 24 hours.",
    length: "About 2 weeks",
    over: {
      basics: { teams: 8, humanSeats: 8, divisions: 0 },
      draft: { type: "open", openHours: 24 },
      season: { games: 40, simsPerDay: 4, simHours: [9, 13, 17, 21], seriesLength: 2, allStarBreak: false },
      playoffs: { teams: 4, rounds: [3, 5], byes: 0 },
      moves: { tradeDeadline: 0.5 },
    },
  },
  {
    id: "dynasty",
    beta: true,
    mode: "dynasty",
    name: "Dynasty",
    tagline: "A league that lasts for years.",
    pitch: "Build a club the Standard way, then keep it. When a season ends every club keeps its roster, a year older: young players grow and veterans fade, half by their real careers and half by history, and each is priced again for what he is now. Stars retire. A rookie draft of made-up prospects, worst record first, stocks an eight-man reserve you call up when they're ready. A soft cap: go over to keep a core together and pay luxury tax out of next year's budget. Awards, records and a Hall of Fame build a real history.",
    length: "Seasons of about 8 weeks, forever",
    over: {
      dynasty: { on: true, carry: "all", keepers: 5, agingCards: true, inSeason: true, rookieRounds: 3, prospects: "blend", devRandom: 1, world: "history" },
      economy: { capType: "soft", luxuryTax: 1.5, apron: 0.15, floor: 0.6, deadMoney: "prorated", rollover: 0.5 },
      pool: { duplicates: "perLeague" },
      roster: { reserve: 8 },
      // Ratings on (D-174): made-up players have no real line to read, and a player growing mid-season shows in his ratings.
      draft: { ratings: true },
    },
  },
  {
    id: "deadball",
    beta: true,
    name: "Dead Ball Era",
    tagline: "1901-1919. Bunts, steals and Walter Johnson.",
    pitch: "Only seasons from 1901 to 1919, played in 1908's environment with no DH. Speed and contact rule; a 10-homer season leads the league.",
    length: "About 8 weeks",
    over: {
      pool: { yearFrom: 1901, yearTo: 1919 },
      rules: { dh: false, environment: "season", environmentYear: 1908 },
      economy: { cap: 180 },
    },
  },
  {
    id: "golden",
    beta: true,
    name: "Golden Age",
    tagline: "1920-1960, integrated: the Negro Leagues meet the majors.",
    pitch: "Ruth and Gibson, Paige and Grove, Williams and Charleston. Seasons from 1920 to 1960, the Negro Leagues included, in 1930's high-scoring world.",
    length: "About 8 weeks",
    over: {
      pool: { yearFrom: 1920, yearTo: 1960 },
      rules: { dh: false, environment: "season", environmentYear: 1930 },
    },
  },
  {
    id: "hardcore",
    beta: true,
    name: "Hall of Fame Difficulty",
    tagline: "Tight cap, real wear and tear, smart rivals.",
    pitch: "A $160M cap, injuries and fatigue on, playing-time capped at each card's real season (so the real-volume minimums rise to 5,600 PA and 1,350 innings), and Hall of Fame CPU clubs filling every empty seat.",
    length: "About 8 weeks",
    over: {
      basics: { cpuDifficulty: "hof" },
      economy: { cap: 160 },
      rules: { injuries: true, fatigue: true },
      // At 100% of real playing time the minimums have to cover a whole season themselves.
      roster: { minRealPa: 5600, minRealIp: 1350 },
      season: { usageCap: 1.0 },
    },
  },
  {
    id: "series",
    beta: true,
    name: "Seven-Game Series",
    tagline: "You against a friend. Best of seven, tonight.",
    pitch: "Two clubs, no regular season: each side builds a club under the cap from any real season, then a best-of-seven with home field going 2-3-2. Invite a friend, or play the CPU. The cap and roster rules are the Standard league's, and nobody tires out in seven games.",
    length: "One evening",
    over: {
      basics: { teams: 2, humanSeats: 2, divisions: 0, visibility: "link" },
      season: { games: 0, advance: "manual", allStarBreak: false },
      playoffs: { teams: 2, rounds: [7], byes: 0 },
      moves: { trades: false, tradeReview: "none", waivers: false, freeAgency: false },
      social: { newspaper: true, awards: false, hallOfFame: false },
    },
  },
  {
    id: "solo",
    mode: "cpu",
    name: "Sim vs CPU",
    tagline: "You against 11 CPU clubs. No waiting on anyone.",
    pitch: "The Standard league with every rival a CPU club: build your club at your own pace while the CPU clubs draft in an instant, then sim a day, a week or the whole season whenever you press play.",
    length: "As fast as you like",
    over: {
      basics: { humanSeats: 1, visibility: "private", cpuDifficulty: "pro" },
      season: { advance: "manual", simsPerDay: 24, simHours: Array.from({ length: 24 }, (_, h) => h) },
      social: { chat: false },
      draft: { ratings: true },
    },
  },
  {
    id: "realseason",
    beta: true,
    mode: "real",
    name: "Real Season",
    tagline: "Your club in a real league-season.",
    pitch: "The real clubs of one league-season, with their real rosters, in that year's game. Your club, drafted under the cap from any season, takes one of their places. The schedule is that season's length, and the pennant goes the way it did then.",
    length: "As fast as you like",
    over: {
      real: { mode: "join" },
      basics: { humanSeats: 1, visibility: "private", cpuDifficulty: "pro", divisions: 0 },
      season: { advance: "manual", simsPerDay: 24, simHours: Array.from({ length: 24 }, (_, h) => h) },
      moves: { trades: false, waivers: false, freeAgency: false },
      social: { chat: false },
      draft: { ratings: true },
    },
  },
  {
    id: "manager",
    beta: true,
    mode: "manager",
    name: "Manager",
    tagline: "Run a real club. Beat its real record.",
    pitch: "Take over one real club from one real season, with the players it really had. You choose who makes the 26, the lineups, the rotation and the bullpen; the rest of the league plays its real rosters. At the end, your record against the real one.",
    length: "As fast as you like",
    over: {
      real: { mode: "manage" },
      basics: { humanSeats: 1, visibility: "private", cpuDifficulty: "pro", divisions: 0 },
      season: { advance: "manual", simsPerDay: 24, simHours: Array.from({ length: 24 }, (_, h) => h) },
      moves: { trades: false, waivers: false, freeAgency: false },
      social: { chat: false },
      draft: { ratings: true },
    },
  },
];

export const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));

export function fromPreset(id: string, name = ""): LeagueSettings {
  const p = PRESET_BY_ID.get(id);
  if (!p) throw new Error(`unknown preset ${id}`);
  const s = withDefaults(p.over, DEFAULTS);
  s.basics.name = name;
  return s;
}

/** Settings that differ from a preset, as [path, preset value, current value]. */
export function changedFrom(s: LeagueSettings, presetId: string): [string, unknown, unknown][] {
  const base = fromPreset(presetId, s.basics.name);
  const out: [string, unknown, unknown][] = [];
  for (const [section, vals] of Object.entries(s)) {
    for (const [k, v] of Object.entries(vals as Record<string, unknown>)) {
      const b = (base as unknown as Record<string, Record<string, unknown>>)[section]![k];
      if (JSON.stringify(b) !== JSON.stringify(v)) out.push([`${section}.${k}`, b, v]);
    }
  }
  return out;
}
