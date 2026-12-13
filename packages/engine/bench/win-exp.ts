/**
 * The run distribution behind win expectancy (D-135): for each of the 24
 * base-out states, how often the batting side scores 0, 1, ... 10+ more
 * runs before the half-inning ends, measured from the engine itself with two
 * league-average clubs in the 2019 environment. Halves cut short by a
 * walk-off are left out. Prints the table that `src/winexp.ts` embeds.
 *   npx tsx --conditions @prime/source packages/engine/bench/win-exp.ts [games]
 */
import { simulateGame } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";

const N = Number(process.argv[2] ?? 60000), K = 11;
const count = Array.from({ length: 24 }, () => new Array<number>(K).fill(0));
let rg = 0;
for (let g = 0; g < N; g++) {
  const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `we${g}`, recordPlayByPlay: true });
  rg += r.away.runs + r.home.runs;
  const halves = new Map<string, typeof r.pbp>();
  for (const e of r.pbp!) {
    if (e.event.startsWith("SUB")) continue;
    const k = `${e.inning}${e.top ? "t" : "b"}`;
    (halves.get(k) ?? halves.set(k, []).get(k)!)!.push(e);
  }
  for (const [k, evs] of halves) {
    if (k.endsWith("b") && Number.parseInt(k) >= 9) continue; // may end on a walk-off
    let left = evs!.reduce((a, e) => a + e.runs, 0);
    for (const e of evs!) {
      count[e.outsBefore * 8 + e.basesBefore]![Math.min(K - 1, left)]!++;
      left -= e.runs;
    }
  }
}
const rows = count.map((c) => { const n = c.reduce((a, b) => a + b, 0); return c.map((x) => Math.round((x / n) * 1e4)); });
console.error(`${N} games, R/G ${(rg / 2 / N).toFixed(2)}; expected runs from 0 out, empty: ${(rows[0]!.reduce((a, p, i) => a + p * i, 0) / 1e4).toFixed(3)}`);
console.log(`export const RUN_DIST: readonly (readonly number[])[] = [\n${rows.map((r, i) => `  [${r.join(", ")}], // ${Math.floor(i / 8)} out, bases ${i % 8}`).join("\n")}\n];`);
