/**
 * Replay a real season game by game: real schedule, parks, DH usage, starting
 * lineups and starting pitchers (Retrosheet game logs). The engine decides
 * everything that happens inside each game, including the bullpen.
 */
import {
  simulateGame,
  type BullpenEntry,
  type BullpenRole,
  type EngineConfig,
  type LeagueContext,
  type PlayerCard,
  type TeamInput,
} from "@prime/engine";
import type { PackGame, PackLeague, SeasonPack } from "./pack.js";

export interface BatAgg {
  PA: number; AB: number; H: number; "2B": number; "3B": number; HR: number; BB: number; HBP: number;
  SO: number; SF: number; SH: number; SB: number; CS: number; R: number; GIDP: number; ROE: number;
}
export interface PitAgg { BF: number; outs: number; H: number; HR: number; BB: number; HBP: number; SO: number; R: number; ER: number; GS: number; G: number; SV: number; W: number; L: number }
export interface TeamAgg { G: number; W: number; L: number; T: number; RS: number; RA: number }

export interface ReplayResult {
  year: number;
  reps: number;
  games: number;
  gamesWithRealLineups: number;
  teams: Record<string, TeamAgg>;
  batters: Record<string, BatAgg>;
  pitchers: Record<string, PitAgg>;
  homeWins: number;
  /** Histogram of runs per team-game (index = runs, last bucket = 20+), summed over reps. */
  runsHist: number[];
  /** Histogram of final margins (index = |margin|, last bucket = 15+), summed over reps. */
  marginHist: number[];
  ms: number;
}

export interface ReplayOptions {
  reps: number;
  seed: string;
  config?: Partial<EngineConfig>;
  /** Sacrifice-bunt calibration: eligible-PA share used to convert team SH/PA into a bunt rate. */
  buntEligibleShare?: number;
}

export function ctxFor(lg: PackLeague): LeagueContext {
  return {
    rates: lg.rates,
    pitRates: lg.pitRates,
    pitcherBatRates: lg.pitcherBatRates,
    roePerBipOut: lg.roePerBipOut,
    wpPbBkPerPA: lg.wpPbBkPerPA,
    sbPerPA: lg.sbPerPA,
    gidpPerPA: lg.gidpPerPA,
    startOuts: lg.startOuts,
    reliefOutsPerApp: lg.reliefOutsPerApp,
    bfPerOut: lg.bfPerOut,
  };
}

const emptyBat = (): BatAgg => ({ PA: 0, AB: 0, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, SO: 0, SF: 0, SH: 0, SB: 0, CS: 0, R: 0, GIDP: 0, ROE: 0 });
const emptyPit = (): PitAgg => ({ BF: 0, outs: 0, H: 0, HR: 0, BB: 0, HBP: 0, SO: 0, R: 0, ER: 0, GS: 0, G: 0, SV: 0, W: 0, L: 0 });

interface TeamPrep {
  id: string;
  lg: string;
  cards: Map<string, PlayerCard>;
  bullpen: BullpenEntry[];
  regulars: { id: string; pos: number }[];
  rotation: string[];
  errFactor: number;
  bunt: number;
}

const POS_CODE: Record<string, number> = { P: 1, C: 2, "1B": 3, "2B": 4, "3B": 5, SS: 6, LF: 7, CF: 8, RF: 9, OF: 8, DH: 10 };

function card(pack: SeasonPack, id: string): PlayerCard {
  const p = pack.players[id];
  if (!p) return { id, name: id, bats: "R", throws: "R", bat: null, pit: null };
  return {
    id,
    name: p.name,
    bats: p.bats ?? "R",
    throws: p.throws === "L" ? "L" : "R",
    bat: p.bat ? { rates: p.bat.rates, base: p.bat.base, speed: p.bat.speed, sbAtt: p.bat.sbAtt, sbSucc: p.bat.sbSucc, gidp: p.bat.gidp } : null,
    pit: p.pit ? { rates: p.pit.rates, base: p.pit.base, startOuts: p.pit.startOuts, reliefOuts: p.pit.reliefOuts, bfPerOut: p.pit.bfPerOut } : null,
  };
}

