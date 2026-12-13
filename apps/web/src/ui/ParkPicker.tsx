/**
 * Pick a home park: the neutral park, any park from the person's own library,
 * or any real park-decade in the catalog. One table: tap a column to sort
 * (again to flip), scroll both ways, tap a row to choose it, then confirm.
 * The park catalog loads on its own, so the picker works before the player
 * pool has downloaded.
 */
import { useEffect, useMemo, useState } from "react";
import { fold } from "@prime/draft";
import { useGame } from "../App.js";
import { useRealParks } from "../data/useParks.js";
import type { MyPark, ParkChoice } from "../game/model.js";
import { customParkLine, findRealPark, parkLabel, realParkLine, type ParkLine } from "../game/parks.js";
import { Sheet } from "./kit.js";

type Group = "neutral" | "mine" | "mlb" | "nel";
interface Row { key: string; group: Group; name: string; where: string; years: string; from: number; hay: string; line: ParkLine; choice: ParkChoice }
type Key = "name" | "years" | keyof ParkLine;

interface Col { key: keyof ParkLine; label: string; title: string; group: "All" | "Home runs by field" | "Hits" | "Batter hand" | "Pitcher hand" }
const COLS: Col[] = [
  { key: "R", label: "Runs", title: "Runs scored, both teams", group: "All" },
  { key: "HR", label: "HR", title: "Home runs", group: "All" },
  { key: "LF", label: "LF", title: "Home runs hit to left field", group: "Home runs by field" },
  { key: "CF", label: "CF", title: "Home runs hit to center field", group: "Home runs by field" },
  { key: "RF", label: "RF", title: "Home runs hit to right field", group: "Home runs by field" },
  { key: "1B", label: "1B", title: "Singles", group: "Hits" },
  { key: "2B", label: "2B", title: "Doubles", group: "Hits" },
  { key: "3B", label: "3B", title: "Triples", group: "Hits" },
  { key: "HRL", label: "HR L", title: "Home runs by left-handed batters", group: "Batter hand" },
  { key: "HRR", label: "HR R", title: "Home runs by right-handed batters", group: "Batter hand" },
  { key: "LHB", label: "Run L", title: "Run value for left-handed batters", group: "Batter hand" },
  { key: "RHB", label: "Run R", title: "Run value for right-handed batters", group: "Batter hand" },
  { key: "LHP", label: "LHP", title: "Run value against left-handed pitchers", group: "Pitcher hand" },
  { key: "RHP", label: "RHP", title: "Run value against right-handed pitchers", group: "Pitcher hand" },
  { key: "K", label: "K", title: "Strikeouts", group: "All" },
  { key: "BB", label: "BB", title: "Walks", group: "All" },
];

const FILTERS: { k: "all" | Group; label: string }[] = [
  { k: "all", label: "All" }, { k: "mine", label: "Mine" }, { k: "mlb", label: "Majors" }, { k: "nel", label: "Negro Lgs" },
];

const heat = (v: number) => (v >= 1.06 ? "pf-up" : v <= 0.94 ? "pf-down" : "");

