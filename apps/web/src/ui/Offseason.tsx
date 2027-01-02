/**
 * The offseason desk (D-188): move a club to a new town, and plan and hold
 * an expansion draft. Shown on the League page between seasons.
 */
import { useState } from "react";
import { useGame } from "../App.js";
import type { Card } from "@prime/draft";
import type { LeagueSave, Place } from "../game/model.js";
import { EXPANSION_MAX, maxLoss, movedName, offseason, planExpansion, protectedOf, relocate, runExpansion, setProtected } from "../game/expand.js";
import { commissioner, runs } from "../online/merge.js";
import { yearTag } from "../game/rules.js";
import { PlacePicker } from "./PlacePicker.js";
import { drawn } from "./drawn.js";
import { Seg } from "./kit.js";

const money = (x: number) => `$${x.toFixed(1)}M`;

export function Offseason({ save }: { save: LeagueSave }) {
  const g = useGame();
  const pool = g.pool!;
  const me = g.account?.id;
  const boss = commissioner(save, me);
  const o = offseason(save);
  if (!o.ok) return null;
  return (
    <section className="card offseason" style={{ margin: "12px 0" }} aria-label="Offseason">
      <h2 style={{ fontSize: 24 }}>The offseason</h2>
      <p className="help">Between seasons clubs can move to a new town, and the league can grow. History stays with each club.</p>
      <Relocation save={save} boss={boss} me={me} />
      <Expansion save={save} boss={boss} me={me} pool={pool} />
      {(save.expansionLog?.length ?? 0) > 0 && <LastDraft save={save} />}
    </section>
  );
}

function Relocation({ save, boss, me }: { save: LeagueSave; boss: boolean; me: string | undefined }) {
  const g = useGame();
  // Your own clubs; the commissioner also moves CPU clubs. Real clubs stay put.
  const movable = save.clubs.filter((c) => !c.real && (runs(save, c, me) || (boss && !c.human)));
  const [id, setId] = useState(movable[0]?.id ?? "");
  const [picking, setPicking] = useState(false);
  const [to, setTo] = useState<Place | null>(null);
  const [rename, setRename] = useState(true);
  const club = save.clubs.find((c) => c.id === id);
  if (!movable.length || !club) return null;
  const name = to && rename ? movedName(club, to.name) : club.name;
  const go = async () => {
    if (!to) return;
    const r = relocate(save, club.id, to, name);
    if ("error" in r) { g.toast(r.error); return; }
    await g.commit(r);
    g.toast(`The ${name} are home in ${to.name}.`);
    setTo(null);
  };
  return (
    <div className="off-block">
      <h3>Move a club</h3>
      <div className="row">
        <select aria-label="Club to move" value={id} onChange={(e) => { setId(e.target.value); setTo(null); }} style={{ width: "auto", maxWidth: 280 }}>
          {movable.map((c) => <option key={c.id} value={c.id}>{c.name}{c.home ? ` (${c.home.name})` : ""}</option>)}
        </select>
        <button className="btn" onClick={() => setPicking(true)}>{to ? `To ${to.name}${to.state ? `, ${to.state}` : ""}` : "Pick the new town"}</button>
      </div>
      {to && (
        <>
          <label className="check"><input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} />Take the town's name: the {movedName(club, to.name)}</label>
          <p className="help">Game-time weather follows the town ({Math.round(to.temp)}°F, {to.windMph.toFixed(0)} mph prevailing wind{to.elev > 2500 ? `, ${Math.round(to.elev).toLocaleString("en-US")} ft up: the ball carries` : ""}). The park stays; change it in the club builder. Rivals by distance change with the map.</p>
          <button className="btn go" onClick={go}>Move the {club.name}</button>
        </>
      )}
      {picking && <PlacePicker value={club.home} title={`Where do the ${club.name} go?`} onPick={(p) => { setTo(p); setPicking(false); }} onClose={() => setPicking(false)} />}
    </div>
  );
}

