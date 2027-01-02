/**
 * Sim value: what a card is worth in the engine, in a given league
 * environment, measured with the engine's own plate-appearance model.
 *
 * The ETL's Prime Value prices a season in its own era (half of a pitcher's
 * price comes from actual runs allowed, defense and luck included). The sim
 * plays only the true-talent card, through an odds-ratio model with an era
 * blend and DIPS weights, in the league's chosen environment. This module
 * prices each card the way the sim will use it (D-085):
 *
 *   batter: PA outcomes vs a league-average pitcher, turned into runs by what
 *           they add to a lineup of the hitters a league of this size drafts
 *           (BaseRuns fitted to the engine, D-088), x 650 PA, + steals,
 *           + positional adjustment, + replacement;
 *   pitcher: BF outcomes vs a league-average batter, per batter faced x the
 *           workload a 5-man rotation (or a relief role) gives in the sim.
 *
 * Wins = runs / runs-per-win of the environment.
 *
 * Why a drafted lineup (D-088): in a strong lineup on-base events compound.
 * The engine values a walk at 38% of a home run in an average lineup and at
 * 46-48% in star lineups, and drafted leagues score about 6 runs a game, not
 * 4.7. Linear weights from an average lineup left On-Base Machines and
 * Moneyball winning .554 and .533 at equal payroll. The lineup sets only the
 * relative value of hitters: their total is rescaled to what linear weights
 * give the same drafted hitters, because the tournament found the split
 * between hitting and pitching already right, and pricing everyone against a
 * drafted staff (or in a drafted league's runs per win) broke it.
 */
import { DEFAULT_CONFIG, paProbabilities, type BattingCard, type EngineConfig, type LeagueContext, type PitchingCard } from "@prime/engine";
import { hitterAvailability, outsBudget, pitcherAvailability, type UsageRules } from "./usage.js";
import { defRuns, fieldPositions, isPitcher, isStarter } from "./positions.js";
import type { Card, Pos } from "./types.js";

/** Linear weights, runs relative to an average PA (modern scale), K BB HBP 1B 2B 3B HR OUT. */
const LW_MODERN = [-0.29, 0.32, 0.35, 0.47, 0.77, 1.04, 1.4, -0.27];
/**
 * What a steal attempt is worth in the engine (D-170, engine/bench/steal-value.ts):
 * runs a stolen base gains and a caught stealing costs, and the attempts the
 * engine makes per (times on first x sbAtt). Priced at 0.2 / 0.42 before, a
 * base stealer was paid three times what he earned: the Speed style trailed.
 */
const STEAL = { attempts: 0.94, gain: 0.135, cost: 0.43 };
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
/**
 * Outs a start gets in the season sim (D-197: 1,388 rotation seasons in 24
 * drafted leagues, rmse 1.22). The hook counts batters and runs, so a starter
 * who allows few runners goes deeper than his own innings say and a wild one
 * leaves early; short starters are stretched and complete-game men aren't.
 */
export const outsAStart = (startOuts: number, onBase: number, leagueOnBase: number) =>
  Math.min(27, Math.max(3, 5.75 + 0.565 * Math.min(startOuts, 27) - 35 * (onBase - leagueOnBase)));
const RELIEF_OUTS = 140;
/**
 * BaseRuns B-factor coefficients fitted to the engine (D-088). The standard
 * 1.4 TB - .6 H - 3 HR + .1 BB form overrates home runs by about 6% against
 * measured engine run values; -0.8 H and -3.7 HR match the engine in average,
 * star and superstar lineups (4.8 to 9.6 runs a game) within simulation noise.
 */
const BR_H = 0.8, BR_HR = 3.7, BR_BB = 0.1;

