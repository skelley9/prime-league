/**
 * Style tournament: a first cut of the balance harness (PRODUCT.md section 3).
 *
 * Each replicate is a league: every auto-fill style drafts a club in a random
 * order (no person on two clubs), under the same cap, then every pair plays a
 * home-and-home series in one league environment. Reports each style's
 * win%, run differential and card wins, against the .470-.530 target.
 *
 *   pnpm balance:styles -- [--leagues 12] [--games 40] [--pack average | --pack 2019 --league AL] [--wildness 0.35] [--depth 100] [--json out.json]
 */
import { writeFileSync } from "node:fs";
import { Rng, simulateGame, type BullpenEntry, type BullpenRole, type PlayerCard, type TeamInput } from "@prime/engine";
import { assignPositions, autoFill, AVERAGE_SEASON, battingOrder, DEFAULT_RULES, Pool, repriceForSim, STYLES, summarize, type AutoFillResult, type Card } from "@prime/draft";
import { loadPool } from "@prime/draft/node";
import { loadPack } from "./pack.js";
import { ctxFor } from "./replay.js";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1]! : d; };
const leagues = Number(arg("leagues", "12"));
const games = Number(arg("games", "40"));
const wildness = Number(arg("wildness", "0.35"));
const depth = Number(arg("depth", "100"));
const only = arg("styles", "");

const loaded = loadPool("prime");
if (!loaded) throw new Error("No data build found. Run: pnpm etl");
// The world new leagues play in, the average season since 1947 (D-197), or a real season's.
const packName = arg("pack", "average"), real = packName === "average" ? null : loadPack(Number(packName)).leagues[arg("league", "AL")]!;
const ctx = real ? ctxFor(real) : AVERAGE_SEASON.context, rPerG = real ? real.rPerG : AVERAGE_SEASON.runsPerGame;
// --price card: the dataset's Prime Value and salary; --price sim: re-priced with the engine's own model in this environment (D-085).
const price = arg("price", "card");
const curve = arg("curve", "0.5,3,0.3").split(",").map(Number) as [number, number, number];
const rules = { ...DEFAULT_RULES, salaryCurve: curve };
const depthPool = depth > 0 ? loaded.pool.subset((c) => (c.careerG162 ?? 0) >= depth) : loaded.pool;
const styles = only ? STYLES.filter((s) => only.split(",").includes(s.id)) : STYLES;
// --env-teams: hitters are priced in the lineup this many clubs draft (D-088); 0 = linear weights, as in D-085.
const envTeams = Number(arg("env-teams", String(styles.length)));
const pool = price === "sim" ? new Pool(repriceForSim(depthPool.cards, ctx, { runsPerGame: rPerG, curve, teams: envTeams, priceList: argv.includes("--old-prices") ? 1 : 2, ...(argv.includes("--relief-leverage") ? { reliefLeverage: Number(arg("relief-leverage", "2")) } : {}) }), loaded.teams) : depthPool;

const POS_CODE: Record<string, number> = { C: 2, "1B": 3, "2B": 4, "3B": 5, SS: 6, LF: 7, CF: 8, RF: 9, DH: 10 };
const ROLE: Record<string, BullpenRole> = { CL: "CL", RP1: "SU", RP2: "SU", RP3: "MR", RP4: "MR", RP5: "MR", RP6: "LR", RP7: "LR" };

const player = (c: Card): PlayerCard => ({
  id: c.id, name: `${c.name} ${c.year}`, bats: c.bats, throws: c.throws,
  bat: c.bat ? { rates: c.bat.rates, base: c.bat.base, speed: c.bat.speed, sbAtt: c.bat.sbAtt, sbSucc: c.bat.sbSucc, gidp: null } : null,
  pit: c.pit ? { rates: c.pit.rates, base: c.pit.base, startOuts: c.pit.startOuts ?? null, reliefOuts: c.pit.reliefOuts ?? null, bfPerOut: c.pit.bfPerOut } : null,
});

interface Club { style: string; fill: AutoFillResult; lineup: TeamInput["lineup"]; rotation: PlayerCard[]; bullpen: BullpenEntry[]; cardWins: number }

function club(style: string, fill: AutoFillResult, seed: string): Club {
  const group = (g: string) => fill.picks.filter((p) => p.slot.group === g);
  const placed = assignPositions(group("lineup").map((p) => p.card), { dh: true });
  const order = battingOrder({ hitters: placed.map((p) => p.card), style: "modern", seed, wildness: 0 });
  const posOf = new Map(placed.map((p) => [p.card.id, p.pos]));
  return {
    style, fill,
    lineup: order.map((o) => ({ player: player(o.card), pos: POS_CODE[posOf.get(o.card.id)!]! })),
    rotation: group("rotation").map((p) => player(p.card)),
    bullpen: [...group("closer"), ...group("bullpen")].map((p) => ({ player: player(p.card), role: ROLE[p.slot.id] ?? "MR", weight: 1 })),
    cardWins: fill.picks.reduce((s, p) => s + (p.slot.group === "bench" ? 0.25 : 1) * p.wins, 0),
  };
}

const team = (c: Club, game: number): TeamInput => ({
  id: c.style.slice(0, 3).toUpperCase(), lineup: c.lineup, startingPitcher: c.rotation[game % c.rotation.length]!, bullpen: c.bullpen,
});

type Row = { w: number; l: number; rs: number; ra: number; cardWins: number; payroll: number; firsts: number; n: number };
const table = new Map<string, Row>(styles.map((s) => [s.id, { w: 0, l: 0, rs: 0, ra: 0, cardWins: 0, payroll: 0, firsts: 0, n: 0 }]));
const clubRows: Record<string, unknown>[] = [];
const t0 = Date.now();
let played = 0;

