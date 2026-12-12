/**
 * A real season on the real pool: auto-filled clubs, full schedule, playing-time
 * cap and fatigue as the league sets them. Prints scoring, playing-time spread
 * and how often the manager had to break a rule.
 *
 *   pnpm --filter @prime/season bench -- [--mode season|prime] [--clubs 12] [--games 162] [--cap 1.1] [--fatigue on] [--seed 1] [--minpa 4800] [--minip 1200] [--dupes perClub|perLeague]
 */
import { autoFill, DEFAULT_RULES, Pool, repriceForSim, STYLES, translateCards, type Card } from "@prime/draft";
import { loadPool, loadSpread } from "@prime/draft/node";
import { loadPack } from "../../validation/src/pack.js";
import { ctxFor } from "../../validation/src/replay.js";
import { clubCards, paBudget, outsBudget, runSeason, table, type SeasonClub } from "../src/index.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const mode = arg("mode", "season") as "season" | "prime";
const nClubs = Number(arg("clubs", "12"));
const games = Number(arg("games", "162"));
const cap = Number(arg("cap", "1.1"));
const fatigue = arg("fatigue", "on") === "on";
const seed = arg("seed", "1");
const minPa = Number(arg("minpa", "4800"));
const minIp = Number(arg("minip", "1200"));
// perClub (Standard, D-096): rival clubs may share a player; perLeague: one club each.
const dupes = arg("dupes", "perClub");

const loaded = loadPool(mode);
if (!loaded) throw new Error("No data build found. Run: pnpm etl");
// Era translation into the modern league's talent spread (D-098); --translate off plays raw ratios.
const cards = arg("translate", "on") === "on" ? translateCards(loaded.pool.cards, loadSpread()!, "ref") : loaded.pool.cards;
const pack = loadPack(2019);
const ctx = ctxFor(pack.leagues.AL!);
// --price sim: re-priced by the engine in this environment, with the league's playing-time rules (D-085, D-094).
const price = arg("price", "sim");
const t1 = Date.now();
const pool = price === "sim"
  ? new Pool(repriceForSim(cards, ctx, { runsPerGame: pack.leagues.AL!.rPerG, teams: nClubs, curve: [0.5, 3.6, 0.03], usage: { cap, games, rotation: 5 } }), loaded.teams)
  : new Pool(cards, loaded.teams);
if (price === "sim") console.log(`repriced ${pool.cards.length} cards in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
const taken = new Set<string>();
const clubs: SeasonClub[] = [];
for (let i = 0; i < nClubs; i++) {
  const style = STYLES[i % STYLES.length]!;
  const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id: style.id }], seed: `${seed}:${i}`, taken,
    rules: { ...DEFAULT_RULES, salaryCurve: [0.5, 3.6, 0.03], minPa, minOuts: minIp * 3, usage: { cap, games, rotation: 5 } } });
  for (const n of fill.notes.filter((n) => n.startsWith("Couldn't"))) console.log(`  ${style.id}: ${n}`);
  if (dupes === "perLeague") for (const p of fill.picks) taken.add(p.card.person);
  clubs.push({ id: style.id.slice(0, 4).toUpperCase() + i, name: style.name, roster: clubCards(style.id + i, fill.picks.map((p) => p.card)) });
}
const t0 = Date.now();
const settings = { games, seriesLength: 3, dh: true, usageCap: cap, fatigue, platoon: true, rotation: 5 };
const st = runSeason({ clubs, settings, seed, context: ctx });
const secs = (Date.now() - t0) / 1000;
const cards = new Map<string, Card>(clubs.flatMap((c) => c.roster.map((k) => [k.id, k] as const)));
const t = table(st);
const rpg = t.reduce((s, r) => s + r.rs, 0) / (st.games.length * 2);
console.log(`${st.games.length} games in ${secs.toFixed(1)}s; ${rpg.toFixed(2)} runs per team-game; cap ${cap}, fatigue ${fatigue ? "on" : "off"}`);
for (const r of t) console.log(`  ${r.club.padEnd(7)} ${String(r.w).padStart(3)}-${String(r.l).padEnd(3)} ${String(r.rs).padStart(4)}-${r.ra}`);
const bat = Object.entries(st.bat).map(([id, b]) => ({ c: cards.get(id)!, ...b })).sort((a, b) => b.PA - a.PA);
const line = (b: (typeof bat)[number]) => `${b.c.name} ${b.c.year} (real ${b.c.pa} PA, budget ${Math.round(paBudget(b.c, { cap, games }))}): ${b.PA} PA, ${b.GS} GS`;
console.log("most PA:"); for (const b of bat.slice(0, 3)) console.log("  " + line(b));
const over = bat.filter((b) => Number.isFinite(paBudget(b.c, { cap, games })) && b.PA > paBudget(b.c, { cap, games }) + 5);
console.log(`hitters past budget by 5+ PA: ${over.length}`); for (const b of over.slice(0, 5)) console.log("  " + line(b));
const small = bat.filter((b) => (b.c.pa ?? 0) < 120);
console.log(`cards with <120 real PA: ${small.length}`); for (const b of small.slice(0, 5)) console.log("  " + line(b));
const pit = Object.entries(st.pit).map(([id, p]) => ({ c: cards.get(id)!, ...p })).sort((a, b) => b.outs - a.outs);
console.log("most innings:"); for (const p of pit.slice(0, 3)) console.log(`  ${p.c.name} ${p.c.year} (real ${p.c.ip} IP, budget ${(outsBudget(p.c, { cap, games }) / 3).toFixed(0)}): ${(p.outs / 3).toFixed(1)} IP, ${p.GS} GS`);
const kinds = new Map<string, number>();
for (const [, , note] of st.log) { const k = note.replace(/^.*?(rests|rationed|spot start|three days|past his|starts tired)/, "$1"); kinds.set(k.slice(0, 22), (kinds.get(k.slice(0, 22)) ?? 0) + 1); }
console.log("manager log:", [...kinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}: ${v}`).join("; "));
if (argv.includes("--why")) {
  const by = new Map<string, number>();
  for (const [, club, note] of st.log) {
    const m = note.match(/^(.*) plays past his playing-time cap: no one else can play (\w+)/) ?? note.match(/^(.*) (pitches) past/);
    if (m) { const k = `${club} ${m[2]} ${m[1]}`; by.set(k, (by.get(k) ?? 0) + 1); }
  }
  for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${v} ${k}`);
}
for (const id of arg("show", "").split(",").filter(Boolean)) {
  const c = clubs.find((k) => k.id === id)!;
  console.log(id);
  for (const k of c.roster) {
    const b = st.bat[k.id], p = st.pit[k.id];
    console.log(`  ${k.pos.padEnd(3)} ${k.name} ${k.year} pa ${k.pa} ip ${k.ip ?? 0} posG ${JSON.stringify(k.posG)} war ${k.war.toFixed(1)} $${k.salary} -> ${b ? b.PA + " PA " + b.GS + " GS" : ""} ${p ? (p.outs / 3).toFixed(0) + " IP " + p.GS + " GS" : ""}`);
  }
}
