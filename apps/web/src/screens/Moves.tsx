/**
 * Moves (D-114): what's waiting for an answer, then one tab each for free
 * agents (waivers and the injured list with them), trades and the league's
 * transaction log (D-194: on one page, free agents started two phone screens
 * down).
 */
import { Fragment, useMemo, useState } from "react";
import { isPitcher, isStarter, type Card } from "@prime/draft";
import { scoutSees } from "@prime/league";
import { injuryWords, isInjured, table } from "@prime/season";
import { useGame } from "../App.js";
import { commissioner, homeClub, myClubs } from "../online/merge.js";
import { nextPostDay } from "../game/league.js";
import { sameManager, type ClubSave, type LeagueSave, type Tx } from "../game/model.js";
import {
  addDrop, answer, claim, cpuView, evenCash, freeAgents, gameDay, isHalf, object, onWaivers, propose, release, review, sign,
  signingWindow, suggestDeal, TAKEN_BACK, tradeProblem, tradeWindow, unclaim, usesWaivers, weekLimit, withdraw, type TradeOffer,
} from "../game/moves.js";
import { clubCards, fits, slotsFor, cardLabel, yearLong } from "../game/rules.js";
import { books, deadFor, signingProblem } from "../game/money.js";
import { Confirm, Hand, Pennant, Sheet, money } from "../ui/kit.js";
import { Avatar } from "../ui/Avatar.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { analyze, playerWar } from "../game/analytics.js";
import { seasonLine } from "../game/stats.js";
import { RatingChips } from "../ui/Ratings.js";
import { swapTime } from "../ui/PlayingTime.js";

type Trade = Extract<Tx, { kind: "trade" }>;
const short = (c: Card) => `${cardLabel(c)}`;
const isArm = (c: Card) => isPitcher(c) && c.pos === "P";
const posOf = (c: Card) => (isArm(c) ? (isStarter(c) ? "SP" : "RP") : c.pos);

type Tab = "free" | "trade" | "log";
/** The tab this person was on, while the game stays open. */
let lastTab: Tab = "free";

