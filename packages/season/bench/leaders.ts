/**
 * Leaders check (D-197): do a league's season leaders read like baseball?
 *
 * Auto-fills 12 clubs in 12 styles per seed, plays calibrated 162-game seasons
 * the way a new web league does (D-158), and prints the league's rates, the
 * leader and the fifth man in each counting stat averaged over the seeds, the
 * best season seen, and how often a starter strikes out 14 or more. Next to
 * them, the average real leader and fifth man of an AL or NL season since 1947
 * (short seasons left out), the best of those, and the record since 1901.
 *
 *   npx tsx --conditions @prime/source packages/season/bench/leaders.ts --seeds 8 [--env 2019]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards, type Card } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { benchEnv } from "./env.js";
import { calibrate, clubCards, createSeason, simDays, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const seeds = Number(arg("seeds", "8")), cap = Number(arg("cap", "1.25")), games = 162;
const curve: [number, number, number] = [0.5, 3.6, 0.03];

const loaded = loadPool("season");
if (!loaded) throw new Error("No data build found. Run: pnpm etl");
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const dir = join("data/build", readFileSync("data/build/LATEST", "utf8").trim());
const csv = (f: string) => { const [head, ...rows] = readFileSync(join(dir, f), "utf8").trim().split("\n"); const h = head!.split(","); return rows.map((r) => { const x = r.split(","); return Object.fromEntries(h.map((k, i) => [k, x[i]])) as Record<string, string>; }); };
const { ctx, rPerG, name: envName } = benchEnv();
const usage = { cap, games, rotation: 5 };
const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: rPerG, teams: 12, curve, priceList: 2, usage, shortfall: { bat: 2, starter: 3, reliever: 1.5 } }), loaded.teams);

interface Line { who: string; v: number; note: string }
const cats = new Map<string, Line[][]>();
const put = (cat: string, rows: Line[], low = false) => { const r = rows.filter((x) => Number.isFinite(x.v)).sort((a, b) => (low ? a.v - b.v : b.v - a.v)); cats.set(cat, [...(cats.get(cat) ?? []), r]); };
const ip = (o: number) => `${Math.floor(o / 3)}.${o % 3}`;
const lg = { PA: 0, SO: 0, BB: 0, HR: 0, AB: 0, H: 0, outs: 0, ER: 0, R: 0, G: 0, SB: 0, D: 0, T: 0, GS: 0, startOuts: 0, relief: 0, reliefOuts: 0, CG: 0 };
let starts = 0; const big = new Map<number, number>();
const style = (c: Card) => `${c.name} '${String(c.year).slice(2)}`;
for (let s = 1; s <= seeds; s++) {
  const clubs: SeasonClub[] = [], byId = new Map<string, Card>();
  for (let i = 0; i < 12; i++) {
    const st = STYLES[(i + s * 5) % STYLES.length]!;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: st.id }], seed: `${s}:${i}`, taken: new Set(), rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
    const roster = clubCards(`${st.id}#${i}`, fill.picks.map((p) => p.card));
    clubs.push({ id: `${st.id}#${i}`, name: st.name, roster });
    for (const c of roster) byId.set(c.id, c);
  }
  const t = createSeason({ clubs, settings: { games, seriesLength: 3, dh: true, usageCap: cap, fatigue: true, platoon: true, rotation: 5 }, seed: String(s) });
  t.calib = calibrate(t, { clubs, context: ctx });
  const st = simDays(t, { clubs, context: ctx, days: Infinity, splits: false, onGame: (_g, r) => {
    for (const p of [r.home.pitching[0], r.away.pitching[0]]) if (p) { starts++; lg.startOuts += p.outs; for (const k of [10, 12, 14, 16]) if (p.SO >= k) big.set(k, (big.get(k) ?? 0) + 1); }
  } });
  const bat = Object.entries(st.bat), pit = Object.entries(st.pit);
  for (const [, b] of bat) { lg.PA += b.PA; lg.SO += b.SO; lg.BB += b.BB; lg.HR += b.HR; lg.AB += b.AB; lg.H += b.H; lg.SB += b.SB; lg.D += b["2B"]; lg.T += b["3B"]; }
  for (const [, p] of pit) { lg.outs += p.outs; lg.ER += p.ER; }
  for (const r of st.standings) { lg.R += r.rs; lg.G += r.w + r.l; }
  const n = (id: string) => style(byId.get(id)!);
  for (const k of ["HR", "RBI", "R", "H", "BB", "SB", "SO", "2B", "3B"] as const) put(`bat ${k}`, bat.map(([id, b]) => ({ who: n(id), v: Number((b as unknown as Record<string, number>)[k]), note: `${b.PA} PA` })));
  put("bat AVG", bat.filter(([, b]) => b.PA >= 502).map(([id, b]) => ({ who: n(id), v: b.H / b.AB, note: `${b.PA} PA` })));
  put("pit SO", pit.map(([id, p]) => ({ who: n(id), v: p.SO, note: `${ip(p.outs)} IP` })));
  put("pit W", pit.map(([id, p]) => ({ who: n(id), v: p.W, note: `${ip(p.outs)} IP` })));
  put("pit IP", pit.map(([id, p]) => ({ who: n(id), v: p.outs / 3, note: "" })));
  put("pit K/9", pit.filter(([, p]) => p.outs >= 486).map(([id, p]) => ({ who: n(id), v: (p.SO * 27) / p.outs, note: `${ip(p.outs)} IP` })));
  put("pit ERA", pit.filter(([, p]) => p.outs >= 486).map(([id, p]) => ({ who: n(id), v: (p.ER * 27) / p.outs, note: `${ip(p.outs)} IP` })), true);
}
console.log(`environment ${envName}, ${seeds} seasons\nleague: K% ${((100 * lg.SO) / lg.PA).toFixed(1)}  BB% ${((100 * lg.BB) / lg.PA).toFixed(1)}  HR% ${((100 * lg.HR) / lg.PA).toFixed(2)}  AVG ${(lg.H / lg.AB).toFixed(3)}  K/9 ${((lg.SO * 27) / lg.outs).toFixed(2)}  ERA ${((lg.ER * 27) / lg.outs).toFixed(2)}  R/G ${(lg.R / lg.G).toFixed(2)} (environment ${rPerG.toFixed(2)})  outs per start ${(lg.startOuts / starts).toFixed(1)} (environment ${ctx.startOuts.toFixed(1)})  SB/PA ${(lg.SB / lg.PA).toFixed(4)} (${ctx.sbPerPA.toFixed(4)})  2B% ${((100 * lg.D) / lg.PA).toFixed(2)} (${(100 * ctx.rates[4]!).toFixed(2)})  3B% ${((100 * lg.T) / lg.PA).toFixed(2)} (${(100 * ctx.rates[5]!).toFixed(2)})`);
console.log(`starts with 10+/12+/14+/16+ K per 1,000: ${[10, 12, 14, 16].map((k) => ((1000 * (big.get(k) ?? 0)) / Math.max(1, starts)).toFixed(1)).join(" / ")} (n ${starts})`);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const show = (v: number, cat: string) => (cat.endsWith("AVG") ? v.toFixed(3) : /ERA|K\/9/.test(cat) ? v.toFixed(2) : v.toFixed(0));
const real = { bat: csv("batting_seasons.csv"), pit: csv("pitching_seasons.csv") };
/** Seasons cut short by a strike or the pandemic. */
const SHORT = new Set([1981, 1994, 1995, 2020]);
const col: Record<string, string> = { "bat 2B": "n_2B", "bat 3B": "n_3B", "bat HR": "n_HR", "bat BB": "n_BB", "bat SO": "n_K" };
for (const [cat, by] of cats) {
  const low = cat === "pit ERA", [sd, k] = cat.split(" ") as ["bat" | "pit", string];
  const rows = real[sd].filter((r) => ["AL", "NL"].includes(r.lgID ?? "")).map((r) => {
    const N = (x: string) => Number(r[x] ?? NaN), outs = N("IPouts") || N("outs");
    const v = k === "AVG" ? (N("PA") >= 502 ? N("H") / N("AB") : NaN) : k === "IP" ? outs / 3 : k === "K/9" ? (outs >= 486 ? (N("SO") * 27) / outs : NaN) : k === "ERA" ? (outs >= 486 ? (N("ER") * 27) / outs : NaN) : N(col[cat] ?? k);
    return { y: Number(r.yearID), lg: `${r.yearID}|${r.lgID}`, v };
  }).filter((x) => Number.isFinite(x.v));
  const best = (xs: number[]) => (xs.length ? (low ? Math.min(...xs) : Math.max(...xs)) : NaN);
  // Real leagues, one by one: every AL and NL season since 1947 that went its full length.
  const by2 = new Map<string, number[]>();
  for (const r of rows) if (r.y >= 1947 && !SHORT.has(r.y)) (by2.get(r.lg) ?? by2.set(r.lg, []).get(r.lg)!).push(r.v);
  const lgs = [...by2.values()].filter((v) => v.length >= 5).map((v) => v.sort((a, b) => (low ? a - b : b - a)));
  const rec = rows.filter((r) => r.y >= 1901).map((r) => r.v);
  const top = by.map((r) => r[0]!).sort((a, b) => (low ? a.v - b.v : b.v - a.v))[0]!;
  console.log(`${cat.padEnd(8)} leader ${show(mean(by.map((r) => r[0]!.v)), cat).padStart(5)}  5th ${show(mean(by.map((r) => r[4]!.v)), cat).padStart(5)}  best ${show(top.v, cat).padStart(5)} ${top.who}${top.note ? ` (${top.note})` : ""}  | real leader ${show(mean(lgs.map((v) => v[0]!)), cat)}  5th ${show(mean(lgs.map((v) => v[4]!)), cat)}  best ${show(best(lgs.map((v) => v[0]!)), cat)}  record since 1901 ${show(best(rec), cat)}`);
}
