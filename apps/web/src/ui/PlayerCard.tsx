/**
 * The player card: who he was, his whole real season, what he costs and how
 * much he can play, and every other season of his career in the pool.
 * Grades and the sim's own value appear only when the league's scouting
 * report allows them (D-100). Every number has a scale beside it (DESIGN.md rule 1).
 * D-177: a card face (league band, the headline number, the key line, price and
 * playing time) over tabs, with the sign and drop buttons pinned at the bottom.
 */
import { ATTRS, attrWord, defRuns, fieldPositions, hitterAvailability, hitterProfile, isPitcher, isStarter, leagueFamily, naturalPositions, overallOf, paceOuts, pacePa, pitcherAvailability, pitcherProfile, type Card, type Pool, type TeamIndex } from "@prime/draft";
import { leagueName, scoutSees, type LeagueSettings, type Scouting } from "@prime/league";
import { useState } from "react";
import type { WebCard } from "../data/compact.js";
import { Avatar } from "./Avatar.js";
import { lookOf } from "../game/avatar.js";
import { RatingChips } from "./Ratings.js";
import { ScoutNote } from "./Scout.js";
import { COL, fmt, visible } from "../game/columns.js";
import { fmtIp } from "../game/format.js";
import { usageOf } from "../game/rules.js";
import { attrsOf } from "../game/attrs.js";
import { gloveWord, Grade, gradeColor, Hand, money } from "./kit.js";

const HIT = [["contact", "Contact"], ["power", "Power"], ["eye", "Eye"], ["avoid_k", "Avoid K"], ["speed", "Speed"]] as const;
const PIT = [["stuff", "Stuff"], ["control", "Control"], ["hr_avoid", "HR avoid"], ["contact_mgmt", "Contact mgmt"], ["stamina", "Stamina"]] as const;
/** The order the ETL writes fielding grades in (D-090): [defense, range, hands, arm]. */
const DEF_LABEL = ["Glove", "Range", "Hands", "Arm"];
const FIELD_ORDER = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
const BAT_LINE = ["g", "pa", "ab", "r", "h", "2b", "3b", "hr", "rbi", "sb", "cs", "bb", "so", "hbp", "avg", "obp", "slg", "ops", "opsPlus", "tb", "iso", "babip", "kPct", "bbPct"];
const PIT_LINE = ["w", "l", "era", "pg", "gs", "cg", "sho", "sv", "ip", "ph", "er", "phr", "pbb", "pso", "whip", "eraPlus", "fip", "so9", "bb9", "hr9", "pkPct", "pbbPct"];

function Bars({ items, ratings }: { items: readonly (readonly [string, string])[]; ratings: Partial<Record<string, number>> }) {
  return (
    <div className="bars">
      {items.map(([k, label]) => {
        const g = ratings[k];
        const pct = g === undefined ? 0 : ((g - 20) / 60) * 100;
        return (
          <div className="b" key={k}>
            <span>{label}</span>
            <span className="track" aria-hidden="true"><i style={{ width: `${pct}%`, background: g === undefined ? "transparent" : gradeColor(g) }} /><b /></span>
            <Grade g={g} />
          </div>
        );
      })}
    </div>
  );
}

const ft = (inches?: number) => (inches ? `${Math.floor(inches / 12)}'${inches % 12}"` : "");

/** 0-100 ratings (D-147), grouped, with a bar and the number. */
function Ratings({ card }: { card: Card }) {
  const a = attrsOf(card);
  const groups = ["Overall", "Hitting", "Running", "Fielding", "Pitching"] as const;
  if (!Object.keys(a).length) return null;
  return (
    <section>
      <h3>Ratings <small className="muted">0-100</small></h3>
      <div className="r100">
        {groups.map((g) => {
          const rows = ATTRS.filter((x) => x.group === g && a[x.key] !== undefined);
          if (!rows.length) return null;
          return (
            <div key={g} className="r100-g">
              <span className="label">{g}</span>
              {rows.map((x) => { const v = a[x.key]!; return (
                <div key={x.key} className="r100-r" title={`${x.label}: ${x.help} ${v} means better than ${v}% of regulars in history, against his own league.`}>
                  <span>{x.label}</span>
                  <span className="track" aria-hidden="true"><i style={{ width: `${v}%`, background: gradeColor(20 + (v / 100) * 60) }} /></span>
                  <b className="mono">{v}</b>
                  <small className="muted">{attrWord(v)}</small>
                </div>
              ); })}
            </div>
          );
        })}
      </div>
      <p className="help">Each rating is a percentile: 75 means better than 75% of the regulars in history at that skill, each measured against his own league that season. They come from the same rates the sim plays, so a rating never disagrees with what he does in games. Fielding is at his main position; stamina is outs per outing (99 is nine innings).</p>
    </section>
  );
}

