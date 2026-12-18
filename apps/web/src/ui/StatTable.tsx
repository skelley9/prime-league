/**
 * A dense, sortable stat table: tap a header to sort, again to flip. Sticky
 * header and name column. With a baseline (D-145), a pinned League average
 * row sits on top, rate columns are shaded against it (red is better than
 * average, blue worse, the way Savant does it), and "What the columns mean"
 * explains every column with the league's own number beside it.
 */
import { useMemo, useState, type ReactNode } from "react";
import { STAT_DEFS } from "../game/glossary.js";

export interface StatCol<T> {
  key: string;
  label: string;
  title?: string;
  get: (r: T) => number | string | undefined;
  fmt?: (v: number, r: T) => string;
  /** Smaller is better: the first tap sorts up. */
  low?: boolean;
  left?: boolean;
  /** Cell class for heat (e.g. "hot" for a league-leading rate). */
  heat?: (v: number, r: T) => string;
  /** A rate or index: shaded against the baseline (counting stats aren't). */
  rate?: boolean;
}

export interface Baseline {
  label: string;
  /** The baseline for a column (undefined: blank). */
  get: (key: string) => number | undefined;
  /** One line on what the baseline is. */
  note?: string;
}

export function StatTable<T>({ rows, cols, name, rowKey, rowClass, initial, onRow, empty, caption, baseline, nameLabel = "Player" }: {
  rows: T[]; cols: StatCol<T>[]; name: (r: T) => ReactNode; rowKey: (r: T) => string; rowClass?: (r: T) => string;
  initial: { key: string; dir: "asc" | "desc" }; onRow?: (r: T) => void; empty?: string; caption?: string; baseline?: Baseline; nameLabel?: string;
}) {
  const [sort, setSort] = useState(initial);
  const [shade, setShade] = useState(true);
  const col = cols.find((c) => c.key === sort.key) ?? cols[0]!;
  const sorted = useMemo(() => {
    const s = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x === undefined || y === undefined) return x === undefined ? (y === undefined ? 0 : 1) : -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * s;
    });
  }, [rows, col, sort.dir]);
  // Spread of each rate column, for shading: how far from the baseline counts as far.
  const spread = useMemo(() => {
    const m = new Map<string, number>();
    if (!baseline) return m;
    for (const c of cols) {
      if (!c.rate) continue;
      const v = rows.map((r) => c.get(r)).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
      if (v.length < 4) continue;
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
      if (sd > 0) m.set(c.key, sd);
    }
    return m;
  }, [rows, cols, baseline]);
  const tint = (c: StatCol<T>, v: number | string | undefined) => {
    if (!shade || !baseline || typeof v !== "number" || !c.rate) return undefined;
    const b = baseline.get(c.key), sd = spread.get(c.key);
    if (b === undefined || !sd) return undefined;
    const z = ((v - b) / sd) * (c.low ? -1 : 1);
    const a = Math.min(1, Math.abs(z) / 2) * 42;
    if (a < 6) return undefined;
    return { background: `color-mix(in srgb, ${z > 0 ? "#d2472f" : "#2f6fb0"} ${a.toFixed(0)}%, transparent)` };
  };
  const click = (c: StatCol<T>) => setSort((cur) => (cur.key === c.key ? { key: c.key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.low || c.left ? "asc" : "desc" }));
  const fmt = (c: StatCol<T>, v: number | string | undefined, r?: T) => (v === undefined ? "" : typeof v === "number" ? (c.fmt && r !== undefined ? c.fmt(v, r) : c.fmt ? c.fmt(v, undefined as unknown as T) : String(Math.round(v))) : v);
  return (
    <>
      {baseline && (
        <div className="row stat-key" aria-hidden="false">
          <span className="small"><span className="sw-g good" /> better than average <span className="sw-g bad" /> worse</span>
          <label className="check small"><input type="checkbox" checked={shade} onChange={(e) => setShade(e.target.checked)} />Shade</label>
        </div>
      )}
      <div className="results stat-table">
        <table className="t">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              <th className="l" style={{ width: 28 }}>#</th>
              <th className="l stick">{nameLabel}</th>
              {cols.map((c) => (
                <th key={c.key} className={c.left ? "l" : ""} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <button onClick={() => click(c)} title={c.title ?? STAT_DEFS[c.label]}>{c.label}</button>
                </th>
              ))}
            </tr>
            {baseline && (
              <tr className="base">
                <td className="l" />
                <td className="name stick" title={baseline.note}>{baseline.label}</td>
                {cols.map((c) => { const v = baseline.get(c.key); return <td key={c.key} className={c.left ? "l" : ""}>{v === undefined ? "" : fmt(c, v, rows[0])}</td>; })}
              </tr>
            )}
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={rowKey(r)} className={rowClass?.(r) ?? ""} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: "pointer" } : undefined}>
                <td className="l muted">{i + 1}</td>
                <td className="name stick">{name(r)}</td>
                {cols.map((c) => {
                  const v = c.get(r);
                  return <td key={c.key} style={tint(c, v)} className={`${c.left ? "l" : ""} ${sort.key === c.key ? "srt" : ""} ${typeof v === "number" && c.heat ? c.heat(v, r) : ""}`}>{fmt(c, v, r)}</td>;
                })}
              </tr>
            ))}
            {!sorted.length && <tr><td colSpan={cols.length + 2} className="l" style={{ padding: 16, fontFamily: "var(--read)" }}>{empty ?? "Nothing yet."}</td></tr>}
          </tbody>
        </table>
      </div>
      <details className="more colhelp">
        <summary>What the columns mean</summary>
        {baseline?.note && <p className="help">{baseline.note}</p>}
        <dl>
          {cols.map((c) => {
            const b = baseline?.get(c.key);
            return <div key={c.key}><dt>{c.label}</dt><dd>{c.title ?? STAT_DEFS[c.label] ?? ""}{b !== undefined ? <span className="muted"> League: {fmt(c, b, rows[0])}.</span> : null}</dd></div>;
          })}
        </dl>
      </details>
    </>
  );
}
