/**
 * Before Opening Day (D-183): give the CPU clubs real home towns, near the
 * people's clubs or across the country, and see the divisions the towns make.
 * Any still without one on Opening Day get theirs then (D-196), a person's
 * club too (D-204).
 */
import { useState } from "react";
import { useGame } from "../App.js";
import { runs } from "../online/merge.js";
import { Go } from "./Go.js";
import type { LeagueSave } from "../game/model.js";
import { homeless, homesFor, unplaced, whereabouts, type Spread } from "../game/homes.js";
import { geoDivisions } from "../game/rivals.js";
import { loadCities, placeLabel } from "../data/places.js";
import { Seg } from "./kit.js";

export function HomeTowns({ save, boss }: { save: LeagueSave; boss: boolean }) {
  const g = useGame();
  const [how, setHow] = useState<Spread>("near");
  const [rename, setRename] = useState(true);
  const [busy, setBusy] = useState(false);
  const missing = homeless(save), n = missing.length;
  const own = save.clubs.find((c) => !c.home && !c.real && runs(save, c, g.account?.id));
  const d = save.settings.basics.divisions;
  const geo = d > 0 && save.settings.basics.divisionsBy === "geography" ? geoDivisions(save.clubs, d) : null;
  const go = async () => {
    setBusy(true);
    try {
      const next = homesFor(save, await loadCities(), how, rename);
      await g.commit(next);
      const k = next.clubs.filter((c, i) => c.home && !save.clubs[i]!.home).length;
      g.toast(k ? `${k} CPU club${k === 1 ? "" : "s"} moved in. See the map and the rivalries below.` : "No towns found for the CPU clubs.");
    } catch (e) { g.toast(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  if (!missing.length && !geo && !own) return null;
  return (
    <div className="card" style={{ margin: "12px 0" }}>
      <h2 style={{ fontSize: 22 }}>Home towns and divisions</h2>
      {own && <p><b>The {own.name} have no home town yet.</b> <Go to="studio">Pick one</Go>: any U.S. town, or one you make up.{unplaced(save).includes(own) ? " Otherwise the league finds them one on Opening Day." : ""}</p>}
      {missing.length > 0 && (boss ? (
        <>
          <p className="help">On Opening Day {n === 1 ? "the CPU club without a home town moves" : `the ${n} CPU clubs without a home town move`} into {n === 1 ? "a real city" : "real cities"} {whereabouts(save)} and keep{n === 1 ? "s its name" : " their names"}. Or place {n === 1 ? "it" : "them"} now, your way. Neighbors make rivals, divisions follow the map, and towns fill (or empty) the seats. Nothing about how games play changes.</p>
          <div className="row">
            <Seg label="Where" value={how} onChange={setHow} options={[{ value: "near", label: "Near us" }, { value: "country", label: "Across the country" }]} />
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} /> Name them for their towns</label>
            <button className="btn go" disabled={busy} onClick={go}>{busy ? "Finding towns…" : n === 1 ? "Place it now" : "Place them now"}</button>
          </div>
          <p className="help">{how === "near" ? "A regional league around the people's clubs, with a crosstown neighbor when a city sits close by." : "Big cities, spread coast to coast."}{rename ? " Each keeps its nickname: the Northside Streetcars in Akron become the Akron Streetcars." : ""}</p>
        </>
      ) : <p className="help">{n === 1 ? "One CPU club has" : `${n} CPU clubs have`} no home town yet. {n === 1 ? "It moves" : "They move"} into {n === 1 ? "a real city" : "real cities"} {whereabouts(save)} on Opening Day.</p>)}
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
