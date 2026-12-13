/**
 * Where a club plays: its home town (any real U.S. town or a place of your
 * own) and its home park (neutral, any real park, or any park in your
 * library), with a one-tap park built in the town's own air.
 */
import { useState } from "react";
import { useGame } from "../App.js";
import type { ParkChoice, Place } from "../game/model.js";
import { parkForPlace, placeLabel, siteIn, weatherLine } from "../game/place.js";
import { parkName } from "../game/parks.js";
import { ParkPicker } from "./ParkPicker.js";
import { PlacePicker } from "./PlacePicker.js";

export function HomeFields({ home, park, onHome, onPark, customParks = true, id }: { home?: Place; park: ParkChoice; onHome: (p: Place | undefined) => void; onPark: (c: ParkChoice) => void; customParks?: boolean; id: string }) {
  const g = useGame();
  const [pick, setPick] = useState<"town" | "park" | null>(null);
  const [building, setBuilding] = useState(false);
  const inTown = park.kind === "custom" && !!home && park.name === parkForPlace(home).name;
  async function buildHere() {
    if (!home) return;
    setBuilding(true);
    const p = parkForPlace(home);
    await g.store.savePark(p);
    onPark({ kind: "custom", name: p.name, spec: p.spec, libId: p.id });
    setBuilding(false);
    g.toast(`${p.name} is built: a neutral field in ${placeLabel(home)}'s air. Shape it in the park builder any time.`);
  }
  // A club's town is where its park stands (D-128): a built park moves to the town;
  // a built park picked for a club with no town brings its town along.
  const setHome = (h: Place | undefined) => {
    onHome(h);
    if (h && park.kind === "custom") {
      // A park still named for its old town ("Denver Field") takes the new town's name.
      const auto = home && park.name === parkForPlace(home).name;
      const name = auto ? parkForPlace(h).name : park.name;
      onPark({ ...park, name, spec: { ...siteIn(park.spec, h), name } });
    }
  };
  async function setPark(c: ParkChoice) {
    if (c.kind !== "custom") { onPark(c); return; }
    if (home) { onPark({ ...c, spec: siteIn(c.spec, home) }); return; }
    const lib = c.libId ? (await g.store.parks()).find((x) => x.id === c.libId) : undefined;
    onPark(c);
    if (lib?.place) onHome(lib.place);
  }
  return (
    <div className="stack">
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 200px" }}>
          <span className="label" id={`${id}-town`}>Home town</span>
          {home ? <><b>{placeLabel(home)}</b>{home.kind === "custom" && <> <span className="tag">Your own</span></>}<div className="help" style={{ marginTop: 0 }}>{weatherLine(home)}</div></> : <span className="muted">None yet: any U.S. town, or one you make up.</span>}
        </div>
        <div className="row">
          <button className="btn small" aria-describedby={`${id}-town`} onClick={() => setPick("town")}>{home ? "Change town" : "Pick a town"}</button>
          {home && <button className="btn small" onClick={() => onHome(undefined)}>Clear</button>}
        </div>
      </div>
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 200px" }}><span className="label" id={`${id}-park`}>Home park</span><b>{parkName(park)}</b></div>
        <div className="row">
          <button className="btn small" aria-describedby={`${id}-park`} onClick={() => setPick("park")}>Change park</button>
          {home && customParks && !inTown && <button className="btn small go" disabled={building} onClick={buildHere}>Build a park in {home.name}</button>}
        </div>
      </div>
      {home && customParks && park.kind === "custom" && <p className="help" style={{ margin: 0 }}>{park.name} stands in {home.name}: it plays in the town's air and wind.</p>}
      {park.kind === "real" && <p className="help" style={{ margin: 0 }}>A real park plays the way it really did, from its own records{home ? `; ${home.name}'s weather doesn't change it` : ""}.</p>}
      {home && !customParks && <p className="help" style={{ margin: 0 }}>This league doesn't allow custom parks, so the town is your club's home on the scoreboard; its weather doesn't change games.</p>}
      {pick === "town" && <PlacePicker value={home} onPick={setHome} onClose={() => setPick(null)} />}
      {pick === "park" && <ParkPicker value={park} onPick={(c) => void setPark(c)} onClose={() => setPick(null)} />}
    </div>
  );
}
