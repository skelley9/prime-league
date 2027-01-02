/**
 * The made-up skippers who run the CPU clubs (D-205). "CPU · Bat control, Manager of
 * the Year" reads like a settings page; "Ned Halloran of the Signal Hill Signalmen"
 * reads like baseball.
 *
 * A name comes from the league's seed and the club, so it is the same on every
 * device and takes no room in the save, and it is never that of a real player in the
 * league's pool. A CPU club that had the league's worst season, or lost more than
 * three games in five, hires somebody new for the next one. A real club has the man
 * who really ran it (D-208), until a season like that costs him the job too; one whose
 * manager nobody wrote down has none.
 */
import { makeName, type Pool } from "@prime/draft";
import { Rng } from "@prime/engine";
import type { SeasonRecord } from "./history.js";
import type { ClubSave, LeagueSave } from "./model.js";

type League = Pick<LeagueSave, "seed" | "seasonNo" | "history">;
type Club = Pick<ClubSave, "id" | "human" | "real">;

const real = new WeakMap<Pool, Set<string>>();
function realNames(pool: Pool): Set<string> {
  let s = real.get(pool);
  // Generated players come and go with the seasons: only real ones count, or a skipper could change names in the winter.
  if (!s) real.set(pool, (s = new Set(pool.cards.filter((c) => !c.dyn?.gen).map((c) => c.name.toLowerCase()))));
  return s;
}

/** Whether a season cost a club's CPU skipper the job. */
export function letGo(rec: SeasonRecord, club: string): boolean {
  const pct = (x: { w: number; l: number }) => x.w / Math.max(1, x.w + x.l);
  const me = rec.standings.find((x) => x.club === club);
  if (!me || me.human || me.w + me.l === 0) return false;
  return pct(me) < 0.4 || rec.standings.every((x) => x === me || pct(x) > pct(me));
}

/** The skipper of a CPU club in a season of the league (this one by default), or null for a person's club and a real one without a known manager. */
export function skipperOf(save: League, club: Club, pool: Pool, season = save.seasonNo ?? 1): string | null {
  if (club.human || (club.real && !club.real.mgr)) return null;
  const before = (save.history ?? []).filter((r) => r.n < season && letGo(r, club.id)).length;
  if (club.real && !before) return club.real.mgr!;
  return makeName(new Rng(`${save.seed.split("#")[0]}:skipper:${club.id}:${before}`), realNames(pool), new Set());
}

/** Who runs a club, for a sentence: a person by name, a CPU club's skipper marked as such. */
export function runBy(save: League, club: ClubSave, pool: Pool): string {
  const s = skipperOf(save, club, pool);
  return s ? `${s} (CPU)` : club.manager;
}

/** The same for a page's header, with how the club is built: "Ned Halloran · CPU · Bat control". */
export function runLine(save: League, club: ClubSave, pool: Pool | null | undefined): string {
  const s = pool ? skipperOf(save, club, pool) : null;
  return s ? `${s} · ${club.manager}` : club.manager;
}