export interface SimValueOptions {
  cfg?: EngineConfig;
  /** League runs per team game, for runs-per-win and replacement levels. Default from the context's rates. */
  runsPerGame?: number;
  /** Salary curve for repricing. */
  curve?: [number, number, number];
  /** Clubs in the league: the reference lineup is its best `teams x 9` hitters. 0 = linear weights. Default 12. */
  teams?: number;
  /**
   * The league's playing-time rules (D-094). With a cap, a card is worth only the share
   * of an everyday job (or rotation turn, or relief role) its budget lets it fill, less
   * `shortfall` wins for the rest of the job (no free replacement on a 25-man roster).
   * Without one (cap 0 or unset), every card is priced as a full-timer.
   */
  usage?: UsageRules;
  /** Wins lost per full season of a job a card can't play (default SHORTFALL). */
  shortfall?: { bat: number; starter: number; reliever: number };
  /** Multiplier on a reliever's runs against average (default RELIEF_LEVERAGE, D-159). */
  reliefLeverage?: number;
  /**
   * How starters are priced. 2 (D-197): at the better of two jobs, the rotation
   * or the bullpen, for the outs a start really gets him (`outsAStart`). 1 (the
   * price lists before D-197, and what those leagues keep): in the rotation
   * only, for 85% of his real outs a start, so a good starter with a short
   * season cost the minimum while he could fill a relief job all year.
   */
  priceList?: 1 | 2;
}

/** The environment hitters are priced in. */
export interface RunEnv {
  /** Outcome rates of the reference lineup's average hitter against a league-average pitcher. */
  lineup: Float64Array;
  /** BaseRuns scale, calibrated so an average-vs-average game scores the league's runs per game. */
  k: number;
  /** Rescales lineup runs so the drafted hitters' total equals their linear-weight total. */
  batScale: number;
  /** League runs per game and runs per win. */
  rpg: number;
  rpw: number;
  /** An average hitter against an average pitcher, and the runs an out he brings a lineup he joins. Every card is held against him, so he is worked out once. */
  avg: Float64Array;
  avgRuns: number;
}

export interface SimValue {
  bat?: number;
  pit?: number;
  /** A starter's worth in each job (price list 2). */
  start?: number;
  relief?: number;
  /** Combined, like card war (a pitcher's hitting counts only for two-way cards). */
  war: number;
}

/** Where a pitcher's outcomes are worked out: nobody keeps them. */
const faced = new Float64Array(8);
const MODS = { batterHand: "?" as const, pitcherHand: "?" as const, homeSign: 0, overStamina: 0 };

/** Runs per PA of a rate vector above the context's average, scaled to the context's run level. */
function runsAbove(p: ArrayLike<number>, L: ArrayLike<number>, scale: number): number {
  let r = 0;
  for (let i = 0; i < 8; i++) r += LW_MODERN[i]! * scale * ((p[i] ?? 0) - (L[i] ?? 0));
  return r;
}

/** Rough runs per team game implied by a context's per-PA rates (calibrated near 2019). */
function impliedRunsPerGame(L: ArrayLike<number>): number {
  const onBase = L[1]! + L[2]! + L[3]! + L[4]! + L[5]! + L[6]!;
  const tb = L[3]! + 2 * L[4]! + 3 * L[5]! + 4 * L[6]!;
  return 38 * (0.6 * onBase * tb / Math.max(1 - onBase, 0.3) + 0.03);
}

/** BaseRuns runs per out for an outcome-rate vector (K BB HBP 1B 2B 3B HR OUT). */
export function runsPerOut(r: ArrayLike<number>, k: number): number {
  const bb = r[1]! + r[2]!, s1 = r[3]!, s2 = r[4]!, s3 = r[5]!, hr = r[6]!;
  const h = s1 + s2 + s3 + hr, tb = s1 + 2 * s2 + 3 * s3 + 4 * hr;
  const a = h - hr + bb;
  const b = Math.max((1.4 * tb - BR_H * h - BR_HR * hr + BR_BB * bb) * k, 1e-6);
  const c = Math.max(r[0]! + r[7]!, 0.3);
  return ((a * b) / (b + c) + hr) / c;
}

function calibrateK(L: ArrayLike<number>, target: number): number {
  let lo = 0.2, hi = 5;
  for (let i = 0; i < 50; i++) {
    const k = (lo + hi) / 2;
    if (27 * runsPerOut(L, k) < target) lo = k;
    else hi = k;
  }
  return (lo + hi) / 2;
}

const avgBat = (ctx: LeagueContext): BattingCard => ({ rates: ctx.rates, base: ctx.rates, speed: 0, sbAtt: 0, sbSucc: 0.7 });
const avgPit = (ctx: LeagueContext): PitchingCard => {
  const Lp = ctx.pitRates ?? ctx.rates;
  return { rates: Lp, base: Lp, bfPerOut: ctx.bfPerOut };
};

