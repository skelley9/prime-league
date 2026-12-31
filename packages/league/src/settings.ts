/**
 * League settings: every option a commissioner can change.
 *
 * The type below is the shape a league stores. FIELDS (fields.ts) describes
 * each leaf for the settings screen: label, one-line help, limits, choices,
 * and whether it sits behind "More options". A test keeps the two in step,
 * so a setting cannot exist without help text.
 */

export type CardMode = "prime" | "season" | "career";
export type DraftType = "open" | "snake" | "auction" | "auto";
export type Visibility = "private" | "link" | "public";
/**
 * What a card's price is made from. value: its worth in this league's sim, an
 * arm at the better of his two jobs (D-197), the default. sim: the first
 * version of that, which leagues made before D-197 keep. card: its worth in
 * its own real season.
 */
export type SalaryScale = "value" | "sim" | "card";
export type CapType = "hard" | "soft";
export type DeadMoney = "none" | "prorated" | "full";
export type TradeReview = "none" | "commissioner" | "vote";
export type TiebreakRule = "game163" | "headToHead" | "runDiff";
/**
 * The world a league plays in. average: the average AL and NL season since
 * 1947 (D-197), the default. neutral: today's game (the 2019 American League),
 * which was the default before D-197 and what those leagues keep. season: a
 * real season's.
 */
export type Environment = "average" | "neutral" | "season";
export type HomePark = "choose" | "random" | "neutral";
/**
 * Who may hold the same real person (D-096). perClub: one season of a person
 * per club, but rival clubs may take the same player, even the same season
 * (the WhatIfSports way, and Standard's). perLeague: a person is on one club
 * only. allowed: a club may even carry two seasons of one person.
 */
export type Duplicates = "perClub" | "perLeague" | "allowed";
export type ParkLimit = "realRange" | "mild" | "off";

