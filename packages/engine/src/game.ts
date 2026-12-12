/**
 * Game simulation: base-out state machine driven by the PA model.
 * Deterministic for a given GameInput (including seed).
 */
import { BB, D2, HBP, HR, K, N_OUTCOMES, OUT, S1, T3 } from "./outcomes.js";
import { mergeConfig, paProbabilities } from "./probability.js";
import { Rng } from "./rng.js";
import type {
  BatLine,
  BattingCard,
  BullpenEntry,
  EngineConfig,
  GameInput,
  GameResult,
  LeagueContext,
  ManagerSettings,
  PbpEvent,
  PitchingCard,
  PitLine,
  PlayerCard,
  Rules,
  TeamBox,
  TeamInput,
} from "./types.js";

export const DEFAULT_RULES: Rules = { dh: false, extraInningsRunner: false, innings: 9, maxInnings: 25 };
export const DEFAULT_MANAGER: ManagerSettings = { hook: 1.0, pitchLimit: null, steal: 1.0, bunt: 0.0, useCloser: true };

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
};

const PITCHES_PER_OUTCOME = [4.8, 5.7, 3.6, 3.3, 3.4, 3.4, 3.3, 3.4];

type Bases = [Runner | null, Runner | null, Runner | null];

interface Runner {
  id: string;
  speed: number;
  pitcher: PitLine;
  earned: boolean;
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
  private rules: Rules;
  private ctx: LeagueContext;
  private park: readonly number[] | null;
  private teams: [TeamState, TeamState]; // 0 = away, 1 = home
  private probs = new Float64Array(N_OUTCOMES);
  private pbp: PbpEvent[] | null;
  private bases: Bases = [null, null, null];
  private outs = 0;
  private inning = 1;
  private top = true;
  private dpBase: number;
  /** Per-game form draws (log scale), keyed by player id; day factor shared by both teams. */
  private form = new Map<string, number>();
  private dayForm = 0;

