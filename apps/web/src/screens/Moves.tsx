/**
 * Moves (D-114): trades, offers waiting on you, releases and signings,
 * waivers, the injured list and the league's transaction log.
 */
import { Fragment, useMemo, useState } from "react";
import { isPitcher, isStarter, type Card } from "@prime/draft";
import { scoutSees } from "@prime/league";
import { injuryWords, isInjured, table } from "@prime/season";
import { useGame } from "../App.js";
import { commissioner, homeClub, myClubs } from "../online/merge.js";
import type { ClubSave, LeagueSave, Tx } from "../game/model.js";
import {
  addDrop, answer, claim, cpuView, deadlineDay, evenCash, freeAgents, gameDay, movesThisWeek, object, onWaivers, propose, release, review, sameManager, sign,
  signingWindow, suggestDeal, tradeProblem, tradeWindow, usesWaivers, withdraw, type TradeOffer,
} from "../game/moves.js";
import { clubCards, fits, slotsFor, cardLabel, yearLong } from "../game/rules.js";
import { books, deadFor, econ, signingProblem } from "../game/money.js";
import { Confirm, Hand, Pennant, Sheet, money } from "../ui/kit.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { analyze, playerWar } from "../game/analytics.js";
import { RatingChips } from "../ui/Ratings.js";

type Trade = Extract<Tx, { kind: "trade" }>;
const short = (c: Card) => `${cardLabel(c)}`;
const posOf = (c: Card) => (isPitcher(c) && c.pos === "P" ? "P" : c.pos);

