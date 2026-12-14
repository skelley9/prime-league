/**
 * Moves (D-114): trades, offers waiting on you, releases and signings,
 * waivers, the injured list and the league's transaction log.
 */
import { useMemo, useState } from "react";
import { isPitcher, type Card } from "@prime/draft";
import { injuryWords, isInjured } from "@prime/season";
import { useGame } from "../App.js";
import { commissioner, myClubs, runs } from "../online/merge.js";
import type { ClubSave, LeagueSave, Tx } from "../game/model.js";
import {
  answer, claim, cpuView, deadlineDay, freeAgents, gameDay, movesThisWeek, object, onWaivers, propose, release, review, sameManager, sign,
  signingWindow, tradeProblem, tradeWindow, usesWaivers, withdraw, type TradeOffer,
} from "../game/moves.js";
import { clubCards, fits, legality, payroll, slotsFor } from "../game/rules.js";
import { books, deadFor, signingProblem } from "../game/money.js";
import { Hand, Pennant, Sheet, money } from "../ui/kit.js";
import { PlayerCard } from "../ui/PlayerCard.js";

type Trade = Extract<Tx, { kind: "trade" }>;
const short = (c: Card) => `${c.name} '${String(c.year).slice(2)}`;
const posOf = (c: Card) => (isPitcher(c) && c.pos === "P" ? "P" : c.pos);

export function Moves() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const uid = g.account?.id;
  const mine = myClubs(save, uid);
  const [ci, setCi] = useState(() => (mine.find((x) => x.i === save.active) ?? mine[0])?.i ?? 0);
  const me = save.clubs[ci]!;
  const myBooks = books(save.settings, me, clubCards(me, pool));
  const [card, setCard] = useState<Card | null>(null);
  const boss = commissioner(save, uid);
  const tw = tradeWindow(save), sw = signingWindow(save);
  const s = save.settings;
  const day = gameDay(save);
  const commit = (r: { save: LeagueSave } | { error: string }, ok: string) => {
    if ("error" in r) { g.toast(r.error); return; }
    void g.commit(r.save);
    g.toast(ok);
  };

  if (!mine.length) return (
    <div className="wrap section narrow"><h1>Moves</h1><p className="lead">You don't run a club in this league, so there are no moves to make. The transaction log is below.</p><Log save={save} /></div>
  );

  const trades = (save.tx ?? []).filter((x): x is Trade => x.kind === "trade");
  const toAnswer = trades.filter((t) => t.status === "offered" && t.to === me.id);
  const mineOut = trades.filter((t) => (t.status === "offered" || t.status === "review") && t.from === me.id);
  const underReview = trades.filter((t) => t.status === "review" && t.from !== me.id && t.to !== me.id);

  return (
    <div className="wrap section">
      <div className="spread">
        <div className="row">
          <Pennant color={me.color} abbr={me.abbr} logo={me.logo} />
          <div><h1 style={{ fontSize: "clamp(28px,5vw,44px)" }}>Moves</h1><div className="muted small">{me.name} · payroll {money(myBooks.payroll)} of {money(myBooks.cap)}{me.capAdj ? ` · cash in trades ${me.capAdj > 0 ? "+" : ""}${money(me.capAdj)}` : ""}{myBooks.dead ? ` · dead money ${money(myBooks.dead)}` : ""}{myBooks.tax > 0 ? ` · ${money(myBooks.tax)} luxury tax due next season` : ""}</div></div>
        </div>
        {mine.length > 1 && (
          <select aria-label="Your club" value={ci} onChange={(e) => setCi(Number(e.target.value))} style={{ width: "auto" }}>
            {mine.map((x) => <option key={x.c.id} value={x.i}>{x.c.name}</option>)}
          </select>
        )}
      </div>
      <div className="note" style={{ marginTop: 8 }}>
        {tw.why}{sw.open && s.moves.movesPerWeek > 0 ? ` Signings and releases: ${movesThisWeek(save, me.id)} of ${s.moves.movesPerWeek} this week.` : ""}
        {s.moves.trades && s.moves.tradeReview !== "none" && save.online ? ` Trades are reviewed by ${s.moves.tradeReview === "vote" ? "a league vote (a third of the other managers can stop one)" : "the commissioner"}.` : ""}
      </div>

      {(toAnswer.length > 0 || mineOut.length > 0 || underReview.length > 0) && (
        <section className="stack" style={{ marginTop: 16 }}>
          <div className="groupname">Waiting on someone</div>
          {toAnswer.map((t) => (
            <TradeCard key={t.id} save={save} t={t} title={`Offer from the ${club(save, t.from).name}`}>
              <button className="btn go" onClick={() => commit(answer(save, pool, t.id, true), "Accepted.")}>Accept</button>
              <button className="btn" onClick={() => commit(answer(save, pool, t.id, false), "Declined.")}>Decline</button>
            </TradeCard>
          ))}
          {mineOut.map((t) => (
            <TradeCard key={t.id} save={save} t={t} title={t.status === "offered" ? `Your offer to the ${club(save, t.to).name}` : "Your trade, under review"}>
              <button className="btn" onClick={() => { void g.commit(withdraw(save, t.id)); g.toast("Withdrawn."); }}>Withdraw</button>
            </TradeCard>
          ))}
          {underReview.map((t) => (
            <TradeCard key={t.id} save={save} t={t} title={`Under review: ${club(save, t.from).name} and ${club(save, t.to).name}`}>
              {boss && s.moves.tradeReview === "commissioner" && <><button className="btn go" onClick={() => { void g.commit(review(save, pool, t.id, true)); g.toast("Approved."); }}>Approve</button><button className="btn" onClick={() => { void g.commit(review(save, pool, t.id, false)); g.toast("Vetoed."); }}>Veto</button></>}
              {s.moves.tradeReview === "vote" && !t.objections.includes(me.id) && <button className="btn" onClick={() => { void g.commit(object(save, t.id, me.id)); g.toast("Your objection is in."); }}>Object</button>}
              {s.moves.tradeReview === "vote" && t.objections.includes(me.id) && <span className="muted small">You objected.</span>}
            </TradeCard>
          ))}
        </section>
      )}

      {tw.open && <TradeBuilder save={save} me={me} onCard={setCard} onDone={(r, msg) => commit(r, msg)} />}
      {sw.open && <Signings save={save} me={me} onCard={setCard} onDone={(r, msg) => commit(r, msg)} />}
      <Injured save={save} me={me} />
      <section style={{ marginTop: 20 }}>
        <div className="groupname">Transactions</div>
        <Log save={save} />
      </section>
      {card && <Sheet title={`${card.name} · ${card.year}`} onClose={() => setCard(null)}><PlayerCard card={card} settings={s} teams={g.data!.teams} pool={pool} /></Sheet>}
      <p className="help" style={{ marginTop: 16 }}>Deadline: game day {deadlineDay(save) + 1}. Today is game day {day + 1}. A traded player's playing time and rest go with him; his stats stay with the club he earned them for.</p>
    </div>
  );
}

