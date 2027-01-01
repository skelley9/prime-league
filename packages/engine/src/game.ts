/**
 * Game simulation: base-out state machine driven by the PA model.
 * Deterministic for a given GameInput (including seed).
 */
import { BB, D2, HBP, HR, K, N_OUTCOMES, OUT, S1, T3 } from "./outcomes.js";
import { mergeConfig, paProbabilities } from "./probability.js";
import { Rng } from "./rng.js";
import { SPLIT_KEYS, SPLIT_SITS } from "./types.js";
import { runExp, winExp } from "./winexp.js";
import type {
  BatLine,
  BattingCard,
  BenchEntry,
  BullpenEntry,
  EngineConfig,
  GameInput,
  GameResult,
  LeagueContext,
  ManagerSettings,
  PbpEvent,
  PitchingCard,
  PitLine,
  PlannedSwap,
  PlayerCard,
  Rules,
  SubOrders,
  TeamBox,
  TeamInput,
} from "./types.js";

export const DEFAULT_RULES: Rules = { dh: false, extraInningsRunner: false, innings: 9, maxInnings: 25 };
export const DEFAULT_MANAGER: ManagerSettings = {
  hook: 1.0, pitchLimit: null, steal: 1.0, bunt: 0.0, useCloser: true,
  pinchHit: 1, pinchRun: 1, defSubs: 1, matchups: 1, ibb: 1, closerMode: "save", keepBackupC: true,
};

/**
 * Fielding runs per 150 games a player gives up at a position he has never
 * played (D-105): a catcher's job is the hardest to fake, a first baseman's the
 * easiest.
 */
export const OUT_OF_POSITION_DEF: Record<number, number> = { 2: -15, 3: -4, 4: -10, 5: -10, 6: -12, 7: -6, 8: -12, 9: -6 };

/** Linear weights the manager judges a matchup by (runs vs an average PA): K BB HBP 1B 2B 3B HR OUT. */
const MANAGER_LW = [-0.29, 0.32, 0.35, 0.47, 0.77, 1.04, 1.4, -0.27];

/** Baserunning constants (modern-average baselines; Phase 1 fits them per era from play-by-play). */
export const RUNNING = {
  // Probability of the extra base on hits [0-1 outs, 2 outs].
  r2ScoresOn1B: [0.58, 0.82],
  r1To3rdOn1B: [0.26, 0.33],
  r1ScoresOn2B: [0.38, 0.6],
  thrownOutOnExtraBase: 0.03,
  // Ball-in-play out mix.
  gbShare: 0.47,
  fbShare: 0.39, // includes pop-ups; remainder is line drives
  popupShareOfFb: 0.25,
  dpOnGbWithForce: 0.48,
  fcInsteadOfBatterOut: 0.3,
  r2AdvancesOnGb: 0.55,
  r3ScoresOnGbInfieldBack: 0.5,
  r3ScoresOnFb: 0.62,
  r2To3rdOnFb: 0.22,
  lineDriveDoubleOff: 0.04,
  speedLogit: 0.35,
  // Steal attempt per PA = sbAtt / this (runner stays ~this many PAs on first).
  stealPaDivisor: 1.1,
  stealThirdShare: 0.12,
  // Sacrifice bunt outcomes.
  buntSuccess: 0.72,
  buntLeadRunnerOut: 0.2,
  // Wild pitch / passed ball / balk only happen with runners on (~45% of PAs).
  wpRunnersOnShare: 0.45,
  // Defense (D-105): a hit turned into an out is worth about 0.75 runs; a club
  // puts about 26 balls in play a game.
  defRunsPerHit: 0.75,
  bipPerTeamGame: 26,
};

const PITCHES_PER_OUTCOME = [4.8, 5.7, 3.6, 3.3, 3.4, 3.4, 3.3, 3.4];

type Bases = [Runner | null, Runner | null, Runner | null];

interface Runner {
  id: string;
  speed: number;
  pitcher: PitLine;
  earned: boolean;
  /** Outs the fielders had already given away this half-inning when his pitcher came in: they don't help that pitcher. */
  lost: number;
  card: PlayerCard;
}

interface PitcherState {
  card: PlayerCard;
  line: PitLine;
  stamina: number; // batters faced before fatigue
  hookAt: number; // BF at which the manager wants him out
  isStarter: boolean;
  enteredInning: number;
  enteredLead: number; // lead when entering (for saves)
  /** Outs already given away this half-inning when he came in (0 at the start of one). */
  lost: number;
  /** Brought in for a platoon matchup: leaves once the hands no longer favor him. */
  specialist?: boolean;
}

interface TeamState {
  input: TeamInput;
  mgr: ManagerSettings;
  box: TeamBox;
  bat: Map<string, BatLine>;
  pitLines: Map<string, PitLine>;
  lineup: PlayerCard[];
  pitcherSlot: number; // lineup index where the pitcher bats, -1 with DH
  next: number; // next batter index
  pitcher: PitcherState;
  used: Set<string>;
  bullpen: BullpenEntry[];
  errFactor: number;
  pitchersInOrder: PitcherState[];
  /** Position code of each batting-order spot (1 = P, 10 = DH) and its fielding runs per 150 games. */
  pos: number[];
  defs: number[];
  /** Sum of the fielders' runs (positions 2-9). */
  defTotal: number;
  /** Bench players not yet used, and every bench entry by id. */
  benchLeft: BenchEntry[];
  entries: Map<string, BenchEntry>;
  /** Spots where a pinch hitter or runner went in and the position needs settling at the next fielding half. */
  pendingDef: Set<number>;
  /** The pitcher was pinch-hit for: a new one must take the mound. */
  needPitcher: boolean;
  defSubsMade: number;
  orders: SubOrders;
  /** Planned substitutions still to come (D-206). */
  swaps: PlannedSwap[];
}

const SPLIT_LEN = SPLIT_KEYS.length * SPLIT_SITS.length;
/** Add a plate appearance's change `d` to situation `sit` of a flat split array. */
function addAt(a: number[], sit: number, d: Float64Array): void {
  const o = sit * SPLIT_KEYS.length;
  for (let k = 0; k < SPLIT_KEYS.length; k++) a[o + k]! += d[k]!;
}

function newBat(id: string): BatLine {
  return { id, PA: 0, AB: 0, R: 0, H: 0, "2B": 0, "3B": 0, HR: 0, RBI: 0, BB: 0, HBP: 0, SO: 0, SB: 0, CS: 0, SH: 0, SF: 0, GIDP: 0, ROE: 0 };
}

function newPit(id: string): PitLine {
  return { id, BF: 0, outs: 0, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, SO: 0, R: 0, ER: 0, pitches: 0, GS: 0, W: 0, L: 0, SV: 0 };
}

const FALLBACK_PIT_BAT: BattingCard = {
  rates: [0.3, 0.04, 0.003, 0.11, 0.02, 0.002, 0.003, 0.522],
  base: [0.3, 0.04, 0.003, 0.11, 0.02, 0.002, 0.003, 0.522],
  speed: -1,
  sbAtt: 0,
  sbSucc: 0.5,
  gidp: 1,
};

function battingCard(p: PlayerCard, ctx: LeagueContext): BattingCard {
  if (p.bat) return p.bat;
  const r = ctx.pitcherBatRates ?? FALLBACK_PIT_BAT.rates;
  return { ...FALLBACK_PIT_BAT, rates: r, base: ctx.rates };
}

function pitchingCard(p: PlayerCard, ctx: LeagueContext): PitchingCard {
  if (p.pit) return p.pit;
  // Position player pitching: well below league average.
  const r = ctx.rates.map((x, i) => (i === K ? x * 0.4 : i === BB ? x * 1.6 : i === HR ? x * 1.8 : x));
  const s = r.reduce((a, b) => a + b, 0);
  return { rates: r.map((x) => x / s), base: ctx.pitRates ?? ctx.rates, bfPerOut: ctx.bfPerOut, startOuts: 6, reliefOuts: 3 };
}