function prepTeam(pack: SeasonPack, tid: string, opts: ReplayOptions): TeamPrep {
  const t = pack.teams[tid]!;
  const lg = pack.leagues[t.lg]!;
  const roster = pack.rosters[tid] ?? { batters: [], pitchers: [] };
  const cards = new Map<string, PlayerCard>();
  for (const [id] of roster.batters) cards.set(id, card(pack, id));
  for (const p of roster.pitchers) cards.set(p.id, card(pack, p.id));

  // Bullpen roles from real usage.
  const relief = roster.pitchers
    .map((p) => {
      const reliefApps = Math.max(0, p.g - p.gs);
      const startOuts = pack.players[p.id]?.pit?.startOuts ?? lg.startOuts;
      const reliefOuts = Math.max(0, p.outs - p.gs * startOuts);
      return { ...p, reliefApps, reliefOuts };
    })
    .filter((p) => p.reliefApps > 0);
  const bySv = [...relief].sort((a, b) => b.sv - a.sv || b.gf - a.gf);
  const closer = bySv[0] && bySv[0].sv >= 5 ? bySv[0].id : null;
  const setup = new Set(bySv.filter((p) => p.id !== closer).sort((a, b) => b.gf - a.gf).slice(0, 2).map((p) => p.id));
  const bullpen: BullpenEntry[] = relief.map((p) => {
    let role: BullpenRole = "MR";
    if (p.id === closer) role = "CL";
    else if (setup.has(p.id)) role = "SU";
    else if (p.reliefOuts / Math.max(1, p.reliefApps) >= 1.3 * lg.reliefOutsPerApp) role = "LR";
    return { player: cards.get(p.id)!, role, weight: Math.max(0.5, p.reliefApps) };
  });

  // Fallback lineup and rotation (for games without real lineups).
  const regulars: { id: string; pos: number }[] = [];
  const usedPos = new Set<number>();
  const bats = [...roster.batters].filter(([id]) => pack.players[id]?.pos !== "P").sort((a, b) => b[1] - a[1]);
  for (const [id] of bats) {
    const pos = POS_CODE[pack.players[id]?.pos ?? "DH"] ?? 10;
    if (pos === 1 || usedPos.has(pos)) continue;
    usedPos.add(pos);
    regulars.push({ id, pos });
    if (regulars.length === 8) break;
  }
  for (const [id] of bats) {
    if (regulars.length >= 8) break;
    if (!regulars.some((r) => r.id === id)) regulars.push({ id, pos: 10 });
  }
  const rotation = [...roster.pitchers].sort((a, b) => b.gs - a.gs).filter((p) => p.gs > 0).slice(0, 5).map((p) => p.id);

  const elig = opts.buntEligibleShare ?? 0.12;
  return { id: tid, lg: t.lg, cards, bullpen, regulars, rotation, errFactor: t.errFactor, bunt: Math.min(0.5, t.shPerPA / elig) };
}

function lineupFor(prep: TeamPrep, pack: SeasonPack, real: [string, number][] | undefined, sp: PlayerCard, dh: boolean, gameIdx: number) {
  const getCard = (id: string) => prep.cards.get(id) ?? card(pack, id);
  if (real) return real.map(([id, pos]) => ({ player: pos === 1 ? sp : getCard(id), pos }));
  const regs = prep.regulars.slice(0, 8).map((r) => ({ player: getCard(r.id), pos: r.pos }));
  void gameIdx;
  if (dh) {
    const extra = [...prep.cards.keys()].find((id) => !regs.some((r) => r.player.id === id) && pack.players[id]?.pos !== "P");
    regs.push({ player: extra ? getCard(extra) : sp, pos: 10 });
  } else regs.push({ player: sp, pos: 1 });
  return regs;
}

