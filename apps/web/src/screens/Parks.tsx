/**
 * The park builder and your park library. Build as many parks as you like;
 * every one is saved on this device and can be any of your clubs' home park
 * in any league. The numbers come from the park model (docs/PARK_BUILDER.md).
 */
import { SCENES } from "../game/identity.js";
import { useEffect, useMemo, useState } from "react";
import { ARCHETYPES, fieldSvg, LIMITS, LIMITS_OFF, NEUTRAL, parkFactors, playsLike, REAL_RANGE, SECTORS, SEGMENTS, type ParkLimit, type Shape, type ParkLook, type ParkSpec, type Sector } from "@prime/parks";
import { useGame } from "../App.js";
import { runs } from "../online/merge.js";
import { uid, updateClub } from "../game/league.js";
import type { MyPark } from "../game/model.js";
import { Confirm, Seg, Slider } from "../ui/kit.js";
import { PlacePicker } from "../ui/PlacePicker.js";
import { applyPlace, DEFAULT_ORIENT, placeLabel, siteIn, weatherLine, windToward } from "../game/place.js";
import { WindControl } from "../ui/WindControl.js";
import { useRealParks } from "../data/useParks.js";

const SECTOR_LABEL: Record<Sector, string> = { lf: "Left line", lcf: "Left-center", cf: "Center", rcf: "Right-center", rf: "Right line" };
const FACTORS = ["R", "HR", "2B", "3B", "1B", "K", "BB"] as const;
const FACTOR_NAME: Record<string, string> = { R: "Runs", HR: "Home runs", "2B": "Doubles", "3B": "Triples", "1B": "Singles", K: "Strikeouts", BB: "Walks" };

const blank = (): MyPark => ({ id: uid(), name: "My Park", spec: { ...structuredClone(NEUTRAL), name: "My Park" }, orient: DEFAULT_ORIENT, created: Date.now(), updated: Date.now() });

/** Seat colors for the park builder (D-132): the first is the default navy. */
const SEAT_COLORS: [string, string][] = [
  ["#2f5f86", "Navy"], ["#4f8fbf", "Sky blue"], ["#2e6b45", "Green"], ["#2a7a7a", "Teal"], ["#9e2f2a", "Red"], ["#8a3b2a", "Brick"],
  ["#c8692f", "Orange"], ["#c79a2b", "Gold"], ["#5b3f7f", "Purple"], ["#6b6f73", "Gray"], ["#3a3a3a", "Charcoal"], ["#b8ad94", "Wooden"],
];

/** One-tap wall shapes (D-149); each stretch can still be changed on its own. */
const SHAPE_KITS: { id: string; label: string; shape: Shape }[] = [
  { id: "bowl", label: "Bowl", shape: {} },
  { id: "block", label: "City block", shape: { "lf-lcf": "straight", "lcf-cf": "straight", "cf-rcf": "straight", "rcf-rf": "straight" } },
  { id: "notch", label: "Center notch", shape: { "lcf-cf": "step", "cf-rcf": "step" } },
  { id: "lean", label: "Short porch", shape: { "rcf-rf": "straight", "cf-rcf": "straight" } },
];

