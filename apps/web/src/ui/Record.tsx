/**
 * A club's record splits and its season path (D-134): every row comes from
 * the league's own games. Tap a row to light its games on the chart.
 */
import { useMemo, useState } from "react";
import { cardIdOf, clubRecords, pythag, type RecordRow, type SeasonState } from "@prime/season";
import type { Pool } from "@prime/draft";
import { whole } from "../game/format.js";

const GROUPS: [RecordRow["group"], string][] = [
  ["site", "Home and away"], ["hand", "Against the starter"], ["game", "Kind of game"],
  ["flow", "How it went"], ["month", "By month"], ["opp", "Against each club"],
];
const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, "") : "–");
const sg = (n: number) => (n > 0 ? `+${n}` : String(n));

export function RecordSplits({ st, club, pool, names }: { st: SeasonState; club: string; pool: Pool; names: Record<string, string> }) {
  const { rows, path } = useMemo(
    () => clubRecords(st.games, club, { names, handOf: (id) => pool.byId.get(cardIdOf(id))?.throws }),
    [st.games, club, pool, names],
  );
  const [pick, setPick] = useState<string>("all");
  if (!path.games.length) return null;
  const sel = rows.find((r) => r.key === pick) ?? rows[0]!;
  const lit = new Set(sel.idx);
  const all = rows[0]!;
  const old = !st.games.some((g) => g.ls);
  return (
    <section style={{ marginTop: 16 }}>
      <div className="groupname">Record splits</div>
      <Path games={path.games} lit={pick === "all" ? null : lit} label={sel.label} />
      <p className="help" style={{ marginTop: 4 }}>
        Streak {path.streak || "–"} · longest winning streak {path.longestW}, losing {path.longestL} · last 10: {(() => { const t = path.games.slice(-10); const w = t.filter((g) => g.rs > g.ra).length; return whole(`${w}-${t.length - w}`); })()}
        {pick !== "all" && <> · showing <b>{sel.label}</b>: {sel.w}-{sel.l}</>}
      </p>
      <div className="scroll">
        <table className="t splits record">
          <thead>
            <tr>
              <th className="l">Split</th><th>W-L</th><th>Pct</th><th>RS</th><th>RA</th><th>Diff</th>
              <th title="Wins the runs scored and allowed are worth (Pythagorean)">Exp W-L</th>
              <th title="Wins against the runs: bullpen, timing and luck">+/-</th>
            </tr>
          </thead>
          <tbody>
            <Row r={all} on={pick === "all"} tap={() => setPick("all")} total />
            {GROUPS.map(([g, name]) => {
              const list = rows.filter((r) => r.group === g);
              if (!list.length) return null;
              return [
                <tr key={g} className="grp"><td className="l" colSpan={8}>{name}</td></tr>,
                ...list.map((r) => <Row key={r.key} r={r} on={pick === r.key} tap={() => setPick(pick === r.key ? "all" : r.key)} />),
              ];
            })}
          </tbody>
        </table>
      </div>
      <p className="help">
        From this league's games. Exp W-L is what the runs scored and allowed are usually worth; +/- is the wins above or below that. "Against the starter" goes by the other club's starting pitcher's hand.
        {old ? " Starter, scored-first and after-six rows fill in for games played from now on." : ""}
      </p>
    </section>
  );
}

function Row({ r, on, tap, total }: { r: RecordRow; on: boolean; tap: () => void; total?: boolean }) {
  const n = r.w + r.l + r.t;
  const ew = Math.round(pythag(r.rs, r.ra) * n);
  return (
    <tr className={`${total ? "tot " : ""}${on ? "me" : ""}${n < 5 ? " thin" : ""}`} onClick={tap} style={{ cursor: "pointer" }} aria-selected={on}>
      <td className="l"><button className="linkish" onClick={(e) => { e.stopPropagation(); tap(); }} aria-pressed={on}>{r.label}</button></td>
      <td>{r.w}-{r.l}{r.t ? `-${r.t}` : ""}</td>
      <td className="wpct"><span className="bar" aria-hidden style={{ width: `${(r.w / Math.max(1, r.w + r.l)) * 100}%` }} data-dir={r.w >= r.l ? "good" : "bad"} />{pct(r.w, r.l)}</td>
      <td>{r.rs}</td><td>{r.ra}</td><td>{sg(r.rs - r.ra)}</td>
      <td>{ew}-{n - ew}</td><td>{sg(r.w - ew)}</td>
    </tr>
  );
}

/** Games over .500 through the season, with each game's margin below; a picked split's games light up. */
function Path({ games, lit, label }: { games: { rs: number; ra: number; home: boolean }[]; lit: Set<number> | null; label: string }) {
  const W = 360, H = 120, L = 26, R = 6, T = 8, MID = 72, B = 16;
  let run = 0;
  const over = games.map((g) => (run += g.rs > g.ra ? 1 : g.rs < g.ra ? -1 : 0));
  const hi = Math.max(2, ...over) + 1, lo = Math.min(-2, ...over) - 1;
  const x = (i: number) => L + ((W - L - R) * (i + 0.5)) / games.length;
  const y = (v: number) => T + (MID - T - 6) * (1 - (v - lo) / (hi - lo));
  const bw = Math.max(0.6, (W - L - R) / games.length - 0.4);
  const base = MID + (H - B - MID) / 2, half = (H - B - MID) / 2 - 1;
  const d = over.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const tick = hi - lo > 40 ? 20 : hi - lo > 16 ? 10 : 5;
  const ticks = [];
  for (let t = Math.ceil(lo / tick) * tick; t <= hi; t += tick) ticks.push(t);
  return (
    <figure className="form" style={{ marginTop: 4 }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Games over .500 through ${games.length} games: ${sg(over.at(-1) ?? 0)}. ${lit ? `${label} highlighted.` : ""}`}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={t === 0 ? 0.5 : 0.12} /><text x={L - 4} y={y(t) + 3} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.7}>{sg(t)}</text></g>)}
        <path d={d} fill="none" stroke="var(--above)" strokeWidth={2} strokeLinejoin="round" />
        <circle cx={x(games.length - 1)} cy={y(over.at(-1) ?? 0)} r={3} fill="var(--above)" />
        <line x1={L} x2={W - R} y1={base} y2={base} stroke="currentColor" strokeOpacity={0.4} />
        {games.map((g, i) => {
          const m = Math.max(-10, Math.min(10, g.rs - g.ra));
          const h = Math.max(1, (Math.abs(m) / 10) * half);
          return <rect key={i} x={x(i) - bw / 2} width={bw} y={m >= 0 ? base - h : base} height={h} fill={m >= 0 ? "var(--good)" : "var(--seam)"} opacity={lit ? (lit.has(i) ? 1 : 0.15) : 0.75} />;
        })}
        <text x={L} y={H - 3} fontSize={11} fill="currentColor" opacity={0.7}>Game 1</text>
        <text x={W - R} y={H - 3} fontSize={11} fill="currentColor" opacity={0.7} textAnchor="end">Game {games.length}</text>
      </svg>
      <figcaption className="help">Games over .500 (blue line); each game's margin below it, wins up and losses down.</figcaption>
    </figure>
  );
}
