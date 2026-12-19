/**
 * The GM's player browser (D-100): every player-season in the pool in one
 * scrolling table. Sort on any column, filter on any stat, save the searches
 * you use. Only the rows on screen are drawn, so all 117,000 cards scroll
 * smoothly on a phone.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { leagueFamily, type Card, type Filters, type Hand, type Pool, type SlotPos } from "@prime/draft";
import type { Scouting } from "@prime/league";
import { baseline, COL, COLUMNS, fmt, passes, PITCHING_KEYS, SAMPLE, sortBy, VIEWS, visible, type Column, type StatRule } from "../game/columns.js";
import { Grade, Hand as HandBadge, money, Seg } from "./kit.js";

export interface Query {
  text: string;
  view: string;
  sort: string;
  dir: "asc" | "desc";
  role: "any" | "hitter" | "pitcher";
  pos: SlotPos | "any";
  bats: Hand[];
  throws: Hand[];
  family: ("mlb" | "negro")[];
  leagues: string[];
  yearMin?: number;
  yearMax?: number;
  salMin?: number;
  salMax?: number;
  ageMin?: number;
  ageMax?: number;
  minPA?: number;
  minIP?: number;
  rules: StatRule[];
  afford: boolean;
}

export const blankQuery = (): Query => ({ text: "", view: "keyb", sort: "opsPlus", dir: "desc", role: "hitter", pos: "any", bats: [], throws: [], family: [], leagues: [], rules: [], afford: false });

const POS: (SlotPos | "any")[] = ["any", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "SP", "RP"];
const LEAGUES = ["AL", "NL", "AA", "NA", "UA", "PL", "FL"];
const ERAS: { label: string; a: number; b: number }[] = [
  { label: "1800s", a: 1871, b: 1900 }, { label: "Dead ball", a: 1901, b: 1919 }, { label: "Live ball", a: 1920, b: 1946 },
  { label: "Integration", a: 1947, b: 1960 }, { label: "Expansion", a: 1961, b: 1976 }, { label: "Free agency", a: 1977, b: 1993 },
  { label: "Big bats", a: 1994, b: 2005 }, { label: "Modern", a: 2006, b: 2025 },
];
const ROW = 36;
const SAVED_KEY = "pl-saved-searches";
/** Where each browser left off, so leaving the screen and coming back keeps your search. */
const memory = new Map<string, Query>();

interface Saved { name: string; q: Query }
const loadSaved = (): Saved[] => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as Saved[]; } catch { return []; } };

