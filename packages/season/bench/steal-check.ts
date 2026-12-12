/**
 * Speed pricing check (D-101): in full seasons of auto-filled clubs, compare
 * each runner's real steal attempts per time on first, and his success rate,
 * with what his card (and so his price) assumes. Sim value prices steals as
 * times-on-first x sbAtt x (0.2 x success - 0.42 x failure) runs.
 *
 *   npx tsx --conditions @prime/source packages/season/bench/steal-check.ts --seeds 3
 */
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
import { cardIdOf, clubCards, runSeason, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const seeds = Number(arg("seeds", "3"));
const curve: [number, number, number] = [0.5, 3.6, 0.03];
const loaded = loadPool("season")!;
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
const usage = { cap: 1.25, games: 162, rotation: 5 };
const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: pack.leagues.AL!.rPerG, teams: 12, curve, usage, shortfall: { bat: 2, starter: 3, reliever: 1.5 } }), loaded.teams);

// Buckets by card attempt rate.
const B = [0, 0.05, 0.1, 0.2, 0.3, 0.45, 9];
const agg = B.slice(0, -1).map(() => ({ n: 0, onFirst: 0, att: 0, sb: 0, cs: 0, cardAtt: 0, cardSucc: 0, priced: 0, real: 0 }));
for (let s = 1; s <= seeds; s++) {
  const clubs: SeasonClub[] = [];
  for (let i = 0; i < 12; i++) {
    const style = STYLES[i % STYLES.length]!;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${s}:${i}`, taken: new Set(), rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
    clubs.push({ id: `${style.id}#${i}`, name: style.name, roster: clubCards(style.id + i, fill.picks.map((p) => p.card)) });
  }
  const st = runSeason({ clubs, settings: { games: 162, seriesLength: 3, dh: true, usageCap: 1.25, fatigue: true, platoon: true, rotation: 5 }, seed: String(s), context: ctx });
  for (const [id, t] of Object.entries(st.bat)) {
    const c = pool.byId.get(cardIdOf(id));
    if (!c?.bat || t.PA < 200) continue;
    const onFirst = t.H - t["2B"] - t["3B"] - t.HR + t.BB + t.HBP;
    const k = B.findIndex((b, j) => c.bat!.sbAtt >= b && c.bat!.sbAtt < B[j + 1]!);
    const a = agg[k]!;
    a.n++; a.onFirst += onFirst; a.att += t.SB + t.CS; a.sb += t.SB; a.cs += t.CS;
    a.cardAtt += c.bat.sbAtt * onFirst; a.cardSucc += c.bat.sbSucc * onFirst;
    a.priced += onFirst * c.bat.sbAtt * (0.2 * c.bat.sbSucc - 0.42 * (1 - c.bat.sbSucc));
    a.real += 0.2 * t.SB - 0.42 * t.CS;
  }
}
console.log("card sbAtt      n   att/1B card  real   succ card  real   steal runs priced  real (per 600 times on 1st)");
agg.forEach((a, j) => {
  if (!a.n) return;
  const per = 600 / a.onFirst;
  console.log(`${B[j]!.toFixed(2)}-${B[j + 1]! > 1 ? "max " : B[j + 1]!.toFixed(2)}  ${String(a.n).padStart(5)}   ${(a.cardAtt / a.onFirst).toFixed(3)}  ${(a.att / a.onFirst).toFixed(3)}   ${(a.cardSucc / a.onFirst).toFixed(3)}  ${(a.sb / Math.max(1, a.att)).toFixed(3)}   ${(a.priced * per).toFixed(1).padStart(6)}  ${(a.real * per).toFixed(1).padStart(5)}`);
});
