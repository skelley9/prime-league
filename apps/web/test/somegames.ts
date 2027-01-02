/** Made-up clubs that use every substitution there is, and a league for them to play in: games with every kind of play in them (D-200). */
import { simulateGame, type BenchEntry, type LeagueContext, type PlayerCard, type TeamInput } from "@prime/engine";

const BASE = [0.2, 0.09, 0.011, 0.15, 0.047, 0.005, 0.03, 0.467];
export const CTX: LeagueContext = { rates: BASE, pitRates: BASE, roePerBipOut: 0.012, wpPbBkPerPA: 0.01, sbPerPA: 0.02, gidpPerPA: 0.02, startOuts: 16, reliefOutsPerApp: 3.3, bfPerOut: 1.42 };
export const SPOTS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];

const SLUGGER = [0.15, 0.16, 0.011, 0.14, 0.055, 0.005, 0.08, 0.399];
const player = (id: string, speed = 0, rates = BASE): PlayerCard => ({
  id, name: id, bats: "R", throws: "R", bat: { rates, base: BASE, speed, sbAtt: 0.15, sbSucc: 0.7, gidp: 1 },
  pit: { rates: BASE, base: BASE, startOuts: 16, reliefOuts: 4, bfPerOut: 1.42 },
});
/** A slow nine with quick feet and better gloves on the bench, and a manager who uses them all. */
export function club(id: string, dh: boolean): TeamInput {
  const sp = player(`${id}-sp`, -1), nine = [2, 3, 4, 5, 6, 7, 8, 9].map((pos) => ({ player: player(`${id}-${SPOTS[pos - 2]}`, -1.5, pos === 3 ? SLUGGER : BASE), pos, def: -5 }));
  const bench: BenchEntry[] = Array.from({ length: 6 }, (_, i) => {
    const positions = [[2, 3], [4, 6, 5], [7, 8, 9], [3, 5, 7], [6, 4], [8, 7]][i]!;
    return { player: player(`${id}-b${i}`, 2), positions, def: Object.fromEntries(positions.map((p) => [p, 12])) };
  });
  return {
    id, startingPitcher: sp, bench, lineup: [...nine, { player: dh ? player(`${id}-dh`, -1.5) : sp, pos: dh ? 10 : 1 }],
    bullpen: Array.from({ length: 7 }, (_, i) => ({ player: player(`${id}-r${i}`, -1), role: i === 0 ? "CL" : i < 3 ? "SU" : "MR", weight: 1 }) as TeamInput["bullpen"][number]),
    manager: { hook: 1, steal: 2.5, bunt: 0.25, pinchHit: 1.8, pinchRun: 2.5, defSubs: 2, matchups: 1, ibb: 1 },
  };
}

/** Half with a DH, a third with a runner on second in extra innings. */
export const someGames = (n: number, tag = "pbp") => Array.from({ length: n }, (_, g) => simulateGame({
  away: club("A", g % 2 === 0), home: club("H", g % 2 === 0), context: CTX, rules: { dh: g % 2 === 0, extraInningsRunner: g % 3 === 0 }, seed: `${tag}${g}`, recordPlayByPlay: true,
}));