/** A made-up player's career so far (D-166): a rookie, or his nth year as a pro; a rookie-draft pick is a drafted prospect. */
function proYears(d: NonNullable<Card["dyn"]>): string {
  if (d.debut === undefined) return "a drafted prospect";
  const n = d.season - d.debut + 1;
  if (n <= 1) return "made up, a rookie";
  const th = n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `made up, his ${n}${th} year as a pro`;
}

/** The band across the card's top, by league (D-177): AL red, NL navy, Negro Leagues gold, the 1800s leagues brown, made-up players green. */
function bandOf(c: Card): string {
  if (c.dyn?.gen) return "#2f5a3a";
  const fam = leagueFamily(c.lg);
  if (fam === "negro") return "#7a5410";
  if (c.lg === "AL") return "#8c2f24";
  if (c.lg === "NL") return "#22466b";
  return "#5a4632";
}

type Tab = "season" | "ratings" | "fielding" | "career";

/** A big number on the card face, with its label (a stat that wasn't kept that season is marked "~"). */
function Key({ card, k, label }: { card: Card; k: string; label?: string }) {
  const col = COL.get(k);
  if (!col) return null;
  const v = col.get(card), est = col.est?.(card) && v !== undefined;
  return <div className="pc-key" title={col.title}><span>{label ?? col.label}</span><b className={est ? "est" : undefined}>{est ? "~" : ""}{fmt(col, v)}</b></div>;
}

/** A season's line as a grid of labeled numbers: no sideways scrolling on a phone (D-177). */
function StatGrid({ card, keys, see }: { card: Card; keys: string[]; see: Scouting }) {
  const cols = keys.map((k) => COL.get(k)!).filter((c) => c && visible(c, see));
  return (
    <dl className="pc-grid">
      {cols.map((col) => {
        const v = col.get(card), est = col.est?.(card) && v !== undefined;
        return <div key={col.key} title={est ? `${col.title}. Estimated: not recorded that season` : col.title}><dt>{col.label}</dt><dd className={est ? "est" : undefined}>{est ? "~" : ""}{fmt(col, v)}</dd></div>;
      })}
    </dl>
  );
}

/** A short schedule is scaled up to 162 games: what his season adds to a club's playing time (D-204). */
function CountsAs({ real, paced, what }: { real: number; paced: number; what: string }) {
  if (!(paced > real * 1.1)) return null;
  const n = Math.round(paced).toLocaleString("en-US");
  return <small title={`His schedule was shorter than 162 games, so his ${what} are scaled up: he adds ${n} to a club's total.`}>counts as {n}</small>;
}