export interface LeagueSettings {
  /** Who and how many. */
  basics: {
    name: string;
    teams: number;
    /** Seats held for people; the rest are CPU clubs. */
    humanSeats: number;
    visibility: Visibility;
    /** Join without the commissioner's approval. */
    autoApprove: boolean;
    /** Fill empty seats with CPU clubs when the draft starts. */
    cpuFill: boolean;
    cpuDifficulty: "rookie" | "pro" | "hof";
    /** Two people may share one club. */
    coManagers: boolean;
    /** One person may run more than one club (D-112). */
    multiClub: boolean;
    /** Divisions: 0 = one table. */
    divisions: number;
    /** How clubs are split into divisions at Opening Day (D-183): by their home towns, or in club order. Unset: club order. */
    divisionsBy?: "geography" | "order";
  };
  /** Which cards exist in this league. */
  pool: {
    mode: CardMode;
    yearFrom: number;
    yearTo: number;
    /** League families: MLB (AL/NL), 19th-century majors (NA, AA, UA, PL), Federal League, Negro Leagues. */
    includeMlb: boolean;
    include19th: boolean;
    includeFederal: boolean;
    includeNegroLeagues: boolean;
    /** Career games at a 162-game pace; 0 = everyone. */
    minCareerGames: number;
    /** A season counts if the player had this many at-bats or this many innings. */
    minSeasonAb: number;
    minSeasonIp: number;
    /** Who may hold the same real person (D-096). */
    duplicates: Duplicates;
    /** Specific people taken out of the pool. */
    excluded: string[];
  };
  /** Money. */
  economy: {
    cap: number;
    capType: CapType;
    /** Soft cap: luxury tax, $M owed per $1M of payroll over the cap, taken off next season's cap (D-138). */
    luxuryTax: number;
    /** Soft cap: how far over the cap a payroll may go, as a share of the cap. 0 = no limit (D-138). */
    apron: number;
    /** Payroll floor as a share of the cap, checked on Opening Day and in trades (D-138). */
    floor: number;
    /** Soft cap only: a player released in season, what stays on the cap (D-138, D-139). */
    deadMoney: DeadMoney;
    /** Soft cap only: share of a club's unspent room that carries into next season's cap, up to 10% of the cap (D-138, D-139). */
    rollover: number;
    minSalary: number;
    scale: SalaryScale;
    /** $M = a + b W + c W^2. */
    curveA: number;
    curveB: number;
    curveC: number;
    /** Cash may be included in trades to stay under the cap. */
    cashInTrades: boolean;
  };
  /** Roster shape. */
  roster: {
    active: number;
    minPositionPlayers: number;
    minPitchers: number;
    /** Most pitchers a club may carry (MLB: 13 on a 26-man roster). 0 = no limit. */
    maxPitchers: number;
    /** At least one player who can play each of the 8 fielding positions (real games there, or a move down the defensive spectrum). */
    coverPositions: boolean;
    /** Real-life volume the drafted cards must add up to. */
    minRealPa: number;
    minRealIp: number;
    rotation: number;
    /** Reserve (AAA) slots outside the cap: 0 = off. */
    reserve: number;
  };
  /** The draft. */
  draft: {
    type: DraftType;
    /** Seconds per pick (snake and auction); 0 = no clock. */
    pickClock: number;
    /** Pause the clock overnight in the commissioner's time zone. */
    overnightPause: boolean;
    /** When the clock runs out, pick from the queue, then auto-fill in the club's style. */
    autoPickOnTimeout: boolean;
    /** Snake: order of the first round. */
    order: "random" | "commissioner" | "reverseStandings";
    /** Auction: starting budget is the cap; minimum raise in $M. */
    minRaise: number;
    /** Open draft: hours until the deadline after it opens; 0 = no deadline, rosters lock when the season starts (D-096). */
    openHours: number;
    /** Open draft: a commissioner's lock date (ISO, league time zone); "" = the season start. */
    lockDate: string;
    /**
     * What managers see when they pick (D-100, D-129), a ladder (`SCOUTING`):
     * "box" real lines only; "stats" plus league-adjusted stats (Standard);
     * "grades" plus 20-80 grades; "full" plus the sim's own numbers.
     * Prices are always shown; they come from the sim.
     */
    scouting: Scouting;
    /** Video-game ratings, 0-100 (D-147): percentiles of each skill against regulars in history. Display only; the sim plays the same rates either way. */
    ratings: boolean;
  };
  /** The season. */
  season: {
    /** "scheduled": the league sims itself at its sim times (simsPerDay days per real day); "manual": the commissioner presses play. */
    advance: "scheduled" | "manual";
    /** Regular-season games per club; 0 = none, straight to the playoffs (a series between two clubs). */
    games: number;
    /** Simulated days per real day. */
    simsPerDay: number;
    /** Hours of the day the sims run (league time zone). */
    simHours: number[];
    seriesLength: number;
    allStarBreak: boolean;
    /**
     * Playing-time cap (D-094): a card can play this share of its real PA or IP,
     * at a 162-game pace and scaled to the schedule. 0 = no cap. Standard's 1.25
     * is what lets the 4,800 PA / 1,200 IP minimums cover a full season.
     */
    usageCap: number;
  };
  /** The playoffs. */
  playoffs: {
    teams: number;
    /** Games in each round, first round first. */
    rounds: number[];
    byes: number;
    reseed: boolean;
    tiebreak: TiebreakRule;
  };
  /** How the game is played. */
  rules: {
    dh: boolean;
    extraInningsRunner: boolean;
    /** Relievers face three batters or finish the inning (MLB from 2020). Unset in old leagues: off. */
    threeBatterMin?: boolean;
    /** League environment: the all-time average, today's game or one real season's. */
    environment: Environment;
    environmentYear: number;
    /** 0 = raw stat lines, 1 = fully era-adjusted. */
    eraBlend: number;
    /** Park effects strength, 0-1.5. */
    parkStrength: number;
    /** Game-to-game randomness, 0.5-1.5 (1 = calibrated to real seasons). */
    chaos: number;
    injuries: boolean;
    fatigue: boolean;
    platoon: boolean;
    /** Score like the environment (D-158): at Opening Day the league is measured and every outcome scaled so its scoring meets the environment's. Older saves without it count as on. */
    calibrate: boolean;
  };
  /** Ballparks. */
  parks: {
    home: HomePark;
    customParks: boolean;
    /** realRange: a custom park's factors stay inside real history; mild: half that; off: anything physics allows (D-096). */
    customParkLimit: ParkLimit;
  };
  /** Moves during the season. */
  moves: {
    trades: boolean;
    tradeReview: TradeReview;
    /** Share of the season after which trades stop. */
    tradeDeadline: number;
    waivers: boolean;
    /** Release and sign from the undrafted pool. */
    freeAgency: boolean;
    movesPerWeek: number;
    /** A person who runs two clubs may trade between them (needs basics.multiClub, D-112). */
    selfTrades: boolean;
  };
  /**
   * A real league (D-161): the clubs are one real league-season's teams with
   * their real rosters. "join": your drafted club takes the place of one of
   * them; "manage": you run one of them. "off": the usual league of drafted clubs.
   * Missing in leagues made before it (read it as off).
   */
  real: {
    mode: "off" | "join" | "manage";
    year: number;
    /** League code as the record book has it (AL, NL, NNL...). */
    lg: string;
    /** Team id: the club you replace (join) or run (manage). "" = the last-place club (join) or the champion (manage). */
    team: string;
    /**
     * More people (D-171): the clubs the second, third... person replaces or
     * runs, in order, so a real league can be all people, people and CPU, or one
     * person. Missing or empty: one person (as before).
     */
    more?: string[];
  };
  /** Seasons after the first. */
  dynasty: {
    on: boolean;
    /** What carries into next season (D-163): every club's whole roster, or only its best `keepers` players. */
    carry: "all" | "keepers";
    keepers: number;
    /** Players grow and age each offseason (D-162): half their real arc, half history. */
    agingCards: boolean;
    /** Part of a year's development shows during the season (D-172): young players improve by September, old ones tire. Needs agingCards. */
    inSeason: boolean;
    /** Rounds of the rookie draft each offseason: generated prospects go to the reserve. 0 = none. */
    rookieRounds: number;
    /** Prospects built on real careers, at random, half of each, or a blend of the three kinds. */
    prospects: "blend" | "real" | "random" | "mix";
    /** How far development swings: 0 = by the book, 1 = history's spread, 2 = wild. */
    devRandom: number;
    /** Who plays (D-166): real player-seasons, or a league where every player is made up. */
    world: "history" | "created";
  };
  /** League life. */
  social: {
    chat: boolean;
    newspaper: boolean;
    awards: boolean;
    hallOfFame: boolean;
    publicBoxScores: boolean;
  };
  /** When a manager goes quiet. */
  activity: {
    /** Days without a visit before the CPU runs the club's lineup and moves. */
    autopilotAfterDays: number;
    /** The commissioner may hand an inactive club to a new person. */
    replaceInactive: boolean;
  };
}

