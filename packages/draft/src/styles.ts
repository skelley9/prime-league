/**
 * Auto-fill styles. A style never forces a pick: it adds a lean, in wins, to
 * how attractive each card looks for an open slot, and it can move money
 * between parts of the roster. Value still matters, so a "Lefty Heavy" club
 * passes on a mediocre lefty when a great righty is cheap.
 *
 * Styles blend (Power Bats + Lefty Heavy = left-handed sluggers), and the
 * themed ones (Time Machine, Hometown, Wild Card) roll their theme from the
 * seed, so every reroll is a different club.
 */
import type { Rng } from "@prime/engine";
import { hz, pz } from "./traits.js";
import type { Card } from "./types.js";

export type SlotGroup = "lineup" | "bench" | "rotation" | "closer" | "bullpen";

export interface StyleParams {
  /** Time Machine: first year of the decade. */
  decade?: number;
  /** Hometown: franchise id. */
  franch?: string;
  franchName?: string;
  /** Wild Card: rolled trait weights. */
  wild?: { trait: WildTrait; weight: number }[];
}

export interface StyleEnv {
  params: StyleParams;
  /** Card ids that appeared for the Hometown franchise. */
  hometown?: Set<string>;
}

export interface Lean {
  /** Wins of attractiveness added for this slot. */
  wins: number;
  /** Short reason shown next to the pick, when the lean mattered. */
  why?: string;
}

export interface Style {
  id: string;
  name: string;
  /** One line for the chip. */
  tagline: string;
  /** What it does, for the help text. */
  help: string;
  lean?: (c: Card, group: SlotGroup, env: StyleEnv) => Lean;
  /**
   * Multipliers on how much a win in each part of the roster is worth to this
   * style. Money follows: the filler spends where a dollar buys the most
   * weighted wins.
   */
  budget?: Partial<Record<SlotGroup, number>>;
  /** Pick this many star slots (lineup or top of the rotation) and pour money into them. */
  stars?: number;
  /** 0-1: pull every slot's importance toward the roster average (flat spending). */
  flatten?: number;
  /** Roll a theme from the seed. */
  roll?: (rng: Rng, ctx: RollContext) => StyleParams;
  /** Sentence describing the rolled theme. */
  themeNote?: (p: StyleParams) => string | null;
}

export interface RollContext {
  decades: number[];
  franchises: { id: string; name: string }[];
}

const hitting = (g: SlotGroup) => g === "lineup" || g === "bench";
const pitching = (g: SlotGroup) => g === "rotation" || g === "closer" || g === "bullpen";
const grade = (v: number | undefined) => (v === undefined ? "?" : String(v));
const none: Lean = { wins: 0 };

export type WildTrait = "power" | "speed" | "eye" | "contact" | "avoid_k" | "stuff" | "control" | "stamina" | "lefty" | "old" | "young";
const WILD_TRAITS: WildTrait[] = ["power", "speed", "eye", "contact", "avoid_k", "stuff", "control", "stamina", "lefty", "old", "young"];

function wildLean(c: Card, g: SlotGroup, t: WildTrait): number {
  switch (t) {
    case "lefty": return hitting(g) ? (c.bats === "L" ? 1 : c.bats === "B" ? 0.5 : 0) : c.throws === "L" ? 1 : 0;
    case "old": return (c.age ?? 28) >= 33 ? 1 : 0;
    case "young": return (c.age ?? 28) <= 25 ? 1 : 0;
    case "stuff": case "control": case "stamina": return pitching(g) ? pz(c, t) : 0;
    default: return hitting(g) ? hz(c, t) : 0;
  }
}

