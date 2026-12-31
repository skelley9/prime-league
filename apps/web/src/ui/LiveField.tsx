/**
 * The live game in its park (D-107): the home club's park drawn as it is,
 * with nine fielders, the runners on base, and every ball in play flying,
 * bouncing and rolling in arcade style: a fly ball's arc and its shadow, a
 * liner, a grounder skipping through the hole, a double banging off the
 * wall, a homer leaving the yard. Strikeouts and walks get the pitch.
 *
 * The engine decides outcomes, not trajectories, so the path is drawn to fit
 * the outcome: seeded by the game and the play (the same replay looks the
 * same), pulled by the batter's hand, held inside this park's fences.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { PbpEvent } from "@prime/engine";
import { fenceAt, fieldSvg, fieldViewBox, type ParkSpec } from "@prime/parks";
import type { Kit, Look } from "../game/avatar.js";
import { basePoint, type Move } from "../game/runners.js";
import type { Pose } from "../game/sprite.js";
import { FieldSprite } from "./Avatar.js";

/** A little player in the live game (D-180). */
export interface Member { look: Look; kit: Kit; helmet?: boolean }
/** Who is on the field for this play: the nine, the batter, the one up next, and every runner's move. */
export interface Cast { fielders: Partial<Record<string, Member>>; batter?: Member; next?: Member; moves: (Move & { m?: Member })[] }

type P = [number, number];
interface Plan {
  kind: "air" | "ground" | "pitch" | "none";
  /** Samples of the ball: ground x, y and height (ft). */
  path: { x: number; y: number; h: number }[];
  /** A fielder runs to this spot (the catch or the stop). */
  chase?: P;
  caught?: boolean;
  out?: boolean;
  /** The batter lets it go: a runner is on the move (D-200). */
  take?: boolean;
  label: string;
  big?: boolean;
}

const at = (r: number, deg: number): P => { const a = (deg * Math.PI) / 180; return [r * Math.sin(a), -r * Math.cos(a)]; };
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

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

/** Where the nine stand. */
export function fielders(F: (d: number) => number): Record<string, P> {
  return {
    P: [0, -60.5], C: [0, 7], "1B": at(102, 37), "2B": at(148, 14), SS: at(148, -14), "3B": at(102, -37),
    LF: at(F(-28) * 0.76, -28), CF: at(F(0) * 0.78, 0), RF: at(F(28) * 0.76, 28),
  };
}