/** A lineup with a ninth of it replaced by a hitter with outcomes `q`. */
const mixed = new Float64Array(8);
function joined(lineup: ArrayLike<number>, q: ArrayLike<number>): Float64Array {
  for (let i = 0; i < 8; i++) mixed[i] = (8 * lineup[i]! + q[i]!) / 9;
  return mixed;
}
/** Runs a hitter with outcomes `p` adds over an average hitter (`avgRuns` an out) in `lineup`, per 650 PA (before batScale). */
function lineupRuns(p: ArrayLike<number>, avgRuns: number, lineup: ArrayLike<number>, k: number): number {
  const m = joined(lineup, p);
  // The card bats a ninth of the club's PA: 650 PA is this many club games.
  const games = REG_PA / (27 / Math.max(m[0]! + m[7]!, 0.3) / 9);
  return 27 * (runsPerOut(m, k) - avgRuns) * games;
}

/**
 * The environment a league of `teams` clubs drafts hitters into. With teams 0
 * (or no cards) the lineup is league average and batScale 1, which reproduces
 * linear weights closely. `odds`: every bat's outcomes, when the caller has them.
 */
export function runEnv(cards: Card[], ctx: LeagueContext, opts: SimValueOptions = {}, odds?: Float64Array): RunEnv {
  const cfg = opts.cfg ?? DEFAULT_CONFIG;
  const L = ctx.rates;
  const rpg = opts.runsPerGame ?? impliedRunsPerGame(L);
  const rpw = 0.75 * 2 * rpg + 3;
  const aP = avgPit(ctx);
  const pAvg = paProbabilities(avgBat(ctx), aP, ctx, MODS, cfg);
  const k = calibrateK(pAvg, rpg);
  const teams = opts.teams ?? 12;
  const flat: RunEnv = { lineup: Float64Array.from(pAvg), k, batScale: 1, rpg, rpw, avg: pAvg, avgRuns: runsPerOut(joined(pAvg, pAvg), k) };
  if (teams <= 0) return flat;
  const bats = odds ?? batOdds(cards, ctx, cfg), rpo = new Float64Array(cards.length);
  let n = 0;
  for (let i = 0; i < cards.length; i++) if (cards[i]!.bat && cards[i]!.pos !== "P") rpo[n++] = runsPerOut(bats.subarray(8 * i, 8 * i + 8), k);
  if (!n) return flat;
  // The best `teams x 9` of them: everybody at or above the last one in, then in order.
  const cut = rpo.slice(0, n).sort()[Math.max(0, n - teams * 9)]!;
  const hit: { p: Float64Array; rpo: number }[] = [];
  for (let i = 0, j = 0; i < cards.length; i++) if (cards[i]!.bat && cards[i]!.pos !== "P") { const r = rpo[j++]!; if (!(r < cut)) hit.push({ p: bats.subarray(8 * i, 8 * i + 8), rpo: r }); }
  hit.sort((a, b) => b.rpo - a.rpo).splice(teams * 9);
  const lineup = new Float64Array(8);
  for (const h of hit) for (let i = 0; i < 8; i++) lineup[i]! += h.p[i]! / hit.length;
  const scale = rpg / 4.8, avgRuns = runsPerOut(joined(lineup, pAvg), k);
  let linear = 0, inLineup = 0;
  for (const h of hit) {
    linear += runsAbove(h.p, L, scale) * REG_PA;
    inLineup += lineupRuns(h.p, avgRuns, lineup, k);
  }
  return { lineup, k, batScale: inLineup > 0 ? linear / inLineup : 1, rpg, rpw, avg: pAvg, avgRuns };
}

/** Every bat's outcomes against an average pitcher, eight numbers a card (D-211). */
function batOdds(cards: Card[], ctx: LeagueContext, cfg: EngineConfig): Float64Array {
  const out = new Float64Array(8 * cards.length), aP = avgPit(ctx);
  for (let i = 0; i < cards.length; i++) { const b = cards[i]!.bat; if (b) paProbabilities(b, aP, ctx, MODS, cfg, out.subarray(8 * i, 8 * i + 8)); }
  return out;
}

/**
 * A card's sim value. Pass `env` (from runEnv) to price hitters in a drafted
 * lineup; without it they are priced with linear weights. `odds`: his outcomes
 * against an average pitcher, when the caller has them.
 */
