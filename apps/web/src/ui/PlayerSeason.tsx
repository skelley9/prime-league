/**
 * A player's season in this league (D-117): his line, his game log, a strip
 * of every game, his injuries, and his real card one tap away.
 */
import { useEffect, useMemo, useState } from "react";
import { isPitcher, type Card } from "@prime/draft";
import { injuryWords } from "@prime/season";
import { useGame } from "../App.js";
import { compactBox, gameLog, type BatLog, type PitLog } from "../game/boxes.js";
import { avg, era, fmtIp, obp, rate3, slg, whip } from "../game/stats.js";
import { loadBoxes, type CompactBox } from "../online/cloud.js";
import { Hand, Seg } from "./kit.js";
import { PlayerCard } from "./PlayerCard.js";
import { SplitsTable } from "./Splits.js";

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

  useEffect(() => {
    let alive = true;
    (async () => {
      const local = [...(await g.store.games(`${save.id}:r:`)), ...(await g.store.games(`${save.id}:p:`))].map((x) => ({ key: x.key, box: compactBox(x) }));
      const played = (st?.games.length ?? 0) + (save.post?.state.games.length ?? 0);
      let all = local;
      // Days another member played live on the server (online leagues).
      if (save.online && g.account && local.length < played) {
        try {
          const remote = await loadBoxes(save.online.id, `${save.id}:`);
          const have = new Set(local.map((x) => x.key));
          all = [...local, ...remote.filter((x) => !have.has(x.key))];
        } catch { /* offline: show what this device has */ }
      }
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
  const missing = log && played > 0 && boxes && boxes.filter((x) => x.key.includes(":r:")).length < played;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="muted"><Hand bats={card.bats} throws={card.throws} role={pitcher ? "pit" : "bat"} both />{club ? `${club.name} · ` : ""}{card.pos} · {card.year} {card.team ?? ""}</div>
        <Seg label="View" value={tab} onChange={setTab} options={[{ value: "season", label: "This season" }, { value: "splits", label: "Splits" }, { value: "card", label: "Real card" }]} />
      </div>
      {tab === "card" ? <PlayerCard card={card} settings={save.settings} teams={g.data!.teams} pool={pool} /> : tab === "splits" ? (
        (() => {
          const sp = st?.splits?.[who];
          const asPit = !!sp?.pit && (pitcher || !sp.bat?.sp.E);
          const side = asPit ? sp?.pit : sp?.bat;
          const kept = (side?.sp.E?.[0] ?? 0) + (side?.sp.O?.[0] ?? 0), all = asPit ? p?.BF ?? 0 : b?.PA ?? 0;
          return side ? <>{kept < all && <p className="note">This season began before splits were kept: they cover {kept} of his {all} {asPit ? "batters faced" : "plate appearances"}.</p>}<SplitsTable side={side} pitcher={asPit} /></> : <p className="muted">{st && !st.splits && st.games.length ? "Splits are kept from the next game played: seasons started before this update have none for earlier games." : "No splits yet: they fill in as games are played."}</p>;
        })()
      ) : (
        <>
          <div className="board seasonline">
            {pitcher || (p && !b?.PA) ? (
              p ? <Line items={[["G", p.G], ["GS", p.GS], ["W-L", `${p.W}-${p.L}`], ["SV", p.SV], ["IP", fmtIp(p.outs)], ["ERA", p.outs ? era(p).toFixed(2) : "–"], ["WHIP", p.outs ? whip(p).toFixed(2) : "–"], ["K", p.SO], ["BB", p.BB], ["HR", p.HR]]} /> : <span>No games yet.</span>
            ) : b ? <Line items={[["G", b.G], ["PA", b.PA], ["AVG", b.AB ? rate3(avg(b)) : "–"], ["OBP", b.PA ? rate3(obp(b)) : "–"], ["SLG", b.AB ? rate3(slg(b)) : "–"], ["HR", b.HR], ["RBI", b.RBI], ["R", b.R], ["SB", b.SB], ["BB", b.BB], ["K", b.SO]]} /> : <span>No games yet.</span>}
          </div>
          {(pb || pp) && <div className="muted small">Postseason: {pp?.outs ? `${pp.W}-${pp.L}, ${fmtIp(pp.outs)} IP, ${era(pp).toFixed(2)} ERA, ${pp.SO} K` : pb ? `${pb.H} for ${pb.AB}, ${pb.HR} HR, ${pb.RBI} RBI` : ""}</div>}
          {hurt.length > 0 && <div className="note warn">{hurt.map((x) => `Day ${x.day + 1}: ${x.what}, ${injuryWords(x, last)}`).join(" · ")}</div>}
          {!log ? <p className="muted">Reading the box scores…</p> : (
            <>
              {log.pit.length > 0 && <><Strip pit={log.pit} /><PitTable rows={log.pit} abbr={abbr} /></>}
              {log.bat.length > 0 && !(pitcher && log.pit.length) && <><Strip bat={log.bat} /><BatTable rows={log.bat} abbr={abbr} /></>}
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

function BatTable({ rows, abbr }: { rows: BatLog[]; abbr: (id: string) => string }) {
  return (
    <div className="scroll" style={{ maxHeight: 420 }}>
      <table className="t">
        <thead><tr><th>Day</th><th className="l">Opp</th><th className="l">Result</th><th>PA</th><th>AB</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>RBI</th><th>BB</th><th>K</th><th>SB</th></tr></thead>
        <tbody>{[...rows].reverse().map((x) => <tr key={x.key}><td>{x.day + 1}</td><td className="l">{x.home ? "" : "@"}{abbr(x.opp)}</td><td className="l">{x.result}</td><td>{x.PA}</td><td>{x.AB}</td><td>{x.R}</td><td>{x.H}</td><td>{x.d2}</td><td>{x.d3}</td><td>{x.HR}</td><td>{x.RBI}</td><td>{x.BB}</td><td>{x.SO}</td><td>{x.SB}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function PitTable({ rows, abbr }: { rows: PitLog[]; abbr: (id: string) => string }) {
  return (
    <div className="scroll" style={{ maxHeight: 420 }}>
      <table className="t">
        <thead><tr><th>Day</th><th className="l">Opp</th><th className="l">Result</th><th>Dec</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>K</th><th>HR</th><th>Pit</th></tr></thead>
        <tbody>{[...rows].reverse().map((x) => <tr key={x.key}><td>{x.day + 1}</td><td className="l">{x.home ? "" : "@"}{abbr(x.opp)}{x.GS ? " (S)" : ""}</td><td className="l">{x.result}</td><td>{x.dec}</td><td>{fmtIp(x.outs)}</td><td>{x.H}</td><td>{x.R}</td><td>{x.ER}</td><td>{x.BB}</td><td>{x.SO}</td><td>{x.HR}</td><td>{x.pitches}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