  constructor(private input: GameInput) {
    this.rng = new Rng(input.seed);
    this.cfg = mergeConfig(input.config);
    this.rules = { ...DEFAULT_RULES, ...input.rules };
    this.ctx = input.context;
    this.park = input.park?.pf ?? null;
    this.pbp = input.recordPlayByPlay ? [] : null;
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
    };
    if (pitcherSlot >= 0) lineup[pitcherSlot] = t.startingPitcher;
    for (const p of lineup) this.batLine(st, p.id);
    st.pitcher = this.enterPitcher(st, t.startingPitcher, true, 0);
    st.pitcher.line.GS = 1;
    return st;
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
    const st: PitcherState = { card, line, stamina, hookAt: Math.max(starter ? 6 : 2, hookAt), isStarter: starter, enteredInning: this.inning, enteredLead: lead };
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
    this.bases = [null, null, null];
    const runsBefore = bat.box.runs;
    this.considerPitchingChange(fld, true);
    if (this.rules.extraInningsRunner && this.inning > this.rules.innings) {
      // Placed runner: the batter who made the last out of the previous inning.
      const prev = (bat.next + 8) % 9;
      const card = bat.lineup[prev]!;
      const bc = battingCard(card, this.ctx);
      this.bases[1] = { id: card.id, speed: bc.speed, pitcher: fld.pitcher.line, earned: false, card };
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
    // Sacrifice bunt.
    const bb = this.bases;
    if (this.outs < 2 && (bb[0] || bb[1]) && !bb[2] && bat.mgr.bunt > 0) {
      const batter = bat.lineup[bat.next]!;
      const isPitcher = bat.pitcherSlot === bat.next;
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
  }

  private runnerFor(card: PlayerCard, fld: TeamState, earned: boolean): Runner {
    return { id: card.id, speed: battingCard(card, this.ctx).speed, pitcher: fld.pitcher.line, earned, card };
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
    const homeSign = this.top ? -1 : 1;
    const bHand = batter.bats;
    const pHand = ps.card.throws === "L" ? "L" : ps.card.throws === "?" ? "?" : "R";
    const form = this.formOf(batter.id, this.cfg.formBatterSd) - this.formOf(`p:${ps.card.id}`, this.cfg.formPitcherSd) + this.dayForm;
    paProbabilities(bc, pc, this.ctx, { park: this.park, batterHand: bHand, pitcherHand: pHand, homeSign, overStamina: Math.max(0, pl.BF - ps.stamina), form }, this.cfg, this.probs);
    const o = this.rng.pick(this.probs, 1);
    this.advanceBatter(bat);
    line.PA++;
    pl.BF++;
    pl.pitches += PITCHES_PER_OUTCOME[o]! * (this.ctx.pitchScale ?? 1);
    const twoOut = this.outs === 2 ? 1 : 0;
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
    this.score(bat, fld, scored, line, ev !== "DP" && ev !== "ROE" && !ev.startsWith("E"));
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
      // Runners who score on an error are unearned only if the error extended the inning;
      // v0 treats runs on the error play itself as unearned.
      for (const r of scored) r.earned = false;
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
    if (scored.length) this.score(bat, fld, scored, null, false);
    return scored;
  }

  private advanceAll(bat: TeamState, fld: TeamState, ev: string, _earned: boolean): void {
    this.mark();
    const scored = this.moveRunners([0, 1, 1, 1], bat, fld, false, null);
    this.log(bat, fld, "", ev, scored.length, scored);
  }

  private score(bat: TeamState, fld: TeamState, scored: Runner[], batterLine: BatLine | null, rbi: boolean): void {
    if (!scored.length) return;
    // Walk-off: stop counting once the home team leads, except on home runs (all count).
    for (const r of scored) {
      bat.box.runs++;
      this.batLine(bat, r.id).R++;
      r.pitcher.R++;
      if (r.earned) r.pitcher.ER++;
      if (batterLine && rbi) batterLine.RBI++;
      this.trackLeadChange();
      if (this.isWalkoffDone() && batterLine && batterLine.HR === 0) break;
    }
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
    const lead = this.lead(fieldIdx);
    let pull = false;
    if (ps.isStarter) {
      if (line.BF >= ps.hookAt) pull = true;
      if (fld.mgr.pitchLimit && line.pitches >= fld.mgr.pitchLimit) pull = true;
      // Getting hammered early.
      if (line.R >= 6 && line.BF >= 12) pull = true;
      // Late and close: bring the closer at the start of the final inning.
      if (inningStart && fld.mgr.useCloser && this.inning >= this.rules.innings && lead > 0 && lead <= 3 && line.BF >= ps.stamina * 0.75) pull = true;
    } else {
      if (inningStart && line.BF >= ps.hookAt * 0.6) pull = true;
      if (line.BF >= ps.hookAt * 1.35) pull = true;
      if (line.R >= 4) pull = true;
    }
    if (!pull) return;
    const next = this.chooseReliever(fld, lead);
    if (!next) return;
    const nps = this.enterPitcher(fld, next, false, lead);
    fld.pitcher = nps;
    if (fld.pitcherSlot >= 0) fld.lineup[fld.pitcherSlot] = next;
    this.batLine(fld, next.id);
    this.mark();
    this.log(fieldIdx === 0 ? this.teams[1] : this.teams[0], fld, next.id, "SUB:P", 0);
  }

  private chooseReliever(fld: TeamState, lead: number): PlayerCard | null {
    const avail = fld.bullpen.filter((b) => !fld.used.has(b.player.id));
    if (!avail.length) return null;
    const late = this.inning >= this.rules.innings - 1;
    const save = this.inning >= this.rules.innings && lead > 0 && lead <= 3;
    const pickRole = (roles: string[]): PlayerCard | null => {
      const c = avail.filter((b) => roles.includes(b.role));
      if (!c.length) return null;
      const w = c.map((x) => Math.max(1e-6, x.weight));
      return c[this.rng.pick(w)]!.player;
    };
    if (save && fld.mgr.useCloser) {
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

  /** Snapshot of the base-out state before the event being resolved (for play-by-play). */
  private pre = { outs: 0, bases: 0 };

  private mark(): void {
    const b = this.bases;
    this.pre = { outs: this.outs, bases: (b[0] ? 1 : 0) | (b[1] ? 2 : 0) | (b[2] ? 4 : 0) };
  }

  private log(bat: TeamState, fld: TeamState, batterId: string, event: string, runs: number, scored?: Runner[]): void {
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
      ...(scored && scored.length ? { scored: scored.map((r) => r.id) } : {}),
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
