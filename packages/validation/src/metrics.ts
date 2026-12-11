/**
 * Error metrics: simulated (mean over reps) vs real.
 * Every metric here is listed in validation/targets.json with its band.
 */
import type { SeasonPack } from "./pack.js";
import type { ReplayResult } from "./replay.js";

export interface SeasonMetrics {
  year: number;
  games: number;
  realLineupShare: number;
  league: {
    rpgReal: number; rpgSim: number; rpgErrPct: number;
    kPctReal: number; kPctSim: number; kErrPct: number;
    bbPctReal: number; bbPctSim: number; bbErrPct: number;
    hrPctReal: number; hrPctSim: number; hrErrPct: number;
    avgReal: number; avgSim: number; obpReal: number; obpSim: number; slgReal: number; slgSim: number;
    sbRatio: number; csRatio: number; shRatio: number; gidpRatio: number | null; homeWinPctSim: number;
  };
  team: { rsRmse162: number; raRmse162: number; rsBias162: number; wpctRmse: number; rsCorr: number };
  batters: { n: number; obpMae: number; slgMae: number; obpBias: number; slgBias: number };
  pitchers: { n: number; eraMae: number; ra9Mae: number; eraBias: number; ra9Bias: number };
  dist: {
    runsSdReal: number; runsSdSim: number; runsSdErrPct: number;
    shutoutReal: number; shutoutSim: number;
    tenPlusReal: number; tenPlusSim: number;
    oneRunReal: number; oneRunSim: number;
    blowout5Real: number; blowout5Sim: number;
    shutoutErrPts: number; oneRunErrPts: number;
  };
  worstTeams: { team: string; rsReal162: number; rsSim162: number; raReal162: number; raSim162: number }[];
  ms: number;
}

const v = (b: Rec, k: string) => num(b[k]);
const obp = (b: Rec) => (v(b, "H") + v(b, "BB") + v(b, "HBP")) / Math.max(1, v(b, "AB") + v(b, "BB") + v(b, "HBP") + v(b, "SF"));
const slg = (b: Rec) => (v(b, "H") + v(b, "2B") + 2 * v(b, "3B") + 3 * v(b, "HR")) / Math.max(1, v(b, "AB"));
type Rec = Record<string, number>;

function num(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) ? x : 0;
}