export function Moves() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const uid = g.account?.id;
  const mine = myClubs(save, uid);
  const [ci, setCi] = useState(() => homeClub(save, uid));
  const me = save.clubs[ci]!;
  const myBooks = books(save.settings, me, clubCards(me, pool));
  const [card, setCard] = useState<Card | null>(null);
  const [yes, setYes] = useState<Trade | null>(null);
  const boss = commissioner(save, uid);
  const tw = tradeWindow(save), sw = signingWindow(save);
  const s = save.settings;
  const [want, setWant] = useState(lastTab);
  const tabs: [Tab, string][] = [...(sw.open ? [["free", "Free agents"] as [Tab, string]] : []), ...(s.moves.trades && save.phase === "season" ? [["trade", "Trade"] as [Tab, string]] : []), ["log", "Log"]];
  const tab = tabs.some(([k]) => k === want) ? want : tabs[0]![0];
  const commit = (r: { save: LeagueSave } | { error: string }, ok: string) => {
    if ("error" in r) { g.toast(r.error); return; }
    void g.commit(r.save);
    g.toast(ok);
  };

  if (!mine.length) return (
    <div className="wrap section narrow"><h1>Moves</h1><p className="lead">There are no moves to make without a club. The transaction log is below.</p><Log save={save} /></div>
  );

  const trades = (save.tx ?? []).filter((x): x is Trade => x.kind === "trade");
  const toAnswer = trades.filter((t) => t.status === "offered" && t.to === me.id);
  const mineOut = trades.filter((t) => (t.status === "offered" || t.status === "review") && t.from === me.id);
  // Agreed and under review: mine too, since the commissioner's own trades also wait for the commissioner (D-191).
  const underReview = trades.filter((t) => t.status === "review" && t.from !== me.id);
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
      {(toAnswer.length > 0 || mineOut.length > 0 || underReview.length > 0) && (
        <section className="stack" style={{ marginTop: 16 }}>
          <div className="groupname">{toAnswer.length || (boss && s.moves.tradeReview === "commissioner" && trades.some((t) => t.status === "review")) ? "Waiting for you" : mineOut.length || underReview.some((t) => t.to === me.id) ? "Waiting on someone" : s.moves.tradeReview === "vote" ? "Up for a vote" : "Waiting for the commissioner"}</div>
          {toAnswer.map((t) => (
            <TradeCard key={t.id} save={save} t={t} me={me} weigh title={`Offer from the ${club(save, t.from).name}`} onCard={setCard}>
              <button className="btn go" onClick={() => setYes(t)}>Accept</button>
              <button className="btn" onClick={() => say(t, false)}>No thanks</button>
            </TradeCard>
          ))}
          {mineOut.map((t) => (
            <TradeCard key={t.id} save={save} t={t} me={me} title={t.status === "offered" ? `Your offer to the ${club(save, t.to).name}` : "Your trade, under review"} onCard={setCard}>
              {t.status === "review" && rule(t)}
              <button className="btn" onClick={() => { void g.commit(withdraw(save, t.id)); g.toast("Withdrawn."); }}>{t.status === "review" ? "Call it off" : "Take it back"}</button>
            </TradeCard>
          ))}
          {underReview.map((t) => (
            <TradeCard key={t.id} save={save} t={t} me={me} weigh title={t.to === me.id ? `Your trade with the ${club(save, t.from).name}, under review` : `Under review: ${club(save, t.from).name} and ${club(save, t.to).name}`} onCard={setCard}>
              {rule(t)}
              {s.moves.tradeReview === "vote" && t.to !== me.id && !t.objections.includes(me.id) && <button className="btn" onClick={() => { void g.commit(object(save, t.id, me.id)); g.toast("Your objection is in."); }}>Object</button>}
              {s.moves.tradeReview === "vote" && t.objections.includes(me.id) && <span className="muted small">You objected.</span>}
            </TradeCard>
          ))}
        </section>
      )}

      {tabs.length > 1 ? (
        <div className="tabs" role="tablist" aria-label="Moves" style={{ marginTop: 14 }}>
          {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { lastTab = k; setWant(k); }}>{label}</button>)}
        </div>
      ) : <div className="note" style={{ marginTop: 8 }}>{tw.why}</div>}
      {tab === "free" && <Signings save={save} me={me} onCard={setCard} onDone={commit} />}
      {tab === "trade" && (
        <>
          <p className="muted small" style={{ margin: 0 }}>{tw.why}{tw.open && s.moves.tradeReview !== "none" && save.online ? ` Trades are reviewed by ${s.moves.tradeReview === "vote" ? "a league vote (a third of the other managers can stop one)" : "the commissioner"}.` : ""}</p>
          {tw.open && <TradeBuilder save={save} me={me} onCard={setCard} onDone={commit} />}
          <p className="help" style={{ marginTop: 16 }}>A traded player's playing time and rest go with him; his stats stay with the club he earned them for.</p>
        </>
      )}
      {(tab === "free" || (tab === "log" && !sw.open)) && <Injured save={save} me={me} />}
      {tab === "log" && <section style={{ marginTop: 12 }}><Log save={save} mine={mine.map((x) => x.c.id)} /></section>}
      {yes && <Confirm title={`Trade with the ${club(save, yes.from).name}?`} yes="Make the trade" onYes={() => { say(yes, true); setYes(null); }} onNo={() => setYes(null)}
        body={`You send ${yes.get.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map(short).join(", ") || "nobody"} and get ${yes.give.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map(short).join(", ") || "nobody"}.${Math.abs(yes.cash) < 0.005 ? "" : yes.cash < 0 ? ` You keep paying ${money(-yes.cash)} of the salaries, on your payroll this season.` : ` They keep paying ${money(yes.cash)} of the salaries.`} There's no taking it back.`} />}
      {card && <Sheet bare title={`${card.name} · ${yearLong(card)}`} onClose={() => setCard(null)}><PlayerCard card={card} settings={s} teams={g.data!.teams} pool={pool} /></Sheet>}
    </div>
  );
}

const club = (save: LeagueSave, id: string) => save.clubs.find((c) => c.id === id)!;

