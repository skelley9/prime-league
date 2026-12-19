/**
 * The player card: who he was, his whole real season, what he costs and how
 * much he can play, and every other season of his career in the pool.
 * Grades and the sim's own value appear only when the league's scouting
 * report allows them (D-100). Every number has a scale beside it (DESIGN.md rule 1).
 */
import { ATTRS, attrWord, defRuns, fieldPositions, hitterAvailability, hitterProfile, isPitcher, isStarter, leagueFamily, naturalPositions, overallOf, pitcherAvailability, pitcherProfile, type Card, type Pool, type TeamIndex } from "@prime/draft";
import { scoutSees, type LeagueSettings, type Scouting } from "@prime/league";
import type { WebCard } from "../data/compact.js";
import { COL, fmt, visible } from "../game/columns.js";
import { usageOf } from "../game/rules.js";
import { attrsOf } from "../game/attrs.js";
import { gloveWord, Grade, gradeColor, Hand, money } from "./kit.js";

const HIT = [["contact", "Contact"], ["power", "Power"], ["eye", "Eye"], ["avoid_k", "Avoid K"], ["speed", "Speed"]] as const;
const PIT = [["stuff", "Stuff"], ["control", "Control"], ["hr_avoid", "HR avoid"], ["contact_mgmt", "Contact mgmt"], ["stamina", "Stamina"]] as const;
const LEAGUE_NAME: Record<string, string> = { AL: "American League", NL: "National League", NA: "National Association", AA: "American Association", UA: "Union Association", PL: "Players' League", FL: "Federal League" };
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

