/**
 * Plate-appearance outcome model: weighted multinomial odds ratio.
 *
 *   w_i = L_i * (B_i)^(beta_b,i) * (P_i)^(beta_p,i) * park_i * exp(platoon_i + home_i + fatigue_i)
 *   p_i = w_i / sum_j w_j
 *
 * where L is the target league context, B_i and P_i are the batter's and
 * pitcher's talent ratios for outcome i, and the betas say how much each side
 * controls that outcome. With all betas = 1 this is the classic multinomial
 * odds-ratio (log5) method. Defaults follow DIPS: pitchers fully own K, BB,
 * HBP and HR but only partly own hits on balls in play. See docs/ENGINE.md.
 *
 * Era blend: the batter ratio mixes the era-adjusted ratio (rate vs the
 * player's own league) and the raw ratio (rate vs the target league):
 *   B_i = (rate_i / base_i)^w * (rate_i / L_i)^(1 - w)
 * w = 1 is fully era-adjusted; w = 0 plays the raw stat line.
 */
import { N_OUTCOMES, type Rates } from "./outcomes.js";
import type { BattingCard, EngineConfig, Hand, LeagueContext, PitchingCard } from "./types.js";

//                                   K     BB    HBP   1B    2B    3B    HR    OUT
export const DEFAULT_CONFIG: EngineConfig = {
  eraWeight: 0.8,
  batterWeights: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  pitcherWeights: [1.0, 1.0, 1.0, 0.7, 0.7, 0.5, 1.0, 1.0],
  platoon: [-0.1, 0.12, 0.0, 0.04, 0.06, 0.06, 0.15, 0.0],
  home: [-0.015, 0.03, 0.0, 0.01, 0.015, 0.02, 0.02, 0.0],
  fatiguePerBF: 0.012,
  formPitcherSd: 0.07,
  formBatterSd: 0.03,
  formDaySd: 0.02,
  defense: 1,
  ratioMin: 0.05,
  ratioMax: 20,
};

/** Share of PA with the platoon advantage that a card's stats already reflect. */
const TYPICAL_ADV_SHARE = { L: 0.72, R: 0.28 } as const;
/** Platoon magnitude by batter hand (left-handed batters have larger splits). */
const PLATOON_SCALE = { L: 1.0, R: 0.75 } as const;

function ratio(rate: number, base: number, min: number, max: number): number {
  if (!(base > 0)) return 1;
  const r = rate / base;
  return r < min ? min : r > max ? max : r;
}

/** x to the power w. Nothing to work out for a 1 on either side, and an average batter or pitcher is all ones. */
const power = (x: number, w: number) => (x === 1 || w === 1 ? x : Math.pow(x, w));

export interface PaModifiers {
  park?: Rates | null;
  batterHand: Hand;
  pitcherHand: Hand;
  /** +1 home batter, -1 road batter, 0 neutral. */
  homeSign: number;
  /** Batters faced beyond the pitcher's stamina (0 if fresh). */
  overStamina: number;
  /** Net form shift favoring the batter (log scale): batter form - pitcher form + day. */
  form?: number;
}

/**
 * Probabilities of each outcome for one batter-pitcher matchup.
 * Writes into `out` (length N_OUTCOMES) and returns it.
 */
export function paProbabilities(
  bat: BattingCard,
  pit: PitchingCard,
  ctx: LeagueContext,
  mods: PaModifiers,
  cfg: EngineConfig,
  out: Float64Array = new Float64Array(N_OUTCOMES),
): Float64Array {
  const L = ctx.rates;
  const Lp = ctx.pitRates ?? L;
  const w = cfg.eraWeight;
  const { ratioMin: lo, ratioMax: hi } = cfg;

  // Platoon: advantage when hands differ; switch hitters always have it.
  // An unrecorded hand on either side gets no adjustment.
  let platoonSign = 0;
  if (mods.batterHand !== "B" && mods.batterHand !== "?" && mods.pitcherHand !== "?") {
    const adv = mods.batterHand !== mods.pitcherHand ? 1 : 0;
    const hand = mods.batterHand;
    platoonSign = (adv - TYPICAL_ADV_SHARE[hand]) * PLATOON_SCALE[hand];
  }
  // Fatigue and form both move non-out outcomes up and strikeouts down (batter-favoring when positive).
  const fatigue = (mods.overStamina > 0 ? mods.overStamina * cfg.fatiguePerBF : 0) + (mods.form ?? 0);
  const half = 0.5 * mods.homeSign;

  let sum = 0;
  for (let i = 0; i < N_OUTCOMES; i++) {
    const li = L[i]!;
    if (!(li > 0)) {
      out[i] = 0;
      continue;
    }
    const br = bat.rates[i]!;
    const bAdj = ratio(br, bat.base[i]!, lo, hi);
    const bRaw = ratio(br, li, lo, hi);
    const B = w === 1 ? bAdj : w === 0 ? bRaw : power(bAdj, w) * power(bRaw, 1 - w);
    const pr = pit.rates[i]!;
    const pAdj = ratio(pr, pit.base[i]!, lo, hi);
    const pRaw = ratio(pr, Lp[i]!, lo, hi);
    const P = w === 1 ? pAdj : w === 0 ? pRaw : power(pAdj, w) * power(pRaw, 1 - w);

    let wi = li * power(B, cfg.batterWeights[i]!) * power(P, cfg.pitcherWeights[i]!);
    if (mods.park) wi *= mods.park[i]!;
    if (ctx.calib) wi *= ctx.calib[i]!;
    let logAdj = platoonSign * cfg.platoon[i]! + half * cfg.home[i]!;
    // Fatigue helps the batter on everything but outs and strikeouts.
    if (fatigue !== 0) logAdj += i === 0 ? -fatigue : i === 7 ? 0 : fatigue;
    if (logAdj !== 0) wi *= Math.exp(logAdj);
    out[i] = wi;
    sum += wi;
  }
  for (let i = 0; i < N_OUTCOMES; i++) out[i] = out[i]! / sum;
  return out;
}

export function mergeConfig(partial?: Partial<EngineConfig>): EngineConfig {
  return partial ? { ...DEFAULT_CONFIG, ...partial } : DEFAULT_CONFIG;
}
