/**
 * Starting points for the builder: original parks, each a different way to
 * play. None copies a real park; "plays most like" names the real ones.
 */
import { NEUTRAL, type ParkSpec } from "./model.js";

export interface Archetype {
  id: string;
  name: string;
  /** One line on how it plays. */
  pitch: string;
  spec: ParkSpec;
}

const park = (name: string, o: Partial<ParkSpec>): ParkSpec => ({ ...NEUTRAL, name, ...o });

export const ARCHETYPES: Archetype[] = [
  {
    id: "neutral", name: "Neutral Grounds", pitch: "Average in every way. The control group.",
    spec: park("Neutral Grounds", {}),
  },
  {
    id: "bandbox", name: "The Bandbox", pitch: "Short fences, warm nights, the wind blowing out. Bring sluggers; pity your pitchers.",
    spec: park("The Bandbox", {
      fence: { lf: 322, lcf: 364, cf: 394, rcf: 364, rf: 322 }, temp: 82, humidity: 60, wind: { mph: 4, toward: 0 }, foul: 0.3,
    }),
  },
  {
    id: "cathedral", name: "The Cathedral", pitch: "Deep alleys, heavy sea air, acres of foul ground. Pitching and defense win here.",
    spec: park("The Cathedral", {
      fence: { lf: 336, lcf: 385, cf: 412, rcf: 385, rf: 336 }, wall: { lf: 10, lcf: 10, cf: 10, rcf: 10, rf: 10 },
      altitude: 15, temp: 64, humidity: 75, wind: { mph: 3, toward: 180 }, foul: 0.85,
    }),
  },
  {
    id: "milehigh", name: "Mile High Yard", pitch: "Thin air: fly balls carry, curveballs hang, and the outfield is huge to make up for it.",
    spec: park("Mile High Yard", {
      fence: { lf: 345, lcf: 390, cf: 415, rcf: 385, rf: 350 }, altitude: 5280, temp: 76, humidity: 35, humidor: true,
    }),
  },
  {
    id: "monster", name: "The Green Wall", pitch: "A towering wall down a short left field: wall-ball doubles for righties, a short porch in right for lefties.",
    spec: park("The Green Wall", {
      fence: { lf: 308, lcf: 376, cf: 395, rcf: 385, rf: 305 }, wall: { lf: 36, lcf: 36, cf: 17, rcf: 6, rf: 4 }, quirk: 0.4, foul: 0.25,
    }),
  },
  {
    id: "horseshoe", name: "The Horseshoe", pitch: "Short porches down both lines, a center field that goes on forever. Pull it or watch it get caught.",
    spec: park("The Horseshoe", {
      fence: { lf: 272, lcf: 350, cf: 470, rcf: 350, rf: 266 }, wall: { lf: 14, lcf: 16, cf: 10, rcf: 16, rf: 12 }, quirk: 0.6, foul: 0.4,
    }),
  },
  {
    id: "alleys", name: "Triples Alley", pitch: "Gaps you could land a plane in and a fast carpet. Speed kills.",
    spec: park("Triples Alley", {
      fence: { lf: 335, lcf: 400, cf: 422, rcf: 400, rf: 335 }, wall: { lf: 10, lcf: 10, cf: 10, rcf: 10, rf: 10 }, surface: "turf", quirk: 0.3,
    }),
  },
  {
    id: "dome", name: "The Turf Dome", pitch: "Perfect conditions, no wind, fast turf and a clean batter's eye. Contact and speed play up.",
    spec: park("The Turf Dome", { roof: "dome", surface: "turf", backdrop: "great", foul: 0.6 }),
  },
  {
    id: "windtunnel", name: "The Wind Tunnel", pitch: "A steady gale out to left. Righty power plays up; fly-ball pitchers suffer.",
    spec: park("The Wind Tunnel", { fence: { lf: 330, lcf: 370, cf: 400, rcf: 378, rf: 338 }, wind: { mph: 10, toward: -40 }, temp: 75 }),
  },
  {
    id: "lakefront", name: "Lakefront Park", pitch: "A cold breeze off the water knocks fly balls down all spring.",
    spec: park("Lakefront Park", { temp: 60, humidity: 70, wind: { mph: 7, toward: 180 }, altitude: 600 }),
  },
  {
    id: "sandlot", name: "The Sandlot", pitch: "Small, quirky and slow: short fences, a lumpy infield and a sun-bleached backdrop.",
    spec: park("The Sandlot", {
      fence: { lf: 312, lcf: 352, cf: 375, rcf: 352, rf: 312 }, wall: { lf: 6, lcf: 6, cf: 8, rcf: 6, rf: 6 },
      infield: "slow", quirk: 0.8, foul: 0.2, backdrop: "poor", temp: 80,
    }),
  },
];

export const archetypeById = (id: string) => ARCHETYPES.find((a) => a.id === id);
