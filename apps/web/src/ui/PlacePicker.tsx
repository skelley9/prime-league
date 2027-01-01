/**
 * Pick where a club or a park is: any real U.S. city, town, township or ZIP
 * code (with its real elevation and ballpark weather), or a place of your own:
 * drop a pin anywhere on the map, name it, and set every number yourself.
 */
import { useEffect, useMemo, useState } from "react";
import { useGame } from "../App.js";
import { uid } from "../game/league.js";
import type { MyTown } from "../game/store.js";
import { loadPlaces, nearestPlace, searchPlaces, STATE_NAMES, toPlace, type Places, type RealPlace } from "../data/places.js";
import type { Place } from "../game/model.js";
import { weatherLine } from "../game/place.js";
import { Seg, Sheet, Slider } from "./kit.js";
import { CLIMATES, SCENES, sceneOf, TRADES } from "../game/identity.js";
import { UsMap } from "./UsMap.js";

type Tab = "real" | "own";

/** Population on a log slider: 0 is 500 people, 100 is 9 million, rounded to two figures. */
const popOf = (v: number) => { const x = 500 * Math.pow(18000, v / 100); const m = Math.pow(10, Math.floor(Math.log10(x)) - 1); return Math.round(x / m) * m; };
const popStep = (pop: number) => Math.round((100 * Math.log10(Math.max(500, pop) / 500)) / Math.log10(18000));

