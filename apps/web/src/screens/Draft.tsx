/**
 * The draft room (Standard's open draft): take as long as you like. Pick a
 * spot, search the whole pool, read the card, sign him; drop, swap and re-sign
 * until Opening Day. The cap bar and the checklist say what's left to do.
 */
import { useMemo, useState } from "react";
import { isHitter, isPitcher, pacePa, paceOuts, STYLES, styleById, ORDER_STYLES, type Card, type SlotPos, type SortKey } from "@prime/draft";
import { useGame } from "../App.js";
import { canStart, cpuBuild, fillClub, setSlot, startSeason, swapSlots, updateClub, abbr as makeAbbr } from "../game/league.js";
import { PENNANTS, type ClubSave } from "../game/model.js";
import { parkName } from "../game/parks.js";
import { clubCards, fits, legality, payroll, slotsFor, takenElsewhere } from "../game/rules.js";
import { ParkPicker } from "../ui/ParkPicker.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { Confirm, Grade, Meter, Pennant, Seg, Sheet, money } from "../ui/kit.js";
import { validateClubName } from "@prime/league";

const r3 = (x?: number) => (x === undefined ? "–" : x.toFixed(3).replace(/^0/, ""));
const GROUP_NAME: Record<string, string> = { lineup: "Lineup", bench: "Bench", rotation: "Rotation", closer: "Closer", bullpen: "Bullpen" };
const POS_FILTERS: { v: SlotPos | "any"; label: string }[] = [
  { v: "any", label: "All" }, { v: "C", label: "C" }, { v: "1B", label: "1B" }, { v: "2B", label: "2B" }, { v: "3B", label: "3B" }, { v: "SS", label: "SS" },
  { v: "LF", label: "LF" }, { v: "CF", label: "CF" }, { v: "RF", label: "RF" }, { v: "SP", label: "SP" }, { v: "RP", label: "RP" },
];
const WILD = [{ value: 0.15, label: "By the book" }, { value: 0.4, label: "Some flair" }, { value: 0.85, label: "Wild" }];

export function line(c: Card): string {
  if (isPitcher(c) && (c.pos === "P") && c.pline) return `${c.pline.era?.toFixed(2) ?? "–"} ERA · ${Math.round(c.ip ?? 0)} IP · ${c.pline.so ?? 0} K`;
  if (c.line) return `${r3(c.line.avg)}/${r3(c.line.obp)}/${r3(c.line.slg)} · ${c.line.hr ?? 0} HR`;
  return "";
}

