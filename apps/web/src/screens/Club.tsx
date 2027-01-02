/**
 * My club: the roster with this season's stats and how much of each player's
 * real playing time is used, plus lineup, rotation and bullpen moves.
 */
import { RecordSplits } from "../ui/Record.js";
import { useMemo, useState } from "react";
import { isPitcher, outsBudget, paBudget, type Card } from "@prime/draft";
import { table } from "@prime/season";
import { useGame } from "../App.js";
import { homeClub, runs } from "../online/merge.js";
import { applyDepth, swapSlots } from "../game/league.js";
import { parkName } from "../game/parks.js";
import { placeLabel } from "../data/places.js";
import { whole } from "../game/format.js";
import { fits, payroll, clubCards, slotsFor, usageOf, yearTag } from "../game/rules.js";
import { avg, era, fmtIp, obp, rate3, slg, whip } from "../game/stats.js";
import { runLine } from "../game/skippers.js";
import { Hand, Meter, Pennant, Seg, Sheet, money } from "../ui/kit.js";
import { mergeSides, SplitsTable } from "../ui/Splits.js";
import { Gate } from "../ui/Gate.js";
import { RadioCard } from "../ui/Radio.js";
import { Press } from "../ui/Press.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { PlayerSeason } from "../ui/PlayerSeason.js";
import { KeepButton } from "../ui/KeepButton.js";
import { clubSeason } from "../game/room.js";
import { RatingChips, useRatings } from "../ui/Ratings.js";
import { MyRivals } from "../ui/Rivals.js";
import { studioAt } from "./Studio.js";

const GROUP_NAME: Record<string, string> = { lineup: "Lineup", bench: "Bench", rotation: "Rotation", closer: "Closer", bullpen: "Bullpen" };

