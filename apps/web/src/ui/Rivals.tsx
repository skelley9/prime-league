/**
 * Rivalries on screen (D-183): the league map with its feuds drawn town to
 * town, the league's hottest rivalries, a club's own rivals (with picks, a
 * "my picks only" mode and names), and the tag on a rivalry game.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { flagged, pull, rivalries, rivalryOf, rivalsOf, setRivalry, tierOf, type Rivalry, type Tier } from "../game/rivals.js";
import { updateClub } from "../game/league.js";
import { whole } from "../game/format.js";
import { townOpen } from "../game/homes.js";
import { placeLabel } from "../data/places.js";
import { MAP_H, MAP_W, project } from "./usmap.js";
import { DOT, DOTS } from "./usdots.js";
import { Pennant, Seg } from "./kit.js";
import { Go } from "./Go.js";
import { useGame } from "../App.js";
import { runs } from "../online/merge.js";

const TIER_COLOR: Record<Tier, string> = { Simmering: "#B08A2E", Heated: "#D0743A", "Bad blood": "#B3362B", "Blood feud": "#7A1E26" };
/** A tag in the tier's color, with text that can be read on it. */
const tierTag = (tier: Tier) => ({ background: TIER_COLOR[tier], color: tier === "Simmering" || tier === "Heated" ? "#1B1D1A" : "#F3EEE2" });

/** Ten pixel blocks of heat. */
export function Heat({ heat, tier }: { heat: number; tier: Tier | null }) {
  const lit = Math.round(heat / 10);
  return (
    <span className="heat" role="img" aria-label={`Heat ${heat} of 100${tier ? `, ${tier}` : ""}`}>
      {Array.from({ length: 10 }, (_, i) => <i key={i} style={i < lit ? { background: tier ? TIER_COLOR[tier] : "#8A8A80" } : undefined} />)}
      <b>{heat}</b>
    </span>
  );
}

export function TierChip({ tier, picked }: { tier: Tier | null; picked?: boolean }) {
  if (!tier) return null;
  return <span className="tier" style={tierTag(tier)}>{tier}{picked ? " · picked" : ""}</span>;
}

const rec = (x: { w: number; l: number }) => `${x.w}-${x.l}`;

