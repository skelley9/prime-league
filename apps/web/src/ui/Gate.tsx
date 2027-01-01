/**
 * At the gate (D-131): a club's crowds and following. For fun only; the
 * screen says so, and nothing here reaches a game.
 */
import { useMemo } from "react";
import type { SeasonState } from "@prime/season";
import { clubGates, fervor, lastSeasonPct, marketDraw, marketWord, seasonGate } from "../game/gate.js";
import { personaFervor, personaOf } from "../game/identity.js";
import type { ClubSave, LeagueSave } from "../game/model.js";
import { placeLabel } from "../game/place.js";

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");

export function Gate({ save, st, club, rec }: { save: LeagueSave; st?: SeasonState; club: ClubSave; rec?: { w: number; l: number } }) {
  const last = useMemo(() => lastSeasonPct(save), [save]);
  const gates = useMemo(() => (st ? seasonGate(save, st.games, { lastPct: last }) : []), [save, st, last]);
  const recs = useMemo(() => new Map(st ? st.standings.map((s) => [s.club, { w: s.w, l: s.l }]) : []), [st]);
  const row = useMemo(() => clubGates(save, gates, last, recs).find((r) => r.club === club.id), [save, gates, last, recs, club.id]);
  const mine = gates.filter((g) => g.home === club.id);
  const fv = personaFervor(club.identity?.persona, fervor(rec?.w ?? 0, rec?.l ?? 0, last[club.id]));
  const persona = personaOf(club.identity?.persona);
  const pop = club.home?.pop;
  const W = 360, H = 70;
  const seats = row?.seats ?? 0;
  const bw = mine.length ? Math.max(2, Math.min(10, W / mine.length)) : 0;
  return (
    <section style={{ marginTop: 16 }}>
      <div className="groupname">At the gate</div>
      <dl className="lineitems onpaper">
        <div><dt>Market</dt><dd>{club.home ? `${marketWord(pop)}` : "No town"}</dd></div>
        {club.home && <div><dt>Town</dt><dd>{pop ? `${n0(pop)} people` : placeLabel(club.home)}</dd></div>}
        <div><dt>Fan fervor</dt><dd>{fv}</dd></div>
        {persona && <div><dt>Fan base</dt><dd>{persona.crowd}</dd></div>}
        <div><dt>Seats</dt><dd>{n0(seats || 0)}</dd></div>
        {row && row.games > 0 && <>
          <div><dt>Per game</dt><dd>{n0(row.avg)}</dd></div>
          <div><dt>Full</dt><dd>{Math.round(row.fill * 100)}%</dd></div>
          <div><dt>Sellouts</dt><dd>{row.sellouts}</dd></div>
          <div><dt>Season</dt><dd>{n0(row.total)}</dd></div>
          <div><dt>League rank</dt><dd>{row.rank} of {save.clubs.length}</dd></div>
        </>}
      </dl>
      {mine.length > 0 && (
        <figure className="strip">
          <svg viewBox={`0 0 ${mine.length * bw} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`Attendance at each home game; the line is the park's ${n0(seats)} seats`}>
            {mine.map((g, i) => {
              const h = (g.att / seats) * (H - 4);
              return <rect key={g.index} x={i * bw + 0.5} width={bw - 1} y={H - h} height={h} fill={g.sellout ? "var(--amber)" : "var(--above)"} />;
            })}
            <line x1={0} x2={mine.length * bw} y1={4} y2={4} stroke="currentColor" strokeOpacity={0.4} strokeDasharray="3 3" />
          </svg>
          <figcaption className="help">Each home game's crowd against the park's seats (the dashed line); amber is a sellout.</figcaption>
        </figure>
      )}
      <p className="help">
        For fun: crowds never change a game. They come from the town's size ({club.home ? `about ${n0(marketDraw(pop))} a game before anything else` : "pick a home town to set it"}), fan fervor (50 is a .500 club; winning this season and last raises it; the club's persona sets how loyal the crowd stays when it loses), the day of the week, the month, the visitors and a September race, up to the park's seats{club.park.kind === "custom" ? " (set them in the park builder)" : club.park.kind === "real" ? " (a real park gets a typical size for its era)" : ""}.
      </p>
    </section>
  );
}