export function simulateGame(input: GameInput): GameResult {
  const sim = new GameSim(input);
  return sim.run();
}

class GameSim {
  private rng: Rng;
  private cfg: EngineConfig;
  /** Hands matter: the config has a platoon effect. */
  private hands: boolean;
  private rules: Rules;
  private ctx: LeagueContext;
  private park: readonly number[] | null;
  /** The park's factors for left- and right-handed batters, when it has a home-run split by hand (D-120). */
  private parkByHand: { L: readonly number[]; R: readonly number[] } | null = null;
  private teams: [TeamState, TeamState]; // 0 = away, 1 = home
  private probs = new Float64Array(N_OUTCOMES);
  /** The batter's line before this plate appearance, for splits (D-130). */
  private snap = new Float64Array(SPLIT_KEYS.length);
  /** The home club's win expectancy before the plate appearance being recorded (D-135). */
  private we0 = 0.5;
  /** Run expectancy and the batting side's runs before it (RE24, D-135). */
  private re0 = 0;
  private runs0 = 0;
  private readonly splits: boolean;
  private pbp: PbpEvent[] | null;
  private bases: Bases = [null, null, null];
  private outs = 0;
  /** Outs the fielders gave away this half-inning: a batter who reached on an error would have been one. */
  private lost = 0;
  private inning = 1;
  private top = true;
  private dpBase: number;
  /** Per-game form draws (log scale), keyed by player id; day factor shared by both teams. */
  private form = new Map<string, number>();
  private dayForm = 0;

  /** The park as this batter sees it: a switch hitter bats from the side opposite the pitcher. */
  private parkFor(bats: string, pHand: string): readonly number[] | null {
    const ph = this.parkByHand;
    if (!ph) return this.park;
    const side = bats === "B" ? (pHand === "L" ? "R" : "L") : bats;
    return side === "L" ? ph.L : side === "R" ? ph.R : this.park;
  }

  constructor(private input: GameInput) {
    this.rng = new Rng(input.seed);
    this.cfg = mergeConfig(input.config);
    this.hands = this.cfg.platoon.some((x) => x !== 0);
    this.rules = { ...DEFAULT_RULES, ...input.rules };
    this.ctx = input.context;
    this.park = input.park?.pf ?? null;
    const hh = input.park?.hrByHand;
    if (this.park && hh) {
      const withHr = (m: number) => this.park!.map((x, i) => (i === 6 ? x * m : x));
      this.parkByHand = { L: withHr(hh.L), R: withHr(hh.R) };
    }
    this.pbp = input.recordPlayByPlay ? [] : null;
    this.splits = !!input.recordSplits;
    const g = this.ctx.gidpPerPA;
    this.dpBase = g && g > 0 ? Math.min(0.7, Math.max(0.2, (RUNNING.dpOnGbWithForce * g) / 0.0205)) : RUNNING.dpOnGbWithForce;
    this.dayForm = this.cfg.formDaySd > 0 ? this.cfg.formDaySd * this.rng.gaussish() : 0;
    this.teams = [this.initTeam(input.away), this.initTeam(input.home)];
  }

  private formOf(id: string, sd: number): number {
    if (sd <= 0) return 0;
    let f = this.form.get(id);
    if (f === undefined) {
      f = sd * this.rng.gaussish();
      this.form.set(id, f);
    }
    return f;
  }

  private initTeam(t: TeamInput): TeamState {
    const mgr = { ...DEFAULT_MANAGER, ...t.manager };
    const lineup = t.lineup.map((s) => s.player);
    let pitcherSlot = this.rules.dh ? -1 : t.lineup.findIndex((s) => s.pos === 1);
    if (!this.rules.dh && pitcherSlot < 0) pitcherSlot = 8;
    const box: TeamBox = { id: t.id, runs: 0, hits: 0, errors: 0, lineScore: [], batting: [], pitching: [] };
    const st: TeamState = {
      input: t,
      mgr,
      box,
      bat: new Map(),
      pitLines: new Map(),
      lineup,
      pitcherSlot,
      next: 0,
      pitcher: undefined as unknown as PitcherState,
      used: new Set(),
      bullpen: t.bullpen.filter((b) => b.player.id !== t.startingPitcher.id),
      errFactor: t.errFactor ?? 1,
      pitchersInOrder: [],
      pos: t.lineup.map((s) => s.pos),
      defs: t.lineup.map((s) => (s.pos >= 2 && s.pos <= 9 ? s.def ?? 0 : 0)),
      defTotal: 0,
      benchLeft: [],
      entries: new Map(),
      pendingDef: new Set(),
      needPitcher: false,
      defSubsMade: 0,
      orders: t.subOrders ?? {},
      swaps: [...(t.swaps ?? [])],
    };
    if (pitcherSlot >= 0) { lineup[pitcherSlot] = t.startingPitcher; st.pos[pitcherSlot] = 1; st.defs[pitcherSlot] = 0; }
    const inGame = new Set([...lineup.map((p) => p.id), t.startingPitcher.id]);
    st.benchLeft = (t.bench ?? []).filter((b) => !inGame.has(b.player.id));
    for (const b of st.benchLeft) st.entries.set(b.player.id, b);
    this.sumDefense(st);
    lineup.forEach((p, i) => { const l = this.batLine(st, p.id); l.slot = i; l.pos = st.pos[i]; });
    st.pitcher = this.enterPitcher(st, t.startingPitcher, true, 0);
    st.pitcher.line.GS = 1;
    return st;
  }

  /** Start a plate appearance's splits: remember the batter's line. */
  /** The home club's chance to win from the game's state right now (D-135). */
  private weNow(): number {
    return winExp(this.inning, this.top, this.outs, this.baseMask(), this.teams[1].box.runs - this.teams[0].box.runs, { innings: this.rules.innings, ghost: !!this.rules.extraInningsRunner });
  }

  private splitOpen(l: BatLine): void {
    if (!this.splits) return;
    this.we0 = this.weNow();
    this.re0 = runExp(this.outs, this.baseMask());
    this.runs0 = this.teams[this.top ? 0 : 1].box.runs;
    const a = this.snap;
    a[0] = l.PA; a[1] = l.AB; a[2] = l.H; a[3] = l["2B"]; a[4] = l["3B"]; a[5] = l.HR; a[6] = l.BB; a[7] = l.HBP; a[8] = l.SO; a[9] = l.SF; a[10] = l.RBI;
  }

