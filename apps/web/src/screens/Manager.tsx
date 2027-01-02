/**
 * The manager's office (D-105): how your club is run, game to game and inside
 * each game. Every section starts on "Recommended" (the CPU manager's call)
 * and anything you set by hand overrides just that part.
 */
import { useMemo, useState } from "react";
import { battingOrder, defRuns, fieldPositions, isHitter, ORDER_STYLES, type Card, type Pos } from "@prime/draft";
import { DEFAULT_MANAGER, type BullpenRole, type ManagerSettings } from "@prime/engine";
import type { ManagerPlan } from "@prime/season";
import { useGame } from "../App.js";
import { homeClub, runs } from "../online/merge.js";
import { applyDepth, swapSlots, updateClub } from "../game/league.js";
import type { ClubSave, LeagueSave } from "../game/model.js";
import { slotsFor } from "../game/rules.js";
import { Hand, Pennant, Seg, useSteady } from "../ui/kit.js";
import { RatingChips } from "../ui/Ratings.js";

type Plan = NonNullable<ClubSave["plan"]>;
type Tactics = ClubSave["tactics"];
type Tab = "strategy" | "lineup" | "bench" | "rest" | "pitching";

const r3 = (x?: number) => (x === undefined ? "–" : x.toFixed(3).replace(/^0/, ""));
const FIELD: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];

/** Strategy presets: whole philosophies in one tap. */
export const PHILOSOPHIES: { id: string; name: string; help: string; t: Partial<Tactics> }[] = [
  { id: "rec", name: "Recommended", help: "A typical modern manager: normal hook, steals when the runner is good, few bunts, matchups late.", t: { hook: 1, steal: 1, bunt: 0.02, pinchHit: 1, pinchRun: 1, defSubs: 1, matchups: 1, ibb: 1, closerMode: "save", pitchLimit: null } },
  { id: "analytics", name: "Analytics", help: "Quick hook, no bunts, the closer in the biggest spot, platoon matchups, almost no intentional walks.", t: { hook: 0.85, steal: 0.8, bunt: 0, pinchHit: 1.5, pinchRun: 1, defSubs: 1.5, matchups: 2, ibb: 0.3, closerMode: "leverage", pitchLimit: 105 } },
  { id: "oldschool", name: "Old school", help: "Starters finish what they start, the closer gets the ninth, bunts with a man on, the hunch over the matchup.", t: { hook: 1.2, steal: 1, bunt: 0.08, pinchHit: 0.7, pinchRun: 0.7, defSubs: 0.7, matchups: 0.3, ibb: 1.5, closerMode: "save", pitchLimit: null } },
  { id: "smallball", name: "Small ball", help: "Run, bunt, pinch-run: manufacture one run at a time.", t: { hook: 1, steal: 1.8, bunt: 0.12, pinchHit: 1, pinchRun: 2, defSubs: 1.5, matchups: 1, ibb: 1, closerMode: "save", pitchLimit: null } },
  { id: "hands", name: "Hands off", help: "Let them play: no pinch hitters or runners, no matchups, no defensive changes. Pitching changes only.", t: { hook: 1.1, steal: 1, bunt: 0, pinchHit: 0, pinchRun: 0, defSubs: 0, matchups: 0, ibb: 0, closerMode: "save", pitchLimit: null } },
];

const level = (v: number) => (v <= 0 ? "Never" : v < 0.6 ? "Rarely" : v < 0.9 ? "Less often" : v <= 1.1 ? "Normal" : v < 1.6 ? "Often" : "Aggressive");

