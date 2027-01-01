/**
 * The pennant race worked out (D-205): who has already won a division or a
 * playoff spot, who can't get one any more, and the leader's magic number. Every
 * answer holds whatever the rest of the season brings: clubs that could still
 * finish level are never settled, since a tie goes to the league's tiebreaker.
 */
import { table, type SeasonState } from "@prime/season";
import { divOf, theDiv } from "./rivals.js";
import type { LeagueSave } from "./model.js";

/** "won": first in the division (or the league, without divisions). "in": sure of a playoff spot. "out": no way left to get one. */
export type Fate = "won" | "in" | "out";

/** Games each club still has to play. */
export function gamesLeft(st: SeasonState): Map<string, number> {
  const out = new Map<string, number>(st.clubs.map((id) => [id, 0]));
  for (let k = st.next; k < st.schedule.length; k++) for (const i of [st.schedule[k]!.home, st.schedule[k]!.away]) out.set(st.clubs[i]!, (out.get(st.clubs[i]!) ?? 0) + 1);
  return out;
}

/** Divisions count toward the playoffs; with no playoffs the best record wins the pennant, divisions or not. */
const divisions = (save: LeagueSave) => (save.settings.playoffs.teams > 1 ? save.settings.basics.divisions : 0);

/** The races there are to win, each with its name in a sentence and its clubs. */
export function racesOf(save: LeagueSave): { name: string; clubs: string[] }[] {
  const d = divisions(save);
  if (d <= 0) return [{ name: save.settings.playoffs.teams > 1 ? "first place" : "the pennant", clubs: save.clubs.map((c) => c.id) }];
  return Array.from({ length: d }, (_, k) => ({ name: theDiv(save, k), clubs: save.clubs.filter((_c, i) => divOf(save, i) === k).map((c) => c.id) }));
}

/** What is settled, by club id. Clubs still in a race aren't in it. */
export function fates(save: LeagueSave, st: SeasonState): Map<string, Fate> {
  const out = new Map<string, Fate>(), left = gamesLeft(st), n = save.settings.playoffs.teams, d = divisions(save);
  const at = new Map(save.clubs.map((c, i) => [c.id, i]));
  const rows = st.standings.map((r) => {
    const rest = left.get(r.club) ?? 0, g = r.w + r.l + rest;
    return { club: r.club, div: d > 0 ? divOf(save, at.get(r.club) ?? 0) : 0, best: g ? (r.w + rest) / g : 0, worst: g ? r.w / g : 0 };
  });
  for (const me of rows) {
    const others = rows.filter((x) => x !== me), mine = others.filter((x) => x.div === me.div);
    const beaten = mine.some((x) => x.worst > me.best);
    if (mine.length && mine.every((x) => x.best < me.worst)) { out.set(me.club, "won"); continue; }
    if (n <= 1) { if (beaten) out.set(me.club, "out"); continue; }
    // A playoff that takes everybody is never clinched.
    if (n >= rows.length) continue;
    // Who could still finish level or better, and who is sure to finish better, division by division.
    const count = (f: (x: (typeof rows)[number]) => boolean) => Array.from({ length: Math.max(1, d) }, (_, k) => others.filter((x) => x.div === k && f(x)).length);
    const could = count((x) => x.best >= me.worst), sure = count((x) => x.worst > me.best), sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    if (d <= 0) { if (sum(could) < n) out.set(me.club, "in"); else if (sum(sure) >= n) out.set(me.club, "out"); continue; }
    // Of the clubs of a division ahead of this one, the first is its winner and takes no wild card.
    const wild = (xs: number[]) => sum(xs.map((x) => Math.max(0, x - 1)));
    // Fewer spots than divisions: only the best winners get in.
    if (n < d) { if (beaten || sure.filter((x) => x > 0).length >= n) out.set(me.club, "out"); continue; }
    if (wild(could) < n - d) out.set(me.club, "in");
    else if (beaten && wild(sure) >= n - d) out.set(me.club, "out");
  }
  return out;
}

/** What the standings mark: what is settled so far, and once the season is over, who won and who got in. */
export function settled(save: LeagueSave): Map<string, Fate> {
  const st = save.season;
  if (!st || save.settings.season.games === 0 || save.phase === "build") return new Map();
  if (save.phase === "season") return fates(save, st);
  const out = new Map<string, Fate>();
  for (const i of save.post?.seeds ?? []) if (save.clubs[i]) out.set(save.clubs[i]!.id, "in");
  for (const x of racesOf(save)) { const top = table(st, (id) => x.clubs.includes(id))[0]; if (top) out.set(top.club, "won"); }
  return out;
}

export interface Magic {
  race: string;
  club: string;
  /** The club that could still catch it: its losses count too. */
  rival: string;
  /** How many of the leader's wins and the rival's losses, in any mix, settle it. */
  n: number;
  /** Games the leader has left. */
  left: number;
}

/** Each race's magic number, where one club leads alone and nothing is settled. */
export function magic(save: LeagueSave, st: SeasonState): Magic[] {
  const left = gamesLeft(st), fate = fates(save, st), out: Magic[] = [];
  for (const race of racesOf(save)) {
    const rows = st.standings.filter((r) => race.clubs.includes(r.club)).sort((a, b) => (b.w - b.l) - (a.w - a.l));
    const top = rows[0], next = rows[1];
    if (!top || !next || fate.get(top.club) === "won" || top.w - top.l <= next.w - next.l) continue;
    // The wins it takes to finish above the best each rival can still do (by percentage: clubs of an odd-sized league can be a game apart).
    const all = (r: { club: string; w: number; l: number }) => r.w + r.l + (left.get(r.club) ?? 0);
    const need = rows.slice(1).map((r) => ({ rival: r.club, n: Math.floor(((r.w + (left.get(r.club) ?? 0)) / Math.max(1, all(r))) * all(top) + 1e-9) + 1 - top.w })).sort((a, b) => b.n - a.n)[0]!;
    if (need.n > 0) out.push({ race: race.name, club: top.club, ...need, left: left.get(top.club) ?? 0 });
  }
  return out;
}

/**
 * Who led each race alone, last thing before the latest game day and after it.
 * Nobody leads anything until a fifth of the season, or 30 games, is played.
 */
export function leadersNow(save: LeagueSave, st: SeasonState): { race: string; then: string | null; now: string | null }[] {
  const races = racesOf(save), early = Math.min(30, save.settings.season.games * 0.2);
  const over = new Map<string, number>(), played = new Map<string, number>();
  const now: (string | null)[] = races.map(() => null);
  let then = [...now];
  for (let k = 0; k < st.games.length;) {
    const day = st.games[k]!.day;
    then = [...now];
    for (; k < st.games.length && st.games[k]!.day === day; k++) {
      const g = st.games[k]!, h = Math.sign(g.homeRuns - g.awayRuns);
      for (const [id, v] of [[g.home, h], [g.away, -h]] as const) { over.set(id, (over.get(id) ?? 0) + v); played.set(id, (played.get(id) ?? 0) + 1); }
    }
    races.forEach((x, i) => {
      let a = "", top = -Infinity, second = -Infinity;
      for (const id of x.clubs) { const v = over.get(id) ?? 0; if (v > top) { second = top; top = v; a = id; } else if (v > second) second = v; }
      if (x.clubs.length > 1 && (played.get(a) ?? 0) >= early && top > second) now[i] = a;
    });
  }
  return races.map((x, i) => ({ race: x.name, then: then[i]!, now: now[i]! }));
}
