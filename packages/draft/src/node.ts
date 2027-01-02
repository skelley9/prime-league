/** Node-only loaders: read the pools and the team index from the latest data build. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "./pool.js";
import { TeamIndex } from "./teams.js";
import type { Card, TeamSeason } from "./types.js";
import { spreadTable, type SpreadTable } from "./translate.js";
import type { LeagueContext } from "@prime/engine";
import type { AverageSeason } from "./average.js";

export const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");

export function buildDir(root = REPO_ROOT): string | null {
  const latest = join(root, "data", "build", "LATEST");
  if (!existsSync(latest)) return null;
  const dir = join(root, "data", "build", readFileSync(latest, "utf8").trim());
  return existsSync(join(dir, "prime_pool.json")) ? dir : null;
}

export type PoolMode = "prime" | "season";

/** Every club-season, with the code of the park it called home (D-208), from the build's team_park_factors.csv. */
export function loadTeams(dir: string): TeamSeason[] {
  const teams = JSON.parse(readFileSync(join(dir, "teams.json"), "utf8")).teams as TeamSeason[];
  const file = join(dir, "team_park_factors.csv");
  if (!existsSync(file)) return teams;
  const [head, ...lines] = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const cols = head!.split(","), at = (k: string) => cols.indexOf(k), y = at("year"), t = at("team_retro"), p = at("park");
  const parks = new Map(lines.map((l) => l.split(",")).map((f) => [`${f[y]}|${f[t]}`, f[p]!]));
  return teams.map((x) => { const parkId = parks.get(`${x.year}|${x.retro ?? x.id}`); return parkId ? { ...x, parkId } : x; });
}

const cache = new Map<string, { pool: Pool; teams: TeamIndex }>();