export function simValue(c: Card, ctx: LeagueContext, opts: SimValueOptions = {}, env?: RunEnv, odds?: Float64Array): SimValue {
  const cfg = opts.cfg ?? DEFAULT_CONFIG;
  const L = ctx.rates;
  const rpg = env?.rpg ?? opts.runsPerGame ?? impliedRunsPerGame(L);
  const scale = rpg / 4.8;
  const rpw = env?.rpw ?? 0.75 * 2 * rpg + 3;
  const out: SimValue = { war: 0 };
  // A starter's worth as a full-time reliever, when both jobs are priced.
  let inRelief: number | undefined;
  /** Outs a start gets him, for his price and his playing time (price list 2). */
  let perStart = 0;

  if (c.bat) {
    const p = odds ?? paProbabilities(c.bat, avgPit(ctx), ctx, MODS, cfg);
    const runs = env ? lineupRuns(p, env.avgRuns, env.lineup, env.k) * env.batScale : runsAbove(p, L, scale) * REG_PA;
    const timesOnFirst = REG_PA * (p[1]! + p[2]! + p[3]!);
    const steals = timesOnFirst * (c.bat.sbAtt ?? 0) * STEAL.attempts * (STEAL.gain * c.bat.sbSucc - STEAL.cost * (1 - c.bat.sbSucc)) * scale;
    // Measured in the engine (D-101, engine/bench/speed-value.ts): 1.9-2.2 runs per unit of speed per 650 PA.
    const running = 2.0 * (c.bat.speed ?? 0) * scale;
    // The engine plays defense (D-105): fielding runs at the positions he played, per 162 games. A man with no grades fields like an average one.
    const can = c.def ? fieldPositions(c) : undefined;
    let spot = 0, saves = 0;
    for (const [k, v] of positionShare(c)) { spot += (POS_RUNS[k] ?? 0) * v; if (can && k !== "DH") saves += (defRuns(c, k, can) ?? 0) * v; }
    const pos = spot * scale, glove = saves * (162 / 150) * scale;
    const repl = 20 * (REG_PA / 600) * scale;
    out.bat = (runs + steals + running + pos + glove + repl) / rpw;
  }
  // A hitter who mopped up a game never pitches here, so his arm is worth nothing (D-199).
  const starter = isStarter(c);
  if (c.pit && isPitcher(c)) {
    const p = paProbabilities(avgBat(ctx), c.pit, ctx, MODS, cfg, faced);
    const perBF = -runsAbove(p, L, scale);
    if (opts.priceList === 2) { const avg = env?.avg ?? paProbabilities(avgBat(ctx), avgPit(ctx), ctx, MODS, cfg); perStart = outsAStart(c.pit.startOuts ?? ctx.startOuts, 1 - p[0]! - p[7]!, 1 - avg[0]! - avg[7]!); }
    const outsPerStart = perStart || START_OUTS_USED * Math.min(c.pit.startOuts ?? ctx.startOuts, 27);
    const worth = (starting: boolean) => {
      const outs = starting ? (162 / ROTATION) * outsPerStart : RELIEF_OUTS;
      // BF per out in the target environment, moved by how the card allows runners.
      const bf = outs / Math.max(p[0]! + p[7]!, 0.4);
      // Replacement: a .380 team's staff for starters, .470 for relievers (as in the value metric).
      const repl = (starting ? 0.277 : 0.062) * rpg * 0.92 * (outs / 27);
      // Relievers (D-159): the daily manager gives the better arms more outs and the
      // late, close innings, so a reliever's runs against average are worth more
      // wins than the same runs spread over a starter's innings.
      return (perBF * bf * (starting ? 1 : opts.reliefLeverage ?? RELIEF_LEVERAGE) + repl) / rpw;
    };
    out.pit = worth(starter);
    if (opts.priceList === 2 && starter) inRelief = worth(false);
  }
  const byTrade = c.pos === "P";
  // A hitter's few innings count toward his value as they always have; only a
  // pitcher (or a two-way card) is charged for the starts he can't make.
  let pitForWar = out.pit;
  if (opts.usage && opts.usage.cap > 0) {
    // Playing time (D-094): a card is worth its share of a full job, and the
    // rest of that job is not free. A 25-man roster has no replacement player
    // waiting, so the missing time goes to a bench card or tired arm playing
    // past his own budget: SHORTFALL wins per full season of a job.
    const season = opts.usage.games / 162;
    const short = opts.shortfall ?? SHORTFALL;
    if (out.bat !== undefined) {
      const a = hitterAvailability(c, opts.usage);
      out.bat = out.bat * a - (1 - a) * short.bat * season;
    }
    if (out.pit !== undefined) {
      const a = starter && perStart ? Math.min(1, outsBudget(c, opts.usage) / ((opts.usage.games / (opts.usage.rotation ?? ROTATION)) * perStart)) : pitcherAvailability(c, opts.usage, starter);
      pitForWar = out.pit * a;
      out.pit = pitForWar - (1 - a) * (starter ? short.starter : short.reliever) * season;
      if (inRelief !== undefined) { const r = pitcherAvailability(c, opts.usage, false); inRelief = inRelief * r - (1 - r) * short.reliever * season; }
      if (byTrade || c.twoWay) pitForWar = out.pit;
    }
  }
  if (inRelief !== undefined && out.pit !== undefined) {
    out.start = out.pit; out.relief = inRelief;
    if (inRelief > out.pit) { out.pit = inRelief; if (byTrade || c.twoWay) pitForWar = inRelief; }
  }
  // A card is priced at its best use (D-097): his bat, his arm, or both. Adding
  // a weak bat to a strong arm made 1870s pitchers listed in the outfield
  // (Golden 1878, Moffet 1884) cheap aces that every auto-filled club took.
  if (byTrade && !c.twoWay) out.war = pitForWar ?? 0;
  else {
    const both = (out.bat ?? 0) + (pitForWar ?? 0);
    out.war = Math.max(both, out.bat ?? -Infinity, out.pit ?? -Infinity);
  }
  return out;
}

