/**
 * What a roster leans toward, in numbers a fan reads at a glance: how
 * left-handed, how much power, speed and patience, how hard the staff throws,
 * when and where the players come from. Projections use one common modern run
 * environment so eras compare fairly.
 */
import { hitterProfile, hz, pitcherProfile, pz } from "./traits.js";
import { leagueFamily, type Card } from "./types.js";

export interface RosterSummary {
  payroll: number;
  /** Sum of card wins above replacement (regulars and staff, bench at a quarter). */
  wins: number;
  hitters: number;
  pitchers: number;
  /** Share of lineup PA from left-handed bats; switch hitters count half. Unknown handedness is reported, not guessed. */
  lefty: number;
  unknownHand: number;
  /** Lineup averages in the reference run environment. */
  hr600: number;
  obp: number;
  slg: number;
  k600: number;
  /** Mean 20-80 grades of the lineup. */
  grades: { contact: number; power: number; eye: number; avoid_k: number; speed: number };
  /** Rotation strikeouts and walks per nine, reference environment. */
  rotK9: number;
  rotBB9: number;
  leftyArms: number;
  avgAge: number | null;
  /** Players by decade ("1920s": 3). */
  decades: Record<string, number>;
  negroLeagues: number;
}

export interface SummaryInput {
  lineup: Card[];
  bench?: Card[];
  rotation: Card[];
  bullpen?: Card[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const grade = (z: number) => Math.round(50 + 10 * z);

export function summarize(r: SummaryInput): RosterSummary {
  const bench = r.bench ?? [], pen = r.bullpen ?? [];
  const all = [...r.lineup, ...bench, ...r.rotation, ...pen];
  const people = new Map(all.map((c) => [c.person, c]));
  const hp = r.lineup.map(hitterProfile).filter((x) => x !== null);
  const pp = r.rotation.map(pitcherProfile).filter((x) => x !== null);
  const known = r.lineup.filter((c) => c.bats !== "?");
  const decades: Record<string, number> = {};
  for (const c of people.values()) {
    const d = `${Math.floor(c.year / 10) * 10}s`;
    decades[d] = (decades[d] ?? 0) + 1;
  }
  const ages = [...people.values()].map((c) => c.age).filter((a): a is number => a !== undefined);
  return {
    payroll: Math.round(all.reduce((s, c) => s + c.salary, 0) * 100) / 100,
    wins: Math.round((sum(r.lineup) + sum(r.rotation) + sum(pen) + 0.25 * sum(bench)) * 10) / 10,
    hitters: r.lineup.length + bench.length,
    pitchers: r.rotation.length + pen.length,
    lefty: known.length ? known.reduce((s, c) => s + (c.bats === "L" ? 1 : c.bats === "B" ? 0.5 : 0), 0) / known.length : 0,
    unknownHand: r.lineup.length - known.length,
    hr600: mean(hp.map((h) => h.hr600)),
    obp: mean(hp.map((h) => h.obp)),
    slg: mean(hp.map((h) => h.slg)),
    k600: mean(hp.map((h) => h.k600)),
    grades: {
      contact: grade(mean(r.lineup.map((c) => hz(c, "contact")))),
      power: grade(mean(r.lineup.map((c) => hz(c, "power")))),
      eye: grade(mean(r.lineup.map((c) => hz(c, "eye")))),
      avoid_k: grade(mean(r.lineup.map((c) => hz(c, "avoid_k")))),
      speed: grade(mean(r.lineup.map((c) => hz(c, "speed")))),
    },
    rotK9: mean(pp.map((p) => p.k9)),
    rotBB9: mean(pp.map((p) => p.bb9)),
    leftyArms: [...r.rotation, ...pen].filter((c) => c.throws === "L").length,
    avgAge: ages.length ? Math.round(mean(ages) * 10) / 10 : null,
    decades,
    negroLeagues: [...people.values()].filter((c) => leagueFamily(c.lg) === "negro").length,
  };
}

const sum = (cs: Card[]) => cs.reduce((s, c) => s + c.war, 0);

/** Staff grade for a pitcher list (mean Stuff), used in compact readouts. */
export const staffStuff = (cs: Card[]) => grade(mean(cs.map((c) => pz(c, "stuff"))));