function StatRow({ card, keys, see }: { card: Card; keys: string[]; see: Scouting }) {
  const cols = keys.map((k) => COL.get(k)!).filter((c) => visible(c, see));
  return (
    <div className="scroll">
      <table className="t statline">
        <thead><tr>{cols.map((c) => <th key={c.key} title={c.title}>{c.label}</th>)}</tr></thead>
        <tbody><tr>{cols.map((c) => { const v = c.get(card), est = c.est?.(card) && v !== undefined; return <td key={c.key} className={est ? "est" : undefined} title={est ? "Estimated: not recorded that season" : undefined}>{est ? "~" : ""}{fmt(c, v)}</td>; })}</tr></tbody>
      </table>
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
  const hp = hitterProfile(c), pp = pitcherProfile(c);
  const usage = settings ? usageOf(settings) : undefined;
  const club = teams?.teams.find((t) => t.year === c.year && t.id === (c.team ?? c.stints[0]?.[0]));
  const fam = leagueFamily(c.lg);
  const nat = naturalPositions(c), field = fieldPositions(c);
  const pitcher = isPitcher(c) && (c.pos === "P" || c.twoWay);
  const hitter = !!c.bat && (c.pos !== "P" || c.twoWay);
  const avail = usage ? (pitcher ? pitcherAvailability(c, usage, isStarter(c)) : hitterAvailability(c, usage)) : null;
  const plus = pitcher && !c.twoWay ? c.pline?.eraPlus : c.line?.opsPlus;
  const career = pool?.byPerson.get(c.person)?.slice().sort((a, b) => a.year - b.year) ?? [];
  const defs = Object.entries(c.def ?? {}).filter((e): e is [string, (number | null)[]] => !!e[1])
    .sort((a, b) => (c.posG[b[0] as keyof typeof c.posG] ?? 0) - (c.posG[a[0] as keyof typeof c.posG] ?? 0) || FIELD_ORDER.indexOf(a[0]) - FIELD_ORDER.indexOf(b[0]))
    .map(([p, g]) => [p, g, defRuns(c, p as never)] as const);
  const games = Object.entries(c.posG).filter(([, g]) => (g ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return (
    <div className="pcard">
      <div className="head">
        {grades ? (
          <div className="ovr" title="Overall, 20-80 (50 is an average regular)">{c.ovr ?? (dyn ? overallOf(c.war) : "–")}<small>OVR</small></div>
        ) : (
          adjusted ? <div className="ovr" title={pitcher && !c.twoWay ? "ERA+ that season: 100 is league average, higher is better" : "OPS+ that season: 100 is league average"}>{plus ?? "–"}<small>{pitcher && !c.twoWay ? "ERA+" : "OPS+"}</small></div>
          : <div className="ovr" title={pitcher && !c.twoWay ? "Earned run average that season" : "On-base plus slugging that season"}>{pitcher && !c.twoWay ? (c.pline?.era?.toFixed(2) ?? "–") : c.line?.obp !== undefined && c.line?.slg !== undefined ? (c.line.obp + c.line.slg).toFixed(3).replace(/^0/, "") : "–"}<small>{pitcher && !c.twoWay ? "ERA" : "OPS"}</small></div>
        )}
        <div>
          <h2 style={{ fontSize: 30 }}>{c.name}</h2>
          <div className="muted">
            {dyn ? <>Season {dyn.season} · {dyn.gen ? proYears(dyn) : `grown from his ${c.year} card`}</> : <>{c.year} · {club ? club.name : c.stints.map((s) => s[0]).join("/")} · {LEAGUE_NAME[c.lg] ?? (fam === "negro" ? `Negro Leagues (${c.lg})` : c.lg)}</>}
            {c.age !== undefined && <> · age {c.age}</>}
          </div>
          <div className="row small" style={{ marginTop: 4 }}>
            <span className="bt"><Hand est={c.handEst} bats={c.bats} throws={c.throws} role="bat" /><span>Bats {c.bats === "B" ? "both" : c.bats === "L" ? "left" : c.bats === "R" ? "right" : "?"}</span><Hand est={c.handEst} bats={c.bats} throws={c.throws} role="pit" /><span>Throws {c.throws === "L" ? "left" : c.throws === "R" ? "right" : "?"}</span></span>
            <span className="tag">{c.pos}</span>
            {c.twoWay && <span className="tag">Two-way</span>}
            {pitcher && <span className="tag">{isStarter(c) ? "Starter" : "Reliever"}</span>}
            {!pitcher && field.length > 0 && <span className="muted">Plays {nat.join(", ")}{field.length > nat.length ? `; can move to ${field.filter((p) => !nat.includes(p)).join(", ")}` : ""}</span>}
          </div>
        </div>
      </div>
      <dl>
        <div><dt>Salary</dt><dd>{money(c.salary)}</dd></div>
        {full && <div><dt>Sim value</dt><dd title="Wins above replacement in this league's sim, per its playing-time rules">{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)} W</dd></div>}
        {c.pa !== undefined && !dyn?.gen && <div><dt>{dyn ? `PA in ${c.year}` : "Real PA"}</dt><dd>{c.pa}</dd></div>}
        {c.ip !== undefined && !dyn?.gen && <div><dt>{dyn ? `IP in ${c.year}` : "Real IP"}</dt><dd>{c.ip.toFixed(1)}</dd></div>}
        {avail !== null && <div><dt>Can play</dt><dd title="Share of a full job this card's playing-time budget covers">{Math.round(avail * 100)}%</dd></div>}
        {c.bio?.born && <div><dt>Born</dt><dd>{c.bio.born}</dd></div>}
        {(c.bio?.ht || c.bio?.wt) && <div><dt>Size</dt><dd>{ft(c.bio.ht)}{c.bio.ht && c.bio.wt ? ", " : ""}{c.bio.wt ? `${c.bio.wt} lb` : ""}</dd></div>}
        {c.bio?.debut && !dyn && <div><dt>Debut</dt><dd>{c.bio.debut}{c.year > c.bio.debut ? ` (year ${c.year - c.bio.debut + 1})` : " (rookie)"}</dd></div>}
      </dl>
      {actions && <div className="row">{actions}</div>}
      {(ratings ?? settings?.draft.ratings) && <Ratings card={c} />}
      {hitter && (
        <section>
          <h3>Hitting</h3>
          {grades && c.bat && <Bars items={HIT} ratings={c.bat.ratings} />}
          {c.line && c.pa ? <><span className="label" style={{ marginTop: 8 }}>{dyn ? `His real ${c.year} season, the card he grew from` : `${c.year} season`}</span><StatRow card={c} keys={BAT_LINE} see={see} /></> : null}
          {full && hp && <p className="small"><span className="label">Plays in a modern league like, per 600 PA</span><span className="mono">{hp.obp.toFixed(3).replace(/^0/, "")} OBP · {hp.slg.toFixed(3).replace(/^0/, "")} SLG · {hp.hr600.toFixed(0)} HR · {hp.bb600.toFixed(0)} BB · {hp.k600.toFixed(0)} K</span></p>}
        </section>
      )}
      {c.pit && pitcher && (
        <section>
          <h3>Pitching</h3>
          {grades && <Bars items={PIT} ratings={c.pit.ratings} />}
          {c.pline && c.ip ? <><span className="label" style={{ marginTop: 8 }}>{dyn ? `His real ${c.year} season, the card he grew from` : `${c.year} season`}</span><StatRow card={c} keys={PIT_LINE} see={see} /></> : null}
          {full && pp && <p className="small"><span className="label">Plays in a modern league like, per 9</span><span className="mono">{pp.k9.toFixed(1)} K · {pp.bb9.toFixed(1)} BB · {pp.hr9.toFixed(2)} HR</span></p>}
        </section>
      )}
      {(games.length > 0 || c.fldRuns !== undefined || c.fld) && (
        <section>
          <h3>Fielding</h3>
          {games.length > 0 && <p className="small" style={{ margin: "4px 0" }}><span className="label">Games by position</span><span className="mono">{games.map(([p, g]) => `${p} ${g}`).join(" · ")}</span></p>}
          {c.fld && <FieldingLine fld={c.fld} />}
          {adjusted && c.fldRuns !== undefined && <p className="small" style={{ margin: "4px 0" }}><span className="label">Fielding runs</span><span className="mono">{c.fldRuns >= 0 ? "+" : ""}{c.fldRuns.toFixed(1)}</span> <span className="muted">above an average fielder at his positions, from plays made, errors, arm and double plays against his league</span></p>}
          {defs.length > 0 && (
            <>
              <p className="glove-sum">
                <Grade g={defs[0]![1][0]} />
                <span><b>{gloveWord(defs[0]![1][0])}</b> at {defs[0]![0]}{defs[0]![2] !== null ? <span className="mono"> · {defs[0]![2]! >= 0 ? "+" : ""}{defs[0]![2]!.toFixed(0)} runs per 150 games in the sim</span> : null}</span>
              </p>
              <div className="scroll">
                <table className="t glove">
                  <thead><tr><th className="l">Pos</th><th>G</th>{DEF_LABEL.map((l) => <th key={l}>{l}</th>)}<th title="Runs per 150 games his glove saves at this position in the sim, against an average fielder there">Runs</th><th className="l">Scout says</th></tr></thead>
                  <tbody>{defs.map(([p, g, r]) => (
                    <tr key={p}><td className="l">{p}</td><td>{c.posG[p as keyof typeof c.posG] ?? 0}</td>{DEF_LABEL.map((_, i) => <td key={i}><Grade g={g[i]} title={g[i] == null ? (i === 1 ? "Catchers have no range grade" : i === 3 ? "Infield arms count in range and double plays" : "Not rated") : undefined} /></td>)}<td className="mono">{r === null ? "–" : `${r >= 0 ? "+" : ""}${r.toFixed(0)}`}</td><td className="l small">{gloveWord(g[0])}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          <p className="help">Fielding grades are on the 20-80 scout's scale against regulars at the same position in his era: 50 is an average regular there, 60 plus, 70 Gold Glove, 40 a liability. Glove is the whole package; range is plays made, hands is errors avoided, arm is outfield assists or a catcher's runners caught. In games, the grade at the position he plays turns hits into outs (or outs into hits), worth the runs shown. Every league sees these, at any scouting level.</p>
        </section>
      )}
      {career.length > 1 && (
        <section>
          <h3>Every season of his in the pool</h3>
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
      <p className="help">The card plays as the real season regularized for sample size and era: a 40-PA hot streak plays like the hitter he was over his career, not like an all-time great.{grades ? " Ratings are 20-80; 50 is average." : ""} OPS+ and ERA+ compare him with his own league that season (100 is average).</p>
    </div>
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
