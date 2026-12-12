/**
 * Exhibition: two Prime League teams (each person's Prime card from prime_pool.json)
 * play in a chosen league environment. Prints one featured game (box score and
 * play-by-play) and a head-to-head summary over many seeded games, as JSON.
 *
 *   pnpm exhibition -- [--teams validation/exhibition/teams.json] [--games 1000] [--feature <seed>]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { simulateGame, type BullpenEntry, type Hand, type BullpenRole, type GameResult, type PlayerCard, type TeamInput } from "@prime/engine";
import { REPO_ROOT, buildDir, loadPack } from "./pack.js";
import { ctxFor } from "./replay.js";

interface PoolCard {
  id: string; person: string; name: string; year: number; bats: string; throws: string; pos: string; war: number; salary: number;
  bat?: { rates: number[]; base: number[]; speed: number; sbAtt: number; sbSucc: number };
  pit?: { rates: number[]; base: number[]; startOuts: number | null; reliefOuts: number | null; bfPerOut: number };
}
interface TeamSpec { id: string; name: string; lineup: [string, number][]; sp: string; bullpen: [string, BullpenRole][] }

const args = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1]! : d; };
const spec = JSON.parse(readFileSync(join(REPO_ROOT, arg("--teams", "validation/exhibition/teams.json")), "utf8"));
const games = Number(arg("--games", "1000"));
const pool: { cards: PoolCard[] } = JSON.parse(readFileSync(join(buildDir(), "prime_pool.json"), "utf8"));
// Rosters name people; each person plays his Prime card.
const byId = new Map(pool.cards.map((c) => [c.person, c]));

const toCard = (id: string): PlayerCard => {
  const c = byId.get(id);
  if (!c) throw new Error(`unknown card ${id}`);
  // "?" (not recorded) passes through: the engine applies no platoon split to it.
  const hand = (h: string) => (h === "L" || h === "B" || h === "R" ? h : "?") as Hand;
  return {
    id, name: `${c.name} ${c.year}`, bats: hand(c.bats), throws: c.throws === "B" ? "?" : hand(c.throws),
    bat: c.bat ? { rates: c.bat.rates, base: c.bat.base, speed: c.bat.speed, sbAtt: c.bat.sbAtt, sbSucc: c.bat.sbSucc, gidp: null } : null,
    pit: c.pit ? { rates: c.pit.rates, base: c.pit.base, startOuts: c.pit.startOuts, reliefOuts: c.pit.reliefOuts, bfPerOut: c.pit.bfPerOut } : null,
  };
};
const team = (t: TeamSpec): TeamInput => ({
  id: t.id,
  lineup: t.lineup.map(([id, pos]) => ({ player: toCard(id), pos })),
  startingPitcher: toCard(t.sp),
  bullpen: t.bullpen.map(([id, role]): BullpenEntry => ({ player: toCard(id), role, weight: 1 })),
});

const pack = loadPack(spec.context.pack);
const ctx = ctxFor(pack.leagues[spec.context.league]!);
const away = team(spec.away);
const home = team(spec.home);
const play = (seed: string, pbp = false): GameResult =>
  simulateGame({ away, home, context: ctx, rules: { dh: spec.context.dh }, seed, recordPlayByPlay: pbp });

let awayW = 0, homeW = 0, ties = 0, awayR = 0, homeR = 0;
const margins: Record<string, number> = {};
let featured: string | null = null;
for (let i = 0; i < games; i++) {
  const r = play(`exh:${i}`);
  awayR += r.away.runs; homeR += r.home.runs;
  if (r.winner === "away") awayW++; else if (r.winner === "home") homeW++; else ties++;
  const m = r.home.runs - r.away.runs;
  const key = String(Math.max(-8, Math.min(8, m)));
  margins[key] = (margins[key] ?? 0) + 1;
  // Feature the first game that is decided by one run after a late lead change.
  if (!featured && Math.abs(m) === 1) {
    const g = play(`exh:${i}`, true);
    let lead = 0, changes = 0, lateChange = false;
    let a = 0, h = 0;
    for (const e of g.pbp ?? []) {
      if (e.top) a += e.runs; else h += e.runs;
      const nl = Math.sign(h - a);
      if (nl !== 0 && nl !== lead) { if (lead !== 0) { changes++; if (e.inning >= 7) lateChange = true; } lead = nl; }
    }
    if (changes >= 2 && lateChange) featured = `exh:${i}`;
  }
}
const f = play(arg("--feature", featured ?? "exh:0"), true);
const ids: string[] = [spec.away, spec.home].flatMap((t: TeamSpec) => [...t.lineup.map(([id]) => id), t.sp, ...t.bullpen.map(([id]) => id)]);
const names = Object.fromEntries(ids.map((id) => { const c = byId.get(id)!; return [id, { name: c.name, year: c.year, pos: c.pos, war: c.war, salary: c.salary }]; }));
console.log(JSON.stringify({
  context: spec.context, teams: { away: spec.away.name, home: spec.home.name },
  series: { games, awayW, homeW, ties, awayRpg: awayR / games, homeRpg: homeR / games, margins },
  featured: { seed: f.seed, result: f }, names,
}));
