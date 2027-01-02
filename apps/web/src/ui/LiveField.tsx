/**
 * The live game in its park (D-107): the home club's park drawn as it is,
 * with nine fielders, the runners on base, and every ball in play flying,
 * bouncing and rolling in arcade style: a fly ball's arc and its shadow, a
 * liner, a grounder skipping through the hole, a double banging off the
 * wall, a homer leaving the yard. Strikeouts and walks get the pitch.
 *
 * Where the ball goes is in game/flight.ts, which the radio calls from too.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PbpEvent } from "@prime/engine";
import { fieldSvg, fieldViewBox, type ParkSpec } from "@prime/parks";
import type { Kit, Look } from "../game/avatar.js";
import { at, fenceOf, fielders, lerp, planPlay, type P } from "../game/flight.js";
import { basePoint, type Move } from "../game/runners.js";
import type { Pose } from "../game/sprite.js";
import { FieldSprite } from "./Avatar.js";

/** A little player in the live game (D-180). */
export interface Member { look: Look; kit: Kit; helmet?: boolean }
/** Who is on the field for this play: the nine, the batter, the one up next, and every runner's move. */
export interface Cast { fielders: Partial<Record<string, Member>>; batter?: Member; next?: Member; moves: (Move & { m?: Member })[] }

const BASES: P[] = [[63.6, -63.6], [0, -127.3], [-63.6, -63.6]];

/** The park as the live game shows it: the field and the first rows of seats, because the action is the point here. */
export function fieldArt(spec: ParkSpec, night: boolean): { svg: string; vb: [number, number, number, number] } {
  const F = fenceOf(spec), full = fieldSvg(spec, { width: 900, labels: false, time: night ? "night" : "day" }), fv = fieldViewBox(full) ?? [-500, -600, 1000, 800];
  let x0 = 0, x1 = 0, y0 = 0;
  for (let d = -45; d <= 45; d += 3) { const [x, y] = at(F(d), d); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); }
  const m = 40, vb: [number, number, number, number] = [Math.max(fv[0], x0 - m), Math.max(fv[1], y0 - m), 0, 0];
  vb[2] = Math.min(fv[0] + fv[2], x1 + m) - vb[0];
  vb[3] = Math.min(fv[1] + fv[3], 70) - vb[1];
  return { svg: full.replace(/viewBox="[^"]*" width="\d+" height="\d+"/, `viewBox="${vb.join(" ")}" preserveAspectRatio="xMidYMid slice"`), vb };
}

export function LiveField(p: {
  spec: ParkSpec; art: ReturnType<typeof fieldArt>; play?: PbpEvent; playKey: string; bases: number; duration: number;
  hand?: (id: string) => string | undefined; field: string; bat: string; still?: boolean; cast?: Cast;
}) {
  const F = useMemo(() => fenceOf(p.spec), [p.spec]);
  const { svg, vb } = p.art;
  const home = useMemo(() => fielders(F), [F]);
  const plan = useMemo(() => (p.play ? planPlay(p.play, F, p.playKey, p.hand?.(p.play.batter)) : null), [p.play, p.playKey, F, p.hand]);
  const [t, setT] = useState(1);
  const raf = useRef(0);

  // Before the page is drawn: a play must never show its end for a frame first.
  useLayoutEffect(() => {
    cancelAnimationFrame(raf.current);
    if (!plan || plan.kind === "none" || p.still) { setT(1); return; }
    const start = performance.now();
    const dur = Math.max(200, p.duration);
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
  if (plan?.chase && plan.who) {
    chaser = plan.who;
    const from = home[chaser]!;
    const reach = plan.caught ? Math.min(1, t * 1.05) : Math.min(1, t * 1.15);
    const to: P = plan.caught ? plan.chase : lerp(from, plan.chase, 0.75);
    pos[chaser] = lerp(from, to, reach);
  }
  const caughtNow = plan?.caught && t >= 0.98;
  const bigWords = plan && t >= plan.tell && plan.label ? plan.label : "";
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