export function Parks() {
  const g = useGame();
  const realParks = useRealParks();
  const [lib, setLib] = useState<MyPark[]>([]);
  const [park, setPark] = useState<MyPark>(blank);
  const [dirty, setDirty] = useState(false);
  const [limit, setLimit] = useState<ParkLimit>(g.league?.settings.parks.customParkLimit ?? "realRange");
  const [del, setDel] = useState<MyPark | null>(null);
  const [placing, setPlacing] = useState(false);
  const [time, setTime] = useState<"day" | "night">("day");
  useEffect(() => {
    // The club studio hands over the club's park to edit (D-150).
    const want = sessionStorage.getItem("pl-park");
    sessionStorage.removeItem("pl-park");
    g.store.parks().then((l) => { setLib(l); const p = l.find((x) => x.id === want) ?? l[0]; if (p) setPark(p); });
  }, [g.store]);

  const spec = park.spec;
  const L = limit === "off" ? LIMITS_OFF : LIMITS;
  const f = useMemo(() => parkFactors(spec, { limit }), [spec, limit]);
  const svg = useMemo(() => fieldSvg(spec, { width: 640, heat: true, labels: true, time, limit, aspect: 0.88 }), [spec, time, limit]);
  const like = useMemo(() => (realParks ? playsLike(f, realParks.filter((p) => p.games >= 300), 3) : []), [f, realParks]);
  const set = (patch: Partial<ParkSpec>) => { setPark((p) => ({ ...p, spec: { ...p.spec, ...patch } })); setDirty(true); };
  const look = park.spec.look ?? {};
  const setLook = (patch: Partial<ParkLook>) => { setPark((p) => ({ ...p, spec: { ...p.spec, look: { ...p.spec.look, ...patch } } })); setDirty(true); };
  const fence = (s: Sector, v: number) => set({ fence: { ...spec.fence, [s]: v } });
  const wall = (s: Sector, v: number) => set({ wall: { ...spec.wall, [s]: v } });
  // A real town can sit past the history limit (Leadville is 10,200 ft): widen a slider to hold it.
  const within = (v: number, r: readonly [number, number]) => [Math.min(v, r[0]), Math.max(v, r[1])] as const;
  const setPlace = (place: MyPark["place"], orient = park.orient) => { setPark((p) => ({ ...p, place, orient, spec: place ? applyPlace(p.spec, place, orient) : p.spec })); setDirty(true); };
  const turn = (orient: number) => { setPark((p) => ({ ...p, orient, spec: p.place ? { ...p.spec, wind: { ...p.spec.wind, toward: windToward(p.place.windFrom, orient) } } : p.spec })); setDirty(true); };
  const range = (s: Sector) => (s === "cf" ? L.fenceCenter : s === "lf" || s === "rf" ? L.fenceLine : L.fenceAlley);

  async function save() {
    const p = { ...park, name: park.name.trim() || "My Park", spec: { ...park.spec, name: park.name.trim() || "My Park" }, updated: Date.now() };
    await g.store.savePark(p);
    setPark(p);
    setLib(await g.store.parks());
    setDirty(false);
    g.toast(`${p.name} saved to your parks.`);
    return p;
  }
  const human = g.league ? g.league.clubs.map((c, i) => ({ c, i })).filter((x) => runs(g.league!, x.c, g.account?.id)) : [];
  async function useFor(i: number) {
    const p = dirty || !lib.some((x) => x.id === park.id) ? await save() : park;
    // A club's town is where its park stands (D-128): the park brings its town, or moves to the club's.
    const club = g.league!.clubs[i]!;
    const spec = !p.place && club.home ? siteIn(p.spec, club.home) : p.spec;
    g.commit(updateClub(g.league!, i, { park: { kind: "custom", name: p.name, spec, libId: p.id }, ...(p.place ? { home: p.place } : {}) }));
    g.toast(`${p.name} is now the ${club.name}' home park${p.place ? `, in ${p.place.name}` : club.home ? `, in ${club.home.name}'s air` : ""}.`);
  }

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <h1>Park builder</h1>
        <div className="row">
          <button className="btn" onClick={() => { setPark(blank()); setDirty(true); }}>New park</button>
          <button className="btn" onClick={() => { setPark({ ...park, id: uid(), name: `${park.name} II`, created: Date.now() }); setDirty(true); }}>Duplicate</button>
          <button className="btn go" onClick={save}>{dirty ? "Save park" : "Saved"}</button>
        </div>
      </div>
      <p className="muted">Build as many parks as you like. They're saved on this device and any of your clubs can call one home, in any league.</p>

      {lib.length > 0 && (
        <div className="row" style={{ marginTop: 6 }} role="list" aria-label="Your parks">
          {lib.map((p) => (
            <span key={p.id} role="listitem" className="row" style={{ gap: 0 }}>
              <button className="chip" aria-pressed={p.id === park.id} onClick={() => { setPark(p); setDirty(false); }}>{p.name}</button>
              <button className="chip" aria-label={`Delete ${p.name}`} onClick={() => setDel(p)} style={{ borderLeft: 0 }}>✕</button>
            </span>
          ))}
        </div>
      )}

      <div className="pb">
        <div className="stack pb-view">
          <div className="fieldview" dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={`Drawing of ${park.name} from above`} />
          <div className="spread fieldbar">
            <span className="small muted"><i className="sw hot" />More homers <i className="sw cold" />Fewer <i className="sw arrow" />The wind · numbers: distance and wall</span>
            <Seg label="Day or night" value={time} onChange={setTime} options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }]} />
          </div>
          <div className="board">
            <div className="spread"><span className="px">How it plays</span><Seg label="Limits" value={limit} onChange={setLimit} options={[{ value: "realRange", label: "Held to history" }, { value: "mild", label: "Mild" }, { value: "off", label: "No limits" }]} /></div>
            <p className="help" style={{ color: "#cfc8b2" }}>{limit === "realRange" ? "Nothing plays past the most extreme real park. 1.00 is a neutral park; 1.20 means 20% more." : limit === "mild" ? "Inside real history, and every effect at half strength." : "Truly anything. The sim plays your park exactly as the physics says, however wild; numbers past any real park show in red."} {g.league ? "Your league decides which one counts; this is a preview." : ""}</p>
            <div className="stack" style={{ marginTop: 8 }}>
              {FACTORS.map((k) => {
                const v = f.named[k];
                const held = f.clamped.some((c) => c.factor === k);
                const past = limit === "off" && (v < REAL_RANGE[k][0] || v > REAL_RANGE[k][1]);
                const pos = Math.max(0, Math.min(100, 50 + Math.log(v) * 120));
                return (
                  <div key={k} className="fx" title={FACTOR_NAME[k]}>
                    <span className="k">{k}</span><span className={`v ${held || past ? "held" : ""}`} title={held ? "Held to the limit" : past ? "Past anything in real history" : undefined}>{v >= 10 ? v.toFixed(1) : v.toFixed(2)}</span>
                    <span className="track" aria-label={`${FACTOR_NAME[k]} ${v.toFixed(2)}`}><span className="one" style={{ left: "50%" }} /><span className="dot" style={{ left: `${pos}%` }} /></span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="stack pb-controls">
          <div className="card flat stack">
            <div><label className="label" htmlFor="pname">Park name</label><input id="pname" type="text" value={park.name} maxLength={40} onChange={(e) => { setPark({ ...park, name: e.target.value }); setDirty(true); }} /></div>
            <div>
              <span className="label">Start from</span>
              <select aria-label="Start from an archetype" value="" onChange={(e) => { const a = ARCHETYPES.find((x) => x.id === e.target.value); if (a) { setPark({ ...park, spec: { ...structuredClone(a.spec), name: park.name } }); setDirty(true); } }}>
                <option value="">Pick a style to start from…</option>
                {ARCHETYPES.map((a) => <option key={a.id} value={a.id}>{a.name}: {a.pitch}</option>)}
              </select>
            </div>
          </div>
          <div className="card flat stack">
            <b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Where it is</b>
            {park.place ? <div><b>{placeLabel(park.place)}</b>{park.place.kind === "custom" && <> <span className="tag">Your own</span></>}<div className="help" style={{ marginTop: 0 }}>{weatherLine(park.place)}. Its air and wind are set below; change anything.</div></div>
              : <p className="help" style={{ margin: 0 }}>Put the park in any U.S. town to play in its real elevation and ballpark weather, or make up a place of your own.</p>}
            <div className="row">
              <button className="btn small" onClick={() => setPlacing(true)}>{park.place ? "Move it" : "Pick a town"}</button>
              {park.place && <button className="btn small" onClick={() => setPlace(undefined)}>Unpin (keep the weather)</button>}
              {park.place && <button className="btn small" onClick={() => setPlace(park.place)}>Reset weather to {park.place.name}</button>}
            </div>
          </div>
          <details className="card flat" open>
            <summary style={{ font: "900 20px var(--display)", textTransform: "uppercase", cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Fences and walls</summary>
            <div style={{ marginTop: 8 }}>
              <span className="label">Wall shape</span>
              <div className="row">
                {SHAPE_KITS.map((k) => <button key={k.id} className="btn small" aria-pressed={JSON.stringify(spec.shape ?? {}) === JSON.stringify(k.shape)} onClick={() => set({ shape: k.shape })}>{k.label}</button>)}
              </div>
              <p className="help">Shape each stretch of wall below: a curve, a straight wall with sharp corners, or a step that jogs in or out halfway. A straight wall cuts inside the curve (shallower, more homers); a step holds one depth, then jumps to the next.</p>
            </div>
            {SECTORS.map((s, i) => (
              <div key={s} style={{ marginTop: 8 }}>
                <Slider label={`${SECTOR_LABEL[s]} distance`} unit="ft" value={spec.fence[s]} min={range(s)[0]} max={range(s)[1]} step={1} onChange={(v) => fence(s, v)} />
                <Slider label={`${SECTOR_LABEL[s]} wall`} unit="ft" value={spec.wall[s]} min={L.wall[0]} max={L.wall[1]} step={1} onChange={(v) => wall(s, v)} />
                {i < SEGMENTS.length && (
                  <div className="shape-row">
                    <span className="small">Wall from {SECTOR_LABEL[s].toLowerCase()} to {SECTOR_LABEL[SECTORS[i + 1]!].toLowerCase()}</span>
                    <Seg label={`Wall from ${SECTOR_LABEL[s]} to ${SECTOR_LABEL[SECTORS[i + 1]!]}`} value={spec.shape?.[SEGMENTS[i]!] ?? "curve"} onChange={(v) => set({ shape: { ...spec.shape, [SEGMENTS[i]!]: v } })} options={[{ value: "curve", label: "Curve" }, { value: "straight", label: "Straight" }, { value: "step", label: "Step" }]} />
                  </div>
                )}
              </div>
            ))}
          </details>
          <details className="card flat" open>
            <summary style={{ font: "900 20px var(--display)", textTransform: "uppercase", cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Air and weather</summary>
            <Slider label="Elevation" unit="ft" value={spec.altitude} min={within(spec.altitude, L.altitude)[0]} max={within(spec.altitude, L.altitude)[1]} step={50} onChange={(v) => set({ altitude: v })} help="Coors Field is 5,200 ft. Thin air carries fly balls and flattens curveballs." />
            <Slider label="Game-time temperature" unit="F" value={spec.temp} min={Math.min(spec.temp, L.temp[0])} max={Math.max(spec.temp, L.temp[1])} step={1} onChange={(v) => set({ temp: v })} />
            <Slider label="Humidity" unit="%" value={spec.humidity} min={Math.min(spec.humidity, L.humidity[0])} max={Math.max(spec.humidity, L.humidity[1])} step={1} onChange={(v) => set({ humidity: v })} />
            <div style={{ marginTop: 10 }}><span className="label">Roof</span><Seg label="Roof" value={spec.roof} onChange={(v) => set({ roof: v })} options={[{ value: "open", label: "Open air" }, { value: "retractable", label: "Retractable" }, { value: "dome", label: "Dome" }]} /><p className="help">A dome plays at 72 F with still air; a retractable roof is closed in bad weather, so it splits the difference.</p></div>
            <label className="check"><input type="checkbox" checked={spec.humidor} onChange={(e) => set({ humidor: e.target.checked })} />Humidor (balls stored at steady humidity: less carry)</label>
          </details>
          <details className="card flat" open>
            <summary style={{ font: "900 20px var(--display)", textTransform: "uppercase", cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Wind</summary>
            <WindControl spec={spec} carry={f.carry} max={L.wind[1]} place={park.place} orient={park.orient} onWind={(w) => set({ wind: w })} onTurn={turn} />
          </details>
          <details className="card flat" open>
            <summary style={{ font: "900 20px var(--display)", textTransform: "uppercase", cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Field</summary>
            <div><span className="label">Surface</span><Seg label="Surface" value={spec.surface} onChange={(v) => set({ surface: v })} options={[{ value: "grass", label: "Grass" }, { value: "turf", label: "Turf" }]} /></div>
            <div style={{ marginTop: 10 }}><span className="label">Infield</span><Seg label="Infield" value={spec.infield} onChange={(v) => set({ infield: v })} options={[{ value: "slow", label: "Slow, thick grass" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast, hard" }]} /></div>
            <Slider label="Foul territory" value={spec.foul} min={0} max={1} step={0.05} fmt={(v) => (v < 0.35 ? "Little" : v > 0.65 ? "Vast" : "Average")} onChange={(v) => set({ foul: v })} />
            <Slider label="Seats" value={spec.seats ?? 40000} min={3000} max={80000} step={500} fmt={(v) => v.toLocaleString("en-US")} help="How many fans fit. It sizes the stands and caps the crowd; it never changes how the park plays." onChange={(v) => set({ seats: v })} />
            <Slider label="Odd angles and nooks" value={spec.quirk} min={0} max={1} step={0.05} fmt={(v) => (v < 0.15 ? "Symmetric" : v > 0.6 ? "Carom maze" : "Some")} onChange={(v) => set({ quirk: v })} />
            <div style={{ marginTop: 10 }}><span className="label">Batter's eye</span><Seg label="Batter's eye" value={spec.backdrop} onChange={(v) => set({ backdrop: v })} options={[{ value: "poor", label: "Poor" }, { value: "average", label: "Average" }, { value: "great", label: "Clean" }]} /></div>
          </details>
          <details className="card flat" open>
            <summary style={{ font: "900 20px var(--display)", textTransform: "uppercase", cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Look</summary>
            <p className="help" style={{ marginTop: 0 }}>Paint and finish: none of it changes a game, except a hill in center and bullpens in foul ground, which add odd bounces (more triples), as they did in the old parks that had them.</p>
            <div><span className="label" id="pk-seat">Seat color</span>
              <div className="row" role="radiogroup" aria-labelledby="pk-seat" style={{ gap: 6, flexWrap: "wrap" }}>
                {SEAT_COLORS.map(([hex, name]) => <button key={hex} role="radio" aria-checked={(look.seats ?? SEAT_COLORS[0]![0]) === hex} aria-label={name} title={name} className="cswatch" style={{ background: hex }} onClick={() => setLook({ seats: hex })} />)}
              </div>
            </div>
            <div style={{ marginTop: 10 }}><span className="label">Around the park</span><Seg label="Around the park" value={look.setting ?? "town"} onChange={(v) => setLook({ setting: v })} options={SCENES.map((x) => ({ value: x.id, label: x.label }))} /><p className="help">{SCENES.find((x) => x.id === (look.setting ?? "town"))!.blurb} Looks only.</p></div>
            <div style={{ marginTop: 10 }}><span className="label">Outfield wall</span><Seg label="Outfield wall" value={look.wall ?? "padded"} onChange={(v) => setLook({ wall: v })} options={[{ value: "padded", label: "Padded" }, { value: "ivy", label: "Ivy" }, { value: "brick", label: "Brick" }, { value: "wood", label: "Wood" }, { value: "chainlink", label: "Chain-link" }]} /></div>
            <div style={{ marginTop: 10 }}><span className="label">Foul poles</span><Seg label="Foul poles" value={look.poles ?? "yellow"} onChange={(v) => setLook({ poles: v })} options={[{ value: "yellow", label: "Yellow" }, { value: "orange", label: "Orange" }, { value: "white", label: "White" }, { value: "screen", label: "With a screen" }]} /></div>
            {spec.surface === "grass" && <div style={{ marginTop: 10 }}><span className="label">Mowing</span><Seg label="Mowing" value={look.mow ?? "diagonal"} onChange={(v) => setLook({ mow: v })} options={[{ value: "diagonal", label: "Diagonal" }, { value: "stripes", label: "Stripes" }, { value: "checker", label: "Checkerboard" }, { value: "diamonds", label: "Diamonds" }, { value: "rings", label: "Rings" }, { value: "plain", label: "Plain" }]} /></div>}
            <div style={{ marginTop: 10 }}><span className="label">Bullpens</span><Seg label="Bullpens" value={look.bullpens ?? "behind"} onChange={(v) => setLook({ bullpens: v })} options={[{ value: "behind", label: "Behind the fence" }, { value: "foul", label: "In foul ground (in play)" }, { value: "none", label: "Out of sight" }]} /></div>
            <label className="check"><input type="checkbox" checked={!!look.hill} onChange={(e) => setLook({ hill: e.target.checked })} />A hill in deep center, with a flagpole in play</label>
            <label className="check"><input type="checkbox" checked={!!look.gridiron} onChange={(e) => setLook({ gridiron: e.target.checked })} />Football yard lines across the outfield (a shared stadium)</label>
            <div style={{ marginTop: 10 }}><label className="label" htmlFor="pk-brand">Painted behind the plate</label><input id="pk-brand" type="text" maxLength={40} value={look.brand ?? ""} placeholder={spec.name} onChange={(e) => setLook({ brand: e.target.value || undefined })} /><p className="help">Your own words, also lit on the scoreboard. No real team names or logos.</p></div>
          </details>
        </div>
        <div className="stack pb-why">
          <div className="card flat">
            <b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Why</b>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{f.effects.map((e) => <li key={e.label} style={{ marginBottom: 4 }}><b>{e.label}.</b> {e.detail}</li>)}{!f.effects.length && <li>Nothing unusual: it plays neutral.</li>}</ul>
          </div>
          {human.length > 0 && g.league?.phase === "build" && (
            <div className="card flat row">
              <span>Make it home for</span>
              {human.map(({ c, i }) => <button key={c.id} className="btn go small" onClick={() => useFor(i)}>{c.name}</button>)}
            </div>
          )}
          {like.length > 0 && <p className="card flat" style={{ margin: 0 }}><span className="label">Plays most like</span>{like.map((x) => `${x.park.name} (${x.park.from}-${x.park.to})`).join(" · ")}</p>}
        </div>
      </div>
      {placing && <PlacePicker title="Where is the park?" value={park.place} onPick={(pl) => setPlace(pl)} onClose={() => setPlacing(false)} />}
      {del && <Confirm title={`Delete ${del.name}?`} body="Leagues where a club already plays there keep their copy. It just leaves your library." yes="Delete" danger onYes={async () => { await g.store.removePark(del.id); const l = await g.store.parks(); setLib(l); if (park.id === del.id) setPark(l[0] ?? blank()); setDel(null); }} onNo={() => setDel(null)} />}
    </div>
  );
}
