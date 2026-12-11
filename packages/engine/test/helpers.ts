import type { BullpenEntry, LeagueContext, PlayerCard, TeamInput } from "../src/index.js";

const RAW_2019 = [0.230259, 0.085115, 0.01, 0.139489, 0.044, 0.0045, 0.037396, 0.449241];
const SUM_2019 = RAW_2019.reduce((a, b) => a + b, 0);
const RATES_2019 = RAW_2019.map((x) => x / SUM_2019);

/** 2019 AL-like context (from the ETL build) used for engine sanity tests. */
export const CTX_2019: LeagueContext = {
  rates: RATES_2019,
  pitRates: RATES_2019,
  roePerBipOut: 0.021,
  wpPbBkPerPA: 0.0105,
  sbPerPA: 0.0135,
  gidpPerPA: 0.019,
  startOuts: 16.3,
  reliefOutsPerApp: 3.1,
  bfPerOut: 1.42,
};

export function avgPlayer(id: string, ctx: LeagueContext, opts: Partial<PlayerCard> = {}): PlayerCard {
  return {
    id,
    name: id,
    bats: "R",
    throws: "R",
    bat: { rates: ctx.rates, base: ctx.rates, speed: 0, sbAtt: 0.06, sbSucc: 0.72, gidp: 1 },
    pit: { rates: ctx.pitRates ?? ctx.rates, base: ctx.pitRates ?? ctx.rates, startOuts: ctx.startOuts, reliefOuts: ctx.reliefOutsPerApp, bfPerOut: ctx.bfPerOut },
    ...opts,
  };
}

export function avgTeam(id: string, ctx: LeagueContext): TeamInput {
  const lineup = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((pos, i) => ({ player: avgPlayer(`${id}-b${i}`, ctx), pos }));
  const bullpen: BullpenEntry[] = Array.from({ length: 7 }, (_, i) => ({
    player: avgPlayer(`${id}-rp${i}`, ctx),
    role: i === 0 ? "CL" : i < 3 ? "SU" : i < 5 ? "MR" : "LR",
    weight: 1,
  }));
  return { id, lineup, startingPitcher: avgPlayer(`${id}-sp`, ctx), bullpen };
}
