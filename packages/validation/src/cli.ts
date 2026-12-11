/**
 * Validation harness CLI.
 *
 *   pnpm validate                      # quick suite, compare with baseline
 *   pnpm validate -- --suite full --reps 30
 *   pnpm validate -- --years 1927,1968 --set eraWeight=1
 *   pnpm validate -- --update-baseline # write validation/baselines/<suite>.json
 *
 * Exit code 1 when a gated metric regresses past its tolerance vs the baseline
 * (or, with --enforce-targets, when any gated metric is outside its band).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildDir, loadPack, loadSuites, REPO_ROOT } from "./pack.js";
import { replaySeason } from "./replay.js";
import { computeMetrics, type SeasonMetrics } from "./metrics.js";
import type { EngineConfig } from "@prime/engine";

interface Target { path: string; label: string; min?: number; max: number; tolerance: number; gate: boolean }

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function get(obj: unknown, path: string): number {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], obj) as number;
}

function parseOverrides(): Partial<EngineConfig> {
  const out: Record<string, unknown> = {};
  process.argv.forEach((a, i) => {
    if (a === "--set") {
      const [k, v] = process.argv[i + 1]!.split("=");
      out[k!] = v!.includes(",") ? v!.split(",").map(Number) : Number(v);
    }
  });
  return out as Partial<EngineConfig>;
}

/** Ratio metrics are judged by distance from 1 (or band); others by absolute value. */
function badness(t: Target, v: number): number {
  if (v === null || Number.isNaN(v)) return 0;
  if (t.min !== undefined) return v < t.min ? t.min - v : v > t.max ? v - t.max : 0;
  return Math.abs(v);
}
function inBand(t: Target, v: number): boolean {
  if (v === null || Number.isNaN(v)) return true;
  return t.min !== undefined ? v >= t.min && v <= t.max : Math.abs(v) <= t.max;
}

function aggregate(ms: SeasonMetrics[], t: Target): number {
  const vals = ms.map((m) => get(m, t.path)).filter((v) => v !== null && !Number.isNaN(v));
  if (!vals.length) return NaN;
  if (t.min !== undefined) return vals.reduce((a, b) => a + b, 0) / vals.length;
  // Root-mean-square across seasons for error metrics: bias in either direction counts.
  return Math.sqrt(vals.reduce((a, b) => a + b * b, 0) / vals.length);
}

const fmt = (v: number) => (v === null || Number.isNaN(v) ? "n/a" : Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(4));

