/**
 * The dynasty offseason in the draft room (D-163): the rookie draft board and
 * a club's reserve. Prospects have no real stat line, so they show grades at
 * every scouting level: now (what he'd be worth today) and potential (the
 * league's scouting report on his peak).
 */
import { useState } from "react";
import { eligible, overallOf, type Card, type Pool } from "@prime/draft";
import { useGame } from "../App.js";
import { callUp, draftView, pickRookie, potentialOf, releaseReserve, reserveSize, runCpuPicks, scoutPick } from "../game/dynasty.js";
import { commissioner } from "../online/merge.js";
import type { LeagueSave } from "../game/model.js";
import { slotsFor } from "../game/rules.js";
import { callUpMoment } from "../game/rookies.js";
import { CallUpCard } from "./CallUp.js";

const ROLE = (c: Card) => (c.pit ? (c.pit.startOuts ? "SP" : "RP") : c.pos);
const KEYS: Record<string, [string, string][]> = {
  bat: [["contact", "Con"], ["power", "Pow"], ["eye", "Eye"], ["speed", "Spd"]],
  pit: [["stuff", "Stf"], ["control", "Ctl"], ["hr_avoid", "HR"], ["stamina", "Sta"]],
};

function Grades({ c }: { c: Card }) {
  const side = c.pit ? "pit" : "bat";
  const r = (c[side]?.ratings ?? {}) as Record<string, number | undefined>;
  return <span className="mono small">{KEYS[side]!.map(([k, l]) => `${l} ${r[k] ?? "–"}`).join(" · ")}</span>;
}

/** One prospect or reserve row: who, where, age, now and potential. */
function Row({ c, save, children }: { c: Card; save: LeagueSave; children?: React.ReactNode }) {
  const pot = potentialOf(save, c.id);
  const comp = save.settings.draft.scouting === "full" ? save.dyn?.comps?.[c.person] : undefined;
  return (
    <li className="dyn-row">
      <div>
        <b>{c.name}</b> <span className="muted small">{ROLE(c)} · {c.age} · {c.bats}/{c.throws}</span>
        <div><Grades c={c} /></div>
        {comp && <div className="help" style={{ margin: 0 }}>Built on {comp}</div>}
      </div>
      <div className="dyn-grades" aria-label={`Now ${overallOf(c.war)}, potential ${pot ?? "unknown"}`}>
        <span><small>Now</small>{overallOf(c.war)}</span>
        <span className="pot"><small>Pot</small>{pot ?? "–"}</span>
      </div>
      {children && <div className="row" style={{ gap: 6 }}>{children}</div>}
    </li>
  );
}