  /** Close it: add what the plate appearance did to each situation it was in, for batter and pitcher. */
  private splitClose(l: BatLine, pl: PitLine, bats: string, throws: string, basesBefore: number, lead: number): void {
    if (!this.splits) return;
    const d = this.snap;
    d[0] = l.PA - d[0]!; d[1] = l.AB - d[1]!; d[2] = l.H - d[2]!; d[3] = l["2B"] - d[3]!; d[4] = l["3B"] - d[4]!; d[5] = l.HR - d[5]!;
    d[6] = l.BB - d[6]!; d[7] = l.HBP - d[7]!; d[8] = l.SO - d[8]!; d[9] = l.SF - d[9]!; d[10] = l.RBI - d[10]!;
    const pH = throws === "L" ? 0 : throws === "R" ? 1 : -1;
    const side = bats === "B" ? (pH < 0 ? -1 : 1 - pH) : bats === "L" ? 0 : bats === "R" ? 1 : -1;
    const b = (l.sp ??= new Array<number>(SPLIT_LEN).fill(0)), p = (pl.sp ??= new Array<number>(SPLIT_LEN).fill(0));
    if (pH >= 0) addAt(b, pH, d);
    if (side >= 0) addAt(p, side, d);
    const sit = basesBefore === 0 ? 2 : 3;
    addAt(b, sit, d); addAt(p, sit, d);
    if ((basesBefore & 6) !== 0) { addAt(b, 4, d); addAt(p, 4, d); }
    if (this.inning >= 7 && lead <= 1 && lead >= -1) { addAt(b, 5, d); addAt(p, 5, d); }
    // Win probability added: the batting side's change in win expectancy, credited to the batter and charged to the pitcher.
    const dw = (this.weNow() - this.we0) * (this.top ? -1 : 1);
    l.wpa = (l.wpa ?? 0) + dw;
    pl.wpa = (pl.wpa ?? 0) - dw;
    // The size of the swing, for leverage: how much rode on his plate appearances.
    const sw = dw < 0 ? -dw : dw;
    l.swing = (l.swing ?? 0) + sw;
    pl.swing = (pl.swing ?? 0) + sw;
    // RE24: runs that scored plus the change in run expectancy for the rest of the half.
    const dr = this.teams[this.top ? 0 : 1].box.runs - this.runs0 + runExp(this.outs, this.baseMask()) - this.re0;
    l.re24 = (l.re24 ?? 0) + dr;
    pl.re24 = (pl.re24 ?? 0) - dr;
  }

  /** Bases as a bitmask (1 first, 2 second, 4 third). */
  private baseMask(): number {
    const b = this.bases;
    return (b[0] ? 1 : 0) | (b[1] ? 2 : 0) | (b[2] ? 4 : 0);
  }

  private batLine(t: TeamState, id: string): BatLine {
    let l = t.bat.get(id);
    if (!l) {
      l = newBat(id);
      t.bat.set(id, l);
      t.box.batting.push(l);
    }
    return l;
  }

  private enterPitcher(t: TeamState, card: PlayerCard, starter: boolean, lead: number): PitcherState {
    const pc = pitchingCard(card, this.ctx);
    const bfPerOut = pc.bfPerOut || this.ctx.bfPerOut;
    const outs = starter
      ? (pc.startOuts ?? this.ctx.startOuts)
      : (pc.reliefOuts ?? this.ctx.reliefOutsPerApp);
    const stamina = Math.max(3, outs * bfPerOut);
    // Per-game variation in how long the manager leaves him in.
    const hookAt = starter
      ? stamina * t.mgr.hook * (1 + 0.13 * this.rng.gaussish())
      : stamina * (1 + 0.25 * this.rng.gaussish());
    const line = newPit(card.id);
    t.pitLines.set(card.id, line);
    t.box.pitching.push(line);
    t.used.add(card.id);
    const st: PitcherState = { card, line, stamina, hookAt: Math.max(starter ? 6 : 2, hookAt), isStarter: starter, enteredInning: this.inning, enteredLead: lead, lost: this.lost };
    t.pitchersInOrder.push(st);
    return st;
  }

  run(): GameResult {
    const R = this.rules;
    for (;;) {
      this.halfInning();
      if (!this.top) {
        // End of a full inning.
        const [a, h] = [this.teams[0].box.runs, this.teams[1].box.runs];
        if (this.inning >= R.innings && a !== h) break;
        if (this.inning >= R.maxInnings) break;
        this.inning++;
        this.top = true;
      } else {
        // After top half: home team skips its last at-bat when ahead.
        const [a, h] = [this.teams[0].box.runs, this.teams[1].box.runs];
        if (this.inning >= R.innings && h > a) {
          this.teams[1].box.lineScore.push(NaN);
          break;
        }
        this.top = false;
      }
    }
    return this.finish();
  }

  private lead(fieldIdx: number): number {
    const f = this.teams[fieldIdx]!.box.runs;
    const b = this.teams[1 - fieldIdx]!.box.runs;
    return f - b;
  }

  private halfInning(): void {
    const batIdx = this.top ? 0 : 1;
    const bat = this.teams[batIdx]!;
    const fld = this.teams[1 - batIdx]!;
    this.outs = 0;
    this.lost = 0;
    this.bases = [null, null, null];
    const runsBefore = bat.box.runs;
    this.fieldingChanges(fld);
    this.considerPitchingChange(fld, true);
    fld.pitcher.lost = 0;
    if (this.rules.extraInningsRunner && this.inning > this.rules.innings) {
      // Placed runner: the batter who made the last out of the previous inning.
      const prev = (bat.next + 8) % 9;
      const card = bat.lineup[prev]!;
      const bc = battingCard(card, this.ctx);
      this.bases[1] = { id: card.id, speed: bc.speed, pitcher: fld.pitcher.line, earned: false, lost: 0, card };
    }
    while (this.outs < 3) {
      if (this.isWalkoffDone()) break;
      this.considerPitchingChange(fld, false);
      if (this.preAtBatEvents(bat, fld)) continue;
      if (this.outs >= 3) break;
      this.plateAppearance(bat, fld);
    }
    bat.box.lineScore.push(bat.box.runs - runsBefore);
  }

  private isWalkoffDone(): boolean {
    return !this.top && this.inning >= this.rules.innings && this.teams[1].box.runs > this.teams[0].box.runs;
  }

  /** Steals, wild pitches, bunts. Returns true if the PA was consumed (bunt). */
  private preAtBatEvents(bat: TeamState, fld: TeamState): boolean {
    this.considerPinchRun(bat, fld);
    const b = this.bases;
    const rng = this.rng;
    if (b[0] || b[1] || b[2]) {
      // Wild pitch / passed ball / balk: everyone moves up one.
      const p = this.ctx.wpPbBkPerPA / RUNNING.wpRunnersOnShare;
      if (rng.chance(p)) {
        this.advanceAll(bat, fld, "WP", false);
        if (this.isWalkoffDone()) return true;
      }
    }
    // Stolen base attempts (re-read bases: a wild pitch replaces the array).
    {
    const b = this.bases;
    if (this.outs < 3 && b[0] && !b[1]) {
      const r = b[0];
      const bc = battingCard(r.card, this.ctx);
      const pAtt = (bc.sbAtt * bat.mgr.steal) / RUNNING.stealPaDivisor;
      if (pAtt > 0 && rng.chance(pAtt)) {
        this.stealAttempt(bat, fld, 0, bc.sbSucc);
      }
    } else if (this.outs < 2 && b[1] && !b[2]) {
      const r = b[1];
      const bc = battingCard(r.card, this.ctx);
      const pAtt = (bc.sbAtt * bat.mgr.steal * RUNNING.stealThirdShare) / RUNNING.stealPaDivisor;
      if (pAtt > 0 && rng.chance(pAtt)) this.stealAttempt(bat, fld, 1, bc.sbSucc * 0.95);
    }
    }
    if (this.outs >= 3) return true;
    this.considerPinchHit(bat, fld);
    if (this.considerIbb(bat, fld)) return true;
    // Sacrifice bunt.
    const bb = this.bases;
    if (this.outs < 2 && (bb[0] || bb[1]) && !bb[2] && bat.mgr.bunt > 0) {
      const batter = bat.lineup[bat.next]!;
      const isPitcher = batter.id === bat.pitcher.card.id;
      const close = Math.abs(this.lead(1 - (this.top ? 0 : 1))) <= 2 || this.inning <= 6;
      const p = bat.mgr.bunt * (isPitcher ? 4 : 1) * (close ? 1 : 0.3) * (this.outs === 0 ? 1 : 0.4);
      if (rng.chance(p)) {
        this.sacBunt(bat, fld, batter);
        return true;
      }
    }
    return false;
  }

