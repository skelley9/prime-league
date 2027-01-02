/** What the game has once its files are in, straight from the data build: for the tests that play leagues with real players. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TeamIndex } from "@prime/draft";
import { buildDir, loadSpread, loadTeams } from "@prime/draft/node";
import { loadParkCatalog } from "@prime/parks/node";
import type { WebCard } from "../src/data/layout.js";
import type { GameData } from "../src/data/load.js";
import { shipped } from "../src/data/pack.js";

const dir = buildDir();
/** One of the data build's card pools, as precise as the build has it. */
export const built = (name: "season_pool" | "prime_pool"): WebCard[] => JSON.parse(readFileSync(join(dir!, `${name}.json`), "utf8")).cards as WebCard[];

export function gameData(): GameData {
  const season = shipped(built("season_pool")), envs: GameData["envs"] = {};
  for (const f of readdirSync(join(dir!, "packs"))) { const p = JSON.parse(readFileSync(join(dir!, "packs", f), "utf8")); envs[p.year] = p.leagues; }
  return { meta: { dataset: "t", cards: season.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season, stray: [], teams: new TeamIndex(loadTeams(dir!)), envs, parks: loadParkCatalog(dir!), spread: loadSpread(dir!)! };
}
