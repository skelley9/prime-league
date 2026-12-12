/**
 * How much each roster slot plays in a full season (D-101): plate
 * appearances by lineup and bench slot, and outs by rotation, closer and
 * bullpen slot, for auto-filled clubs in the Standard rules. Compare with the
 * slot importance auto-fill spends by (autofill.ts: lineup 1, bench 0.2-0.25,
 * rotation 1/0.85, closer 1.15, bullpen 0.8/0.6).
 *   npx tsx --conditions @prime/source packages/season/bench/slot-share.ts --seeds 3
 */
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
import { clubCards, runSeason, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const seeds = Number(argv[argv.indexOf("--seeds") + 1] ?? 3) || 3;
const curve: [number, number, number] = [0.5, 3.6, 0.03];
const loaded = loadPool("season")!;
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
const usage = { cap: 1.25, games: 162, rotation: 5 };
const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: pack.leagues.AL!.rPerG, teams: 12, curve, usage, shortfall: { bat: 2, starter: 3, reliever: 1.5 } }), loaded.teams);
const pa = new Map<string, number>(), outs = new Map<string, number>();
let clubsN = 0;
for (let s = 1; s <= seeds; s++) {
  const clubs: SeasonClub[] = [];
  const slotOf = new Map<string, string>();
  for (let i = 0; i < 12; i++) {
    const style = STYLES[i % STYLES.length]!;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${s}:${i}`, taken: new Set(), rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
    const id = `${style.id}#${i}`;
    const roster = clubCards(id, fill.picks.map((p) => p.card));
    clubs.push({ id, name: style.name, roster });
    // Season stat keys are card@club.
    fill.picks.forEach((p) => slotOf.set(`${p.card.id}@${id}`, p.slot.group === "bench" ? "bench" : p.slot.id.replace(/\d+$/, (d) => (p.slot.group === "bullpen" ? (Number(d) <= 2 ? "1-2" : "3+") : d))));
  }
  const st = runSeason({ clubs, settings: { games: 162, seriesLength: 3, dh: true, usageCap: 1.25, fatigue: true, platoon: true, rotation: 5 }, seed: String(s), context: ctx });
  clubsN += 12;
  for (const [k, t] of Object.entries(st.bat)) { const g = slotOf.get(k); if (g && !/^(SP|CL|RP)/.test(g)) pa.set(g, (pa.get(g) ?? 0) + t.PA); }
  for (const [k, t] of Object.entries(st.pit)) { const g = slotOf.get(k); if (g) outs.set(g, (outs.get(g) ?? 0) + t.outs); }
}
const tp = [...pa.values()].reduce((a, b) => a + b, 0), to = [...outs.values()].reduce((a, b) => a + b, 0);
console.log("PA per club-season by slot (share):");
for (const [g, v] of [...pa].sort((a, b) => b[1] - a[1])) console.log(`  ${g.padEnd(6)} ${(v / clubsN).toFixed(0).padStart(5)}  ${(100 * v / tp).toFixed(1)}%`);
console.log("Outs per club-season by slot (share):");
for (const [g, v] of [...outs].sort((a, b) => b[1] - a[1])) console.log(`  ${g.padEnd(6)} ${(v / clubsN).toFixed(0).padStart(5)}  ${(100 * v / to).toFixed(1)}%`);
