/**
 * Price audit (D-159): does a card win, in the season sim, what its price says?
 *
 * Auto-fills 12 clubs in 12 styles per seed, plays calibrated 162-game seasons
 * (as a new web league does, D-158) with splits on, and compares each drafted
 * card's priced wins with the wins it added in the sim (WPA, which carries the
 * leverage of the spots he played in). Reports, by roster part, the slope of
 * WPA on priced wins (a part with a higher slope is underpriced against the
 * rest), relievers' leverage by quality, and hitters' leftover WPA by speed,
 * bats and walk rate.
 *
 *   npx tsx --conditions @prime/source packages/season/bench/price-audit.ts --seeds 6
 */
import { autoFill, defRuns, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards, type Card, type Pos } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { DEFAULT_CONFIG } from "@prime/engine";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
import { calibrate, clubCards, createSeason, simDays, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const seeds = Number(arg("seeds", "6"));
const relLev = argv.includes("--relief-leverage") ? Number(arg("relief-leverage", "1")) : undefined;
const cap = 1.25, games = 162;
const curve: [number, number, number] = [0.5, 3.6, 0.03];

const loaded = loadPool("season");
if (!loaded) throw new Error("No data build found. Run: pnpm etl");
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
const usage = { cap, games, rotation: 5 };
const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: pack.leagues.AL!.rPerG, teams: 12, curve, usage, shortfall: { bat: 2, starter: 3, reliever: 1.5 }, reliefLeverage: relLev }), loaded.teams);

