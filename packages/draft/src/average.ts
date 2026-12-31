/**
 * The all-time average season (D-197): what a cross-era league plays in unless
 * its commissioner picks a real season.
 *
 * Every American and National League season from 1947 to 2025, each counted
 * once: 158 league-seasons, about 4.4 runs a game, a .257 average, a strikeout
 * in 16% of plate appearances and a home run in 2.4%. It starts in 1947
 * because that is when the majors began to integrate; the Negro Leagues and
 * the older majors are in the player pool and translated into it (D-098).
 *
 * The numbers are the data build's own (`league_contexts.csv`, Lahman), kept
 * here so every device and every version of the data prices and plays the same.
 * `averageSeason()` in node.ts works them out again and a test compares them.
 */
import type { LeagueContext } from "@prime/engine";

export interface AverageSeason { from: number; to: number; seasons: number; runsPerGame: number; battingAverage: number; context: LeagueContext }

//                      K         BB        HBP       1B        2B        3B        HR        OUT
export const AVERAGE_SEASON: AverageSeason = {
  from: 1947, to: 2025, seasons: 158, runsPerGame: 4.3723, battingAverage: 0.2572,
  context: {
    rates: [0.158294, 0.087471, 0.006891, 0.160473, 0.040895, 0.005797, 0.024077, 0.516101],
    pitRates: [0.157831, 0.087139, 0.006869, 0.159862, 0.040761, 0.005771, 0.023997, 0.517772],
    // Pitchers at bat, for a league without the DH: the 100 of those seasons that had none.
    pitcherBatRates: [0.328505, 0.044358, 0.002866, 0.115455, 0.019704, 0.002256, 0.005064, 0.481792],
    roePerBipOut: 0.023552, wpPbBkPerPA: 0.010861, sbPerPA: 0.014831, gidpPerPA: 0.020146,
    startOuts: 18.9712, reliefOutsPerApp: 4.0178, bfPerOut: 1.42645,
  },
};
