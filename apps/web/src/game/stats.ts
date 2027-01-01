/**
 * Season numbers for people: rate stats for box scores and the club page, and
 * the end-of-season awards. The analytics behind the awards (WAR, wRC+, FIP)
 * live in analytics.ts.
 */
import type { Pool } from "@prime/draft";
import { analyze, batLine, pitLine, playerWar, races, silverSluggers } from "./analytics.js";
import { cardIdOf, table, type BatTotals, type PitTotals } from "@prime/season";
import type { LeagueSave } from "./model.js";
import { fmtIp, rate3 } from "./format.js";
import { cardLabel } from "./rules.js";
import { runBy, skipperOf } from "./skippers.js";

export const avg = (b: BatTotals) => (b.AB ? b.H / b.AB : 0);
export const obp = (b: BatTotals) => { const d = b.AB + b.BB + b.HBP + b.SF; return d ? (b.H + b.BB + b.HBP) / d : 0; };
export const slg = (b: BatTotals) => (b.AB ? (b.H + b["2B"] + 2 * b["3B"] + 3 * b.HR) / b.AB : 0);
export const ops = (b: BatTotals) => obp(b) + slg(b);
export const ip = (p: PitTotals) => p.outs / 3;
export const era = (p: PitTotals) => (p.outs ? (27 * p.ER) / p.outs : 0);
export const whip = (p: PitTotals) => (p.outs ? (3 * (p.H + p.BB)) / p.outs : 0);
export const k9 = (p: PitTotals) => (p.outs ? (27 * p.SO) / p.outs : 0);
export { fmtIp, rate3 } from "./format.js";
/** A player's season here in one short line, or nothing before he has played. */
export function seasonLine(save: LeagueSave, who: string): string | null {
  const b = save.season?.bat[who], p = save.season?.pit[who];
  if (p?.outs && p.outs * 3 > (b?.PA ?? 0)) return `${p.W}-${p.L}${p.SV ? `, ${p.SV} SV` : ""}, ${era(p).toFixed(2)} ERA, ${p.SO} K in ${fmtIp(p.outs)} IP`;
  return b?.PA ? `${rate3(avg(b))}/${rate3(obp(b))}/${rate3(slg(b))}, ${b.HR} HR in ${b.G} game${b.G === 1 ? "" : "s"}` : null;
}

/** "87-75, playoff spot" as words: "on an 87-75 club in a playoff spot", "on a 73-89 club that missed the playoffs". */
export function clubWords(team: string): string {
  const [rec, tag] = team.split(", ");
  const an = /^(8|11|18)/.test(rec ?? "") ? "an" : "a";
  const where = tag === "best record" ? "with the best record" : tag === "playoff spot" ? "in a playoff spot" : tag && /^(made|missed)/.test(tag) ? `that ${tag}` : tag ?? "";
  return `on ${an} ${rec} club ${where}`.trim();
}

export interface Award {
  title: string; who: string; club: string; line: string; why: string;
  /** An award with a winner at every position (D-205): [position, player, club]. */
  list?: [string, string, string][];
}

/** Awards at the end of the regular season, from our own analytics (D-100). */
export function awards(save: LeagueSave, pool: Pool): Award[] {
  const st = save.season;
  if (!st || !st.games.length) return [];
  const a = analyze(save, st, pool);
  const club = (id: string) => save.clubs.find((c) => c.id === id)!;
  const name = (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? `${cardLabel(c)}` : id; };
  const out: Award[] = [];
  for (const r of races(a, 2)) {
    const [w, second] = r.rows;
    if (!w) continue;
    // With team context (D-142), say what decided it: "7.1 WAR for a 96-66 club with the best record".
    const said = (x: typeof w) => x.parts ? `${x.parts[0]!.value.toFixed(1)} WAR${x.team ? ` ${clubWords(x.team)}` : ""}` : x.scoreLabel;
    const next = !second ? "" : second.club === w.club ? `, ahead of teammate ${name(second.id)} (${second.parts ? `${second.parts[0]!.value.toFixed(1)} WAR` : second.scoreLabel})` : `, ahead of ${name(second.id)} of the ${club(second.club).name} (${said(second)})`;
    out.push({ title: r.title, who: name(w.id), club: club(w.club).name, line: w.line, why: `${said(w)}${next}.` });
  }
  // The Triple Crown: first in average (qualified), homers and RBI.
  const q = a.bat.filter((b) => b.t.PA >= a.lg.qPa);
  const lead = (list: typeof a.bat, f: (b: (typeof a.bat)[number]) => number) => list.reduce<(typeof a.bat)[number] | null>((m, b) => (!m || f(b) > f(m) ? b : m), null);
  const ba = lead(q, (b) => b.avg), hr = lead(a.bat, (b) => b.t.HR), rbi = lead(a.bat, (b) => b.t.RBI);
  if (ba && ba === hr && ba === rbi) out.push({ title: "Triple Crown", who: name(ba.id), club: club(ba.club).name, line: batLine(ba), why: "First in batting average, home runs and runs batted in." });
  const ss = silverSluggers(a);
  if (ss.length) out.push({ title: "Silver Sluggers", who: ss.map((x) => `${x.pos} ${name(x.row.id)}`).join(" · "), club: "", line: "", why: "Most batting runs at each position.", list: ss.map((x) => [x.pos, name(x.row.id), club(x.row.club).name]) });
  const t = table(st);
  // A CPU club's prize goes to its made-up skipper, and says whose it is (D-205).
  const boss = (id: string) => { const c = club(id); return c.human ? c.manager : skipperOf(save, c, pool) ?? c.name; };
  const cpu = (id: string) => (club(id).human ? "" : " (CPU club)");
  const skipper = managerRace(save, pool)[0];
  if (skipper) out.push({ title: "Manager of the Year", who: boss(skipper.club), club: skipper.name, line: `${skipper.w}-${skipper.l}${cpu(skipper.club)}`, why: skipper.why });
  const pay = (id: string) => Object.values(club(id).slots).reduce((s, cid) => s + (pool.byId.get(cid)?.salary ?? 0), 0);
  const meanPay = t.reduce((s, r) => s + pay(r.club), 0) / t.length;
  // Wins above what the payroll buys: a club at the average payroll is expected to play .500.
  const overPay = (r: (typeof t)[number]) => r.w - ((r.w + r.l) / 2) * (pay(r.club) / meanPay);
  const exec = [...t].sort((a, b) => overPay(b) - overPay(a))[0];
  if (exec) out.push({ title: "Executive of the Year", who: boss(exec.club), club: club(exec.club).name, line: `${exec.w}-${exec.l} on a $${pay(exec.club).toFixed(0)}M payroll${cpu(exec.club)}`, why: "Most wins for the money." });
  return out;
}