const club = (save: LeagueSave, id: string) => save.clubs.find((c) => c.id === id)!;

function TradeCard({ save, t, title, children }: { save: LeagueSave; t: Trade; title: string; children: React.ReactNode }) {
  const g = useGame();
  const pool = g.pool!;
  const list = (ids: string[]) => ids.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map(short).join(", ") || "nothing";
  const A = club(save, t.from), B = club(save, t.to);
  return (
    <div className="card stack">
      <b>{title}</b>
      <div className="trade2">
        <div><span className="px">{A.abbr} send</span><div>{list(t.give)}{t.cash > 0 ? ` + ${money(t.cash)}` : ""}</div></div>
        <div><span className="px">{B.abbr} send</span><div>{list(t.get)}{t.cash < 0 ? ` + ${money(-t.cash)}` : ""}</div></div>
      </div>
      {t.note && <div className="muted small">{t.note}</div>}
      <div className="row">{children}</div>
    </div>
  );
}

function TradeBuilder({ save, me, onCard, onDone }: { save: LeagueSave; me: ClubSave; onCard: (c: Card) => void; onDone: (r: { save: LeagueSave } | { error: string }, msg: string) => void }) {
  const g = useGame();
  const pool = g.pool!;
  const s = save.settings;
  const others = save.clubs.filter((c) => c.id !== me.id && (s.moves.selfTrades || !sameManager(save, me, c)));
  const [to, setTo] = useState(others[0]?.id ?? "");
  const [give, setGive] = useState<string[]>([]);
  const [get, setGet] = useState<string[]>([]);
  const [cash, setCash] = useState(0);
  const them = save.clubs.find((c) => c.id === to);
  const offer: TradeOffer = { from: me.id, to, give, get, cash };
  const problem = them && (give.length || get.length) ? tradeProblem(save, pool, offer) : null;
  const view = them && !them.human ? cpuView(save, pool, offer) : null;
  const toggle = (list: string[], set: (x: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const after = (c: ClubSave, out: string[], inn: string[], dc: number) => books(s, c, clubCards(c, pool)).payroll - out.reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0) + inn.reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0) + dc;
  if (!others.length) return null;
  return (
    <section className="card stack" style={{ marginTop: 16 }}>
      <div className="spread"><div className="groupname" style={{ margin: 0 }}>Make a trade</div>
        <select aria-label="Trade with" value={to} onChange={(e) => { setTo(e.target.value); setGet([]); }} style={{ width: "auto", maxWidth: 280 }}>
          {others.map((c) => <option key={c.id} value={c.id}>{c.human ? "★ " : ""}{c.name}{c.human ? "" : " (CPU)"}</option>)}
        </select>
      </div>
      <p className="help" style={{ margin: 0 }}>Tick the players each side sends. {them && !them.human ? "CPU clubs answer at once: they take a deal when they get more value back, by the sim's price." : "Your friend answers from their Moves page."} Both clubs must stay legal: under the cap{s.economy.capType === "soft" ? " (or, over it, taking on no salary)" : ""}{s.economy.floor > 0 ? " and over the floor" : ""}, every spot fillable, the real playing-time minimums met.</p>
      <div className="trade2">
        <Roster title={`${me.abbr} send`} club={me} picked={give} onPick={(id) => toggle(give, setGive, id)} onCard={onCard} />
        {them && <Roster title={`${them.abbr} send`} club={them} picked={get} onPick={(id) => toggle(get, setGet, id)} onCard={onCard} />}
      </div>
      {s.economy.cashInTrades && (
        <label className="field"><span>Cash ($M): positive you send, negative you ask for. Cash moves cap room this season.</span>
          <input type="number" step={0.5} min={-s.economy.cap * 0.1} max={s.economy.cap * 0.1} value={cash} onChange={(e) => setCash(Number(e.target.value) || 0)} style={{ maxWidth: 140 }} />
        </label>
      )}
      {them && (give.length > 0 || get.length > 0) && (
        <div className="muted small">
          Payroll after: {me.abbr} {money(after(me, give, get, cash))} · {them.abbr} {money(after(them, get, give, -cash))} (caps {money(books(s, me, clubCards(me, pool)).cap)} · {money(books(s, them, clubCards(them, pool)).cap)}).
          {view && (view.gets + 1e-9 >= view.wants ? ` The ${them.name} would take it.` : ` The ${them.name} want about ${money(view.wants - view.gets)} more in value.`)}
        </div>
      )}
      {problem && <div className="note warn" role="status">{problem}</div>}
      <div className="row">
        <button className="btn go" disabled={!them || (!give.length && !get.length) || !!problem} onClick={() => {
          const r = propose(save, pool, offer);
          if ("error" in r) { onDone(r, ""); return; }
          const st = r.tx.status;
          onDone({ save: r.save }, st === "accepted" ? "Done! The trade went through." : st === "declined" ? r.tx.note ?? "Declined." : st === "review" ? "Agreed. Now it goes to review." : "Offer sent.");
          if (st !== "declined") { setGive([]); setGet([]); setCash(0); }
        }}>{them && !them.human ? "Offer it" : "Send the offer"}</button>
      </div>
    </section>
  );
}

