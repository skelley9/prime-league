/**
 * A player's season in this league (D-117): his line, his game log, a strip
 * of every game, his injuries, and his real card one tap away.
 */
import { ScoutNote } from "./Scout.js";
import { settled } from "../game/scouts.js";
import { timesNamed } from "../game/allstar.js";
import { useEffect, useMemo, useState } from "react";
import { isPitcher, overallOf, type Card } from "@prime/draft";
import { formCard, formOf } from "../game/form.js";
import { RatingChips } from "./Ratings.js";
import { injuryWords } from "@prime/season";
import { useGame } from "../App.js";
import { gameLog, type BatLog, type PitLog } from "../game/boxes.js";
import { analyze, type BatRow, type PitRow } from "../game/analytics.js";
import { avg, era, fmtIp, obp, rate3, slg, whip } from "../game/stats.js";
import type { CompactBox } from "../online/cloud.js";
import { allBoxes } from "../online/games.js";
import { KeepButton } from "./KeepButton.js";
import { playerSeason } from "../game/room.js";
import { Hand, Seg } from "./kit.js";
import { PlayerCard } from "./PlayerCard.js";
import { SplitsTable } from "./Splits.js";
import { yearLong } from "../game/rules.js";
import { runs } from "../online/merge.js";

export function PlayerSeason({ card, who }: { card: Card; who: string }) {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const [tab, setTab] = useState<"season" | "splits" | "card">("season");
  const [boxes, setBoxes] = useState<{ key: string; box: CompactBox }[] | null>(null);
  const club = save.clubs.find((c) => who.endsWith(`@${c.id}`));
  const st = save.season;
  const b = st?.bat[who], p = st?.pit[who];
  const pb = save.post?.state.bat[who], pp = save.post?.state.pit[who];
  const pitcher = isPitcher(card) && card.pos === "P";
  const stars = useMemo(() => timesNamed(save, card, who), [save, card, who]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await allBoxes(g.store, save, g.account);
      if (alive) setBoxes(all);
    })();
    return () => { alive = false; };
  }, [save.id, who]); // eslint-disable-line react-hooks/exhaustive-deps

  const log = useMemo(() => (boxes ? gameLog(boxes.filter((x) => x.key.includes(":r:")), who) : null), [boxes, who]);
  const postLog = useMemo(() => (boxes ? gameLog(boxes.filter((x) => x.key.includes(":p:")), who) : null), [boxes, who]);
  const abbr = (id: string) => save.clubs.find((c) => c.id === id)?.abbr ?? id;
  const hurt = (st?.injuries ?? []).filter((x) => x.id === who);
  const last = st?.schedule.at(-1)?.day;
  const played = (st?.games.length ?? 0);
  // His real season beside his season here, on plus stats so the eras compare (D-155)
  const vs = useMemo(() => {
    if (!st || !st.games.length) return null;
    const a = analyze(save, st, pool);
    const rank = <T extends { id: string; war: number }>(rows: T[]) => { const r = [...rows].sort((x, y) => y.war - x.war); const i = r.findIndex((x) => x.id === who); return i < 0 ? null : { row: r[i]!, n: i + 1, of: r.length }; };
    return { bat: rank<BatRow>(a.bat), pit: rank<PitRow>(a.pit) };
  }, [st, save, pool, who]);
  // In-season development (D-172): how far he has moved since opening day, and where the year is taking him.
  const form = formOf(save)?.by[card.id];
  const now = form ? formCard(save, card) : card;
  const missing = log && played > 0 && boxes && boxes.filter((x) => x.key.includes(":r:")).length < played;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="muted"><Hand est={card.handEst} bats={card.bats} throws={card.throws} role={pitcher ? "pit" : "bat"} both />{club ? `${club.name} · ` : ""}{card.pos} · {card.dyn ? yearLong(card) : `${card.year} ${card.team ?? ""}`}{stars > 0 && <> <span className="tag allstar-tag">{stars > 1 ? `${stars}-time All-Star` : "All-Star"}</span></>}</div>
        <Seg label="View" value={tab} onChange={setTab} options={[{ value: "season", label: "This season" }, { value: "splits", label: "Splits" }, { value: "card", label: "Real card" }]} />
      </div>
      <RatingChips card={card} role={pitcher ? "pit" : "bat"} />
      <ScoutNote card={card} reveal={settled({ pa: b?.PA, outs: p?.outs, done: save.phase === "post" || save.phase === "done" })} />
      {form && (now.war !== card.war || form.war !== 0) && (
        <p className="note" aria-label="Development this season">
          <b>Developing.</b> Overall {overallOf(card.war)} on opening day, {overallOf(now.war)} now
          {" "}({now.war >= card.war ? "+" : ""}{(now.war - card.war).toFixed(1)} WAR of value). He is {form.war > 0.05 ? "growing" : form.war < -0.05 ? "fading" : "holding steady"}: half of a year's change shows by the season's end, the rest over the winter. His salary stays as signed until then.
        </p>
      )}
      {tab === "card" ? <PlayerCard card={now} settings={save.settings} teams={g.data!.teams} pool={pool} /> : tab === "splits" ? (
        (() => {
          const sp = st?.splits?.[who];
          const asPit = !!sp?.pit && (pitcher || !sp.bat?.sp.E);
          const side = asPit ? sp?.pit : sp?.bat;
          const kept = (side?.sp.E?.[0] ?? 0) + (side?.sp.O?.[0] ?? 0), all = asPit ? p?.BF ?? 0 : b?.PA ?? 0;
          return side ? <>{kept < all && <p className="note">This season began before splits were kept: they cover {kept} of his {all} {asPit ? "batters faced" : "plate appearances"}.</p>}<SplitsTable side={side} pitcher={asPit} /></> : <p className="muted">{st && !st.splits && st.games.length ? "Splits are kept from the next game played: seasons started before this update have none for earlier games." : "No splits yet: they fill in as games are played."}</p>;
        })()
      ) : (
        <>
          {club && runs(save, club, g.account?.id) && (b?.PA || p?.outs) ? <div className="row" style={{ justifyContent: "flex-end" }}><KeepButton key={who} make={() => playerSeason(save, pool, who)} /></div> : null}
          {vs && <VsReal card={card} {...vs} />}
          <div className="board seasonline">
            {pitcher || (p && !b?.PA) ? (
              p ? <Line items={[["G", p.G], ["GS", p.GS], ["W-L", `${p.W}-${p.L}`], ["SV", p.SV], ["IP", fmtIp(p.outs)], ["ERA", p.outs ? era(p).toFixed(2) : "–"], ["WHIP", p.outs ? whip(p).toFixed(2) : "–"], ["K", p.SO], ["BB", p.BB], ["HR", p.HR], ...wpaItem(st?.splits?.[who]?.pit)]} /> : <span>No games yet.</span>
            ) : b ? <Line items={[["G", b.G], ["PA", b.PA], ["AVG", b.AB ? rate3(avg(b)) : "–"], ["OBP", b.PA ? rate3(obp(b)) : "–"], ["SLG", b.AB ? rate3(slg(b)) : "–"], ["HR", b.HR], ["RBI", b.RBI], ["R", b.R], ["SB", b.SB], ["BB", b.BB], ["K", b.SO], ...wpaItem(st?.splits?.[who]?.bat)]} /> : <span>No games yet.</span>}
          </div>
          {(pb || pp) && <div className="muted small">Postseason: {pp?.outs ? `${pp.W}-${pp.L}, ${fmtIp(pp.outs)} IP, ${era(pp).toFixed(2)} ERA, ${pp.SO} K` : pb ? `${pb.H} for ${pb.AB}, ${pb.HR} HR, ${pb.RBI} RBI` : ""}</div>}
          {hurt.length > 0 && <div className="note warn">{hurt.map((x) => `Day ${x.day + 1}: ${x.what}, ${injuryWords(x, last)}`).join(" · ")}</div>}
          {!log ? <p className="muted">Reading the box scores…</p> : (
            <>
              {log.pit.length > 0 && <><Strip pit={log.pit} /><Form pit={log.pit} /><PitTable rows={log.pit} abbr={abbr} /></>}
              {log.bat.length > 0 && !(pitcher && log.pit.length) && <><Strip bat={log.bat} /><Form bat={log.bat} /><BatTable rows={log.bat} abbr={abbr} /></>}
              {!log.bat.length && !log.pit.length && <p className="muted">No games in the log yet.</p>}
              {postLog && (postLog.bat.length > 0 || postLog.pit.length > 0) && (
                <>
                  <div className="groupname">Postseason</div>
                  {postLog.pit.length ? <PitTable rows={postLog.pit} abbr={abbr} /> : <BatTable rows={postLog.bat} abbr={abbr} />}
                </>
              )}
              {missing && <p className="help">Some box scores aren't on this device (days played on another device before game logs were kept online), so the log may miss a few games. The season line above is complete.</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Win probability added, when the season kept it (D-135). */
const wpaItem = (side?: { wpa?: number; re24?: number }): [string, string][] => [
  ...(side?.wpa === undefined ? [] : [["WPA", `${side.wpa >= 0 ? "+" : ""}${side.wpa.toFixed(2)}`] as [string, string]]),
  ...(side?.re24 === undefined ? [] : [["RE24", `${side.re24 >= 0 ? "+" : ""}${side.re24.toFixed(1)}`] as [string, string]]),
];

function Line({ items }: { items: [string, string | number][] }) {
  return <dl className="lineitems">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Every game as one column: total bases for a hitter (a homer in amber), outs for a pitcher (earned runs in red below). */
function Strip({ bat, pit }: { bat?: BatLog[]; pit?: PitLog[] }) {
  const n = bat?.length ?? pit?.length ?? 0;
  const w = Math.max(3, Math.min(10, Math.floor(640 / Math.max(1, n))));
  const H = 56;
  return (
    <figure className="strip" aria-label={bat ? "Each game: total bases" : "Each game: outs recorded and earned runs"}>
      <svg viewBox={`0 0 ${n * w} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img">
        <line x1={0} x2={n * w} y1={pit ? H / 2 : H - 1} y2={pit ? H / 2 : H - 1} stroke="currentColor" strokeOpacity={0.3} />
        {bat?.map((x, i) => {
          const tb = x.H + x.d2 + 2 * x.d3 + 3 * x.HR;
          const h = (Math.min(tb, 8) / 8) * (H - 4);
          return <rect key={x.key} x={i * w + 0.5} width={w - 1} y={H - 1 - h} height={Math.max(h, x.PA ? 1 : 0)} fill={x.HR ? "var(--amber)" : x.H ? "var(--above)" : "var(--ink3)"} />;
        })}
        {pit?.map((x, i) => {
          const up = (Math.min(x.outs, 27) / 27) * (H / 2 - 2), dn = (Math.min(x.ER, 8) / 8) * (H / 2 - 2);
          return <g key={x.key}><rect x={i * w + 0.5} width={w - 1} y={H / 2 - up} height={up} fill={x.GS ? "var(--above)" : "var(--good)"} /><rect x={i * w + 0.5} width={w - 1} y={H / 2} height={dn} fill="var(--seam)" /></g>;
        })}
      </svg>
      <figcaption className="help">{bat ? "Each game: total bases (amber: a home run; grey: hitless)." : "Each game: outs above the line (blue: a start), earned runs below in red."}</figcaption>
    </figure>
  );
}

/** Streaks in a game log: longest and current runs of games meeting `ok` (games with no PA don't break or extend one). */
function streaks<T>(rows: T[], ok: (r: T) => boolean | null): { best: number; now: number } {
  let best = 0, run = 0;
  for (const r of rows) {
    const v = ok(r);
    if (v === null) continue;
    run = v ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { best, now: run };
}

/**
 * Form: a rolling line through the season (OPS over the last 15 games for a
 * hitter, ERA over the last 5 appearances for a pitcher) against his season
 * mark, plus streaks. All from the game log.
 */
function Form({ bat, pit }: { bat?: BatLog[]; pit?: PitLog[] }) {
  const W = 360, H = 110, L = 34, R = 6, T = 8, B = 18;
  const win = bat ? 15 : 5;
  const rows = (bat ?? pit ?? []) as (BatLog | PitLog)[];
  if (rows.length < Math.max(4, Math.ceil(win / 2))) return null;
  const val = (slice: (BatLog | PitLog)[]) => {
    if (bat) {
      const s = slice as BatLog[];
      const ab = s.reduce((a, x) => a + x.AB, 0), h = s.reduce((a, x) => a + x.H, 0), bb = s.reduce((a, x) => a + x.BB + x.HBP, 0), pa = s.reduce((a, x) => a + x.PA, 0);
      const tb = s.reduce((a, x) => a + x.H + x.d2 + 2 * x.d3 + 3 * x.HR, 0);
      return (pa ? (h + bb) / pa : 0) + (ab ? tb / ab : 0);
    }
    const s = slice as PitLog[];
    const outs = s.reduce((a, x) => a + x.outs, 0), er = s.reduce((a, x) => a + x.ER, 0);
    return outs ? (27 * er) / outs : 0;
  };
  const pts = rows.map((_, i) => (i + 1 >= Math.min(win, rows.length) ? val(rows.slice(Math.max(0, i + 1 - win), i + 1)) : null));
  const season = val(rows);
  const vals = pts.filter((x): x is number => x !== null).concat(season);
  const lo = bat ? Math.max(0, Math.floor((Math.min(...vals) - 0.02) * 10) / 10) : 0;
  const hi = bat ? Math.ceil((Math.max(...vals) + 0.02) * 10) / 10 : Math.min(12, Math.max(6, Math.ceil((Math.max(...vals) + 0.3) / 3) * 3));
  const step = bat ? (hi - lo > 0.6 ? 0.2 : 0.1) : 3;
  const x = (i: number) => L + ((W - L - R) * i) / Math.max(1, rows.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1));
  const path = pts.map((v, i) => (v === null ? "" : `${pts.slice(0, i).some((p) => p !== null) ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join("");
  const fmt = (v: number) => (bat ? (v >= 1 ? v.toFixed(3) : v.toFixed(3).replace(/^0/, "")) : v.toFixed(2));
  const tickFmt = (v: number) => (bat ? fmt(v) : String(v));
  const last = pts.at(-1);
  const hitS = bat ? streaks(bat, (r) => (r.AB > 0 ? r.H > 0 : null)) : null;
  const obS = bat ? streaks(bat, (r) => (r.PA > 0 ? r.H + r.BB + r.HBP > 0 : null)) : null;
  const scorelessS = pit ? streaks(pit, (r) => (r.outs > 0 ? r.R === 0 : null)) : null;
  const qs = pit ? pit.filter((r) => r.GS && r.outs >= 18 && r.ER <= 3).length : 0;
  const starts = pit ? pit.filter((r) => r.GS).length : 0;
  // Better form is up for a hitter and down for a pitcher; the line is drawn so up is always better.
  const yv = (v: number) => (bat ? y(v) : T + (H - T - B) - (y(v) - T));
  const pathP = bat ? path : pts.map((v, i) => (v === null ? "" : `${pts.slice(0, i).some((p) => p !== null) ? "L" : "M"}${x(i).toFixed(1)},${yv(v).toFixed(1)}`)).join("");
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  return (
    <figure className="form">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={bat ? `OPS over the last ${win} games, game by game; season ${fmt(season)}` : `ERA over the last ${win} appearances; season ${fmt(season)}`}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={yv(t)} y2={yv(t)} stroke="currentColor" strokeOpacity={0.12} /><text x={L - 4} y={yv(t) + 3} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.7}>{tickFmt(t)}</text></g>)}
        <line x1={L} x2={W - R} y1={yv(season)} y2={yv(season)} stroke="var(--amber)" strokeWidth={1.5} strokeDasharray="4 3" />
        <path d={pathP} fill="none" stroke="var(--above)" strokeWidth={2} strokeLinejoin="round" />
        {last != null && <circle cx={x(rows.length - 1)} cy={yv(last)} r={3} fill="var(--above)" />}
        <text x={L} y={H - 4} fontSize={11} fill="currentColor" opacity={0.7}>Game 1</text>
        <text x={W - R} y={H - 4} fontSize={11} fill="currentColor" opacity={0.7} textAnchor="end">Game {rows.length}</text>
      </svg>
      <figcaption className="help">
        {bat ? <>OPS over his last {win} games (blue), against his season {fmt(season)} (amber). Now {last != null ? fmt(last) : "–"}. Hitting streak: {hitS!.now} now, {hitS!.best} best. On base: {obS!.now} straight, {obS!.best} best.</>
          : <>ERA over his last {win} appearances (blue; up is better, so the scale runs down), against his season {fmt(season)} (amber). Now {last != null ? fmt(last) : "–"}. Scoreless appearances in a row: {scorelessS!.now} now, {scorelessS!.best} best.{starts ? ` Quality starts: ${qs} of ${starts}.` : ""}</>}
      </figcaption>
    </figure>
  );
}

const sgw = (v?: number) => (v === undefined ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}`);

function BatTable({ rows, abbr }: { rows: BatLog[]; abbr: (id: string) => string }) {
  const bw = rows.some((x) => x.wpa !== undefined);
  return (
    <div className="scroll" style={{ maxHeight: 420 }}>
      <table className="t">
        <thead><tr><th>Day</th><th className="l">Opp</th><th className="l">Result</th><th>PA</th><th>AB</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>RBI</th><th>BB</th><th>K</th><th>SB</th>{bw && <th title="Win probability added">WPA</th>}</tr></thead>
        <tbody>{[...rows].reverse().map((x) => <tr key={x.key}><td>{x.day + 1}</td><td className="l">{x.home ? "" : "@"}{abbr(x.opp)}</td><td className="l">{x.result}</td><td>{x.PA}</td><td>{x.AB}</td><td>{x.R}</td><td>{x.H}</td><td>{x.d2}</td><td>{x.d3}</td><td>{x.HR}</td><td>{x.RBI}</td><td>{x.BB}</td><td>{x.SO}</td><td>{x.SB}</td>{bw && <td>{sgw(x.wpa)}</td>}</tr>)}</tbody>
      </table>
    </div>
  );
}

function PitTable({ rows, abbr }: { rows: PitLog[]; abbr: (id: string) => string }) {
  const pw = rows.some((x) => x.wpa !== undefined);
  return (
    <div className="scroll" style={{ maxHeight: 420 }}>
      <table className="t">
        <thead><tr><th>Day</th><th className="l">Opp</th><th className="l">Result</th><th>Dec</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>K</th><th>HR</th><th>Pit</th>{pw && <th title="Win probability added">WPA</th>}</tr></thead>
        <tbody>{[...rows].reverse().map((x) => <tr key={x.key}><td>{x.day + 1}</td><td className="l">{x.home ? "" : "@"}{abbr(x.opp)}{x.GS ? " (S)" : ""}</td><td className="l">{x.result}</td><td>{x.dec}</td><td>{fmtIp(x.outs)}</td><td>{x.H}</td><td>{x.R}</td><td>{x.ER}</td><td>{x.BB}</td><td>{x.SO}</td><td>{x.HR}</td><td>{x.pitches}</td>{pw && <td>{sgw(x.wpa)}</td>}</tr>)}</tbody>
      </table>
    </div>
  );
}

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const r3 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "–" : rate3(x));
const f2 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "–" : x.toFixed(2));
const f1 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "–" : x.toFixed(1));
const n0 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "–" : String(Math.round(x)));

type Ranked<T> = { row: T; n: number; of: number } | null;

/**
 * His real season and his season in this league, one row each, on the same
 * columns. Counting stats differ with playing time, so the plus stats (100 =
 * his league's average, real league or this one) carry the comparison, and a
 * sentence says which way it went (D-155).
 */
function VsReal({ card, bat, pit }: { card: Card; bat: Ranked<BatRow>; pit: Ranked<PitRow> }) {
  const asPit = !!pit && (card.pos === "P" || !bat || pit.row.t.outs * 3 > bat.row.t.PA);
  if (asPit && pit) {
    const t = pit.row, L = card.pline, ip = card.ip ?? 0;
    const per9 = (x?: number) => (ip && x !== undefined ? (9 * x) / ip : undefined);
    const realPlus = L?.eraPlus, simPlus = t.eraPlus;
    const d = realPlus !== undefined ? simPlus - realPlus : undefined;
    const cols = ["IP", "ERA", "FIP", "WHIP", "K/9", "BB/9", "HR/9", "ERA+", "WAR"];
    const real = [ip ? fmtIp(Math.round(ip * 3)) : "–", f2(L?.era), f2(L?.fip), ip && L?.h !== undefined && L.bb !== undefined ? f2((L.h + L.bb) / ip) : "–", f1(per9(L?.so)), f1(per9(L?.bb)), f2(per9(L?.hr)), n0(realPlus), "–"];
    const here = [fmtIp(t.t.outs), f2(t.era), f2(t.fip), f2(t.whip), f1(t.k9), f1(t.bb9), f2(t.hr9), n0(simPlus), `${t.war >= 0 ? "+" : ""}${t.war.toFixed(1)}`];
    return <VsTable card={card} cols={cols} real={real} here={here} rank={pit} what="pitchers" verdict={verdict(d, "ERA+", t.ip < 20)} />;
  }
  if (!bat) return null;
  const t = bat.row, L = card.line;
  const realOps = L?.obp !== undefined && L.slg !== undefined ? L.obp + L.slg : undefined;
  const d = L?.opsPlus !== undefined ? t.opsPlus - L.opsPlus : undefined;
  const cols = ["PA", "AVG", "OBP", "SLG", "OPS", "HR", "SB", "OPS+", "wRC+", "WAR"];
  const real = [n0(card.pa), r3(L?.avg), r3(L?.obp), r3(L?.slg), r3(realOps), n0(L?.hr), n0(L?.sb), n0(L?.opsPlus), "–", "–"];
  const here = [String(t.t.PA), r3(t.avg), r3(t.obp), r3(t.slg), r3(t.ops), String(t.t.HR), String(t.t.SB), n0(t.opsPlus), n0(t.wrcPlus), `${t.war >= 0 ? "+" : ""}${t.war.toFixed(1)}`];
  return <VsTable card={card} cols={cols} real={real} here={here} rank={bat} what="hitters" verdict={verdict(d, "OPS+", t.t.PA < 60)} />;
}

function verdict(d: number | undefined, stat: string, small: boolean): string {
  if (d === undefined) return `No real ${stat} on record to compare.`;
  const n = Math.abs(Math.round(d)), points = `${n} point${n === 1 ? "" : "s"}`, early = small ? " (a small sample so far)" : "";
  if (Math.abs(d) < 8) return `Right about his real level: ${stat} ${n ? `within ${points}` : "dead even"}${early}.`;
  return `${d > 30 ? "Far better than" : d > 0 ? "Better than" : d < -30 ? "Far below" : "Below"} his real season: ${stat} ${d > 0 ? "up" : "down"} ${points}${early}.`;
}

function VsTable({ card, cols, real, here, rank, what, verdict }: { card: Card; cols: string[]; real: string[]; here: string[]; rank: { n: number; of: number }; what: string; verdict: string }) {
  return (
    <section className="vsreal" aria-label="Real season and this season">
      <div className="scroll">
        <table className="t statline">
          <thead><tr><th scope="col"></th>{cols.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Real {card.year}</th>{real.map((v, i) => <td key={i}>{v}</td>)}</tr>
            <tr className="here"><th scope="row">Here</th>{here.map((v, i) => <td key={i}>{v}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="small"><b>{ord(rank.n)}</b> in WAR of {rank.of} {what} in the league. {verdict} <span className="muted">Plus stats: 100 is league average, his real league or this one, so eras compare.</span></p>
    </section>
  );
}