/** The league map: every club at its town, rivalries drawn between them. */
export function LeagueMap({ save, focus }: { save: LeagueSave; focus?: number }) {
  const g = useGame(), ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    ctx.fillStyle = "#1E3B2F";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(237,230,211,.28)";
    DOTS.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === "#") ctx.fillRect(x * 2, y * 2, 1, 1); });
  }, []);
  const at = save.clubs.map((c) => (c.home ? project(c.home.lat, c.home.lon) : null));
  const lines = rivalries(save).filter((r) => (r.tier || r.picked) && at[r.a] && at[r.b] && (focus === undefined || r.a === focus || r.b === focus)).slice(0, 24);
  const homeless = save.clubs.filter((c) => !c.home), placed = save.clubs.length - homeless.length;
  // Nobody has a town, or it's one club among real ones: an empty map says nothing.
  if (!placed || (placed < 2 && save.clubs.some((c) => c.real))) return null;
  const own = save.clubs.filter((c) => runs(save, c, g.account?.id) && townOpen(save, c));
  const mine = own.find((c) => !c.home), lent = own.find((c) => c.home?.late === "dealt"), rest = homeless.filter((c) => c !== mine && !c.real);
  return (
    <figure className="lmap">
      <div className="lmap-box">
        <canvas ref={ref} width={(MAP_W / DOT) * 2} height={(MAP_H / DOT) * 2} aria-hidden="true" />
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label={`Map of the league: ${save.clubs.filter((c) => c.home).map((c) => `${c.name} in ${placeLabel(c.home)}`).join("; ")}`}>
          {lines.map((r) => {
            const [x1, y1] = at[r.a]!, [x2, y2] = at[r.b]!;
            const tier = r.tier ?? tierOf(35)!;
            return <line key={r.key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={TIER_COLOR[tier]} strokeWidth={2 + r.heat / 14} strokeDasharray={r.heat < 35 ? "10 8" : undefined} strokeLinecap="square" opacity={0.95} />;
          })}
          {save.clubs.map((c, i) => {
            const p = at[i];
            if (!p) return null;
            const [bg, fg] = PENNANTS[c.color % PENNANTS.length]!;
            const big = focus === undefined || focus === i;
            return (
              <g key={c.id} transform={`translate(${Math.round(p[0])} ${Math.round(p[1])})`} opacity={big ? 1 : 0.75}>
                <rect x={-8} y={-8} width={16} height={16} fill={bg} stroke="#000" strokeWidth={3} />
                <g transform="translate(12 -12)">
                  <rect x={0} y={-14} width={c.abbr.length * 13 + 10} height={22} fill={bg} stroke="#000" strokeWidth={2} />
                  <text x={5} y={3} fill={fg} fontSize={18} fontFamily="var(--pixel, monospace)">{c.abbr}</text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
      {(mine || lent || rest.length > 0) && (
        <figcaption className="help">
          {mine && <>The {mine.name} have no home town yet. <Go to="studio">Pick one</Go> to get on the map and find your neighbors. </>}
          {lent && <>The league found the {lent.name} a home in {placeLabel(lent.home)}. Keep it, or <Go to="studio">pick your own town</Go>. </>}
          {rest.length > 0 && `No home town yet: ${rest.map((c) => c.name).join(", ")}.`}
        </figcaption>
      )}
    </figure>
  );
}

/** Two clubs' record, told for the one that leads it: "BRF 18-16". */
const led = (x: { w: number; l: number }, a: string, b: string) => (x.w === x.l ? rec(x) : x.w > x.l ? `${a} ${x.w}-${x.l}` : `${b} ${x.l}-${x.w}`);

function RivalRow({ save, r, side }: { save: LeagueSave; r: Rivalry; side?: boolean }) {
  const A = save.clubs[r.a]!, B = save.clubs[r.b]!;
  return (
    <li className="rv">
      <div className="rv-top">
        {!side && <Pennant color={A.color} abbr={A.abbr} logo={A.logo} />}
        <span className="rv-vs">vs.</span>
        <Pennant color={B.color} abbr={B.abbr} logo={B.logo} />
        <div className="rv-name">
          <b>{r.name}</b>
          <small>{side ? `the ${B.name}` : `${A.name} and ${B.name}`}{r.dist !== undefined ? ` · ${Math.round(r.dist).toLocaleString("en-US")} mi` : ""}</small>
        </div>
      </div>
      <div className="rv-heat"><Heat heat={r.heat} tier={r.tier} /><TierChip tier={r.tier} picked={r.picked} /></div>
      <div className="rv-rec">
        {/* In a first season both records are the same one (D-205). */}
        {r.all.w + r.all.l === 0 ? <span><small>All time</small> yet to meet</span> : r.all.w + r.all.l > r.now.w + r.now.l && <span><small>All time</small> {side ? rec(r.all) : led(r.all, A.abbr, B.abbr)}</span>}
        {r.now.w + r.now.l > 0 && <span><small>This season</small> {side ? rec(r.now) : led(r.now, A.abbr, B.abbr)}</span>}
        {r.all.close > 0 && <span><small>Close games</small> {r.all.close}</span>}
        {r.series.length > 0 && <span><small>October</small> {r.series.map((s) => `S${s.season} ${save.clubs[s.winner]?.abbr ?? "?"} ${s.wins}`).join(", ")}</span>}
      </div>
      <p className="rv-why">{whole(r.reasons.slice(0, side ? 4 : 2).join(" · "))}</p>
    </li>
  );
}

/** The league's rivalries as this person sees them (D-204): their own and their friends' come up first, then the hottest of the rest. */
export function RivalryBoard({ save, n = 4 }: { save: LeagueSave; n?: number }) {
  const g = useGame(), [all, setAll] = useState(false);
  const list = useMemo(() => {
    const mine = save.clubs.map((c) => runs(save, c, g.account?.id));
    const near = (r: Rivalry) => pull(save, r) + (mine[r.a] || mine[r.b] ? 30 : 0);
    return rivalries(save).filter((r) => r.tier || r.picked).sort((x, y) => near(y) - near(x));
  }, [save, g.account?.id]);
  return (
    <section className="rivalries">
      <div className="groupname">Rivalries</div>
      {list.length ? <ol className="rvlist">{(all ? list : list.slice(0, n)).map((r) => <RivalRow key={r.key} save={save} r={r} />)}</ol>
        : <p className="help">No rivalries yet. They come from neighbors (home towns), divisions, close games and playoff series, or a manager can name one on My club.</p>}
      {list.length > n && <button className="btn small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `All ${list.length} rivalries`}</button>}
      <LeagueMap save={save} />
    </section>
  );
}

/** A club's rivals, with its manager's controls. */
export function MyRivals({ save, ci, edit, onSave }: { save: LeagueSave; ci: number; edit: boolean; onSave: (s: LeagueSave) => void }) {
  const club = save.clubs[ci]!;
  const mode = club.rivalry?.mode ?? "auto";
  const list = rivalsOf(save, ci, 4);
  const picks = new Set(club.rivalry?.picks ?? []);
  const [naming, setNaming] = useState<string | null>(null);
  const [text, setText] = useState("");
  const put = (change: Parameters<typeof setRivalry>[1]) => onSave(updateClub(save, ci, setRivalry(club, change)));
  return (
    <section className="rivalries" style={{ marginTop: 16 }}>
      <div className="spread">
        <div className="groupname">Rivals</div>
        {edit && <Seg label="Which rivals" value={mode} onChange={(v) => put({ mode: v })} options={[{ value: "auto", label: "The league decides" }, { value: "mine", label: "Only my picks" }]} />}
      </div>
      <p className="help" style={{ marginTop: 0 }}>{mode === "mine" ? "Only the clubs you pick count as your rivals here." : "Made by distance between towns, divisions, close games, pennant races and playoff series, and any club you pick. Rivalry games draw bigger crowds and make the paper; they never change how a game plays."}</p>
      {list.length ? (
        <ol className="rvlist">
          {list.map((r) => {
            const other = save.clubs[r.b]!;
            return (
              <div key={r.key}>
                <RivalRow save={save} r={r} side />
                {edit && (
                  <div className="row" style={{ margin: "-4px 0 10px" }}>
                    {naming === other.id
                      ? <><input aria-label="Rivalry name" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} style={{ flex: "1 1 180px" }} /><button className="btn small" onClick={() => { put({ name: [other.id, text] }); setNaming(null); }}>Save name</button><button className="btn small" onClick={() => setNaming(null)}>Cancel</button></>
                      : <button className="btn small" onClick={() => { setNaming(other.id); setText(club.rivalry?.names?.[other.id] ?? r.name); }}>Name it</button>}
                    {picks.has(other.id) && <button className="btn small" onClick={() => put({ unpick: other.id })}>Not a rival</button>}
                  </div>
                )}
              </div>
            );
          })}
        </ol>
      ) : <p className="muted">{mode === "mine" ? "You haven't picked a rival yet." : "No rivals yet: they build as the seasons go. Set a home town in the club builder for neighbors, or pick one."}</p>}
      {edit && picks.size < 3 && (
        <select aria-label="Pick a rival" value="" onChange={(e) => { if (e.target.value) put({ pick: e.target.value }); }} style={{ width: "auto", maxWidth: 300 }}>
          <option value="">Pick a rival…</option>
          {save.clubs.filter((c) => c.id !== club.id && !picks.has(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      <LeagueMap save={save} focus={ci} />
    </section>
  );
}

/** "RIVALRY" on a game between rivals. */
export function RivalTag({ save, away, home }: { save: LeagueSave; away: string; home: string }) {
  const r = rivalryOf(save, away, home);
  if (!r || !flagged(save, r)) return null;
  const tier = r.tier ?? "Heated";
  return <span className="rvtag" style={tierTag(tier)} title={`${r.name}: ${tier}, heat ${r.heat}`}>Rivalry</span>;
}