  private stealAttempt(bat: TeamState, fld: TeamState, from: number, succ: number): void {
    this.mark();
    const r = this.bases[from]!;
    const line = this.batLine(bat, r.id);
    const ok = this.rng.chance(succ);
    this.bases[from] = null;
    if (ok) {
      line.SB++;
      this.bases[from + 1] = r;
    } else {
      line.CS++;
      this.recordOut(fld);
    }
    this.log(bat, fld, r.id, `${ok ? "SB" : "CS"}${from + 2}`, 0);
  }

  private sacBunt(bat: TeamState, fld: TeamState, batter: PlayerCard): void {
    this.mark();
    const line = this.batLine(bat, batter.id);
    const pl = fld.pitcher.line;
    this.splitOpen(line);
    const mask0 = this.baseMask(), lead0 = bat.box.runs - fld.box.runs;
    const u = this.rng.next();
    line.PA++;
    pl.BF++;
    pl.pitches += 3;
    this.advanceBatter(bat);
    if (u < RUNNING.buntSuccess) {
      line.SH++;
      this.recordOut(fld);
      // Runners move up one (third stays unless forced; none forced here).
      const scored = this.moveRunners([0, 1, 1, 1], bat, fld, true, null);
      this.log(bat, fld, batter.id, "SH", scored.length, scored);
    } else if (u < RUNNING.buntSuccess + RUNNING.buntLeadRunnerOut) {
      line.AB++;
      // Lead runner forced out, batter safe on fielder's choice; trailing runner moves up.
      const trail = this.bases[1] ? this.bases[0] : null;
      this.bases = [null, trail, null];
      this.bases[0] = this.runnerFor(batter, fld, true);
      this.recordOut(fld);
      this.log(bat, fld, batter.id, "FC:BUNT", 0);
    } else {
      // Bunt single.
      line.AB++;
      line.H++;
      pl.H++;
      bat.box.hits++;
      const scored = this.moveRunners([1, 1, 1, 1], bat, fld, true, batter);
      this.log(bat, fld, batter.id, "1B:BUNT", scored.length, scored);
    }
    this.splitClose(line, pl, batter.bats, fld.pitcher.card.throws, mask0, lead0);
  }

  private runnerFor(card: PlayerCard, fld: TeamState, earned: boolean): Runner {
    return { id: card.id, speed: battingCard(card, this.ctx).speed, pitcher: fld.pitcher.line, earned, lost: fld.pitcher.lost, card };
  }

  private advanceBatter(bat: TeamState): void {
    bat.next = (bat.next + 1) % 9;
  }

  private recordOut(fld: TeamState): void {
    this.outs++;
    fld.pitcher.line.outs++;
  }

  private plateAppearance(bat: TeamState, fld: TeamState): void {
    this.mark();
    const idx = bat.next;
    const batter = bat.lineup[idx]!;
    const bc = battingCard(batter, this.ctx);
    const ps = fld.pitcher;
    const pc = pitchingCard(ps.card, this.ctx);
    const line = this.batLine(bat, batter.id);
    const pl = ps.line;
    this.splitOpen(line);
    const mask0 = this.baseMask(), lead0 = bat.box.runs - fld.box.runs;
    const homeSign = this.top ? -1 : 1;
    const bHand = batter.bats;
    const pHand = ps.card.throws === "L" ? "L" : ps.card.throws === "?" ? "?" : "R";
    const form = this.formOf(batter.id, this.cfg.formBatterSd) - this.formOf(`p:${ps.card.id}`, this.cfg.formPitcherSd) + this.dayForm;
    paProbabilities(bc, pc, this.ctx, { park: this.parkFor(bHand, pHand), batterHand: bHand, pitcherHand: pHand, homeSign, overStamina: Math.max(0, pl.BF - ps.stamina), form }, this.cfg, this.probs);
    let o = this.rng.pick(this.probs, 1);
    o = this.defend(fld, o);
    this.advanceBatter(bat);
    line.PA++;
    pl.BF++;
    pl.pitches += PITCHES_PER_OUTCOME[o]! * (this.ctx.pitchScale ?? 1);
    const outs0 = this.outs, twoOut = outs0 === 2 ? 1 : 0;
    let scored: Runner[] = [];
    let ev = "";
    switch (o) {
      case K:
        line.AB++;
        line.SO++;
        pl.SO++;
        this.recordOut(fld);
        ev = "K";
        break;
      case BB:
      case HBP: {
        if (o === BB) {
          line.BB++;
          pl.BB++;
        } else {
          line.HBP++;
          pl.HBP++;
        }
        scored = this.forceAdvance(this.runnerFor(batter, fld, true));
        ev = o === BB ? "BB" : "HBP";
        break;
      }
      case S1:
      case D2:
      case T3:
      case HR: {
        line.AB++;
        line.H++;
        pl.H++;
        bat.box.hits++;
        if (o === D2) {
          line["2B"]++;
          pl["2B"]++;
        } else if (o === T3) {
          line["3B"]++;
          pl["3B"]++;
        } else if (o === HR) {
          line.HR++;
          pl.HR++;
        }
        scored = this.hit(o, batter, fld, twoOut);
        ev = o === S1 ? "1B" : o === D2 ? "2B" : o === T3 ? "3B" : "HR";
        break;
      }
      case OUT:
      default: {
        const res = this.ballInPlayOut(bat, fld, batter, bc, line);
        scored = res.scored;
        ev = res.ev;
        break;
      }
    }
    // A run on a hit or a walk is judged by the outs before it; one on an out, by the outs after.
    scored = this.score(bat, fld, scored, line, ev !== "DP" && ev !== "ROE" && !ev.startsWith("E"), o === OUT ? this.outs : outs0, o === HR);
    this.splitClose(line, pl, bHand, ps.card.throws, mask0, lead0);
    this.log(bat, fld, batter.id, ev, scored.length, scored);
  }

  /** Walk / HBP: only forced runners move. */
  private forceAdvance(batterRunner: Runner): Runner[] {
    const b = this.bases;
    const scored: Runner[] = [];
    if (b[0]) {
      if (b[1]) {
        if (b[2]) scored.push(b[2]);
        b[2] = b[1];
      }
      b[1] = b[0];
    }
    b[0] = batterRunner;
    return scored;
  }

  private adjP(p: number, speed: number): number {
    const l = Math.log(p / (1 - p)) + RUNNING.speedLogit * speed;
    return 1 / (1 + Math.exp(-l));
  }

  private hit(o: number, batter: PlayerCard, fld: TeamState, twoOut: number): Runner[] {
    const b = this.bases;
    const scored: Runner[] = [];
    const br = this.runnerFor(batter, fld, true);
    const rng = this.rng;
    if (o === HR) {
      for (let i = 2; i >= 0; i--) if (b[i]) scored.push(b[i]!);
      scored.push(br);
      this.bases = [null, null, null];
      return scored;
    }
    if (o === T3) {
      for (let i = 2; i >= 0; i--) if (b[i]) scored.push(b[i]!);
      this.bases = [null, null, br];
      return scored;
    }
    const nb: Bases = [null, null, null];
    if (o === D2) {
      if (b[2]) scored.push(b[2]);
      if (b[1]) scored.push(b[1]);
      if (b[0]) {
        const r = b[0];
        if (rng.chance(this.adjP(RUNNING.r1ScoresOn2B[twoOut]!, r.speed))) {
          if (rng.chance(RUNNING.thrownOutOnExtraBase)) this.recordOut(fld);
          else scored.push(r);
        } else nb[2] = r;
      }
      nb[1] = br;
      this.bases = nb;
      return scored;
    }
    // Single.
    if (b[2]) scored.push(b[2]);
    if (b[1]) {
      const r = b[1];
      if (rng.chance(this.adjP(RUNNING.r2ScoresOn1B[twoOut]!, r.speed))) {
        if (rng.chance(RUNNING.thrownOutOnExtraBase)) this.recordOut(fld);
        else scored.push(r);
      } else nb[2] = r;
    }
    if (b[0]) {
      const r = b[0];
      if (!nb[2] && rng.chance(this.adjP(RUNNING.r1To3rdOn1B[twoOut]!, r.speed))) {
        if (rng.chance(RUNNING.thrownOutOnExtraBase)) this.recordOut(fld);
        else nb[2] = r;
      } else nb[1] = r;
    }
    nb[0] = br;
    this.bases = nb;
    return scored;
  }