export function Manager() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const mine = save.clubs.map((c, i) => ({ c, i })).filter((x) => runs(save, x.c, g.account?.id));
  const [idx, setIdx] = useState(() => homeClub(save, g.account?.id));
  const [tab, setTab] = useState<Tab>("strategy");
  const club = save.clubs[idx]!;
  const s = save.settings;
  const slots = useMemo(() => slotsFor(s, club), [s, club]);
  const card = (slot: string) => (club.slots[slot] ? pool.byId.get(club.slots[slot]!) : undefined);
  const lineup = slots.filter((x) => x.group === "lineup").map((x) => ({ slot: x.id, pos: x.pos as Pos, c: card(x.id) })).filter((x): x is { slot: string; pos: Pos; c: Card } => !!x.c);
  const bench = slots.filter((x) => x.group === "bench").map((x) => card(x.id)).filter((c): c is Card => !!c && isHitter(c));
  const rotation = slots.filter((x) => x.group === "rotation").map((x) => ({ slot: x.id, c: card(x.id) }));
  const pen = slots.filter((x) => x.group === "closer" || x.group === "bullpen").map((x) => ({ slot: x.id, c: card(x.id) })).filter((x): x is { slot: string; c: Card } => !!x.c);
  const plan: Plan = club.plan ?? {};
  const t: Tactics = club.tactics;
  const editable = runs(save, club, g.account?.id) && save.phase !== "done";

  const commit = (next: LeagueSave, msg = "Saved. It takes effect from the next game.") => { g.commit(next); g.toast(save.phase === "build" ? "Saved." : msg); };
  const setPlan = (patch: Partial<Plan>) => {
    const p: Plan = { ...plan, ...patch };
    for (const k of Object.keys(p) as (keyof Plan)[]) if (p[k] === undefined) delete p[k];
    let next = updateClub(save, idx, { plan: p });
    if (save.phase !== "build" && "roles" in patch) next = applyDepth(next, idx, pool);
    commit(next);
  };
  const setT = (patch: Partial<Tactics>) => commit(updateClub(save, idx, { tactics: { ...t, ...patch } }));

  if (!mine.length) return <div className="wrap section"><div className="card"><h2>No club of yours here</h2><p>Every club in this league is run by the CPU.</p></div></div>;

  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div className="row">
          <Pennant color={club.color} abbr={club.abbr} logo={club.logo} />
          <div>
            <h1 style={{ fontSize: "clamp(28px,5vw,44px)" }}>Manager's office</h1>
            <div className="muted small">{club.name} · {club.manager}</div>
          </div>
        </div>
        {mine.length > 1 && (
          <select aria-label="Club" value={idx} onChange={(e) => setIdx(Number(e.target.value))} style={{ width: "auto", maxWidth: 260 }}>
            {mine.map(({ c, i }) => <option key={c.id} value={i}>{c.name}</option>)}
          </select>
        )}
      </div>
      <p className="muted" style={{ marginTop: 6 }}>Everything starts on <b>Recommended</b>: the sim's manager makes the call. Change any part and your choice wins for that part only. Changes take effect from the next game.</p>
      <div className="tabs" role="tablist" style={{ marginTop: 8 }}>
        {([["strategy", "Strategy"], ["lineup", "Lineups"], ["bench", "Bench"], ["rest", "Rest"], ["pitching", "Pitching"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }}>
        {tab === "strategy" && <Strategy t={t} setT={setT} threeBatter={!!s.rules.threeBatterMin} />}
        {tab === "lineup" && <Lineups club={club} lineup={lineup} bench={bench} plan={plan} setPlan={setPlan} setStyle={(o) => commit(updateClub(save, idx, { orderStyle: o }))} />}
        {tab === "bench" && <Bench lineup={lineup} bench={bench} plan={plan} setPlan={setPlan} />}
        {tab === "rest" && <Rest lineup={lineup} plan={plan} setPlan={setPlan} save={save} club={club} fatigue={s.rules.fatigue} />}
        {tab === "pitching" && (
          <Pitching rotation={rotation} pen={pen} plan={plan} setPlan={setPlan}
            swap={(a, b) => { let next = swapSlots(save, idx, a, b); if (save.phase !== "build") next = applyDepth(next, idx, pool); commit(next); }} />
        )}
      </fieldset>
      <div style={{ height: 24 }} />
    </div>
  );
}

function Section(p: { title: string; auto?: boolean; onReset?: () => void; children: React.ReactNode; help?: string }) {
  return (
    <section className="card flat mgr" style={{ marginTop: 12 }}>
      <div className="spread">
        <h3>{p.title}</h3>
        {p.auto !== undefined && (p.auto ? <span className="tag rec">Recommended</span> : <button className="btn small" onClick={p.onReset}>Back to recommended</button>)}
      </div>
      {p.help && <p className="help" style={{ marginTop: 4 }}>{p.help}</p>}
      {p.children}
    </section>
  );
}