export function planPlay(e: PbpEvent, F: (d: number) => number, seed: string, hand: string | undefined): Plan {
  const r = rng(seed);
  const pull = hand === "L" ? 1 : hand === "S" || hand === "B" ? (r() < 0.5 ? 1 : -1) : -1;
  const spray = (spread: number, bias = 10) => Math.max(-44, Math.min(44, (r() * 2 - 1) * spread + pull * bias * r()));
  const label = LABEL[e.event] ?? (e.event.startsWith("SB") ? "STOLEN BASE" : e.event.startsWith("CS") ? "CAUGHT STEALING" : e.event.startsWith("SUB") ? "" : e.event);
  const home: P = [0, 0];
  const air = (land: P, peak: number, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(home, land, t); return { x, y, h: 4 * peak * t * (1 - t) }; });
  const roll = (from: P, to: P, hop: number, n = 18) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(from, to, 1 - (1 - t) ** 2); return { x, y, h: Math.abs(Math.sin(t * Math.PI * 2.5)) * hop * (1 - t) }; });
  const ground = (to: P, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; const [x, y] = lerp(home, to, t); return { x, y, h: Math.abs(Math.sin(t * Math.PI * 3)) * 6 * (1 - t) }; });
  const pitch = (): Plan["path"] => Array.from({ length: 13 }, (_, i) => { const t = i / 12; return { x: (r() - 0.5) * 2 * t, y: -60.5 * (1 - t), h: 6 - t * 3 }; });

  switch (e.event) {
    case "HR": {
      const d = spray(32, 12), dist = F(d) + 25 + r() * 60;
      return { kind: "air", path: air(at(dist, d), 95 + r() * 40, 46), label, big: true };
    }
    case "3B": {
      const d = (r() < 0.5 ? -1 : 1) * (26 + r() * 16), land = at(F(d) * (0.8 + r() * 0.08), d);
      return { kind: "air", path: [...air(land, 30 + r() * 20), ...roll(land, at(F(d) - 6, d), 10).slice(1), ...roll(at(F(d) - 6, d), at(F(d) - 40, d + (d < 0 ? 4 : -4)), 4, 10).slice(1)], chase: at(F(d) - 30, d), label, big: true };
    }
    case "2B": {
      const d = r() < 0.35 ? (r() < 0.5 ? -1 : 1) * (38 + r() * 6) : spray(38, 8), land = at(F(d) * (0.72 + r() * 0.14), d);
      return { kind: "air", path: [...air(land, 22 + r() * 22), ...roll(land, at(F(d) - 8, d), 8).slice(1), ...roll(at(F(d) - 8, d), at(F(d) - 28, d), 3, 8).slice(1)], chase: at(F(d) - 26, d), label, big: true };
    }
    case "1B": {
      if (r() < 0.5) {
        const d = (r() < 0.5 ? -1 : 1) * (6 + r() * 12) + (r() < 0.5 ? 0 : pull * 20), to = at(185 + r() * 40, Math.max(-40, Math.min(40, d)));
        return { kind: "ground", path: ground(to), chase: to, label };
      }
      const d = spray(34, 8), land = at(165 + r() * 70, d);
      return { kind: "air", path: [...air(land, 10 + r() * 14), ...roll(land, at(Math.hypot(...land) + 30, d), 5).slice(1)], chase: at(Math.hypot(...land) + 28, d), label };
    }
    case "OUT:FB": case "SF": {
      const d = spray(38, 10), land = at(F(d) * (0.68 + r() * 0.24), d);
      return { kind: "air", path: air(land, 70 + r() * 50), chase: land, caught: true, out: true, label };
    }
    case "OUT:LD": case "LDP": {
      const d = spray(40, 10), land = at(110 + r() * 150, d);
      return { kind: "air", path: air(land, 8 + r() * 8, 24), chase: land, caught: true, out: true, label };
    }
    case "OUT:PU": {
      const d = spray(40, 6), land = at(50 + r() * 110, d);
      return { kind: "air", path: air(land, 90 + r() * 40, 36), chase: land, caught: true, out: true, label };
    }
    case "OUT:GB": case "DP": case "FC": case "ROE": {
      const d = (r() < 0.5 ? -1 : 1) * (8 + r() * 32) * (r() < 0.65 ? 1 : 1) + pull * 4, to = at(95 + r() * 40, Math.max(-42, Math.min(42, d)));
      return { kind: "ground", path: ground(to), chase: to, out: e.event !== "ROE", label };
    }
    case "SH": case "FC:BUNT": case "1B:BUNT": {
      const d = (r() < 0.5 ? -1 : 1) * (10 + r() * 25), to = at(24 + r() * 16, d);
      return { kind: "ground", path: ground(to, 14), chase: to, out: e.event !== "1B:BUNT", label };
    }
    // The runner goes with the pitch.
    case "SB2": case "SB3": case "CS2": case "CS3":
      return { kind: "pitch", path: pitch(), label, out: e.event.startsWith("CS"), take: true };
    case "K": case "BB": case "IBB": case "HBP": case "WP": case "PB":
      return { kind: "pitch", path: pitch(), label, out: e.event === "K" };
    default:
      return { kind: "none", path: [], label };
  }
}

