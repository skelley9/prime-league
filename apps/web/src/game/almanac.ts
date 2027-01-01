/**
 * The almanac (D-186): every past season in full, and "on this date in your
 * league". A season keeps a day-by-day log when it is archived: the feats of
 * the year (no-hitters, three-homer games, big strikeout days, rookies'
 * firsts, kept as they happen in `save.notes`) and the best game of every
 * day (a walk-off, a marathon, a 1-0 duel, a slugfest). On any day of a
 * later season the league can look back at what happened on the same day
 * of the schedule before.
 */
import { Rng } from "@prime/engine";
import type { GameSummary, SeasonState } from "@prime/season";
import type { LeagueSave, NewsItem } from "./model.js";
import { walkOff } from "./rivals.js";
import type { SeasonRecord } from "./history.js";

export interface AlmanacNote {
  /** Schedule day (0-based) of the regular season, or the playoff game's day. */
  d: number;
  t: string;
  /** feat: a player's day; game: the day's best game; post: a playoff game. */
  k: "feat" | "game" | "post";
  /** How memorable it was, for picking a season's best. */
  s?: number;
}

/** A day's feats for the archive (no-hitters, three homers, 14 strikeouts, rookies' firsts), each with what it was worth when that is known (D-205). */
export const featsOf = (days: (NewsItem & { s?: number })[]): AlmanacNote[] => days.filter((x) => x.kind === "milestone").map((x) => ({ d: x.day, t: x.text, k: "feat" as const, ...(x.s !== undefined ? { s: x.s } : {}) }));

/** How much a game is worth remembering, and why, in a few words. */
export function gameStory(g: GameSummary): { score: number; why: string } {
  const margin = Math.abs(g.homeRuns - g.awayRuns), total = g.homeRuns + g.awayRuns;
  const bits: { s: number; w: string }[] = [];
  if (g.innings > 9) bits.push({ s: 2 + (g.innings - 9) * 0.6, w: `in ${g.innings} innings` });
  if (walkOff(g)) bits.push({ s: 2.5, w: "on a walk-off" });
  if (total === 1) bits.push({ s: 3, w: "a 1-0 duel" });
  else if (Math.min(g.homeRuns, g.awayRuns) === 0) bits.push({ s: 0.8 + margin / 10, w: "a shutout" });
  if (margin >= 10) bits.push({ s: margin / 4, w: "a rout" });
  if (total >= 20) bits.push({ s: total / 7, w: "a slugfest" });
  bits.sort((a, b) => b.s - a.s);
  return { score: bits.reduce((t, b) => t + b.s, 0), why: bits.slice(0, 2).map((b) => b.w).join(", ") };
}

const gameLine = (g: GameSummary, name: (id: string) => string, why: string) => {
  const homeWon = g.homeRuns > g.awayRuns;
  const [w, l] = homeWon ? [g.home, g.away] : [g.away, g.home];
  const ws = Math.max(g.homeRuns, g.awayRuns), ls = Math.min(g.homeRuns, g.awayRuns);
  return `The ${name(w)} beat the ${name(l)} ${ws}-${ls}${why ? `, ${why}` : ""}.`;
};

/** The season's log for the archive: its feats, plus the best game of every day. */
export function almanacDays(save: LeagueSave, st: SeasonState): AlmanacNote[] {
  const name = (id: string) => save.clubs.find((c) => c.id === id)?.name ?? id;
  const best = new Map<number, { g: GameSummary; score: number; why: string }>();
  for (const g of st.games) {
    const s = gameStory(g);
    const cur = best.get(g.day);
    if (!cur || s.score > cur.score) best.set(g.day, { g, ...s });
  }
  const days: AlmanacNote[] = [...best.values()].map((b) => ({ d: b.g.day, t: gameLine(b.g, name, b.why), k: "game" as const, s: Math.round(b.score * 10) / 10 }));
  // The playoffs: every game of the final, and the walk-offs and marathons before it.
  const post = save.post;
  if (post) {
    const finalRound = Math.max(...post.series.map((s) => s.round), 0);
    for (const s of post.series) {
      s.games.forEach((gi, k) => {
        const g = post.state.games[gi];
        if (!g) return;
        const story = gameStory(g);
        if (s.round !== finalRound && story.score < 2) return;
        const label = s.round === finalRound ? `Game ${k + 1} of the final` : `Playoffs, round ${s.round + 1}`;
        days.push({ d: g.day, t: `${label}: ${gameLine(g, name, story.why).replace(/^The/, "the")}`, k: "post" });
      });
    }
  }
  return [...days, ...(save.notes ?? [])].sort((a, b) => a.d - b.d || (a.k === "feat" ? -1 : 1));
}

/** The day the league is on: the next game day, or Opening Day before the season. */
export function todayOf(save: LeagueSave): number {
  const st = save.phase === "season" ? save.season : undefined;
  return st?.schedule[st.next]?.day ?? 0;
}

export interface OnThisDate { season: number; day: number; text: string }

/**
 * A line from a past season on the same day of the schedule: a feat when
 * there is one, else that day's best game. Picked the same way on every
 * device, and a different season's turn every day.
 */
export function onThisDate(save: LeagueSave, day = todayOf(save)): OnThisDate | null {
  const past = (save.history ?? []).filter((r) => r.days?.length);
  if (!past.length) return null;
  const pick = (pool: { r: SeasonRecord; x: AlmanacNote }[]) => pool[Math.floor(new Rng(`${save.seed}|otd|${day}`).next() * pool.length)];
  const all = past.flatMap((r) => r.days!.filter((x) => x.d === day && x.k !== "post").map((x) => ({ r, x })));
  const feats = all.filter((y) => y.x.k === "feat");
  const got = pick(feats.length ? feats : all);
  return got ? { season: got.r.n, day, text: got.x.t } : null;
}

/** A season's top storylines for the almanac page: its feats and its best games, best first. */
export function bestOf(rec: SeasonRecord, n = 8): AlmanacNote[] {
  const days = rec.days ?? [], best = (k: AlmanacNote["k"]) => days.filter((x) => x.k === k).sort((a, b) => (b.s ?? 0) - (a.s ?? 0));
  return [...best("feat"), ...days.filter((x) => x.k === "post"), ...best("game")].slice(0, n);
}
