/**
 * Where the ball goes on every play of a watched game (D-107), and who goes
 * after it. The engine decides what happened, not how it looked, so the path
 * is drawn to fit: seeded by the game and the play (a replay looks the same
 * every time), pulled by the batter's hand, held inside this park's fences.
 *
 * The field draws it (ui/LiveField.tsx) and the man on the radio calls it
 * (game/booth.ts, D-210), so the words and the picture always agree.
 */
import type { PbpEvent } from "@prime/engine";
import { fenceAt, type ParkSpec } from "@prime/parks";

/** Feet from home plate: x to the right, y up to the outfield is negative. */
export type P = [number, number];

export interface Flight {
  kind: "air" | "ground" | "pitch" | "none";
  /** Samples of the ball: ground x, y and height (ft). */
  path: { x: number; y: number; h: number }[];
  /** A fielder runs to this spot (the catch, the stop, or the wall he runs out of), and which one. */
  chase?: P;
  who?: string;
  caught?: boolean;
  out?: boolean;
  /** The batter lets it go: a runner is on the move (D-200). */
  take?: boolean;
  label: string;
  big?: boolean;
  /** Degrees off dead center, left field below zero. */
  deg?: number;
  /** How deep it was caught, as a share of the way to the fence; on a home run, feet past it. */
  deep?: number;
  past?: number;
  /** How long it takes at the normal speed (ms), and when in that time everybody knows how it ends. */
  ms: number;
  tell: number;
}