export interface ManagerRow {
  club: string; name: string; manager: string; w: number; l: number;
  /** Preseason projection from the roster's priced value. */
  proj: number;
  /** Wins the club's runs scored and allowed predict. */
  pyth: number;
  oneRun: [number, number];
  /** Last season's wins, scaled to this season's games played. */
  last?: number;
  score: number;
  why: string;
}

/**
 * Manager of the Year (D-109), the way voters think about it: who beat what
 * their club was supposed to do. Three parts, in wins:
 *  - against the preseason projection (the roster's priced value; a priced win
 *    is worth about half a real win in the season sim, docs/SEASON.md), 55%;
 *  - against the run differential (Pythagorean record: the bullpen, the
 *    bench and the late-game calls show up here), 30%;
 *  - against last season (scaled to games played), 15%, when there is one.
 * One-run games are shown as colour; they are already in the second part.
 */
export function managerRace(save: LeagueSave, pool: Pool): ManagerRow[] {
  const st = save.season;
  if (!st || !st.games.length) return [];
  const t = table(st);
  const pyth = (rs: number, ra: number, g: number) => (rs + ra > 0 ? g * (rs ** 1.83 / (rs ** 1.83 + ra ** 1.83)) : g / 2);
  const value = (id: string) => Object.values(save.clubs.find((c) => c.id === id)?.slots ?? {}).reduce((s, cid) => s + (pool.byId.get(cid)?.war ?? 0), 0);
  const mean = t.reduce((s, r) => s + value(r.club), 0) / Math.max(1, t.length);
  const one = new Map<string, [number, number]>();
  for (const g of st.games) {
    if (Math.abs(g.awayRuns - g.homeRuns) !== 1) continue;
    const win = g.awayRuns > g.homeRuns ? g.away : g.home, lose = win === g.away ? g.home : g.away;
    const a = one.get(win) ?? [0, 0]; a[0]++; one.set(win, a);
    const b = one.get(lose) ?? [0, 0]; b[1]++; one.set(lose, b);
  }
  const prev = save.history?.[save.history.length - 1];
  const rows = t.map((r) => {
    const c = save.clubs.find((x) => x.id === r.club)!;
    const g = r.w + r.l;
    const proj = g / 2 + 0.5 * (value(r.club) - mean) * (g / 162);
    const py = pyth(r.rs, r.ra, g);
    const pl = prev?.standings.find((x) => x.club === r.club);
    const last = pl && pl.w + pl.l > 0 ? (pl.w / (pl.w + pl.l)) * g : undefined;
    const parts: [number, number][] = [[r.w - proj, 0.55], [r.w - py, 0.3]];
    if (last !== undefined) parts.push([r.w - last, 0.15]);
    const wsum = parts.reduce((s, [, w]) => s + w, 0);
    const score = parts.reduce((s, [x, w]) => s + x * w, 0) / wsum;
    const o = one.get(r.club) ?? [0, 0];
    const sg = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`;
    const why = `Projected ${proj.toFixed(0)} wins, won ${r.w} (${sg(r.w - proj)}); ${sg(r.w - py)} against the run differential; ${o[0]}-${o[1]} in one-run games${last !== undefined ? `; ${sg(r.w - last)} on last season's pace` : ""}.`;
    return { club: r.club, name: c.name, manager: runBy(save, c, pool), w: r.w, l: r.l, proj, pyth: py, oneRun: o, last, score, why };
  });
  return rows.sort((a, b) => b.score - a.score);
}

/**
 * The playoffs' MVP (D-143): the champion's most valuable player in the
 * postseason, by WAR plus a third of win probability added (October is all
 * big moments).
 */
export function playoffMvp(save: LeagueSave, pool: Pool): { id: string; who: string; line: string } | null {
  const post = save.post;
  if (!post || post.champion === undefined || !post.state.games.length) return null;
  const champ = save.clubs[post.champion]!.id;
  try {
    const a = analyze(save, post.state, pool);
    const best = [...playerWar(a)].filter(([id]) => id.endsWith(`@${champ}`))
      .map(([id, x]) => ({ id, x, score: x.war + ((x.bat?.wpa ?? 0) + (x.pit?.wpa ?? 0)) / 3 }))
      .sort((p, q) => q.score - p.score)[0];
    if (!best) return null;
    const c = pool.byId.get(cardIdOf(best.id));
    const line = best.x.pit && (!best.x.bat || best.x.pit.war > best.x.bat.war) ? pitLine(best.x.pit) : best.x.bat ? batLine(best.x.bat) : "";
    return { id: best.id, who: c ? `${cardLabel(c)}` : best.id, line };
  } catch { return null; }
}