  private ballInPlayOut(bat: TeamState, fld: TeamState, batter: PlayerCard, bc: BattingCard, line: BatLine): { scored: Runner[]; ev: string } {
    const rng = this.rng;
    const b = this.bases;
    const pl = fld.pitcher.line;
    // Reached on error.
    if (rng.chance(this.ctx.roePerBipOut * fld.errFactor)) {
      line.AB++;
      line.ROE++;
      fld.box.errors++;
      const br = this.runnerFor(batter, fld, false);
      const scored: Runner[] = [];
      if (b[2]) scored.push(b[2]);
      const nb: Bases = [br, null, null];
      if (b[1]) {
        if (rng.chance(0.4)) scored.push(b[1]);
        else nb[2] = b[1];
      }
      if (b[0]) {
        if (!nb[2] && rng.chance(0.25)) nb[2] = b[0];
        else nb[1] = b[0];
      }
      // Runs on the error itself are unearned. The out it cost can make every later one so too (`score`).
      for (const r of scored) r.earned = false;
      this.lost++;
      this.bases = nb;
      return { scored, ev: "ROE" };
    }
    line.AB++;
    const u = rng.next();
    const type = u < RUNNING.gbShare ? "GB" : u < RUNNING.gbShare + RUNNING.fbShare ? "FB" : "LD";
    const scored: Runner[] = [];
    if (this.outs === 2) {
      this.recordOut(fld);
      return { scored, ev: `OUT:${type}` };
    }
    if (type === "GB") {
      if (b[0]) {
        const gidp = bc.gidp ?? 1;
        const pDp = Math.min(0.85, this.dpBase * gidp * (1 - 0.08 * bc.speed));
        if (rng.chance(pDp)) {
          line.GIDP++;
          // Batter and runner from first out; others move up if the inning continues.
          this.bases[0] = null;
          this.recordOut(fld);
          this.recordOut(fld);
          if (this.outs < 3) {
            if (b[2]) scored.push(b[2]);
            this.bases[2] = b[1] ?? null;
            this.bases[1] = null;
          }
          return { scored, ev: "DP" };
        }
        // Force play: maybe lead runner out (fielder's choice), else batter out and runners move.
        if (b[1] && b[2]) {
          // Bases loaded.
          if (rng.chance(0.4)) {
            // Force at home.
            this.bases = [this.runnerFor(batter, fld, true), b[0], b[1]];
            this.recordOut(fld);
            return { scored, ev: "FC" };
          }
          scored.push(b[2]);
          this.bases = [null, b[0], b[1]];
          this.recordOut(fld);
          return { scored, ev: "OUT:GB" };
        }
        if (rng.chance(RUNNING.fcInsteadOfBatterOut)) {
          // Runner from first out at second, batter safe.
          const nb: Bases = [this.runnerFor(batter, fld, true), null, b[2]];
          if (b[1]) nb[2] = b[1];
          if (b[2] && b[1]) scored.push(b[2]);
          else if (b[2] && rng.chance(RUNNING.r3ScoresOnGbInfieldBack)) {
            scored.push(b[2]);
            nb[2] = b[1] ?? null;
          }
          this.bases = nb;
          this.recordOut(fld);
          return { scored, ev: "FC" };
        }
        this.recordOut(fld);
        const nb: Bases = [null, b[0], b[2]];
        if (b[1]) {
          if (b[2]) scored.push(b[2]);
          nb[2] = b[1];
        } else if (b[2] && rng.chance(RUNNING.r3ScoresOnGbInfieldBack)) {
          scored.push(b[2]);
          nb[2] = null;
        }
        this.bases = nb;
        return { scored, ev: "OUT:GB" };
      }
      // No force at first.
      this.recordOut(fld);
      if (b[2] && rng.chance(this.adjP(RUNNING.r3ScoresOnGbInfieldBack, b[2].speed))) {
        scored.push(b[2]);
        this.bases[2] = null;
      }
      if (b[1] && !this.bases[2] && rng.chance(this.adjP(RUNNING.r2AdvancesOnGb, b[1].speed))) {
        this.bases[2] = b[1];
        this.bases[1] = null;
      }
      return { scored, ev: "OUT:GB" };
    }
    if (type === "FB") {
      this.recordOut(fld);
      const popup = rng.chance(RUNNING.popupShareOfFb);
      if (!popup) {
        if (b[2] && rng.chance(this.adjP(RUNNING.r3ScoresOnFb, b[2].speed))) {
          scored.push(b[2]);
          this.bases[2] = null;
          line.SF++;
          line.AB--;
        }
        if (b[1] && !this.bases[2] && rng.chance(this.adjP(RUNNING.r2To3rdOnFb, b[1].speed))) {
          this.bases[2] = b[1];
          this.bases[1] = null;
        }
      }
      return { scored, ev: popup ? "OUT:PU" : scored.length ? "SF" : "OUT:FB" };
    }
    // Line drive.
    this.recordOut(fld);
    if ((b[0] || b[1]) && this.outs < 3 && rng.chance(RUNNING.lineDriveDoubleOff)) {
      const i = b[1] ? 1 : 0;
      this.bases[i] = null;
      this.recordOut(fld);
      return { scored, ev: "LDP" };
    }
    return { scored, ev: "OUT:LD" };
  }

  /** Move runners by per-base advances; returns scorers. adv[0] = batter, adv[1..3] = runners on 1st..3rd. */
  private moveRunners(adv: number[], bat: TeamState, fld: TeamState, _forced: boolean, batter: PlayerCard | null): Runner[] {
    const b = this.bases;
    const nb: Bases = [null, null, null];
    const scored: Runner[] = [];
    for (let i = 2; i >= 0; i--) {
      const r = b[i];
      if (!r) continue;
      const to = i + adv[i + 1]!;
      if (to >= 3) scored.push(r);
      else nb[to] = r;
    }
    if (batter && adv[0]! > 0) nb[adv[0]! - 1] = this.runnerFor(batter, fld, true);
    this.bases = nb;
    return this.score(bat, fld, scored, null, false);
  }

  private advanceAll(bat: TeamState, fld: TeamState, ev: string, _earned: boolean): void {
    this.mark();
    const scored = this.moveRunners([0, 1, 1, 1], bat, fld, false, null);
    this.log(bat, fld, "", ev, scored.length, scored);
  }

  /**
   * Runs home. An error that should have ended the inning makes every run after
   * it unearned (rule 9.16, D-197): `outs` and the outs given away since the
   * runner's pitcher came in would already have made three. A reliever isn't
   * helped by errors made before he came in. Returns the runs that count: a
   * walk-off is over at the winning run, unless it's a home run.
   */
  private score(bat: TeamState, fld: TeamState, scored: Runner[], batterLine: BatLine | null, rbi: boolean, outs = this.outs, homer = false): Runner[] {
    let n = 0;
    for (const r of scored) {
      n++;
      bat.box.runs++;
      this.batLine(bat, r.id).R++;
      r.pitcher.R++;
      if (r.earned && outs + this.lost - r.lost < 3) r.pitcher.ER++;
      if (batterLine && rbi) batterLine.RBI++;
      this.trackLeadChange();
      if (!homer && this.isWalkoffDone()) break;
    }
    return n < scored.length ? scored.slice(0, n) : scored;
  }