export function PlacePicker({ value, title = "Pick a home town", onPick, onClose, start }: { value?: Place; title?: string; onPick: (p: Place) => void; onClose: () => void; start?: Tab }) {
  const [places, setPlaces] = useState<Places | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(start ?? (value?.kind === "custom" ? "own" : "real"));
  const [q, setQ] = useState(value?.kind === "town" ? `${value.name}${value.state ? `, ${value.state}` : ""}` : "");
  const [chosen, setChosen] = useState<RealPlace | null>(null);
  const [own, setOwn] = useState<Place>(() => value?.kind === "custom" ? value : { kind: "custom", name: "", lat: 39.5, lon: -98.35, elev: 1500, temp: 72, humidity: 55, windMph: 2, windFrom: 225 });
  const g = useGame();
  const [mine, setMine] = useState<MyTown[]>([]);
  useEffect(() => { loadPlaces().then(setPlaces, (e) => setErr(e instanceof Error ? e.message : String(e))); }, []);
  useEffect(() => { g.store.towns().then(setMine, () => setMine([])); }, [g.store]);
  /** Use your own place: it goes into your town library (updated in place if it came from there). */
  async function useOwn() {
    const t: MyTown = { ...own, kind: "custom", name: own.name.trim(), state: own.state?.trim() || undefined, station: undefined, id: own.id ?? uid(), updated: Date.now() };
    await g.store.saveTown(t);
    const { updated: _u, ...place } = t;
    onPick(place);
    onClose();
  }
  async function forget(id: string) {
    await g.store.removeTown(id);
    setMine((m) => m.filter((x) => x.id !== id));
    if (own.id === id) setOwn((o) => ({ ...o, id: undefined }));
  }
  const hits = useMemo(() => (places ? searchPlaces(places, q, 80) : []), [places, q]);

  // A pin on the map starts from the nearest real town's numbers; change any of them.
  const drop = (lat: number, lon: number) => {
    const near = places ? nearestPlace(places, lat, lon) : undefined;
    setOwn((o) => ({
      ...o, lat, lon,
      ...(near ? { elev: near.elev, temp: near.temp, humidity: near.humidity, windMph: near.windMph, windFrom: near.windFrom, pop: o.pop ?? (near.pop || 50000) } : {}),
      name: o.name && !o.name.startsWith("Near ") ? o.name : near ? `Near ${near.name}` : o.name,
      state: near?.state,
    }));
  };
  const set = (patch: Partial<Place>) => setOwn((o) => ({ ...o, ...patch }));
  const ownOk = own.name.trim().length > 0;

  return (
    <Sheet title={title} onClose={onClose} wide>
      <div className="stack">
        <Seg label="Kind of place" value={tab} onChange={setTab} options={[{ value: "real", label: "A real town" }, { value: "own", label: "Make your own" }]} />
        {err && <div className="note err">{err} <button className="btn small" onClick={() => { setErr(null); loadPlaces().then(setPlaces, (e) => setErr(String(e))); }}>Try again</button></div>}
        {!places && !err && <div className="note">Loading every town in America…</div>}

        {places && tab === "real" && (
          <div className="grid2" style={{ alignItems: "start" }}>
            <div className="stack">
              <input type="search" autoFocus value={q} onChange={(e) => { setQ(e.target.value); setChosen(null); }} placeholder='City, town or ZIP: "Toledo", "Boise ID", "80205"' aria-label="Search towns and ZIP codes" />
              <p className="help" style={{ margin: 0 }}>{places.all.length.toLocaleString("en-US")} cities, towns, townships and ZIP codes in the 50 states and D.C. Add a state to narrow it down: "Springfield MO".</p>
              <div className="results" style={{ maxHeight: "48vh" }}>
                <table className="t">
                  <thead><tr><th className="l">Place</th><th>Elev</th><th>Temp</th><th>Hum</th><th className="l">Wind</th></tr></thead>
                  <tbody>
                    {hits.map((p) => (
                      <tr key={p.key} className={chosen?.key === p.key ? "me" : ""} onClick={() => setChosen(p)} style={{ cursor: "pointer" }}>
                        <td className="name"><button className="linkish" onClick={() => setChosen(p)}>{p.kind === "z" ? `${p.name} · ${p.near}` : p.name}, {p.state}</button>{p.kind === "z" ? <> <span className="tag">ZIP</span></> : p.kind === "t" ? <> <span className="tag">Town</span></> : null}</td>
                        <td>{p.elev.toLocaleString("en-US")}</td>
                        <td>{p.temp}°</td>
                        <td>{p.humidity}%</td>
                        <td className="l">{p.windMph.toFixed(1)} mph</td>
                      </tr>
                    ))}
                    {!hits.length && <tr><td colSpan={5} className="l muted">No town by that name. Try fewer letters, or make your own place.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="stack">
              <UsMap places={places} pin={chosen ?? (value?.kind === "town" ? value : null)} label="Map of the United States" />
              {chosen ? (
                <div className="board">
                  <div className="px">{chosen.kind === "z" ? `ZIP ${chosen.name}` : chosen.kind === "t" ? "Town" : "City"} · {STATE_NAMES[chosen.state]}</div>
                  <h3 style={{ color: "var(--chalk)", margin: "4px 0" }}>{chosen.kind === "z" ? `${chosen.near} ${chosen.name}` : chosen.name}, {chosen.state}</h3>
                  <p style={{ margin: 0 }}>{weatherLine(toPlace(chosen))}.</p>
                  <p className="muted small" style={{ margin: "6px 0 0" }}>Day games: {chosen.dayTemp}°F. Average wind {chosen.windAvg} mph; the prevailing push is {chosen.windMph.toFixed(1)} mph. Weather: NOAA 1991-2020 normals, {chosen.station}{chosen.stationKm > 25 ? ` (${chosen.stationKm} km away, adjusted for elevation)` : ""}.</p>
                </div>
              ) : <p className="help">Pick a town from the list to see its ballpark weather.</p>}
            </div>
          </div>
        )}

        {places && tab === "own" && (
          <div className="grid2" style={{ alignItems: "start" }}>
            <div className="stack">
              {mine.length > 0 && (
                <div className="stack" style={{ gap: 6 }}>
                  <span className="label">Your towns</span>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {mine.map((t) => (
                      <span key={t.id} className="row" style={{ gap: 0 }}>
                        <button className="chip" aria-pressed={own.id === t.id} onClick={() => { const { updated: _u, ...p } = t; setOwn(p); }}>{t.name}{t.state ? `, ${t.state}` : ""}</button>
                        <button className="chip" aria-label={`Forget ${t.name}`} title="Remove from your towns (clubs already there keep it)" onClick={() => void forget(t.id)}>×</button>
                      </span>
                    ))}
                  </div>
                  <p className="help" style={{ margin: 0 }}>Every place you make is kept here for any league on this device. Pick one to use or change it; {own.id ? "changes update it here (clubs already there keep their copy)" : "a new one is saved when you use it"}.</p>
                  {own.id && <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setOwn((o) => ({ ...o, id: undefined, name: `${o.name} II` }))}>Make a copy instead</button>}
                </div>
              )}
              <UsMap places={places} pin={own} onPick={drop} label="Map of the United States: tap to drop a pin" />
              <p className="help" style={{ margin: 0 }}>Tap the map to put your place anywhere. It starts with the nearest real town's weather; change any of it.</p>
            </div>
            <div className="card flat stack">
              <div className="row">
                <div style={{ flex: "2 1 180px" }}><label className="label" htmlFor="pl-n">Place name</label><input id="pl-n" type="text" value={own.name} maxLength={40} placeholder="Gopher Prairie" onChange={(e) => set({ name: e.target.value })} /></div>
                <div style={{ flex: "1 1 90px" }}><label className="label" htmlFor="pl-s">State or region</label><input id="pl-s" type="text" value={own.state ?? ""} maxLength={24} placeholder="Optional" onChange={(e) => set({ state: e.target.value || undefined })} /></div>
              </div>
              <div>
                <span className="label">Climate</span>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {CLIMATES.map((c) => <button key={c.id} className="chip" onClick={() => set({ ...c.set, ...(c.scene ? { scene: c.scene } : {}) })}>{c.label}</button>)}
                </div>
                <p className="help" style={{ margin: "4px 0 0" }}>One tap sets elevation, heat, humidity and wind; fine-tune them below.</p>
              </div>
              <div><span className="label">What it looks like</span><Seg label="What it looks like" value={own.scene ?? sceneOf(own)} onChange={(v) => set({ scene: v })} options={SCENES.map((x) => ({ value: x.id, label: x.label }))} /><p className="help" style={{ margin: "4px 0 0" }}>{SCENES.find((x) => x.id === (own.scene ?? sceneOf(own)))!.blurb} It draws the streets around a park you build here.</p></div>
              <div className="row">
                <div style={{ flex: "2 1 180px" }}><label className="label" htmlFor="pl-k">Town nickname</label><input id="pl-k" type="text" value={own.nick ?? ""} maxLength={32} placeholder="The Rail City" onChange={(e) => set({ nick: e.target.value || undefined })} /></div>
                <div style={{ flex: "1 1 120px" }}><label className="label" htmlFor="pl-t">Known for</label><select id="pl-t" value={own.trade ?? ""} onChange={(e) => set({ trade: e.target.value || undefined })}><option value="">Nothing in particular</option>{TRADES.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
                <div style={{ flex: "0 1 100px" }}><label className="label" htmlFor="pl-f">Founded</label><input id="pl-f" type="number" inputMode="numeric" min={1600} max={2100} value={own.founded ?? ""} placeholder="1868" onChange={(e) => { const v = Number(e.target.value); set({ founded: e.target.value && v >= 1 && v <= 2100 ? Math.round(v) : undefined }); }} /></div>
              </div>
              <Slider label="Elevation" unit="ft" value={own.elev} min={-300} max={11000} step={10} onChange={(v) => set({ elev: v })} help="Sea level to the Rockies' highest towns. Thin air carries fly balls." />
              <Slider label="Game-time temperature" unit="°F" value={own.temp} min={30} max={115} step={1} onChange={(v) => set({ temp: v })} />
              <Slider label="Humidity" unit="%" value={own.humidity} min={0} max={100} step={1} onChange={(v) => set({ humidity: v })} />
              <Slider label="Prevailing wind" unit="mph" value={own.windMph} min={0} max={35} step={0.5} onChange={(v) => set({ windMph: v })} help="How hard it blows at game time. Where it blows (out to left, in from center...) you pick in the park builder, by how the park sits." />
              <Slider label="Population" value={popStep(own.pop ?? 50000)} min={0} max={100} step={1} onChange={(v) => set({ pop: popOf(v) })} fmt={(v) => popOf(v).toLocaleString("en-US")} help="How many people live there, from a crossroads to a metropolis. It sets the size of the crowd and the club's following, nothing on the field: games play the same either way." />
              <p className="help" style={{ margin: 0 }}>A league's park limits still decide how far a park may play from history.</p>
            </div>
          </div>
        )}
        {/* The way out stays in sight: on a phone the map and the weather push it a screen below the list (D-204). */}
        {places && tab === "real" && chosen && (
          <div className="pick-bar">
            <div className="pick-what"><b>{chosen.kind === "z" ? `${chosen.near} ${chosen.name}` : chosen.name}, {chosen.state}</b><small>{chosen.elev.toLocaleString("en-US")} ft · {chosen.temp}°F at game time</small></div>
            <button className="btn go" onClick={() => { onPick(toPlace(chosen)); onClose(); }}>Pick {chosen.kind === "z" ? "this ZIP" : chosen.name}</button>
          </div>
        )}
        {places && tab === "own" && (
          <div className="pick-bar">
            <div className="pick-what">{ownOk ? <b>{own.name.trim()}{own.state ? `, ${own.state}` : ""}</b> : <small>Give it a name first.</small>}</div>
            <button className="btn go" disabled={!ownOk} onClick={() => void useOwn()}>{own.id ? "Save and use" : "Use this place"}</button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
