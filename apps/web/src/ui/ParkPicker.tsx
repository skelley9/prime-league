/**
 * Pick a home park: the neutral park, any park from the person's own library,
 * or any real park in the catalog. One sortable, searchable list.
 */
import { useEffect, useMemo, useState } from "react";
import { fold } from "@prime/draft";
import type { RealPark } from "@prime/parks";
import { useGame } from "../App.js";
import type { MyPark, ParkChoice } from "../game/model.js";
import { parkLabel } from "../game/parks.js";
import { Sheet } from "./kit.js";

type Sort = "name" | "runs" | "hr" | "years";
interface Row { key: string; group: "Neutral" | "My parks" | "Real parks"; name: string; where: string; years: string; R: number; HR: number; from: number; choice: ParkChoice }

export function ParkPicker({ value, onPick, onClose }: { value: ParkChoice; onPick: (c: ParkChoice) => void; onClose: () => void }) {
  const g = useGame();
  const [mine, setMine] = useState<MyPark[]>([]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [only, setOnly] = useState<"all" | "mine" | "real">("all");
  useEffect(() => { g.store.parks().then(setMine); }, [g.store]);
  const rows = useMemo(() => {
    const out: Row[] = [{ key: "neutral", group: "Neutral", name: "Neutral Grounds", where: "Average in every way", years: "", R: 1, HR: 1, from: 0, choice: { kind: "neutral" } }];
    for (const p of mine) out.push({ key: `lib:${p.id}`, group: "My parks", name: p.name, where: p.place ? `${p.place.name}${p.place.state ? `, ${p.place.state}` : ""}` : "Your build", years: "", R: NaN, HR: NaN, from: 9999, choice: { kind: "custom", name: p.name, spec: p.spec, libId: p.id } });
    for (const p of g.data?.parks ?? []) if (p.games >= 60) out.push({ key: `real:${p.key}`, group: "Real parks", name: p.name, where: `${p.city ? `${p.city} · ` : ""}${parkLeague(p)}`, years: p.from === p.to ? `${p.from}` : `${p.from}-${p.to}`, R: p.f.R, HR: p.f.HR, from: p.from, choice: { kind: "real", key: p.key, name: parkLabel(p) } });
    const t = fold(q);
    const keep = out.filter((r) => (only === "all" || (only === "mine" ? r.group === "My parks" : r.group === "Real parks")) && (!t || fold(`${r.name} ${r.where} ${r.years}`).includes(t)));
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      name: (a, b) => a.name.localeCompare(b.name), runs: (a, b) => (b.R || 0) - (a.R || 0), hr: (a, b) => (b.HR || 0) - (a.HR || 0), years: (a, b) => b.from - a.from,
    };
    const order = { Neutral: 0, "My parks": 1, "Real parks": 2 };
    return keep.sort((a, b) => order[a.group] - order[b.group] || by[sort](a, b));
  }, [mine, g.data, q, sort, only]);
  const current = value.kind === "neutral" ? "neutral" : value.kind === "real" ? `real:${value.key}` : value.libId ? `lib:${value.libId}` : "";
  const SortTh = ({ k, label, l }: { k: Sort; label: string; l?: boolean }) => <th className={l ? "l" : ""} aria-sort={sort === k ? (k === "name" ? "ascending" : "descending") : undefined}><button onClick={() => setSort(k)}>{label}</button></th>;
  return (
    <Sheet title="Pick a home park" onClose={onClose} wide>
      <div className="stack">
        <div className="row">
          <input type="search" placeholder="Search: Wrigley, Denver, 1920s, my parks…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parks" style={{ flex: "1 1 240px" }} />
          <div className="seg" role="group" aria-label="Show">
            {(["all", "mine", "real"] as const).map((k) => <button key={k} aria-pressed={only === k} onClick={() => setOnly(k)}>{k === "all" ? "All" : k === "mine" ? `My parks (${mine.length})` : "Real"}</button>)}
          </div>
          <button className="btn small" onClick={() => { onClose(); g.go("parks"); }}>Build a new park</button>
        </div>
        <p className="help" style={{ margin: 0 }}>Runs and HR are the park's real factors: 1.00 is average, 1.10 means 10% more. Your own parks are rated by the builder; open one in the builder to see its numbers.</p>
        <div className="results" style={{ maxHeight: "60vh" }}>
          <table className="t">
            <thead><tr><SortTh k="name" label="Park" l /><th className="l">Where</th><SortTh k="years" label="Years" /><SortTh k="runs" label="Runs" /><SortTh k="hr" label="HR" /><th /></tr></thead>
            <tbody>
              {rows.slice(0, 400).map((r) => (
                <tr key={r.key} className={r.key === current ? "me" : ""}>
                  <td className="name">{r.name}{r.group === "My parks" && <> <span className="tag">Mine</span></>}</td>
                  <td className="l" style={{ whiteSpace: "normal", fontFamily: "var(--read)" }}>{r.where}</td>
                  <td>{r.years}</td>
                  <td>{Number.isFinite(r.R) ? r.R.toFixed(2) : "–"}</td>
                  <td>{Number.isFinite(r.HR) ? r.HR.toFixed(2) : "–"}</td>
                  <td><button className="btn small go" onClick={() => { onPick(r.choice); onClose(); }}>{r.key === current ? "Picked" : "Pick"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 400 && <p className="help">Showing 400 of {rows.length}. Search to narrow it.</p>}
      </div>
    </Sheet>
  );
}

const parkLeague = (p: RealPark) => (p.league === "mlb" ? "Majors" : "Negro Leagues");