export const STYLES: Style[] = [
  {
    id: "balanced", name: "By the Book", tagline: "Best value at every spot",
    help: "No lean. Spreads the budget the way most winning clubs do and takes the best value at each position.",
  },
  {
    id: "power", name: "Power Bats", tagline: "Home runs up and down the lineup",
    help: "Leans toward hitters with Power grades; puts more of the budget into the lineup.",
    budget: { lineup: 1.25, rotation: 0.85 },
    lean: (c, g) => {
      if (!hitting(g)) return none;
      const w = 1.1 * hz(c, "power") + 0.2 * hz(c, "eye");
      return { wins: w, why: w > 0.6 ? `Power ${grade(c.bat?.ratings.power)}` : undefined };
    },
  },
  {
    id: "speed", name: "Speed Kills", tagline: "Runners, contact, pressure",
    help: "Leans toward fast hitters who make contact and steal. Steals and extra bases matter more in low-scoring eras.",
    lean: (c, g) => {
      if (!hitting(g)) return none;
      const w = 1.0 * hz(c, "speed") + 0.45 * hz(c, "contact") + ((c.bat?.sbAtt ?? 0) > 0.15 ? 0.4 : 0);
      return { wins: w, why: w > 0.6 ? `Speed ${grade(c.bat?.ratings.speed)}` : undefined };
    },
  },
  {
    id: "obp", name: "On-Base Machines", tagline: "Walks, patience, traffic",
    help: "Leans toward hitters with Eye grades and high on-base skills.",
    lean: (c, g) => {
      if (!hitting(g)) return none;
      const w = 1.0 * hz(c, "eye") + 0.45 * hz(c, "contact");
      return { wins: w, why: w > 0.6 ? `Eye ${grade(c.bat?.ratings.eye)}` : undefined };
    },
  },
  {
    id: "contact", name: "Bat Control", tagline: "Put it in play",
    help: "Leans toward hitters who rarely strike out and hit for average.",
    lean: (c, g) => {
      if (!hitting(g)) return none;
      const w = 1.0 * hz(c, "avoid_k") + 0.6 * hz(c, "contact");
      return { wins: w, why: w > 0.6 ? `Avoid K ${grade(c.bat?.ratings.avoid_k)}` : undefined };
    },
  },
  {
    id: "lefty", name: "Lefty Heavy", tagline: "Left-handed bats and arms",
    help: "Leans hard toward left-handed hitters (switch hitters count half) and left-handed pitchers. Strong in a park with a short right field; exposed to left-handed relievers.",
    lean: (c, g) => {
      if (hitting(g)) {
        const w = c.bats === "L" ? 1.6 : c.bats === "B" ? 0.8 : 0;
        return { wins: w, why: w ? (c.bats === "L" ? "Bats left" : "Switch hitter") : undefined };
      }
      const w = c.throws === "L" ? 1.2 : 0;
      return { wins: w, why: w ? "Throws left" : undefined };
    },
  },
  {
    id: "ace", name: "Ace Rotation", tagline: "Spend on starters",
    help: "Moves money into the rotation and leans toward starters with Stuff and Stamina.",
    budget: { rotation: 1.8, lineup: 0.85, bullpen: 0.6 },
    lean: (c, g) => {
      if (g !== "rotation") return none;
      const w = 0.6 * pz(c, "stuff") + 0.5 * pz(c, "stamina");
      return { wins: w, why: w > 0.6 ? `Stuff ${grade(c.pit?.ratings.stuff)}, Stamina ${grade(c.pit?.ratings.stamina)}` : undefined };
    },
  },
  {
    id: "pen", name: "Lockdown Bullpen", tagline: "Shorten the game",
    help: "Moves money into the closer and bullpen and leans toward relievers with Stuff.",
    budget: { closer: 2.6, bullpen: 2.0, rotation: 0.8 },
    lean: (c, g) => {
      if (g !== "closer" && g !== "bullpen") return none;
      const w = 0.8 * pz(c, "stuff");
      return { wins: w, why: w > 0.6 ? `Stuff ${grade(c.pit?.ratings.stuff)}` : undefined };
    },
  },
  {
    id: "gas", name: "Strikeout Staff", tagline: "Missing bats",
    help: "Leans toward pitchers with Stuff grades, starters and relievers alike.",
    lean: (c, g) => {
      if (!pitching(g)) return none;
      const w = 0.9 * pz(c, "stuff");
      return { wins: w, why: w > 0.6 ? `Stuff ${grade(c.pit?.ratings.stuff)}` : undefined };
    },
  },
  {
    id: "control", name: "Control Artists", tagline: "No free passes",
    help: "Leans toward pitchers with Control and home-run avoidance.",
    lean: (c, g) => {
      if (!pitching(g)) return none;
      const w = 0.8 * pz(c, "control") + 0.4 * pz(c, "hr_avoid");
      return { wins: w, why: w > 0.6 ? `Control ${grade(c.pit?.ratings.control)}` : undefined };
    },
  },
  {
    id: "stars", name: "Stars & Scrubs", tagline: "Two or three superstars, minimum everywhere else",
    help: "Picks three slots at random and pours the budget into them; the rest go near the minimum. Stars cost a premium per win, so this is a bet on the stars.",
    stars: 3,
  },
  {
    id: "depth", name: "No Weak Links", tagline: "Solid 1 through 26",
    help: "Spreads the budget flat so there's no hole in the lineup, rotation or bench.",
    flatten: 0.7, budget: { bench: 2.2, bullpen: 1.2 },
  },
  {
    id: "moneyball", name: "Moneyball", tagline: "Wins per dollar",
    help: "Stars cost a premium per win, so this spreads money where wins are cheapest and leans toward walks and on-base skills.",
    flatten: 0.4,
    lean: (c, g) => {
      if (!hitting(g)) return none;
      const w = 0.6 * hz(c, "eye");
      return { wins: w, why: w > 0.5 ? `Eye ${grade(c.bat?.ratings.eye)}` : undefined };
    },
  },
  {
    id: "time", name: "Time Machine", tagline: "One decade, rolled at random",
    help: "Rolls a decade from the seed and leans hard toward it. Reroll for a different decade.",
    roll: (rng, ctx) => ({ decade: ctx.decades[Math.floor(rng.next() * ctx.decades.length)] }),
    themeNote: (p) => (p.decade ? `Time Machine landed on the ${p.decade}s.` : null),
    lean: (c, _g, env) => {
      const d = env.params.decade;
      if (d === undefined) return none;
      const w = c.year >= d && c.year < d + 10 ? 2.6 : 0;
      return { wins: w, why: w ? `${d}s` : undefined };
    },
  },
  {
    id: "hometown", name: "Hometown", tagline: "One franchise, any era",
    help: "Leans hard toward players who played for one franchise, in any season. Pick the franchise or let the seed choose.",
    roll: (rng, ctx) => {
      const f = ctx.franchises[Math.floor(rng.next() * ctx.franchises.length)];
      return f ? { franch: f.id, franchName: f.name } : {};
    },
    themeNote: (p) => (p.franchName ? `Hometown: ${p.franchName}.` : null),
    lean: (c, _g, env) => {
      const w = env.hometown?.has(c.id) ? 2.6 : 0;
      return { wins: w, why: w ? (env.params.franchName ?? "Hometown") : undefined };
    },
  },
  {
    id: "barnstormers", name: "Barnstormers", tagline: "Negro Leagues stars",
    help: "Leans hard toward the Negro Leagues and the independent Black clubs before them.",
    lean: (c) => {
      const w = ["NA", "NL", "AA", "UA", "PL", "AL", "FL"].includes(c.lg) ? 0 : 2.4;
      return { wins: w, why: w ? "Negro Leagues" : undefined };
    },
  },
  {
    id: "young", name: "Young Guns", tagline: "25 and under",
    help: "Leans toward seasons played at age 25 or younger.",
    lean: (c) => {
      const a = c.age;
      const w = a === undefined ? 0 : a <= 23 ? 2.0 : a <= 25 ? 1.5 : 0;
      return { wins: w, why: w ? `Age ${a}` : undefined };
    },
  },
  {
    id: "vets", name: "Graybeards", tagline: "33 and over",
    help: "Leans toward seasons played at 33 or older.",
    lean: (c) => {
      const a = c.age;
      const w = a === undefined ? 0 : a >= 36 ? 2.0 : a >= 33 ? 1.5 : 0;
      return { wins: w, why: w ? `Age ${a}` : undefined };
    },
  },
  {
    id: "wild", name: "Wild Card", tagline: "A new identity every roll",
    help: "Rolls two random traits and leans toward them. Every reroll is a different club.",
    roll: (rng) => {
      const pool = [...WILD_TRAITS];
      const pick = () => pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!;
      return { wild: [{ trait: pick(), weight: 0.8 + rng.next() * 0.8 }, { trait: pick(), weight: 0.5 + rng.next() * 0.6 }] };
    },
    themeNote: (p) => (p.wild ? `Wild Card rolled ${p.wild.map((w) => WILD_LABEL[w.trait]).join(" and ")}.` : null),
    lean: (c, g, env) => {
      let w = 0;
      let why: string | undefined;
      for (const t of env.params.wild ?? []) {
        const v = t.weight * wildLean(c, g, t.trait);
        if (v > 0.6 && !why) why = WILD_LABEL[t.trait];
        w += v;
      }
      return { wins: w, why };
    },
  },
];

const WILD_LABEL: Record<WildTrait, string> = {
  power: "power", speed: "speed", eye: "patience", contact: "contact", avoid_k: "bat control",
  stuff: "strikeout stuff", control: "control", stamina: "workhorses", lefty: "lefties", old: "veterans", young: "youth",
};

export const styleById = (id: string): Style => {
  const s = STYLES.find((x) => x.id === id);
  if (!s) throw new Error(`unknown style "${id}". Known: ${STYLES.map((x) => x.id).join(", ")}`);
  return s;
};