function Dial(p: { label: string; help: string; value: number; min?: number; max?: number; step?: number; words?: (v: number) => string; onChange: (v: number) => void }) {
  const min = p.min ?? 0, max = p.max ?? 2, step = p.step ?? 0.1;
  const st = useSteady<HTMLInputElement>();
  return (
    <div className="sl">
      <span className="label">{p.label}</span>
      <input ref={st.ref} type="range" min={min} max={max} step={step} value={p.value} onChange={(e) => { st.hold(); p.onChange(Number(e.target.value)); }} aria-label={p.label} />
      <output>{(p.words ?? level)(p.value)}</output>
      <span className="help" style={{ gridColumn: "1/-1", marginTop: 0 }}>{p.help}</span>
    </div>
  );
}

function Strategy({ t, setT, threeBatter }: { t: Tactics; setT: (p: Partial<Tactics>) => void; threeBatter: boolean }) {
  const v = <K extends keyof ManagerSettings>(k: K) => (t[k as keyof Tactics] ?? DEFAULT_MANAGER[k]) as ManagerSettings[K];
  const now = PHILOSOPHIES.find((ph) => Object.entries(ph.t).every(([k, x]) => (v(k as keyof ManagerSettings) ?? null) === x));
  return (
    <>
      <Section title="Philosophy" help="One tap sets every dial below. Fine-tune after.">
        <div className="row" style={{ marginTop: 8 }}>
          {PHILOSOPHIES.map((ph) => <button key={ph.id} className="chip" aria-pressed={now?.id === ph.id} onClick={() => setT(ph.t)}>{ph.name}</button>)}
        </div>
        <p className="help">{(now ?? PHILOSOPHIES[0]!).help}{now ? "" : " (Your own mix right now.)"}</p>
      </Section>
      <Section title="Pitching changes">
        <Dial label="Hook" help="How soon a tiring starter comes out. Quick saves his arm and leans on the bullpen; long rides him into the late innings." value={v("hook")} min={0.8} max={1.2} step={0.05} words={(x) => (x < 0.9 ? "Quick" : x > 1.1 ? "Long leash" : "Normal")} onChange={(x) => setT({ hook: x })} />
        <Dial label="Pitch limit" help="A hard ceiling on a starter's pitches, on top of the hook. Off lets the hook decide." value={v("pitchLimit") ?? 0} min={0} max={130} step={5} words={(x) => (x < 80 ? "Off" : `${x} pitches`)} onChange={(x) => setT({ pitchLimit: x < 80 ? null : x })} />
        <Dial label="Matchup relievers" help={`Late and close, bring a lefty for a dangerous lefty bat (or a righty for a righty).${threeBatter ? " This league has the three-batter minimum, so he stays for three or the inning." : ""}`} value={v("matchups")} onChange={(x) => setT({ matchups: x })} />
        <div>
          <span className="label">Closer</span>
          <Seg label="Closer" value={v("closerMode")} onChange={(x) => setT({ closerMode: x })} options={[{ value: "save", label: "Save situations" }, { value: "leverage", label: "Biggest spot" }]} />
          <p className="help">{v("closerMode") === "save" ? "The closer pitches the ninth with a lead of one to three runs." : "The closer also takes the eighth or ninth with the game tied or a run either way. He may be gone when the ninth comes."}</p>
        </div>
      </Section>
      <Section title="On offense">
        <Dial label="Steals" help="How often runners go. The sim uses each runner's real speed and success rate; a bad base stealer running often costs runs." value={v("steal")} onChange={(x) => setT({ steal: x })} />
        <Dial label="Sacrifice bunts" help="Bunting a runner over with nobody out. Pitchers bunt four times as often. Usually a small loss; sometimes it wins a game." value={v("bunt")} min={0} max={0.15} step={0.01} words={(x) => (x <= 0 ? "Never" : x < 0.04 ? "Rarely" : x < 0.09 ? "Sometimes" : "Small ball")} onChange={(x) => setT({ bunt: x })} />
        <Dial label="Pinch hitting" help="Hit for the pitcher when his day is done, and late in close games send up a better bat for this pitcher. Only if the position stays covered." value={v("pinchHit")} onChange={(x) => setT({ pinchHit: x })} />
        <Dial label="Pinch running" help="From the eighth inning, a fast bench player runs for a slow one carrying the tying or go-ahead run." value={v("pinchRun")} onChange={(x) => setT({ pinchRun: x })} />
      </Section>
      <Section title="On defense">
        <Dial label="Defensive replacements" help="Late with a one-to-three-run lead, a better glove takes over. Fielding counts in this sim: a great defender turns hits into outs." value={v("defSubs")} onChange={(x) => setT({ defSubs: x })} />
        <Dial label="Intentional walks" help="Late and close with first base open, walk a slugger to face a much weaker hitter." value={v("ibb")} onChange={(x) => setT({ ibb: x })} />
        <label className="row" style={{ gap: 10, marginTop: 8, flexWrap: "nowrap", alignItems: "flex-start" }}>
          <input type="checkbox" checked={v("keepBackupC")} onChange={(e) => setT({ keepBackupC: e.target.checked })} style={{ width: 22, height: 22, flex: "none" }} />
          <span><b>Save the last catcher</b><br /><span className="help" style={{ margin: 0 }}>Don't pinch-hit or pinch-run with your only bench catcher before the ninth.</span></span>
        </label>
      </Section>
    </>
  );
}