/**
 * Defaults are the Standard league, the main game (D-091, D-092): any real
 * season of any player, 12 clubs, a 162-game season. Roster legality follows
 * the format sim players know (25 active, all eight positions, 12 hitters and
 * 6 pitchers, real seasons adding up to 4,800 PA and 1,200 IP).
 */
export const DEFAULTS: LeagueSettings = {
  basics: { name: "", teams: 12, humanSeats: 12, visibility: "link", autoApprove: true, cpuFill: true, cpuDifficulty: "pro", coManagers: true, multiClub: false, divisions: 2, divisionsBy: "geography" },
  pool: {
    mode: "season", yearFrom: 1871, yearTo: 2025, includeMlb: true, include19th: true, includeFederal: true, includeNegroLeagues: true,
    minCareerGames: 0, minSeasonAb: 50, minSeasonIp: 25, duplicates: "perClub", excluded: [],
  },
  economy: { cap: 200, capType: "hard", luxuryTax: 1.5, apron: 0.15, floor: 0, deadMoney: "none", rollover: 0, minSalary: 0.5, scale: "value", curveA: 0.5, curveB: 3.6, curveC: 0.03, cashInTrades: true },
  roster: { active: 26, minPositionPlayers: 13, minPitchers: 6, maxPitchers: 13, coverPositions: true, minRealPa: 4800, minRealIp: 1200, rotation: 5, reserve: 0 },
  draft: { type: "open", pickClock: 0, overnightPause: true, autoPickOnTimeout: true, order: "random", minRaise: 0.5, openHours: 0, lockDate: "", scouting: "stats", ratings: false },
  season: { advance: "scheduled", games: 162, simsPerDay: 3, simHours: [9, 15, 21], seriesLength: 3, allStarBreak: true, usageCap: 1.25 },
  playoffs: { teams: 4, rounds: [7, 7], byes: 0, reseed: true, tiebreak: "game163" },
  rules: { dh: true, extraInningsRunner: false, threeBatterMin: true, environment: "average", environmentYear: 2019, eraBlend: 0.8, parkStrength: 1, chaos: 1, injuries: false, fatigue: true, platoon: true, calibrate: true },
  parks: { home: "choose", customParks: true, customParkLimit: "realRange" },
  moves: { trades: true, tradeReview: "vote", tradeDeadline: 0.67, waivers: true, freeAgency: true, movesPerWeek: 3, selfTrades: false },
  real: { mode: "off", year: 1927, lg: "AL", team: "" },
  dynasty: { on: false, carry: "all", keepers: 5, agingCards: false, inSeason: true, rookieRounds: 3, prospects: "blend", devRandom: 1, world: "history" },
  social: { chat: true, newspaper: true, awards: true, hallOfFame: true, publicBoxScores: true },
  activity: { autopilotAfterDays: 3, replaceInactive: true },
};

