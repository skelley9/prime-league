/**
 * Where a club plays: its home town (any real U.S. town or a place of your
 * own) and its home park (neutral, any real park, or any park in your
 * library), with a one-tap park built in the town's own air.
 */
import { useState } from "react";
import { useGame } from "../App.js";
import type { ParkChoice, Place } from "../game/model.js";
import { parkForPlace, placeLabel, weatherLine } from "../game/place.js";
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
          {home && customParks && !inTown && <button className="btn small go" disabled={building} onClick={buildHere}>Play in {home.name}'s air</button>}
        </div>
      </div>
      {home && !customParks && <p className="help" style={{ margin: 0 }}>This league doesn't allow custom parks, so the town is your club's home on the scoreboard; its weather doesn't change games.</p>}
      {pick === "town" && <PlacePicker value={home} onPick={onHome} onClose={() => setPick(null)} />}
      {pick === "park" && <ParkPicker value={park} onPick={onPark} onClose={() => setPick(null)} />}
    </div>
  );
}
