/**
 * Sim value: what a card is worth in the engine, in a given league
 * environment, measured with the engine's own plate-appearance model.
 *
 * The ETL's Prime Value prices a season in its own era (half of a pitcher's
 * price comes from actual runs allowed, defense and luck included). The sim
 * plays only the true-talent card, through an odds-ratio model with an era
 * blend and DIPS weights, in the league's chosen environment. The style
 * tournament showed the two disagree (club card wins explained 1% of sim
 * record). This module prices each card the way the sim will use it:
 *
 *   batter: PA outcomes vs a league-average pitcher -> linear-weight runs per
 *           PA x 650 PA, + steals, + positional adjustment, + replacement;
 *   pitcher: BF outcomes vs a league-average batter, per batter faced x the
 *           workload a 5-man rotation (or a relief role) gives in the sim.
 *
 * Wins = runs / runs-per-win of the environment. See D-085.
 */
import { DEFAULT_CONFIG, paProbabilities, type EngineConfig, type LeagueContext } from "@prime/engine";
import type { Card, Pos } from "./types.js";

/** Linear weights, runs relative to an average PA (modern scale), K BB HBP 1B 2B 3B HR OUT. */
const LW_MODERN = [-0.29, 0.32, 0.35, 0.47, 0.77, 1.04, 1.4, -0.27];
const POS_RUNS: Record<string, number> = { C: 12.5, SS: 7.5, "2B": 2.5, "3B": 2.5, CF: 2.5, LF: -7.5, RF: -7.5, "1B": -12.5, DH: -17.5 };
const REG_PA = 650;
const ROTATION = 5;
/**
 * Usage measured in the engine (1,000 games, D-085): starters average about
 * 85% of their card's outs per start (hooks, early pulls, the closer in save
 * spots), and an 8-man bullpen covers about 5-11 outs a game depending on the
 * rotation, i.e. roughly 140 outs per reliever per 162 games.
 */
const START_OUTS_USED = 0.85;
const RELIEF_OUTS = 140;

export interface SimValueOptions {
  cfg?: EngineConfig;
  /** League runs per team game, for runs-per-win and replacement levels. Default from the context's rates. */
  runsPerGame?: number;
  /** Salary curve for repricing. */
  curve?: [number, number, number];
}

export interface SimValue {
  bat?: number;
  pit?: number;
  /** Combined, like card war (a pitcher's hitting counts only for two-way cards). */
  war: number;
}

/** Runs per PA of a rate vector above the context's average, scaled to the context's run level. */
function runsAbove(p: ArrayLike<number>, L: ArrayLike<number>, scale: number): number {
  let r = 0;
  for (let i = 0; i < 8; i++) r += LW_MODERN[i]! * scale * ((p[i] ?? 0) - (L[i] ?? 0));
  return r;
}

/** Rough runs per team game implied by a context's per-PA rates (BaseRuns-free shortcut, calibrated near 2019). */
function impliedRunsPerGame(L: ArrayLike<number>): number {
  const onBase = L[1]! + L[2]! + L[3]! + L[4]! + L[5]! + L[6]!;
  const tb = L[3]! + 2 * L[4]! + 3 * L[5]! + 4 * L[6]!;
  // ~38 PA per team game; runs ~ 0.92 * (OBP x SLG-ish) scaled.
  return 38 * (0.6 * onBase * tb / Math.max(1 - onBase, 0.3) + 0.03);
}

export function simValue(c: Card, ctx: LeagueContext, opts: SimValueOptions = {}): SimValue {
  const cfg = opts.cfg ?? DEFAULT_CONFIG;
  const L = ctx.rates, Lp = ctx.pitRates ?? ctx.rates;
  const rpg = opts.runsPerGame ?? impliedRunsPerGame(L);
  const scale = rpg / 4.8;
  const rpw = 0.75 * 2 * rpg + 3;
  const mods = { batterHand: "?" as const, pitcherHand: "?" as const, homeSign: 0, overStamina: 0 };
  const out: SimValue = { war: 0 };

  if (c.bat) {
    const p = paProbabilities(c.bat, { rates: Lp, base: Lp, bfPerOut: ctx.bfPerOut }, ctx, mods, cfg);
    const perPA = runsAbove(p, L, scale);
    const timesOnFirst = REG_PA * (p[1]! + p[2]! + p[3]!);
    const steals = timesOnFirst * (c.bat.sbAtt ?? 0) * (0.2 * c.bat.sbSucc - 0.42 * (1 - c.bat.sbSucc)) * scale;
    const running = 1.5 * (c.bat.speed ?? 0) * scale;
    const posShare = positionShare(c);
    const pos = Object.entries(posShare).reduce((s, [k, v]) => s + (POS_RUNS[k] ?? 0) * v, 0) * scale;
    const repl = 20 * (REG_PA / 600) * scale;
    out.bat = (perPA * REG_PA + steals + running + pos + repl) / rpw;
  }
  if (c.pit) {
    const p = paProbabilities({ rates: L, base: L, speed: 0, sbAtt: 0, sbSucc: 0.7 }, c.pit, ctx, mods, cfg);
    const perBF = -runsAbove(p, L, scale);
    const starter = (c.pline?.gs ?? 0) >= 8 || ((c.pline?.g ?? 0) > 0 && (c.pline?.gs ?? 0) / c.pline!.g! >= 0.5);
    const outsPerStart = START_OUTS_USED * Math.min(c.pit.startOuts ?? ctx.startOuts, 27);
    const outs = starter ? (162 / ROTATION) * outsPerStart : RELIEF_OUTS;
    // BF per out in the target environment, moved by how the card allows runners.
    const bfPerOut = 1 / Math.max(p[0]! + p[7]!, 0.4);
    const bf = outs * bfPerOut;
    // Replacement: a .380 team's staff for starters, .470 for relievers (as in the value metric).
    const ra9 = rpg * 0.92;
    const repl = (starter ? 0.277 : 0.062) * ra9 * (outs / 27);
    out.pit = (perBF * bf + repl) / rpw;
  }
  const isPitcher = c.pos === "P";
  out.war = (isPitcher && !c.twoWay ? 0 : out.bat ?? 0) + (out.pit ?? 0);
  return out;
}

function positionShare(c: Card): Partial<Record<Pos, number>> {
  const field = Object.entries(c.posG).filter(([k]) => k !== "P") as [Pos, number][];
  const tot = field.reduce((s, [, g]) => s + g, 0);
  if (!tot) return { [c.pos === "P" ? "DH" : c.pos]: 1 };
  return Object.fromEntries(field.map(([k, g]) => [k, g / tot]));
}

/** A salary curve $M = a + b W + c W^2 (default the value model's v0). */
export const salaryFromWins = (w: number, [a, b, c]: [number, number, number] = [0.5, 3, 0.3]) =>
  Math.round((a + b * Math.max(w, 0) + c * Math.max(w, 0) ** 2) * 100) / 100;

/**
 * Re-price a pool for a league environment: war, batWar, pitWar and salary
 * from sim value. Returns new card objects; the input is untouched.
 */
export function repriceForSim(cards: Card[], ctx: LeagueContext, opts: SimValueOptions = {}): Card[] {
  return cards.map((c) => {
    const v = simValue(c, ctx, opts);
    const war = Math.round(v.war * 1000) / 1000;
    return { ...c, war, batWar: v.bat, pitWar: v.pit, salary: salaryFromWins(war, opts.curve) };
  });
}
