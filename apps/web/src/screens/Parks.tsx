/**
 * The park builder and your park library. Build as many parks as you like;
 * every one saves itself on this device (D-202) and can be any of your clubs'
 * home park in any league. The numbers come from the park model
 * (docs/PARK_BUILDER.md).
 */
import { useEffect, useState } from "react";
import { NEUTRAL, type ParkLimit } from "@prime/parks";
import { useGame } from "../App.js";
import { runs } from "../online/merge.js";
import { uid, updateClub } from "../game/league.js";
import { whose, type MyPark } from "../game/model.js";
import { Confirm } from "../ui/kit.js";
import { buildsPark } from "../game/parks.js";
import { DEFAULT_ORIENT, siteIn } from "../game/place.js";
import { useKeep } from "../ui/keep.js";
import { ParkEditor } from "../ui/ParkEditor.js";

const blank = (): MyPark => ({ id: uid(), name: "My Park", spec: { ...structuredClone(NEUTRAL), name: "My Park" }, orient: DEFAULT_ORIENT, created: Date.now(), updated: Date.now() });

export function Parks() {
  const g = useGame();
  const [lib, setLib] = useState<MyPark[]>([]);
  const [park, setPark] = useState<MyPark>(blank);
  // The park as it was last saved or opened: a new one is kept once something in it changes.
  const [kept, setKept] = useState<MyPark>(park);
  const dirty = park !== kept, inLib = lib.some((x) => x.id === park.id);
  const show = (p: MyPark) => { setPark(p); setKept(p); };
  const [limit, setLimit] = useState<ParkLimit>(g.league?.settings.parks.customParkLimit ?? "realRange");
  const [del, setDel] = useState<MyPark | null>(null);
  useEffect(() => {
    // The club builder hands over the club's park to edit (D-150).
    const want = sessionStorage.getItem("pl-park");
    sessionStorage.removeItem("pl-park");
    g.store.parks().then((l) => { setLib(l); const p = l.find((x) => x.id === want) ?? l[0]; if (p) show(p); });
  }, [g.store]);

  function save(): MyPark {
    const name = park.name.trim() || "My Park", p = { ...park, name, spec: { ...park.spec, name }, updated: Date.now() };
    void g.store.savePark(p);
    setKept(park);
    setLib((l) => (l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [p, ...l]));
    return p;
  }
  const keep = () => { if (dirty) save(); };
  useKeep(park, dirty, keep);
  // Clubs of this person's that may play in a park of their own: a real club keeps its real one, and some leagues deal the parks.
  const human = g.league && buildsPark(g.league.settings) ? g.league.clubs.map((c, i) => ({ c, i })).filter((x) => !x.c.real && runs(g.league!, x.c, g.account?.id)) : [];
  function useFor(i: number) {
    const p = dirty || !inLib ? save() : park;
    // A club's town is where its park stands (D-128): the park brings its town, or moves to the club's.
    const club = g.league!.clubs[i]!;
    const spec = !p.place && club.home ? siteIn(p.spec, club.home) : p.spec;
    g.commit(updateClub(g.league!, i, { park: { kind: "custom", name: p.name, spec, libId: p.id }, ...(p.place ? { home: p.place } : {}) }));
    g.toast(`${p.name} is now the ${whose(club.name)} home park${p.place ? `, in ${p.place.name}` : club.home ? `, in ${club.home.name}'s air` : ""}.`);
  }

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <h1>Park builder</h1>
        <div className="row">
          <span className="muted small" role="status">{dirty ? "Saving" : inLib ? "Saved" : "Kept once you change it"}</span>
          <button className="btn" onClick={() => { keep(); show(blank()); }}>New park</button>
          <button className="btn" onClick={() => { keep(); setPark({ ...park, id: uid(), name: `${park.name} II`, created: Date.now() }); }}>Duplicate</button>
        </div>
      </div>
      <p className="muted">Build as many parks as you like. They save as you go, on this device, and any of your clubs can call one home, in any league.</p>

      {lib.length > 0 && (
        <div className="row" style={{ marginTop: 6 }} role="list" aria-label="Your parks">
          {lib.map((p) => (
            <span key={p.id} role="listitem" className="row" style={{ gap: 0 }}>
              <button className="chip" aria-pressed={p.id === park.id} onClick={() => { keep(); show(p); }}>{p.name}</button>
              <button className="chip" aria-label={`Delete ${p.name}`} onClick={() => setDel(p)} style={{ borderLeft: 0 }}>✕</button>
            </span>
          ))}
        </div>
      )}

      <ParkEditor park={park} onChange={setPark} limit={limit} onLimit={setLimit}>
        {human.length > 0 && g.league?.phase === "build" && (
            <div className="card flat row">
              <span>Make it home for</span>
              {human.map(({ c, i }) => <button key={c.id} className="btn go small" onClick={() => useFor(i)}>{c.name}</button>)}
            </div>
          )}
      </ParkEditor>
      {del && <Confirm title={`Delete ${del.name}?`} body="Leagues where a club already plays there keep their copy. It just leaves your library." yes="Delete" danger onYes={() => { const rest = lib.filter((x) => x.id !== del.id); setLib(rest); if (park.id === del.id) show(rest[0] ?? blank()); setDel(null); void g.store.removePark(del.id); }} onNo={() => setDel(null)} />}
    </div>
  );
}