export function Moves() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const uid = g.account?.id;
  const mine = myClubs(save, uid);
  const [ci, setCi] = useState(() => homeClub(save, uid));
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
  // Agreed and under review: mine too, since the commissioner's own trades also wait for the commissioner (D-191).
  const underReview = trades.filter((t) => t.status === "review" && t.from !== me.id);
  const [yes, setYes] = useState<Trade | null>(null);
  /** The commissioner's say on a trade under review, their own trades included. */
  const rule = (t: Trade) => boss && s.moves.tradeReview === "commissioner" && <>
    <button className="btn go" onClick={() => {
      const next = review(save, pool, t.id, true), now = (next.tx ?? []).find((x): x is Trade => x.kind === "trade" && x.id === t.id);
      void g.commit(next); g.toast(now?.status === "failed" ? now.note ?? "That trade can't be made any more." : "Approved: the trade went through.");
    }}>Approve</button>
    <button className="btn" onClick={() => { void g.commit(review(save, pool, t.id, false)); g.toast("Vetoed."); }}>Veto</button>
  </>;
  const say = (t: Trade, ok: boolean) => {
    const r = answer(save, pool, t.id, ok);
    if ("error" in r) { g.toast(r.error); return; }
    void g.commit(r.save);
    const now = trades.length ? (r.save.tx ?? []).find((x): x is Trade => x.kind === "trade" && x.id === t.id) : undefined;
    g.toast(!ok ? "You said no." : now?.status === "accepted" ? "Done! The trade went through." : now?.status === "review" ? "You said yes. Now it's under review." : now?.note ?? "That trade can't be made any more.");
  };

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
              <button className="btn go" onClick={() => setYes(t)}>Accept</button>
              <button className="btn" onClick={() => say(t, false)}>No thanks</button>
            </TradeCard>
          ))}
          {mineOut.map((t) => (
            <TradeCard key={t.id} save={save} t={t} title={t.status === "offered" ? `Your offer to the ${club(save, t.to).name}` : "Your trade, under review"}>
              {t.status === "review" && rule(t)}
              <button className="btn" onClick={() => { void g.commit(withdraw(save, t.id)); g.toast("Withdrawn."); }}>{t.status === "review" ? "Call it off" : "Take it back"}</button>
            </TradeCard>
          ))}
          {underReview.map((t) => (
            <TradeCard key={t.id} save={save} t={t} title={t.to === me.id ? `Your trade with the ${club(save, t.from).name}, under review` : `Under review: ${club(save, t.from).name} and ${club(save, t.to).name}`}>
              {rule(t)}
              {s.moves.tradeReview === "vote" && t.to !== me.id && !t.objections.includes(me.id) && <button className="btn" onClick={() => { void g.commit(object(save, t.id, me.id)); g.toast("Your objection is in."); }}>Object</button>}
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
      {yes && <Confirm title={`Trade with the ${club(save, yes.from).name}?`} yes="Make the trade" onYes={() => { say(yes, true); setYes(null); }} onNo={() => setYes(null)}
        body={`You send ${yes.get.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map(short).join(", ") || "nobody"} and get ${yes.give.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map(short).join(", ") || "nobody"}. There's no taking it back.`} />}
      {card && <Sheet bare title={`${card.name} · ${yearLong(card)}`} onClose={() => setCard(null)}><PlayerCard card={card} settings={s} teams={g.data!.teams} pool={pool} /></Sheet>}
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
        <div><span className="px">{A.abbr} send</span><div>{list(t.give)}{t.cash > 0 ? `, and keep paying ${money(t.cash)} of the salaries` : ""}</div></div>
        <div><span className="px">{B.abbr} send</span><div>{list(t.get)}{t.cash < 0 ? `, and keep paying ${money(-t.cash)} of the salaries` : ""}</div></div>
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
  // Cash: what fits both clubs under the cap, unless this person typed their own or a found deal came with some (D-191).
  const [own, setOwn] = useState<{ cash: number; typed: boolean } | null>(null);
  const them = save.clubs.find((c) => c.id === to);
  const fit = them && (give.length || get.length) ? evenCash(save, pool, { from: me.id, to, give, get }) : 0;
  const cash = own?.cash ?? fit;
  const offer: TradeOffer = { from: me.id, to, give, get, cash };
  const problem = them && (give.length || get.length) ? tradeProblem(save, pool, offer) : null;
  const view = them && !them.human ? cpuView(save, pool, offer) : null;
  const toggle = (list: string[], set: (x: string[]) => void, id: string) => { set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]); if (own && !own.typed) setOwn(null); };
  const after = (c: ClubSave, out: string[], inn: string[], dc: number) => books(s, c, clubCards(c, pool)).payroll - out.reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0) + inn.reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0) + dc;
  if (!others.length) return null;
  return (
    <section className="card stack" style={{ marginTop: 16 }}>
      <div className="spread"><div className="groupname" style={{ margin: 0 }}>Make a trade</div>
        <select aria-label="Trade with" value={to} onChange={(e) => { setTo(e.target.value); setGet([]); setOwn(null); }} style={{ width: "auto", maxWidth: 280 }}>
          {others.map((c) => <option key={c.id} value={c.id}>{c.human ? "★ " : ""}{c.name}{c.human ? "" : " (CPU)"}</option>)}
        </select>
      </div>
      <p className="help" style={{ margin: 0 }}>Tick the players each side sends. {them && !them.human ? "CPU clubs answer at once, and say why when they pass. They value a player by his price, tilted by his form this season (sim OPS+ or ERA+, more as the sample grows), and want a little more back than they give: sell a hot player, buy a cold one. They can't be fleeced: a pile of lesser players doesn't buy a star, they won't open a hole at catcher, shortstop, center or in the rotation for free, their best player costs extra, cash counts at 75 cents, and two deals with one club a month is their limit. Pick only your side and tap What would they give? to shop him to every CPU club." : `${them?.manager ?? "Your friend"} gets a note and answers from the Moves page.`} Both clubs still have to fit the cap{s.economy.capType === "soft" ? " (or, over it, take on no salary)" : ""}{s.economy.floor > 0 ? " and the floor" : ""} and be able to play every position{s.economy.cashInTrades ? "; when salaries don't match, one club keeps paying part of them, worked out for you" : ""}.</p>
      <div className="trade2">
        <Roster title={`${me.abbr} send`} club={me} picked={give} onPick={(id) => toggle(give, setGive, id)} onCard={onCard} />
        {them && <Roster title={`${them.abbr} send`} club={them} picked={get} onPick={(id) => toggle(get, setGet, id)} onCard={onCard} />}
      </div>
      {s.economy.cashInTrades && them && (give.length > 0 || get.length > 0) && (
        <div className="evencash">
          <p className="small">{Math.abs(cash) < 0.005 ? (own?.typed ? "No cash in the deal." : "No cash needed: both clubs fit under the cap.") : <><b>{cash > 0 ? `You keep paying ${money(cash)}` : `The ${them.name} keep paying ${money(-cash)}`}</b> of the salaries sent{own ? "" : ", so both clubs fit under the cap"}. It counts on {cash > 0 ? "your" : "their"} payroll this season, not {cash > 0 ? "theirs" : "yours"}.</>}</p>
          <label className="field"><span>Cash, $M (minus: they pay)</span>
            <input type="number" inputMode="decimal" step={0.5} min={-s.economy.cap * 0.1} max={s.economy.cap * 0.1} value={cash} onChange={(e) => setOwn({ cash: Number(e.target.value) || 0, typed: true })} style={{ width: 110 }} />
          </label>
          {own && Math.abs(own.cash - fit) >= 0.005 && <button className="btn small" onClick={() => setOwn(null)}>Back to what fits ({money(fit)})</button>}
        </div>
      )}
      {them && (give.length > 0 || get.length > 0) && (
        <div className="muted small">
          Payroll after: {me.abbr} {money(after(me, give, get, cash))} · {them.abbr} {money(after(them, get, give, -cash))} (caps {money(books(s, me, clubCards(me, pool)).cap)} · {money(books(s, them, clubCards(them, pool)).cap)}).
          {view && (view.hard ? ` ${view.hard}` : view.gets + 1e-9 >= view.wants ? ` The ${them.name} would take it.` : ` The ${them.name} want about ${money(view.wants - view.gets)} more in value.`)}
        </div>
      )}
      {view && !view.hard && view.gets + 1e-9 < view.wants && view.reasons.length > 0 && (
        <ul className="small trade-why">{view.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      )}
      {them && (give.length > 0 || get.length > 0) && <ValueMeter save={save} out={give} inn={get} cash={cash} me={me} them={them} />}
      {problem && <div className="note warn" role="status">{problem}</div>}
      <div className="row">
        {them && !them.human && (
          <button className="btn" disabled={(give.length > 0) === (get.length > 0)} title="Pick only your side (what would they give?) or only theirs (what would it take?)" onClick={() => {
            let d = suggestDeal(save, pool, offer);
            if (!d && give.length) {
              // Shop him around: the best offer from any CPU club, by what you net.
              const net = (t: TradeOffer) => t.get.reduce((x, id) => x + (pool.byId.get(id)?.salary ?? 0), 0) - t.cash;
              const all = others.filter((c) => !c.human && c.id !== to).map((c) => suggestDeal(save, pool, { ...offer, to: c.id })).filter((t): t is TradeOffer => !!t);
              d = all.sort((a, b) => net(b) - net(a))[0] ?? null;
              if (d) { setTo(d.to); g.toast(`The ${them.name} pass. Best offer around the league: the ${club(save, d.to).name}.`); }
            }
            if (!d) { onDone({ error: give.length ? `No CPU club has a fair offer for that right now.` : `Nothing on your roster gets that done.` }, ""); return; }
            setGive(d.give); setGet(d.get); setOwn({ cash: d.cash, typed: false });
          }}>{give.length && !get.length ? "What would they give?" : !give.length && get.length ? "What would it take?" : "Find a deal"}</button>
        )}
        <button className="btn go" disabled={!them || (!give.length && !get.length) || !!problem} onClick={() => {
          const r = propose(save, pool, offer);
          if ("error" in r) { onDone(r, ""); return; }
          const st = r.tx.status;
          onDone({ save: r.save }, st === "accepted" ? "Done! The trade went through." : st === "declined" ? r.tx.note ?? "Declined." : st === "review" ? "Agreed. Now it goes to review." : `Offer sent. ${them?.manager ?? "Their manager"} gets a note.`);
          if (st !== "declined") { setGive([]); setGet([]); setOwn(null); }
        }}>{them && !them.human ? "Offer it" : "Send the offer"}</button>
      </div>
    </section>
  );
}

