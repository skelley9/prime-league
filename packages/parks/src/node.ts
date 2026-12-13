/** Node-only: load the real-park catalog from a data build. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FactorName, ParkSplits, RealPark } from "./similar.js";

/** Minimal CSV reader (quoted fields, doubled quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
}

function buildDir(): string | null {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const latest = join(root, "data/build/LATEST");
  if (!existsSync(latest)) return null;
  return join(root, "data/build", readFileSync(latest, "utf8").trim());
}

/** The park splits build (D-120): per park and decade, from play-by-play. */
interface SplitRow { park: string; decade: number; dir: { LF: number; CF: number; RF: number }; woba: Record<"LHB" | "RHB" | "LHP" | "RHP", number>; hrHand: Record<"LHB" | "RHB" | "LHP" | "RHP", number> }
function loadSplits(): Map<string, SplitRow> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const latest = join(root, "data/build/splits/LATEST");
  if (!existsSync(latest)) return new Map();
  const doc = JSON.parse(readFileSync(join(root, "data/build/splits", readFileSync(latest, "utf8").trim(), "park_splits.json"), "utf8")) as { rows: SplitRow[] };
  return new Map(doc.rows.map((r) => [`${r.park}|${r.decade / 10}`, r]));
}

/**
 * A park's splits as factors: field and hand ratios times its overall HR and
 * run factors. Run value scales about as the square of on-base value, so a
 * hand's wOBA ratio enters squared.
 */
function splitsOf(r: SplitRow, f: Record<FactorName, number>): ParkSplits {
  return {
    LF: f.HR * r.dir.LF, CF: f.HR * r.dir.CF, RF: f.HR * r.dir.RF,
    LHB: f.R * r.woba.LHB ** 2, RHB: f.R * r.woba.RHB ** 2, LHP: f.R * r.woba.LHP ** 2, RHP: f.R * r.woba.RHP ** 2,
    HRL: f.HR * r.hrHand.LHB, HRR: f.HR * r.hrHand.RHB,
  };
}

const COLS: Record<FactorName, string> = { R: "pf_R", HR: "pf_HR", "2B": "pf_2B", "3B": "pf_3B", "1B": "pf_1B", K: "pf_K", BB: "pf_BB" };

/**
 * Real parks by decade (a park's seasons within one decade, games-weighted),
 * spans with at least `minGames` games.
 */
export function loadParkCatalog(dir = buildDir(), minGames = 150): RealPark[] {
  if (!dir) return [];
  const names = new Map(parseCsv(readFileSync(join(dir, "parks.csv"), "utf8")).map((r) => [r.parkkey!, { name: r.parkname!, city: r.city }]));
  const groups = new Map<string, { key: string; league: string; years: number[]; games: number; sum: Record<FactorName, number> }>();
  for (const r of parseCsv(readFileSync(join(dir, "park_factors.csv"), "utf8"))) {
    const g = Number(r.games), y = Number(r.year);
    if (!(g > 0)) continue;
    const id = `${r.park}|${Math.floor(y / 10)}|${r.league}`;
    let x = groups.get(id);
    if (!x) { x = { key: r.park!, league: r.league!, years: [], games: 0, sum: { R: 0, HR: 0, "2B": 0, "3B": 0, "1B": 0, K: 0, BB: 0 } }; groups.set(id, x); }
    x.years.push(y); x.games += g;
    for (const k of Object.keys(COLS) as FactorName[]) x.sum[k] += g * Math.log(Number(r[COLS[k]]));
  }
  const out: RealPark[] = [];
  const splits = loadSplits();
  for (const [id, x] of groups) {
    if (x.games < minGames) continue;
    const nm = names.get(x.key);
    out.push({
      // One row per park-decade: the key names both (D-121), e.g. NYC14-1950.
      key: `${x.key}-${Number(id.split("|")[1]) * 10}${x.league === "nel" ? "n" : ""}`, name: nm?.name ?? x.key, city: nm?.city || undefined, league: x.league === "nel" ? "nel" : "mlb",
      from: Math.min(...x.years), to: Math.max(...x.years), games: x.games,
      f: Object.fromEntries((Object.keys(COLS) as FactorName[]).map((k) => [k, Math.exp(x.sum[k] / x.games)])) as Record<FactorName, number>,
    });
    const sp = x.league === "nel" ? undefined : splits.get(id.split("|").slice(0, 2).join("|"));
    if (sp) out[out.length - 1]!.s = splitsOf(sp, out[out.length - 1]!.f);
  }
  return out.sort((a, b) => a.key.localeCompare(b.key) || a.from - b.from);
}
