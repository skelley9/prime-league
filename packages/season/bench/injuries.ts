/**
 * Injuries (D-113): how many per club-season, how long, and what they cost.
 * Same clubs and seeds with injuries on and off.
 *
 *   npx tsx --conditions @prime/source packages/season/bench/injuries.ts --seeds 4
 */
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
import { clubCards, runSeason, table, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const seeds = Number(arg("seeds", "4"));
const games = 162, cap = 1.25, curve: [number, number, number] = [0.5, 3.6, 0.03];
const loaded = loadPool("season")!;
const cards = translateCards(loaded.pool.cards, loadSpread()!, "ref");
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
const usage = { cap, games, rotation: 5 };
const pool = new Pool(repriceForSim(cards, ctx, { runsPerGame: pack.leagues.AL!.rPerG, teams: 12, curve, usage }), loaded.teams);

let n = 0, pit = 0, clubSeasons = 0, long = 0, season = 0, days = 0, runsOn = 0, runsOff = 0, gamesOn = 0, gamesOff = 0, swing = 0;
const lens: number[] = [];
for (let s = 1; s <= seeds; s++) {
  const clubs: SeasonClub[] = [];
  for (let i = 0; i < 12; i++) {
    const style = STYLES[i % STYLES.length]!;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${s}:${i}`, rules: { ...DEFAULT_RULES, salaryCurve: curve, minPa: 4800, minOuts: 3600, usage } });
    clubs.push({ id: `${style.id}#${i}`, name: style.name, roster: clubCards(style.id + i, fill.picks.map((p) => p.card)) });
  }
  const base = { games, seriesLength: 3, dh: true, usageCap: cap, fatigue: true, platoon: true, rotation: 5 };
  const off = runSeason({ clubs, settings: base, seed: String(s), context: ctx });
  const on = runSeason({ clubs, settings: { ...base, injuries: true }, seed: String(s), context: ctx });
  const last = on.games.at(-1)!.day;
  for (const x of on.injuries ?? []) {
    n++;
    if (x.id.split("@")[0] && clubs.some((c) => c.roster.some((k) => k.id === x.id && k.pit && k.pos === "P"))) pit++;
    const d = Math.min(x.until, last + 1) - x.day - 1;
    lens.push(d); days += d;
    if (d >= 25) long++;
    if (x.until - x.day > 300) season++;
  }
  clubSeasons += 12;
  const tOn = new Map(table(on).map((r) => [r.club, r.w])), tOff = new Map(table(off).map((r) => [r.club, r.w]));
  for (const [k, w] of tOn) swing += Math.abs(w - tOff.get(k)!);
  for (const r of on.standings) { runsOn += r.rs; gamesOn += r.w + r.l + r.t; }
  for (const r of off.standings) { runsOff += r.rs; gamesOff += r.w + r.l + r.t; }
}
lens.sort((a, b) => a - b);
console.log(`${clubSeasons} club-seasons: ${(n / clubSeasons).toFixed(1)} injuries per club (${(pit / clubSeasons).toFixed(1)} pitchers), median ${lens[Math.floor(lens.length / 2)]} game days out, ${(long / clubSeasons).toFixed(2)} of 25+ days, ${(season / clubSeasons).toFixed(2)} out for the season (torn ligaments and the like), ${(days / clubSeasons).toFixed(0)} player-days lost per club`);
console.log(`R/G off ${(runsOff / gamesOff).toFixed(2)} on ${(runsOn / gamesOn).toFixed(2)}; mean |wins on - wins off| ${(swing / clubSeasons).toFixed(1)} (season-to-season noise included)`);