/**
 * The trade at a glance: salary out and in on one scale (salary is the sim's
 * own price of each player), and, once games are played, what each side has
 * done this season by WAR from the league's box scores (D-156).
 */
function ValueMeter({ save, out, inn, cash, me, them }: { save: LeagueSave; out: string[]; inn: string[]; cash: number; me: ClubSave; them: ClubSave }) {
  const g = useGame();
  const pool = g.pool!;
  const sal = (ids: string[]) => ids.reduce((t, id) => t + (pool.byId.get(id)?.salary ?? 0), 0);
  const war = useMemo(() => {
    const st = save.season;
    if (!st || !st.games.length) return null;
    const m = playerWar(analyze(save, st, pool));
    return (ids: string[], c: ClubSave) => ids.reduce((t, id) => t + (m.get(`${id}@${c.id}`)?.war ?? 0), 0);
  }, [save, pool]);
  const a = sal(out) + Math.max(0, cash), b = sal(inn) + Math.max(0, -cash);
  const top = Math.max(a, b, 1);
  const bar = (label: string, v: number, cls: string) => (
    <div className="vm-row"><span className="small">{label}</span><span className={`vm-bar ${cls}`}><i style={{ width: `${(100 * v) / top}%` }} /></span><span className="mono small">{money(v)}</span></div>
  );
  const d = b - a;
  return (
    <div className="valuemeter" aria-label="Trade value">
      {bar(`${me.abbr} send`, a, "out")}
      {bar(`${me.abbr} get`, b, "in")}
      <div className="small">{Math.abs(d) < 0.5 ? "Even by price." : d > 0 ? `You get ${money(d)} more by price.` : `You send ${money(-d)} more by price.`}{war ? ` This season so far: you send ${fmtW(war(out, me))} WAR, get ${fmtW(war(inn, them))}.` : ""} <span className="muted">Price is the sim's value of a full season; it doesn't know your needs.</span></div>
    </div>
  );
}
const fmtW = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`;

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
                  <td className="tick"><label><input type="checkbox" aria-label={`Trade ${k.name}`} checked={picked.includes(k.id)} onChange={() => onPick(k.id)} /></label></td>
                  <td className="l">{posOf(k)}</td>
                  <td className="name"><button className="rowname" onClick={() => onCard(k)}><Hand est={k.handEst} bats={k.bats} throws={k.throws} role={posOf(k) === "P" ? "pit" : "bat"} />{short(k)}</button> <RatingChips card={k} keys={false} />{hurt ? <span className="tag" style={{ marginLeft: 6, color: "var(--seam)" }}>IL</span> : null}</td>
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

type FaPos = "all" | "C" | "1B" | "2B" | "3B" | "SS" | "OF" | "SP" | "RP";
const FA_POS: { value: FaPos; label: string }[] = [
  { value: "all", label: "All" }, { value: "C", label: "C" }, { value: "1B", label: "1B" }, { value: "2B", label: "2B" }, { value: "3B", label: "3B" },
  { value: "SS", label: "SS" }, { value: "OF", label: "OF" }, { value: "SP", label: "SP" }, { value: "RP", label: "RP" },
];
const isArm = (c: Card) => isPitcher(c) && c.pos === "P";
const inPos = (c: Card, p: FaPos) =>
  p === "all" ? true : p === "SP" ? isArm(c) && isStarter(c) : p === "RP" ? isArm(c) && !isStarter(c) : p === "OF" ? ["LF", "CF", "RF"].includes(c.pos) : c.pos === p;
/** The real season in one short line: what a box score shows, at every scouting level. */
const realLine = (c: Card) => isArm(c)
  ? `${(c.ip ?? 0).toFixed(0)} IP · ${c.pline?.era?.toFixed(2) ?? "–"} ERA · ${c.pline?.so ?? 0} K`
  : `${c.pa ?? 0} PA · ${c.line?.hr ?? 0} HR · ${c.line?.avg !== undefined ? rate(c.line.avg) : "–"}/${c.line?.obp !== undefined ? rate(c.line.obp) : "–"}/${c.line?.slg !== undefined ? rate(c.line.slg) : "–"}`;
const rate = (x: number) => x.toFixed(3).replace(/^0/, "");
const plus = (c: Card) => (isArm(c) ? c.pline?.eraPlus : c.line?.opsPlus);
const work = (c: Card) => (isArm(c) ? (c.ip ?? 0) * 4.3 : c.pa ?? 0);

/**
 * Free agents the fantasy way (D-156): filter by position, sort by the real
 * plus stat, salary or playing time, and tap Add. With a spot open he signs
 * into it; with none, the row asks who to drop, and the swap happens as one
 * move, so a full roster never has to release first and hope.
 */
function Signings({ save, me, onCard, onDone }: { save: LeagueSave; me: ClubSave; onCard: (c: Card) => void; onDone: (r: { save: LeagueSave } | { error: string }, msg: string) => void }) {
  const g = useGame();
  const pool = g.pool!;
  const s = save.settings;
  const full = scoutSees(s.draft.scouting, "full");
  const spots = slotsFor(s, me);
  const open = spots.filter((x) => !me.slots[x.id]);
  const [pos, setPos] = useState<FaPos>("all");
  const [sort, setSort] = useState<"plus" | "salary" | "work" | "value">("plus");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [drop, setDrop] = useState("");
  const bk = books(s, me, clubCards(me, pool));
  const room = bk.room;
  const dead = (c: Card) => deadFor(save, me.id, c.salary);
  const roster = clubCards(me, pool);
  const slotOf = (id: string) => spots.find((x) => me.slots[x.id] === id);
  const fa = useMemo(() => freeAgents(save, pool, me.id), [save, pool, me.id]);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const key = (c: Card) => (sort === "salary" ? c.salary : sort === "work" ? work(c) : sort === "value" ? c.war : (plus(c) ?? 0) + Math.min(1, work(c) / 300) * 1e-3);
    return fa.filter((c) => inPos(c, pos) && (sort !== "plus" || work(c) >= 300) && words.every((w) => `${c.name} ${c.year} ${c.team ?? ""}`.toLowerCase().includes(w)))
      .sort((a, b) => key(b) - key(a)).slice(0, 60);
  }, [fa, pos, q, sort]);
  // A spot he can step into now, if any, and the cap after.
  const openFor = (c: Card) => open.find((x) => fits(c, x));
  const capOk = (c: Card, out?: Card) => !signingProblem(s, out ? { ...bk, payroll: bk.payroll - out.salary + dead(out) } : bk, c);
  const drops = (c: Card) => roster.filter((r) => { const sl = slotOf(r.id); return !!sl && fits(c, sl); }).sort((a, b) => a.war - b.war);
  const wire = onWaivers(save);
  const add = (c: Card) => {
    const sl = openFor(c);
    if (sl && capOk(c)) { onDone(sign(save, pool, me.id, c.id, sl.id), `Signed ${c.name} into ${sl.label}.`); setAdding(null); return; }
    setAdding(adding === c.id ? null : c.id);
  };
  return (
    <section className="card stack" style={{ marginTop: 16 }}>
      <div className="spread"><div className="groupname" style={{ margin: 0 }}>Free agents</div><span className="muted small">Cap room {money(Math.max(0, room))} · {open.length ? `${open.length} open spot${open.length === 1 ? "" : "s"}` : "roster full"}</span></div>
      <p className="help" style={{ margin: 0 }}>Tap <b>Add</b>. With a spot open that he can play, he signs into it. With none, pick who to drop and the swap is one move{econ(s).dead === "full" ? ": the dropped player's whole salary stays on your cap this season as dead money" : econ(s).dead === "prorated" ? ": the dropped player's salary for the games left stays on your cap as dead money" : ""}{usesWaivers(save) ? ". A dropped player goes on waivers for two game days; the club with the worst record that claims him gets him" : ""}. {s.economy.capType === "soft" ? "Over the cap, only minimum-salary players. " : ""}Real stats are his real season.</p>
      <div className="row" role="group" aria-label="Position">
        {FA_POS.map((p) => <button key={p.value} className="chip" aria-pressed={pos === p.value} onClick={() => setPos(p.value)}>{p.label}</button>)}
      </div>
      <div className="row">
        <input aria-label="Search free agents" placeholder="Search: name, year, team" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 240 }} />
        <select aria-label="Sort free agents" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} style={{ width: "auto" }}>
          <option value="plus">Best real OPS+ / ERA+ (300+ PA, 70+ IP)</option>
          <option value="work">Most playing time</option>
          <option value="salary">Highest salary</option>
          {full && <option value="value">Sim value</option>}
        </select>
      </div>
      <div className="scroll" style={{ maxHeight: 460 }}>
        <table className="t fa">
          <thead><tr><th className="l">Player</th><th>Pos</th><th className="l">Real season</th><th title="OPS+ for hitters, ERA+ for pitchers: 100 is his league's average">{pos === "SP" || pos === "RP" ? "ERA+" : pos === "all" ? "OPS+/ERA+" : "OPS+"}</th>{full && <th title="Sim value: wins over a replacement player">Val</th>}<th>Salary</th><th /></tr></thead>
          <tbody>
            {list.map((c) => {
              const sl = openFor(c), ok = sl ? capOk(c) : false;
              const choose = adding === c.id;
              const out = choose ? drops(c) : [];
              return (
                <Fragment key={c.id}>
                  <tr className={choose ? "me" : undefined}>
                    <td className="name"><button className="rowname" onClick={() => onCard(c)}><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={isArm(c) ? "pit" : "bat"} />{short(c)}</button></td>
                    <td>{isArm(c) ? (isStarter(c) ? "SP" : "RP") : c.pos}</td>
                    <td className="l mono small">{realLine(c)}</td>
                    <td>{plus(c) ?? "–"}</td>
                    {full && <td>{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)}</td>}
                    <td>{money(c.salary)}</td>
                    <td><button className={`btn small${sl && ok ? " go" : ""}`} aria-expanded={sl && ok ? undefined : choose} onClick={() => add(c)}>{sl && ok ? "Add" : choose ? "Cancel" : "Add / drop"}</button></td>
                  </tr>
                  {choose && (
                    <tr className="dropwho"><td colSpan={full ? 7 : 6}>
                      {out.length ? (
                        <div className="row">
                          <span className="small">Drop who for {c.name}?</span>
                          <select aria-label={`Drop for ${c.name}`} value={drop} onChange={(e) => setDrop(e.target.value)} style={{ width: "auto", maxWidth: 340, fontSize: 14 }}>
                            <option value="">Pick a player…</option>
                            {out.map((r) => <option key={r.id} value={r.id} disabled={!capOk(c, r)}>{slotOf(r.id)?.label} · {short(r)} · {money(r.salary)}{dead(r) > 0 ? ` (${money(dead(r))} dead)` : ""}{capOk(c, r) ? "" : " · over the cap"}</option>)}
                          </select>
                          <button className="btn small go" disabled={!drop} onClick={() => { const r = pool.byId.get(drop); onDone(addDrop(save, pool, me.id, c.id, drop), `Added ${c.name}, dropped ${r?.name ?? "one"}.`); setAdding(null); setDrop(""); }}>Make the swap</button>
                        </div>
                      ) : <span className="small muted">Nobody on your roster holds a spot {c.name} can play. Open one first (release below), or change your roster split in the Manager's office.</span>}
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
            {!list.length && <tr><td colSpan={full ? 7 : 6} className="muted">No free agents match{q ? " that search" : ""}{pos !== "all" ? ` at ${pos}` : ""}.</td></tr>}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="small">Release a player without signing anyone</summary>
        <div className="row" style={{ marginTop: 8 }}>
          <select aria-label="Release" value={drop && !adding ? drop : ""} onChange={(e) => { setAdding(null); setDrop(e.target.value); }} style={{ width: "auto", maxWidth: 320 }}>
            <option value="">Release a player…</option>
            {roster.map((c) => <option key={c.id} value={c.id}>{posOf(c)} · {short(c)} · {money(c.salary)}{dead(c) > 0 ? ` (${money(dead(c))} dead)` : ""}</option>)}
          </select>
          <button className="btn" disabled={!drop || !!adding} onClick={() => { onDone(release(save, pool, me.id, drop), "Released."); setDrop(""); }}>Release</button>
        </div>
      </details>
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
          <p className="help" style={{ margin: 0 }}>Waiver order: worst record first. {waiverOrder(save).map((c) => c.abbr).join(" · ")}</p>
        </>
      )}
    </section>
  );
}

/** Who wins a waiver claim: the standings read from the bottom, as the claims settle (settleWaivers). */
function waiverOrder(save: LeagueSave): ClubSave[] {
  if (!save.season) return save.clubs;
  return [...table(save.season)].reverse().map((r) => save.clubs.find((c) => c.id === r.club)).filter((c): c is ClubSave => !!c);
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
            text = `${club(save, t.from).abbr} send ${t.give.map(name).join(", ") || "nothing"}${t.cash > 0 ? ` and ${money(t.cash)} in cash` : ""} to ${club(save, t.to).abbr} for ${t.get.map(name).join(", ") || "nothing"}${t.cash < 0 ? ` and ${money(-t.cash)} in cash` : ""}`;
            status = STATUS[t.status] ?? t.status;
          } else {
            text = `${club(save, t.club).abbr} ${t.kind === "release" ? "release" : t.kind === "sign" ? "sign" : "claim"} ${name(t.card)}`;
            status = "status" in t && t.status ? STATUS[t.status]! : (save.done ?? []).includes(t.id) ? "done" : "pending";
          }
          return <tr key={t.id}><td>{t.day + 1}</td><td className="l">{text}{t.note ? <div className="muted small">{t.note}</div> : null}</td><td className="l">{status}</td></tr>;
        })}
      </tbody>
    </table></div>
  );
}
