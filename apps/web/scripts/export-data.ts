/**
 * Export the latest data build for the browser (D-097): compact card pools,
 * the club-season index, league environments and the real-park catalog.
 *
 *   pnpm --filter @prime/web data        # writes apps/web/public/data/
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDir } from "@prime/draft/node";
import { loadParkCatalog } from "@prime/parks/node";
import { encodePool, type PackedPool, type WebCard } from "../src/data/compact.js";

const here = resolve(fileURLToPath(import.meta.url), "..");
const out = resolve(process.argv[2] ?? join(here, "../public/data"));
const dir = buildDir();
if (!dir) throw new Error("No data build found. Run: pnpm etl");
const dataset = readFileSync(join(dir, "..", "LATEST"), "utf8").trim();
mkdirSync(out, { recursive: true });

// Big files ship pre-gzipped (the app unpacks them with DecompressionStream),
// so the download is small on any static host, compressing or not.
const write = (name: string, value: unknown) => {
  const text = JSON.stringify(value);
  const gz = name.endsWith(".gz");
  writeFileSync(join(out, name), gz ? gzipSync(text, { level: 9 }) : text);
  console.log(`${name.padEnd(22)} ${(text.length / 1048576).toFixed(2).padStart(6)} MB  -> ${(gzipSync(text, { level: 9 }).length / 1048576).toFixed(2)} MB gzipped`);
};

const season = JSON.parse(readFileSync(join(dir, "season_pool.json"), "utf8")).cards as WebCard[];
const prime = JSON.parse(readFileSync(join(dir, "prime_pool.json"), "utf8")).cards as WebCard[];
const persons = new Map<string, number>();
const personRows: PackedPool["persons"] = [];
write("pool-season.json.gz", encodePool(season, { dataset, mode: "season", persons, personRows }));
// Peak cards share the season file's people (every person has a season card).
const packedPrime = encodePool(prime, { dataset, mode: "prime", persons, personRows: [...personRows] });
if (packedPrime.persons.length !== personRows.length) throw new Error("a Peak card's person has no season card");
write("pool-prime.json.gz", { ...packedPrime, persons: [] });

const teams = JSON.parse(readFileSync(join(dir, "teams.json"), "utf8")).teams as Record<string, unknown>[];
write("teams.json.gz", teams.map(({ br, retro, ...t }) => t));

// League environments: every season the data build has a pack for.
const packs: Record<string, unknown> = {};
for (const f of readdirSync(join(dir, "packs")).filter((f) => f.endsWith(".json")).sort()) {
  const p = JSON.parse(readFileSync(join(dir, "packs", f), "utf8"));
  packs[p.year] = Object.fromEntries(Object.entries(p.leagues as Record<string, Record<string, unknown>>).map(([lg, l]) => [lg, {
    rates: l.rates, pitRates: l.pitRates, pitcherBatRates: l.pitcherBatRates, roePerBipOut: l.roePerBipOut, wpPbBkPerPA: l.wpPbBkPerPA,
    sbPerPA: l.sbPerPA, gidpPerPA: l.gidpPerPA, startOuts: l.startOuts, reliefOutsPerApp: l.reliefOutsPerApp, bfPerOut: l.bfPerOut, rPerG: l.rPerG, dh: l.dh,
  }]));
}
write("environments.json", packs);

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const catalog = loadParkCatalog(dir).map((p) => [p.key, p.name, p.city ?? "", p.league, p.from, p.to, p.games, r3(p.f.R), r3(p.f.HR), r3(p.f["2B"]), r3(p.f["3B"]), r3(p.f["1B"]), r3(p.f.K), r3(p.f.BB)]);
write("parks.json", catalog);
write("meta.json", { dataset, cards: season.length, peak: prime.length, people: personRows.length, teams: teams.length, parks: catalog.length, environments: Object.keys(packs).map(Number) });