export function Club() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const ratings = useRatings();
  const [idx, setIdx] = useState(() => homeClub(save, g.account?.id));
  const [move, setMove] = useState<string | null>(null);
  const [card, setCard] = useState<{ card: Card; who: string } | null>(null);
  const [splitSide, setSplitSide] = useState<"bat" | "pit">("bat");
  const club = save.clubs[idx]!;
  const s = save.settings;
  const slots = useMemo(() => slotsFor(s, club), [s, club]);
  // October has numbers of its own (D-205): a club that plays in it can look at either. The page used to change over for
  // everyone, so a club that missed the playoffs saw zeros from the last game of the season to the next Opening Day.
  const [oct, setOct] = useState(false);
  const inPost = !!save.season?.games.length && !!save.post?.state.games.some((x) => x.home === club.id || x.away === club.id);
  const st = save.post && ((oct && inPost) || !save.season?.games.length) ? save.post.state : save.season;
  const reg = save.season;
  const usage = usageOf(s);
  const canMove = runs(save, club, g.account?.id) && save.phase !== "done";
  const rec = reg ? table(reg).find((r) => r.club === club.id) : undefined;
  const cards = clubCards(club, pool);
  const names = useMemo(() => Object.fromEntries(save.clubs.map((c) => [c.id, c.name])), [save.clubs]);
  // Share of the schedule played: the on-pace tick on each playing-time meter.
  const pace = rec && s.season.games > 0 ? Math.min(1, (rec.w + rec.l) / s.season.games) : 0;

  const tap = (slotId: string) => {
    if (!canMove) return;
    if (!move) { setMove(slotId); return; }
    if (move === slotId) { setMove(null); return; }
    const a = club.slots[move] ? pool.byId.get(club.slots[move]!) : undefined, b = club.slots[slotId] ? pool.byId.get(club.slots[slotId]!) : undefined;
    const sa = slots.find((x) => x.id === move)!, sb = slots.find((x) => x.id === slotId)!;
    if ((a && !fits(a, sb)) || (b && !fits(b, sa))) { g.toast(`${a && !fits(a, sb) ? a.name : b!.name} can't play ${a && !fits(a, sb) ? sb.label : sa.label}.`); setMove(null); return; }
    let next = swapSlots(save, idx, move, slotId);
    if (save.phase !== "build") next = applyDepth(next, idx, pool);
    g.commit(next);
    g.toast(save.phase === "build" ? "Swapped." : "Swapped. It takes effect from the next game.");
    setMove(null);
  };

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div className="row">
          <Pennant color={club.color} abbr={club.abbr} logo={club.logo} />
          <div>
            <h1 style={{ fontSize: "clamp(28px,5vw,44px)" }}>{club.name}</h1>
            <div className="muted small">{runLine(save, club, pool)}{club.home ? ` · ${placeLabel(club.home)}` : ""} · {parkName(club.park)} · payroll {money(payroll(cards))}{rec ? whole(` · ${rec.w}-${rec.l}, ${rec.rs} RS ${rec.ra} RA`) : ""}</div>
          </div>
        </div>
        {save.phase !== "build" && save.season && runs(save, club, g.account?.id) && <KeepButton key={club.id} make={() => clubSeason(save, pool, club.id)} />}
        {runs(save, club, g.account?.id) && !club.real && <button className="btn small" onClick={() => g.go("studio")}>Club builder</button>}
        <select aria-label="Club" value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setMove(null); }} style={{ width: "auto", maxWidth: 260 }}>
          {save.clubs.map((c, i) => <option key={c.id} value={i}>{runs(save, c, g.account?.id) ? "★ " : ""}{c.name}{save.online && c.uid && !runs(save, c, g.account?.id) ? ` (${c.manager})` : ""}</option>)}
        </select>
      </div>
      <Press save={save} club={club} />
      {canMove && <p className="muted">{move ? `Moving ${slots.find((x) => x.id === move)?.label}: tap the spot he goes to, or his own spot again to leave him there.` : "To swap two players, tap one's spot (C, SS, SP1), then the other's: bench to lineup, bullpen to rotation, closer and setup."}</p>}
      {usage && <p className="help">Playing time: each card can play about {Math.round(usage.cap * 100)}% of his real season's PA or innings, at a 162-game pace (short old schedules scale up; at most 750 PA or 260 IP before the cap). The tick on each bar is where he'd be on an even pace; past it, he's running hot and the manager rests him more.</p>}

      {inPost && <div className="seg" role="group" aria-label="Which games the numbers are from" style={{ marginTop: 12 }}>
        <button type="button" aria-pressed={!oct} onClick={() => setOct(false)}>Season</button>
        <button type="button" aria-pressed={oct} onClick={() => setOct(true)}>Playoffs</button>
      </div>}
      {(["lineup", "bench", "rotation", "closer", "bullpen"] as const).map((grp) => {
        const list = slots.filter((x) => x.group === grp);
        if (!list.length) return null;
        const pitching = grp !== "lineup" && grp !== "bench";
        return (
          <section key={grp} style={{ marginTop: 12 }}>
            <div className="groupname">{GROUP_NAME[grp]}</div>
            <div className="scroll">
              <table className="t">
                <thead>
                  <tr>
                    <th className="l">Spot</th><th className="l">Player</th>{ratings && <th className="l">Ratings</th>}<th className="l" style={{ minWidth: 120 }}>Playing time</th>
                    {pitching ? <><th>G</th><th>GS</th><th>W-L</th><th>SV</th><th>IP</th><th>ERA</th><th>WHIP</th><th>K</th></> : <><th>G</th><th>PA</th><th>AVG</th><th>OBP</th><th>SLG</th><th>HR</th><th>RBI</th><th>SB</th></>}
                  </tr>
                </thead>
                <tbody>
                  {list.map((sl) => {
                    const c = club.slots[sl.id] ? pool.byId.get(club.slots[sl.id]!) : undefined;
                    const sid = c ? `${c.id}@${club.id}` : "";
                    const b = st?.bat[sid], p = st?.pit[sid], u = reg?.use[sid];
                    const showPit = pitching || (c && isPitcher(c) && c.pos === "P");
                    const budget = c && usage ? (showPit ? outsBudget(c, usage) : paBudget(c, usage)) : 0;
                    const used = u ? (showPit ? u.outs : u.pa) : 0;
                    return (
                      <tr key={sl.id} className={move === sl.id ? "me" : ""}>
                        <td className="l">{canMove ? <button className={`btn small spot${move && move !== sl.id ? " here" : ""}`} onClick={() => tap(sl.id)} aria-pressed={move === sl.id} aria-label={!move ? `Move ${c?.name ?? "the open spot"} from ${sl.label}` : move === sl.id ? `Leave ${c?.name ?? "the open spot"} at ${sl.label}` : `Swap with ${c?.name ?? "the open spot"} at ${sl.label}`}>{sl.label}</button> : sl.label}</td>
                        <td className="name">{c ? <><button className="rowname" onClick={() => setCard({ card: c, who: sid })}><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={showPit ? "pit" : "bat"} />{c.name} <span className="muted" style={{ fontWeight: 400, whiteSpace: "nowrap" }}>{yearTag(c)}</span></button>{reg && (reg.injured?.[sid]?.until ?? -1) > (reg.schedule[reg.next]?.day ?? Infinity) ? <span className="tag" style={{ marginLeft: 6, color: "var(--seam)" }} title={reg.injured![sid]!.what}>IL</span> : null}</> : <span className="muted">Open</span>}</td>
                        {ratings && <td className="l ratecol">{c && <RatingChips card={c} role={showPit ? "pit" : "bat"} />}</td>}
                        <td className="l">{c && budget > 0 ? <><Meter value={used} max={budget} mark={pace * budget} label={`${used} of ${Math.round(budget)} ${showPit ? "outs" : "PA"}`} /><span className="help" style={{ margin: 0 }}>{showPit ? `${fmtIp(used)} of ${fmtIp(Math.round(budget))} IP` : `${used} of ${Math.round(budget)} PA`}</span></> : <span className="muted">{usage ? "–" : "No cap"}</span>}</td>
                        {showPit ? <><td>{p?.G ?? 0}</td><td>{p?.GS ?? 0}</td><td>{p ? `${p.W}-${p.L}` : "0-0"}</td><td>{p?.SV ?? 0}</td><td>{fmtIp(p?.outs ?? 0)}</td><td>{p?.outs ? era(p).toFixed(2) : "–"}</td><td>{p?.outs ? whip(p).toFixed(2) : "–"}</td><td>{p?.SO ?? 0}</td></>
                          : <><td>{b?.G ?? 0}</td><td>{b?.PA ?? 0}</td><td>{b?.AB ? rate3(avg(b)) : "–"}</td><td>{b?.PA ? rate3(obp(b)) : "–"}</td><td>{b?.AB ? rate3(slg(b)) : "–"}</td><td>{b?.HR ?? 0}</td><td>{b?.RBI ?? 0}</td><td>{b?.SB ?? 0}</td></>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {reg && <RecordSplits st={reg} club={club.id} pool={pool} names={names} />}
      <Gate save={save} st={reg} club={club} rec={rec} />
      <RadioCard save={save} club={club} cards={data.season} {...(runs(save, club, g.account?.id) && !club.real ? { onEdit: () => { studioAt("Radio"); g.go("studio"); } } : {})} />
      <MyRivals key={club.id} save={save} ci={idx} edit={runs(save, club, g.account?.id)} onSave={(s) => g.commit(s)} />
      {st?.splits && (
        <section style={{ marginTop: 16 }}>
          <div className="spread">
            <div className="groupname">Club splits</div>
            <Seg label="Club splits" value={splitSide} onChange={setSplitSide} options={[{ value: "bat", label: "Hitting" }, { value: "pit", label: "Pitching" }]} />
          </div>
          <SplitsTable team pitcher={splitSide === "pit"} side={mergeSides(Object.entries(st.splits).filter(([k]) => k.endsWith(`@${club.id}`)).map(([, v]) => v[splitSide]))} />
        </section>
      )}
      {card && <Sheet bare={save.phase === "build"} title={`${card.card.name} · ${card.card.year}`} onClose={() => setCard(null)}>{save.phase === "build" ? <PlayerCard card={card.card} settings={s} teams={data.teams} pool={pool} /> : <PlayerSeason card={card.card} who={card.who} />}</Sheet>}
      <div style={{ height: 24 }} />
    </div>
  );
}