export function computeMetrics(pack: SeasonPack, sim: ReplayResult, homeWins?: number): SeasonMetrics {
  const reps = sim.reps;
  const ids = Object.keys(pack.teams);
  // League totals, real (from player lines of this season's packed leagues) and simulated.
  const real: Rec = { PA: 0, AB: 0, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, SO: 0, SF: 0, SB: 0, CS: 0, SH: 0 };
  let soKnownPA = 0;
  for (const p of Object.values(pack.players)) {
    const a = p.actualBat;
    if (!a) continue;
    for (const k of Object.keys(real)) real[k]! += num(a[k]);
    if (a.SO !== null) soKnownPA += num(a.PA);
  }
  const s: Rec = { PA: 0, AB: 0, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, SO: 0, SF: 0, SB: 0, CS: 0, SH: 0, GIDP: 0 };
  for (const b of Object.values(sim.batters)) for (const k of Object.keys(s)) s[k]! += (b as unknown as Rec)[k]! / reps;

  const games = sim.games;
  const realRuns = ids.reduce((a, t) => a + pack.teams[t]!.R, 0);
  const simRuns = Object.values(sim.teams).reduce((a, t) => a + t.RS, 0) / reps;
  const realTeamGames = ids.reduce((a, t) => a + pack.teams[t]!.G, 0);
  const rpgReal = realRuns / realTeamGames;
  const rpgSim = simRuns / (2 * games);
  const pct = (sim: number, real: number) => (real > 0 ? (sim / real - 1) * 100 : 0);
  const kReal = soKnownPA > 0.9 * real.PA! ? real.SO! / real.PA! : NaN;

  // Real league GIDP from leagues context when recorded.
  const lgs = Object.values(pack.leagues);
  const gidpRealPerPA = lgs.every((l) => l.gidpPerPA !== null) ? lgs.reduce((a, l) => a + (l.gidpPerPA ?? 0), 0) / lgs.length : null;

  const league = {
    rpgReal, rpgSim, rpgErrPct: pct(rpgSim, rpgReal),
    kPctReal: kReal, kPctSim: s.SO! / s.PA!, kErrPct: Number.isNaN(kReal) ? 0 : pct(s.SO! / s.PA!, kReal),
    bbPctReal: real.BB! / real.PA!, bbPctSim: s.BB! / s.PA!, bbErrPct: pct(s.BB! / s.PA!, real.BB! / real.PA!),
    hrPctReal: real.HR! / real.PA!, hrPctSim: s.HR! / s.PA!, hrErrPct: pct(s.HR! / s.PA!, real.HR! / real.PA!),
    avgReal: real.H! / real.AB!, avgSim: s.H! / s.AB!,
    obpReal: obp(real), obpSim: obp(s), slgReal: slg(real), slgSim: slg(s),
    sbRatio: s.SB! / Math.max(1, real.SB!), csRatio: s.CS! / Math.max(1, real.CS!), shRatio: s.SH! / Math.max(1, real.SH!),
    gidpRatio: gidpRealPerPA ? s.GIDP! / s.PA! / gidpRealPerPA : null,
    homeWinPctSim: homeWins ?? NaN,
  };

  // Team runs per 162.
  let rsSq = 0, raSq = 0, rsBias = 0, wSq = 0;
  const xs: number[] = [], ys: number[] = [];
  const worst: SeasonMetrics["worstTeams"] = [];
  for (const t of ids) {
    const r = pack.teams[t]!;
    const st = sim.teams[t]!;
    const scale = 162 / r.G;
    const simScale = 162 / (st.G / reps);
    const rsR = r.R * scale, raR = r.RA * scale;
    const rsS = (st.RS / reps) * simScale, raS = (st.RA / reps) * simScale;
    rsSq += (rsS - rsR) ** 2;
    raSq += (raS - raR) ** 2;
    rsBias += rsS - rsR;
    const wpR = r.W / Math.max(1, r.W + r.L);
    const wpS = st.W / Math.max(1, st.W + st.L);
    wSq += (wpS - wpR) ** 2;
    xs.push(rsR); ys.push(rsS);
    worst.push({ team: t, rsReal162: Math.round(rsR), rsSim162: Math.round(rsS), raReal162: Math.round(raR), raSim162: Math.round(raS) });
  }
  const n = ids.length;
  worst.sort((a, b) => Math.abs(b.rsSim162 - b.rsReal162) + Math.abs(b.raSim162 - b.raReal162) - (Math.abs(a.rsSim162 - a.rsReal162) + Math.abs(a.raSim162 - a.raReal162)));

  // Batters with >= 300 real PA; PA-weighted errors.
  let bw = 0, obpE = 0, slgE = 0, obpB = 0, slgB = 0, bn = 0;
  for (const [id, p] of Object.entries(pack.players)) {
    const a = p.actualBat;
    const sb = sim.batters[id];
    if (!a || !sb || num(a.PA) < 300) continue;
    const ar = a as Rec;
    const sr: Rec = {};
    for (const [k, v] of Object.entries(sb)) sr[k] = v / reps;
    const w = num(a.PA);
    const dO = obp(sr) - obp(ar);
    const dS = slg(sr) - slg(ar);
    obpE += Math.abs(dO) * w; slgE += Math.abs(dS) * w; obpB += dO * w; slgB += dS * w; bw += w; bn++;
  }

  // Pitchers with >= 100 real IP.
  let pw = 0, eraE = 0, raE = 0, eraB = 0, raB = 0, pn = 0;
  for (const [id, p] of Object.entries(pack.players)) {
    const a = p.actualPit;
    const sp = sim.pitchers[id];
    if (!a || !sp || a.IPouts! < 300) continue;
    const ipR = a.IPouts! / 3;
    const ipS = sp.outs / reps / 3;
    if (ipS < 1) continue;
    const eraR = (a.ER! / ipR) * 9, ra9R = (a.R! / ipR) * 9;
    const eraS = (sp.ER / reps / ipS) * 9, ra9S = (sp.R / reps / ipS) * 9;
    const w = ipR;
    eraE += Math.abs(eraS - eraR) * w; raE += Math.abs(ra9S - ra9R) * w; eraB += (eraS - eraR) * w; raB += (ra9S - ra9R) * w; pw += w; pn++;
  }

  // Game-level distributions: real games vs simulated games.
  const gameRuns: number[] = [];
  const realMargins: number[] = [];
  for (const g of pack.games) {
    if (!pack.teams[g.v] || !pack.teams[g.h]) continue;
    gameRuns.push(g.vs, g.hs);
    realMargins.push(Math.abs(g.vs - g.hs));
  }
  const histStats = (h: number[]) => {
    const n = h.reduce((a, b) => a + b, 0);
    let m = 0, m2 = 0;
    h.forEach((c, r) => { m += c * r; m2 += c * r * r; });
    m /= n;
    return { n, sd: Math.sqrt(m2 / n - m * m) };
  };
  const arrSd = (a: number[]) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  const share = (a: number[], f: (x: number) => boolean) => a.filter(f).length / a.length;
  const rh = sim.runsHist, mh = sim.marginHist;
  const hs = histStats(rh);
  const mn = mh.reduce((a, b) => a + b, 0);
  const runsSdReal = arrSd(gameRuns);
  const dist = {
    runsSdReal, runsSdSim: hs.sd, runsSdErrPct: pct(hs.sd, runsSdReal),
    shutoutReal: share(gameRuns, (x) => x === 0), shutoutSim: rh[0]! / hs.n,
    tenPlusReal: share(gameRuns, (x) => x >= 10), tenPlusSim: rh.slice(10).reduce((a, b) => a + b, 0) / hs.n,
    oneRunReal: share(realMargins, (x) => x === 1), oneRunSim: mh[1]! / mn,
    blowout5Real: share(realMargins, (x) => x >= 5), blowout5Sim: mh.slice(5).reduce((a, b) => a + b, 0) / mn,
    shutoutErrPts: 0, oneRunErrPts: 0,
  };
  dist.shutoutErrPts = (dist.shutoutSim - dist.shutoutReal) * 100;
  dist.oneRunErrPts = (dist.oneRunSim - dist.oneRunReal) * 100;

  return {
    dist,
    year: pack.year,
    games,
    realLineupShare: sim.gamesWithRealLineups / Math.max(1, games),
    league,
    team: {
      rsRmse162: Math.sqrt(rsSq / n), raRmse162: Math.sqrt(raSq / n), rsBias162: rsBias / n, wpctRmse: Math.sqrt(wSq / n),
      rsCorr: corr(xs, ys),
    },
    batters: { n: bn, obpMae: obpE / bw, slgMae: slgE / bw, obpBias: obpB / bw, slgBias: slgB / bw },
    pitchers: { n: pn, eraMae: eraE / pw, ra9Mae: raE / pw, eraBias: eraB / pw, ra9Bias: raB / pw },
    worstTeams: worst.slice(0, 5),
    ms: sim.ms,
  };
}

function corr(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}