  private leadHistory: { lead: number; awayPitcher: PitcherState; homePitcher: PitcherState }[] = [];
  private lastLeader = 0; // -1 away, 1 home, 0 tied
  private pitcherOfRecord: { winner: PitcherState | null; loser: PitcherState | null } = { winner: null, loser: null };

  private trackLeadChange(): void {
    const a = this.teams[0].box.runs;
    const h = this.teams[1].box.runs;
    const leader = h > a ? 1 : a > h ? -1 : 0;
    if (leader !== 0 && leader !== this.lastLeader) {
      // New lead: current pitcher of the leading team is in line for the win.
      const lead = leader === 1 ? this.teams[1] : this.teams[0];
      const trail = leader === 1 ? this.teams[0] : this.teams[1];
      this.pitcherOfRecord = { winner: lead.pitcher, loser: trail.pitcher };
    }
    this.lastLeader = leader;
  }

  private considerPitchingChange(fld: TeamState, inningStart: boolean): void {
    const ps = fld.pitcher;
    const line = ps.line;
    const fieldIdx = fld === this.teams[0] ? 0 : 1;
    const bat = this.teams[1 - fieldIdx]!;
    const lead = this.lead(fieldIdx);
    // A reliever faces three batters or finishes the inning (2020+ rule).
    const locked = !inningStart && !ps.isStarter && !!this.rules.threeBatterMin && line.BF < 3;
    let pull = false;
    let hand: "L" | "R" | null = null;
    if (fld.needPitcher) pull = true;
    else if (ps.isStarter) {
      if (line.BF >= ps.hookAt) pull = true;
      if (fld.mgr.pitchLimit && line.pitches >= fld.mgr.pitchLimit) pull = true;
      // Getting hammered early.
      if (line.R >= 6 && line.BF >= 12) pull = true;
      // Late and close: bring the closer at the start of the final inning.
      if (inningStart && fld.mgr.useCloser && this.inning >= this.rules.innings && lead > 0 && lead <= 3 && line.BF >= ps.stamina * 0.75) pull = true;
    } else if (!locked) {
      if (inningStart && line.BF >= ps.hookAt * 0.6) pull = true;
      if (line.BF >= ps.hookAt * 1.35) pull = true;
      if (line.R >= 4) pull = true;
      // A matchup arm leaves once the hands stop favoring him.
      if (ps.specialist && line.BF >= (this.rules.threeBatterMin ? 3 : 1)) {
        const next = bat.lineup[bat.next]!;
        if (!this.platoonEdge(ps.card.throws, next.bats)) pull = true;
      }
    }
    // Matchups (D-105): late and close, a reliever of the other hand for a batter with the platoon edge.
    if (!pull && !locked && fld.mgr.matchups > 0 && this.inning >= this.rules.innings - 2 && Math.abs(lead) <= 2 && (!ps.isStarter || line.BF >= ps.stamina * 0.6)) {
      const next = bat.lineup[bat.next]!;
      if ((next.bats === "L" || next.bats === "R") && !this.platoonEdge(ps.card.throws, next.bats) && !(ps.line.SV === 0 && this.inning >= this.rules.innings && lead > 0 && fld.input.bullpen.some((b) => b.role === "CL" && b.player.id === ps.card.id))) {
        // The manager's go-to arm of that hand: setup men first, then middle relief.
        let cand: BullpenEntry | undefined;
        for (const role of ["SU", "MR", "LR"]) {
          for (const b of fld.bullpen) if (b.role === role && b.player.throws === next.bats && !fld.used.has(b.player.id) && (!cand || b.weight > cand.weight)) cand = b;
          if (cand) break;
        }
        if (cand) {
          const gain = this.batValue(next, ps.card, bat, fld) - this.batValue(next, cand.player, bat, fld);
          if (gain > 0.012 / fld.mgr.matchups && this.rng.chance(Math.min(1, 0.6 * fld.mgr.matchups))) { pull = true; hand = next.bats; }
        }
      }
    }
    if (!pull) return;
    const next = this.chooseReliever(fld, lead, hand);
    if (!next) { fld.needPitcher = false; return; }
    const nps = this.enterPitcher(fld, next, false, lead), was = fld.pitcher.card.id;
    if (hand) nps.specialist = true;
    fld.pitcher = nps;
    fld.needPitcher = false;
    if (fld.pitcherSlot >= 0) { fld.lineup[fld.pitcherSlot] = next; fld.pos[fld.pitcherSlot] = 1; }
    const nl = this.batLine(fld, next.id);
    nl.slot ??= fld.pitcherSlot >= 0 ? fld.pitcherSlot : undefined;
    nl.pos ??= 1;
    this.mark();
    this.log(fieldIdx === 0 ? this.teams[1] : this.teams[0], fld, next.id, "SUB:P", 0, undefined, { for: was });
  }

  private reliefPool(fld: TeamState): BullpenEntry[] {
    return fld.bullpen.filter((b) => !fld.used.has(b.player.id));
  }

  /** Does a pitcher throwing `throws` have the platoon edge on a batter who bats `bats`? */
  private platoonEdge(throws: string, bats: string): boolean {
    // With platoon splits off (D-200) hands make no difference, so nobody is brought in for one.
    if (!this.hands || bats === "B" || bats === "?" || throws === "?") return true;
    return throws === bats;
  }

  private chooseReliever(fld: TeamState, lead: number, hand: "L" | "R" | null = null): PlayerCard | null {
    const avail = this.reliefPool(fld);
    if (!avail.length) return null;
    const late = this.inning >= this.rules.innings - 1;
    const save = this.inning >= this.rules.innings && lead > 0 && lead <= 3;
    const pickRole = (roles: string[], h: string | null = null): PlayerCard | null => {
      const c = avail.filter((b) => roles.includes(b.role) && (!h || b.player.throws === h));
      if (!c.length) return null;
      const w = c.map((x) => Math.max(1e-6, x.weight));
      return c[this.rng.pick(w)]!.player;
    };
    if (hand) {
      const m = pickRole(["MR", "SU", "LR"], hand);
      if (m) return m;
    }
    if (save && fld.mgr.useCloser) {
      const cl = pickRole(["CL"]);
      if (cl) return cl;
    }
    // Leverage mode: the closer also takes the eighth or ninth with the game tied or a run either way.
    if (late && fld.mgr.useCloser && fld.mgr.closerMode === "leverage" && Math.abs(lead) <= 1) {
      const cl = pickRole(["CL"]);
      if (cl) return cl;
    }
    if (late && lead >= 0 && lead <= 3) {
      const su = pickRole(["SU", "CL"]);
      if (su) return su;
    }
    if (this.inning <= 5) {
      const lr = pickRole(["LR", "MR"]);
      if (lr) return lr;
    }
    return pickRole(["MR", "LR", "SU"]) ?? pickRole(["CL"]);
  }

  // --- The in-game manager (D-105) ---------------------------------------------

  /** Expected runs of a PA (linear weights) for this batter against this pitcher, here, without form. */
  private batValue(batter: PlayerCard, pitcher: PlayerCard, bat: TeamState, _fld: TeamState): number {
    const key = `${batter.id}|${pitcher.id}`;
    const hit = this.valueCache.get(key);
    if (hit !== undefined) return hit;
    const bc = battingCard(batter, this.ctx);
    const pc = pitchingCard(pitcher, this.ctx);
    const pHand = pitcher.throws === "L" ? "L" : pitcher.throws === "?" ? "?" : "R";
    paProbabilities(bc, pc, this.ctx, { park: this.parkFor(batter.bats, pHand), batterHand: batter.bats, pitcherHand: pHand, homeSign: bat === this.teams[1] ? 1 : -1, overStamina: 0, form: 0 }, this.cfg, this.scratch);
    let v = 0;
    for (let i = 0; i < N_OUTCOMES; i++) v += this.scratch[i]! * MANAGER_LW[i]!;
    this.valueCache.set(key, v);
    return v;
  }
  private scratch = new Float64Array(N_OUTCOMES);
  private valueCache = new Map<string, number>();