export function ParkPicker({ value, onPick, onClose }: { value: ParkChoice; onPick: (c: ParkChoice) => void; onClose: () => void }) {
  const g = useGame();
  const real = useRealParks();
  const [mine, setMine] = useState<MyPark[]>([]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [only, setOnly] = useState<"all" | Group>("all");
  const current = value.kind === "neutral" ? "neutral" : value.kind === "real" ? `real:${(real && findRealPark(real, value.key)?.key) ?? value.key}` : value.libId ? `lib:${value.libId}` : "";
  const [picked, setChosen] = useState<string | null>(null);
  const chosen = picked ?? current;
  useEffect(() => { g.store.parks().then(setMine); }, [g.store]);
  const limit = g.league?.settings.parks.customParkLimit ?? "realRange";

  const all = useMemo(() => {
    const out: Row[] = [{ key: "neutral", group: "neutral", name: "Neutral Grounds", where: "Average in every way", years: "", from: 0, hay: "neutral average", line: { R: 1, HR: 1, "1B": 1, "2B": 1, "3B": 1, K: 1, BB: 1, LF: 1, CF: 1, RF: 1, HRL: 1, HRR: 1, LHB: 1, RHB: 1, LHP: 1, RHP: 1 }, choice: { kind: "neutral" } }];
    for (const p of mine) {
      const where = p.place ? `${p.place.name}${p.place.state ? `, ${p.place.state}` : ""}` : "Your build";
      out.push({ key: `lib:${p.id}`, group: "mine", name: p.name, where, years: "", from: 9999, hay: `${p.name} ${where} mine my parks`, line: customParkLine(p.spec, limit), choice: { kind: "custom", name: p.name, spec: p.spec, libId: p.id } });
    }
    for (const p of real ?? []) {
      if (p.games < 60) continue;
      const where = `${p.city ? `${p.city} · ` : ""}${p.league === "mlb" ? "Majors" : "Negro Leagues"}`;
      const decades = [];
      for (let d = Math.floor(p.from / 10) * 10; d <= p.to; d += 10) decades.push(`${d}s`);
      out.push({ key: `real:${p.key}`, group: p.league, name: p.name, where, years: p.from === p.to ? `${p.from}` : `${p.from}-${p.to}`, from: p.from, hay: `${p.name} ${where} ${p.from} ${p.to} ${decades.join(" ")}`, line: realParkLine(p), choice: { kind: "real", key: p.key, name: parkLabel(p) } });
    }
    return out;
  }, [mine, real, limit]);

  const rows = useMemo(() => {
    const t = fold(q.trim());
    const keep = all.filter((r) => (only === "all" || r.group === only) && (!t || t.split(/\s+/).every((w) => fold(r.hay).includes(w))));
    const val = (r: Row): number | string | undefined => (sort.key === "name" ? r.name : sort.key === "years" ? (r.from > 0 && r.from < 9999 ? r.from : undefined) : r.line[sort.key]);
    return keep.sort((a, b) => {
      const x = val(a), y = val(b);
      // Rows without the number sit at the bottom whichever way the column sorts.
      if (x === undefined || y === undefined) return x === undefined ? (y === undefined ? a.name.localeCompare(b.name) : 1) : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return c * sort.dir || a.name.localeCompare(b.name) || a.from - b.from;
    });
  }, [all, q, only, sort]);

  const tap = (key: Key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }));
  const th = (key: Key, label: string, title?: string, cls = "") => (
    <th key={key} className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => tap(key)} title={title}>{label}</button>
    </th>
  );
  const pick = all.find((r) => r.key === chosen);
  const fmt = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(2));

  return (
    <Sheet title="Pick a home park" onClose={onClose} wide>
      <div className="stack park-picker">
        <div className="row">
          <input type="search" placeholder="Search: Wrigley, Denver, 1920s, Negro Leagues…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parks" style={{ flex: "1 1 220px" }} />
          <button type="button" className="btn small" onClick={() => { onClose(); g.go("parks"); }}>Build a new park</button>
        </div>
        <div className="seg" role="group" aria-label="Show">
          {FILTERS.map((f) => <button type="button" key={f.k} aria-pressed={only === f.k} onClick={() => setOnly(f.k)}>{f.k === "mine" ? `Mine (${mine.length})` : f.label}</button>)}
        </div>
        <details className="help">
          <summary>What the numbers mean</summary>
          <p>Every number is a factor against an average park: 1.00 is average, 1.20 is 20% more, 0.85 is 15% fewer. Real parks are measured from their home and road games, by decade.</p>
          <p><b>LF, CF, RF</b>: home runs hit to that field (from Retrosheet's hit locations). <b>HR L, HR R</b>: home runs by left- and right-handed batters. <b>Run L, Run R</b>: total run value for each batter hand. <b>LHP, RHP</b>: run value against each pitcher hand; real parks barely differ here (under 1%). Small samples are pulled toward 1.00, so only real, repeated effects show.</p>
          <p>A dash means no play-by-play exists for that park (most parks before 1900, the 1914-15 Federal League, the Negro Leagues). Your own parks are rated by the builder's model, held to this league's park limit.</p>
        </details>
        <div className="results pick-table" aria-busy={real === null}>
          <table className="t">
            <caption className="sr-only">Parks, {rows.length} shown, sorted by {sort.key}</caption>
            <thead>
              <tr>
                {th("name", "Park", "Park name", "l stick")}
                {th("years", "Years")}
                {COLS.map((c) => th(c.key, c.label, c.title))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.key === chosen ? "me" : ""} onClick={() => setChosen(r.key)} aria-selected={r.key === chosen}>
                  <td className="l stick name">
                    <button type="button" className="rowpick" onClick={(e) => { e.stopPropagation(); setChosen(r.key); }}>
                      <span>{r.name}{r.group === "mine" && <> <span className="tag">Mine</span></>}</span>
                      <small>{r.years ? `${r.years} · ` : ""}{r.where}</small>
                    </button>
                  </td>
                  <td>{r.years}</td>
                  {COLS.map((c) => { const v = r.line[c.key]; return <td key={c.key} className={`${sort.key === c.key ? "srt " : ""}${v === undefined ? "muted" : heat(v)}`}>{fmt(v)}</td>; })}
                </tr>
              ))}
              {real === null && <tr><td className="l" colSpan={COLS.length + 2} style={{ padding: 16 }}>Loading the real parks…</td></tr>}
              {real !== null && !rows.length && <tr><td className="l" colSpan={COLS.length + 2} style={{ padding: 16 }}>No park matches. Try fewer words.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pick-bar">
          {pick && <HrFan line={pick.line} />}
          <div className="pick-what">
            <b>{pick ? pick.name : "Nothing picked"}</b>
            {pick && <small>{pick.years ? `${pick.years} · ` : ""}Runs {fmt(pick.line.R)} · HR {fmt(pick.line.HR)}{pick.line.LF !== undefined ? ` · LF ${fmt(pick.line.LF)} CF ${fmt(pick.line.CF)} RF ${fmt(pick.line.RF)}` : ""}</small>}
          </div>
          <button type="button" className="btn go" disabled={!pick} onClick={() => { if (pick) { onPick(pick.choice); onClose(); } }}>{pick && pick.key === current ? "Keep this park" : "Use this park"}</button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Home runs by field as a little outfield: three wedges, red where the park
 * gives more homers than average and blue where it gives fewer, deeper color
 * for a bigger effect. A gray fan when the park has no play-by-play.
 */
function HrFan({ line }: { line: ParkLine }) {
  const wedge = (a0: number, a1: number) => {
    const r = 34, cx = 40, cy = 40, rad = (d: number) => ((d - 90) * Math.PI) / 180;
    const p = (d: number) => `${(cx + r * Math.cos(rad(d))).toFixed(1)} ${(cy + r * Math.sin(rad(d))).toFixed(1)}`;
    return `M${cx} ${cy}L${p(a0)}A${r} ${r} 0 0 1 ${p(a1)}Z`;
  };
  const fill = (v?: number) => {
    if (v === undefined) return "#9a9384";
    const t = Math.min(1, Math.abs(Math.log(v)) / Math.log(1.6));
    const mix = (a: number[], b: number[]) => `rgb(${a.map((x, i) => Math.round(x + (b[i]! - x) * t)).join(",")})`;
    return v >= 1 ? mix([226, 220, 200], [194, 65, 45]) : mix([226, 220, 200], [47, 93, 138]);
  };
  const parts: [string, number, number, number | undefined][] = [["LF", -45, -15, line.LF], ["CF", -15, 15, line.CF], ["RF", 15, 45, line.RF]];
  return (
    <svg className="hrfan" viewBox="0 0 80 44" width="80" height="44" role="img" aria-label={line.LF === undefined ? "No home-run direction data" : `Home runs: left ${line.LF.toFixed(2)}, center ${line.CF!.toFixed(2)}, right ${line.RF!.toFixed(2)}`}>
      {parts.map(([k, a, b, v]) => <path key={k} d={wedge(a, b)} fill={fill(v)} stroke="#1B1D1A" strokeWidth="1.5" />)}
      <path d="M40 40l-7-7 7-7 7 7z" fill="#b9824f" stroke="#1B1D1A" strokeWidth="1" />
    </svg>
  );
}