/** Prime League (one card per person) or Any Season (every season). Null when there is no build. */
export function loadPool(mode: PoolMode = "prime", dir = buildDir()): { pool: Pool; teams: TeamIndex } | null {
  if (!dir) return null;
  const key = `${dir}|${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const teams = new TeamIndex(loadTeams(dir));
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

const OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"];

/**
 * How pitchers hit, by "year|league": the lines of everyone who pitched in at
 * least half his games, whatever the league's rule (a DH league's few are its
 * emergencies). `sf`: sacrifice flies per plate appearance, everyone's.
 */
function atBat(dir: string): Map<string, { n: number; rates: number[]; sf: number }> {
  const pitched = new Map(table(dir, "pitching_seasons.csv").map((r) => [`${r.playerID}|${r.yearID}`, Number(r.G) || 0]));
  const by = new Map<string, { t: number[]; pa: number; sf: number }>();
  for (const b of table(dir, "batting_seasons.csv")) {
    const k = `${b.yearID}|${b.lgID}`;
    const g = by.get(k) ?? by.set(k, { t: OUTCOMES.map(() => 0), pa: 0, sf: 0 }).get(k)!;
    g.pa += Number(b.PAr) || 0; g.sf += Number(b.SF) || 0;
    if ((pitched.get(`${b.playerID}|${b.yearID}`) ?? 0) < 0.5 * Math.max(1, Number(b.G) || 0)) continue;
    OUTCOMES.forEach((o, i) => { g.t[i]! += Number(b[`n_${o}`]) || 0; });
  }
  return new Map([...by].map(([k, g]) => { const n = g.t.reduce((a, b) => a + b, 0); return [k, { n, rates: n > 0 ? g.t.map((x) => x / n) : [], sf: g.pa > 0 ? g.sf / g.pa : 0 }]; }));
}

/** Hits over at-bats, from a league's rates per plate appearance. */
const battingAverage = (r: readonly number[], sf: number) => (r[3]! + r[4]! + r[5]! + r[6]!) / (1 - r[1]! - r[2]! - sf);

/** One real league-season as a world to play in (D-201). `avg`: its batting average, for a person choosing. */
export interface LeagueSeason { year: number; lg: string; dh: boolean; runsPerGame: number; avg: number; context: LeagueContext }

/**
 * Every league-season of the build (`league_contexts.csv`), rounded as the
 * replay packs are (packs.py), so a season that has a pack reads the same.
 * Where pitchers hardly batted (the DH), they bat as pitchers did in the
 * nearest season they did: a league that turns the DH off in 2025 gets the
 * National League pitchers of 2021, not average hitters.
 */
export function leagueSeasons(dir = buildDir()): LeagueSeason[] | null {
  if (!dir || !existsSync(join(dir, "league_contexts.csv"))) return null;
  const r = (x: number, nd: number) => Math.round(x * 10 ** nd) / 10 ** nd;
  const lines = atBat(dir), rows = table(dir, "league_contexts.csv");
  const real = rows.filter((c) => c.dh !== "True" && (lines.get(`${c.year}|${c.lg}`)?.n ?? 0) >= 200).map((c) => ({ year: Number(c.year), lg: c.lg! }));
  return rows.map((c) => {
    const year = Number(c.year), lg = c.lg!, num = (k: string, nd = 6) => (c[k] === "" ? null : r(Number(c[k]), nd));
    const rates = OUTCOMES.map((o) => num(`r_${o}`)!), pitRates = OUTCOMES.map((o) => num(`p_${o}`)!);
    // One side's record of hit batters or home runs missing (the Negro Leagues of 1925): the other side's stands in for it.
    for (const i of [2, 6]) {
      if (!rates[i] && pitRates[i]) { rates[i] = pitRates[i]!; rates[7] = r(rates[7]! - pitRates[i]!, 6); }
      else if (pitRates[i]! < rates[i]! / 2) { pitRates[7] = r(pitRates[7]! + pitRates[i]! - rates[i]!, 6); pitRates[i] = rates[i]!; }
    }
    const far = (x: { year: number; lg: string }) => Math.abs(x.year - year) + (x.lg === lg ? 0 : 0.5), near = real.reduce((b, x) => (far(x) < far(b) ? x : b), real[0]!);
    return {
      year, lg, dh: c.dh === "True", runsPerGame: num("r_per_g", 4)!, avg: r(battingAverage(rates, lines.get(`${year}|${lg}`)?.sf ?? 0), 5),
      context: {
        rates, pitRates, pitcherBatRates: lines.get(`${near.year}|${near.lg}`)!.rates.map((x) => r(x, 6)),
        roePerBipOut: num("roe_per_bipout")!, wpPbBkPerPA: num("wp_pb_bk_per_pa")!, sbPerPA: num("sb_per_pa")!, gidpPerPA: num("gidp_per_pa"),
        startOuts: num("start_outs", 3)!, reliefOutsPerApp: num("relief_outs_per_app", 3)!, bfPerOut: num("bf_per_out", 4)!,
      },
    };
  });
}

/**
 * The average AL and NL season of a span of years, every league-season counted
 * once (D-197). `AVERAGE_SEASON` is this for 1947 to 2025.
 */
export function averageSeason(from = 1947, to = 2025, dir = buildDir()): AverageSeason | null {
  if (!dir || !existsSync(join(dir, "league_contexts.csv"))) return null;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const ctx = table(dir, "league_contexts.csv").filter((r) => (r.lg === "AL" || r.lg === "NL") && Number(r.year) >= from && Number(r.year) <= to);
  const avg = (k: string) => mean(ctx.filter((r) => r[k] !== "").map((r) => Number(r[k])).filter(Number.isFinite));
  // Pitchers at bat, in the league-seasons without a DH.
  const lines = atBat(dir), shares = ctx.filter((r) => r.dh !== "True").map((r) => lines.get(`${r.year}|${r.lg}`)).filter((x) => x && x.n >= 50).map((x) => x!.rates);
  return {
    from, to, seasons: ctx.length, runsPerGame: avg("r_per_g"),
    battingAverage: mean(ctx.map((r) => battingAverage(OUTCOMES.map((o) => Number(r[`r_${o}`])), lines.get(`${r.year}|${r.lg}`)?.sf ?? 0))),
    context: {
      rates: OUTCOMES.map((o) => avg(`r_${o}`)), pitRates: OUTCOMES.map((o) => avg(`p_${o}`)),
      pitcherBatRates: shares.length ? OUTCOMES.map((_, i) => mean(shares.map((s) => s[i]!))) : undefined,
      roePerBipOut: avg("roe_per_bipout"), wpPbBkPerPA: avg("wp_pb_bk_per_pa"), sbPerPA: avg("sb_per_pa"), gidpPerPA: avg("gidp_per_pa"),
      startOuts: avg("start_outs"), reliefOutsPerApp: avg("relief_outs_per_app"), bfPerOut: avg("bf_per_out"),
    },
  };
}