export type Scouting = "box" | "stats" | "grades" | "full";

/**
 * The scouting ladder (D-129): each level shows everything below it plus one
 * layer. What a level shows changes nothing on the field; players play the same.
 */
export const SCOUTING: { value: Scouting; label: string; adds: string }[] = [
  { value: "box", label: "Box scores", adds: "Real season lines: games, hits, homers, steals, AVG/OBP/SLG, wins, ERA, strikeouts, innings. Bio and positions played." },
  { value: "stats", label: "Stat sheet", adds: "League-adjusted and rate stats: OPS+, ERA+, FIP, K%, BB%, ISO, BABIP, and fielding runs." },
  { value: "grades", label: "Scout's grades", adds: "20-80 grades: contact, power, eye, speed, stuff, control, stamina, and fielding by position." },
  { value: "full", label: "Front office", adds: "The sim's own numbers: how he plays translated into this league, and his projected wins and wins per $1M." },
];
/** Does a league at scouting level `s` show something that needs level `need`? */
const scoutRank = (s: Scouting) => { const i = SCOUTING.findIndex((x) => x.value === s); return i < 0 ? 1 : i; };
export const scoutSees = (s: Scouting, need: Scouting) => scoutRank(s) >= scoutRank(need);

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Settings = defaults overlaid with a partial (arrays replace, objects merge). */
export function withDefaults(over: DeepPartial<LeagueSettings> = {}, base: LeagueSettings = DEFAULTS): LeagueSettings {
  const out = structuredClone(base) as unknown as Record<string, Record<string, unknown>>;
  for (const [section, vals] of Object.entries(over)) {
    if (!vals || !(section in out)) continue;
    for (const [k, v] of Object.entries(vals as Record<string, unknown>)) {
      if (v !== undefined && k in out[section]!) out[section]![k] = Array.isArray(v) ? [...v] : v;
    }
  }
  return out as unknown as LeagueSettings;
}

/** Leaf paths like "economy.cap" and their values. */
export function leaves(s: LeagueSettings): [string, unknown][] {
  const out: [string, unknown][] = [];
  for (const [section, vals] of Object.entries(s)) for (const [k, v] of Object.entries(vals as object)) out.push([`${section}.${k}`, v]);
  return out;
}

export function getPath(s: LeagueSettings, path: string): unknown {
  const [a, b] = path.split(".");
  return (s as unknown as Record<string, Record<string, unknown>>)[a!]?.[b!];
}

/**
 * A league's settings for a new league like it. One made before D-197 moves to
 * today's price list, and from the 2019 season every league played in then to
 * the all-time average; everything its people chose stays.
 */
export function forNewLeague(s: LeagueSettings): LeagueSettings {
  if (s.economy.scale !== "sim") return s;
  return { ...s, economy: { ...s.economy, scale: "value" }, rules: { ...s.rules, environment: s.rules.environment === "neutral" ? "average" : s.rules.environment } };
}

export function setPath(s: LeagueSettings, path: string, value: unknown): LeagueSettings {
  const [a, b] = path.split(".");
  const out = structuredClone(s) as unknown as Record<string, Record<string, unknown>>;
  if (!out[a!] || !(b! in out[a!]!)) throw new Error(`unknown setting ${path}`);
  out[a!]![b!] = value;
  return out as unknown as LeagueSettings;
}