export const at = (r: number, deg: number): P => { const a = (deg * Math.PI) / 180; return [r * Math.sin(a), -r * Math.cos(a)]; };
export const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function rng(seed: string) {
  let s = 2166136261;
  for (const ch of seed) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const LABEL: Record<string, string> = {
  K: "STRIKEOUT", BB: "WALK", IBB: "INTENTIONAL WALK", HBP: "HIT BY PITCH", "1B": "SINGLE", "2B": "DOUBLE!", "3B": "TRIPLE!", HR: "HOME RUN!",
  "OUT:GB": "GROUNDOUT", "OUT:FB": "FLYOUT", "OUT:LD": "LINEOUT", "OUT:PU": "POP OUT", DP: "DOUBLE PLAY", ROE: "ERROR!", SH: "SAC BUNT", SF: "SAC FLY", FC: "FIELDER'S CHOICE",
  WP: "WILD PITCH", PB: "PASSED BALL", BK: "BALK", LDP: "DOUBLE PLAY", "1B:BUNT": "BUNT SINGLE", "FC:BUNT": "LEAD MAN OUT",
  "SUB:P": "NEW PITCHER", "SUB:PH": "PINCH HITTER", "SUB:PR": "PINCH RUNNER", "SUB:DEF": "NEW GLOVE",
};

/** How far the fence is, this many degrees off center. */
export const fenceOf = (spec: ParkSpec) => (deg: number) => Math.max(60, Math.min(fenceAt(spec.fence, deg, spec.shape), 1200));

/** Where the nine stand. */
export function fielders(F: (d: number) => number): Record<string, P> {
  return {
    P: [0, -60.5], C: [0, 7], "1B": at(102, 37), "2B": at(148, 14), SS: at(148, -14), "3B": at(102, -37),
    LF: at(F(-28) * 0.76, -28), CF: at(F(0) * 0.78, 0), RF: at(F(28) * 0.76, 28),
  };
}
const OUTFIELD = ["LF", "CF", "RF"], INFIELD = ["P", "1B", "2B", "SS", "3B"];

/** Who gets the grounders: short and second most of them, the corners the ones pulled down the line, the pitcher one in eleven. [degrees, feet] to where each is fielded, and how often for a righty and a lefty. */
const GROUND: [string, number, number, number, number][] = [["3B", -36, 100, 0.25, 0.13], ["SS", -15, 138, 0.33, 0.21], ["2B", 15, 138, 0.21, 0.33], ["1B", 36, 98, 0.12, 0.24], ["P", 0, 62, 0.09, 0.09]];

export function planPlay(e: PbpEvent, F: (d: number) => number, seed: string, hand: string | undefined): Flight {
  const r = rng(seed);
  const pull = hand === "L" ? 1 : hand === "S" || hand === "B" ? (r() < 0.5 ? 1 : -1) : -1;
  const spray = (spread: number, bias = 10) => Math.max(-44, Math.min(44, (r() * 2 - 1) * spread + pull * bias * r()));
  const label = LABEL[e.event] ?? (e.event.startsWith("SB") ? "STOLEN BASE" : e.event.startsWith("CS") ? "CAUGHT STEALING" : e.event.startsWith("SUB") ? "" : e.event);
  const home: P = [0, 0], spots = fielders(F);
  const near = (to: P, of: string[]) => of.reduce((best, k) => (Math.hypot(spots[k]![0] - to[0], spots[k]![1] - to[1]) < Math.hypot(spots[best]![0] - to[0], spots[best]![1] - to[1]) ? k : best));
  const air = (land: P, peak: number, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(home, land, t); return { x, y, h: 4 * peak * t * (1 - t) }; });
  const roll = (from: P, to: P, hop: number, n = 18) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(from, to, 1 - (1 - t) ** 2); return { x, y, h: Math.abs(Math.sin(t * Math.PI * 2.5)) * hop * (1 - t) }; });
  const ground = (to: P, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(home, to, t); return { x, y, h: Math.abs(Math.sin(t * Math.PI * 3)) * 6 * (1 - t) }; });
  const pitch = (): Flight["path"] => Array.from({ length: 13 }, (_, i) => { const t = i / 12; return { x: (r() - 0.5) * 2 * t, y: -60.5 * (1 - t), h: 6 - t * 3 }; });

  switch (e.event) {
    case "HR": {
      const d = spray(32, 12), past = 25 + r() * 60, wall = at(F(d) - 9, d);
      return { kind: "air", path: air(at(F(d) + past, d), 95 + r() * 40, 46), chase: wall, who: near(wall, OUTFIELD), label, big: true, deg: d, past, ms: 1750, tell: 0.84 };
    }
    case "3B": {
      const d = (r() < 0.5 ? -1 : 1) * (26 + r() * 16), land = at(F(d) * (0.8 + r() * 0.08), d), stop = at(F(d) - 30, d);
      return { kind: "air", path: [...air(land, 30 + r() * 20), ...roll(land, at(F(d) - 6, d), 10).slice(1), ...roll(at(F(d) - 6, d), at(F(d) - 40, d + (d < 0 ? 4 : -4)), 4, 10).slice(1)], chase: stop, who: near(stop, OUTFIELD), label, big: true, deg: d, ms: 1900, tell: 0.7 };
    }
    case "2B": {
      const d = r() < 0.35 ? (r() < 0.5 ? -1 : 1) * (38 + r() * 6) : spray(38, 8), land = at(F(d) * (0.72 + r() * 0.14), d), stop = at(F(d) - 26, d);
      return { kind: "air", path: [...air(land, 22 + r() * 22), ...roll(land, at(F(d) - 8, d), 8).slice(1), ...roll(at(F(d) - 8, d), at(F(d) - 28, d), 3, 8).slice(1)], chase: stop, who: near(stop, OUTFIELD), label, big: true, deg: d, ms: 1600, tell: 0.66 };
    }
    case "1B": {
      if (r() < 0.5) {
        // Through the left side, back up the middle, or through the right side: never straight at an infielder.
        const side = r() < 0.24 ? 0 : r() < 0.6 ? pull : -pull, d = side ? side * (23 + r() * 7) : (r() * 2 - 1) * 5, to = at(195 + r() * 35, d);
        return { kind: "ground", path: ground(to), chase: to, who: near(to, OUTFIELD), label, deg: d, ms: 1050, tell: 0.72 };
      }
      const d = spray(34, 8), land = at(165 + r() * 70, d), stop = at(Math.hypot(...land) + 28, d);
      return { kind: "air", path: [...air(land, 10 + r() * 14), ...roll(land, at(Math.hypot(...land) + 30, d), 5).slice(1)], chase: stop, who: near(stop, OUTFIELD), label, deg: d, ms: 1100, tell: 0.66 };
    }
    case "OUT:FB": case "SF": {
      // A run scores from third on a fly that goes some way.
      const d = spray(38, 10), deep = e.event === "SF" ? 0.76 + r() * 0.19 : 0.66 + r() * 0.3, land = at(F(d) * deep, d);
      return { kind: "air", path: air(land, 70 + r() * 50), chase: land, who: near(land, OUTFIELD), caught: true, out: true, label, deg: d, deep, ms: 1450, tell: 0.97 };
    }
    case "OUT:LD": case "LDP": {
      const d = spray(40, 10), land = at(110 + r() * 150, d);
      return { kind: "air", path: air(land, 8 + r() * 8, 24), chase: land, who: near(land, [...INFIELD.slice(1), ...OUTFIELD]), caught: true, out: true, label, deg: d, ms: 850, tell: 0.96 };
    }
    case "OUT:PU": {
      const d = spray(40, 6), land = at(70 + r() * 90, d);
      return { kind: "air", path: air(land, 90 + r() * 40, 36), chase: land, who: near(land, INFIELD.slice(1)), caught: true, out: true, label, deg: d, ms: 1400, tell: 0.97 };
    }
    case "OUT:GB": case "DP": case "FC": case "ROE": {
      const lefty = pull > 0;
      let u = r() * GROUND.reduce((s, x) => s + x[lefty ? 4 : 3], 0), g = GROUND[0]!;
      for (const x of GROUND) { g = x; u -= x[lefty ? 4 : 3]; if (u < 0) break; }
      const d = g[1] + (r() * 2 - 1) * (g[0] === "P" ? 4 : 6), to = at(g[2] + (r() * 2 - 1) * (g[0] === "P" ? 5 : 10), d);
      return { kind: "ground", path: ground(to), chase: to, who: g[0], out: e.event !== "ROE", label, deg: d, ms: e.event === "DP" ? 1200 : 950, tell: 0.8 };
    }
    case "SH": case "FC:BUNT": case "1B:BUNT": {
      const d = (r() < 0.5 ? -1 : 1) * (10 + r() * 25), to = at(24 + r() * 16, d);
      return { kind: "ground", path: ground(to, 14), chase: to, who: "P", out: e.event !== "1B:BUNT", label, deg: d, ms: 950, tell: 0.75 };
    }
    // The runner goes with the pitch.
    case "SB2": case "SB3": case "SBH": case "SB4": case "CS2": case "CS3": case "CS4":
      return { kind: "pitch", path: pitch(), label, out: e.event.startsWith("CS"), take: true, ms: 900, tell: 0.85 };
    case "K": case "BB": case "IBB": case "HBP": case "WP": case "PB":
      return { kind: "pitch", path: pitch(), label, out: e.event === "K", ms: 520, tell: 0.8 };
    default:
      return { kind: "none", path: [], label, ms: 0, tell: 0 };
  }
}