function Expansion({ save, boss, me, pool }: { save: LeagueSave; boss: boolean; me: string | undefined; pool: NonNullable<ReturnType<typeof useGame>["pool"]> }) {
  const g = useGame();
  const plan = save.expansion;
  const room = EXPANSION_MAX - save.clubs.length;
  const [count, setCount] = useState(Math.min(2, room));
  const [picks, setPicks] = useState(12);
  const [protect, setProtect] = useState(15);
  const [busy, setBusy] = useState(false);
  if (room <= 0) return null;
  const commit = (r: LeagueSave | { error: string }, msg?: string) => { if ("error" in r) { g.toast(r.error); return; } void g.commit(r); if (msg) g.toast(msg); };
  if (!plan) {
    if (!boss) return null;
    return (
      <div className="off-block">
        <h3>Expansion</h3>
        <p className="help">Add new clubs with an expansion draft: every club protects its best players, and the new clubs take turns picking from the rest, a few from each club at most. CPU clubs fill their holes after; people fill theirs in the draft room.</p>
        <div className="row">
          <Seg label="New clubs" value={String(count)} onChange={(v) => setCount(Number(v))} options={[1, 2, 3, 4].filter((n) => n <= room).map((n) => ({ value: String(n), label: String(n) }))} />
          <Seg label="Each picks" value={String(picks)} onChange={(v) => setPicks(Number(v))} options={[6, 9, 12].map((n) => ({ value: String(n), label: String(n) }))} />
          <Seg label="Protected" value={String(protect)} onChange={(v) => setProtect(Number(v))} options={[12, 15, 18].map((n) => ({ value: String(n), label: String(n) }))} />
        </div>
        <p className="muted small">{save.clubs.length} clubs become {save.clubs.length + count}. Each club loses at most {Math.max(1, Math.ceil((count * picks) / save.clubs.length))}.</p>
        <button className="btn go" onClick={() => commit(planExpansion(save, count, picks, protect), "Expansion planned. Managers can set their protected lists.")}>Plan the expansion</button>
      </div>
    );
  }
  const mine = save.clubs.filter((c) => runs(save, c, me));
  const hold = async () => {
    setBusy(true);
    await drawn();
    try { commit(runExpansion(save, pool, g.data!.teams, g.data!.parks), "The expansion draft is done. See the picks below and the news."); }
    finally { setBusy(false); }
  };
  return (
    <div className="off-block">
      <h3>Expansion: {plan.count} new club{plan.count === 1 ? "" : "s"}</h3>
      <p className="help">Each new club picks {plan.picks} players, the priciest unprotected player who fits its roster and cap, in turn. Each club protects {plan.protect} and loses at most {maxLoss(save)}.{save.online ? " Online, each person's roster is theirs: the new clubs draft from CPU clubs only." : ""}</p>
      {!save.online && mine.map((c) => <ProtectList key={c.id} save={save} clubId={c.id} pool={pool} onSave={(s) => commit(s)} />)}
      {boss && (
        <div className="row">
          <button className="btn go" disabled={busy} onClick={hold}>{busy ? "Drafting…" : "Hold the expansion draft"}</button>
          <button className="btn" disabled={busy} onClick={() => commit(planExpansion(save, 0), "Expansion called off.")}>Call it off</button>
        </div>
      )}
    </div>
  );
}

function ProtectList({ save, clubId, pool, onSave }: { save: LeagueSave; clubId: string; pool: NonNullable<ReturnType<typeof useGame>["pool"]>; onSave: (s: LeagueSave) => void }) {
  const club = save.clubs.find((c) => c.id === clubId)!;
  const plan = save.expansion!;
  const prot = protectedOf(save, pool, club);
  const cards = Object.values(club.slots).map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).sort((a, b) => b.salary - a.salary);
  const toggle = (id: string) => {
    const next = prot.has(id) ? [...prot].filter((x) => x !== id) : [...prot, id];
    if (next.length > plan.protect) return;
    onSave(setProtected(save, clubId, next));
  };
  return (
    <details className="explain" open>
      <summary>{club.name}: {prot.size} of {plan.protect} protected · {cards.length - prot.size} exposed</summary>
      <ul className="plain protect-list">
        {cards.map((c) => (
          <li key={c.id}>
            <label className="check"><input type="checkbox" checked={prot.has(c.id)} disabled={!prot.has(c.id) && prot.size >= plan.protect} onChange={() => toggle(c.id)} />
              <span>{c.name} <span className="muted">{yearTag(c)} {c.pos}</span></span><b>{money(c.salary)}</b></label>
          </li>
        ))}
      </ul>
    </details>
  );
}

function LastDraft({ save }: { save: LeagueSave }) {
  const g = useGame();
  const log = save.expansionLog!.at(-1)!;
  const name = (id: string) => save.clubs.find((c) => c.id === id)?.name ?? id;
  return (
    <details className="explain">
      <summary>The expansion draft before season {log.season}: {log.picks.length} picks</summary>
      <ol className="small" style={{ paddingLeft: 18 }}>
        {log.picks.map((p, k) => <li key={k}>{save.clubs.find((c) => c.id === p.to)?.abbr ?? "?"}: {g.pool?.byId.get(p.card)?.name ?? p.card} from the {name(p.from)}</li>)}
      </ol>
    </details>
  );
}
