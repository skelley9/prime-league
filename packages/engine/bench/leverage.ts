/**
 * Leverage by role (D-108): how many wins a run saved is worth when it is
 * saved by the starter, the closer, the setup men or the middle and long
 * men. One club's pitchers in a group get better (fewer hits, walks and
 * homers, more strikeouts); the same seeds are played with and without.
 * Sim value prices a run the same wherever it is saved; this measures what
 * the engine's manager makes of it.
 *   npx tsx --conditions @prime/source packages/engine/bench/leverage.ts [games]
 */
import { simulateGame, type LeagueContext, type PlayerCard, type TeamInput } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";
const N = Number(process.argv[2] ?? 6000);
const ctx = CTX_2019 as LeagueContext;

function better(p: PlayerCard): PlayerCard {
  const r = [...p.pit!.rates] as number[];
  // K BB HBP 1B 2B 3B HR OUT
  r[0]! *= 1.3; r[1]! *= 0.75; r[3]! *= 0.9; r[4]! *= 0.88; r[6]! *= 0.7;
  const sum = r.slice(0, 7).reduce((a, b) => a + b, 0);
  r[7] = 1 - sum;
  return { ...p, pit: { ...p.pit!, rates: r as unknown as NonNullable<PlayerCard["pit"]>["rates"] } };
}
type Group = "none" | "SP" | "CL" | "SU" | "MR+LR" | "pen";
function team(g: Group): TeamInput {
  const t = avgTeam("H", ctx);
  if (g === "SP") t.startingPitcher = better(t.startingPitcher);
  t.bullpen = t.bullpen.map((b) => (g === "pen" || g === b.role || (g === "MR+LR" && (b.role === "MR" || b.role === "LR")) ? { ...b, player: better(b.player) } : b));
  return t;
}
function play(g: Group) {
  let w = 0, ra = 0;
  for (let i = 0; i < N; i++) {
    const r = simulateGame({ away: avgTeam("A", ctx), home: team(g), context: ctx, rules: { dh: true }, seed: `lv${i}` });
    if (r.winner === "home") w++;
    ra += r.away.runs;
  }
  return { wpct: w / N, rag: ra / N };
}
const base = play("none");
console.log(`base: W% ${base.wpct.toFixed(4)}  RA/G ${base.rag.toFixed(3)}`);
for (const g of ["SP", "CL", "SU", "MR+LR", "pen"] as Group[]) {
  const x = play(g);
  const runs = (base.rag - x.rag) * 162, wins = (x.wpct - base.wpct) * 162;
  console.log(`${g.padEnd(6)} runs saved/162 ${runs.toFixed(1)}  wins/162 ${wins.toFixed(2)}  runs per win ${(runs / wins).toFixed(1)}`);
}
