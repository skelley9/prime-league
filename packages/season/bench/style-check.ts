/**
 * Playing-time pricing check (D-094): for each shortfall setting, re-price the
 * real pool, auto-fill 12 clubs in 12 styles for several seeds, play full
 * seasons, and report wins by style, how often a manager had to play someone
 * past his budget, and how well priced value predicts wins.
 *
 *   pnpm --filter @prime/season exec tsx --conditions @prime/source bench/style-check.ts -- --seeds 6 --shortfall "1,1,0.7;1.5,2,1"
 */
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { benchEnv } from "./env.js";
import { calibrate, clubCards, createSeason, runSeason, simDays, table, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const dupes = arg("dupes", "perClub");
const seeds = Number(arg("seeds", "6"));
const cap = Number(arg("cap", "1.25"));
const games = 162;
const configs = arg("shortfall", "1,1,0.7").split(";").map((s) => s.split(",").map(Number) as [number, number, number]);
const curve = arg("curve", "0.5,3.6,0.03").split(",").map(Number) as [number, number, number];

const loaded = loadPool("season");
if (!loaded) throw new Error("No data build found. Run: pnpm etl");
// Era translation into the modern league's talent spread (D-098).
const cards = arg("translate", "on") === "on" ? translateCards(loaded.pool.cards, loadSpread()!, "ref") : loaded.pool.cards;
const { ctx, rPerG } = benchEnv();
// --old-prices: starters priced as they were before D-197.
const priceList = argv.includes("--old-prices") ? 1 : 2;
const usage = { cap, games, rotation: 5 };

for (const [bat, starter, reliever] of configs) {
  const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: rPerG, teams: 12, curve, usage, priceList, shortfall: { bat, starter, reliever } }), loaded.teams);
  const wins = new Map<string, number[]>();
  let past = 0, teamGames = 0, runs = 0;
  const xs: number[] = [], ys: number[] = [], xp: number[][] = [];
  for (let s = 1; s <= seeds; s++) {
    const taken = new Set<string>();
    const clubs: SeasonClub[] = [];
    const value = new Map<string, number>();
    const parts = new Map<string, number[]>();
    for (let i = 0; i < 12; i++) {
      const style = STYLES[i % STYLES.length]!;
      const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${s}:${i}`, taken,
        rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
      if (dupes === "perLeague") for (const p of fill.picks) taken.add(p.card.person);
      const id = `${style.id}#${i}`;
      clubs.push({ id, name: style.name, roster: clubCards(style.id + i, fill.picks.map((p) => p.card)) });
      value.set(id, fill.picks.filter((p) => p.slot.group !== "bench").reduce((t, p) => t + p.wins, 0));
      const part = (f: (g: string) => boolean) => fill.picks.filter((p) => f(p.slot.group)).reduce((t, p) => t + p.wins, 0);
      parts.set(id, [part((g) => g !== "bench" && g !== "rotation" && g !== "bullpen" && g !== "closer"), part((g) => g === "rotation"), part((g) => g === "bullpen" || g === "closer"), part((g) => g === "bench")]);
    }
    const settings = { games, seriesLength: 3, dh: true, usageCap: cap, fatigue: true, platoon: true, rotation: 5 };
    // --calib: score like the environment, as a new web league does (D-158).
    const st = argv.includes("--calib")
      ? (() => { const t = createSeason({ clubs, settings, seed: String(s) }); t.calib = calibrate(t, { clubs, context: ctx }); return simDays(t, { clubs, context: ctx, days: Infinity, splits: false }); })()
      : runSeason({ clubs, settings, seed: String(s), context: ctx });
    for (const r of table(st)) {
      const k = r.club.split("#")[0]!;
      wins.set(k, [...(wins.get(k) ?? []), r.w]);
      xs.push(value.get(r.club)!); ys.push(r.w); xp.push(parts.get(r.club)!);
      runs += r.rs; teamGames += r.w + r.l;
    }
    past += st.log.filter(([, , n]) => n.includes("past his playing-time")).length;
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mx = mean(xs), my = mean(ys);
  const cov = xs.reduce((t, x, i) => t + (x - mx) * (ys[i]! - my), 0), vx = xs.reduce((t, x) => t + (x - mx) ** 2, 0), vy = ys.reduce((t, y) => t + (y - my) ** 2, 0);
  const rows = [...wins].map(([k, w]) => [k, mean(w)] as const).sort((a, b) => b[1] - a[1]);
  const spread = Math.sqrt(mean(rows.map(([, w]) => (w - 81) ** 2)));
  console.log(`shortfall bat ${bat} starter ${starter} reliever ${reliever}: R/G ${(runs / teamGames).toFixed(2)}, past-budget notes per team-game ${(past / teamGames).toFixed(3)}, value~wins r ${(cov / Math.sqrt(vx * vy)).toFixed(2)}, slope ${(cov / vx).toFixed(2)} W per value-win, style RMS ${spread.toFixed(1)}`);
  console.log("   " + rows.map(([k, w]) => `${k} ${w.toFixed(1)}`).join(" | "));
  // Wins bought per priced win, by roster part (D-101): least squares of wins on
  // lineup, rotation, bullpen and bench value. A part above the others is underpriced.
  const b = ols(xp, ys);
  console.log(`   wins per priced win: lineup ${b[1]!.toFixed(2)} | rotation ${b[2]!.toFixed(2)} | bullpen ${b[3]!.toFixed(2)} | bench ${b[4]!.toFixed(2)} (n ${ys.length}; mean priced wins ${[0, 1, 2, 3].map((j) => mean(xp.map((x) => x[j]!)).toFixed(1)).join("/")})`);
}

/** Ordinary least squares with an intercept (normal equations, Gaussian elimination). */
function ols(X: number[][], y: number[]): number[] {
  const rows = X.map((x) => [1, ...x]);
  const k = rows[0]!.length;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k + 1 }, (_, j) => (j < k ? rows.reduce((t, r) => t + r[i]! * r[j]!, 0) : rows.reduce((t, r, n) => t + r[i]! * y[n]!, 0))));
  for (let i = 0; i < k; i++) {
    let p = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[p]![i]!)) p = r;
    [A[i], A[p]] = [A[p]!, A[i]!];
    for (let r = 0; r < k; r++) if (r !== i) { const f = A[r]![i]! / A[i]![i]!; for (let c = i; c <= k; c++) A[r]![c]! -= f * A[i]![c]!; }
  }
  return A.map((r, i) => r[k]! / r[i]!);
}
