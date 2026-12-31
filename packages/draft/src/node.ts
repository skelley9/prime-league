/** Node-only loaders: read the pools and the team index from the latest data build. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "./pool.js";
import { TeamIndex } from "./teams.js";
import type { Card, TeamSeason } from "./types.js";
import { spreadTable, type SpreadTable } from "./translate.js";
import type { AverageSeason } from "./average.js";

export const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");

export function buildDir(root = REPO_ROOT): string | null {
  const latest = join(root, "data", "build", "LATEST");
  if (!existsSync(latest)) return null;
  const dir = join(root, "data", "build", readFileSync(latest, "utf8").trim());
  return existsSync(join(dir, "prime_pool.json")) ? dir : null;
}

export type PoolMode = "prime" | "season";

const cache = new Map<string, { pool: Pool; teams: TeamIndex }>();

/** Prime League (one card per person) or Any Season (every season). Null when there is no build. */
export function loadPool(mode: PoolMode = "prime", dir = buildDir()): { pool: Pool; teams: TeamIndex } | null {
  if (!dir) return null;
  const key = `${dir}|${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const teams = new TeamIndex(JSON.parse(readFileSync(join(dir, "teams.json"), "utf8")).teams as TeamSeason[]);
  const raw = JSON.parse(readFileSync(join(dir, mode === "prime" ? "prime_pool.json" : "season_pool.json"), "utf8"));
  const pool = new Pool(raw.cards as Card[], teams);
  const out = { pool, teams };
  cache.set(key, out);
  return out;
}

/** The talent-spread table (D-098) from the build's talent_spread.csv. */
export function loadSpread(dir = buildDir()): SpreadTable | null {
  if (!dir || !existsSync(join(dir, "talent_spread.csv"))) return null;
  const [head, ...lines] = readFileSync(join(dir, "talent_spread.csv"), "utf8").trim().split(/\r?\n/);
  const cols = head!.split(",");
  const at = (k: string) => cols.indexOf(k);
  const rows = lines.map((l) => l.split(",")).map((f) => ({ lgID: f[at("lgID")]!, dec: Number(f[at("dec")]), outcome: f[at("outcome")]!, v: Number(f[at("v")]), N: Number(f[at("N")]), side: f[at("side")]! }));
  return spreadTable(rows);
}

/** A CSV of the data build as rows of text, by column. None of its tables quote a field. */
function table(dir: string, file: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(dir, file), "utf8").trim().split(/\r?\n/);
  const cols = head!.split(",");
  return lines.map((l) => { const f = l.split(","); return Object.fromEntries(cols.map((c, i) => [c, f[i] ?? ""])); });
}

/**
 * The average AL and NL season of a span of years, every league-season counted
 * once (D-197). `AVERAGE_SEASON` is this for 1947 to 2025.
 */
export function averageSeason(from = 1947, to = 2025, dir = buildDir()): AverageSeason | null {
  if (!dir || !existsSync(join(dir, "league_contexts.csv"))) return null;
  const O = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"];
  const span = (r: Record<string, string>, year: string, lg: string) => (r[lg] === "AL" || r[lg] === "NL") && Number(r[year]) >= from && Number(r[year]) <= to;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const ctx = table(dir, "league_contexts.csv").filter((r) => span(r, "year", "lg"));
  const avg = (k: string) => mean(ctx.filter((r) => r[k] !== "").map((r) => Number(r[k])).filter(Number.isFinite));
  // Pitchers at bat, in the league-seasons without a DH: whoever pitched in at least half his games.
  const noDh = new Set(ctx.filter((r) => r.dh !== "True").map((r) => `${r.year}|${r.lg}`));
  const pitched = new Map(table(dir, "pitching_seasons.csv").map((r) => [`${r.playerID}|${r.yearID}`, Number(r.G) || 0]));
  const by = new Map<string, number[]>();
  for (const b of table(dir, "batting_seasons.csv")) {
    const k = `${b.yearID}|${b.lgID}`;
    if (!noDh.has(k) || (pitched.get(`${b.playerID}|${b.yearID}`) ?? 0) < 0.5 * Math.max(1, Number(b.G) || 0)) continue;
    const t = by.get(k) ?? by.set(k, O.map(() => 0)).get(k)!;
    O.forEach((o, i) => { t[i]! += Number(b[`n_${o}`]) || 0; });
  }
  const shares = [...by.values()].map((t) => { const n = t.reduce((a, b) => a + b, 0); return n >= 50 ? t.map((x) => x / n) : null; }).filter((x) => x !== null);
  return {
    from, to, seasons: ctx.length, runsPerGame: avg("r_per_g"),
    context: {
      rates: O.map((o) => avg(`r_${o}`)), pitRates: O.map((o) => avg(`p_${o}`)),
      pitcherBatRates: shares.length ? O.map((_, i) => mean(shares.map((s) => s[i]!))) : undefined,
      roePerBipOut: avg("roe_per_bipout"), wpPbBkPerPA: avg("wp_pb_bk_per_pa"), sbPerPA: avg("sb_per_pa"), gidpPerPA: avg("gidp_per_pa"),
      startOuts: avg("start_outs"), reliefOutsPerApp: avg("relief_outs_per_app"), bfPerOut: avg("bf_per_out"),
    },
  };
}
