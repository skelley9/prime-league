/**
 * Injuries (D-113), off unless the league turns them on (rules.injuries).
 *
 * After each game every player who appeared may get hurt. The rates are a
 * game design choice, not a fit to real injured-list data: a club here has 26
 * players and no farm system, so the target is about 8 to 10 injuries per club
 * per season, most of them a week or two and a few for a month or more.
 * Measured (bench, 48 club-seasons): 9.2 injuries per club (5.0 of them
 * pitchers), a median of 11 game days out, 1.5 of 25 days or more, 0.3 out
 * for the season, 158 player-days lost, league scoring unchanged. Workload
 * matters: a starter's risk grows with his pitch count (sharply past 110), a
 * pitcher on short rest and an everyday player who never rests are more
 * likely to get hurt. `packages/season/bench/injuries.ts` measures the result.
 *
 * Everything is seeded by the day and game, so a season replays the same.
 */
import { Rng } from "@prime/engine";

export interface Injury {
  /** Game day it happened. */
  day: number;
  /** First game day he can play again. */
  until: number;
  what: string;
}

/** Chance per appearance. Exported so the bench and the help text quote the same numbers. */
export const INJURY_RATES = {
  /** A position player who starts. */
  hitterStart: 0.003,
  /** Off the bench (pinch hitter, runner, late defense). */
  hitterSub: 0.0008,
  /** Every pitcher who pitches, plus per pitch thrown and per pitch past 110. */
  pitcherBase: 0.0042,
  perPitch: 0.00006,
  perPitchPast110: 0.0006,
  /** Times the rate on short rest (a starter with less than four days) or a worn everyday player. */
  overworked: 1.5,
};

const HITTER = ["hamstring strain", "sprained ankle", "bruised hand", "back spasms", "oblique strain", "sprained wrist", "knee sprain", "groin strain", "sore shoulder", "concussion"];
const PITCHER = ["shoulder inflammation", "elbow soreness", "blister", "forearm strain", "oblique strain", "back tightness", "rotator cuff strain", "sore elbow"];
const LONG_H = ["torn hamstring", "broken hand", "torn knee ligament"];
const LONG_P = ["torn elbow ligament", "torn labrum", "stress fracture"];

/** Game days out: mostly a week or two; one in eight a month or more; one in fifty the rest of the season. */
export function injuryLength(rng: Rng): { days: number; long: boolean } {
  const r = rng.next();
  if (r < 0.02) return { days: 400, long: true };
  if (r < 0.14) return { days: 25 + Math.floor(rng.next() * 50), long: true };
  if (r < 0.55) return { days: 10 + Math.floor(rng.next() * 12), long: false };
  return { days: 3 + Math.floor(rng.next() * 7), long: false };
}

export function rollInjury(rng: Rng, p: number, pitcher: boolean, day: number): Injury | null {
  if (rng.next() >= p) return null;
  const { days, long } = injuryLength(rng);
  const list = pitcher ? (long ? LONG_P : PITCHER) : long ? LONG_H : HITTER;
  return { day, until: day + 1 + days, what: list[Math.floor(rng.next() * list.length)]! };
}

/** "out about 2 weeks", "out for the season", "day to day". */
export function injuryWords(inj: Injury, lastDay?: number): string {
  const d = inj.until - inj.day - 1;
  if (d >= 300 || (lastDay !== undefined && inj.until > lastDay)) return "out for the season";
  if (d <= 4) return "day to day";
  if (d < 12) return "out about a week";
  if (d < 25) return `out about ${Math.round(d / 7)} weeks`;
  return `out about ${Math.max(1, Math.round(d / 30))} month${Math.round(d / 30) > 1 ? "s" : ""}`;
}