/** An offer or an agreed trade: who goes each way, with the season each really had and the one he's having here (D-200: names alone don't tell a friend what he's being offered). `weigh` adds what each side is worth, from the side of whoever is looking (D-204). */
function TradeCard({ save, t, me, weigh, title, onCard, children }: { save: LeagueSave; t: Trade; me: ClubSave; weigh?: boolean; title: string; onCard: (c: Card) => void; children: React.ReactNode }) {
  const pool = useGame().pool!, A = club(save, t.from), B = club(save, t.to);
  const side = (from: ClubSave, ids: string[], cash: number) => (
    <div>
      <span className="px">{from.abbr} send</span>
      {ids.map((id) => pool.byId.get(id)).filter((c): c is Card => !!c).map((c) => {
        const now = seasonLine(save, `${c.id}@${from.id}`);
        return (
          <button key={c.id} className="dealman" onClick={() => onCard(c)} aria-label={`${short(c)}, ${posOf(c)}, ${money(c.salary)}. Open his card`}>
            <Avatar card={c} size={44} mug title="" />
            <span><b><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={isArm(c) ? "pit" : "bat"} />{short(c)}</b><small>{posOf(c)} · {money(c.salary)} · {realLine(c)}</small>{now && <small className="now">Here: {now}</small>}</span>
          </button>
        );
      })}
      {!ids.length && <div className="muted">Nobody</div>}
      {cash > 0.005 && <div className="small"><b>{from.id === me.id ? "You keep" : `The ${from.name} keep`} paying {money(cash)}</b> of the salaries, on {from.id === me.id ? "your" : "their"} payroll this season.</div>}
    </div>
  );
  return (
    <div className="card stack">
      <b>{title}</b>
      <div className="trade2">{side(A, t.give, t.cash)}{side(B, t.get, -t.cash)}</div>
      {weigh && (me.id === B.id ? <ValueMeter save={save} out={t.get} inn={t.give} cash={-t.cash} me={B} them={A} /> : <ValueMeter save={save} out={t.give} inn={t.get} cash={t.cash} me={A} them={B} other={me.id !== A.id} />)}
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
          // An offer that waits shows at the top of the page: go there, or a phone is left looking at an empty form (D-204).
          if (st !== "declined") { setGive([]); setGet([]); setOwn(null); window.scrollTo({ top: 0 }); }
        }}>{them && !them.human ? "Offer it" : "Send the offer"}</button>
      </div>
    </section>
  );
}

/**
 * The trade at a glance: salary out and in on one scale (salary is the sim's
 * own price of each player), and, once games are played, what each side has
 * done this season by WAR from the league's box scores (D-156). `other`: a
 * trade between two other clubs, up for this person's vote.
 */
