import { Rng } from "@prime/engine";
import { Pool } from "../src/pool.js";
import { TeamIndex } from "../src/teams.js";
import type { Card, Hand, Pos, TeamSeason } from "../src/types.js";

const salary = (w: number) => Math.round((0.5 + 3 * Math.max(w, 0) + 0.3 * Math.max(w, 0) ** 2) * 100) / 100;
const BASE = [0.18, 0.08, 0.01, 0.15, 0.045, 0.006, 0.025, 0.504];

/** A small, varied synthetic pool: hitters at every position, starters and relievers. */
export function syntheticCards(n = 900, seed = "fixture"): Card[] {
  const rng = new Rng(seed);
  const cards: Card[] = [];
  const POS: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];
  const hands: Hand[] = ["R", "R", "L", "B"];
  for (let i = 0; i < n; i++) {
    const pitcher = i % 2 === 1;
    const year = 1880 + Math.floor(rng.next() * 145);
    const war = Math.round((rng.next() ** 2 * 9 - 0.5) * 100) / 100;
    const grade = () => Math.round(50 + 10 * rng.gaussish());
    const lg = rng.next() < 0.1 ? "NN2" : "NL";
    const team = `T${i % 12}`;
    const base: Card = {
      id: `p${i}-${year}`, person: `p${i}`, year, name: `Player ${i}`,
      bats: hands[Math.floor(rng.next() * 4)]!, throws: rng.next() < 0.3 ? "L" : "R",
      pos: "P", lg, age: 21 + Math.floor(rng.next() * 17), war, salary: salary(war), twoWay: false,
      stints: [[team, lg, 100]], posG: {},
    };
    if (pitcher) {
      const starter = rng.next() < 0.5;
      cards.push({
        ...base, pitWar: war, batWar: 0, ip: starter ? 200 : 70,
        pline: { g: starter ? 32 : 65, gs: starter ? 32 : 0 },
        pit: { rates: BASE, base: BASE, bfPerOut: 1.4, ratings: { stuff: grade(), control: grade(), hr_avoid: grade(), stamina: starter ? 60 : 30 } },
      });
    } else {
      const pos = POS[i % 9]!;
      const hr = BASE[6]! * (1 + 0.5 * rng.gaussish());
      const rates = BASE.slice();
      rates[6] = Math.max(hr, 0.002);
      cards.push({
        ...base, pos, batWar: war, pitWar: 0, pa: 600, posG: pos === "DH" ? { DH: 140 } : { [pos]: 140 },
        bat: { rates, base: BASE, speed: 0.5, sbAtt: 0.05, sbSucc: 0.7,
          ratings: { contact: grade(), power: Math.round(50 + 10 * ((rates[6]! / BASE[6]!) - 1) / 0.5), eye: grade(), avoid_k: grade(), speed: grade() } },
      });
    }
  }
  return cards;
}

export function syntheticTeams(): TeamSeason[] {
  const out: TeamSeason[] = [];
  for (let y = 1880; y < 2025; y++)
    for (let t = 0; t < 12; t++)
      out.push({ year: y, id: `T${t}`, lg: "NL", name: `Club ${t}`, franch: `F${t}`, franchName: `Franchise ${t}`, won: { div: false, wc: false, pennant: false, ws: false }, players: 0 });
  return out;
}

export function syntheticPool(): Pool {
  return new Pool(syntheticCards(), new TeamIndex(syntheticTeams()));
}
