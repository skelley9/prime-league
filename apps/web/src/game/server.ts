/**
 * The league clock without a device (D-189). A scheduled league plays its
 * game days at its sim times; a member's device catches up when it opens the
 * league (Season.tsx, D-118), and the clock server (scripts/run-clock.ts, a
 * scheduled GitHub Actions job) plays the same days when nobody does. Both play
 * the same seeded days, so whoever gets there first, the league comes out the same.
 */
import type { Pool } from "@prime/draft";
import type { GameData } from "../data/load.js";
import { due } from "./clock.js";
import { simPostDay, simulate, type StoredGame } from "./league.js";
import type { LeagueSave } from "./model.js";
import { settle } from "./moves.js";

export interface Played { save: LeagueSave; games: StoredGame[]; days: number }

/**
 * Play every sim time that has passed and not been played: a week at a time in
 * the season, a day at a time in the playoffs. Moves waiting on the league are
 * carried out first, as a member's device does when it opens the league.
 */
export function playDue(save0: LeagueSave, pool: Pool, data: GameData, now = Date.now()): Played {
  const n = due(save0, now);
  if (!n) return { save: save0, games: [], days: 0 };
  let cur = settle(save0, pool);
  let left = n;
  const games: StoredGame[] = [];
  while (left > 0 && (cur.phase === "season" || cur.phase === "post")) {
    const inSeason = cur.phase === "season";
    const step = inSeason ? Math.min(7, left) : 1;
    const r = inSeason ? simulate(cur, pool, data, step) : simPostDay(cur, pool, data);
    cur = r.save;
    games.push(...r.games);
    left -= step;
  }
  cur = { ...cur, clock: cur.clock ? { ...cur.clock, done: cur.clock.done + n } : cur.clock, updated: now };
  return { save: cur, games, days: n };
}
