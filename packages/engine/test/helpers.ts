import type { BullpenEntry, LeagueContext, PlayerCard, TeamInput } from "../src/index.js";

/** 2019 AL-like context (from the ETL build) used for engine sanity tests. */
export const CTX_2019: LeagueContext = {
  rates: [0.230259, 0.085115, 0.01, 0.139489, 0.044, 0.0045, 0.037396, 0.449241],
  pitRates: [0.230259, 0.085115, 0.01, 0.139489, 0.044, 0.0045, 0.037396, 0.449241],
  roePerBipOut: 0.021,
  wpPbBkPerPA: 0.0105,
  sbPerPA: 0.0135,
  gidpPerPA: 0.019,
  startOuts: 16.3,
  reliefOutsPerApp: 3.1,
  bfPerOut: 1.42,
};
// Normalize so it sums to 1.
{
  const s = CTX_2019.rates.reduce((a, b) => a + b, 0);
  (CTX_2019 as { rates: number[] }).rates = CTX_2019.rates.map((x) => x / s);
  (CTX_2019 as { pitRates: number[] }).pitRates = CTX_2019.rates;
}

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