function Roster({ title, club: c, picked, onPick, onCard }: { title: string; club: ClubSave; picked: string[]; onPick: (id: string) => void; onCard: (c: Card) => void }) {
  const g = useGame();
  const pool = g.pool!;
  const save = g.league!;
  const cards = clubCards(c, pool).sort((a, b) => Number(isPitcher(a) && a.pos === "P") - Number(isPitcher(b) && b.pos === "P") || b.salary - a.salary);
  return (
    <div>
      <span className="px">{title}</span>
      <div className="scroll" style={{ maxHeight: 340 }}>
        <table className="t">
          <tbody>
            {cards.map((k) => {
              const hurt = save.season && isInjured(save.season, `${k.id}@${c.id}`, gameDay(save));
              return (
                <tr key={k.id} className={picked.includes(k.id) ? "me" : ""}>
                  <td><input type="checkbox" aria-label={`Trade ${k.name}`} checked={picked.includes(k.id)} onChange={() => onPick(k.id)} style={{ width: 22, height: 22 }} /></td>
                  <td className="l">{posOf(k)}</td>
                  <td className="name"><button style={{ all: "unset", cursor: "pointer" }} onClick={() => onCard(k)}><Hand est={k.handEst} bats={k.bats} throws={k.throws} role={posOf(k) === "P" ? "pit" : "bat"} />{short(k)}</button>{hurt ? <span className="tag" style={{ marginLeft: 6, color: "var(--seam)" }}>IL</span> : null}</td>
                  <td>{money(k.salary)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Signings({ save, me, onCard, onDone }: { save: LeagueSave; me: ClubSave; onCard: (c: Card) => void; onDone: (r: { save: LeagueSave } | { error: string }, msg: string) => void }) {
  const g = useGame();
  const pool = g.pool!;
  const s = save.settings;
  const spots = slotsFor(s, me);
  const open = spots.filter((x) => !me.slots[x.id]);
  const [slot, setSlot] = useState<string>(open[0]?.id ?? "");
  const [q, setQ] = useState("");
  const [drop, setDrop] = useState("");
  const bk = books(s, me, clubCards(me, pool));
  const room = bk.room;
  const dead = (c: Card) => deadFor(save, me.id, c.salary);
  const sl = spots.find((x) => x.id === slot && !me.slots[x.id]) ?? open[0];
  const fa = useMemo(() => (sl ? freeAgents(save, pool, me.id) : []), [save, pool, me.id, sl]);
  const list = useMemo(() => {
    if (!sl) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return fa.filter((c) => fits(c, sl) && !signingProblem(s, bk, c) && words.every((w) => `${c.name} ${c.year} ${c.team ?? ""}`.toLowerCase().includes(w)))
      .sort((a, b) => b.salary - a.salary).slice(0, 40);
  }, [fa, sl, q, bk, s]);
  const wire = onWaivers(save);
  const roster = clubCards(me, pool);
  return (
    <section className="card stack" style={{ marginTop: 16 }}>
      <div className="groupname" style={{ margin: 0 }}>Release and sign</div>
      <p className="help" style={{ margin: 0 }}>Release a player to open his spot{s.economy.deadMoney === "full" ? ": his whole salary stays on your cap this season as dead money" : s.economy.deadMoney === "prorated" ? ": his salary for the games left stays on your cap as dead money" : " and take his salary off the books"}{usesWaivers(save) ? "; he goes on waivers for two game days, where the club with the worst record that claims him gets him" : ""}. Then sign any free agent who fits the spot and your cap room ({money(Math.max(0, room))}){s.economy.capType === "soft" ? "; over the cap, only minimum-salary players" : ""}. A spot left open is filled by the CPU's pick before the next game.</p>
      <div className="row">
        <select aria-label="Release" value={drop} onChange={(e) => setDrop(e.target.value)} style={{ width: "auto", maxWidth: 320 }}>
          <option value="">Release a player…</option>
          {roster.map((c) => <option key={c.id} value={c.id}>{posOf(c)} · {short(c)} · {money(c.salary)}{dead(c) > 0 ? ` (${money(dead(c))} dead)` : ""}</option>)}
        </select>
        <button className="btn" disabled={!drop} onClick={() => { onDone(release(save, pool, me.id, drop), "Released."); setDrop(""); }}>Release</button>
      </div>
      {open.length > 0 && sl ? (
        <>
          <div className="row">
            <select aria-label="Open spot" value={sl.id} onChange={(e) => setSlot(e.target.value)} style={{ width: "auto" }}>
              {open.map((x) => <option key={x.id} value={x.id}>Open: {x.label}</option>)}
            </select>
            <input aria-label="Search free agents" placeholder="Search: name, year, team" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
          </div>
          <div className="scroll" style={{ maxHeight: 380 }}>
            <table className="t">
              <thead><tr><th className="l">Player</th><th>Pos</th><th>Salary</th><th /></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id}>
                    <td className="name"><button style={{ all: "unset", cursor: "pointer" }} onClick={() => onCard(c)}><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={posOf(c) === "P" ? "pit" : "bat"} />{short(c)}</button></td>
                    <td>{posOf(c)}</td><td>{money(c.salary)}</td>
                    <td><button className="btn small go" onClick={() => onDone(sign(save, pool, me.id, c.id, sl.id), `Signed ${c.name}.`)}>Sign</button></td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={4} className="muted">Nobody fits that spot and your cap room{q ? " with that search" : ""}.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      ) : <p className="muted" style={{ margin: 0 }}>Every spot is filled. Release someone to open one.</p>}
      {wire.length > 0 && (
        <>
          <div className="groupname">On waivers</div>
          <table className="t"><tbody>
            {wire.map((w) => {
              const c = pool.byId.get(w.card);
              if (!c) return null;
              const spot = open.find((x) => fits(c, x));
              const claimed = (save.tx ?? []).some((x) => x.kind === "claim" && x.card === w.card && x.club === me.id && !x.status);
              return (
                <tr key={w.card}>
                  <td className="name">{short(c)}</td><td>{posOf(c)}</td><td>{money(c.salary)}</td><td className="muted small">from the {club(save, w.from).abbr}, clears day {w.until + 1}</td>
                  <td>{w.from === me.id ? null : claimed ? <span className="muted small">Claimed</span> : <button className="btn small" disabled={!spot} title={spot ? "" : "Open a spot he can play first"} onClick={() => onDone(claim(save, pool, me.id, w.card, spot!.id), "Claim in. Worst record wins when he clears.")}>Claim</button>}</td>
                </tr>
              );
            })}
          </tbody></table>
        </>
      )}
    </section>
  );
}

function Injured({ save, me }: { save: LeagueSave; me: ClubSave }) {
  const g = useGame();
  const pool = g.pool!;
  const st = save.phase === "post" ? save.post?.state : save.season;
  if (!st || !save.settings.rules.injuries) return null;
  const day = save.phase === "post" ? (st.games.at(-1)?.day ?? 0) + 1 : gameDay(save);
  const last = save.season?.schedule.at(-1)?.day;
  const now = Object.entries(st.injured ?? {}).filter(([, x]) => x.until > day);
  const mineNow = now.filter(([id]) => id.endsWith(`@${me.id}`));
  const name = (id: string) => { const c = pool.byId.get(id.split("@")[0]!); return c ? short(c) : id; };
  return (
    <section style={{ marginTop: 20 }}>
      <div className="groupname">Injured list</div>
      {!now.length ? <p className="muted">Everyone is healthy.</p> : (
        <div className="scroll"><table className="t">
          <thead><tr><th className="l">Player</th><th className="l">Club</th><th className="l">Injury</th><th className="l">Status</th></tr></thead>
          <tbody>
            {[...mineNow, ...now.filter((x) => !mineNow.includes(x))].map(([id, x]) => (
              <tr key={id} className={id.endsWith(`@${me.id}`) ? "me" : ""}>
                <td className="name">{name(id)}</td><td className="l">{club(save, id.split("@")[1]!)?.abbr}</td><td className="l">{x.what}</td><td className="l">{injuryWords(x, last)} (back day {x.until + 1})</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="help">The manager plays around injured players: a bench player starts, a reliever takes the turn in the rotation.</p>
    </section>
  );
}

const STATUS: Record<string, string> = { offered: "offered", review: "under review", accepted: "done", declined: "declined", withdrawn: "withdrawn", vetoed: "vetoed", failed: "didn't go through", won: "won", lost: "lost" };

function Log({ save }: { save: LeagueSave }) {
  const g = useGame();
  const pool = g.pool;
  const name = (id: string) => { const c = pool?.byId.get(id); return c ? short(c) : id; };
  const tx = [...(save.tx ?? [])].reverse();
  if (!tx.length) return <p className="muted">No moves yet this season.</p>;
  return (
    <div className="scroll"><table className="t">
      <thead><tr><th>Day</th><th className="l">Move</th><th className="l">Status</th></tr></thead>
      <tbody>
        {tx.slice(0, 120).map((t) => {
          let text: string, status: string;
          if (t.kind === "trade") {
            text = `${club(save, t.from).abbr} send ${t.give.map(name).join(", ") || "nothing"}${t.cash > 0 ? ` + ${money(t.cash)}` : ""} to ${club(save, t.to).abbr} for ${t.get.map(name).join(", ") || "nothing"}${t.cash < 0 ? ` + ${money(-t.cash)}` : ""}`;
            status = STATUS[t.status] ?? t.status;
          } else {
            text = `${club(save, t.club).abbr} ${t.kind === "release" ? "release" : t.kind === "sign" ? "sign" : "claim"} ${name(t.card)}`;
            status = "status" in t && t.status ? STATUS[t.status]! : (save.done ?? []).includes(t.id) ? "done" : "pending";
          }
          return <tr key={t.id}><td>{t.day}</td><td className="l">{text}{t.note ? <div className="muted small">{t.note}</div> : null}</td><td className="l">{status}</td></tr>;
        })}
      </tbody>
    </table></div>
  );
}

export { legality, runs };