function Lineups({ club, lineup, bench, plan, setPlan, setStyle }: {
  club: ClubSave; lineup: { slot: string; pos: Pos; c: Card }[]; bench: Card[]; plan: Plan; setPlan: (p: Partial<Plan>) => void; setStyle: (o: ClubSave["orderStyle"]) => void;
}) {
  const [hand, setHand] = useState<"R" | "L">("R");
  const g = useGame();
  const st = g.league?.season;
  // This season in the sim, by card: OPS and PA (D-157).
  const sim = (c: Card) => { const t = st?.bat[`${c.id}@${club.id}`]; if (!t || !t.PA) return null; const ob = (t.H + t.BB + t.HBP) / Math.max(1, t.AB + t.BB + t.HBP + t.SF), sl = (t.H + t["2B"] + 2 * t["3B"] + 3 * t.HR) / Math.max(1, t.AB); return { ops: ob + sl, pa: t.PA }; };
  const all = [...lineup.map((l) => l.c), ...bench];
  const byId = new Map(all.map((c) => [c.id, c]));
  const posOf = new Map(lineup.map((l) => [l.c.id, l.pos]));
  // Who starts against this hand: the platoon partner where one is set.
  const starters = lineup.map((l) => {
    const pair = plan.platoons?.find((p) => p.pos === l.pos);
    const id = pair ? (hand === "L" ? pair.vsL : pair.vsR) : l.c.id;
    return byId.get(id) ?? l.c;
  });
  for (const c of starters) if (!posOf.has(c.id)) posOf.set(c.id, lineup[starters.indexOf(c)]!.pos);
  const auto = battingOrder({ hitters: starters, style: club.orderStyle, vsHand: hand, wildness: 0, seed: "office" }).map((o) => o.card);
  const key = hand === "L" ? "orderL" : "orderR";
  const manual = plan[key];
  const order = manual?.length ? [...starters].sort((a, b) => (manual.indexOf(a.id) + 1 || 99) - (manual.indexOf(b.id) + 1 || 99)) : auto;
  const move = (i: number, d: number) => {
    const ids = order.map((c) => c.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    setPlan({ [key]: ids });
  };
  const setPair = (pos: Pos, starter: string, vsL: string) => {
    const rest = (plan.platoons ?? []).filter((p) => p.pos !== pos);
    setPlan({ platoons: vsL === starter ? (rest.length ? rest : undefined) : [...rest, { pos, vsR: starter, vsL }] });
  };
  // Suggest a platoon where a bench bat has the hand edge against lefties and can play the spot.
  const suggest = (l: { pos: Pos; c: Card }) => (l.c.bats === "L" ? bench.find((b) => (b.bats === "R" || b.bats === "B") && (l.pos === "DH" || fieldPositions(b).includes(l.pos))) : undefined);
  return (
    <>
      <Section title="Batting order" auto={!plan.orderR && !plan.orderL} onReset={() => setPlan({ orderR: undefined, orderL: undefined })}
        help="Set one order against right-handed starters and one against lefties. A fill-in on a rest day bats where the man he replaced would.">
        <div className="row" style={{ marginTop: 8 }}>
          <Seg label="Against" value={hand} onChange={setHand} options={[{ value: "R", label: "vs right-handers" }, { value: "L", label: "vs left-handers" }]} />
        </div>
        {!manual?.length && (
          <div style={{ marginTop: 8 }}>
            <span className="label">Recommended style</span>
            <Seg label="Order style" value={club.orderStyle} onChange={setStyle} options={ORDER_STYLES.filter((o) => o.id !== "real" || club.real).map((o) => ({ value: o.id, label: o.name }))} />
            <p className="help">{ORDER_STYLES.find((o) => o.id === club.orderStyle)?.help}</p>
          </div>
        )}
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          {st && st.games.length > 0 && <button className="btn small" onClick={() => setPlan({ [key]: [...order].sort((a, b) => (sim(b)?.ops ?? 0) - (sim(a)?.ops ?? 0)).map((c) => c.id) })} title="Best OPS this season leads off, then down the list">Order by this season's OPS</button>}
          {(plan[hand === "L" ? "orderR" : "orderL"]?.length ?? 0) > 0 && <button className="btn small" onClick={() => { const other = plan[hand === "L" ? "orderR" : "orderL"]!; setPlan({ [key]: [...order].sort((a, b) => (other.indexOf(a.id) + 1 || 99) - (other.indexOf(b.id) + 1 || 99)).map((c) => c.id) }); }}>Copy the order {hand === "L" ? "against righties" : "against lefties"}</button>}
          {manual?.length ? <button className="btn small" onClick={() => setPlan({ [key]: undefined })}>Back to the recommended order</button> : null}
        </div>
        <ol className="order">
          {order.map((c, i) => (
            <li key={c.id}>
              <span className="n">{i + 1}</span>
              <span className="who"><Hand est={c.handEst} bats={c.bats} />{c.name} <span className="muted">{posOf.get(c.id)}</span></span>
              <span className="mono small" title="Real OBP/SLG, then OPS in this league this season"><span className="realpart">{r3(c.line?.obp)}/{r3(c.line?.slg)}{sim(c) ? " · " : ""}</span>{sim(c) ? <><b>{r3(sim(c)!.ops)}</b> <span className="muted">here</span></> : null}<RatingChips card={c} role="bat" keys={false} /></span>
              <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                <button className="btn small icon" aria-label={`Move ${c.name} up`} onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button className="btn small icon" aria-label={`Move ${c.name} down`} onClick={() => move(i, 1)} disabled={i === order.length - 1}>↓</button>
              </span>
            </li>
          ))}
        </ol>
        <p className="help">Moving anyone saves this as your own order {hand === "L" ? "against lefties" : "against righties"}.</p>
      </Section>
      <Section title="Platoons" auto={!plan.platoons?.length} onReset={() => setPlan({ platoons: undefined })}
        help="Pick who starts at a position against left-handed starters. Lefty bats hit righties better, and the other way round. Recommended: the sim benches a starter for a clearly better bat that day.">
        <div className="scroll">
          <table className="t plan-t">
            <thead><tr><th className="l">vs RHP</th><th className="l pick">vs LHP</th></tr></thead>
            <tbody>
              {lineup.map((l) => {
                const pair = plan.platoons?.find((p) => p.pos === l.pos);
                const options = [l.c, ...bench.filter((b) => l.pos === "DH" || fieldPositions(b).includes(l.pos))];
                const tip = !pair ? suggest(l) : undefined;
                return (
                  <tr key={l.slot}>
                    <td className="l txt"><Hand est={l.c.handEst} bats={l.c.bats} />{l.c.name} <span className="muted">{l.pos}</span></td>
                    <td className="l txt">
                      <select aria-label={`${l.pos} against left-handers`} value={pair?.vsL ?? l.c.id} onChange={(e) => setPair(l.pos, l.c.id, e.target.value)}>
                        {options.map((o) => <option key={o.id} value={o.id}>{o.id === l.c.id ? "Same man" : `${o.name} (${o.bats === "B" ? "S" : o.bats})`}</option>)}
                      </select>
                      {tip && <div className="help" style={{ margin: "2px 0 0" }}>Idea: {tip.name} bats {tip.bats === "B" ? "both ways" : "right"}.</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

/** The sim's speed in words: the top twentieth, fifth, the middle, and the bottom third and fifth of real hitters (D-205). "+0.1" told nobody anything. */
const speedWord = (n: number) => (n >= 1 ? "very fast" : n >= 0.45 ? "fast" : n >= -0.2 ? "average speed" : n >= -0.4 ? "a step slow" : "slow");

/** A reorderable list of ids. */
function Order(p: { label: string; ids: string[]; cards: Map<string, Card>; extra?: (c: Card) => string; onChange: (ids: string[]) => void }) {
  const move = (i: number, d: number) => { const ids = [...p.ids]; const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j]!, ids[i]!]; p.onChange(ids); };
  return (
    <ol className="order" aria-label={p.label}>
      {p.ids.map((id, i) => {
        const c = p.cards.get(id);
        if (!c) return null;
        return (
          <li key={id}>
            <span className="n">{i + 1}</span>
            <span className="who"><Hand est={c.handEst} bats={c.bats} />{c.name}</span>
            <span className="mono small">{p.extra?.(c)}<RatingChips card={c} role="bat" keys={false} /></span>
            <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
              <button className="btn small icon" aria-label={`Move ${c.name} up`} onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
              <button className="btn small icon" aria-label={`Move ${c.name} down`} onClick={() => move(i, 1)} disabled={i === p.ids.length - 1}>↓</button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Bench({ lineup, bench, plan, setPlan }: { lineup: { slot: string; pos: Pos; c: Card }[]; bench: Card[]; plan: Plan; setPlan: (p: Partial<Plan>) => void }) {
  const cards = new Map(bench.map((c) => [c.id, c]));
  const keep = (ids: string[] | undefined, fallback: Card[]) => { const have = (ids ?? []).filter((id) => cards.has(id)); return [...have, ...fallback.map((c) => c.id).filter((id) => !have.includes(id))]; };
  const speed = (c: Card) => c.bat?.speed ?? 0;
  const ph = keep(plan.subs?.ph, [...bench].sort((a, b) => ((b.line?.obp ?? 0) + (b.line?.slg ?? 0)) - ((a.line?.obp ?? 0) + (a.line?.slg ?? 0))));
  const pr = keep(plan.subs?.pr, [...bench].sort((a, b) => speed(b) - speed(a)));
  const glove = (c: Card) => Math.max(...fieldPositions(c).map((p) => defRuns(c, p) ?? -99), -99);
  const def = keep(plan.subs?.def, [...bench].sort((a, b) => glove(b) - glove(a)));
  const setSubs = (k: "ph" | "pr" | "def", ids: string[]) => setPlan({ subs: { ...plan.subs, [k]: ids } });
  if (!bench.length) return <Section title="Bench"><p>No bench players. Add some on the roster (Draft room: Roster split) to pinch-hit, pinch-run and rest your regulars.</p></Section>;
  return (
    <>
      <Section title="Pinch hitters" auto={!plan.subs?.ph} onReset={() => setPlan({ subs: { ...plan.subs, ph: undefined } })} help="First choice first. Recommended: the best bat against the pitcher on the mound.">
        <Order label="Pinch hitters" ids={ph} cards={cards} extra={(c) => `${r3(c.line?.obp)}/${r3(c.line?.slg)}`} onChange={(ids) => setSubs("ph", ids)} />
      </Section>
      <Section title="Pinch runners" auto={!plan.subs?.pr} onReset={() => setPlan({ subs: { ...plan.subs, pr: undefined } })} help="Only someone much faster than the runner goes in. Recommended: the fastest.">
        <Order label="Pinch runners" ids={pr} cards={cards} extra={(c) => speedWord(speed(c))} onChange={(ids) => setSubs("pr", ids)} />
      </Section>
      <Section title="Defensive replacements" auto={!plan.subs?.def} onReset={() => setPlan({ subs: { ...plan.subs, def: undefined } })} help="Late with a lead. Only a clearly better glove at that position goes in. Recommended: the best glove.">
        <Order label="Defensive replacements" ids={def} cards={cards} extra={(c) => fieldPositions(c).join(" ")} onChange={(ids) => setSubs("def", ids)} />
      </Section>
      <Section title="Who fills in on a rest day" auto={!plan.backups} onReset={() => setPlan({ backups: undefined })} help="When a starter rests, his first-choice backup plays. Recommended: the best available at that position.">
        <div className="scroll">
          <table className="t plan-t">
            <thead><tr><th className="l">Starter</th><th className="l pick">First backup</th></tr></thead>
            <tbody>
              {lineup.map((l) => {
                const can = bench.filter((b) => l.pos === "DH" || fieldPositions(b).includes(l.pos));
                const cur = plan.backups?.[l.pos]?.[0] ?? "";
                return (
                  <tr key={l.slot}>
                    <td className="l txt">{l.c.name} <span className="muted">{l.pos}</span></td>
                    <td className="l txt">
                      <select aria-label={`Backup at ${l.pos}`} value={cur} onChange={(e) => { const b = { ...plan.backups }; if (e.target.value) b[l.pos] = [e.target.value]; else delete b[l.pos]; setPlan({ backups: Object.keys(b).length ? b : undefined }); }}>
                        <option value="">Best fit</option>
                        {can.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                      {!can.length && FIELD.includes(l.pos) && <div className="help" style={{ margin: "2px 0 0" }}>Nobody on the bench plays {l.pos}, so a regular moves over.</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

function Rest({ lineup, plan, setPlan, save, club, fatigue }: { lineup: { slot: string; pos: Pos; c: Card }[]; plan: Plan; setPlan: (p: Partial<Plan>) => void; save: LeagueSave; club: ClubSave; fatigue: boolean }) {
  if (!fatigue) return <Section title="Rest"><p>This league plays with fatigue off: nobody needs a day off, so there is nothing to plan here.</p></Section>;
  const set = (id: string, n: number | null) => { const r = { ...plan.restAfter }; if (n === null) delete r[id]; else r[id] = n; setPlan({ restAfter: Object.keys(r).length ? r : undefined }); };
  return (
    <Section title="Days off" auto={!plan.restAfter} onReset={() => setPlan({ restAfter: undefined })}
      help="Recommended: a catcher sits after six starts in a row, everyone else after eighteen (an off day counts as rest). Push a star harder and he wears down: past those marks each start in a row costs a little hitting, a catcher more. Never resting is a real cost by August.">
      <div className="scroll">
        <table className="t plan-t">
          <thead><tr><th className="l">Player</th><th className="l pick">Rest after</th></tr></thead>
          <tbody>
            {lineup.map((l) => {
              const id = l.c.id, def = l.pos === "C" ? 6 : 18, n = plan.restAfter?.[id];
              const streak = save.season?.use[`${id}@${club.id}`]?.streak;
              return (
                <tr key={l.slot}>
                  <td className="l txt"><Hand est={l.c.handEst} bats={l.c.bats} />{l.c.name} <span className="muted">{l.pos}</span>{streak !== undefined && <span className="under">{streak ? `${streak} straight now` : "just rested"}</span>}</td>
                  <td className="l txt">
                    <select aria-label={`Rest plan for ${l.c.name}`} value={n === undefined ? "" : String(n)} onChange={(e) => set(id, e.target.value === "" ? null : Number(e.target.value))}>
                      <option value="">Usual ({def})</option>
                      {[3, 4, 5, 6, 8, 10, 12, 15, 18, 25, 40].filter((k) => k !== def).map((k) => <option key={k} value={k}>{k} starts{k > def ? " (tires)" : ""}</option>)}
                      <option value="0">Never (tires)</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

const ROLE_NAME: Record<BullpenRole, string> = { CL: "Closer", SU: "Setup", MR: "Middle", LR: "Long" };

function Pitching({ rotation, pen, plan, setPlan, swap }: {
  rotation: { slot: string; c?: Card }[]; pen: { slot: string; c: Card }[]; plan: Plan; setPlan: (p: Partial<Plan>) => void; swap: (a: string, b: string) => void;
}) {
  const defRole = (i: number): BullpenRole => (i === 0 ? "CL" : i <= 2 ? "SU" : i === pen.length - 1 ? "LR" : "MR");
  return (
    <>
      <Section title="Rotation" help="Starters take turns in this order. The ace goes first. In the playoffs the first man on the list who's rested starts.">
        <ol className="order">
          {rotation.map((r, i) => (
            <li key={r.slot}>
              <span className="n">{i + 1}</span>
              <span className="who">{r.c ? <><Hand est={r.c.handEst} throws={r.c.throws} role="pit" />{r.c.name}</> : <span className="muted">Open</span>}</span>
              <span className="mono small">{r.c?.pline ? `${r.c.pline.era?.toFixed(2) ?? "–"} ERA · ${Math.round(r.c.ip ?? 0)} IP` : ""}{r.c && <RatingChips card={r.c} role="pit" keys={false} />}</span>
              <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                <button className="btn small icon" aria-label="Move up" onClick={() => swap(r.slot, rotation[i - 1]!.slot)} disabled={i === 0}>↑</button>
                <button className="btn small icon" aria-label="Move down" onClick={() => swap(r.slot, rotation[i + 1]!.slot)} disabled={i === rotation.length - 1}>↓</button>
              </span>
            </li>
          ))}
        </ol>
        <div className="row" style={{ marginTop: 10, alignItems: "flex-start" }}>
          <div>
            <span className="label">Starter's rest</span>
            <Seg label="Days of rest" value={plan.starterRest ?? 4} onChange={(x) => setPlan({ starterRest: x === 4 ? undefined : x })} options={[{ value: 3, label: "3 days" }, { value: 4, label: "4 (normal)" }, { value: 5, label: "5 days" }]} />
          </div>
          <label className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input type="checkbox" checked={!!plan.skipFifth} onChange={(e) => setPlan({ skipFifth: e.target.checked || undefined })} style={{ width: 22, height: 22, flex: "none" }} />
            <span><b>Skip the fifth starter</b><br /><span className="help" style={{ margin: 0 }}>After an off day, the ace takes the fifth man's turn if he's rested.</span></span>
          </label>
        </div>
        <p className="help">{(plan.starterRest ?? 4) === 3 ? "Three days' rest: more starts for your best arms, but they burn through their real innings sooner. In the playoffs they come back a day early too, for shorter starts at less than their best." : (plan.starterRest ?? 4) === 5 ? "Five days' rest: your best arms' real innings last longer, and the back of the rotation gets more turns." : "Four days of rest is the modern norm."}</p>
      </Section>
      <Section title="Bullpen roles" auto={!plan.roles} onReset={() => setPlan({ roles: undefined })} help="Closer: the ninth with a lead. Setup: the late innings of close games. Middle: the sixth and seventh. Long: early relief and blowouts.">
        <div className="scroll">
          <table className="t plan-t">
            <thead><tr><th className="l">Reliever</th><th className="l pick">Role</th></tr></thead>
            <tbody>
              {pen.map((p, i) => (
                <tr key={p.slot}>
                  <td className="l txt"><Hand est={p.c.handEst} throws={p.c.throws} role="pit" />{p.c.name} <RatingChips card={p.c} role="pit" keys={false} /><span className="under">{p.c.pline?.era?.toFixed(2) ?? "–"} ERA · {Math.round(p.c.ip ?? 0)} IP</span></td>
                  <td className="l txt">
                    <select aria-label={`Role for ${p.c.name}`} value={plan.roles?.[p.c.id] ?? defRole(i)} onChange={(e) => setPlan({ roles: { ...Object.fromEntries(pen.map((x, k) => [x.c.id, plan.roles?.[x.c.id] ?? defRole(k)])), [p.c.id]: e.target.value as BullpenRole } })}>
                      {(Object.keys(ROLE_NAME) as BullpenRole[]).map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Reliever workload" help="Most days in a row a reliever may pitch. A reliever also sits after 30+ pitches the day before or 60 in three days.">
        <Seg label="Days in a row" value={plan.relieverDays ?? 2} onChange={(x) => setPlan({ relieverDays: x === 2 ? undefined : x })} options={[{ value: 1, label: "1 day" }, { value: 2, label: "2 (normal)" }, { value: 3, label: "3 days" }]} />
      </Section>
    </>
  );
}

export type { ManagerPlan };
