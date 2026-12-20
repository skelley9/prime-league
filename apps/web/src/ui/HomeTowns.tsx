/**
 * Before Opening Day (D-183): give the CPU clubs real home towns, near the
 * people's clubs or across the country, and see the divisions the towns make.
 */
import { useState } from "react";
import { useGame } from "../App.js";
import type { LeagueSave } from "../game/model.js";
import { homesFor, type Spread } from "../game/homes.js";
import { geoDivisions } from "../game/rivals.js";
import { loadPlaces, placeLabel } from "../data/places.js";
import { Seg } from "./kit.js";

export function HomeTowns({ save, boss }: { save: LeagueSave; boss: boolean }) {
  const g = useGame();
  const [how, setHow] = useState<Spread>("near");
  const [rename, setRename] = useState(true);
  const [busy, setBusy] = useState(false);
  const missing = save.clubs.filter((c) => !c.human && !c.home && !c.real);
  const d = save.settings.basics.divisions;
  const geo = d > 0 && save.settings.basics.divisionsBy === "geography" ? geoDivisions(save.clubs, d) : null;
  const go = async () => {
    setBusy(true);
    try {
      const places = await loadPlaces();
      const next = homesFor(save, places, how, rename);
      await g.commit(next);
      const n = next.clubs.filter((c, i) => c.home && !save.clubs[i]!.home).length;
      g.toast(n ? `${n} CPU club${n === 1 ? "" : "s"} moved in. See the map and the rivalries below.` : "No towns found for the CPU clubs.");
    } catch (e) { g.toast(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  if (!missing.length && !geo) return null;
  return (
    <div className="card" style={{ margin: "12px 0" }}>
      <h2 style={{ fontSize: 22 }}>Home towns and divisions</h2>
      {missing.length > 0 && (boss ? (
        <>
          <p className="help">{missing.length} CPU club{missing.length === 1 ? " has" : "s have"} no home town. Give them real cities: neighbors make rivals, divisions follow the map, and towns fill (or empty) the seats. Nothing about how games play changes.</p>
          <div className="row">
            <Seg label="Where" value={how} onChange={setHow} options={[{ value: "near", label: "Near us" }, { value: "country", label: "Across the country" }]} />
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} /> Name them for their towns</label>
            <button className="btn go" disabled={busy} onClick={go}>{busy ? "Finding towns…" : "Give them home towns"}</button>
          </div>
          <p className="help">{how === "near" ? "A regional league around the people's clubs, with a crosstown neighbor when a city sits close by." : "Big cities, spread coast to coast."}{rename ? " Each keeps its nickname: the Northside Streetcars in Akron become the Akron Streetcars." : ""}</p>
        </>
      ) : <p className="help">{missing.length} CPU club{missing.length === 1 ? " has" : "s have"} no home town yet; the commissioner can give them one here.</p>)}
      {geo && (
        <>
          <div className="groupname" style={{ marginTop: 8 }}>Divisions at Opening Day, by the map</div>
          <div className="grid2">
            {geo.names.map((nm, k) => (
              <div key={nm} className="card flat" style={{ padding: 10 }}>
                <b>{nm}</b>
                <div className="muted small">{save.clubs.map((c, i) => ({ c, i })).filter((x) => geo.of[x.i] === k).map((x) => `${x.c.name}${x.c.home ? ` (${placeLabel(x.c.home)})` : ""}`).join(" · ")}</div>
              </div>
            ))}
          </div>
          <p className="help">Set for the season when it starts, from the towns as they are then. A club without a town fills out a division last.</p>
        </>
      )}
    </div>
  );
}