function ValueMeter({ save, out, inn, cash, me, them, other }: { save: LeagueSave; out: string[]; inn: string[]; cash: number; me: ClubSave; them: ClubSave; other?: boolean }) {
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
      <div className="small">{Math.abs(d) < 0.5 ? "Even by price." : d > 0 ? `${other ? `The ${me.name}` : "You"} get ${money(d)} more by price.` : `${other ? `The ${me.name}` : "You"} send ${money(-d)} more by price.`}{war ? ` This season so far: ${other ? me.abbr : "you"} send ${fmtW(war(out, me))} WAR, get ${fmtW(war(inn, them))}.` : ""} <span className="muted">Price is the sim's value of a full season; it doesn't know your needs.</span></div>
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
                  <td className="name"><button className="rowname" onClick={() => onCard(k)}><Hand est={k.handEst} bats={k.bats} throws={k.throws} role={isArm(k) ? "pit" : "bat"} />{short(k)}</button> <RatingChips card={k} keys={false} />{hurt ? <span className="tag" style={{ marginLeft: 6, color: "var(--seam)" }}>IL</span> : null}</td>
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
const inPos = (c: Card, p: FaPos) =>
  p === "all" ? true : p === "SP" ? isArm(c) && isStarter(c) : p === "RP" ? isArm(c) && !isStarter(c) : p === "OF" ? ["LF", "CF", "RF"].includes(c.pos) : c.pos === p;
/** The real season in one short line: what a box score shows, at every scouting level. */
const realLine = (c: Card) => isArm(c)
  ? `${(c.ip ?? 0).toFixed(0)} IP · ${c.pline?.era?.toFixed(2) ?? "–"} ERA · ${c.pline?.so ?? 0} K`
  : `${c.pa ?? 0} PA · ${c.line?.hr ?? 0} HR · ${c.line?.avg !== undefined ? rate(c.line.avg) : "–"}/${c.line?.obp !== undefined ? rate(c.line.obp) : "–"}/${c.line?.slg !== undefined ? rate(c.line.slg) : "–"}`;
const rate = (x: number) => x.toFixed(3).replace(/^0/, "");
const plus = (c: Card) => (isArm(c) ? c.pline?.eraPlus : c.line?.opsPlus);
const work = (c: Card) => (isArm(c) ? (c.ip ?? 0) * 4.3 : c.pa ?? 0);

type Done = (r: { save: LeagueSave } | { error: string }, msg: string) => void;

/** What a club can do about a player now: its open spots, who could make way for him, and what the cap says about each (D-194). */
function useFit(save: LeagueSave, me: ClubSave) {
  const pool = useGame().pool!;
  return useMemo(() => {
    const s = save.settings, spots = slotsFor(s, me), open = spots.filter((x) => !me.slots[x.id]);
    const roster = clubCards(me, pool), bk = books(s, me, roster);
    const slotOf = (id: string) => spots.find((x) => me.slots[x.id] === id);
    const dead = (c: Card) => deadFor(save, me.id, c.salary);
    /** The payroll with `c` signed, if anyone, and `out` let go, if anyone. */
    const payroll = (c: Card | null, out?: Card) => bk.payroll + (c?.salary ?? 0) - (out ? out.salary - dead(out) : 0);
    const capOk = (c: Card, out?: Card) => !signingProblem(s, { ...bk, payroll: payroll(null, out) }, c);
    // Every spot, with the payroll once it's empty.
    const ways = [...open.map((sl) => ({ sl, payroll: bk.payroll })), ...roster.flatMap((r) => { const sl = slotOf(r.id); return sl ? [{ sl, payroll: payroll(null, r) }] : []; })].sort((a, b) => a.payroll - b.payroll);
    return {
      open, roster, bk, slotOf, dead, payroll, capOk,
      /** An open spot he can step into now. */
      spotFor: (c: Card) => (capOk(c) ? open.find((x) => fits(c, x)) : undefined),
      /** Who could make way for him: the ones the cap allows first, the least valuable first among those. */
      drops: (c: Card) => roster.filter((r) => { const sl = slotOf(r.id); return !!sl && fits(c, sl); }).sort((a, b) => Number(capOk(c, b)) - Number(capOk(c, a)) || a.war - b.war),
      /** Is there any way to have him? */
      can: (c: Card) => ways.some((w) => fits(c, w.sl) && !signingProblem(s, { ...bk, payroll: w.payroll }, c)),
    };
  }, [save, me, pool]);
}
type Fit = ReturnType<typeof useFit>;

/** What letting a player go means, in words. */
const goodbye = (save: LeagueSave, c: Card, dead: number) => `${c.name} ${usesWaivers(save) ? "goes on waivers for two game days" : "becomes a free agent"}${dead > 0 ? `, and ${money(dead)} of his ${money(c.salary)} stays on your cap this season` : ""}.`;

/** Pick who makes way for him, with what it costs before it's done. */
function DropWho({ save, fit, card, ask, yes, onYes }: { save: LeagueSave; fit: Fit; card: Card; ask: string; yes: string; onYes: (out: Card) => void }) {
  const [id, setId] = useState("");
  const outs = fit.drops(card), out = outs.find((c) => c.id === id);
  if (!outs.length) return <span className="small muted">Nobody on your roster holds a spot {card.name} can play. Open one first (release below), or change your roster split in the Manager's office.</span>;
  return (
    <div className="pickwho">
      <span className="small">{ask}</span>
      <select aria-label={`Drop for ${card.name}`} value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Pick a player…</option>
        {outs.map((r) => { const ok = fit.capOk(card, r); return <option key={r.id} value={r.id} disabled={!ok}>{fit.slotOf(r.id)?.label} · {short(r)} · {money(r.salary)}{ok ? "" : " · over the cap"}</option>; })}
      </select>
      <button className="btn small go" disabled={!out} onClick={() => onYes(out!)}>{yes}</button>
      {out && <p className="help">{goodbye(save, out, fit.dead(out))} Payroll after: {money(fit.payroll(card, out))} of {money(fit.bk.cap)}. {swapTime(save.settings, fit.roster, card, out)}</p>}
    </div>
  );
}

/** Players on waivers (D-114): first on the page, since two game days is all there is to claim one. */
function Wire({ save, me, fit, stuck, asking, setAsking, onCard, onDone }: { save: LeagueSave; me: ClubSave; fit: Fit; stuck: boolean; asking: string | null; setAsking: (id: string | null) => void; onCard: (c: Card) => void; onDone: Done }) {
  const pool = useGame().pool!;
  const wire = onWaivers(save).flatMap((w) => { const c = pool.byId.get(w.card); return c ? [{ ...w, c }] : []; });
  if (!wire.length) return null;
  const put = (r: { save: LeagueSave } | { error: string }) => { onDone(r, "Your claim is in. The worst record among the clubs that claim him gets him."); setAsking(null); };
  return (
    <section className="card stack">
      <div className="groupname" style={{ margin: 0 }}>On waivers</div>
      <ul className="wire">
        {wire.map(({ c, from, until }) => {
          const mine = (save.tx ?? []).find((x): x is Extract<Tx, { kind: "claim" }> => x.kind === "claim" && x.card === c.id && x.club === me.id && !x.status);
          const spot = fit.spotFor(c), can = fit.can(c), choose = asking === c.id, leaves = mine?.drop ? pool.byId.get(mine.drop) : undefined;
          return (
            <li key={c.id}>
              <span><button className="rowname" onClick={() => onCard(c)}><b>{short(c)}</b></button> <span className="muted small">{posOf(c)} · {money(c.salary)} · {from === me.id ? "you let him go" : `from the ${club(save, from).name}`}, clears day {until + 1}{mine ? ` · your claim is in${leaves ? `, for ${short(leaves)}` : ""}` : from !== me.id && !can ? " · he doesn't fit your roster and cap" : ""}</span></span>
              {from === me.id ? null : mine ? <button className="btn small" onClick={() => onDone({ save: unclaim(save, mine.id) }, "Claim taken back.")}>Take it back</button>
                : <button className="btn small" disabled={!can || stuck} aria-expanded={spot ? undefined : choose} onClick={() => { if (spot) put(claim(save, pool, me.id, c.id, spot.id)); else setAsking(choose ? null : c.id); }}>{choose ? "Cancel" : "Claim"}</button>}
              {choose && <div className="who"><DropWho save={save} fit={fit} card={c} ask={`Drop who if you get ${c.name}?`} yes="Put in the claim" onYes={(out) => put(claim(save, pool, me.id, c.id, fit.slotOf(out.id)!.id, out.id))} /></div>}
            </li>
          );
        })}
      </ul>
      <p className="help" style={{ margin: 0 }}>When he clears, the club with the worst record that claimed him gets him. Worst first: {waiverOrder(save).map((c) => c.abbr).join(" · ")}</p>
    </section>
  );
}

/** Let a player go and sign nobody, with what it costs before it's done. */
function LetGo({ save, me, fit, stuck, onDone }: { save: LeagueSave; me: ClubSave; fit: Fit; stuck: boolean; onDone: Done }) {
  const pool = useGame().pool!;
  const [id, setId] = useState("");
  const c = fit.roster.find((x) => x.id === id);
  return (
    <details>
      <summary className="small">Release a player without signing anyone</summary>
      <div className="pickwho" style={{ marginTop: 8 }}>
        <select aria-label="Release" value={c ? id : ""} onChange={(e) => setId(e.target.value)}>
          <option value="">Release a player…</option>
          {fit.roster.map((x) => <option key={x.id} value={x.id}>{posOf(x)} · {short(x)} · {money(x.salary)}</option>)}
        </select>
        <button className="btn small" disabled={!c || stuck} onClick={() => { onDone(release(save, pool, me.id, id), `Released ${c!.name}.`); setId(""); }}>Release</button>
        {c && <p className="help">{goodbye(save, c, fit.dead(c))} If you sign nobody, the scouts fill his spot before the next game.</p>}
      </div>
    </details>
  );
}

/**
 * Free agents the fantasy way (D-156): filter by position, sort by the real
 * plus stat, salary or playing time, and tap Add. With a spot open he signs
 * into it; with none, the row asks who to drop, and the swap happens as one
 * move, so a full roster never has to release first and hope.
 */
function Signings({ save, me, onCard, onDone }: { save: LeagueSave; me: ClubSave; onCard: (c: Card) => void; onDone: Done }) {
  const pool = useGame().pool!;
  const s = save.settings;
  const full = scoutSees(s.draft.scouting, "full");
  const fit = useFit(save, me), limit = weekLimit(save, me.id), stuck = limit.next !== null;
  const [pos, setPos] = useState<FaPos>("all");
  const [sort, setSort] = useState<"plus" | "salary" | "work" | "value">("plus");
  const [q, setQ] = useState("");
  // Only players this club can sign, to begin with (D-194): a club at its cap otherwise opens on sixty stars it can't have.
  const [mineOnly, setMineOnly] = useState(true);
  /** The player whose "drop who?" is open, a free agent or one on waivers. */
  const [asking, setAsking] = useState<string | null>(null);
  const fa = useMemo(() => freeAgents(save, pool, me.id), [save, pool, me.id]);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const key = (c: Card) => (sort === "salary" ? c.salary : sort === "work" ? work(c) : sort === "value" ? c.war : (plus(c) ?? 0) + Math.min(1, work(c) / 300) * 1e-3);
    const all = fa.filter((c) => inPos(c, pos) && (sort !== "plus" || work(c) >= 300) && words.every((w) => `${c.name} ${c.year} ${c.team ?? ""}`.toLowerCase().includes(w)))
      .sort((a, b) => key(b) - key(a));
    if (!mineOnly) return all.slice(0, 60);
    const out: Card[] = [];
    for (const c of all) { if (fit.can(c)) out.push(c); if (out.length === 60) break; }
    return out;
  }, [fa, pos, q, sort, mineOnly, fit]);
  const add = (c: Card) => {
    const sl = fit.spotFor(c);
    if (sl) { onDone(sign(save, pool, me.id, c.id, sl.id), `Signed ${c.name} into ${sl.label}.`); setAsking(null); }
    else setAsking(asking === c.id ? null : c.id);
  };
  const cols = full ? 7 : 6;
  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>Cap room {money(Math.max(0, fit.bk.room))} · {fit.open.length ? `${fit.open.length} open spot${fit.open.length === 1 ? "" : "s"}` : "roster full"}{limit.most > 0 && !stuck ? ` · ${limit.most - limit.used} of ${limit.most} moves left this week` : ""}</p>
      {stuck && <div className="note warn" role="status">You've made your {limit.most === 1 ? "move" : `${limit.most} moves`} for the week. The next one opens up on game day {limit.next! + 1}; it's game day {gameDay(save) + 1}.</div>}
      <Wire save={save} me={me} fit={fit} stuck={stuck} asking={asking} setAsking={setAsking} onCard={onCard} onDone={onDone} />
      <section className="card stack">
        <div className="groupname" style={{ margin: 0 }}>Free agents</div>
        <p className="help" style={{ margin: 0 }}>Tap <b>Add</b>: he takes an open spot, or you pick who makes way for him, as one move. {s.economy.capType === "soft" ? "Over the cap, only minimum-salary players. " : ""}Stats are his real season.</p>
        <div className="row" role="group" aria-label="Position">
          {FA_POS.map((p) => <button key={p.value} className="chip" aria-pressed={pos === p.value} onClick={() => setPos(p.value)}>{p.label}</button>)}
        </div>
        <div className="row">
          <input aria-label="Search free agents" placeholder="Search: name, year, team" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 240 }} />
          <select aria-label="Sort free agents" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} style={{ width: "auto" }}>
            <option value="plus">Best OPS+ or ERA+ (300 PA, 70 IP)</option>
            <option value="work">Most playing time</option>
            <option value="salary">Highest salary</option>
            {full && <option value="value">Sim value</option>}
          </select>
          <button className="chip" aria-pressed={mineOnly} title="Only players you can sign now: into an open spot, or for somebody you drop" onClick={() => setMineOnly(!mineOnly)}>Fits my cap</button>
        </div>
        <div className="scroll" style={{ maxHeight: 460 }}>
          <table className="t fa">
            <thead><tr><th className="l">Player</th><th className="wide">Pos</th><th className="l wide">Real season</th><th className="wrap2" title="OPS+ for hitters, ERA+ for pitchers: 100 is his league's average">{pos === "SP" || pos === "RP" ? "ERA+" : pos === "all" ? <>OPS+/<wbr />ERA+</> : "OPS+"}</th>{full && <th title="Sim value: wins over a replacement player">Val</th>}<th>Salary</th><th /></tr></thead>
            <tbody>
              {list.map((c) => {
                const sl = fit.spotFor(c), choose = asking === c.id;
                return (
                  <Fragment key={c.id}>
                    <tr className={choose ? "me" : undefined}>
                      <td className="name"><button className="rowname" onClick={() => onCard(c)}><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={isArm(c) ? "pit" : "bat"} />{short(c)}</button><span className="under">{posOf(c)} · {realLine(c).replace(/ (?=[A-Z])/g, "\u00a0")}</span></td>
                      <td className="wide">{posOf(c)}</td>
                      <td className="l mono small wide">{realLine(c)}</td>
                      <td>{plus(c) ?? "–"}</td>
                      {full && <td>{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)}</td>}
                      <td>{money(c.salary)}</td>
                      <td><button className={`btn small${sl && !stuck ? " go" : ""}`} disabled={stuck} aria-expanded={sl ? undefined : choose} title={stuck ? "No moves left this week" : sl ? `Signs into ${sl.label}` : "Pick who to drop for him"} onClick={() => add(c)}>{choose ? "Cancel" : "Add"}</button></td>
                    </tr>
                    {choose && !stuck && (
                      <tr className="dropwho"><td colSpan={cols}>
                        <DropWho save={save} fit={fit} card={c} ask={`Drop who for ${c.name}?`} yes="Make the swap" onYes={(out) => { onDone(addDrop(save, pool, me.id, c.id, out.id), `Added ${c.name}, dropped ${out.name}.`); setAsking(null); }} />
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {!list.length && <tr><td colSpan={cols} className="muted">No free agents{mineOnly ? " you can fit under the cap" : ""} match{q ? " that search" : ""}{pos !== "all" ? ` at ${pos}` : ""}.{mineOnly && <> <button className="linkish" onClick={() => setMineOnly(false)}>Show everyone</button></>}</td></tr>}
            </tbody>
          </table>
        </div>
        <LetGo save={save} me={me} fit={fit} stuck={stuck} onDone={onDone} />
      </section>
    </div>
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
  const day = save.phase === "post" ? nextPostDay(save) : gameDay(save);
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

/** Every move of the season, newest first, a swap on one line. A claim is its own manager's business until it's settled (D-194). */
function Log({ save, mine = [] }: { save: LeagueSave; mine?: string[] }) {
  const g = useGame();
  const pool = g.pool;
  const name = (id: string) => { const c = pool?.byId.get(id); return c ? short(c) : id; };
  const tx = (save.tx ?? []).filter((t) => !isHalf(t) && (t.kind !== "claim" || mine.includes(t.club) || (!!t.status && t.note !== TAKEN_BACK))).reverse();
  if (!tx.length) return <p className="muted">No moves yet this season.</p>;
  return (
    <div className="scroll"><table className="t txlog">
      <thead><tr><th>Day</th><th className="l">Move</th><th className="l">Status</th></tr></thead>
      <tbody>
        {tx.slice(0, 120).map((t) => {
          let text: string, status: string;
          if (t.kind === "trade") {
            text = `${club(save, t.from).abbr} send ${t.give.map(name).join(", ") || "nothing"}${t.cash > 0 ? ` and ${money(t.cash)} in cash` : ""} to ${club(save, t.to).abbr} for ${t.get.map(name).join(", ") || "nothing"}${t.cash < 0 ? ` and ${money(-t.cash)} in cash` : ""}`;
            status = STATUS[t.status] ?? t.status;
          } else {
            text = `${club(save, t.club).abbr} ${t.kind === "release" ? "release" : t.kind === "sign" ? "sign" : "claim"} ${name(t.card)}${t.kind !== "release" && t.drop ? `, drop ${name(t.drop)}` : ""}`;
            status = t.note === TAKEN_BACK ? "taken back" : "status" in t && t.status ? STATUS[t.status]! : (save.done ?? []).includes(t.id) ? "done" : "pending";
          }
          return <tr key={t.id}><td>{t.day + 1}</td><td className="l">{text}{t.note && t.note !== TAKEN_BACK ? <div className="muted small">{t.note}</div> : null}</td><td className="l">{status}</td></tr>;
        })}
      </tbody>
    </table></div>
  );
}
