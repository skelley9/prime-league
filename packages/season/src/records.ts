/**
 * A club's record splits, read from the season's game summaries: home and
 * away, by the other side's starter's hand, close games, extra innings,
 * blowouts, by month, by opponent, who scored first and the lead after six
 * innings. Every row comes from the games the sim played; nothing is
 * estimated. Saves made before starters and line scores were kept
 * (GameSummary.sp / .ls) leave those rows out.
 */
import type { GameSummary } from "./season.js";
import { MONTHS, monthOf } from "./splits.js";

export interface RecordRow {
  key: string;
  label: string;
  group: "all" | "site" | "hand" | "game" | "flow" | "month" | "opp";
  w: number;
  l: number;
  t: number;
  rs: number;
  ra: number;
  /** Which of the club's games (indexes into ClubPath.games) are in this row. */
  idx: number[];
}

export interface ClubPath {
  /** Per game in order: runs for, runs against, and the day. */
  games: { day: number; rs: number; ra: number; home: boolean; opp: string }[];
  /** Current streak, e.g. "W4". */
  streak: string;
  longestW: number;
  longestL: number;
}

const runsThrough = (ls: number[], n: number) => ls.slice(0, n).reduce((a, b) => a + b, 0);
/** First inning half in which a side scored: inning * 2 (+1 for the home half), or Infinity. */
const firstScore = (ls: number[], home: boolean) => {
  const i = ls.findIndex((r) => r > 0);
  return i < 0 ? Infinity : i * 2 + (home ? 1 : 0);
};

/**
 * `handOf` gives a pitcher's throwing hand from a card id; leave it out to
 * skip the starter-hand rows. `names` maps club ids to display names.
 */
export function clubRecords(games: GameSummary[], club: string, opts: { handOf?: (id: string) => string | undefined; names?: Record<string, string> } = {}): { rows: RecordRow[]; path: ClubPath } {
  const rows = new Map<string, RecordRow>();
  const add = (key: string, label: string, group: RecordRow["group"], rs: number, ra: number) => {
    let r = rows.get(key);
    if (!r) rows.set(key, r = { key, label, group, w: 0, l: 0, t: 0, rs: 0, ra: 0, idx: [] });
    r.idx.push(path.length - 1);
    if (rs > ra) r.w++; else if (rs < ra) r.l++; else r.t++;
    r.rs += rs;
    r.ra += ra;
  };
  // Fixed order so empty rows keep their place; rows with no games are dropped at the end.
  const order = ["all", "home", "away", "vsR", "vsL", "one", "two+", "blow", "xtra", "first", "oppFirst", "lead6", "trail6", "tied6", "sp0", "sp1", ...MONTHS.map((_, i) => `m${i}`)];
  const path: ClubPath["games"] = [];
  for (const g of games) {
    const home = g.home === club;
    if (!home && g.away !== club) continue;
    const rs = home ? g.homeRuns : g.awayRuns, ra = home ? g.awayRuns : g.homeRuns, opp = home ? g.away : g.home;
    path.push({ day: g.day, rs, ra, home, opp });
    add("all", "Overall", "all", rs, ra);
    add(home ? "home" : "away", home ? "Home" : "Away", "site", rs, ra);
    if (g.sp && opts.handOf) {
      const h = opts.handOf(g.sp[home ? 0 : 1]);
      if (h === "L" || h === "R") add(`vs${h}`, `vs ${h === "L" ? "left" : "right"}-handed starters`, "hand", rs, ra);
    }
    const margin = Math.abs(rs - ra);
    if (margin === 1) add("one", "One-run games", "game", rs, ra);
    else if (margin >= 5) add("blow", "Blowouts (5+ runs)", "game", rs, ra);
    if (margin >= 2) add("two+", "Decided by 2+", "game", rs, ra);
    if (g.innings > 9) add("xtra", "Extra innings", "game", rs, ra);
    if (rs <= 2) add("sp0", "Scoring 2 or fewer", "game", rs, ra);
    if (rs >= 6) add("sp1", "Scoring 6 or more", "game", rs, ra);
    if (g.ls) {
      const mine = g.ls[home ? 1 : 0], theirs = g.ls[home ? 0 : 1];
      const f1 = firstScore(mine, home), f2 = firstScore(theirs, !home);
      if (f1 < f2) add("first", "Scored first", "flow", rs, ra);
      else if (f2 < f1) add("oppFirst", "Opponent scored first", "flow", rs, ra);
      if (g.innings >= 6) {
        const a = runsThrough(mine, 6), b = runsThrough(theirs, 6);
        if (a > b) add("lead6", "Leading after 6", "flow", rs, ra);
        else if (a < b) add("trail6", "Trailing after 6", "flow", rs, ra);
        else add("tied6", "Tied after 6", "flow", rs, ra);
      }
    }
    const m = monthOf(g.day);
    add(`m${m}`, MONTHS[m]!, "month", rs, ra);
    add(`o:${opp}`, `vs ${opts.names?.[opp] ?? opp}`, "opp", rs, ra);
  }
  const out = order.map((k) => rows.get(k)).filter((r): r is RecordRow => !!r);
  out.push(...[...rows.values()].filter((r) => r.group === "opp").sort((a, b) => a.label.localeCompare(b.label)));

  let streak = "", longestW = 0, longestL = 0, run = 0, kind = "";
  for (const p of path) {
    const k = p.rs > p.ra ? "W" : p.rs < p.ra ? "L" : "T";
    run = k === kind ? run + 1 : 1;
    kind = k;
    if (k === "W") longestW = Math.max(longestW, run);
    if (k === "L") longestL = Math.max(longestL, run);
  }
  if (kind) streak = `${kind}${run}`;
  return { rows: out, path: { games: path, streak, longestW, longestL } };
}

/** Pythagorean winning share (exponent 1.83). */
export const pythag = (rs: number, ra: number) => (rs + ra === 0 ? 0.5 : rs ** 1.83 / (rs ** 1.83 + ra ** 1.83));
