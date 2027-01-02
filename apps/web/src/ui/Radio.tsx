/**
 * The club's voice on the radio (D-210): a card on the club's page, and a step
 * of the club builder, where a manager can say what it's called, how it talks,
 * and what it shouts when a home run leaves the yard, with a few moments of an
 * evening on the air to hear it by.
 */
import { useMemo, useState } from "react";
import type { Card } from "@prime/draft";
import { nicknameOf } from "@prime/league";
import type { ParkSpec } from "@prime/parks";
import { CALL_MAX, sampleShow, voiceOf } from "../game/booth.js";
import { MANNERS, mannerOf } from "../game/boothwords.js";
import type { ClubIdentity, ClubSave, LeagueSave } from "../game/model.js";

/** A table set from about 1934, one half of it: the other is its mirror. */
const SET = [
  "......oooo", "....oobbbb", "...obbblll", "..obblcccc", "..oblccdcc", ".obblcdccd", ".oblccccdc", ".oblcdccdc", ".oblccdccc", ".oblcdccdc", ".oblccccdc", ".obblcdccd", ".obbblllll",
  ".obbbbbbbb", ".obboooooo", ".obboaaaaa", ".obboaaaaa", ".obboooooo", ".obbbbbbbb", ".obbkgbbbb", ".obbkkbbbb", ".obbbbbbbb", "oooooooooo", "onnnnnnnnn", "oooooooooo", ".oo.......",
];
const INK: Record<string, string> = { o: "#1d1812", b: "#8a4f24", l: "#b87a3d", c: "#d9b877", d: "#a9843f", a: "#f2b53a", k: "#2b2018", g: "#d9b877", n: "#6b3a19" };
export function RadioSet({ size = 88 }: { size?: number }) {
  return (
    <svg className="radioset" viewBox="0 0 20 26" width={size} height={size * 1.3} shapeRendering="crispEdges" aria-hidden="true">
      {SET.flatMap((half, y) => [...half, ...[...half].reverse()].map((c, x) => (INK[c] ? <rect key={`${x}.${y}`} x={x} y={y} width={1.02} height={1.02} fill={INK[c]} /> : null)))}
      <rect x={12} y={15} width={0.5} height={2} fill="#8f2415" />
    </svg>
  );
}

/** Who calls a club's games, on the club's page. */
export function RadioCard({ save, club, cards, onEdit }: { save: LeagueSave; club: ClubSave; cards: Card[]; onEdit?: () => void }) {
  const v = useMemo(() => voiceOf(save, club, cards), [save, club, cards]);
  return (
    <section style={{ marginTop: 16 }}>
      <div className="groupname">On the radio</div>
      <div className="radiocard">
        <RadioSet size={52} />
        <div><b>{v.name}</b><span>{mannerOf(v.manner)!.label}, paid for by {v.sponsor}</span><span>When a home run goes out: "{v.call}"</span></div>
        {onEdit && <button className="btn small" onClick={onEdit}>Change the voice</button>}
      </div>
    </section>
  );
}

export function RadioBooth({ save, club, spec, roster, cards, onChange }: { save: LeagueSave; club: ClubSave; spec: ParkSpec; roster: Card[]; cards: Card[]; onChange: (r: ClubIdentity["radio"]) => void }) {
  const own = club.identity?.radio, [take, setTake] = useState(0);
  const voice = useMemo(() => voiceOf(save, club, cards), [save, club, cards]);
  /** What the league made up, for whatever isn't the manager's own. */
  const made = useMemo(() => voiceOf(save, { ...club, identity: { ...club.identity, radio: own?.manner ? { manner: own.manner } : undefined } }, cards), [save, club, cards, own?.manner]);
  const set = (patch: NonNullable<ClubIdentity["radio"]>) => { const r = { ...own, ...patch }; for (const k of ["name", "manner", "call"] as const) if (!r[k]) delete r[k]; onChange(Object.keys(r).length ? r : undefined); };
  const rival = nicknameOf(save.clubs.find((c) => c.id !== club.id)?.name ?? "Visitors");
  const moments = useMemo(() => sampleShow(voice, club, spec, roster, rival, take), [voice, club, spec, roster, rival, take]);
  return (
    <section className="studio-pane grid2" style={{ alignItems: "start" }}>
      <div className="stack">
        <h2>On the radio</h2>
        <p className="help" style={{ margin: 0 }}>This voice calls your games when you watch them live, and friends hear it when they watch in your park. The league made one up for you. Keep it, or make it your own. It never changes a game.</p>
        <div><label className="label" htmlFor="rb-n">Name</label><input id="rb-n" type="text" value={own?.name ?? ""} maxLength={28} placeholder={made.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="stack" style={{ gap: 6 }}>
          <span className="label" id="rb-m">How it talks</span>
          <div className="personas manners" role="radiogroup" aria-labelledby="rb-m">
            {MANNERS.map((m) => <button key={m.id} role="radio" aria-checked={voice.manner === m.id} className="persona" onClick={() => set({ manner: m.id })}><b>{m.label}</b><small>"{m.quote}"</small></button>)}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="rb-c">Home run call</label>
          <input id="rb-c" type="text" value={own?.call ?? ""} maxLength={CALL_MAX} placeholder={made.call} onChange={(e) => set({ call: e.target.value })} />
          <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {mannerOf(voice.manner)!.calls.map((c) => <button key={c} className="chip" aria-pressed={voice.call === c} onClick={() => set({ call: c })}>{c}</button>)}
          </div>
          <p className="help">Shouted when your club hits one out. Write your own: a street, a shop, something your grandfather said.</p>
        </div>
      </div>
      <div className="board rb-board">
        <div className="rb-top"><RadioSet /><div><div className="lf-air"><span className="onair lit">On the air</span></div><h3>{voice.name}</h3><span>{nicknameOf(club.name)} Radio, paid for by {voice.sponsor}</span></div></div>
        <dl>{moments.map((m) => <div key={m.label}><dt className="px">{m.label}</dt><dd>{m.text}</dd></div>)}</dl>
        <button className="btn small" onClick={() => setTake((n) => n + 1)}>Another evening</button>
      </div>
    </section>
  );
}