for (let lg = 0; lg < leagues; lg++) {
  const rng = new Rng(`tourney:${lg}`);
  const order = styles.map((s) => s.id).sort(() => rng.next() - 0.5);
  const taken = new Set<string>();
  const clubs: Club[] = [];
  for (const id of order) {
    const seed = `t${lg}:${id}`;
    const fill = autoFill({ pool, teams: loaded.teams, styles: [{ id }], seed, wildness, taken, rules });
    for (const p of fill.picks) taken.add(p.card.person);
    clubs.push(club(id, fill, seed));
  }
  const wins = new Map<string, number>(clubs.map((c) => [c.style, 0]));
  const rec = new Map<string, { w: number; l: number; rs: number; ra: number }>(clubs.map((c) => [c.style, { w: 0, l: 0, rs: 0, ra: 0 }]));
  for (let i = 0; i < clubs.length; i++)
    for (let j = i + 1; j < clubs.length; j++)
      for (let g = 0; g < games; g++) {
        const [home, away] = g % 2 ? [clubs[i]!, clubs[j]!] : [clubs[j]!, clubs[i]!];
        const r = simulateGame({ home: team(home, g + lg), away: team(away, g + lg + 2), context: ctx, rules: { dh: true }, seed: `t${lg}:${i}:${j}:${g}` });
        played++;
        const hw = r.home.runs > r.away.runs;
        for (const [c, me, them, won] of [[home, r.home.runs, r.away.runs, hw], [away, r.away.runs, r.home.runs, !hw]] as const) {
          const row = table.get(c.style)!;
          row.rs += me; row.ra += them;
          const cr = rec.get(c.style)!;
          cr.rs += me; cr.ra += them;
          if (won) { row.w++; cr.w++; wins.set(c.style, wins.get(c.style)! + 1); } else { row.l++; cr.l++; }
        }
      }
  for (const c of clubs) {
    const g = (grp: string[]) => c.fill.picks.filter((p) => grp.includes(p.slot.group));
    const sm = summarize({ lineup: g(["lineup"]).map((p) => p.card), rotation: g(["rotation"]).map((p) => p.card) });
    const r = rec.get(c.style)!;
    clubRows.push({
      league: lg, style: c.style, w: r.w, l: r.l, rs: r.rs, ra: r.ra,
      hitWins: g(["lineup"]).reduce((s, p) => s + p.wins, 0), benchWins: g(["bench"]).reduce((s, p) => s + p.wins, 0),
      rotWins: g(["rotation"]).reduce((s, p) => s + p.wins, 0), penWins: g(["closer", "bullpen"]).reduce((s, p) => s + p.wins, 0),
      grades: sm.grades, hr600: sm.hr600, obp: sm.obp, rotK9: sm.rotK9, rotBB9: sm.rotBB9,
      decades: sm.decades, payroll: c.fill.payroll,
    });
    const row = table.get(c.style)!;
    row.cardWins += c.cardWins; row.payroll += c.fill.payroll; row.n++;
  }
  const best = Math.max(...wins.values());
  const firsts = [...wins].filter(([, w]) => w === best);
  for (const [s] of firsts) table.get(s)!.firsts += 1 / firsts.length;
  process.stderr.write(`league ${lg + 1}/${leagues} done (${played.toLocaleString()} games, ${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
}

const rows = [...table].map(([id, r]) => {
  const n = r.w + r.l;
  const pct = r.w / n;
  return {
    id, name: STYLES.find((s) => s.id === id)!.name, pct, se: Math.sqrt(0.25 / n),
    rdPerG: (r.rs - r.ra) / n, cardWins: r.cardWins / r.n, payroll: r.payroll / r.n, firsts: r.firsts / leagues,
    inBand: pct >= 0.47 && pct <= 0.53,
  };
}).sort((a, b) => b.pct - a.pct);

console.log(`\nStyle tournament: ${leagues} leagues x ${styles.length} clubs, ${games} games per pair, ${played.toLocaleString()} games, ${real ? `${packName} ${arg("league", "AL")}` : "all-time average"} environment, wildness ${wildness}, pool depth ${depth}, ${price} prices${price === "sim" ? `, curve ${curve.join("/")}, lineup env ${envTeams} clubs` : ""}`);
console.log(`${"Style".padEnd(20)}${"W%".padStart(6)}${"±".padStart(6)}${"RD/G".padStart(7)}${"Card W".padStart(8)}${"Payroll".padStart(9)}${"1st".padStart(6)}  Target .470-.530`);
for (const r of rows)
  console.log(`${r.name.padEnd(20)}${r.pct.toFixed(3).slice(1).padStart(6)}${r.se.toFixed(3).slice(1).padStart(6)}${r.rdPerG.toFixed(2).padStart(7)}${r.cardWins.toFixed(1).padStart(8)}${("$" + r.payroll.toFixed(0) + "M").padStart(9)}${(r.firsts * 100).toFixed(0).padStart(5)}%  ${r.inBand ? "ok" : "OUT"}`);
const out = rows.filter((r) => !r.inBand).length;
console.log(`\n${out ? `${out} style(s) outside the band.` : "Every style inside the band."} Spread ${(rows[0]!.pct - rows[rows.length - 1]!.pct).toFixed(3)}.`);
const json = arg("json", "");
if (json) writeFileSync(json, JSON.stringify({ leagues, games, wildness, depth, price, curve, pack: packName, played, rows, clubs: clubRows }, null, 2));