  private sumDefense(t: TeamState): void {
    let d = 0;
    for (let i = 0; i < t.pos.length; i++) if (t.pos[i]! >= 2 && t.pos[i]! <= 9) d += t.defs[i]!;
    t.defTotal = d;
  }

  private defAt(e: BenchEntry | undefined, pos: number): number {
    if (!e || !e.positions.includes(pos)) return OUT_OF_POSITION_DEF[pos] ?? -10;
    return e.def?.[pos] ?? 0;
  }

  /** Bench players the manager will use now. The last catcher waits until the ninth. */
  private benchFor(t: TeamState, kind: keyof SubOrders): BenchEntry[] {
    let list = t.benchLeft;
    if (t.mgr.keepBackupC && this.inning < this.rules.innings) {
      const catchers = list.filter((b) => b.positions.includes(2));
      if (catchers.length === 1) list = list.filter((b) => b !== catchers[0]);
    }
    const order = t.orders[kind];
    if (!order?.length) return list;
    const rank = (b: BenchEntry) => { const i = order.indexOf(b.player.id); return i < 0 ? order.length : i; };
    return [...list].sort((a, b) => rank(a) - rank(b));
  }

  private enterSub(t: TeamState, slot: number, e: BenchEntry, how: "PH" | "PR" | "DEF"): void {
    const out = t.lineup[slot]!;
    t.benchLeft = t.benchLeft.filter((b) => b !== e);
    t.lineup[slot] = e.player;
    t.used.add(out.id);
    const line = this.batLine(t, e.player.id);
    line.slot = slot;
    line.sub = how;
    if (how === "DEF") { t.defs[slot] = this.defAt(e, t.pos[slot]!); line.pos = t.pos[slot]; this.sumDefense(t); }
  }

  /** Substitutions settled before the game (D-206): the fielders whose inning has come change as their side takes the field. */
  private plannedFielders(t: TeamState): void {
    t.swaps = t.swaps.filter((w) => {
      const i = t.lineup.findIndex((p) => p.id === w.out), pos = t.pos[i];
      if (w.inning > this.inning || pos === 10) return true;
      const e = t.benchLeft.find((b) => b.player.id === w.in);
      if (i < 0 || pos === 1 || !e || !e.positions.includes(pos!)) return false;
      this.enterSub(t, i, e, "DEF");
      this.mark();
      this.log(t, t, e.player.id, "SUB:DEF", 0, undefined, { for: w.out, pos });
      return false;
    });
  }

  /** The same for a designated hitter, when he is due up. */
  private plannedHitter(bat: TeamState, fld: TeamState): boolean {
    const i = bat.next, cur = bat.lineup[i]!.id;
    const w = bat.pos[i] === 10 ? bat.swaps.find((x) => x.inning <= this.inning && x.out === cur) : undefined;
    const e = w && bat.benchLeft.find((b) => b.player.id === w.in);
    if (!e) return false;
    bat.swaps = bat.swaps.filter((x) => x !== w);
    this.enterSub(bat, i, e, "PH");
    this.mark();
    this.log(bat, fld, e.player.id, "SUB:PH", 0, undefined, { for: cur });
    return true;
  }

  /** Pinch hit: for the pitcher when his day is done or the game calls for it, and late in close games for a better bat. */
  private considerPinchHit(bat: TeamState, fld: TeamState): void {
    if (bat.swaps.length && this.plannedHitter(bat, fld)) return;
    const m = bat.mgr.pinchHit;
    if (m <= 0 || !bat.benchLeft.length) return;
    const i = bat.next, cur = bat.lineup[i]!, pos = bat.pos[i]!;
    const lead = bat.box.runs - fld.box.runs;
    const late = this.inning >= this.rules.innings - 2;
    const value = (c: PlayerCard) => this.batValue(c, fld.pitcher.card, bat, fld);
    const pool = this.benchFor(bat, "ph");
    if (!pool.length) return;
    let pick: BenchEntry | null = null;
    if (pos === 1) {
      // Hit for the pitcher only if someone can take the mound next inning.
      if (!this.reliefPool(bat).length) return;
      const ps = bat.pitcher;
      const starter = ps.isStarter && ps.card.id === cur.id;
      let p = 0;
      if (!starter) p = this.inning >= 3 ? 0.9 : 0.3;
      else if (late && (ps.line.BF >= ps.hookAt * 0.8 || lead <= 0)) p = 0.85;
      else if (this.inning >= 5 && lead < 0 && (this.bases[1] || this.bases[2]) && ps.line.BF >= ps.hookAt * 0.6) p = 0.6;
      if (!p || !this.rng.chance(Math.min(1, p * m))) return;
      // A user order goes first; otherwise the best bat against this pitcher.
      pick = bat.orders.ph?.length ? pool[0]! : pool.map((e) => ({ e, v: value(e.player) })).sort((a, b) => b.v - a.v)[0]!.e;
      this.enterSub(bat, i, pick, "PH");
      bat.needPitcher = true;
    } else {
      if (!late || Math.abs(lead) > 3) return;
      const now = value(cur);
      const need = 0.03 / m;
      // A pinch hitter at a fielding spot must be able to play it, or leave someone who can.
      const covers = (e: BenchEntry) => pos === 10 || e.positions.includes(pos) || pool.some((o) => o !== e && o.positions.includes(pos)) || (this.inning >= this.rules.innings && lead < 0);
      const ranked = pool.filter(covers).map((e) => ({ e, v: value(e.player) })).filter((x) => x.v - now > need);
      if (!ranked.length) return;
      ranked.sort((a, b) => b.v - a.v);
      const ord = bat.orders.ph;
      pick = ord?.length ? ranked.sort((a, b) => (ord.indexOf(a.e.player.id) + 1 || 99) - (ord.indexOf(b.e.player.id) + 1 || 99))[0]!.e : ranked[0]!.e;
      this.enterSub(bat, i, pick, "PH");
      if (pos !== 10) bat.pendingDef.add(i);
    }
    this.mark();
    this.log(bat, fld, pick.player.id, "SUB:PH", 0, undefined, { for: cur.id });
  }

  /** Pinch run: eighth inning on, the tying or go-ahead run on base and a slow runner carrying it. */
  private considerPinchRun(bat: TeamState, fld: TeamState): void {
    const m = bat.mgr.pinchRun;
    if (m <= 0 || !bat.benchLeft.length || this.inning < this.rules.innings - 1) return;
    const lead = bat.box.runs - fld.box.runs;
    if (lead > 0 || lead < -2) return;
    for (const base of [2, 1, 0]) {
      const r = this.bases[base];
      if (!r || r.speed > -0.3) continue;
      const slot = bat.lineup.findIndex((p) => p.id === r.id);
      if (slot < 0 || bat.pos[slot] === 1) continue;
      const fast = this.benchFor(bat, "pr").map((e) => ({ e, s: battingCard(e.player, this.ctx).speed })).filter((x) => x.s >= Math.max(0.6, r.speed + 1.2));
      if (!fast.length) return;
      if (!bat.orders.pr?.length) fast.sort((a, b) => b.s - a.s);
      if (!this.rng.chance(Math.min(1, 0.6 * m))) return;
      const { e, s } = fast[0]!;
      this.enterSub(bat, slot, e, "PR");
      this.bases[base] = { ...r, id: e.player.id, speed: s, card: e.player };
      if (bat.pos[slot] !== 10) bat.pendingDef.add(slot);
      this.mark();
      this.log(bat, fld, e.player.id, "SUB:PR", 0, undefined, { for: r.id });
      return;
    }
  }

