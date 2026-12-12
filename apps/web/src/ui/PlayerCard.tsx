/**
 * The player card: who he was, what the sim draws from, what he costs and how
 * much he can play. Every number has a scale beside it (DESIGN.md rule 1).
 */
import { fieldPositions, hitterAvailability, hitterProfile, isPitcher, isStarter, leagueFamily, naturalPositions, pitcherAvailability, pitcherProfile, type Card, type TeamIndex } from "@prime/draft";
import type { LeagueSettings } from "@prime/league";
import type { WebCard } from "../data/compact.js";
import { usageOf } from "../game/rules.js";
import { Grade, gradeColor, money } from "./kit.js";

const HIT = [["contact", "Contact"], ["power", "Power"], ["eye", "Eye"], ["avoid_k", "Avoid K"], ["speed", "Speed"]] as const;
const PIT = [["stuff", "Stuff"], ["control", "Control"], ["hr_avoid", "HR avoid"], ["contact_mgmt", "Contact mgmt"], ["stamina", "Stamina"]] as const;
const LEAGUE_NAME: Record<string, string> = { AL: "American League", NL: "National League", NA: "National Association", AA: "American Association", UA: "Union Association", PL: "Players' League", FL: "Federal League" };
const DEF_LABEL = ["Range", "Hands", "Arm", "Overall"];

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

const r3 = (x?: number) => (x === undefined ? "–" : x.toFixed(3).replace(/^0/, ""));

export function PlayerCard({ card, settings, teams, actions }: { card: Card; settings?: LeagueSettings; teams?: TeamIndex; actions?: React.ReactNode }) {
  const c = card as WebCard;
  const hp = hitterProfile(c), pp = pitcherProfile(c);
  const usage = settings ? usageOf(settings) : undefined;
  const club = teams?.teams.find((t) => t.year === c.year && t.id === (c.team ?? c.stints[0]?.[0]));
  const fam = leagueFamily(c.lg);
  const nat = naturalPositions(c), field = fieldPositions(c);
  const pitcher = isPitcher(c) && (c.pos === "P" || c.twoWay);
  const avail = usage ? (pitcher ? pitcherAvailability(c, usage, isStarter(c)) : hitterAvailability(c, usage)) : null;
  return (
    <div className="pcard">
      <div className="head">
        <div className="ovr" title="Overall, 20-80 (50 is an average regular)">{c.ovr ?? "–"}<small>OVR</small></div>
        <div>
          <h2 style={{ fontSize: 30 }}>{c.name}</h2>
          <div className="muted">
            {c.year} · {club ? club.name : c.stints.map((s) => s[0]).join("/")} · {LEAGUE_NAME[c.lg] ?? (fam === "negro" ? `Negro Leagues (${c.lg})` : c.lg)}
            {c.age !== undefined && <> · age {c.age}</>} · bats {c.bats === "?" ? "unknown" : c.bats} / throws {c.throws === "?" ? "unknown" : c.throws}
          </div>
          <div className="row small" style={{ marginTop: 4 }}>
            <span className="tag">{c.pos}</span>
            {c.twoWay && <span className="tag">Two-way</span>}
            {pitcher && <span className="tag">{isStarter(c) ? "Starter" : "Reliever"}</span>}
            {!pitcher && field.length > 0 && <span className="muted">Plays {nat.join(", ")}{field.length > nat.length ? `; can move to ${field.filter((p) => !nat.includes(p)).join(", ")}` : ""}</span>}
          </div>
        </div>
      </div>
      <dl>
        <div><dt>Salary</dt><dd>{money(c.salary)}</dd></div>
        <div><dt>Sim value</dt><dd title="Wins above replacement in this league's sim, per its playing-time rules">{c.war >= 0 ? "+" : ""}{c.war.toFixed(1)} W</dd></div>
        {c.pa !== undefined && <div><dt>Real PA</dt><dd>{c.pa}</dd></div>}
        {c.ip !== undefined && <div><dt>Real IP</dt><dd>{c.ip.toFixed(1)}</dd></div>}
        {avail !== null && <div><dt>Can play</dt><dd title="Share of a full job this card's playing-time budget covers">{Math.round(avail * 100)}%</dd></div>}
      </dl>
      {actions && <div className="row">{actions}</div>}
      {c.bat && (c.pos !== "P" || c.twoWay) && (
        <section>
          <h3>Hitting</h3>
          <Bars items={HIT} ratings={c.bat.ratings} />
          {c.line && <p className="small" style={{ marginTop: 8 }}><span className="label">Real season</span><span className="mono">{r3(c.line.avg)}/{r3(c.line.obp)}/{r3(c.line.slg)} · {c.line.hr ?? 0} HR · {c.line.rbi ?? 0} RBI · {c.line.sb ?? 0} SB · {c.line.bb ?? 0} BB · {c.line.so ?? 0} K in {c.pa} PA</span></p>}
          {hp && <p className="small"><span className="label">Card in a modern league, per 600 PA</span><span className="mono">{hp.obp.toFixed(3).replace(/^0/, "")} OBP · {hp.slg.toFixed(3).replace(/^0/, "")} SLG · {hp.hr600.toFixed(0)} HR · {hp.bb600.toFixed(0)} BB · {hp.k600.toFixed(0)} K</span></p>}
        </section>
      )}
      {c.pit && pitcher && (
        <section>
          <h3>Pitching</h3>
          <Bars items={PIT} ratings={c.pit.ratings} />
          {c.pline && <p className="small" style={{ marginTop: 8 }}><span className="label">Real season</span><span className="mono">{c.pline.w ?? 0}-{c.pline.l ?? 0} · {c.pline.era?.toFixed(2) ?? "–"} ERA · {c.pline.g ?? 0} G, {c.pline.gs ?? 0} GS · {c.pline.sv ?? 0} SV · {c.pline.so ?? 0} K · {c.pline.bb ?? 0} BB in {c.ip?.toFixed(1)} IP</span></p>}
          {pp && <p className="small"><span className="label">Card in a modern league, per 9</span><span className="mono">{pp.k9.toFixed(1)} K · {pp.bb9.toFixed(1)} BB · {pp.hr9.toFixed(2)} HR</span></p>}
        </section>
      )}
      {c.def && Object.keys(c.def).length > 0 && (
        <section>
          <h3>Fielding</h3>
          <div className="scroll">
            <table className="t" style={{ maxWidth: 420 }}>
              <thead><tr><th className="l">Pos</th>{DEF_LABEL.map((l) => <th key={l}>{l}</th>)}<th>G</th></tr></thead>
              <tbody>{Object.entries(c.def).map(([p, g]) => <tr key={p}><td className="l">{p}</td>{g.map((x, i) => <td key={i}><Grade g={x} /></td>)}<td>{c.posG[p as keyof typeof c.posG] ?? 0}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="help">Grades from the real season's fielding (20-80). The engine doesn't use them yet: defense is still inside the pitchers' cards.</p>
        </section>
      )}
      <p className="help">The card is the real season regularized for sample size and era: a 40-PA hot streak plays like the hitter he was over his career, not like an all-time great. Ratings are 20-80; 50 is average.</p>
    </div>
  );
}
