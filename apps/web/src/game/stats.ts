/**
 * Season numbers for people: rate stats for box scores and the club page, and
 * the end-of-season awards. The analytics behind the awards (WAR, wRC+, FIP)
 * live in analytics.ts.
 */
import type { Pool } from "@prime/draft";
import { analyze, batLine, races, silverSluggers } from "./analytics.js";
import { cardIdOf, table, type BatTotals, type PitTotals } from "@prime/season";
import type { LeagueSave } from "./model.js";

export const avg = (b: BatTotals) => (b.AB ? b.H / b.AB : 0);
export const obp = (b: BatTotals) => { const d = b.AB + b.BB + b.HBP + b.SF; return d ? (b.H + b.BB + b.HBP) / d : 0; };
export const slg = (b: BatTotals) => (b.AB ? (b.H + b["2B"] + 2 * b["3B"] + 3 * b.HR) / b.AB : 0);
export const ops = (b: BatTotals) => obp(b) + slg(b);
export const ip = (p: PitTotals) => p.outs / 3;
export const era = (p: PitTotals) => (p.outs ? (27 * p.ER) / p.outs : 0);
export const whip = (p: PitTotals) => (p.outs ? (3 * (p.H + p.BB)) / p.outs : 0);
export const k9 = (p: PitTotals) => (p.outs ? (27 * p.SO) / p.outs : 0);
export const fmtIp = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
export const rate3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));

export interface Award { title: string; who: string; club: string; line: string; why: string }

/** Awards at the end of the regular season, from our own analytics (D-100). */
export function awards(save: LeagueSave, pool: Pool): Award[] {
  const st = save.season;
  if (!st || !st.games.length) return [];
  const a = analyze(save, st, pool);
  const club = (id: string) => save.clubs.find((c) => c.id === id)!;
  const name = (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? `${c.name} '${String(c.year).slice(2)}` : id; };
  const out: Award[] = [];
  for (const r of races(a, 2)) {
    const [w, second] = r.rows;
    if (!w) continue;
    out.push({ title: r.title, who: name(w.id), club: club(w.club).name, line: w.line, why: `${w.scoreLabel}${second ? `, ahead of ${name(second.id)} of the ${club(second.club).name} (${second.scoreLabel})` : ""}.` });
  }
  // The Triple Crown: first in average (qualified), homers and RBI.
  const q = a.bat.filter((b) => b.t.PA >= a.lg.qPa);
  const lead = (list: typeof a.bat, f: (b: (typeof a.bat)[number]) => number) => list.reduce<(typeof a.bat)[number] | null>((m, b) => (!m || f(b) > f(m) ? b : m), null);
  const ba = lead(q, (b) => b.avg), hr = lead(a.bat, (b) => b.t.HR), rbi = lead(a.bat, (b) => b.t.RBI);
  if (ba && ba === hr && ba === rbi) out.push({ title: "Triple Crown", who: name(ba.id), club: club(ba.club).name, line: batLine(ba), why: "First in batting average, home runs and runs batted in." });
  const ss = silverSluggers(a);
  if (ss.length) out.push({ title: "Silver Sluggers", who: ss.map((x) => `${x.pos} ${name(x.row.id)}`).join(" · "), club: "", line: "", why: "Most batting runs at each position." });
  const t = table(st);
  const pyth = (rs: number, ra: number, g: number) => g * (rs ** 1.83 / (rs ** 1.83 + ra ** 1.83));
  const skipper = [...t].sort((a, b) => (b.w - pyth(b.rs, b.ra, b.w + b.l)) - (a.w - pyth(a.rs, a.ra, a.w + a.l)))[0];
  if (skipper) { const d = skipper.w - pyth(skipper.rs, skipper.ra, skipper.w + skipper.l); out.push({ title: "Manager of the Year", who: club(skipper.club).manager, club: club(skipper.club).name, line: `${skipper.w}-${skipper.l}`, why: `${d >= 0 ? d.toFixed(1) : "0"} more wins than the club's runs scored and allowed predict.` }); }
  const pay = (id: string) => Object.values(club(id).slots).reduce((s, cid) => s + (pool.byId.get(cid)?.salary ?? 0), 0);
  const meanPay = t.reduce((s, r) => s + pay(r.club), 0) / t.length;
  // Wins above what the payroll buys: a club at the average payroll is expected to play .500.
  const overPay = (r: (typeof t)[number]) => r.w - ((r.w + r.l) / 2) * (pay(r.club) / meanPay);
  const exec = [...t].sort((a, b) => overPay(b) - overPay(a))[0];
  if (exec) out.push({ title: "Executive of the Year", who: club(exec.club).manager, club: club(exec.club).name, line: `${exec.w}-${exec.l} on a $${pay(exec.club).toFixed(0)}M payroll`, why: "Most wins for the money." });
  return out;
}
