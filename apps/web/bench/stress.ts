/**
 * Stress run: every game mode, random seeds and settings, two seasons each,
 * with invariants checked at every step. Fixed-seed tests hid bugs that only
 * some seeds show (D-167); this looks for them.
 *
 *   npx tsx --conditions @prime/source apps/web/bench/stress.ts --runs 3 [--mode standard] [--from 0] [--no-moves]
 *
 * Prints one line per run and every broken invariant; exits 1 if any broke.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Rng } from "@prime/engine";
import { TeamIndex, type Pool } from "@prime/draft";
import { buildDir, loadSpread } from "@prime/draft/node";
import { fromPreset, setPath, validate, withDefaults, type LeagueSettings } from "@prime/league";
import { loadParkCatalog } from "@prime/parks/node";
import { table } from "@prime/season";
import { decodePool, encodePool, type WebCard } from "../src/data/compact.js";
import type { GameData } from "../src/data/load.js";
import { analyze, races } from "../src/game/analytics.js";
import { cpuOffseason, createWorld, draftDone, dynCards, openDynastySeason, runCpuPicks } from "../src/game/dynasty.js";
import { nextSeason, recordBook, seasonRecord } from "../src/game/history.js";
import { canStart, cpuBuild, fillClub, newLeague, simPostAll, simulate, startSeason } from "../src/game/league.js";
import { edition } from "../src/game/media.js";
import { addDrop, freeAgents, propose, release, settle, signingWindow, suggestDeal, tradeWindow } from "../src/game/moves.js";
import type { LeagueSave } from "../src/game/model.js";
import { applyReal, realLeagues } from "../src/game/real.js";
import { environment, fits, leaguePool, personOf, slotsFor } from "../src/game/rules.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const RUNS = Number(arg("runs", "3")), FROM = Number(arg("from", "0")), ONLY = arg("mode", "");

const dir = buildDir();
if (!dir) throw new Error("No data build: run pnpm etl first.");
const cards = decodePool(JSON.parse(JSON.stringify(encodePool(JSON.parse(readFileSync(join(dir, "season_pool.json"), "utf8")).cards as WebCard[], { dataset: "t", mode: "season" }))));
const envs: GameData["envs"] = {};
for (const f of readdirSync(join(dir, "packs"))) { const p = JSON.parse(readFileSync(join(dir, "packs", f), "utf8")); envs[p.year] = p.leagues; }
const data: GameData = { meta: { dataset: "t", cards: cards.length, peak: 0, people: 0, teams: 0, parks: 0, environments: [] }, season: cards, teams: new TeamIndex(JSON.parse(readFileSync(join(dir, "teams.json"), "utf8")).teams), envs, parks: loadParkCatalog(dir), persons: [], spread: loadSpread(dir)! };
const leagues = realLeagues(data.teams).filter((l) => l.teams.length >= 4);

type Mode = "standard" | "solo" | "series" | "deadball" | "realseason" | "manager" | "dynasty" | "dynasty-real" | "dynasty-made";
const MODES: Mode[] = ["standard", "solo", "series", "deadball", "realseason", "manager", "dynasty", "dynasty-real", "dynasty-made"];

const problems: string[] = [];
let where = "";
const check = (ok: boolean, what: string) => { if (!ok) problems.push(`${where}: ${what}`); };

function settingsFor(mode: Mode, r: Rng): LeagueSettings {
  const pick = <T,>(a: T[]) => a[Math.floor(r.next() * a.length)]!;
  const preset = mode === "dynasty-real" || mode === "dynasty-made" ? "dynasty" : mode;
  let s = fromPreset(preset, "Stress");
  if (mode === "realseason" || mode === "manager" || mode === "dynasty-real") {
    const l = pick(leagues);
    const real = mode === "manager" ? "manage" : mode === "realseason" ? "join" : pick(["manage", "join"] as const);
    s = setPath(s, "real.mode", real);
    // People, CPU or a mix (D-171): one person, a few, or every club a person.
    const extra = pick([0, 0, 1, 2, l.teams.length - 1]);
    const order = [...l.teams].sort(() => r.next() - 0.5).map((t) => t.id);
    s = applyReal({ ...s, real: { ...s.real, mode: real, year: l.year, lg: l.lg, team: order[0]!, more: order.slice(1, 1 + extra) } }, data.teams);
  } else if (mode !== "series") {
    s = setPath(s, "basics.teams", pick([4, 6, 8, 10, 12, 16]));
  }
  // The settings screen's one-tap fix (D-091): too few clubs for the divisions means one table.
  if (s.basics.divisions > 0 && s.basics.teams / s.basics.divisions < 3) s = setPath(s, "basics.divisions", 0);
  if (mode === "dynasty-made") s = setPath(s, "dynasty.world", "created");
  if (mode !== "series") s = setPath(s, "season.games", pick([20, 30, 40]));
  if (!(mode === "realseason" || mode === "manager" || mode === "dynasty-real")) s = setPath(s, "basics.humanSeats", mode === "solo" ? 1 : Math.min(s.basics.teams, pick([1, 1, 2, 3])));
  s = setPath(s, "rules.injuries", r.chance(0.4));
  if (!(mode === "realseason" || mode === "manager" || mode === "dynasty-real")) s = setPath(s, "rules.dh", r.chance(0.6));
  if (mode === "standard" || mode === "solo") s = setPath(s, "economy.capType", pick(["hard", "soft"]));
  return withDefaults(s);
}

function poolFor(save: LeagueSave): Pool {
  const s = save.settings;
  return leaguePool([...data.season, ...dynCards(save)], s, environment(s, data.envs), data.teams, data.spread);
}

function checkRosters(save: LeagueSave, pool: Pool) {
  for (const c of save.clubs) {
    const ids = [...Object.values(c.slots), ...(c.farm ?? [])];
    check(ids.every((id) => pool.byId.has(id)), `${c.name} holds a card the pool doesn't have`);
    const ps = ids.map(personOf);
    check(new Set(ps).size === ps.length, `${c.name} carries one player twice`);
  }
  const cpu = save.clubs.filter((c) => !c.human).flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])].map(personOf));
  check(new Set(cpu).size === cpu.length, "two CPU clubs share a player");
  if (save.settings.pool.duplicates !== "perClub") {
    const all = save.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])].map(personOf));
    check(new Set(all).size === all.length, "a player is on two clubs in a one-club-per-player league");
  }
  const gone = new Set(save.dyn?.gone ?? []);
  check(save.clubs.every((c) => Object.values(c.slots).every((id) => !gone.has(personOf(id)))), "a retired player is on a roster");
  if (save.settings.real?.mode && save.settings.real.mode !== "off") {
    for (const c of save.clubs.filter((x) => x.real && !x.human)) for (const id of Object.values(c.slots)) {
      const k = pool.byId.get(id);
      if (k && !k.dyn && !tradedIn.has(k.person) && Math.abs(k.year - c.real!.year) > 5) check(false, `${c.name} carries ${k.name} ${k.year} from another era`);
    }
  }
}

const TOWNS = ["Harbor City", "Cedar Grove", "Signal Hill", "Copper Falls", "Riverbend", "Thunder Ridge", "Gaslight Hill", "Kettle Hill"];
const NICKS = ["Lamplighters", "Woodchoppers", "Owls"];
let movesMade = 0;
// Players the person traded to a real club: theirs to send from any era, not a fill from the wrong one.
const tradedIn = new Set<string>();
/** A person's mid-season moves, the way the Moves screen makes them: a found trade, an add/drop, a release. */
function makeMoves(save: LeagueSave, pool: Pool, r: Rng): LeagueSave {
  const me = save.clubs.find((c) => c.human && !c.real);
  if (!me) return save;
  const cpus = save.clubs.filter((c) => !c.human);
  if (cpus.length && tradeWindow(save).open) {
    for (const id of Object.values(me.slots).slice(0, 8)) {
      const to = cpus[Math.floor(r.next() * cpus.length)]!;
      const d = suggestDeal(save, pool, { from: me.id, to: to.id, give: [id], get: [], cash: 0 });
      if (!d) continue;
      const res = propose(save, pool, d);
      if ("save" in res && res.tx.status === "accepted") { save = res.save; movesMade++; for (const g of d.give) tradedIn.add(personOf(g)); break; }
    }
  }
  if (signingWindow(save).open) {
    const club = save.clubs.find((c) => c.id === me.id)!;
    const fa = freeAgents(save, pool, me.id), slots = slotsFor(save.settings, club);
    for (const id of Object.values(club.slots)) {
      const out = pool.byId.get(id), sl = slots.find((x) => club.slots[x.id] === id);
      const add = out && sl && fa.find((c) => fits(c, sl) && c.salary <= out.salary && c.person !== out.person);
      if (!add) continue;
      const res = addDrop(save, pool, me.id, add.id, id);
      if ("save" in res) { save = res.save; movesMade++; break; }
    }
    const club2 = save.clubs.find((c) => c.id === me.id)!;
    const last = Object.values(club2.slots).at(-1);
    if (last) { const res = release(save, pool, me.id, last); if ("save" in res) { save = res.save; movesMade++; } }
  }
  save = settle(save, pool);
  checkRosters(save, pool);
  return save;
}

