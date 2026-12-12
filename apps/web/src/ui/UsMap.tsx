/**
 * A pixel map of the United States drawn from the towns themselves: every
 * Census place, town and ZIP code is a lit square on the scoreboard green,
 * brighter where towns crowd together. Tap anywhere to drop a pin.
 */
import { useEffect, useRef } from "react";
import type { Places } from "../data/places.js";
import { MAP_H, MAP_W, project, unproject } from "./usmap.js";

const CELL = 4;
let grid: { places: Places; cells: Map<number, number> } | null = null;

function cellsFor(places: Places) {
  if (grid?.places === places) return grid.cells;
  const cells = new Map<number, number>();
  for (const p of places.all) {
    const [x, y] = project(p.lat, p.lon);
    const k = Math.floor(y / CELL) * 1000 + Math.floor(x / CELL);
    cells.set(k, (cells.get(k) ?? 0) + 1 + p.pop / 50000);
  }
  grid = { places, cells };
  return cells;
}

export interface Pin { lat: number; lon: number; label?: string }

export function UsMap({ places, pin, marks, onPick, label }: { places: Places; pin?: Pin | null; marks?: Pin[]; onPick?: (lat: number, lon: number) => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // One canvas pixel per map cell, scaled up crisp by CSS: true pixel art at any size.
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    ctx.fillStyle = "#1E3B2F";
    ctx.fillRect(0, 0, cv.width, cv.height);
    for (const [k, n] of cellsFor(places)) {
      const x = k % 1000, y = Math.floor(k / 1000);
      ctx.fillStyle = n > 40 ? `rgba(242,181,58,${Math.min(1, 0.55 + n / 200)})` : `rgba(237,230,211,${Math.min(0.95, 0.2 + n / 14)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }, [places]);
  const tap = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * MAP_W, y = ((e.clientY - r.top) / r.height) * MAP_H;
    const [lat, lon] = unproject(x, y);
    onPick(Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000);
  };
  const at = pin ? project(pin.lat, pin.lon).map(Math.round) : null;
  return (
    <div style={{ position: "relative", border: "2px solid #000", boxShadow: "5px 5px 0 var(--shadow)", background: "#1E3B2F", lineHeight: 0 }}>
      <canvas ref={ref} width={MAP_W / CELL} height={MAP_H / CELL} aria-hidden="true" style={{ width: "100%", height: "auto", imageRendering: "pixelated" }} />
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label={label} onClick={tap} shapeRendering="crispEdges"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: onPick ? "crosshair" : "default", touchAction: "manipulation" }}>
        {/* Inset frames for Alaska and Hawaii, like an old wall map. */}
        <g fill="none" stroke="rgba(237,230,211,.3)" strokeWidth={2} strokeDasharray="8 8"><rect x={6} y={392} width={284} height={162} /><rect x={292} y={452} width={150} height={102} /></g>
        {(marks ?? []).map((m, i) => { const [x, y] = project(m.lat, m.lon); return <rect key={i} x={Math.round(x) - 5} y={Math.round(y) - 5} width={10} height={10} fill="#B3362B" stroke="#000" strokeWidth={2} />; })}
        {at && (
          <g transform={`translate(${at[0]} ${at[1]})`}>
            <rect x={-2} y={-40} width={4} height={42} fill="#000" />
            <path d="M2 -40 h28 v4 h-6 v4 h-6 v4 h-6 v4 h-10 z" fill="#F2B53A" stroke="#000" strokeWidth={2} />
            <rect x={-7} y={0} width={14} height={4} fill="#000" />
          </g>
        )}
      </svg>
    </div>
  );
}
