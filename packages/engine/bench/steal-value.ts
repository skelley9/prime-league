/**
 * Run value of base stealing in the engine (D-170): an average lineup whose
 * every hitter attempts steals at a card rate `sbAtt` with success `succ`,
 * against the same lineup that never runs, on the same seeds. Fits the runs
 * a stolen base gains and a caught stealing costs, per attempt, and how many
 * attempts the engine makes against sim value's count (times on first x
 * sbAtt). simvalue.ts prices steals with these numbers.
 *   npx tsx --conditions @prime/source packages/engine/bench/steal-value.ts [games]
 */
import { simulateGame, type LeagueContext } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";

const N = Number(process.argv[2] ?? 20000);

function play(sbAtt: number, succ: number): { rpg: number; pa: number; att: number; onFirst: number } {
  let runs = 0, pa = 0, att = 0, onFirst = 0;
  for (let g = 0; g < N; g++) {
    const away = avgTeam("A", CTX_2019), home = avgTeam("H", CTX_2019);
    for (const s of away.lineup) s.player = { ...s.player, bat: { ...s.player.bat!, speed: 0, sbAtt, sbSucc: succ } };
    const r = simulateGame({ away, home, context: CTX_2019 as LeagueContext, rules: { dh: true }, seed: `st${g}` });
    runs += r.away.runs;
    for (const b of r.away.batting) {
      pa += b.PA;
      att += b.SB + b.CS;
      onFirst += b.BB + b.HBP + b.H - b["2B"] - b["3B"] - b.HR;
    }
  }
  return { rpg: runs / N, pa: pa / N, att: att / N, onFirst: onFirst / N };
}

const base = play(0, 0.7);
console.log(`no steals: R/G ${base.rpg.toFixed(3)}`);
const pts: { succ: number; perAtt: number; ratio: number }[] = [];
for (const succ of [0.5, 0.65, 0.8, 0.95]) {
  const sbAtt = 0.2;
  const r = play(sbAtt, succ);
  const perAtt = (r.rpg - base.rpg) / r.att;
  // Attempts the engine makes per (times on first x sbAtt), sim value's count.
  const ratio = r.att / (r.onFirst * sbAtt);
  pts.push({ succ, perAtt, ratio });
  console.log(`succ ${succ}: ${r.att.toFixed(2)} attempts a game, ${perAtt.toFixed(3)} runs an attempt, ${ratio.toFixed(2)} attempts per priced attempt`);
}
// perAtt = gain * succ - cost * (1 - succ): a line in succ.
const n = pts.length, mx = pts.reduce((t, p) => t + p.succ, 0) / n, my = pts.reduce((t, p) => t + p.perAtt, 0) / n;
const slope = pts.reduce((t, p) => t + (p.succ - mx) * (p.perAtt - my), 0) / pts.reduce((t, p) => t + (p.succ - mx) ** 2, 0);
const cost = -(my - slope * mx), gain = slope - cost;
console.log(`a stolen base gains ${gain.toFixed(3)} runs, a caught stealing costs ${cost.toFixed(3)}; break-even ${(cost / (gain + cost)).toFixed(3)}; attempts ${(pts.reduce((t, p) => t + p.ratio, 0) / n).toFixed(2)} of priced`);