function playSeason(save: LeagueSave, pool: Pool, r?: Rng): LeagueSave {
  const ok = canStart(save, pool);
  check(ok.ok, `can't start: ${JSON.stringify(ok.problems).slice(0, 300)}`);
  if (!ok.ok) return save;
  save = startSeason(save, pool, data);
  if (r) {
    save = simulate(save, pool, data, 10).save;
    save = makeMoves(save, pool, r);
  }
  save = simulate(save, pool, data, Infinity).save;
  check(save.phase === "post" || save.phase === "done", `phase ${save.phase} after the season`);
  const st = save.season!;
  const t = table(st);
  const games = save.settings.season.games;
  if (games > 0) check(t.every((r) => r.w + r.l === games), `a club didn't play ${games}: ${t.map((r) => r.w + r.l).join(",")}`);
  check(t.reduce((a, r) => a + r.w, 0) === t.reduce((a, r) => a + r.l, 0), "wins and losses don't balance");
  const bad = (o: Record<string, unknown>) => Object.values(o).some((v) => typeof v === "number" && !Number.isFinite(v));
  check(!Object.values(st.bat).some(bad) && !Object.values(st.pit).some(bad), "a stat line has NaN");
  const a = analyze(save, st, pool);
  check(!a.bat.some((x) => !Number.isFinite(x.war)) && !a.pit.some((x) => !Number.isFinite(x.war)), "a player's WAR is NaN");
  races(a);
  edition(save, pool);
  if (save.phase === "post") save = simPostAll(save, pool, data).save;
  check(save.phase === "done", `phase ${save.phase} after the playoffs`);
  recordBook(save, seasonRecord(save, pool));
  return save;
}

