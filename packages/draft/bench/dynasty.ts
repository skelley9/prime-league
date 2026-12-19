/**
 * Dynasty bench (D-162): the development model and generated players against history.
 *
 *   npx tsx --conditions @prime/source packages/draft/bench/dynasty.ts [--n 1500]
 *
 * 1. The aging curves measured from every back-to-back pair of real seasons.
 * 2. Ratings re-graded from rates (the fit) against the ETL's own grades.
 * 3. Every real pair of hitter seasons since 1960: the mean one-year WAR
 *    change by age, real against the league-history half of the model.
 * 4. Generated classes of each kind: peak WAR and how many become regulars
 *    and stars, against the real careers they are built on.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Rng, type LeagueContext } from "@prime/engine";
import {
  buildAging, develop, draftClass, goOnChance, fitRatings, gradeBat, gradePit, makeProspect, prospectSource, runEnv, simValue, translateCards,
  type Card, type DevTraits, type Frame, type ProspectKind,
} from "../src/index.js";
import { buildDir, loadSpread } from "../src/node.js";

const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const N = arg("--n", 1500);
const dir = buildDir();
if (!dir) throw new Error("No data build: run pnpm etl first.");
const cards = JSON.parse(readFileSync(join(dir, "season_pool.json"), "utf8")).cards as Card[];
const spread = loadSpread(dir)!;
const pack = readdirSync(join(dir, "packs")).map((f) => JSON.parse(readFileSync(join(dir, "packs", f), "utf8"))).find((p) => p.year === 2019)!;
const e = pack.leagues.AL;
const ctx: LeagueContext = { rates: e.rates, pitRates: e.pitRates, pitcherBatRates: e.pitcherBatRates, roePerBipOut: e.roePerBipOut, wpPbBkPerPA: e.wpPbBkPerPA, sbPerPA: e.sbPerPA, gidpPerPA: e.gidpPerPA, startOuts: e.startOuts, reliefOutsPerApp: e.reliefOutsPerApp, bfPerOut: e.bfPerOut };
const frame: Frame = { lg: "AL", year: 2019, bat: e.rates, pit: e.pitRates };

const RANDOM = arg("--random", 1);
const t0 = Date.now();
const m = buildAging(cards);
const fit = fitRatings(cards);
console.log(`Aging model and rating fit from ${cards.length} cards in ${Date.now() - t0} ms. Hitters' value peaks at ${m.peak}.`);

// 1. Curves.
const f3 = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(3);
console.log("\n1. One-year change by age (log-ratio to league; def in grade points)");
console.log("age   bat K   bat BB  bat HR  speed | pit K   pit BB  pit HR  outs  |  def  | go on: <0  0-2  2-4  4+ WAR");
for (let a = 20; a <= 40; a += 2) {
  const i = a - 17, b = m.bat.mean[i]!, p = m.pit.mean[i]!;
  console.log(`${a}  ${f3(b[0]!)} ${f3(b[1]!)} ${f3(b[6]!)} ${f3(m.bat.speed[i]!)} | ${f3(p[0]!)} ${f3(p[1]!)} ${f3(p[6]!)} ${f3(m.pit.outs[i]!)} | ${f3(m.def[i]!)} | ${m.goOn[i]!.map((x) => (100 * x).toFixed(0).padStart(4)).join(" ")}`);
}

// 2. Ratings re-graded.
const err: Record<string, [number, number]> = {};
for (const c of cards) {
  if (c.bat) { const g = gradeBat(c.bat, fit); for (const [k, v] of Object.entries(g)) { const r = c.bat.ratings[k as keyof typeof g]; if (typeof r === "number") { const e2 = (err[`bat.${k}`] ??= [0, 0]); e2[0] += Math.abs(r - v!); e2[1]++; } } }
  if (c.pit) { const g = gradePit(c.pit, fit); for (const [k, v] of Object.entries(g)) { const r = c.pit.ratings[k as keyof typeof g]; if (typeof r === "number") { const e2 = (err[`pit.${k}`] ??= [0, 0]); e2[0] += Math.abs(r - v!); e2[1]++; } } }
}
console.log(`Lasting share of yearly change: bat ${m.persist.bat.map((x) => x.toFixed(2)).join(" ")}; pit ${m.persist.pit.map((x) => x.toFixed(2)).join(" ")} (K BB HBP 1B 2B 3B HR)`);
console.log("\n2. Ratings from rates vs the ETL's grades: mean absolute error, grade points");
console.log(Object.entries(err).map(([k, [s, n]]) => `${k} ${(s / n).toFixed(2)}`).join("  "));

// War of a card in the 2019 AL, every card a full-timer.
const env = runEnv(translateCards(cards.filter((c) => c.year >= 2015 && (c.lg === "AL" || c.lg === "NL")), spread, "ref"), ctx, { teams: 12 });
const warOf = (c: Card) => simValue(translateCards([c], spread, "ref")[0]!, ctx, { teams: 12 }, env).war;

// 3. One step, every real pair: history's mean WAR change by age against the model's (league half alone, no randomness).
{
  const byAge = new Map<number, [number, number, number]>();
  const by1 = new Map(cards.map((c) => [`${c.person}|${c.year}`, c]));
  const dflt0: DevTraits = { peak: m.peak, decline: m.peak, growth: 1, fade: 1, swing: 1 };
  for (const c of cards) {
    const n = by1.get(`${c.person}|${c.year + 1}`);
    if (!n || c.year < 1960 || c.pos === "P" || !c.bat || (c.pa ?? 0) < 300 || (n.pa ?? 0) < 300 || c.age === undefined) continue;
    const w0 = warOf(c), r = byAge.get(c.age) ?? [0, 0, 0];
    r[0] += warOf(n) - w0; r[1] += warOf(develop(c, dflt0, m, fit, new Rng(c.id), { random: 0 }, 1)) - w0; r[2]++;
    byAge.set(c.age, r);
  }
  console.log("\n3. Hitters since 1960 (300+ PA both years): mean one-year WAR change, real vs model");
  console.log("age   " + [...byAge.keys()].filter((a) => a >= 21 && a <= 38).sort((a, b) => a - b).map((a) => String(a).padStart(6)).join(""));
  for (const [lab, k] of [["real", 0], ["model", 1]] as const) console.log(lab.padEnd(6) + [...byAge.entries()].filter(([a]) => a >= 21 && a <= 38).sort((a, b) => a[0] - b[0]).map(([, r]) => (r[k] / r[2]).toFixed(2).padStart(6)).join(""));
}

// 4. Generated classes.
const src = prospectSource(cards, spread);
console.log(`\n4. Generated players: ${src.hitters.length} hitter and ${src.pitchers.length} pitcher careers to build on`);
const q = (xs: number[], p: number) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]!; };
const line = (label: string, xs: number[]) => console.log(`${label.padEnd(26)} p10 ${q(xs, 0.1).toFixed(1).padStart(5)}  p50 ${q(xs, 0.5).toFixed(1).padStart(5)}  p90 ${q(xs, 0.9).toFixed(1).padStart(5)}  2+ WAR ${(100 * xs.filter((x) => x >= 2).length / xs.length).toFixed(0).padStart(3)}%  4+ ${(100 * xs.filter((x) => x >= 4).length / xs.length).toFixed(0).padStart(3)}%`);
for (const role of ["bat", "pit"] as const) {
  const careers = role === "bat" ? src.hitters : src.pitchers;
  line(`real careers' best (${role})`, careers.map((cs) => Math.max(...cs.map(warOf))));
  for (const kind of ["real", "random", "mix"] as ProspectKind[]) {
    const peaks: number[] = [], at21: number[] = [], made: number[] = [];
    const rng = new Rng(`bench|${kind}|${role}`);
    for (let i = 0; i < N; i++) {
      const p = makeProspect(src, frame, m, fit, rng.fork(i), { kind, role, person: `b${i}`, season: 1, taken: new Set() });
      let c = p.card, top = -Infinity, seasons = 0;
      at21.push(warOf(c));
      // He plays (and can retire) from 23, the way real careers are seen; younger seasons are the minors.
      for (let s = 2; (c.age ?? 0) < 40; s++) {
        if ((c.age ?? 0) >= 23) {
          const w = warOf(c);
          top = Math.max(top, w);
          seasons++;
          if (!rng.chance(goOnChance({ ...c, war: w }, m))) break;
        }
        c = develop(c, p.traits, m, fit, rng.fork(`d${i}|${s}`), { random: RANDOM }, s);
      }
      peaks.push(top);
      if (seasons >= 3) made.push(top);
    }
    line(`${kind} prospects' best (${role})`, peaks);
    line(`  ${kind}, 3+ seasons (${(100 * made.length / N).toFixed(0)}%)`, made);
    line(`  ${kind} as drafted`, at21);
  }
}
const cls = draftClass(src, frame, m, fit, "bench", { size: 36, season: 2, mix: { real: 1, random: 1, mix: 1 }, prefix: "g" });
console.log(`\nA 36-player class: ${cls.filter((p) => p.card.pit).length} pitchers; first five:`);
for (const p of cls.slice(0, 5)) console.log(`  ${p.card.name.padEnd(18)} ${p.card.pos.padEnd(3)} age ${p.card.age} ${p.kind.padEnd(6)} now ${warOf(p.card).toFixed(1)} WAR${p.comp ? `, built on ${p.comp}` : ""}`);
console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