export function replaySeason(pack: SeasonPack, opts: ReplayOptions): ReplayResult {
  const t0 = performance.now();
  const preps = new Map<string, TeamPrep>();
  for (const tid of Object.keys(pack.teams)) preps.set(tid, prepTeam(pack, tid, opts));
  const contexts = new Map<string, LeagueContext>();
  for (const [lg, l] of Object.entries(pack.leagues)) contexts.set(lg, ctxFor(l));

  const teams: Record<string, TeamAgg> = {};
  const batters: Record<string, BatAgg> = {};
  const pitchers: Record<string, PitAgg> = {};
  for (const tid of preps.keys()) teams[tid] = { G: 0, W: 0, L: 0, T: 0, RS: 0, RA: 0 };

  const games = pack.games.filter((g) => preps.has(g.v) && preps.has(g.h));
  let real = 0;
  let homeWins = 0;
  const runsHist = new Array(21).fill(0);
  const marginHist = new Array(16).fill(0);
  const extraRunner = pack.year >= 2020;

  for (let rep = 0; rep < opts.reps; rep++) {
    const rot = new Map<string, number>();
    for (let gi = 0; gi < games.length; gi++) {
      const g = games[gi]!;
      const hp = preps.get(g.h)!;
      const vp = preps.get(g.v)!;
      const ctx = contexts.get(hp.lg)!;
      const spFor = (prep: TeamPrep, id: string | null): PlayerCard => {
        if (id && prep.cards.has(id)) return prep.cards.get(id)!;
        if (id) return card(pack, id);
        const k = rot.get(prep.id) ?? 0;
        rot.set(prep.id, k + 1);
        return prep.cards.get(prep.rotation[k % Math.max(1, prep.rotation.length)] ?? "") ?? card(pack, prep.rotation[0] ?? "unknown");
      };
      const vsp = spFor(vp, g.vsp);
      const hsp = spFor(hp, g.hsp);
      if (rep === 0 && g.vl && g.hl) real++;
      const mk = (prep: TeamPrep, lineup: [string, number][] | undefined, sp: PlayerCard): TeamInput => ({
        id: prep.id,
        lineup: lineupFor(prep, pack, lineup, sp, g.dh, gi),
        startingPitcher: sp,
        bullpen: prep.bullpen,
        errFactor: prep.errFactor,
        manager: { bunt: prep.bunt },
      });
      const rules = gameRules(g, extraRunner);
      const res = simulateGame({
        away: mk(vp, g.vl, vsp),
        home: mk(hp, g.hl, hsp),
        park: pack.parks[g.park] ? { pf: pack.parks[g.park]!.pf } : null,
        context: ctx,
        rules,
        config: opts.config,
        seed: `${opts.seed}:${pack.year}:${rep}:${gi}`,
      });
      const ta = teams[g.v]!;
      const th = teams[g.h]!;
      runsHist[Math.min(20, res.away.runs)]++;
      runsHist[Math.min(20, res.home.runs)]++;
      marginHist[Math.min(15, Math.abs(res.away.runs - res.home.runs))]++;
      ta.G++; th.G++;
      ta.RS += res.away.runs; ta.RA += res.home.runs;
      th.RS += res.home.runs; th.RA += res.away.runs;
      if (res.winner === "away") { ta.W++; th.L++; } else if (res.winner === "home") { th.W++; ta.L++; homeWins++; } else { ta.T++; th.T++; }
      for (const box of [res.away, res.home]) {
        for (const b of box.batting) {
          const a = (batters[b.id] ??= emptyBat());
          a.PA += b.PA; a.AB += b.AB; a.H += b.H; a["2B"] += b["2B"]; a["3B"] += b["3B"]; a.HR += b.HR; a.BB += b.BB;
          a.HBP += b.HBP; a.SO += b.SO; a.SF += b.SF; a.SH += b.SH; a.SB += b.SB; a.CS += b.CS; a.R += b.R; a.GIDP += b.GIDP; a.ROE += b.ROE;
        }
        for (const p of box.pitching) {
          const a = (pitchers[p.id] ??= emptyPit());
          a.BF += p.BF; a.outs += p.outs; a.H += p.H; a.HR += p.HR; a.BB += p.BB; a.HBP += p.HBP; a.SO += p.SO;
          a.R += p.R; a.ER += p.ER; a.GS += p.GS; a.G += 1; a.SV += p.SV; a.W += p.W; a.L += p.L;
        }
      }
    }
  }
  return { year: pack.year, reps: opts.reps, games: games.length, gamesWithRealLineups: real, teams, batters, pitchers, homeWins: homeWins / (opts.reps * Math.max(1, games.length)), runsHist, marginHist, ms: performance.now() - t0 };
}

function gameRules(g: PackGame, extraRunner: boolean) {
  // Replay shortened (called) games at their real length; ties end where the real game ended.
  let innings = 9;
  let maxInnings = 25;
  if (g.outs && g.outs < 51) innings = Math.max(5, Math.round(g.outs / 6));
  if (g.vs === g.hs && g.outs) maxInnings = Math.max(innings, Math.ceil(g.outs / 6));
  if (innings < 9) maxInnings = innings;
  return { dh: g.dh, extraInningsRunner: extraRunner, innings, maxInnings };
}