function run(mode: Mode, k: number) {
  const seed = `stress-${mode}-${k}`;
  where = `${mode} #${k}`;
  const r = new Rng(seed);
  const t0 = Date.now();
  const settings = settingsFor(mode, r);
  const errs = validate(settings).filter((i) => i.level === "error");
  check(!errs.length, `invalid settings: ${errs.map((e) => e.path).join(", ")}`);
  if (errs.length) return;
  const people = Array.from({ length: settings.basics.humanSeats }, (_, i) => ({ manager: `Stress ${i + 1}`, club: `${TOWNS[i % TOWNS.length]} ${NICKS[Math.floor(i / TOWNS.length) % NICKS.length]}` }));
  let save = newLeague({ settings, presetId: mode, people, data, seed });
  if (mode === "dynasty-made") save = createWorld(save, data);
  let pool = poolFor(save);
  // Every person's club fills itself, one after another (each fill sees the clubs before it).
  const fillMe = (sv: LeagueSave, tag: string) => {
    for (let i = 0; i < sv.clubs.length; i++) if (sv.clubs[i]!.human) { const c = fillClub(sv, i, pool, data.teams, { seed: `${seed}:${tag}:${i}` }).club; sv = { ...sv, clubs: sv.clubs.map((x, j) => (j === i ? c : x)) }; }
    return sv;
  };
  save = fillMe(save, "me");
  save = cpuBuild(save, pool, data.teams);
  checkRosters(save, pool);
  save = playSeason(save, pool, argv.includes("--no-moves") ? undefined : r);
  if (save.phase !== "done") return;
  // Season 2, the way the app opens it.
  if (settings.dynasty?.on) {
    save = openDynastySeason(save, pool, data);
    pool = poolFor(save);
    save = runCpuPicks(save, pool, true);
    check(draftDone(save), "rookie draft not done");
    save = cpuOffseason(save, pool, data.teams);
  } else {
    save = nextSeason(save, pool, { rebuildCpu: r.chance(0.5) });
    save = cpuBuild(save, pool, data.teams);
  }
  save = fillMe(save, "me2");
  checkRosters(save, pool);
  save = playSeason(save, pool);
  console.log(`${where.padEnd(18)} ${settings.basics.teams} clubs ${settings.basics.humanSeats} people ${settings.season.games} games ${settings.real?.mode !== "off" ? `${settings.real.year} ${settings.real.lg} ` : ""}${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

for (const mode of MODES.filter((m) => !ONLY || m === ONLY)) for (let k = FROM; k < FROM + RUNS; k++) {
  try { run(mode, k); } catch (e) { problems.push(`${where}: threw ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`); }
}
console.log(`\n${movesMade} moves made.`);
console.log(problems.length ? `\n${problems.length} problems:\n${problems.join("\n")}` : "\nNo problems.");
process.exit(problems.length ? 1 : 0);