/**
 * A reliever's runs against average, in wins, are worth this many times a
 * starter's (D-159, `packages/season/bench/price-audit.ts`): in the season sim
 * the best third of relievers pitch about 1.65 times the 140 outs priced, at
 * leverage 1.2, and at 1.0 relievers bought 1.74 wins of WPA per priced win
 * against 0.69 for starters (0.93 at 2.0).
 */
export const RELIEF_LEVERAGE = 2;

/**
 * Wins a club loses over a full season of a job its card can't play (D-094):
 * the time goes to a bench bat or a tired arm past his own budget. Set by
 * `packages/season/bench/style-check.ts` (6 seeded seasons x 12 auto-filled
 * clubs per setting): against 1/1/0.7 it cut past-budget plays from 0.40 to
 * 0.31 per team-game and the spread of wins by style from 6.3 to 5.3.
 */
export const SHORTFALL = { bat: 2, starter: 3, reliever: 1.5 };

/** Where he played, as shares of his games in the field. */
function positionShare(c: Card): [Pos, number][] {
  const out: [Pos, number][] = [];
  let tot = 0;
  for (const k in c.posG) if (k !== "P") { const g = c.posG[k as Pos]!; out.push([k as Pos, g]); tot += g; }
  if (!tot) return [[c.pos === "P" ? "DH" : c.pos, 1]];
  for (const x of out) x[1] /= tot;
  return out;
}

/** A salary curve $M = a + b W + c W^2 (default the value model's v0). */
export const salaryFromWins = (w: number, [a, b, c]: [number, number, number] = [0.5, 3, 0.3]) =>
  Math.round((a + b * Math.max(w, 0) + c * Math.max(w, 0) ** 2) * 100) / 100;

/**
 * Re-price a pool for a league: war, batWar, pitWar and salary from sim value,
 * with hitters priced in the lineup a league of `teams` clubs drafts.
 * Returns new card objects and leaves the input untouched, unless the cards are
 * the caller's own copies (`inPlace`): then the prices are written on them.
 */
export function repriceForSim(cards: Card[], ctx: LeagueContext, opts: SimValueOptions = {}, inPlace = false): Card[] {
  const odds = batOdds(cards, ctx, opts.cfg ?? DEFAULT_CONFIG), env = runEnv(cards, ctx, opts, odds);
  return cards.map((c, i) => {
    const v = simValue(c, ctx, opts, env, c.bat ? odds.subarray(8 * i, 8 * i + 8) : undefined);
    const out = inPlace ? c : { ...c };
    out.war = Math.round(v.war * 1000) / 1000;
    out.batWar = v.bat; out.pitWar = v.pit;
    if (v.start !== undefined) { out.startWar = v.start; out.reliefWar = v.relief; }
    out.salary = salaryFromWins(out.war, opts.curve);
    return out;
  });
}