export function Draft() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [idx, setIdx] = useState(save.active);
  const club = save.clubs[idx]!;
  const s = save.settings;
  const build = save.phase === "build";
  const mine = club.human && build;
  const slots = useMemo(() => slotsFor(s), [s]);
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pos, setPos] = useState<SlotPos | "any">("any");
  const [sort, setSort] = useState<SortKey>("war");
  const [afford, setAfford] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [style, setStyle] = useState(club.style);
  const [wild, setWild] = useState(0.4);
  const [ask, setAsk] = useState<null | "clear" | "start">(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [parkOpen, setParkOpen] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);

  const cards = clubCards(club, pool);
  const pay = payroll(cards);
  const open = slots.filter((x) => !club.slots[x.id] || !pool.byId.has(club.slots[x.id]!));
  const left = s.economy.cap - pay;
  const pa = Math.round(cards.filter(isHitter).reduce((t, c) => t + pacePa(c), 0));
  const ip = Math.round(cards.filter(isPitcher).reduce((t, c) => t + paceOuts(c), 0) / 3);
  const checks = legality(save, idx, pool);
  const selSlot = slots.find((x) => x.id === sel) ?? null;
  const taken = useMemo(() => takenElsewhere(save, idx), [save, idx]);
  const ownPeople = new Set(cards.map((c) => c.person));

  const results = useMemo(() => {
    const positions = selSlot ? (selSlot.pos === "BN" ? undefined : [selSlot.pos]) : pos === "any" ? undefined : [pos];
    const role = selSlot?.pos === "BN" ? "hitter" as const : undefined;
    const r = pool.search({ text: text.trim() || undefined, positions, role, excludePersons: taken.size ? taken : undefined, salaryMax: afford ? Math.max(s.economy.minSalary, left + (selSlot && club.slots[selSlot.id] ? pool.byId.get(club.slots[selSlot.id]!)?.salary ?? 0 : 0)) : undefined }, sort, 600);
    const list = selSlot ? r.cards.filter((c) => fits(c, selSlot)) : r.cards;
    return { cards: list.slice(0, 250), understood: r.understood, total: list.length };
  }, [pool, text, pos, sort, afford, selSlot, taken, left, s.economy.minSalary, club.slots]);

  const commit = (next: typeof save) => g.commit(next);
  const whyNot = (c: Card): string | null => {
    if (taken.has(c.person)) return "Another club has him (one club per player in this league).";
    if (s.pool.duplicates !== "allowed" && ownPeople.has(c.person) && !cards.some((x) => x.id === c.id)) return "You already have another season of him. One per club.";
    return null;
  };
  const place = (c: Card, slotId: string) => {
    const dupe = cards.find((x) => x.person === c.person);
    let next = save;
    // Re-signing a different season of a player on the roster replaces it.
    if (dupe && s.pool.duplicates !== "allowed") {
      const at = Object.entries(club.slots).find(([, id]) => id === dupe.id)?.[0];
      if (at) next = setSlot(next, idx, at, null);
    }
    next = setSlot(next, idx, slotId, c.id);
    commit(next);
    g.toast(`${c.name} '${String(c.year).slice(2)} signed at ${slots.find((x) => x.id === slotId)?.label}.`);
    setCard(null);
    const nextOpen = slots.find((x) => x.id !== slotId && !next.clubs[idx]!.slots[x.id]);
    setSel(nextOpen?.id ?? null);
  };
  const fill = () => {
    const r = fillClub(save, idx, pool, data.teams, { styles: [{ id: style }], wildness: wild, fill: open.map((x) => x.id), seed: `${save.seed}:${club.id}:${Date.now()}` });
    commit(updateClub(save, idx, { slots: r.club.slots, style }));
    setNotes(r.notes);
    g.toast(open.length ? `Filled ${open.length} spot${open.length === 1 ? "" : "s"} in the ${styleById(style).name} style.` : "Nothing open to fill.");
  };
  const start = () => {
    if (humanProblems.length) return;
    const ready = cpuBuild(save, pool, data.teams);
    const cs = canStart(ready, pool);
    if (!cs.ok) { g.toast(`Can't start yet: ${cs.problems[0]!.club} - ${cs.problems[0]!.issues[0]}`); return; }
    commit(startSeason(ready, pool, data));
    g.go("season");
  };
  const startCheck = canStart(save, pool);
  const humanProblems = startCheck.problems.filter((p) => save.clubs.find((c) => c.name === p.club)?.human);

  const slotFor = (c: Card) => Object.entries(club.slots).find(([, id]) => id === c.id)?.[0];
  const fitting = (c: Card) => slots.filter((x) => fits(c, x));

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div className="row">
          <Pennant color={club.color} abbr={club.abbr} />
          <div>
            <h1 style={{ fontSize: "clamp(28px,5vw,44px)" }}>{club.name}</h1>
            <div className="muted small">{club.manager} · {parkName(club.park)}{club.home ? ` · ${club.home.name}${club.home.state ? `, ${club.home.state}` : ""}` : ""}</div>
          </div>
        </div>
        <div className="row">
          <label className="label" htmlFor="clubpick" style={{ margin: 0 }}>Club</label>
          <select id="clubpick" value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setSel(null); }} style={{ width: "auto", maxWidth: 260 }}>
            {save.clubs.map((c, i) => <option key={c.id} value={i}>{c.human ? "★ " : ""}{c.name}</option>)}
          </select>
          {club.human && <button className="btn" onClick={() => setSettingsOpen(true)}>Club settings</button>}
        </div>
      </div>
      {!build && <div className="note">The season has started: rosters are locked. Lineup and rotation changes are on My club.</div>}
      {build && !club.human && <div className="note">A CPU club ({styleById(club.style).name}). You're looking; you can't change it.</div>}
      {build && club.human && <p className="muted" style={{ margin: "6px 0 0" }}>No clock, no deadline. Build at your own pace: sign, drop and swap as often as you like until the season starts. {s.pool.duplicates === "perClub" ? "Rivals can have the same players; you just can't carry one twice." : s.pool.duplicates === "perLeague" ? "Each player can be on one club only." : "Anything goes: even two seasons of one player."}</p>}

      <div className="capbar" style={{ marginTop: 12 }} aria-label="Payroll and playing time">
        <div><div className="k">Payroll</div><div className={`v ${pay > s.economy.cap ? "bad" : ""}`}>{money(pay)}</div><div className="s">of a {money(s.economy.cap)} {s.economy.capType} cap</div></div>
        <div><div className="k">Left</div><div className={`v ${left < 0 ? "bad" : ""}`}>{money(Math.abs(left))}{left < 0 ? " over" : ""}</div><div className="s">{open.length ? `${money(Math.max(0, left) / open.length)} per open spot` : "Roster full"}</div></div>
        <div><div className="k">Roster</div><div className="v">{slots.length - open.length}/{slots.length}</div><div className="s">{open.length ? `${open.length} open` : "Every spot filled"}</div></div>
        {s.roster.minRealPa > 0 && <div><div className="k">Real PA</div><Meter value={pa} max={Math.max(pa, s.roster.minRealPa * 1.25)} mark={s.roster.minRealPa} label={`${pa} of ${s.roster.minRealPa} real PA`} /><div className="s">{pa.toLocaleString("en-US")} / {s.roster.minRealPa.toLocaleString("en-US")}</div></div>}
        {s.roster.minRealIp > 0 && <div><div className="k">Real IP</div><Meter value={ip} max={Math.max(ip, s.roster.minRealIp * 1.25)} mark={s.roster.minRealIp} label={`${ip} of ${s.roster.minRealIp} real IP`} /><div className="s">{ip.toLocaleString("en-US")} / {s.roster.minRealIp.toLocaleString("en-US")}</div></div>}
      </div>

      <div className="room">
        <section aria-label="Player search">
          <div className="tabs" role="tablist"><button role="tab" aria-selected="true">{selSlot ? `Players for ${selSlot.label}` : "All players"}</button></div>
          <div className="stack">
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder='Try "1986 red sox", "Gibson", "1927", "negro leagues"' aria-label="Search players" />
            {selSlot ? (
              <div className="row"><span className="tag">Showing who can play {selSlot.label}</span><button className="btn small" onClick={() => setSel(null)}>Show everyone</button></div>
            ) : (
              <div className="row" role="group" aria-label="Position">
                {POS_FILTERS.map((p) => <button key={p.v} className="chip" aria-pressed={pos === p.v} onClick={() => setPos(p.v)}>{p.label}</button>)}
              </div>
            )}
            <div className="row">
              <Seg label="Sort" value={sort} onChange={setSort} options={[{ value: "war", label: "Best" }, { value: "value", label: "Bargains" }, { value: "salary", label: "Price" }, { value: "year", label: "Year" }, { value: "name", label: "Name" }]} />
              <label className="check"><input type="checkbox" checked={afford} onChange={(e) => setAfford(e.target.checked)} />Only what I can afford</label>
            </div>
            {results.understood && <p className="help" style={{ margin: 0 }}>{results.understood} · {results.total >= 600 ? "600+" : results.total} players</p>}
          </div>
          <div className="results" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th className="l">Player</th><th>Pos</th><th>OVR</th><th>Value</th><th>Salary</th><th className="l">Real season</th></tr></thead>
              <tbody>
                {results.cards.map((c) => {
                  const on = slotFor(c);
                  const t = c.team ?? c.stints[0]?.[0] ?? "";
                  return (
                    <tr key={c.id} className={on ? "me" : ""} onClick={() => setCard(c)} style={{ cursor: "pointer" }}>
                      <td className="name"><button style={{ all: "unset", cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setCard(c); }}>{c.name}</button> <span className="muted" style={{ fontWeight: 400 }}>{c.year} {t}</span></td>
                      <td>{c.pos}{c.twoWay ? "/P" : ""}</td>
                      <td><Grade g={c.ovr} /></td>
                      <td>{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)}</td>
                      <td className="price">{money(c.salary)}</td>
                      <td className="l">{line(c)}</td>
                    </tr>
                  );
                })}
                {!results.cards.length && <tr><td colSpan={6} className="l" style={{ padding: 16, fontFamily: "var(--read)" }}>Nobody matches. Loosen a filter{afford ? " or turn off Only what I can afford" : ""}.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Your roster">
          {mine && (
            <div className="card flat" style={{ marginBottom: 12 }}>
              <div className="spread"><b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Auto-fill</b><span className="help" style={{ margin: 0 }}>Fills only the open spots. Your picks stay.</span></div>
              <div className="row" style={{ marginTop: 8 }}>
                <select aria-label="Style" value={style} onChange={(e) => setStyle(e.target.value)} style={{ flex: "1 1 160px", width: "auto" }}>
                  {STYLES.map((x) => <option key={x.id} value={x.id}>{x.name}: {x.tagline}</option>)}
                </select>
                <Seg label="Wildness" value={wild} onChange={setWild} options={WILD} />
              </div>
              <p className="help">{styleById(style).help}</p>
              <div className="row">
                <button className="btn go" onClick={fill} disabled={!open.length}>Fill {open.length || ""} open spot{open.length === 1 ? "" : "s"}</button>
                <button className="btn warn" onClick={() => setAsk("clear")} disabled={!cards.length}>Clear roster</button>
              </div>
              {notes.length > 0 && <ul className="help" style={{ margin: "8px 0 0", paddingLeft: 18 }}>{notes.slice(0, 4).map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          )}
          {(["lineup", "bench", "rotation", "closer", "bullpen"] as const).map((grp) => {
            const list = slots.filter((x) => x.group === grp);
            if (!list.length) return null;
            return (
              <div key={grp}>
                <div className="groupname">{GROUP_NAME[grp]}</div>
                <div className="slots">
                  {list.map((sl) => {
                    const c = club.slots[sl.id] ? pool.byId.get(club.slots[sl.id]!) : undefined;
                    return (
                      <div key={sl.id} className={`slot ${c ? "" : "empty"} ${sel === sl.id ? "sel" : ""}`}>
                        <span className="pos">{sl.label}</span>
                        <button className="who" onClick={() => (c ? setCard(c) : mine && setSel(sel === sl.id ? null : sl.id))} aria-label={c ? `${c.name}, ${sl.label}: open card` : `Open spot ${sl.label}${mine ? ": find a player" : ""}`}>
                          {c ? <><b>{c.name} <span className="muted" style={{ fontWeight: 400 }}>'{String(c.year).slice(2)} {c.team ?? c.stints[0]?.[0]}</span></b><span>{line(c)}</span></> : <><b>{mine ? "Open: tap to find a player" : "Open"}</b><span>{mine ? "Shows who can play here" : ""}</span></>}
                        </button>
                        <span className="end">
                          {c && <span className="price">{money(c.salary)}</span>}
                          {mine && c && <button className="btn small icon" aria-label={`Find a replacement for ${sl.label}`} title="Replace" onClick={() => setSel(sl.id)}>⇄</button>}
                          {mine && c && <button className="btn small icon warn" aria-label={`Drop ${c.name}`} title="Drop" onClick={() => commit(setSlot(save, idx, sl.id, null))}>✕</button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="card flat" style={{ marginTop: 16 }}>
            <b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Checklist</b>
            <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
              {checks.map((x) => (
                <li key={x.label} className={`note ${x.ok ? "ok" : x.hard ? "err" : "warn"}`} style={{ margin: "6px 0" }}>
                  <b>{x.ok ? "✓" : x.hard ? "✗" : "!"} {x.label}</b><br /><span className="small">{x.detail}</span>
                </li>
              ))}
            </ul>
          </div>
          {build && (
            <div className="board" style={{ marginTop: 16 }}>
              <div className="px">Opening Day</div>
              <p style={{ margin: "6px 0 10px" }}>{humanProblems.length ? `${humanProblems.map((p) => p.club).join(" and ")} ${humanProblems.length === 1 ? "isn't" : "aren't"} ready yet. Finish the checklist${humanProblems.length > 1 ? "s" : ""}, or let auto-fill do it.` : "Every club is legal. When you start, rosters lock for the season."}</p>
              <button className="btn big" onClick={() => setAsk("start")} disabled={humanProblems.length > 0}>Start the season</button>
            </div>
          )}
        </section>
      </div>

      {card && (
        <Sheet title={`${card.name} · ${card.year}`} onClose={() => setCard(null)}>
          <PlayerCard card={card} settings={s} teams={data.teams} actions={mine ? <CardActions card={card} /> : undefined} />
        </Sheet>
      )}
      {settingsOpen && <ClubSettings club={club} onClose={() => setSettingsOpen(false)} onSave={(patch) => { commit(updateClub(save, idx, patch)); setSettingsOpen(false); }} onPark={() => setParkOpen(true)} others={save.clubs.filter((_, i) => i !== idx).map((c) => c.name)} />}
      {parkOpen && <ParkPicker value={club.park} onClose={() => setParkOpen(false)} onPick={(park) => { commit(updateClub(save, idx, { park })); g.toast(`Home park: ${parkName(park)}.`); }} />}
      {ask === "clear" && <Confirm title="Clear the roster?" body="Every player leaves the club. You can rebuild or auto-fill right after." yes="Clear it" danger onYes={() => { commit(updateClub(save, idx, { slots: {} })); setAsk(null); }} onNo={() => setAsk(null)} />}
      {ask === "start" && <Confirm title="Start the season?" body={<>Rosters lock for the whole season. {save.clubs.filter((c) => !c.human).length} CPU clubs will finish any open spots. {s.season.games} games, then the playoffs.</>} yes="Play ball" onYes={() => { setAsk(null); start(); }} onNo={() => setAsk(null)} />}
    </div>
  );

  function CardActions({ card: c }: { card: Card }) {
    const on = slotFor(c);
    const why = whyNot(c);
    if (on) return <><span className="tag">On your roster: {slots.find((x) => x.id === on)?.label}</span><button className="btn warn" onClick={() => { commit(setSlot(save, idx, on, null)); setCard(null); }}>Drop</button></>;
    if (why) return <span className="note warn" style={{ margin: 0 }}>{why}</span>;
    const fitsSel = selSlot && fits(c, selSlot);
    const opens = fitting(c).filter((x) => !club.slots[x.id]);
    const fulls = fitting(c).filter((x) => club.slots[x.id]);
    const over = c.salary - (fitsSel && club.slots[selSlot!.id] ? pool.byId.get(club.slots[selSlot!.id]!)?.salary ?? 0 : 0) > left + 1e-9 && s.economy.capType === "hard";
    return (
      <div className="stack" style={{ width: "100%" }}>
        {over && <div className="note warn" style={{ margin: 0 }}>He'd put you {money(c.salary - left)} over the cap. You can still sign him and make room later.</div>}
        <div className="row">
          {fitsSel && <button className="btn go" onClick={() => place(c, selSlot!.id)}>{club.slots[selSlot!.id] ? "Replace" : "Sign"} at {selSlot!.label}</button>}
          {opens.filter((x) => x.id !== sel).slice(0, 4).map((x) => <button key={x.id} className="btn" onClick={() => place(c, x.id)}>Sign at {x.label}</button>)}
          {!fitsSel && !opens.length && fulls.slice(0, 3).map((x) => <button key={x.id} className="btn" onClick={() => place(c, x.id)}>Replace {pool.byId.get(club.slots[x.id]!)?.name} ({x.label})</button>)}
          {!fitting(c).length && <span className="muted">No spot on this roster fits him.</span>}
        </div>
      </div>
    );
  }
}

function ClubSettings({ club, onClose, onSave, onPark, others }: { club: ClubSave; onClose: () => void; onSave: (p: Partial<ClubSave>) => void; onPark: () => void; others: string[] }) {
  const [name, setName] = useState(club.name);
  const [ab, setAb] = useState(club.abbr);
  const [color, setColor] = useState(club.color);
  const [order, setOrder] = useState(club.orderStyle);
  const [t, setT] = useState(club.tactics);
  const err = validateClubName(name, others);
  return (
    <Sheet title="Club settings" onClose={onClose}>
      <div className="stack">
        <div><label className="label" htmlFor="cn">Club name</label><input id="cn" type="text" value={name} maxLength={32} onChange={(e) => { setName(e.target.value); setAb(makeAbbr(e.target.value)); }} />{err && <div className="note err">{err}</div>}</div>
        <div><label className="label" htmlFor="ca">Scoreboard letters</label><input id="ca" type="text" value={ab} maxLength={4} onChange={(e) => setAb(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} style={{ maxWidth: 120 }} /></div>
        <div>
          <span className="label">Pennant</span>
          <div className="row">{PENNANTS.map((_, i) => <button key={i} className="chip" aria-pressed={color === i} aria-label={`Color ${i + 1}`} onClick={() => setColor(i)}><Pennant color={i} abbr={ab} /></button>)}</div>
        </div>
        <div className="spread"><div><span className="label">Home park</span>{parkName(club.park)}</div><button className="btn" onClick={onPark}>Change park</button></div>
        <div>
          <span className="label">Batting order</span>
          <Seg label="Batting order" value={order} onChange={setOrder} options={ORDER_STYLES.map((o) => ({ value: o.id, label: o.name }))} />
          <p className="help">{ORDER_STYLES.find((o) => o.id === order)?.help}</p>
        </div>
        <Tactic label="Hook" help="How soon your manager pulls a tiring starter. Quick saves arms and leans on the bullpen." value={t.hook} min={0.8} max={1.2} step={0.05} lo="Quick" hi="Long leash" onChange={(v) => setT({ ...t, hook: v })} />
        <Tactic label="Steals" help="How often runners go. The sim uses each runner's real speed and success rate." value={t.steal} min={0} max={2} step={0.1} lo="Station to station" hi="Run wild" onChange={(v) => setT({ ...t, steal: v })} />
        <Tactic label="Bunts" help="Sacrifice bunts with a runner on and nobody out." value={t.bunt} min={0} max={0.15} step={0.01} lo="Never" hi="Small ball" onChange={(v) => setT({ ...t, bunt: v })} />
        <div className="row"><button className="btn go" disabled={!!err} onClick={() => onSave({ name: name.trim(), abbr: ab || makeAbbr(name), color, orderStyle: order, tactics: t })}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Sheet>
  );
}

function Tactic(p: { label: string; help: string; value: number; min: number; max: number; step: number; lo: string; hi: string; onChange: (v: number) => void }) {
  return (
    <div className="sl">
      <span className="label">{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} aria-label={p.label} />
      <output>{p.value.toFixed(2)}</output>
      <span className="help" style={{ gridColumn: "1/-1", marginTop: 0, display: "flex", justifyContent: "space-between" }}><span>{p.lo}</span><span>{p.hi}</span></span>
      <span className="help" style={{ gridColumn: "1/-1", marginTop: 0 }}>{p.help}</span>
    </div>
  );
}