function nearest(pos: Record<string, P>, to: P, air: boolean): string {
  let best = "P", bd = Infinity;
  for (const [k, p] of Object.entries(pos)) {
    if (k === "C" || (air && k === "P")) continue;
    const d = Math.hypot(p[0] - to[0], p[1] - to[1]);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

const BASES: P[] = [[63.6, -63.6], [0, -127.3], [-63.6, -63.6]];

export function LiveField(p: {
  spec: ParkSpec; night: boolean; play?: PbpEvent; playKey: string; bases: number; duration: number;
  hand?: (id: string) => string | undefined; field: string; bat: string; still?: boolean; cast?: Cast;
}) {
  const F = useMemo(() => (d: number) => Math.max(60, Math.min(fenceAt(p.spec.fence, d, p.spec.shape), 1200)), [p.spec]);
  // Zoom to the field and the first rows of seats: the action is the point here.
  const { svg, vb } = useMemo(() => {
    const full = fieldSvg(p.spec, { width: 900, labels: false, time: p.night ? "night" : "day" });
    const fv = fieldViewBox(full) ?? [-500, -600, 1000, 800];
    let x0 = 0, x1 = 0, y0 = 0;
    for (let d = -45; d <= 45; d += 3) { const [x, y] = at(F(d), d); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); }
    const m = 40;
    const box: [number, number, number, number] = [Math.max(fv[0], x0 - m), Math.max(fv[1], y0 - m), 0, 0];
    box[2] = Math.min(fv[0] + fv[2], x1 + m) - box[0];
    box[3] = Math.min(fv[1] + fv[3], 70) - box[1];
    const cropped = full.replace(/viewBox="[^"]*" width="\d+" height="\d+"/, `viewBox="${box.join(" ")}" preserveAspectRatio="xMidYMid slice"`);
    return { svg: cropped, vb: box };
  }, [p.spec, p.night, F]);
  const home = useMemo(() => fielders(F), [F]);
  const plan = useMemo(() => (p.play ? planPlay(p.play, F, p.playKey, p.hand?.(p.play.batter)) : null), [p.play, p.playKey, F, p.hand]);
  const [t, setT] = useState(1);
  const raf = useRef(0);

  useEffect(() => {
    cancelAnimationFrame(raf.current);
    if (!plan || plan.kind === "none" || p.still) { setT(1); return; }
    const start = performance.now();
    const dur = Math.max(250, p.duration);
    const step = (now: number) => {
      const x = Math.min(1, (now - start) / dur);
      setT(x);
      if (x < 1) raf.current = requestAnimationFrame(step);
    };
    setT(0);
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [plan, p.duration, p.still]);

  // The ball now, and its trail.
  const path = plan?.path ?? [];
  const n = path.length;
  const idx = Math.min(n - 1, Math.floor(t * (n - 1)));
  const ball = n ? path[idx]! : null;
  const lift = 0.55;
  const trail = path.slice(0, idx + 1).map((q) => `${q.x.toFixed(1)},${(q.y - q.h * lift).toFixed(1)}`).join(" ");
  // The fielder who goes after it.
  const pos: Record<string, P> = { ...home };
  let chaser = "";
  if (plan?.chase) {
    chaser = nearest(home, plan.chase, plan.kind === "air");
    const from = home[chaser]!;
    const reach = plan.caught ? Math.min(1, t * 1.05) : Math.min(1, t * 1.15);
    const to: P = plan.caught ? plan.chase : lerp(from, plan.chase, 0.75);
    pos[chaser] = lerp(from, to, reach);
  }
  const caughtNow = plan?.caught && t >= 0.98;
  const bigWords = plan && t > 0.55 && plan.label ? plan.label : "";
  const fig = (k: string, [x, y]: P, color: string) => (
    <g key={k} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(1.5)`}>
      <ellipse cx={0} cy={5} rx={7} ry={3} fill="#000" fillOpacity={0.35} />
      <rect x={-4.5} y={-6} width={9} height={11} fill={color} stroke="#000" strokeWidth={1.6} />
      <rect x={-3} y={-12} width={6} height={6} fill="#d8b08c" stroke="#000" strokeWidth={1.4} />
      <rect x={-3.5} y={-13.5} width={7} height={3} fill={color} />
    </g>
  );

  // The little players (D-180), drawn back to front.
  const ease = (x: number) => 1 - (1 - x) * (1 - x);
  const frame = Math.floor(t * 10) % 2 ? "run1" : "run2";
  const sprites: { y: number; el: React.ReactNode }[] = [];
  const cast = p.cast;
  if (cast) {
    for (const [k, q] of Object.entries(pos)) {
      const m = cast.fielders[k];
      if (!m) { sprites.push({ y: q[1], el: fig(k, q, p.field) }); continue; }
      let pose: Pose = "stand";
      if (k === "C") pose = "crouch";
      else if (k === "P" && plan && t < 0.18 && plan.kind !== "none") pose = "pitch";
      else if (k === chaser) pose = caughtNow ? "catch" : t < 0.98 ? frame : plan?.out ? "throw" : "stand";
      sprites.push({ y: q[1], el: <FieldSprite key={k} look={m.look} kit={m.kit} pose={pose} x={q[0]} y={q[1] + 6} scale={2.3} /> });
    }
    const moving = !!plan && t < 1;
    let batterOnPath = false;
    for (const mv of cast.moves) {
      if (!mv.m) continue;
      if (mv.out && !moving) continue;
      const startAt = mv.batter ? 0.12 : 0.05;
      const f = !plan ? 1 : Math.max(0, Math.min(1, (t - startAt) / (1 - startAt)));
      const posn = mv.from + (mv.to - mv.from) * ease(f);
      if (mv.batter) { if (f <= 0) continue; batterOnPath = true; }
      const [x, y] = basePoint(posn);
      const run = moving && mv.to !== mv.from && f > 0 && f < 1;
      sprites.push({ y, el: <FieldSprite key={`r${mv.id}`} look={mv.m.look} kit={mv.m.kit} helmet={mv.m.helmet} pose={run ? frame : "stand"} x={x + (posn % 4 === 0 ? 0 : posn < 2 ? 7 : -7)} y={y + 9} scale={2.3} /> });
    }
    // The batter: in the box until he runs; after the play, the next man up.
    const atBat = plan && t < 1 ? cast.batter : cast.next;
    if (atBat && !batterOnPath) {
      const swung = plan && t < 1 && !plan.take && (plan.kind === "air" || plan.kind === "ground" ? t > 0.04 : plan.out && t > 0.45);
      sprites.push({ y: 4, el: <FieldSprite key="batter" look={atBat.look} kit={atBat.kit} helmet={atBat.helmet} pose={swung ? "swing" : "bat"} x={atBat.look.lefty ? 21 : -21} y={8} scale={2.3} /> });
    }
    sprites.sort((a, b) => a.y - b.y);
  }

  return (
    <div className="livefield">
      <div className="lf-park" style={{ aspectRatio: `${vb[2]} / ${vb[3]}` }} dangerouslySetInnerHTML={{ __html: svg }} />
      <svg className="lf-over" viewBox={vb.join(" ")} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {cast ? sprites.map((x) => x.el) : <>
          {Object.entries(pos).map(([k, q]) => fig(k, q, p.field))}
          {BASES.map((b, i) => (p.bases & (1 << i) ? fig(`run${i}`, [b[0] + (i === 1 ? 0 : i === 0 ? 6 : -6), b[1] + 8], p.bat) : null))}
          {(!plan || plan.kind === "pitch" || plan.kind === "none" || t < 0.15) && fig("bat", [-9, 3], p.bat)}
        </>}
        {trail && plan?.kind !== "pitch" && <polyline points={trail} fill="none" stroke="#F2B53A" strokeWidth={2.6} strokeDasharray="5 6" strokeLinecap="round" />}
        {ball && plan?.kind !== "none" && !caughtNow && (
          <>
            <ellipse cx={ball.x} cy={ball.y} rx={4.5} ry={2.2} fill="#000" fillOpacity={0.4} />
            <circle cx={ball.x} cy={ball.y - ball.h * lift} r={4 + Math.min(ball.h, 120) / 40} fill="#fffdf4" stroke="#000" strokeWidth={1.5} />
          </>
        )}
        {caughtNow && plan?.chase && <circle cx={plan.chase[0]} cy={plan.chase[1] - 10} r={4} fill="#fffdf4" stroke="#000" strokeWidth={1.4} />}
      </svg>
      {bigWords && <div key={p.playKey} className={`lf-pop ${plan?.big ? "big" : ""} ${plan?.out ? "out" : ""}`}>{bigWords}</div>}
    </div>
  );
}
