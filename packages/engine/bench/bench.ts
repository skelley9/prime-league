import { simulateGame } from "../src/index.js";
import { avgTeam, CTX_2019 } from "../test/helpers.js";

const n = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 20000);
const t0 = performance.now();
let runs = 0, pa = 0, hr = 0, k = 0, bb = 0, sb = 0, cs = 0, gidp = 0, sf = 0, h = 0, ab = 0, home = 0, cg = 0, pitchers = 0, extra = 0;
for (let g = 0; g < n; g++) {
  const r = simulateGame({ away: avgTeam("A", CTX_2019), home: avgTeam("H", CTX_2019), context: CTX_2019, rules: { dh: true }, seed: `b${g}` });
  runs += r.away.runs + r.home.runs;
  if (r.winner === "home") home++;
  if (r.innings > 9) extra++;
  for (const t of [r.away, r.home]) {
    for (const b of t.batting) { pa += b.PA; hr += b.HR; k += b.SO; bb += b.BB; sb += b.SB; cs += b.CS; gidp += b.GIDP; sf += b.SF; h += b.H; ab += b.AB; }
    pitchers += t.pitching.length;
    if (t.pitching.length === 1) cg++;
  }
}
const ms = performance.now() - t0;
const c = CTX_2019.rates;
console.log(`${n} games in ${ms.toFixed(0)} ms = ${(n / (ms / 1000)).toFixed(0)} games/s`);
console.log(`R/G ${(runs / 2 / n).toFixed(3)}  home W% ${(home / n).toFixed(3)}  extra ${(extra / n).toFixed(3)}  PA/G ${(pa / 2 / n).toFixed(2)}`);
console.log(`K% ${(k / pa).toFixed(4)} (ctx ${c[0]!.toFixed(4)})  BB% ${(bb / pa).toFixed(4)} (ctx ${c[1]!.toFixed(4)})  HR% ${(hr / pa).toFixed(4)} (ctx ${c[6]!.toFixed(4)})  AVG ${(h / ab).toFixed(3)}`);
console.log(`SB/G ${(sb / 2 / n).toFixed(3)} CS/G ${(cs / 2 / n).toFixed(3)} GIDP/PA ${(gidp / pa).toFixed(4)} SF/G ${(sf / 2 / n).toFixed(3)}  pitchers/team-G ${(pitchers / 2 / n).toFixed(2)}  CG% ${(cg / 2 / n).toFixed(3)}`);