  /** At the start of a fielding half: settle positions after pinch hitters and runners, then late defensive replacements. */
  private fieldingChanges(t: TeamState): void {
    for (const i of t.pendingDef) {
      const pos = t.pos[i]!;
      if (pos === 1 || pos === 10) continue;
      const id = t.lineup[i]!.id, e = t.entries.get(id);
      if (e && e.positions.includes(pos)) { t.defs[i] = this.defAt(e, pos); this.batLine(t, id).pos ??= pos; continue; }
      const glove = this.benchFor(t, "def").filter((b) => b.positions.includes(pos));
      if (glove.length) {
        if (!t.orders.def?.length) glove.sort((a, b) => this.defAt(b, pos) - this.defAt(a, pos));
        this.enterSub(t, i, glove[0]!, "DEF");
        this.mark();
        this.log(t, t, glove[0]!.player.id, "SUB:DEF", 0, undefined, { for: id, pos });
      } else { t.defs[i] = this.defAt(e, pos); this.batLine(t, id).pos ??= pos; }
    }
    t.pendingDef.clear();
    if (t.swaps.length) this.plannedFielders(t);
    const fieldIdx = t === this.teams[0] ? 0 : 1;
    const lead = this.lead(fieldIdx);
    const m = t.mgr.defSubs;
    if (m > 0 && this.inning >= this.rules.innings - 1 && lead >= 1 && lead <= 3) {
      const most = m >= 2 ? 3 : 2;
      while (t.defSubsMade < most) {
        let best: { i: number; e: BenchEntry; gain: number } | null = null;
        for (let i = 0; i < t.pos.length; i++) {
          const pos = t.pos[i]!;
          if (pos < 2 || pos > 9) continue;
          for (const e of this.benchFor(t, "def")) {
            if (!e.positions.includes(pos)) continue;
            const gain = this.defAt(e, pos) - t.defs[i]!;
            if (gain >= 6 / m && (!best || gain > best.gain)) best = { i, e, gain };
          }
        }
        if (!best) break;
        const was = t.lineup[best.i]!.id;
        this.enterSub(t, best.i, best.e, "DEF");
        t.defSubsMade++;
        this.mark();
        this.log(t, t, best.e.player.id, "SUB:DEF", 0, undefined, { for: was, pos: t.pos[best.i] });
      }
    }
    this.sumDefense(t);
  }

  /** Intentional walk: late and close, first base open, a runner in scoring position and a much weaker hitter on deck. */
  private considerIbb(bat: TeamState, fld: TeamState): boolean {
    const m = fld.mgr.ibb;
    const b = this.bases;
    if (m <= 0 || b[0] || !(b[1] || b[2]) || this.inning < this.rules.innings - 2) return false;
    const lead = fld.box.runs - bat.box.runs;
    if (lead < -1 || lead > 2) return false;
    // Never walk the winning run aboard in the home half.
    if (!this.top && this.inning >= this.rules.innings && lead <= 0) return false;
    const cur = bat.lineup[bat.next]!, deck = bat.lineup[(bat.next + 1) % 9]!;
    const gap = this.batValue(cur, fld.pitcher.card, bat, fld) - this.batValue(deck, fld.pitcher.card, bat, fld);
    if (gap < 0.09 / m || !this.rng.chance(Math.min(1, 0.5 * m))) return false;
    this.mark();
    const line = this.batLine(bat, cur.id);
    this.splitOpen(line);
    const mask0 = this.baseMask(), lead0 = bat.box.runs - fld.box.runs;
    line.PA++;
    line.BB++;
    fld.pitcher.line.BF++;
    fld.pitcher.line.BB++;
    this.advanceBatter(bat);
    const scored = this.forceAdvance(this.runnerFor(cur, fld, true));
    this.score(bat, fld, scored, line, true);
    this.splitClose(line, fld.pitcher.line, cur.bats, fld.pitcher.card.throws, mask0, lead0);
    this.log(bat, fld, cur.id, "IBB", scored.length, scored);
    return true;
  }

  /** Team defense (D-105): good gloves turn some hits into outs, bad ones the reverse. */
  private defend(fld: TeamState, o: number): number {
    const d = fld.defTotal * this.cfg.defense;
    if (d === 0) return o;
    const r = this.ctx.rates;
    const hits = r[S1]! + r[D2]! + r[T3]!, outs = r[OUT]!;
    if (!(hits > 0 && outs > 0)) return o;
    const shift = d / (RUNNING.defRunsPerHit * 150 * RUNNING.bipPerTeamGame);
    if (shift > 0 && (o === S1 || o === D2 || o === T3)) {
      if (this.rng.chance(Math.min(0.3, (shift * (hits + outs)) / hits))) return OUT;
    } else if (shift < 0 && o === OUT) {
      if (this.rng.chance(Math.min(0.3, (-shift * (hits + outs)) / outs))) return this.rng.chance(0.85) ? S1 : this.rng.chance(0.85) ? D2 : T3;
    }
    return o;
  }

  /** Snapshot of the base-out state before the event being resolved (for play-by-play). */
  private pre = { outs: 0, bases: 0 };

  private mark(): void {
    const b = this.bases;
    this.pre = { outs: this.outs, bases: (b[0] ? 1 : 0) | (b[1] ? 2 : 0) | (b[2] ? 4 : 0) };
  }

  private log(bat: TeamState, fld: TeamState, batterId: string, event: string, runs: number, scored?: Runner[], sub?: Pick<PbpEvent, "for" | "pos">): void {
    if (!this.pbp) return;
    this.pbp.push({
      inning: this.inning,
      top: this.top,
      outsBefore: this.pre.outs,
      basesBefore: this.pre.bases,
      batter: batterId,
      pitcher: fld.pitcher.card.id,
      event,
      runs,
      we: Math.round(this.weNow() * 1000) / 1000,
      ...(scored && scored.length ? { scored: scored.map((r) => r.id) } : {}),
      ...sub,
    });
    void bat;
  }

  private finish(): GameResult {
    const [away, home] = this.teams;
    const a = away.box.runs;
    const h = home.box.runs;
    const winner = a > h ? "away" : h > a ? "home" : "tie";
    let wp: string | null = null;
    let lp: string | null = null;
    let sv: string | null = null;
    if (winner !== "tie" && this.pitcherOfRecord.winner) {
      let w = this.pitcherOfRecord.winner;
      const wTeam = winner === "away" ? away : home;
      // Starters need 5 innings for the win; otherwise credit the most effective reliever (simplified: first reliever).
      if (w.isStarter && w.line.outs < 15 && wTeam.pitchersInOrder.length > 1) w = wTeam.pitchersInOrder[1]!;
      w.line.W = 1;
      wp = w.card.id;
      const l = this.pitcherOfRecord.loser!;
      l.line.L = 1;
      lp = l.card.id;
      const finisher = wTeam.pitchersInOrder[wTeam.pitchersInOrder.length - 1]!;
      if (finisher !== w && finisher.enteredLead > 0 && finisher.enteredLead <= 3 && finisher.line.outs >= 1) {
        finisher.line.SV = 1;
        sv = finisher.card.id;
      }
    }
    for (const t of this.teams) for (const pl of t.box.pitching) pl.pitches = Math.round(pl.pitches);
    const result: GameResult = {
      away: away.box,
      home: home.box,
      innings: this.inning,
      winner,
      winningPitcher: wp,
      losingPitcher: lp,
      savePitcher: sv,
      seed: this.input.seed,
    };
    if (this.pbp) result.pbp = this.pbp;
    return result;
  }
}

export type { BullpenEntry, PitcherState };