/** The rookie draft: who's on the clock, the board, and the picks so far. */
export function RookieDraft({ save, pool, mine }: { save: LeagueSave; pool: Pool; mine: number }) {
  const g = useGame();
  const [err, setErr] = useState<string | null>(null);
  const v = draftView(save);
  const dr = save.dyn?.draft;
  if (!v || !dr) return null;
  const done = v.at === null;
  const onClock = v.club !== null && v.club >= 0 ? save.clubs[v.club] : undefined;
  const myTurn = !done && v.club === mine;
  const myPicks = dr.order.map((id, k) => ({ id, k })).filter((x) => x.id === save.clubs[mine]?.id && x.k >= dr.picks.length);
  const board = v.available.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c)
    .sort((a, b) => (potentialOf(save, b.id) ?? 0) - (potentialOf(save, a.id) ?? 0));
  const act = (f: () => LeagueSave) => {
    try { setErr(null); const next = runCpuPicks(f(), pool); g.commit(next); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  // The scouts can take over (D-191): for the rest of my own picks, and, for the commissioner, one pick of a friend who is away.
  const auto = !!save.clubs[mine]?.autoPick;
  const setAuto = (on: boolean) => act(() => ({ ...save, updated: Date.now(), clubs: save.clubs.map((c, i) => (i === mine ? { ...c, autoPick: on || undefined } : c)) }));
  const away = !done && !myTurn && !!onClock?.human && commissioner(save, g.account?.id);
  const recent = dr.picks.map((id, k) => ({ id, k, club: save.clubs.find((c) => c.id === dr.order[k]) })).slice(-6).reverse();
  return (
    <section id="rookies" className="card" style={{ marginTop: 12, scrollMarginTop: 72 }} aria-label="Rookie draft">
      <div className="spread">
        <h2 style={{ fontSize: 24 }}>Rookie draft · season {dr.season}</h2>
        <span className="tag">{done ? "Done" : `Pick ${v.at! + 1} of ${dr.order.length} · round ${v.round(v.at!)}`}</span>
      </div>
      <p className="help">Made-up prospects, worst record first. Each goes to the drafting club's reserve ({reserveSize(save.settings)} spots), outside the cap, to grow until you call him up. <b>Now</b> is what he'd be worth today on the 20-80 scale; <b>Pot</b> is the scouts' read on his peak, and scouts miss by about half a win either way.</p>
      {!done && <div className={`note ${myTurn ? "ok" : ""}`}>{myTurn ? "You're on the clock." : `${onClock?.name ?? "A club"} is on the clock.`}{myPicks.length > 0 && !myTurn ? ` Your next pick: #${myPicks[0]!.k + 1}.` : ""}</div>}
      {err && <div className="note err" role="alert">{err}</div>}
      {myTurn && (
        <div className="row" style={{ margin: "8px 0" }}>
          <button className="btn" onClick={() => act(() => scoutPick(save, pool))}>Let my scout pick</button>
          <button className="btn" onClick={() => setAuto(true)}>Scout makes all my picks</button>
          <button className="btn small" onClick={() => act(() => pickRookie(save, mine, null))}>Pass</button>
        </div>
      )}
      {!myTurn && myPicks.length > 0 && (auto
        ? <div className="row" style={{ margin: "8px 0" }}><span>Your scout makes your picks this year.</span><button className="btn small" onClick={() => setAuto(false)}>I'll pick myself</button></div>
        : <div className="row" style={{ margin: "8px 0" }}><button className="btn small" onClick={() => setAuto(true)}>Can't stay? Let my scout make my picks</button></div>)}
      {away && <div className="row" style={{ margin: "8px 0" }}><span className="muted">Is {onClock!.manager} away?</span><button className="btn small" onClick={() => act(() => scoutPick(save, pool))}>Let their scout make this pick</button></div>}
      {!done && (
        <ol className="dyn-list" style={{ maxHeight: 420, overflow: "auto" }}>
          {board.slice(0, 40).map((c) => (
            <Row key={c.id} c={c} save={save}>
              {myTurn && <button className="btn small go" onClick={() => act(() => pickRookie(save, mine, c.id))}>Draft</button>}
            </Row>
          ))}
        </ol>
      )}
      {recent.length > 0 && (
        <details className="explain" open={done}>
          <summary>{done ? "Every pick" : "Latest picks"}</summary>
          <ol className="small" style={{ paddingLeft: 18 }}>
            {(done ? dr.picks.map((id, k) => ({ id, k, club: save.clubs.find((c) => c.id === dr.order[k]) })) : recent).map((p) => {
              const c = p.id ? pool.byId.get(p.id) : undefined;
              return <li key={p.k} value={p.k + 1}>{p.club?.abbr ?? "?"}: {c ? `${c.name}, ${ROLE(c)}, ${c.age} (pot ${potentialOf(save, c.id) ?? "–"})` : "pass"}</li>;
            })}
          </ol>
        </details>
      )}
    </section>
  );
}

/** A club's reserve: prospects and sent-down players, with call-up and release. */
export function Reserve({ save, pool, idx, canEdit }: { save: LeagueSave; pool: Pool; idx: number; canEdit: boolean }) {
  const g = useGame();
  const club = save.clubs[idx]!;
  const farm = (club.farm ?? []).map((id) => pool.byId.get(id)).filter((c): c is Card => !!c);
  const slots = slotsFor(save.settings, club);
  const [to, setTo] = useState<Record<string, string>>({});
  const [called, setCalled] = useState<Card | null>(null);
  const up = (c: Card, slot: string) => {
    const m = callUpMoment(save, pool, idx, c.id);
    const next = callUp(save, idx, c.id, slot);
    g.commit(m ? { ...next, moments: [...(next.moments ?? []), m], news: [{ day: m.day, kind: "milestone", clubs: [club.id], text: m.text }, ...next.news] } : next);
    setCalled(c);
  };
  return (
    <section className="card flat" style={{ marginTop: 12 }} aria-label="Reserve">
      {called && <CallUpCard save={save} card={called} club={club.id} onClose={() => setCalled(null)} />}
      <div className="spread"><b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Reserve</b><span className="tag">{farm.length}/{reserveSize(save.settings)}</span></div>
      <p className="help" style={{ margin: "4px 0 8px" }}>Outside the cap and the active roster. Reserves grow a year every offseason; call one up when he's ready (whoever he replaces goes down if there's room, or is let go).</p>
      {!farm.length ? <p className="muted small">Empty. The rookie draft fills it each offseason.</p> : (
        <ol className="dyn-list">
          {farm.map((c) => {
            const spots = slots.filter((sl) => eligible(c, sl.pos));
            const pick = to[c.id] ?? spots.find((sl) => !club.slots[sl.id])?.id ?? spots[0]?.id ?? "";
            return (
              <Row key={c.id} c={c} save={save}>
                {canEdit && spots.length > 0 && <>
                  <select aria-label={`Call ${c.name} up to`} value={pick} onChange={(e) => setTo({ ...to, [c.id]: e.target.value })} style={{ flex: "1 1 120px", width: "auto", minWidth: 0 }}>
                    {spots.map((sl) => { const at = pool.byId.get(club.slots[sl.id] ?? ""); return <option key={sl.id} value={sl.id}>{sl.label}{at ? ` (for ${at.name})` : " (open)"}</option>; })}
                  </select>
                  <button className="btn small go" onClick={() => up(c, pick)}>Call up</button>
                </>}
                {canEdit && <button className="btn small warn" onClick={() => { g.commit(releaseReserve(save, idx, c.id)); g.toast(`${c.name} is released.`); }}>Release</button>}
              </Row>
            );
          })}
        </ol>
      )}
    </section>
  );
}