async function main() {
  const suite = arg("suite") ?? "quick";
  const suites = loadSuites();
  const years = arg("years") ? arg("years")!.split(",").map(Number) : suites[suite];
  if (!years) throw new Error(`unknown suite ${suite}`);
  const reps = Number(arg("reps") ?? (suite === "quick" ? 20 : 30));
  const seed = arg("seed") ?? "validation";
  const config = parseOverrides();
  const targets: Target[] = JSON.parse(readFileSync(join(REPO_ROOT, "validation", "targets.json"), "utf8")).metrics;
  const dir = buildDir();

  const results: SeasonMetrics[] = [];
  for (const y of years) {
    const pack = loadPack(y, dir);
    const sim = replaySeason(pack, { reps, seed, config });
    const m = computeMetrics(pack, sim, sim.homeWins);
    results.push(m);
    const L = m.league;
    console.log(
      `${y}: ${m.games} g x${reps} in ${(m.ms / 1000).toFixed(1)}s | R/G ${L.rpgSim.toFixed(2)} vs ${L.rpgReal.toFixed(2)} (${L.rpgErrPct.toFixed(1)}%)` +
        ` | K ${L.kErrPct.toFixed(1)}% BB ${L.bbErrPct.toFixed(1)}% HR ${L.hrErrPct.toFixed(1)}%` +
        ` | team RS/RA RMSE ${m.team.rsRmse162.toFixed(0)}/${m.team.raRmse162.toFixed(0)}` +
        ` | OBP/SLG MAE ${m.batters.obpMae.toFixed(3)}/${m.batters.slgMae.toFixed(3)} | ERA MAE ${m.pitchers.eraMae.toFixed(2)}` +
        ` | SB ${L.sbRatio.toFixed(2)} SH ${L.shRatio.toFixed(2)} GIDP ${L.gidpRatio?.toFixed(2) ?? "n/a"} homeW ${L.homeWinPctSim.toFixed(3)}` +
        `\n      dist: runs SD ${m.dist.runsSdSim.toFixed(2)} vs ${m.dist.runsSdReal.toFixed(2)} | shutout ${(m.dist.shutoutSim * 100).toFixed(1)}% vs ${(m.dist.shutoutReal * 100).toFixed(1)}%` +
        ` | 10+ ${(m.dist.tenPlusSim * 100).toFixed(1)}% vs ${(m.dist.tenPlusReal * 100).toFixed(1)}% | 1-run ${(m.dist.oneRunSim * 100).toFixed(1)}% vs ${(m.dist.oneRunReal * 100).toFixed(1)}%` +
        ` | 5+ margin ${(m.dist.blowout5Sim * 100).toFixed(1)}% vs ${(m.dist.blowout5Real * 100).toFixed(1)}%`,
    );
  }

  const summary: Record<string, number> = {};
  for (const t of targets) summary[t.path] = aggregate(results, t);

  const baselinePath = join(REPO_ROOT, "validation", "baselines", `${suite}.json`);
  const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;

  const rows: string[] = [];
  let regressions = 0;
  let outOfBand = 0;
  rows.push("| Metric | Value | Target | In band | Baseline | Change |", "|---|---:|---:|:---:|---:|---|");
  for (const t of targets) {
    const v = summary[t.path]!;
    const ok = inBand(t, v);
    if (t.gate && !ok) outOfBand++;
    const b = baseline?.summary?.[t.path];
    let change = "";
    if (b !== undefined && b !== null) {
      const delta = badness(t, v) - badness(t, b);
      if (t.gate && delta > t.tolerance) {
        regressions++;
        change = `REGRESSED (+${fmt(delta)})`;
      } else change = delta < -t.tolerance / 4 ? "improved" : "same";
    }
    const band = t.min !== undefined ? `${t.min}..${t.max}` : `<= ${t.max}`;
    rows.push(`| ${t.label}${t.gate ? "" : " (diag)"} | ${fmt(v)} | ${band} | ${ok ? "yes" : "no"} | ${b === undefined ? "" : fmt(b)} | ${change} |`);
  }
  const table = rows.join("\n");
  console.log(`\nSuite '${suite}' (${years.join(", ")}), ${reps} reps, dataset ${dir.split("/").pop()}\n`);
  console.log(table);

  const record = {
    suite, years, reps, seed, config, dataset: dir.split("/").pop(), engine: "0.1.0",
    created: new Date().toISOString(), summary, seasons: results,
  };
  const runDir = join(REPO_ROOT, "validation", "runs");
  mkdirSync(runDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(join(runDir, `${suite}-${stamp}.json`), JSON.stringify(record, null, 2));
  writeFileSync(join(runDir, `${suite}-latest.md`), renderMarkdown(record, table));

  if (flag("update-baseline")) {
    mkdirSync(join(REPO_ROOT, "validation", "baselines"), { recursive: true });
    writeFileSync(baselinePath, JSON.stringify({ suite, years, reps, seed, dataset: record.dataset, created: record.created, summary }, null, 2) + "\n");
    writeFileSync(join(REPO_ROOT, "validation", "baselines", `${suite}.md`), renderMarkdown(record, table));
    console.log(`\nbaseline written: ${baselinePath}`);
  }
  console.log(`\n${regressions} regression(s) vs baseline; ${outOfBand} gated metric(s) outside target band.`);
  if (regressions > 0 && !flag("no-gate")) process.exit(1);
  if (flag("enforce-targets") && outOfBand > 0) process.exit(1);
}

function renderMarkdown(rec: { suite: string; years: number[]; reps: number; dataset?: string; created: string; seasons: SeasonMetrics[] }, table: string): string {
  const lines = [
    `# Validation: ${rec.suite} suite`,
    "",
    `Dataset \`${rec.dataset}\`, ${rec.reps} replays per season, generated ${rec.created}.`,
    "Each season is replayed game by game with the real schedule, parks, DH usage, starting lineups and starting pitchers; the engine decides everything else.",
    "",
    "## Summary (RMS across seasons for errors, mean for ratios)",
    "",
    table,
    "",
    "## Per season",
    "",
    "| Season | R/G sim | R/G real | K% err | BB% err | HR% err | RS RMSE/162 | RA RMSE/162 | OBP MAE | SLG MAE | ERA MAE | SB ratio | SH ratio | GIDP ratio | Home W% |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...rec.seasons.map((m) =>
      `| ${m.year} | ${m.league.rpgSim.toFixed(2)} | ${m.league.rpgReal.toFixed(2)} | ${m.league.kErrPct.toFixed(1)} | ${m.league.bbErrPct.toFixed(1)} | ${m.league.hrErrPct.toFixed(1)} | ${m.team.rsRmse162.toFixed(1)} | ${m.team.raRmse162.toFixed(1)} | ${m.batters.obpMae.toFixed(4)} | ${m.batters.slgMae.toFixed(4)} | ${m.pitchers.eraMae.toFixed(3)} | ${m.league.sbRatio.toFixed(2)} | ${m.league.shRatio.toFixed(2)} | ${m.league.gidpRatio?.toFixed(2) ?? "n/a"} | ${m.league.homeWinPctSim.toFixed(3)} |`,
    ),
    "",
    "The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.",
    "",
  ];
  return lines.join("\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
