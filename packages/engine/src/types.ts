import type { Rates } from "./outcomes.js";

/** "?" = not recorded (common before 1900 and in the Negro Leagues): no platoon split. */
export type Hand = "L" | "R" | "B" | "?";

/** Batting card: park-neutral per-PA rates and the league baseline they were produced in. */
export interface BattingCard {
  rates: Rates;
  base: Rates;
  /** Speed score, roughly -2.5..2.5 (0 = league average runner). */
  speed: number;
  /** Steal attempts per time on first base. */
  sbAtt: number;
  /** Steal success probability. */
  sbSucc: number;
  /** Ground-into-double-play tendency relative to league (1 = average); null if unknown. */
  gidp?: number | null;
}

export interface PitchingCard {
  rates: Rates;
  /** League pitching baseline (per batter faced). */
  base: Rates;
  /** Average outs per start (null for pure relievers). */
  startOuts?: number | null;
  /** Average outs per relief appearance. */
  reliefOuts?: number | null;
  bfPerOut: number;
}

export interface PlayerCard {
  id: string;
  name: string;
  bats: Hand;
  throws: Hand;
  bat?: BattingCard | null;
  pit?: PitchingCard | null;
}

/** League environment the game is played in (target context). */
export interface LeagueContext {
  rates: Rates;
  /**
   * Per-outcome multipliers on every plate appearance (D-158), in outcome
   * order. A drafted league of stars can sit far above its environment's
   * average; the season layer measures that at Opening Day and sets these so
   * the league scores like its environment. One constant per outcome shifts
   * every matchup alike in odds terms, so who beats whom is unchanged. Unset
   * for real-season replays.
   */
  calib?: Rates;
  pitRates?: Rates;
  /** Typical pitcher batting rates (fallback when a pitcher has no batting card). */
  pitcherBatRates?: Rates;
  roePerBipOut: number;
  wpPbBkPerPA: number;
  sbPerPA: number;
  gidpPerPA?: number | null;
  startOuts: number;
  reliefOutsPerApp: number;
  bfPerOut: number;
  /** Pitches-per-PA scale vs modern (1.0). */
  pitchScale?: number;
}

export interface ParkFactors {
  /** Multiplicative factor per outcome (OUTCOMES order). */
  pf: Rates;
  /**
   * Home runs by the batter's hand, relative to `pf`'s HR factor (D-120): a
   * short right-field porch is 1.25 for lefties and 0.85 for righties. A
   * switch hitter bats from the side opposite the pitcher. Omitted: no split.
   */
  hrByHand?: { L: number; R: number };
}

export interface Rules {
  dh: boolean;
  /** Runner on second to start extra innings (2020+ regular season). */
  extraInningsRunner: boolean;
  innings: number;
  /** Hard cap on innings (ties allowed after it). */
  maxInnings: number;
  /** A reliever must face three batters or finish the inning (MLB from 2020). */
  threeBatterMin?: boolean;
}

export interface ManagerSettings {
  /** Multiplier on starter stamina before the hook (0.8 quick .. 1.2 long). */
  hook: number;
  /** Optional hard pitch-count limit for starters. */
  pitchLimit: number | null;
  /** Multiplier on steal attempt rates (0 = never, 1 = player's real tendency). */
  steal: number;
  /** Sacrifice bunt rate per eligible PA for non-pitchers; pitchers bunt 4x as often. */
  bunt: number;
  /** Use the closer in save situations. */
  useCloser: boolean;
  /**
   * The in-game manager (D-105). Each is 0 = never, 1 = a typical modern
   * manager, 2 = aggressive. Pinch hitting, pinch running and defensive
   * replacements draw on the team's bench (TeamInput.bench).
   */
  pinchHit: number;
  pinchRun: number;
  defSubs: number;
  /** Bring a left-handed reliever for a lefty bat late in close games (and the reverse). */
  matchups: number;
  /** Intentional walks with first base open, late and close, ahead of a much weaker hitter. */
  ibb: number;
  /** "save": the closer gets the ninth with a lead of three or less. "leverage": the closer also takes the biggest late spot, tied or a run either way, eighth inning on. */
  closerMode: "save" | "leverage";
  /** Hold the last catcher on the bench back from pinch hitting and running until the ninth. */
  keepBackupC: boolean;
}

/** A bench player the manager can send in during a game (D-105). */
export interface BenchEntry {
  player: PlayerCard;
  /** Position codes (2-9) he can field. */
  positions: number[];
  /** Fielding runs per 150 games at each position code he can field (missing: average). */
  def?: Partial<Record<number, number>>;
}

/** A person's own order of who goes in first (ids, best first). Anyone left out comes after, by the manager's judgment. */
export interface SubOrders {
  ph?: string[];
  pr?: string[];
  def?: string[];
}

/**
 * A substitution settled before the first pitch (D-206): an All-Star Game gets
 * everybody in. From `inning` on, a fielder changes as his side takes the
 * field and a DH when his turn to bat comes.
 */
export interface PlannedSwap {
  inning: number;
  out: string;
  in: string;
}

export type BullpenRole = "CL" | "SU" | "MR" | "LR";

export interface BullpenEntry {
  player: PlayerCard;
  role: BullpenRole;
  /** Relative selection weight within a role. */
  weight: number;
}

export interface LineupSlot {
  player: PlayerCard;
  /** Position code 1-9 (1 = P, 2 = C, ... 9 = RF), 10 = DH. */
  pos: number;
  /** Fielding runs per 150 games at this position (D-105; missing = average). */
  def?: number;
}

