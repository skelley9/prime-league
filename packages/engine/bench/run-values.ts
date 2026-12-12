/**
 * Marginal run value of a walk, a single and a home run in average, star and
 * superstar lineups, measured in the engine (D-088). Each lineup gets 2% of
 * PA moved from outs into one outcome; the change in runs per game is divided
 * by those PA. Usage: pnpm --filter @prime/engine run bench:runvalues [games]
 * Result at 6,000 games (2019 context): BB/HR 0.38 average, 0.46 star, 0.48 superstar.
 */
import { simulateGame, type LeagueContext } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";
const N = Number(process.argv[2] ?? 6000);
const L = CTX_2019.rates;
function lineupRates(mult: number[], shift: number, dIdx: number): number[] {
  const r = L.map((x, i) => x * (mult[i] ?? 1));
  if (dIdx >= 0) r[dIdx]! += shift;
  const s = r.slice(0, 7).reduce((a, b) => a + b, 0);
  r[7] = 1 - s;
  return r;
}
function runs(rates: number[], seed: string): number {
  let tot = 0;
  for (let g = 0; g < N; g++) {
    const away = avgTeam("A", CTX_2019), home = avgTeam("H", CTX_2019);
    for (const s of away.lineup) s.player = { ...s.player, bat: { ...s.player.bat!, rates } };
    const r = simulateGame({ away, home, context: CTX_2019 as LeagueContext, rules: { dh: true }, seed: `${seed}${g}` });
    tot += r.away.runs;
  }
  return tot / N;
}
const envs: [string, number[]][] = [["avg", [1, 1, 1, 1, 1, 1, 1]], ["star", [0.9, 1.25, 1, 1.12, 1.2, 1, 1.35]], ["superstar", [0.85, 1.5, 1, 1.2, 1.35, 1, 1.6]]];
const ev: [string, number][] = [["BB", 1], ["1B", 3], ["HR", 6]];
const d = 0.02;
for (const [name, m] of envs) {
  const base = runs(lineupRates(m, 0, -1), "s");
  const out = [`${name}: R/G ${base.toFixed(2)}`];
  for (const [en, i] of ev) {
    const r = runs(lineupRates(m, d, i), "s");
    out.push(`${en} ${((r - base) / (d * 38.5)).toFixed(3)}`);
  }
  console.log(out.join("  "));
}
