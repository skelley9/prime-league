/**
 * Strikeout pitchers vs control pitchers in the engine (D-108): two starters
 * with the same runs allowed per batter by linear weights, one missing bats
 * and walking people, one pitching to contact without walks. Do they go as
 * deep and win as often? Same seeds.
 *   npx tsx --conditions @prime/source packages/engine/bench/pitch-style.ts [games]
 */
import { simulateGame, type LeagueContext, type PlayerCard } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";
const N = Number(process.argv[2] ?? 8000);
const ctx = CTX_2019 as LeagueContext;
const LW = [-0.29, 0.32, 0.35, 0.47, 0.77, 1.04, 1.4, -0.27];
const lw = (r: number[]) => r.reduce((t, x, i) => t + x * LW[i]!, 0);
function variant(p: PlayerCard, k: number, bb: number): PlayerCard {
  const r = [...p.pit!.rates] as number[];
  r[0]! *= k; r[1]! *= bb;
  // Balance runs with the hits on balls in play: scale 1B/2B/3B until LW matches the original.
  const target = lw(p.pit!.rates as unknown as number[]);
  let lo = 0.5, hi = 1.5;
  for (let it = 0; it < 50; it++) {
    const m = (lo + hi) / 2, q = [...r];
    q[3]! *= m; q[4]! *= m; q[5]! *= m; q[7] = 1 - q.slice(0, 7).reduce((a, b) => a + b, 0);
    if (lw(q) > target) hi = m; else lo = m;
  }
  r[3]! *= lo; r[4]! *= lo; r[5]! *= lo; r[7] = 1 - r.slice(0, 7).reduce((a, b) => a + b, 0);
  return { ...p, pit: { ...p.pit!, rates: r as unknown as NonNullable<PlayerCard["pit"]>["rates"] } };
}
for (const [name, k, bb] of [["average", 1, 1], ["power (K x1.4, BB x1.3)", 1.4, 1.3], ["control (K x0.8, BB x0.6)", 0.8, 0.6]] as const) {
  let w = 0, ra = 0, outs = 0, pitches = 0;
  for (let i = 0; i < N; i++) {
    const home = avgTeam("H", ctx);
    home.startingPitcher = variant(home.startingPitcher, k, bb);
    const r = simulateGame({ away: avgTeam("A", ctx), home, context: ctx, rules: { dh: true }, seed: `ps${i}` });
    if (r.winner === "home") w++;
    ra += r.away.runs;
    const sp = r.home.pitching.find((p) => p.id === "H-sp")!;
    outs += sp.outs; pitches += sp.pitches;
  }
  console.log(`${name.padEnd(28)} W% ${(w / N).toFixed(4)}  RA/G ${(ra / N).toFixed(3)}  SP outs ${(outs / N).toFixed(2)}  pitches ${(pitches / N).toFixed(1)}`);
}