export interface TeamInput {
  id: string;
  lineup: LineupSlot[];
  startingPitcher: PlayerCard;
  bullpen: BullpenEntry[];
  /** Fielding error tendency relative to league (1 = average). */
  errFactor?: number;
  manager?: Partial<ManagerSettings>;
  /** Players available to come off the bench (D-105). None: no in-game substitutions but pitching changes. */
  bench?: BenchEntry[];
  subOrders?: SubOrders;
  /** Substitutions settled before the game, each with a bench player (D-206). */
  swaps?: PlannedSwap[];
}

/** Per-outcome coefficients for the weighted odds-ratio model. */
export interface EngineConfig {
  /** Weight on era-adjusted (relative) talent vs raw rates, 0..1. */
  eraWeight: number;
  /** Batter exponent per outcome. */
  batterWeights: Rates;
  /** Pitcher exponent per outcome. */
  pitcherWeights: Rates;
  /** Log-scale platoon advantage per outcome. */
  platoon: Rates;
  /** Log-scale home advantage per outcome (applied +half home, -half road). */
  home: Rates;
  /** Fatigue: log-scale boost to batter outcomes per batter faced over stamina. */
  fatiguePerBF: number;
  /**
   * Form layer (log-scale SDs): a pitcher's good or bad day (per appearance), a
   * hitter's daily form (per game), and a game-day environment shared by both
   * teams (wind, weather, umpire). Calibrated so game-level run distributions
   * match real seasons; 0 disables.
   */
  formPitcherSd: number;
  formBatterSd: number;
  formDaySd: number;
  /**
   * Defense (D-105): the fielders' runs saved per 150 games, summed, turn
   * balls in play into outs (or hits) at this many runs per hit. 0 turns
   * team defense off.
   */
  defense: number;
  /** Clamp for any single talent ratio. */
  ratioMin: number;
  ratioMax: number;
}

export interface GameInput {
  away: TeamInput;
  home: TeamInput;
  park?: ParkFactors | null;
  context: LeagueContext;
  rules?: Partial<Rules>;
  config?: Partial<EngineConfig>;
  seed: string | number;
  recordPlayByPlay?: boolean;
  /** Count situational splits on each line (D-130). */
  recordSplits?: boolean;
}

/**
 * Situational splits counted plate appearance by plate appearance (D-130),
 * when the game is asked for them (`recordSplits`). One flat array per line:
 * situation `SPLIT_SITS[s]`, stat `SPLIT_KEYS[k]` at index s * SPLIT_KEYS.length + k.
 * Situations: "L"/"R" the pitcher's hand (for a batter) or the side the batter
 * hit from (for a pitcher), "E" bases empty, "O" men on, "S" runners in scoring
 * position, "C" late and close (7th inning on, within a run).
 */
export const SPLIT_KEYS = ["PA", "AB", "H", "2B", "3B", "HR", "BB", "HBP", "SO", "SF", "RBI"] as const;
export const SPLIT_SITS = ["L", "R", "E", "O", "S", "C"] as const;
/** Splits by situation, each an array in `SPLIT_KEYS` order. */
export type SplitSet = Partial<Record<(typeof SPLIT_SITS)[number], number[]>>;

export interface BatLine {
  id: string;
  sp?: number[];
  /** Win probability added, when splits are recorded (D-135). */
  wpa?: number;
  /** Runs added from the base-out state (RE24), when splits are recorded (D-135). */
  re24?: number;
  /** Total win-probability swing of his plate appearances, win or lose (for leverage). */
  swing?: number;
  /** Batting-order spot (0-8) and how he entered, for box scores (D-105). */
  slot?: number;
  sub?: "PH" | "PR" | "DEF";
  /** Where he first played: 1 to 9 as scorers count them, 10 the DH; none for a pinch hitter or runner who never took the field (D-200). */
  pos?: number;
  PA: number;
  AB: number;
  R: number;
  H: number;
  "2B": number;
  "3B": number;
  HR: number;
  RBI: number;
  BB: number;
  HBP: number;
  SO: number;
  SB: number;
  CS: number;
  SH: number;
  SF: number;
  GIDP: number;
  ROE: number;
}

export interface PitLine {
  id: string;
  sp?: number[];
  /** Win probability added (negative is what he gave up), when splits are recorded (D-135). */
  wpa?: number;
  /** Runs added from the base-out state (negative is what he gave up), when splits are recorded. */
  re24?: number;
  /** Total win-probability swing of the batters he faced (for leverage). */
  swing?: number;
  BF: number;
  outs: number;
  H: number;
  "2B": number;
  "3B": number;
  HR: number;
  BB: number;
  HBP: number;
  SO: number;
  R: number;
  ER: number;
  pitches: number;
  GS: number;
  W: number;
  L: number;
  SV: number;
}

export interface PbpEvent {
  inning: number;
  top: boolean;
  outsBefore: number;
  /** Bitmask of occupied bases before the event (1 = first, 2 = second, 4 = third). */
  basesBefore: number;
  batter: string;
  pitcher: string;
  /** Outcome code, e.g. "1B", "K", "OUT:GB", "DP", "ROE", "SB2", "CS2", "WP", "SH", "SUB:P". */
  event: string;
  runs: number;
  /** Runner ids who scored on the event. */
  scored?: string[];
  /** On a substitution (`batter` is who comes in): who leaves, and the spot a glove takes (D-200). */
  for?: string;
  pos?: number;
  /** The home club's win expectancy after the event (D-135). */
  we?: number;
}

export interface TeamBox {
  id: string;
  runs: number;
  hits: number;
  errors: number;
  lineScore: number[];
  batting: BatLine[];
  pitching: PitLine[];
}

export interface GameResult {
  away: TeamBox;
  home: TeamBox;
  innings: number;
  winner: "away" | "home" | "tie";
  winningPitcher: string | null;
  losingPitcher: string | null;
  savePitcher: string | null;
  pbp?: PbpEvent[];
  seed: string | number;
}
