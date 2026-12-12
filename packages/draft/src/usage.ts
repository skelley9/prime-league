/**
 * Playing time (D-094): how much a card may play in a season, and what share of
 * an everyday job that is.
 *
 * A card's real workload is scaled to a 162-game pace (its season may have had
 * 60 or 154 games), capped at 750 PA and 260 innings like the value metric
 * (D-042, D-048), then scaled to the league's schedule and multiplied by the
 * league's playing-time cap (1.1 = 10% over the real season). A cap of 0 turns
 * budgets off: any card can play every day, as in a pure ratings game.
 *
 * This is what makes small and huge samples fair in a usage league: a 30-PA hot
 * streak is a true-talent card (regularized, D-049) that can start about seven
 * games; a 700-PA season plays every day. Pricing uses the same numbers
 * (`availability`), so a card is never priced for playing time it cannot get.
 */
import type { Card } from "./types.js";

export interface UsageRules {
  /** Share of the real season a card may play; 0 = no limit. */
  cap: number;
  /** League schedule length. */
  games: number;
  /** Starting rotation size (for a starter's expected workload). */
  rotation?: number;
}

export const MAX_PA_162 = 750;
export const MAX_OUTS_162 = 780;
/** Plate appearances an everyday player gets per team game. */
export const PA_PER_GAME = 4.25;
/** Share of a card's average start a starter actually pitches in this engine (D-085). */
const START_USE = 0.85;
/** Relief outs per 162 games for a regular reliever (D-085). */
const RELIEF_OUTS_162 = 140;

/** Ratio from the card's real schedule to a 162-game one. */
const scaleMemo = new WeakMap<Card, number>();
export function scheduleScale(c: Card): number {
  let x = scaleMemo.get(c);
  if (x === undefined) {
    const real = c.stints.reduce((s, [, , g]) => s + g, 0);
    x = !c.g162 || real <= 0 ? 1 : Math.min(Math.max(c.g162 / real, 0.8), 3);
    scaleMemo.set(c, x);
  }
  return x;
}

/** Real plate appearances at a 162-game pace, capped at 750. */
export function pacePa(c: Card): number {
  return Math.min((c.pa ?? 0) * scheduleScale(c), MAX_PA_162);
}

/** Real outs pitched at a 162-game pace, capped at 780 (260 innings). */
export function paceOuts(c: Card): number {
  return Math.min(Math.round((c.ip ?? 0) * 3) * scheduleScale(c), MAX_OUTS_162);
}

/** Plate appearances the card may take this season (Infinity when uncapped). */
export function paBudget(c: Card, r: UsageRules): number {
  if (r.cap <= 0) return Infinity;
  return r.cap * pacePa(c) * (r.games / 162);
}

/** Outs the card may pitch this season (Infinity when uncapped). */
export function outsBudget(c: Card, r: UsageRules): number {
  if (r.cap <= 0) return Infinity;
  return r.cap * paceOuts(c) * (r.games / 162);
}

/** Share of an everyday lineup job the card can fill (1 when uncapped). */
export function hitterAvailability(c: Card, r: UsageRules): number {
  const b = paBudget(c, r);
  return Number.isFinite(b) ? Math.min(1, b / (r.games * PA_PER_GAME)) : 1;
}

/** Share of a rotation spot (starters) or a regular relief role the card can fill. */
export function pitcherAvailability(c: Card, r: UsageRules, asStarter: boolean): number {
  const b = outsBudget(c, r);
  if (!Number.isFinite(b)) return 1;
  const need = asStarter
    ? (r.games / (r.rotation ?? 5)) * (c.pit?.startOuts ?? 15) * START_USE
    : RELIEF_OUTS_162 * (r.games / 162);
  return need > 0 ? Math.min(1, b / need) : 1;
}