export function PlayerCard({ card, settings, teams, actions, scouting, pool, onPick, ratings }: {
  card: Card; settings?: LeagueSettings; teams?: TeamIndex; actions?: React.ReactNode;
  /** Defaults to the league's; real stats only outside a league. */
  scouting?: Scouting;
  /** With a pool, the card lists his other seasons; tapping one opens it. */
  pool?: Pool; onPick?: (c: Card) => void;
  /** Show 0-100 ratings; defaults to the league's setting. */
  ratings?: boolean;
}) {
  const c = card as WebCard;
  const see = scouting ?? settings?.draft.scouting ?? "stats";
  // A dynasty player (D-163) has no real line for the player he is now: grades at every scouting level.
  const dyn = c.dyn;
  const adjusted = scoutSees(see, "stats"), grades = scoutSees(see, "grades") || !!dyn, full = scoutSees(see, "full");
  const show100 = !!(ratings ?? settings?.draft.ratings);
  const hp = hitterProfile(c), pp = pitcherProfile(c);
  const usage = settings ? usageOf(settings) : undefined;
  const club = teams?.teams.find((t) => t.year === c.year && t.id === (c.team ?? c.stints[0]?.[0]));
  const fam = leagueFamily(c.lg);
  const nat = naturalPositions(c), field = fieldPositions(c);
  const pitcher = isPitcher(c) && (c.pos === "P" || c.twoWay);
  const hitter = !!c.bat && (c.pos !== "P" || c.twoWay);
  const mainPit = pitcher && !c.twoWay;
  const avail = usage ? (pitcher ? pitcherAvailability(c, usage, isStarter(c)) : hitterAvailability(c, usage)) : null;
  // A starter with a short season can still pitch relief all year, and is priced for whichever is worth more (D-197).
  const relief = usage && avail !== null && avail < 0.995 && pitcher && isStarter(c) ? pitcherAvailability(c, usage, false) : null;
  const plus = mainPit ? c.pline?.eraPlus : c.line?.opsPlus;
  const career = pool?.byPerson.get(c.person)?.slice().sort((a, b) => a.year - b.year) ?? [];
  const defs = Object.entries(c.def ?? {}).filter((e): e is [string, (number | null)[]] => !!e[1])
    .sort((a, b) => (c.posG[b[0] as keyof typeof c.posG] ?? 0) - (c.posG[a[0] as keyof typeof c.posG] ?? 0) || FIELD_ORDER.indexOf(a[0]) - FIELD_ORDER.indexOf(b[0]))
    .map(([p, g]) => [p, g, defRuns(c, p as never)] as const);
  const games = Object.entries(c.posG).filter(([, g]) => (g ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const hasLine = !!((hitter && c.line && c.pa) || (pitcher && c.pline && c.ip));
  const tabs: { id: Tab; label: string }[] = [
    { id: "season", label: dyn ? "Real season" : `${c.year} season` },
    ...(grades || show100 ? [{ id: "ratings" as Tab, label: "Ratings" }] : []),
    ...(games.length > 0 || c.fld || defs.length ? [{ id: "fielding" as Tab, label: "Fielding" }] : []),
    ...(career.length > 1 ? [{ id: "career" as Tab, label: `Career (${career.length})` }] : []),
  ];
  const [want, setTab] = useState<Tab>(hasLine ? "season" : "ratings");
  const tab = tabs.some((t) => t.id === want) ? want : tabs[0]!.id;
  const bio = [c.bio?.born ? `Born ${c.bio.born}` : "", c.bio?.ht || c.bio?.wt ? `${ft(c.bio?.ht)}${c.bio?.ht && c.bio?.wt ? ", " : ""}${c.bio?.wt ? `${c.bio.wt} lb` : ""}` : "", c.bio?.debut && !dyn ? `debut ${c.bio.debut}${c.year > c.bio.debut ? ` (year ${c.year - c.bio.debut + 1})` : " (rookie)"}` : ""].filter(Boolean).join(" · ");

  return (
    <article className="pcard" aria-label={`${c.name}, ${c.year}`}>
      <header className="pc-face" style={{ ["--band" as string]: bandOf(c) }}>
        <div className="pc-band">
          <span>{dyn ? `Season ${dyn.season}` : c.year} · {dyn?.gen ? "made up" : fam === "negro" && leagueName(c.lg) === c.lg ? `Negro Leagues · ${c.lg}` : leagueName(c.lg)}</span>
          <span className="pc-pos">{c.pos}{c.twoWay ? " · two-way" : pitcher ? ` · ${isStarter(c) ? "starter" : "reliever"}` : ""}</span>
        </div>
        <div className="pc-id">
          <div className="pc-photo">
          <Avatar card={c} size={84} />
          {grades ? (
            <div className="ovr" title="Overall, 20-80 (50 is an average regular)">{c.ovr ?? (dyn ? overallOf(c.war) : "–")}<small>OVR</small></div>
          ) : adjusted ? (
            <div className="ovr" title={mainPit ? "ERA+ that season: 100 is league average, higher is better" : "OPS+ that season: 100 is league average"}>{plus ?? "–"}<small>{mainPit ? "ERA+" : "OPS+"}</small></div>
          ) : (
            <div className="ovr" title={mainPit ? "Earned run average that season" : "On-base plus slugging that season"}>{mainPit ? (c.pline?.era?.toFixed(2) ?? "–") : c.line?.obp !== undefined && c.line?.slg !== undefined ? (c.line.obp + c.line.slg).toFixed(3).replace(/^0/, "") : "–"}<small>{mainPit ? "ERA" : "OPS"}</small></div>
          )}
          </div>
          <div className="pc-name">
            <h2>{c.name}</h2>
            <div className="pc-sub">{dyn ? (dyn.gen ? proYears(dyn) : `grown from his ${c.year} card`) : club ? club.name : c.stints.map((s) => s[0]).join("/")}{c.age !== undefined && <> · age {c.age}</>}</div>
            <div className="pc-hands">
              <span className="bt"><Hand est={c.handEst} bats={c.bats} throws={c.throws} role="bat" /><span>Bats {c.bats === "B" ? "both" : c.bats === "L" ? "left" : c.bats === "R" ? "right" : "?"}</span></span>
              <span className="bt"><Hand est={c.handEst} bats={c.bats} throws={c.throws} role="pit" /><span>Throws {c.throws === "L" ? "left" : c.throws === "R" ? "right" : "?"}</span></span>
              {!pitcher && field.length > 0 && <span>Plays {nat.join(", ")}{field.length > nat.length ? <span className="muted"> (can move to {field.filter((p) => !nat.includes(p)).join(", ")})</span> : null}</span>}
            </div>
          </div>
        </div>
        {hasLine && (
          <div className="pc-keys">
            {mainPit ? <>
              <div className="pc-key" title="Wins and losses"><span>W-L</span><b>{c.pline?.w ?? 0}-{c.pline?.l ?? 0}</b></div>
              <Key card={c} k="era" /><Key card={c} k="ip" /><Key card={c} k="pso" label="SO" /><Key card={c} k="pbb" label="BB" /><Key card={c} k="whip" />
            </> : <>
              <Key card={c} k="avg" /><Key card={c} k="obp" /><Key card={c} k="slg" /><Key card={c} k="hr" /><Key card={c} k="rbi" /><Key card={c} k="sb" />
            </>}
          </div>
        )}
        <dl className="pc-meta">
          <div><dt>Salary</dt><dd>{money(c.salary)}</dd></div>
          {avail !== null && <div><dt>{relief !== null ? "Can start" : "Can play"}</dt><dd title={relief !== null ? "Share of a rotation spot his playing-time budget covers" : "Share of a full job this card's playing-time budget covers"}>{Math.round(avail * 100)}%</dd></div>}
          {relief !== null && <div><dt>Or relieve</dt><dd title="Share of a full bullpen job his playing-time budget covers">{Math.round(relief * 100)}%</dd></div>}
          {c.pa !== undefined && !dyn?.gen && hitter && <div><dt>{dyn ? `PA in ${c.year}` : "Real PA"}</dt><dd>{c.pa}{!dyn && <CountsAs real={c.pa} paced={pacePa(c)} what="plate appearances" />}</dd></div>}
          {c.ip !== undefined && !dyn?.gen && pitcher && <div><dt>{dyn ? `IP in ${c.year}` : "Real IP"}</dt><dd>{fmtIp(Math.round(c.ip * 3))}{!dyn && <CountsAs real={c.ip} paced={paceOuts(c) / 3} what="innings" />}</dd></div>}
          {full && <div><dt>Sim value</dt><dd title="Wins above replacement in this league's sim, per its playing-time rules">{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)} W</dd></div>}
        </dl>
        {show100 && <RatingChips card={c} role={mainPit ? "pit" : "bat"} force />}
        {bio && <p className="pc-bio">{bio}</p>}
        <LookLine card={c} career={career} />
        <ScoutNote card={c} />
      </header>

      {tabs.length > 1 && (
        <div className="viewtabs pc-tabs" role="tablist" aria-label="Card sections">
          {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
      )}

      {tab === "season" && (
        <section className="pc-body">
          {!hasLine && <p className="muted">No real season on record for this card{dyn?.gen ? ": a made-up player has only his ratings" : ""}.</p>}
          {hitter && c.line && c.pa ? <>
            {pitcher && <h3>Hitting</h3>}
            {dyn && <span className="label">His real {c.year} season, the card he grew from</span>}
            <StatGrid card={c} keys={BAT_LINE} see={see} />
            {full && hp && <p className="small"><span className="label">Plays in a modern league like, per 600 PA</span><span className="mono">{hp.obp.toFixed(3).replace(/^0/, "")} OBP · {hp.slg.toFixed(3).replace(/^0/, "")} SLG · {hp.hr600.toFixed(0)} HR · {hp.bb600.toFixed(0)} BB · {hp.k600.toFixed(0)} K</span></p>}
          </> : null}
          {pitcher && c.pline && c.ip ? <>
            {hitter && <h3>Pitching</h3>}
            {dyn && !hitter && <span className="label">His real {c.year} season, the card he grew from</span>}
            <StatGrid card={c} keys={PIT_LINE} see={see} />
            {full && pp && <p className="small"><span className="label">Plays in a modern league like, per 9</span><span className="mono">{pp.k9.toFixed(1)} K · {pp.bb9.toFixed(1)} BB · {pp.hr9.toFixed(2)} HR</span></p>}
          </> : null}
          <p className="help">The card plays as the real season regularized for sample size and era: a 40-PA hot streak plays like the hitter he was over his career, not like an all-time great. OPS+ and ERA+ compare him with his own league that season (100 is average); "~" marks a number that wasn't recorded and is estimated.</p>
        </section>
      )}

      {tab === "ratings" && (
        <section className="pc-body">
          {grades && hitter && c.bat && <><h3>Hitting <small className="muted">20-80</small></h3><Bars items={HIT} ratings={c.bat.ratings} /></>}
          {grades && pitcher && c.pit && <><h3>Pitching <small className="muted">20-80</small></h3><Bars items={PIT} ratings={c.pit.ratings} /></>}
          {grades && <p className="help">The scout's 20-80 scale: 50 is an average regular, 60 plus, 70 all-star, 80 the best there is.</p>}
          {show100 && <Ratings card={c} />}
        </section>
      )}

      {tab === "fielding" && (
        <section className="pc-body">
          {defs.length > 0 && (
            <p className="glove-sum">
              <Grade g={defs[0]![1][0]} />
              <span><b>{gloveWord(defs[0]![1][0])}</b> at {defs[0]![0]}{defs[0]![2] !== null ? <span className="mono"> · {defs[0]![2]! >= 0 ? "+" : ""}{defs[0]![2]!.toFixed(0)} runs per 150 games in the sim</span> : null}</span>
            </p>
          )}
          {games.length > 0 && <p className="small" style={{ margin: "4px 0" }}><span className="label">Games by position</span><span className="mono">{games.map(([p, g]) => `${p} ${g}`).join(" · ")}</span></p>}
          {defs.length > 0 && (
            <div className="scroll">
              <table className="t glove">
                <thead><tr><th className="l">Pos</th><th>G</th>{DEF_LABEL.map((l) => <th key={l}>{l}</th>)}<th title="Runs per 150 games his glove saves at this position in the sim, against an average fielder there">Runs</th><th className="l">Scout says</th></tr></thead>
                <tbody>{defs.map(([p, g, r]) => (
                  <tr key={p}><td className="l">{p}</td><td>{c.posG[p as keyof typeof c.posG] ?? 0}</td>{DEF_LABEL.map((_, i) => <td key={i}><Grade g={g[i]} title={g[i] == null ? (i === 1 ? "Catchers have no range grade" : i === 3 ? "Infield arms count in range and double plays" : "Not rated") : undefined} /></td>)}<td className="mono">{r === null ? "–" : `${r >= 0 ? "+" : ""}${r.toFixed(0)}`}</td><td className="l small">{gloveWord(g[0])}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {c.fld && <><span className="label" style={{ marginTop: 10 }}>The real fielding line</span><FieldingLine fld={c.fld} /></>}
          {adjusted && c.fldRuns !== undefined && <p className="small" style={{ margin: "6px 0" }}><span className="label">Fielding runs</span><span className="mono">{c.fldRuns >= 0 ? "+" : ""}{c.fldRuns.toFixed(1)}</span> <span className="muted">above an average fielder at his positions, from plays made, errors, arm and double plays against his league</span></p>}
          <p className="help">Fielding grades are on the 20-80 scout's scale against regulars at the same position in his era: 50 is an average regular there, 60 plus, 70 Gold Glove, 40 a liability. Glove is the whole package; range is plays made, hands is errors avoided, arm is outfield assists or a catcher's runners caught. In games, the grade at the position he plays turns hits into outs (or outs into hits), worth the runs shown. Every league sees these, at any scouting level.</p>
        </section>
      )}

      {tab === "career" && (
        <section className="pc-body">
          <p className="help" style={{ marginTop: 0 }}>Every season of his in the pool{onPick ? ": tap one to open it" : ""}.</p>
          <div className="scroll">
            <table className="t career">
              <thead><tr><th className="l">Year</th><th className="l">Tm</th><th>$</th>{hitter ? <><th>PA</th><th>HR</th><th>AVG</th><th>OBP</th><th>SLG</th><th>OPS+</th></> : null}{pitcher ? <><th>IP</th><th>W-L</th><th>ERA</th><th>SO</th><th>ERA+</th></> : null}</tr></thead>
              <tbody>
                {career.map((x) => (
                  <tr key={x.id} className={x.id === c.id ? "me" : ""} onClick={() => x.id !== c.id && onPick?.(x)} style={{ cursor: onPick && x.id !== c.id ? "pointer" : undefined }}>
                    <td className="l">{onPick && x.id !== c.id ? <button className="rowbtn" onClick={(e) => { e.stopPropagation(); onPick(x); }}>{x.year}</button> : x.year}</td>
                    <td className="l">{x.team ?? x.stints[0]?.[0]}</td><td className="price">{money(x.salary)}</td>
                    {hitter ? ["pa", "hr", "avg", "obp", "slg", "opsPlus"].map((k) => <td key={k}>{fmt(COL.get(k)!, COL.get(k)!.get(x))}</td>) : null}
                    {pitcher ? <><td>{fmt(COL.get("ip")!, COL.get("ip")!.get(x))}</td><td>{x.pline ? `${x.pline.w ?? 0}-${x.pline.l ?? 0}` : ""}</td>{["era", "pso", "eraPlus"].map((k) => <td key={k}>{fmt(COL.get(k)!, COL.get(k)!.get(x))}</td>)}</> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {actions && <div className="pc-actions">{actions}</div>}
    </article>
  );
}

/** The real fielding line by position (D-136): putouts, assists, errors, double plays, fielding percentage, and plays per game; a catcher's passed balls and runners caught where kept. */
function FieldingLine({ fld }: { fld: Record<string, (number | null)[]> }) {
  const rows = Object.entries(fld).filter(([, l]) => (l[0] ?? 0) > 0).sort((a, b) => (b[1][0] ?? 0) - (a[1][0] ?? 0));
  if (!rows.length) return null;
  const catcher = rows.some(([p, l]) => p === "C" && l.length > 5);
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : String(v));
  return (
    <div className="scroll">
      <table className="t" style={{ maxWidth: 520 }}>
        <thead><tr><th className="l">Pos</th><th>G</th><th>PO</th><th>A</th><th>E</th><th>DP</th><th title="Fielding percentage: (PO + A) / (PO + A + E)">Fld%</th><th title="Range factor: putouts and assists per game">RF/G</th>{catcher && <><th title="Passed balls">PB</th><th title="Stolen bases allowed">SB</th><th title="Runners caught stealing">CS</th><th title="Share of base stealers thrown out">CS%</th></>}</tr></thead>
        <tbody>{rows.map(([p, l]) => {
          const [g, po, a, e, dp, pb, sb, cs] = l;
          const ch = (po ?? 0) + (a ?? 0) + (e ?? 0);
          const c = p === "C" && l.length > 5;
          return (
            <tr key={p}>
              <td className="l">{p}</td><td>{n(g)}</td><td>{n(po)}</td><td>{n(a)}</td><td>{n(e)}</td><td>{n(dp)}</td>
              <td>{ch && po !== null && a !== null && e !== null ? (((po ?? 0) + (a ?? 0)) / ch).toFixed(3).replace(/^0/, "") : "–"}</td>
              <td>{g && po !== null && a !== null ? (((po ?? 0) + (a ?? 0)) / g).toFixed(2) : "–"}</td>
              {catcher && (c ? <><td>{n(pb)}</td><td>{n(sb)}</td><td>{n(cs)}</td><td>{sb != null && cs != null && sb + cs > 0 ? `${Math.round((100 * cs) / (sb + cs))}%` : "–"}</td></> : <><td /><td /><td /><td /></>)}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

/** What his little player wears and why (D-180). */
function LookLine({ card, career }: { card: Card; career: Card[] }) {
  const l = lookOf(card, career);
  const sig = l.notes.slice(1);
  return <p className="pc-look"><span className="px">Look</span> {l.notes[0]}{sig.length ? <> · <b>{sig.join(" · ")}</b></> : null}</p>;
}
