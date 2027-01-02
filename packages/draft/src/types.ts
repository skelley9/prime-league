/** Card and team shapes as written by the ETL (prime_pool.json, season_pool.json, teams.json). */

export type Pos = "C" | "1B" | "2B" | "3B" | "SS" | "LF" | "CF" | "RF" | "DH" | "P";
export const FIELD_POSITIONS: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
/** "?" = not recorded (common before 1900 and in the Negro Leagues). */
export type Hand = "L" | "R" | "B" | "?";

export type HitterRating = "contact" | "power" | "eye" | "avoid_k" | "speed";
export type PitcherRating = "stuff" | "control" | "hr_avoid" | "contact_mgmt" | "stamina";

export interface BatSide {
  /** True-talent per-PA rates, outcome order K BB HBP 1B 2B 3B HR OUT. */
  rates: number[];
  /** League baseline the rates were measured against. */
  base: number[];
  speed: number;
  sbAtt: number;
  sbSucc: number;
  ratings: Partial<Record<HitterRating, number>>;
}

export interface PitSide {
  rates: number[];
  base: number[];
  startOuts?: number;
  reliefOuts?: number;
  bfPerOut: number;
  ratings: Partial<Record<PitcherRating, number>>;
}

export interface BatLine {
  ab?: number; h?: number; "2b"?: number; "3b"?: number; hr?: number; r?: number; rbi?: number;
  bb?: number; so?: number; sb?: number; avg?: number; obp?: number; slg?: number;
  g?: number; cs?: number; hbp?: number; sh?: number; sf?: number; ibb?: number; gidp?: number;
  /** League-adjusted (not park-adjusted) OPS+, 100 = league average. */
  opsPlus?: number;
}

export interface PitLine {
  g?: number; gs?: number; w?: number; l?: number; sv?: number; so?: number; bb?: number; hr?: number; h?: number; era?: number;
  cg?: number; sho?: number; gf?: number; r?: number; er?: number; wp?: number; hbp?: number; bk?: number; bf?: number; ibb?: number;
  /** FIP on the league's ERA scale; league-adjusted (not park-adjusted) ERA+. */
  fip?: number; eraPlus?: number;
}

/** Where and when a player came from: birthplace, height (in), weight (lb), debut year. */
export interface Bio { born?: string; ht?: number; wt?: number; debut?: number }

export interface Card {
  id: string;
  person: string;
  year: number;
  name: string;
  bats: Hand;
  throws: Hand;
  /** Primary position by games. */
  pos: Pos;
  /** Lahman league code of the first stint. */
  lg: string;
  age?: number;
  /** Wins above replacement per 162 games, from the true-talent card. */
  war: number;
  /** The hitting and pitching parts of war (a pitcher's own hitting counts as 0). */
  batWar?: number;
  pitWar?: number;
  /** A starter's worth in the rotation and out of the bullpen, where the price list looks at both (D-197); pitWar is the better of the two. */
  startWar?: number;
  reliefWar?: number;
  /** Salary in $M. */
  salary: number;
  ovr?: number;
  twoWay: boolean;
  /** Games played scaled to a 162-game schedule. */
  g162?: number;
  /** Career games at a 162-game pace (all seasons). */
  careerG162?: number;
  /** [teamID, league, games] per club. */
  stints: [string, string, number][];
  /** Prime cards only: every [year, teamID] of the career, for club filters. */
  clubs?: [number, string][];
  /** Games by position this season. */
  posG: Partial<Record<Pos, number>>;
  /** Where he usually batted when he started (D-208), from the real lineups: 3 is the three hole, 4.4 a man between fourth and fifth. Not known for 1873 and 1875 to 1897, and for some of the Negro Leagues. */
  spot?: number;
  /** In a league of real clubs, a man of the league's own season (D-208): his year goes without saying. Set when the league's pool is made. */
  native?: true;
  team?: string;
  pa?: number;
  ip?: number;
  line?: BatLine;
  pline?: PitLine;
  bio?: Bio;
  bat?: BatSide;
  pit?: PitSide;
  /** 20-80 fielding grades at each position played: [Defense, Range, Hands, Arm] (D-090). */
  def?: Partial<Record<Pos, (number | null)[]>>;
  /** Fielding runs above average that season (D-090). */
  fldRuns?: number;
  /** The real fielding line by position (Lahman's "OF" covers all three outfield spots): [G, PO, A, E, DP], plus [PB, SB, CS] for a catcher where kept (D-136). */
  fld?: Record<string, (number | null)[]>;
  /** Hands never recorded and estimated from position and era (D-136): "b" bats, "t" throws, "bt" both. */
  handEst?: string;
  /** A dynasty card (D-162): the player grown or aged to a later league season from the card `from`, or a generated player (`gen`). */
  dyn?: { from: string; season: number; gen?: boolean; /** A made-up league's player (D-166): the league season of his first year as a pro (0 or less: before the league began). */ debut?: number };
}

export interface TeamSeason {
  year: number;
  id: string;
  lg: string;
  div?: string;
  /** The club's name that season, as the record books list it. */
  name: string;
  franch: string;
  franchName?: string;
  w?: number;
  l?: number;
  rank?: number;
  won: { div: boolean; wc: boolean; pennant: boolean; ws: boolean };
  /** Its home park's name as Lahman has it, and the park's code in Retrosheet's list (D-208): the two sources name one park in several ways. */
  park?: string;
  parkId?: string;
  br?: string;
  retro?: string;
  /** The man who managed it for most of the season (D-208): every big-league club, and about half of the Negro Leagues'. */
  mgr?: string;
  /** Carded players who appeared for the club. */
  players: number;
}

/** Leagues Lahman treats as major. The rest are the Negro Leagues and the independent Black clubs before them. */
export const MLB_LEAGUES = new Set(["NA", "NL", "AA", "UA", "PL", "AL", "FL"]);
export const leagueFamily = (lg: string): "mlb" | "negro" => (MLB_LEAGUES.has(lg) ? "mlb" : "negro");

export const OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"] as const;
export const O = { K: 0, BB: 1, HBP: 2, B1: 3, B2: 4, B3: 5, HR: 6, OUT: 7 } as const;

/** Club-seasons a card answers to: the whole career for a Prime card, else this season's clubs. */
export const clubSeasons = (c: Card): [number, string][] => c.clubs ?? c.stints.map(([t]) => [c.year, t]);
