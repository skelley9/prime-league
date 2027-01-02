/**
 * Export the latest data build for the browser (D-097): compact card pools,
 * the club-season index, every league-season's scoring and the real-park catalog.
 *
 *   pnpm --filter @prime/web data        # writes apps/web/public/data/
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAttrScale } from "@prime/draft";
import { buildDir, leagueSeasons, loadSpread, loadTeams } from "@prime/draft/node";
import { leaguesIn } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { encodePool, type PackedPool, type WebCard } from "../src/data/compact.js";
import type { Env } from "../src/data/load.js";
import { CITY_POP } from "../src/data/places.js";

const here = resolve(fileURLToPath(import.meta.url), "..");
const out = resolve(process.argv[2] ?? join(here, "../public/data"));
const dir = buildDir();
if (!dir) throw new Error("No data build found. Run: pnpm etl");
const dataset = readFileSync(join(dir, "..", "LATEST"), "utf8").trim();
mkdirSync(out, { recursive: true });

// Plain JSON: static hosts (and the artifact host) compress text on the way
// out. The app still unpacks a gzipped file if a host serves one as-is.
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
// The display-only stat lines and fielding grades ship as a second file, so
// neither file passes a static host's per-file limit (32 MiB on the artifact host).
const packedSeason = encodePool(season, { dataset, mode: "season", persons, personRows });
const { line, pline, def, fld, ...core } = packedSeason.cols;
write("pool-season.json", { ...packedSeason, cols: core });
write("pool-season-lines.json", { dataset, n: packedSeason.n, cols: { line, pline, def, fld } });
// Peak cards share the season file's people (every person has a season card).
const packedPrime = encodePool(prime, { dataset, mode: "prime", persons, personRows: [...personRows] });
if (packedPrime.persons.length !== personRows.length) throw new Error("a Peak card's person has no season card");
write("pool-prime.json", { ...packedPrime, persons: [] });

const teams = loadTeams(dir);
// The letters a scoreboard uses (NYY) go along where they aren't the club's id (NYA).
write("teams.json", teams.map(({ br, retro, ...t }) => (br && br !== t.id ? { ...t, br } : t)));

// The scoring of every league-season a league can play in (D-201). A season with a replay pack keeps the pack's
// numbers (the same to the sixth decimal): leagues under way were priced and played on them.
const packs = new Map<number, Record<string, Env>>();
for (const f of readdirSync(join(dir, "packs")).filter((f) => f.endsWith(".json"))) {
  const p = JSON.parse(readFileSync(join(dir, "packs", f), "utf8"));
  packs.set(p.year, p.leagues);
}
const envs: Record<string, Record<string, Env>> = {};
for (const x of leagueSeasons(dir)!) {
  if (!leaguesIn(x.year).some((l) => l.lg === x.lg)) continue;
  const p = packs.get(x.year)?.[x.lg], c = p ?? { ...x.context, rPerG: x.runsPerGame };
  (envs[x.year] ??= {})[x.lg] = {
    rates: c.rates, pitRates: c.pitRates!, pitcherBatRates: p && !p.dh ? p.pitcherBatRates : x.context.pitcherBatRates!, roePerBipOut: c.roePerBipOut, wpPbBkPerPA: c.wpPbBkPerPA,
    sbPerPA: c.sbPerPA, gidpPerPA: c.gidpPerPA ?? null, startOuts: c.startOuts, reliefOutsPerApp: c.reliefOutsPerApp, bfPerOut: c.bfPerOut, rPerG: c.rPerG, avg: x.avg, dh: x.dh,
  };
}
console.log(`league-seasons: ${Object.values(envs).reduce((n, l) => n + Object.keys(l).length, 0)}`);
write("environments.json", envs);

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const catalog = loadParkCatalog(dir).map((p) => [p.key, p.name, p.city ?? "", p.league, p.from, p.to, p.games, r3(p.f.R), r3(p.f.HR), r3(p.f["2B"]), r3(p.f["3B"]), r3(p.f["1B"]), r3(p.f.K), r3(p.f.BB),
  // Splits (D-120): LF, CF, RF home runs; LHB, RHB, LHP, RHP run value; HR for LHB, RHB. Empty where there's no play-by-play.
  ...(p.s ? [r3(p.s.LF), r3(p.s.CF), r3(p.s.RF), r3(p.s.LHB), r3(p.s.RHB), r3(p.s.LHP), r3(p.s.RHP), r3(p.s.HRL), r3(p.s.HRR)] : [])]);
console.log(`parks: ${catalog.length}, with splits ${catalog.filter((r) => r.length > 14).length}`);
write("parks.json", catalog);
// Talent spread by league and decade, for era translation (D-098).
const spread = loadSpread(dir);
if (!spread) throw new Error("talent_spread.csv missing from the build");
const r4 = (xs?: number[]) => xs?.map((x) => Math.round(x * 1e4) / 1e4);
const shrink = (g: Record<string, { bat?: number[]; pit?: number[] }>) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { bat: r4(v.bat), pit: r4(v.pit) }]));
write("spread.json", { ref: { bat: r4(spread.ref.bat), pit: r4(spread.ref.pit) }, groups: shrink(spread.groups), decades: shrink(spread.decades) });
write("meta.json", { dataset, cards: season.length, peak: prime.length, people: personRows.length, teams: teams.length, parks: catalog.length, environments: Object.keys(envs).map(Number), attrs: buildAttrScale(season) });

// U.S. places with elevation and game-time weather (D-099), loaded only when
// someone opens the town picker. One tab-separated line per place inside JSON:
// kind, name, state, lat, lon, elev ft, pop, temp F, humidity, day temp F,
// prevailing wind mph, wind from (deg), avg wind mph, station index, station km, near (ZIPs).
const placesRoot = resolve(here, "../../../data/build/places");
const placesVersion = readFileSync(join(placesRoot, "LATEST"), "utf8").trim();
const placesDoc = JSON.parse(readFileSync(join(placesRoot, placesVersion, "places.json"), "utf8")) as { version: string; stations: unknown[][]; places: (string | number)[][] };
const r2 = (x: number) => Math.round(x * 100) / 100;
const placeLines = placesDoc.places.map((r) => {
  const row = r.slice();
  row[3] = r2(r[3] as number); row[4] = r2(r[4] as number);
  if (row[1]!.toString().includes("\t") || row[1]!.toString().includes("\n")) throw new Error(`bad place name ${row[1]}`);
  return row.join("\t");
});
write("places.json", { version: placesDoc.version, stations: placesDoc.stations.map((s) => [s[1], s[2]]), rows: placeLines.join("\n") });
// The cities CPU clubs can call home (D-196): about 55 KB, so placing them never waits on the whole town list.
const cityLines = placeLines.filter((l) => { const f = l.split("\t"); return f[0] === "p" && Number(f[6]) >= CITY_POP; });
write("cities.json", { version: placesDoc.version, stations: placesDoc.stations.map((s) => [s[1], s[2]]), rows: cityLines.join("\n") });
console.log(`cities: ${cityLines.length} of ${placeLines.length} places`);