export function PlayerBrowser(p: {
  pool: Pool;
  scouting: Scouting;
  /** Show the 0-100 ratings (D-147). */
  ratings?: boolean;
  /** Remembers this browser's search under this name. */
  id: string;
  onOpen: (c: Card) => void;
  /** Only these (a roster spot being filled); the note says why. */
  only?: { test: (c: Card) => boolean; note: ReactNode; positions?: SlotPos[]; role?: "hitter" | "pitcher" };
  exclude?: Set<string>;
  rowClass?: (c: Card) => string;
  /** Payroll room for "Only what I can afford". */
  room?: number;
  heading?: ReactNode;
  /** A made-up league (D-166): no eras or real leagues to filter by. */
  madeUp?: boolean;
}) {
  const [q, setQ] = useState<Query>(() => memory.get(p.id) ?? blankQuery());
  const [panel, setPanel] = useState(false);
  const [saved, setSaved] = useState<Saved[]>(loadSaved);
  const [naming, setNaming] = useState<string | null>(null);
  const [top, setTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { memory.set(p.id, q); }, [p.id, q]);
  const set = (patch: Partial<Query>) => setQ((x) => ({ ...x, ...patch }));

  // Tabs follow who's listed: hitters see hitting columns, pitchers pitching ones.
  const listRole = p.only?.role ?? q.role;
  const views = VIEWS.filter((v) => (!v.needs || visible({ needs: v.needs } as Column, p.scouting)) && (!v.rating || !!p.ratings) && (!v.role || listRole === "any" || v.role === listRole));
  const view = views.find((v) => v.id === q.view) ?? views[0]!;
  const tabLabel = (v: (typeof VIEWS)[number]) => (listRole !== "any" && v.short ? v.short : v.label);
  // The hand that matters for the row: throwing hand when pitchers are listed or pitching columns show.
  const handRole: "pit" | "bat" = view.role === "pitcher" || (listRole === "pitcher" && view.role !== "hitter") ? "pit" : "bat";
  /** A pitching filter (throwing hand, innings, a pitching stat) lists pitchers. */
  const toPitchers = (): Partial<Query> => (p.only || q.role === "pitcher" ? {} : { role: "pitcher", pos: q.pos === "SP" || q.pos === "RP" ? q.pos : "any", ...viewPatch(view.id === "batx" ? "pitx" : "pit") });
  const cols = view.cols.map((k) => COL.get(k)!).filter((c) => visible(c, p.scouting, p.ratings));
  const sortCol = COL.get(q.sort);
  const sortKey = sortCol && visible(sortCol, p.scouting, p.ratings) ? q.sort : "salary";

  const dq = useDeferredValue(q);
  // Payroll room matters only while "Only what I can afford" is on.
  const room = dq.afford ? p.room : undefined;
  const result = useMemo(() => {
    const role = p.only?.role ?? (dq.role === "any" ? undefined : dq.role);
    const positions = p.only?.positions ?? (dq.pos === "any" ? undefined : [dq.pos]);
    const f: Filters = {
      text: dq.text.trim() || undefined, role, positions,
      bats: dq.bats.length ? dq.bats : undefined, throws: dq.throws.length ? dq.throws : undefined,
      family: dq.family.length ? dq.family : undefined, leagues: dq.leagues.length ? dq.leagues : undefined,
      yearMin: dq.yearMin, yearMax: dq.yearMax, salaryMin: dq.salMin,
      salaryMax: room !== undefined ? Math.min(dq.salMax ?? Infinity, Math.max(0, room)) : dq.salMax,
      ageMin: dq.ageMin, ageMax: dq.ageMax, minPA: dq.minPA, minIP: dq.minIP, excludePersons: p.exclude?.size ? p.exclude : undefined,
    };
    const r = p.pool.search(f, "year");
    let list = p.only ? r.cards.filter(p.only.test) : r.cards;
    if (dq.rules.length) list = list.filter((c) => passes(c, dq.rules.filter((x) => visible(COL.get(x.key)!, p.scouting, p.ratings))));
    return { cards: sortBy(list, sortKey, dq.dir), understood: r.understood };
  }, [p.pool, p.only, p.exclude, room, p.scouting, dq, sortKey]);

  // The baseline row (D-145): a typical regular's number in every column, for
  // the era and leagues the filters pick (all time when none), so each filter
  // reads against something. Rate columns count regulars only (SAMPLE).
  const era = useMemo(() => p.pool.cards.filter((c) => (dq.yearMin === undefined || c.year >= dq.yearMin) && (dq.yearMax === undefined || c.year <= dq.yearMax) && (!dq.family.length || dq.family.includes(leagueFamily(c.lg)))), [p.pool, dq.yearMin, dq.yearMax, dq.family]);
  const eraLabel = p.madeUp ? "This league" : dq.yearMin !== undefined || dq.yearMax !== undefined ? `${dq.yearMin ?? 1871}-${dq.yearMax ?? 2025}` : "All time";
  const base = useMemo(() => new Map(cols.filter((c) => c.kind !== "text").map((c) => [c.key, baseline(era, c)?.median])), [era, cols]);

  // Back to the top when the list changes; measure the window for the virtual rows.
  useEffect(() => { box.current?.scrollTo({ top: 0 }); setTop(0); }, [result]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const total = result.cards.length;
  const first = Math.max(0, Math.floor(top / ROW) - 10);
  const last = Math.min(total, Math.ceil((top + viewH) / ROW) + 10);
  const rows = result.cards.slice(first, last);

  const clickSort = (c: Column) => {
    if (q.sort === c.key) set({ dir: q.dir === "desc" ? "asc" : "desc" });
    else set({ sort: c.key, dir: c.low || c.kind === "text" ? "asc" : "desc" });
  };
  /** A view keeps the sort if it shows that column, else takes its own. */
  const viewPatch = (id: string): Partial<Query> => {
    const v = VIEWS.find((x) => x.id === id)!;
    if (q.sort === "name" || v.cols.includes(q.sort)) return { view: id };
    const c = COL.get(v.sort)!;
    return { view: id, sort: c.key, dir: c.low ? "asc" : "desc" };
  };
  const pickView = (id: string) => {
    const v = VIEWS.find((x) => x.id === id)!;
    const pitchPos = q.pos === "SP" || q.pos === "RP";
    const clash = v.role && q.pos !== "any" && (v.role === "pitcher") !== pitchPos;
    set({ ...viewPatch(id), ...(v.role && !p.only ? { role: v.role, ...(clash ? { pos: "any" as const } : {}) } : {}) });
  };
  const pickRole = (role: Query["role"]) => {
    const vr = VIEWS.find((x) => x.id === q.view)?.role;
    set({ role, pos: "any", ...(role !== "any" && vr && vr !== role ? viewPatch(role === "pitcher" ? "keyp" : "keyb") : {}) });
  };
  const pickPos = (pos: SlotPos | "any") => {
    const pitch = pos === "SP" || pos === "RP";
    let patch: Partial<Query> = { pos };
    if (pos !== "any") {
      patch.role = pitch ? "pitcher" : "hitter";
      const vr = VIEWS.find((x) => x.id === q.view)?.role;
      if (vr && vr !== patch.role) patch = { ...patch, ...viewPatch(pitch ? "keyp" : "keyb") };
    }
    set(patch);
  };
  // Filling a roster spot: show pitching columns for a pitcher's spot, batting for a hitter's.
  useEffect(() => {
    if (!p.only) return;
    const pitch = p.only.positions?.some((x) => x === "SP" || x === "RP" || x === "P") ?? false;
    const vr = VIEWS.find((x) => x.id === q.view)?.role;
    if (vr && (vr === "pitcher") !== pitch) set(viewPatch(pitch ? "keyp" : "keyb"));
  }, [p.only]);
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  const chips = active(q, p.room !== undefined);
  const save = () => {
    const name = (naming ?? "").trim();
    if (!name) return;
    const next = [...saved.filter((s) => s.name !== name), { name, q }].slice(-24);
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    setNaming(null);
  };
  const forget = (name: string) => {
    const next = saved.filter((s) => s.name !== name);
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };
  const csv = () => {
    const head = ["Player", ...cols.map((c) => c.label)];
    const esc = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
    const body = result.cards.slice(0, 20000).map((c) => [c.name, ...cols.map((col) => fmt(col, col.get(c)))].map(esc).join(","));
    const url = URL.createObjectURL(new Blob([[head.join(","), ...body].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `players-${view.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const statCols = COLUMNS.filter((c) => c.kind !== "text" && visible(c, p.scouting, p.ratings));

  return (
    <div className="pb-browser">
      {p.heading}
      <div className="stack">
        <input type="search" value={q.text} onChange={(e) => set({ text: e.target.value })} placeholder='Try "1986 red sox", "Gibson", "1927", "Yankees 1998"' aria-label="Search players" />
        {p.only ? <div className="row">{p.only.note}</div> : (
          <div className="row chiprow" role="group" aria-label="Position">
            {POS.map((x) => <button key={x} className="chip" aria-pressed={q.pos === x} onClick={() => pickPos(x)}>{x === "any" ? "All" : x}</button>)}
          </div>
        )}
        <div className="row who-row">
          {!p.only && <Seg label="Who" value={q.role} onChange={pickRole} options={[{ value: "hitter", label: "Hitters" }, { value: "pitcher", label: "Pitchers" }, { value: "any", label: "Everyone" }]} />}
          <button className="btn small" aria-expanded={panel} onClick={() => setPanel(!panel)}>Filters{chips.length ? ` (${chips.length})` : ""} {panel ? "▴" : "▾"}</button>
          {p.room !== undefined && <label className="check"><input type="checkbox" checked={q.afford} onChange={(e) => set({ afford: e.target.checked })} />Only what I can afford</label>}
        </div>
        <div className="viewtabs" role="tablist" aria-label="Columns">
          {views.map((v) => <button key={v.id} role="tab" aria-selected={view.id === v.id} onClick={() => pickView(v.id)}>{tabLabel(v)}</button>)}
        </div>
        {panel && (
          <div className="card flat filters">
            {!p.madeUp && (
              <>
              <Group label="Era" help="Which seasons to search. The Typical row at the top of the table follows the era you pick. OPS+ and ERA+ already compare each player with his own league, so 100 is average in every era.">
                {ERAS.map((e) => <button key={e.label} className="chip" aria-pressed={q.yearMin === e.a && q.yearMax === e.b} onClick={() => set(q.yearMin === e.a && q.yearMax === e.b ? { yearMin: undefined, yearMax: undefined } : { yearMin: e.a, yearMax: e.b })}>{e.label}</button>)}
                <Range label="Years" min={1871} max={2025} a={q.yearMin} b={q.yearMax} onChange={(a, b) => set({ yearMin: a, yearMax: b })} />
              </Group>
              <Group label="Leagues">
                <button className="chip" aria-pressed={q.family.includes("mlb")} onClick={() => set({ family: toggle(q.family, "mlb") })}>Major leagues</button>
                <button className="chip" aria-pressed={q.family.includes("negro")} onClick={() => set({ family: toggle(q.family, "negro") })}>Negro Leagues</button>
                {LEAGUES.map((l) => <button key={l} className="chip" aria-pressed={q.leagues.includes(l)} onClick={() => set({ leagues: toggle(q.leagues, l) })}>{l}</button>)}
              </Group>
              </>
            )}
            <Group label="Hands" help="Bats for hitters, throws for pitchers. Picking a throwing hand lists pitchers.">
              <span className="muted small">Bats</span>
              {(["L", "R", "B"] as Hand[]).map((h) => <button key={h} className="chip" aria-pressed={q.bats.includes(h)} onClick={() => set({ bats: toggle(q.bats, h) })}>{h === "B" ? "Switch" : h}</button>)}
              <span className="muted small">Throws</span>
              {(["L", "R"] as Hand[]).map((h) => <button key={h} className="chip" aria-pressed={q.throws.includes(h)} onClick={() => { const next = toggle(q.throws, h); set({ throws: next, ...(next.length ? toPitchers() : {}) }); }}>{h}</button>)}
            </Group>
            <Group label="Price and age" help="Salary is this league's price, from what the card is worth in the sim. Age is how old he was that season.">
              <Range label="Salary $M" min={0} max={60} step={0.5} a={q.salMin} b={q.salMax} onChange={(a, b) => set({ salMin: a, salMax: b })} />
              <Range label="Age" min={15} max={50} a={q.ageMin} b={q.ageMax} onChange={(a, b) => set({ ageMin: a, ageMax: b })} />
            </Group>
            <Group label="Playing time" help="His real plate appearances and innings that season. 502 PA or 162 IP is a full, qualified season; under 150 PA or 50 IP, rates are shaky.">
              <Num label="PA at least" value={q.minPA} onChange={(v) => set({ minPA: v })} />
              {[100, 300, 502].map((v) => <button key={v} className="chip" aria-pressed={q.minPA === v} onClick={() => set({ minPA: q.minPA === v ? undefined : v })}>{v}{v === 502 ? " (qualified)" : ""}</button>)}
              <Num label="IP at least" value={q.minIP} onChange={(v) => set({ minIP: v, ...(v ? toPitchers() : {}) })} />
              {[50, 100, 162].map((v) => <button key={v} className="chip" aria-pressed={q.minIP === v} onClick={() => set(q.minIP === v ? { minIP: undefined } : { minIP: v, ...toPitchers() })}>{v}{v === 162 ? " (qualified)" : ""}</button>)}
            </Group>
            <RuleMaker cols={statCols} cards={era} eraLabel={eraLabel} onAdd={(r) => set({ rules: [...q.rules.filter((x) => !(x.key === r.key && x.op === r.op)), r], ...(PITCHING_KEYS.has(r.key) ? toPitchers() : {}) })} />
            <div className="row">
              <button className="btn small" onClick={() => setQ({ ...blankQuery(), view: q.view, role: q.role, sort: q.sort, dir: q.dir })}>Clear filters</button>
              {naming === null ? <button className="btn small" onClick={() => setNaming("")}>Save this search</button> : (
                <form className="row" onSubmit={(e) => { e.preventDefault(); save(); }}>
                  <input type="text" value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Name it" aria-label="Search name" maxLength={30} style={{ width: 160 }} autoFocus />
                  <button className="btn small go" type="submit">Save</button>
                </form>
              )}
              <button className="btn small" onClick={csv}>Download CSV</button>
            </div>
          </div>
        )}
        {saved.length > 0 && (
          <div className="row" aria-label="Saved searches">
            <span className="label" style={{ margin: 0 }}>Saved</span>
            {saved.map((s) => (
              <span key={s.name} className="chip saved"><button onClick={() => setQ({ ...blankQuery(), ...s.q })}>{s.name}</button><button aria-label={`Forget ${s.name}`} onClick={() => forget(s.name)}>✕</button></span>
            ))}
          </div>
        )}
        {chips.length > 0 && (
          <div className="row" aria-label="Active filters">
            {chips.map((c) => <button key={c.label} className="chip on" onClick={() => set(c.clear)} aria-label={`Remove filter ${c.label}`}>{c.label} ✕</button>)}
          </div>
        )}
        <p className="help" style={{ margin: 0 }}>
          <b>{total.toLocaleString("en-US")}</b> player-season{total === 1 ? "" : "s"}{result.understood ? ` · ${result.understood}` : ""} · sorted by {COL.get(sortKey)?.label} {q.dir === "desc" ? "high to low" : "low to high"}
          {COL.get(sortKey)?.sample ? ` · rate stats rank seasons with ${COL.get(sortKey)!.sample === "pa" ? `${SAMPLE.pa}+ PA` : `${SAMPLE.ip}+ IP`} first` : ""}
        </p>
      </div>

      <div className="results vt-table" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} style={{ marginTop: 10 }}>
        <table className="t">
          <thead>
            <tr>
              <th className="l stick" aria-sort={sortKey === "name" ? (q.dir === "asc" ? "ascending" : "descending") : undefined}><button onClick={() => clickSort(COL.get("name")!)} title="Name">Player</button></th>
              {cols.map((c) => (
                <th key={c.key} className={c.kind === "text" ? "l" : ""} aria-sort={sortKey === c.key ? (q.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <button onClick={() => clickSort(c)} title={c.title}>{c.label}</button>
                </th>
              ))}
            </tr>
            <tr className="base">
              <td className="name stick" title={`The middle player-season in each column (${eraLabel}${dq.family.length === 1 ? (dq.family[0] === "negro" ? ", Negro Leagues" : ", major leagues") : ""}); rate stats count seasons with ${SAMPLE.pa}+ PA or ${SAMPLE.ip}+ IP. OPS+ and ERA+ are already against each player's own league: 100 is average in every era.`}>Typical · {eraLabel}</td>
              {cols.map((c) => { const v = base.get(c.key); return <td key={c.key} className={c.kind === "text" ? "l" : ""}>{v === undefined ? "" : c.kind === "money" ? money(v) : c.kind === "grade" ? Math.round(v) : fmt(c, v)}</td>; })}
            </tr>
          </thead>
          <tbody>
            {first > 0 && <tr aria-hidden="true" style={{ height: first * ROW }}><td colSpan={cols.length + 1} /></tr>}
            {rows.map((c) => (
              <tr key={c.id} className={p.rowClass?.(c) ?? ""} style={{ height: ROW }} onClick={() => p.onOpen(c)}>
                <td className="name stick"><button className="rowbtn" onClick={(e) => { e.stopPropagation(); p.onOpen(c); }}><HandBadge est={c.handEst} bats={c.bats} throws={c.throws} role={handRole} both={view.id === "bio"} />{c.name}</button></td>
                {cols.map((col) => <Cell key={col.key} col={col} c={c} sorted={col.key === sortKey} />)}
              </tr>
            ))}
            {last < total && <tr aria-hidden="true" style={{ height: (total - last) * ROW }}><td colSpan={cols.length + 1} /></tr>}
            {!total && <tr><td colSpan={cols.length + 1} className="l" style={{ padding: 16, fontFamily: "var(--read)" }}>Nobody matches. Loosen a filter{q.afford ? " or turn off Only what I can afford" : ""}.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cell({ col, c, sorted }: { col: Column; c: Card; sorted: boolean }) {
  const v = col.get(c);
  if (col.kind === "grade") return <td className={sorted ? "srt" : ""}>{typeof v === "number" ? <Grade g={v} /> : ""}</td>;
  if (col.kind === "money") return <td className={`price ${sorted ? "srt" : ""}`}>{typeof v === "number" ? money(v) : ""}</td>;
  if (col.kind === "plus" && typeof v === "number") return <td className={`${sorted ? "srt" : ""} ${v >= 150 ? "hot" : v <= 70 ? "cold" : ""}`}>{fmt(col, v)}</td>;
  const est = col.est?.(c) && v !== undefined;
  return <td className={`${col.kind === "text" ? "l" : ""} ${sorted ? "srt" : ""}${est ? " est" : ""}`} title={est ? "Estimated: not recorded that season" : undefined}>{est ? "~" : ""}{fmt(col, v)}</td>;
}

function Group({ label, children, help }: { label: string; children: ReactNode; help?: string }) {
  return <div className="fgroup"><span className="label">{label}</span><div className="row">{children}</div>{help && <p className="help" style={{ margin: "2px 0 0" }}>{help}</p>}</div>;
}

function Num({ label, value, onChange, step = 1 }: { label: string; value?: number; onChange: (v?: number) => void; step?: number }) {
  return (
    <label className="numf"><span className="muted small">{label}</span>
      <input type="number" inputMode="decimal" step={step} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />
    </label>
  );
}

function Range({ label, a, b, onChange, step = 1 }: { label: string; min: number; max: number; a?: number; b?: number; step?: number; onChange: (a?: number, b?: number) => void }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <Num label={`${label} from`} value={a} step={step} onChange={(v) => onChange(v, b)} />
      <Num label="to" value={b} step={step} onChange={(v) => onChange(a, v)} />
    </span>
  );
}

function RuleMaker({ cols, cards, onAdd, eraLabel }: { cols: Column[]; cards: readonly Card[]; onAdd: (r: StatRule) => void; eraLabel: string }) {
  const [key, setKey] = useState("opsPlus");
  const [op, setOp] = useState<">=" | "<=">(">=");
  const [val, setVal] = useState("");
  const col = cols.find((c) => c.key === key) ?? cols[0]!;
  const base = useMemo(() => baseline(cards, col), [cards, col]);
  const show = (v: number) => (col.kind === "money" ? money(v) : col.kind === "pct" ? `${fmt(col, v)}%` : fmt(col, v));
  const groups: [string, Column[]][] = VIEWS.map((v) => [v.label, v.cols.map((k) => cols.find((c) => c.key === k)).filter((c): c is Column => !!c)]);
  const seen = new Set<string>();
  return (
    <div className="fgroup">
      <span className="label">Any stat</span>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (val !== "" && Number.isFinite(Number(val))) { onAdd({ key: col.key, op, value: Number(val) }); setVal(""); } }}>
        <select aria-label="Stat" value={col.key} onChange={(e) => setKey(e.target.value)} style={{ width: "auto", maxWidth: 220 }}>
          {groups.map(([g, list]) => {
            const fresh = list.filter((c) => !seen.has(c.key));
            fresh.forEach((c) => seen.add(c.key));
            return fresh.length ? <optgroup key={g} label={g}>{fresh.map((c) => <option key={c.key} value={c.key}>{c.label}: {c.title}</option>)}</optgroup> : null;
          })}
        </select>
        <select aria-label="At least or at most" value={op} onChange={(e) => setOp(e.target.value as ">=" | "<=")} style={{ width: "auto" }}>
          <option value=">=">at least</option><option value="<=">at most</option>
        </select>
        <input type="number" inputMode="decimal" step="any" value={val} onChange={(e) => setVal(e.target.value)} aria-label="Value" placeholder={col.kind === "pct" ? "%" : col.kind === "rate3" ? ".300" : "0"} style={{ width: 100 }} />
        <button className="btn small go" type="submit">Add</button>
      </form>
      {base && (
        <p className="help baseline" style={{ margin: 0 }}>
          <b>{col.label}</b>, {eraLabel === "All time" ? "all time" : eraLabel} ({base.who}): average <b>{show(base.mean)}</b> · middle {show(base.median)} · {col.low ? "best" : "top"} 10% {show(col.low ? base.p10 : base.p90)}{col.low ? " or lower" : " or higher"}
        </p>
      )}
      <p className="help" style={{ margin: 0 }}>Stack as many as you like: OPS+ at least 140, SB at least 30, K% at most 12. Percent columns take percents (15 means 15%).</p>
    </div>
  );
}

/** The filters in force, each with a way to drop it. */
function active(q: Query, hasRoom: boolean): { label: string; clear: Partial<Query> }[] {
  const out: { label: string; clear: Partial<Query> }[] = [];
  const range = (l: string, a?: number, b?: number) => (a !== undefined && b !== undefined ? `${l} ${a}-${b}` : a !== undefined ? `${l} ≥ ${a}` : `${l} ≤ ${b}`);
  if (q.yearMin !== undefined || q.yearMax !== undefined) out.push({ label: range("Years", q.yearMin, q.yearMax), clear: { yearMin: undefined, yearMax: undefined } });
  if (q.family.length) out.push({ label: q.family.map((f) => (f === "mlb" ? "Major leagues" : "Negro Leagues")).join(" + "), clear: { family: [] } });
  if (q.leagues.length) out.push({ label: q.leagues.join(" + "), clear: { leagues: [] } });
  if (q.bats.length) out.push({ label: `Bats ${q.bats.join("/")}`, clear: { bats: [] } });
  if (q.throws.length) out.push({ label: `Throws ${q.throws.join("/")}`, clear: { throws: [] } });
  if (q.salMin !== undefined || q.salMax !== undefined) out.push({ label: range("$M", q.salMin, q.salMax), clear: { salMin: undefined, salMax: undefined } });
  if (q.ageMin !== undefined || q.ageMax !== undefined) out.push({ label: range("Age", q.ageMin, q.ageMax), clear: { ageMin: undefined, ageMax: undefined } });
  if (q.minPA) out.push({ label: `${q.minPA}+ PA`, clear: { minPA: undefined } });
  if (q.minIP) out.push({ label: `${q.minIP}+ IP`, clear: { minIP: undefined } });
  if (q.afford && hasRoom) out.push({ label: "Affordable", clear: { afford: false } });
  for (const r of q.rules) {
    const col = COL.get(r.key);
    out.push({ label: `${col?.label ?? r.key} ${r.op === ">=" ? "≥" : "≤"} ${r.value}${col?.kind === "pct" ? "%" : ""}`, clear: { rules: q.rules.filter((x) => x !== r) } });
  }
  return out;
}
