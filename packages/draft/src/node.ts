/** Node-only loaders: read the pools and the team index from the latest data build. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "./pool.js";
import { TeamIndex } from "./teams.js";
import type { Card, TeamSeason } from "./types.js";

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
