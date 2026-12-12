/**
 * Run value of runner speed in the engine (D-101): an average lineup with
 * every hitter's speed set to s, against the same lineup at speed 0, on the
 * same seeds. Sim value prices running at 1.5 runs per unit of speed per
 * 650 PA (simvalue.ts); this measures what the engine pays.
 *   npx tsx --conditions @prime/source packages/engine/bench/speed-value.ts [games]
 */
import { simulateGame, type LeagueContext } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";
const N = Number(process.argv[2] ?? 6000);
function runs(speed: number, sb: number | null): { rpg: number; pa: number } {
  let tot = 0, pa = 0;
  for (let g = 0; g < N; g++) {
    const away = avgTeam("A", CTX_2019), home = avgTeam("H", CTX_2019);
    for (const s of away.lineup) s.player = { ...s.player, bat: { ...s.player.bat!, speed, ...(sb !== null ? { sbAtt: sb } : {}) } };
    const r = simulateGame({ away, home, context: CTX_2019 as LeagueContext, rules: { dh: true }, seed: `sp${g}` });
    tot += r.away.runs;
    pa += r.away.batting.reduce((t, b) => t + b.PA, 0);
  }
  return { rpg: tot / N, pa: pa / N };
}
const base = runs(0, 0);
console.log(`speed 0: R/G ${base.rpg.toFixed(3)}, PA/G ${base.pa.toFixed(2)} (steals off)`);
for (const s of [-2, -1, 1, 2]) {
  const r = runs(s, 0);
  // Runs per unit of speed per hitter per 650 PA.
  const per = ((r.rpg - base.rpg) / s) * (650 / (base.pa / 9)) / 9;
  console.log(`speed ${s > 0 ? "+" : ""}${s}: R/G ${r.rpg.toFixed(3)}  ${per.toFixed(2)} runs per unit per 650 PA (priced 1.50)`);
}