interface Row { part: "bat" | "sp" | "rp" | "bench"; priced: number; wpa: number; use: number; swing: number; card: Card; style: string }
const rows: Row[] = [];
let swingPA = 0, nPA = 0;
const styleWins = new Map<string, number[]>();
const glove = new Map<string, number>();
for (let s = 1; s <= seeds; s++) {
  const clubs: SeasonClub[] = [];
  const picks: { club: string; style: string; part: Row["part"]; priced: number; card: Card }[] = [];
  for (let i = 0; i < 12; i++) {
    const style = STYLES[i % STYLES.length]!;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${s}:${i}`, taken: new Set(),
      rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
    const id = `${style.id}#${i}`;
    const roster = clubCards(id, fill.picks.map((p) => p.card));
    glove.set(style.id, (glove.get(style.id) ?? 0) + fill.picks.filter((p) => p.slot.group === "lineup").reduce((t, p) => t + (defRuns(p.card, p.slot.pos as Pos) ?? 0), 0) / seeds);
    clubs.push({ id, name: style.name, roster });
    fill.picks.forEach((p, j) => {
      const g = p.slot.group;
      const part = g === "rotation" ? "sp" : g === "bullpen" || g === "closer" ? "rp" : g === "bench" ? "bench" : "bat";
      picks.push({ club: id, style: style.id, part, priced: p.wins, card: roster[j]! });
    });
  }
  const settings = { games, seriesLength: 3, dh: true, usageCap: cap, fatigue: true, platoon: true, rotation: 5 };
  const t = createSeason({ clubs, settings, seed: String(s) });
  if (!argv.includes("--no-calib")) t.calib = calibrate(t, { clubs, context: ctx });
  const st = simDays(t, { clubs, context: ctx, days: Infinity, splits: true, ...(argv.includes("--no-defense") ? { config: { ...DEFAULT_CONFIG, defense: 0 } } : {}) });
  for (const r of st.standings) { const k = r.club.split("#")[0]!; styleWins.set(k, [...(styleWins.get(k) ?? []), r.w]); }
  for (const p of picks) {
    const sp = st.splits?.[p.card.id];
    const pitcher = p.part === "sp" || p.part === "rp";
    const side = pitcher ? sp?.pit : sp?.bat;
    const use = pitcher ? (st.pit[p.card.id]?.outs ?? 0) : (st.bat[p.card.id]?.PA ?? 0);
    const bf = pitcher ? (st.pit[p.card.id]?.BF ?? 0) : use;
    rows.push({ part: p.part, priced: p.priced, wpa: side?.wpa ?? 0, use, swing: (side?.swing ?? 0) / Math.max(1, bf), card: p.card, style: p.style });
    if (!pitcher && side?.swing) { swingPA += side.swing; nPA += use; }
  }
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const fit = (xs: number[], ys: number[]) => {
  const mx = mean(xs), my = mean(ys);
  const cov = xs.reduce((t, x, i) => t + (x - mx) * (ys[i]! - my), 0), vx = xs.reduce((t, x) => t + (x - mx) ** 2, 0), vy = ys.reduce((t, y) => t + (y - my) ** 2, 0);
  return { slope: cov / vx, icpt: my - (cov / vx) * mx, r: cov / Math.sqrt(vx * vy), n: xs.length };
};
const lgSwing = swingPA / nPA;
const styles = [...styleWins].map(([k, w]) => [k, mean(w)] as const).sort((a, b) => b[1] - a[1]);
console.log(`seeds ${seeds}, relief leverage ${relLev}: style RMS ${Math.sqrt(mean(styles.map(([, w]) => (w - 81) ** 2))).toFixed(1)}`);
console.log("   " + styles.map(([k, w]) => `${k} ${w.toFixed(1)}`).join(" | "));
for (const part of ["bat", "sp", "rp", "bench"] as const) {
  const r = rows.filter((x) => x.part === part);
  const f = fit(r.map((x) => x.priced), r.map((x) => x.wpa));
  console.log(`${part.padEnd(5)} n ${String(f.n).padStart(4)}  mean priced ${mean(r.map((x) => x.priced)).toFixed(2)}  mean WPA ${mean(r.map((x) => x.wpa)).toFixed(2)}  slope ${f.slope.toFixed(2)}  r ${f.r.toFixed(2)}  use ${mean(r.map((x) => x.use)).toFixed(0)}`);
}
// Relievers: leverage (swing per batter over the hitters' league swing per PA) by priced quality.
const rp = rows.filter((x) => x.part === "rp" && x.use > 30).sort((a, b) => a.priced - b.priced);
const thirds = [0, 1, 2].map((k) => rp.slice(Math.floor((k * rp.length) / 3), Math.floor(((k + 1) * rp.length) / 3)));
console.log("relievers by priced wins (low/mid/high): " + thirds.map((t) => `priced ${mean(t.map((x) => x.priced)).toFixed(2)} lev ${(mean(t.map((x) => x.swing)) / lgSwing).toFixed(2)} outs ${mean(t.map((x) => x.use)).toFixed(0)} WPA ${mean(t.map((x) => x.wpa)).toFixed(2)}`).join(" | "));
// Hitters: leftover WPA after the bat-part fit, by trait.
const bat = rows.filter((x) => x.part === "bat");
const fb = fit(bat.map((x) => x.priced), bat.map((x) => x.wpa));
const resid = (x: Row) => x.wpa - (fb.icpt + fb.slope * x.priced);
const by = (name: string, key: (c: Card) => number | undefined) => {
  const r = bat.filter((x) => key(x.card) !== undefined).sort((a, b) => key(a.card)! - key(b.card)!);
  const t = [0, 1, 2].map((k) => r.slice(Math.floor((k * r.length) / 3), Math.floor(((k + 1) * r.length) / 3)));
  console.log(`hitters' leftover WPA by ${name} (low/mid/high): ` + t.map((g) => mean(g.map(resid)).toFixed(2)).join(" / "));
};
by("speed", (c) => c.bat?.speed);
by("walk rate", (c) => c.bat?.rates[1]);
by("HR rate", (c) => c.bat?.rates[6]);
for (const h of ["L", "R", "B"]) {
  const g = bat.filter((x) => x.card.bats === h);
  console.log(`   bats ${h}: n ${g.length} leftover WPA ${mean(g.map(resid)).toFixed(2)}`);
}
// Pitchers: leftover WPA after each part's fit, by strikeout, walk and home-run rate.
for (const part of ["sp", "rp"] as const) {
  const ps = rows.filter((x) => x.part === part);
  const f = fit(ps.map((x) => x.priced), ps.map((x) => x.wpa));
  const res = (x: Row) => x.wpa - (f.icpt + f.slope * x.priced);
  for (const [name, i] of [["K rate", 0], ["walk rate", 1], ["HR rate", 6]] as const) {
    const r = ps.filter((x) => x.card.pit).sort((a, b) => a.card.pit!.rates[i]! - b.card.pit!.rates[i]!);
    const t = [0, 1, 2].map((k) => r.slice(Math.floor((k * r.length) / 3), Math.floor(((k + 1) * r.length) / 3)));
    console.log(`${part} leftover WPA by ${name} (low/mid/high): ` + t.map((g) => mean(g.map(res)).toFixed(2)).join(" / "));
  }
}
{
  const r = rows.filter((x) => x.part === "sp" && x.card.pit).sort((a, b) => a.card.pit!.rates[0]! - b.card.pit!.rates[0]!);
  const t = [0, 1, 2].map((k) => r.slice(Math.floor((k * r.length) / 3), Math.floor(((k + 1) * r.length) / 3)));
  console.log("starters by K rate (low/mid/high): " + t.map((g) => `K ${mean(g.map((x) => x.card.pit!.rates[0]!)).toFixed(3)} startOuts ${mean(g.map((x) => x.card.pit!.startOuts ?? 0)).toFixed(1)} outs ${mean(g.map((x) => x.use)).toFixed(0)} priced ${mean(g.map((x) => x.priced)).toFixed(2)} WPA ${mean(g.map((x) => x.wpa)).toFixed(2)} WPA/100 outs ${(100 * mean(g.map((x) => x.wpa)) / mean(g.map((x) => x.use))).toFixed(3)}`).join(" | "));
}
// Cross-era fairness (D-031): leftover WPA by the card's era, per part.
for (const part of ["bat", "sp", "rp"] as const) {
  const ps = rows.filter((x) => x.part === part);
  const f = fit(ps.map((x) => x.priced), ps.map((x) => x.wpa));
  const eras: [string, number, number][] = [["-1919", 0, 1919], ["1920-59", 1920, 1959], ["1960-92", 1960, 1992], ["1993-", 1993, 9999]];
  console.log(`${part} leftover WPA by era: ` + eras.map(([n, a, b]) => { const g = ps.filter((x) => x.card.year >= a && x.card.year <= b); return `${n} ${mean(g.map((x) => x.wpa - (f.icpt + f.slope * x.priced))).toFixed(2)} (n ${g.length})`; }).join(" | "));
}
// Where each style's wins come from: leftover WPA per club-season, by part (fits as above), and pitchers by throwing hand.
{
  const fits = Object.fromEntries((["bat", "sp", "rp", "bench"] as const).map((part) => { const r = rows.filter((x) => x.part === part); return [part, fit(r.map((x) => x.priced), r.map((x) => x.wpa))]; }));
  const res = (x: Row) => x.wpa - (fits[x.part]!.icpt + fits[x.part]!.slope * x.priced);
  for (const part of ["sp", "rp"] as const) for (const h of ["L", "R"]) {
    const g = rows.filter((x) => x.part === part && x.card.throws === h);
    console.log(`${part} throws ${h}: n ${g.length} leftover WPA ${mean(g.map(res)).toFixed(2)}`);
  }
  const names = [...new Set(rows.map((x) => x.style))];
  console.log("leftover WPA per club-season by part (bat/sp/rp/bench):");
  for (const st of names) {
    const r = rows.filter((x) => x.style === st);
    console.log(`   ${st.padEnd(9)} ` + (["bat", "sp", "rp", "bench"] as const).map((p) => (r.filter((x) => x.part === p).reduce((t, x) => t + res(x), 0) / seeds).toFixed(1).padStart(5)).join(" ") + `   lineup glove ${(glove.get(st) ?? 0).toFixed(1)} runs`);
  }
}
