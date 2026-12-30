/**
 * League stats (D-100): leaders, every hitter and pitcher, every club, and the
 * award races, all from this league's own box scores with our own analytics
 * (wOBA, wRC+, OPS+, FIP, ERA+, WAR). Every table sorts on any column.
 */
import { useMemo, useState } from "react";
import type { Card } from "@prime/draft";
import { useGame } from "../App.js";
import { analyze, playerWar, races, silverSluggers, batLine, type Analytics, type BatRow, type PitRow, type TeamRow } from "../game/analytics.js";
import { money, Seg, Sheet } from "../ui/kit.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { PlayerSeason } from "../ui/PlayerSeason.js";
import { StatTable, type Baseline, type StatCol } from "../ui/StatTable.js";
import { RecordBook } from "../ui/RecordBook.js";
import { Almanac } from "../ui/Almanac.js";
import { seasonRecord } from "../game/history.js";
import { managerRace } from "../game/stats.js";
import { splitRows, type SplitRow } from "../ui/Splits.js";
import { yearLong } from "../game/rules.js";
import { mineIds } from "../online/merge.js";

type Tab = "leaders" | "bat" | "pit" | "splits" | "teams" | "awards" | "book" | "almanac";
const r3 = (x: number) => (x >= 1 ? x.toFixed(3) : x.toFixed(3).replace(/^0/, ""));
const f1 = (x: number) => x.toFixed(1), f2 = (x: number) => x.toFixed(2), pct = (x: number) => `${(x * 100).toFixed(1)}`;
const sgn = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`;
const ipf = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
const plusHeat = (v: number) => (v >= 150 ? "hot" : v <= 70 ? "cold" : "");
const minusHeat = (v: number) => (v <= 60 ? "hot" : v >= 130 ? "cold" : "");

export function Leaders() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [which, setWhich] = useState<"reg" | "post">("reg");
  const [tab, setTab] = useState<Tab>("leaders");
  const [club, setClub] = useState("all");
  const [qual, setQual] = useState(false);
  const [splitPit, setSplitPit] = useState<"bat" | "pit">("bat");
  const [card, setCard] = useState<Card | null>(null);
  const [season, setSeason] = useState<{ card: Card; who: string } | null>(null);
  const st = which === "post" && save.post ? save.post.state : save.season;
  const a = useMemo(() => (st && st.games.length ? analyze(save, st, pool) : null), [save, st, pool]);
  // A finished season shows in the record book before it is archived.
  const current = useMemo(() => (save.phase === "done" && save.season ? seasonRecord(save, pool) : undefined), [save, pool]);
  const hasBook = (save.history?.length ?? 0) > 0 || !!current;
  if (!a || !st || !st.games.length) return (
    <div className="wrap section">
      <h1>Stats</h1>
      <p className="muted">No games played {hasBook ? "this season" : "yet"}. Every number here comes from your league's own games.</p>
      {hasBook && <><h2 style={{ fontSize: 28, marginTop: 16 }}>Record book</h2><RecordBook save={save} current={current} /><h2 style={{ fontSize: 28, marginTop: 16 }}>Almanac</h2><Almanac save={save} current={current} /></>}
    </div>
  );

  const clubName = (id: string) => save.clubs.find((c) => c.id === id);
  const human = mineIds(save, g.account?.id);
  const who = (id: string, c?: Card) => {
    const cl = clubName(id.slice(id.indexOf("@") + 1));
    return <>{c?.name ?? id} <span className="muted" style={{ fontWeight: 400 }}>'{String(c?.year ?? "").slice(2)} {cl?.abbr}</span></>;
  };
  const open = (c?: Card) => c && setCard(c);
  const lgOps = a.lg.obp + a.lg.slg;
  const qb = a.bat.filter((r) => r.t.PA >= a.lg.qPa), qp = a.pit.filter((r) => r.t.outs >= a.lg.qOuts);
  const sumB = (f: (b: BatRow["t"]) => number) => a.bat.reduce((t, b) => t + f(b.t), 0);
  const sumP = (f: (p: PitRow["t"]) => number) => a.pit.reduce((t, p) => t + f(p.t), 0);
  const pa = Math.max(1, sumB((t) => t.PA)), bf = Math.max(1, sumP((t) => t.BF)), outs = Math.max(1, sumP((t) => t.outs));
  const batBase = baseline(BAT_COLS, qb, {
    avg: a.lg.avg, obp: a.lg.obp, slg: a.lg.slg, ops: lgOps, iso: a.lg.slg - a.lg.avg, woba: a.lg.obp, wrc: 100, opsp: 100, bat: 0, bsr: 0, fld: 0,
    k: sumB((t) => t.SO) / pa, bbp: sumB((t) => t.BB) / pa, babip: sumB((t) => t.H - t.HR) / Math.max(1, sumB((t) => t.AB - t.SO - t.HR + t.SF)), wpa: 0, re24: 0, real: 100,
  }, `Rates are this league's own (${st.games.length} games); counts are the median qualified hitter (${Math.round(a.lg.qPa)}+ PA).`, ["pos", "posr"]);
  const pitBase = baseline(PIT_COLS, qp, {
    era: a.lg.era, whip: (3 * sumP((t) => t.H + t.BB)) / outs, k9: (27 * sumP((t) => t.SO)) / outs, bb9: (27 * sumP((t) => t.BB)) / outs, hr9: (27 * sumP((t) => t.HR)) / outs,
    kp: sumP((t) => t.SO) / bf, bbp: sumP((t) => t.BB) / bf, fip: a.lg.era, erap: 100, fipm: 100, wpa: 0, re24: 0, li: 1, real: 100,
  }, `Rates are this league's own; counts are the median qualified pitcher (${Math.round(a.lg.qOuts / 3)}+ IP).`, ["role"]);
  const tn = Math.max(1, a.teams.length), tsum = (f: (t: TeamRow) => number) => a.teams.reduce((x, t) => x + f(t), 0) / tn;
  const teamBase = baseline(TEAM_COLS, a.teams, {
    w: tsum((t) => t.w), l: tsum((t) => t.l), pct: 0.5, rs: tsum((t) => t.rs), ra: tsum((t) => t.ra), diff: 0, luck: 0, rpg: tsum((t) => t.rpg), rapg: tsum((t) => t.rapg),
    avg: a.lg.avg, obp: a.lg.obp, slg: a.lg.slg, era: a.lg.era, pf: 100, fld: 0,
  }, "The average club in this league.", ["gb", "pyth", "home", "l10"]);
  const inClub = <T extends { club: string }>(rows: T[]) => (club === "all" ? rows : rows.filter((r) => r.club === club));

  return (
    <div className="wrap section">
      <div className="spread">
        <h1>Stats</h1>
        {save.post && <Seg label="Season part" value={which} onChange={setWhich} options={[{ value: "reg", label: "Regular season" }, { value: "post", label: "Playoffs" }]} />}
      </div>
      <p className="help">{st.games.length.toLocaleString("en-US")} games · league {r3(a.lg.avg)}/{r3(a.lg.obp)}/{r3(a.lg.slg)}, {f2(a.lg.era)} ERA, {f2((a.lg.runs / Math.max(1, st.games.length)) / 2)} runs per team game · {f1(a.lg.rpw)} runs per win. All analytics are measured against this league and its parks; see <i>How the numbers work</i> below.</p>
      <div className="viewtabs" role="tablist" aria-label="Stats" style={{ marginTop: 8 }}>
        {([["leaders", "Leaders"], ["bat", "Batting"], ["pit", "Pitching"], ["splits", "Splits"], ["teams", "Team stats"], ["awards", "Award races"], ["book", "Record book"], ...(hasBook ? [["almanac", "Almanac"]] : [])] as [Tab, string][]).map(([v, l]) => <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>{l}</button>)}
      </div>
      {(tab === "bat" || tab === "pit" || tab === "splits") && (
        <div className="row" style={{ margin: "10px 0" }}>
          <select aria-label="Club" value={club} onChange={(e) => setClub(e.target.value)} style={{ width: "auto", maxWidth: 260 }}>
            <option value="all">Every club</option>
            {save.clubs.map((c) => <option key={c.id} value={c.id}>{human.has(c.id) ? "★ " : ""}{c.name}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={qual} onChange={(e) => setQual(e.target.checked)} />Qualified only ({tab === "bat" || (tab === "splits" && splitPit === "bat") ? `${Math.round(a.lg.qPa)} PA` : `${Math.round(a.lg.qOuts / 3)} IP`})</label>
          {tab === "splits" && <Seg label="Splits for" value={splitPit} onChange={setSplitPit} options={[{ value: "bat", label: "Hitters" }, { value: "pit", label: "Pitchers" }]} />}
        </div>
      )}
      {tab === "leaders" && <LeaderBoards a={a} who={who} human={human} onOpen={open} />}
      {tab === "bat" && (
        <StatTable<BatRow> baseline={batBase} rows={inClub(a.bat).filter((r) => !qual || r.t.PA >= a.lg.qPa)} cols={BAT_COLS} name={(r) => who(r.id, r.card)} rowKey={(r) => r.id}
          rowClass={(r) => (human.has(r.club) ? "me" : "")} initial={{ key: "war", dir: "desc" }} onRow={(r) => r.card && setSeason({ card: r.card, who: r.id })} caption="Batting" />
      )}
      {tab === "pit" && (
        <StatTable<PitRow> baseline={pitBase} rows={inClub(a.pit).filter((r) => !qual || r.t.outs >= a.lg.qOuts)} cols={PIT_COLS} name={(r) => who(r.id, r.card)} rowKey={(r) => r.id}
          rowClass={(r) => (human.has(r.club) ? "me" : "")} initial={{ key: "war", dir: "desc" }} onRow={(r) => r.card && setSeason({ card: r.card, who: r.id })} caption="Pitching" />
      )}
      {tab === "splits" && (st.splits ? (() => {
        const pit = splitPit === "pit";
        const qualified = new Set((pit ? a.pit.filter((r) => r.t.outs >= a.lg.qOuts) : a.bat.filter((r) => r.t.PA >= a.lg.qPa)).map((r) => r.id));
        const rows = inClub(splitRows(st.splits, pit)).filter((r) => !qual || qualified.has(r.id));
        const cardOf = (id: string) => pool.byId.get(id.slice(0, id.indexOf("@")));
        return (
          <>
            <StatTable<SplitRow> rows={rows} cols={pit ? SPLIT_PIT_COLS : SPLIT_BAT_COLS} name={(r) => who(r.id, cardOf(r.id))} rowKey={(r) => r.id}
              rowClass={(r) => (human.has(r.club) ? "me" : "")} initial={{ key: "pa", dir: "desc" }} onRow={(r) => { const c = cardOf(r.id); if (c) setSeason({ card: c, who: r.id }); }} caption={pit ? "Pitching splits" : "Batting splits"} />
            <p className="help">{pit ? "OPS against: what batters hit off him, lower is better, by the side they hit from. Home and away ERA need 5 innings." : "OPS by the pitcher's hand, with runners in scoring position (a runner on second or third), late and close (7th inning on, within a run), and home and away."} A rate needs 20 {pit ? "batters" : "PA"} in that split. Tap a player for every split.</p>
          </>
        );
      })() : <p className="muted">Splits are kept from the next game played.</p>)}
      {tab === "teams" && (
        <StatTable<TeamRow> baseline={teamBase} nameLabel="Club" rows={a.teams} cols={TEAM_COLS} name={(r) => clubName(r.club)?.name ?? r.club} rowKey={(r) => r.club}
          rowClass={(r) => (human.has(r.club) ? "me" : "")} initial={{ key: "pct", dir: "desc" }} caption="Clubs" />
      )}
      {tab === "awards" && <Races a={a} who={who} onOpen={open} done={save.phase !== "season"} />}
      {tab === "awards" && <ManagerRace />}
      {tab === "book" && <RecordBook save={save} current={current} onAlmanac={hasBook ? () => setTab("almanac") : undefined} />}
      {tab === "almanac" && <Almanac save={save} current={current} />}
      <details className="more" style={{ marginTop: 18 }}>
        <summary>How the numbers work</summary>
        <ul className="help">
          <li><b>Batting runs</b> are linear weights with the value of an out fit to this league's scoring, so they add up to zero across the league in any era. <b>wRC+</b> puts them on a 100 scale, park-adjusted.</li>
          <li><b>OPS+</b> is OBP and SLG against the league, park-adjusted. <b>wOBA</b> is scaled to the league's OBP.</li>
          <li><b>Park factors</b> come from each club's home and road scoring this season, regressed toward neutral (half at 81 home games): {a.teams.map((t) => `${clubName(t.club)?.abbr} ${Math.round(t.pf * 100)}`).join(", ")}.</li>
          <li><b>FIP</b> uses strikeouts, walks, hit batters and homers on the league's ERA scale. <b>ERA+</b> higher is better; <b>FIP-</b> lower is better.</li>
          <li><b>WAR</b> follows the FanGraphs framework sized to this league: 1,000 WAR per 2,430 games, 57% to hitters. Hitter WAR = batting + baserunning + fielding + position + replacement, over {f1(a.lg.rpw)} runs per win. Fielding runs are what the sim plays from a fielder's Defense grade at his spot, against the league's other fielders there. Pitcher WAR is FIP-based with a dynamic runs per win.</li>
          <li><b>Real OPS+ / ERA+</b> is the card's real season, so you can see who's playing above or below his line.</li>
        </ul>
      </details>
      {season && <Sheet title={`${season.card.name} · ${season.card.year}`} onClose={() => setSeason(null)}><PlayerSeason card={season.card} who={season.who} /></Sheet>}
      {card && <Sheet bare title={`${card.name} · ${yearLong(card)}`} onClose={() => setCard(null)}><PlayerCard card={card} settings={save.settings} teams={data.teams} pool={pool} onPick={setCard} /></Sheet>}
    </div>
  );
}

const SPLIT_BAT_COLS: StatCol<SplitRow>[] = [
  { key: "pa", label: "PA", get: (r) => r.pa },
  { key: "paL", label: "PA vL", title: "Plate appearances against left-handed pitchers", get: (r) => r.paL },
  { key: "opsL", label: "OPS vL", title: "OPS against left-handed pitchers", get: (r) => r.opsL, fmt: r3 },
  { key: "paR", label: "PA vR", get: (r) => r.paR },
  { key: "opsR", label: "OPS vR", title: "OPS against right-handed pitchers", get: (r) => r.opsR, fmt: r3 },
  { key: "gap", label: "L−R", title: "OPS against lefties minus against righties", get: (r) => r.gap, fmt: (v) => (v >= 0 ? "+" : "−") + r3(Math.abs(v)) },
  { key: "paS", label: "PA RISP", get: (r) => r.paS },
  { key: "avgS", label: "AVG RISP", title: "Batting average with a runner on second or third", get: (r) => r.avgS, fmt: r3 },
  { key: "opsS", label: "OPS RISP", get: (r) => r.opsS, fmt: r3 },
  { key: "opsC", label: "OPS L&C", title: "OPS late and close: 7th inning on, within a run", get: (r) => r.opsC, fmt: r3 },
  { key: "opsHome", label: "OPS Home", get: (r) => r.opsHome, fmt: r3 },
  { key: "opsAway", label: "OPS Away", get: (r) => r.opsAway, fmt: r3 },
];
const SPLIT_PIT_COLS: StatCol<SplitRow>[] = [
  { key: "pa", label: "BF", get: (r) => r.pa },
  { key: "paL", label: "BF vL", title: "Batters faced hitting left-handed", get: (r) => r.paL },
  { key: "opsL", label: "OPS vL", title: "OPS against him by left-handed batters", get: (r) => r.opsL, fmt: r3, low: true },
  { key: "paR", label: "BF vR", get: (r) => r.paR },
  { key: "opsR", label: "OPS vR", title: "OPS against him by right-handed batters", get: (r) => r.opsR, fmt: r3, low: true },
  { key: "gap", label: "L−R", title: "OPS by lefties minus by righties", get: (r) => r.gap, fmt: (v) => (v >= 0 ? "+" : "−") + r3(Math.abs(v)) },
  { key: "opsS", label: "OPS RISP", title: "OPS against with a runner on second or third", get: (r) => r.opsS, fmt: r3, low: true },
  { key: "opsC", label: "OPS L&C", title: "OPS against late and close", get: (r) => r.opsC, fmt: r3, low: true },
  { key: "eraHome", label: "ERA Home", get: (r) => r.eraHome, fmt: f2, low: true },
  { key: "eraAway", label: "ERA Away", get: (r) => r.eraAway, fmt: f2, low: true },
];

const BAT_COLS: StatCol<BatRow>[] = [
  { key: "pos", label: "Pos", get: (r) => r.pos, left: true },
  { key: "g", label: "G", get: (r) => r.t.G },
  { key: "pa", label: "PA", get: (r) => r.t.PA },
  { key: "ab", label: "AB", get: (r) => r.t.AB },
  { key: "r", label: "R", get: (r) => r.t.R },
  { key: "h", label: "H", get: (r) => r.t.H },
  { key: "2b", label: "2B", get: (r) => r.t["2B"] },
  { key: "3b", label: "3B", get: (r) => r.t["3B"] },
  { key: "hr", label: "HR", get: (r) => r.t.HR },
  { key: "rbi", label: "RBI", get: (r) => r.t.RBI },
  { key: "sb", label: "SB", get: (r) => r.t.SB },
  { key: "cs", label: "CS", get: (r) => r.t.CS, low: true },
  { key: "bb", label: "BB", get: (r) => r.t.BB },
  { key: "so", label: "SO", get: (r) => r.t.SO, low: true },
  { key: "hbp", label: "HBP", get: (r) => r.t.HBP },
  { key: "sf", label: "SF", get: (r) => r.t.SF },
  { key: "sh", label: "SH", get: (r) => r.t.SH },
  { key: "gidp", label: "GDP", get: (r) => r.t.GIDP, low: true },
  { key: "avg", label: "AVG", get: (r) => r.avg, fmt: r3, rate: true },
  { key: "obp", label: "OBP", get: (r) => r.obp, fmt: r3, rate: true },
  { key: "slg", label: "SLG", get: (r) => r.slg, fmt: r3, rate: true },
  { key: "ops", label: "OPS", get: (r) => r.ops, fmt: r3, rate: true },
  { key: "iso", label: "ISO", get: (r) => r.iso, fmt: r3, rate: true },
  { key: "babip", label: "BABIP", get: (r) => r.babip, fmt: r3, rate: true },
  { key: "k", label: "K%", get: (r) => r.kPct, fmt: pct, low: true, rate: true },
  { key: "bbp", label: "BB%", get: (r) => r.bbPct, fmt: pct, rate: true },
  { key: "woba", label: "wOBA", title: "Weighted on-base average, scaled to the league's OBP", get: (r) => r.woba, fmt: r3, rate: true },
  { key: "wrc", label: "wRC+", title: "Runs created per PA against the league, park-adjusted; 100 is average", get: (r) => r.wrcPlus, heat: plusHeat, rate: true },
  { key: "opsp", label: "OPS+", title: "OPS against the league, park-adjusted; 100 is average", get: (r) => r.opsPlus, heat: plusHeat, rate: true },
  { key: "bat", label: "Bat", title: "Batting runs above average, park-adjusted", get: (r) => r.bat, fmt: sgn },
  { key: "bsr", label: "BsR", title: "Stolen-base runs above average", get: (r) => r.bsr, fmt: sgn },
  { key: "fld", label: "Fld", title: "Fielding runs: what his glove saved at his position (from his Defense grade, as the sim plays it), against an average fielder", get: (r) => r.fld, fmt: sgn },
  { key: "posr", label: "Pos", title: "Positional adjustment in runs", get: (r) => r.posAdj, fmt: sgn },
  { key: "war", label: "WAR", title: "Wins above replacement", get: (r) => r.war, fmt: f1 },
  { key: "wpa", label: "WPA", title: "Win probability added: the wins his plate appearances swung, from the inning, outs, bases and score", get: (r) => r.wpa, fmt: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}` },
  { key: "re24", label: "RE24", title: "Runs added from the base-out state: runs that scored plus the change in runs expected for the rest of the inning, over his plate appearances", get: (r) => r.re24, fmt: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}` },
  { key: "real", label: "Real OPS+", title: "His real season's OPS+", get: (r) => r.realOpsPlus },
];

const PIT_COLS: StatCol<PitRow>[] = [
  { key: "role", label: "Role", get: (r) => r.role, left: true },
  { key: "w", label: "W", get: (r) => r.t.W },
  { key: "l", label: "L", get: (r) => r.t.L, low: true },
  { key: "era", label: "ERA", get: (r) => r.era, fmt: f2, low: true, rate: true },
  { key: "g", label: "G", get: (r) => r.t.G },
  { key: "gs", label: "GS", get: (r) => r.t.GS },
  { key: "sv", label: "SV", get: (r) => r.t.SV },
  { key: "ip", label: "IP", get: (r) => r.t.outs, fmt: (v) => ipf(v) },
  { key: "h", label: "H", get: (r) => r.t.H, low: true },
  { key: "r", label: "R", get: (r) => r.t.R, low: true },
  { key: "er", label: "ER", get: (r) => r.t.ER, low: true },
  { key: "hr", label: "HR", get: (r) => r.t.HR, low: true },
  { key: "bb", label: "BB", get: (r) => r.t.BB, low: true },
  { key: "so", label: "SO", get: (r) => r.t.SO },
  { key: "hbp", label: "HBP", get: (r) => r.t.HBP, low: true },
  { key: "bf", label: "BF", get: (r) => r.t.BF },
  { key: "whip", label: "WHIP", get: (r) => r.whip, fmt: f2, low: true, rate: true },
  { key: "k9", label: "K/9", get: (r) => r.k9, fmt: f1, rate: true },
  { key: "bb9", label: "BB/9", get: (r) => r.bb9, fmt: f1, low: true, rate: true },
  { key: "hr9", label: "HR/9", get: (r) => r.hr9, fmt: f2, low: true, rate: true },
  { key: "kp", label: "K%", get: (r) => r.kPct, fmt: pct, rate: true },
  { key: "bbp", label: "BB%", get: (r) => r.bbPct, fmt: pct, low: true, rate: true },
  { key: "babip", label: "BABIP", get: (r) => r.babip, fmt: r3, low: true, rate: true },
  { key: "lob", label: "LOB%", title: "Share of runners left on base", get: (r) => r.lob, fmt: pct, rate: true },
  { key: "fip", label: "FIP", title: "Fielding-independent pitching on the league's ERA scale", get: (r) => r.fip, fmt: f2, low: true, rate: true },
  { key: "erap", label: "ERA+", title: "ERA against the league, park-adjusted; higher is better", get: (r) => r.eraPlus, heat: plusHeat, rate: true },
  { key: "fipm", label: "FIP-", title: "FIP against the league, park-adjusted; lower is better", get: (r) => r.fipMinus, low: true, heat: minusHeat, rate: true },
  { key: "war", label: "WAR", title: "FIP-based wins above replacement", get: (r) => r.war, fmt: f1 },
  { key: "ra9w", label: "RA9-W", title: "Wins above replacement from runs actually allowed", get: (r) => r.ra9War, fmt: f1 },
  { key: "wpa", label: "WPA", title: "Win probability added: the wins the batters he faced swung, from the inning, outs, bases and score", get: (r) => r.wpa, fmt: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}` },
  { key: "re24", label: "RE24", title: "Runs added from the base-out state: runs that scored plus the change in runs expected for the rest of the inning, over the batters he faced", get: (r) => r.re24, fmt: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}` },
  { key: "li", label: "LI", title: "Leverage: how much rode on the batters he faced, as their average win-probability swing against the league's (1.0 is average; closers run about 1.5 to 2.5, mop-up men under 1)", get: (r) => r.li, fmt: (v) => v.toFixed(2) },
  { key: "real", label: "Real ERA+", title: "His real season's ERA+", get: (r) => r.realEraPlus },
];

const TEAM_COLS: StatCol<TeamRow>[] = [
  { key: "w", label: "W", get: (r) => r.w },
  { key: "l", label: "L", get: (r) => r.l, low: true },
  { key: "pct", label: "Pct", get: (r) => r.pct, fmt: r3, rate: true },
  { key: "gb", label: "GB", get: (r) => r.gb, fmt: (v) => (v ? v.toFixed(1) : "-"), low: true },
  { key: "rs", label: "RS", get: (r) => r.rs },
  { key: "ra", label: "RA", get: (r) => r.ra, low: true },
  { key: "diff", label: "Diff", get: (r) => r.diff, fmt: (v) => `${v > 0 ? "+" : ""}${v}` },
  { key: "pyth", label: "xW-L", title: "Record the runs scored and allowed predict", get: (r) => r.pythW, fmt: (v, r) => `${Math.round(v)}-${Math.round(r.pythL)}` },
  { key: "luck", label: "Luck", title: "Wins above the run-differential prediction", get: (r) => r.w - r.pythW, fmt: sgn },
  { key: "home", label: "Home", get: (r) => r.homeW, fmt: (v, r) => `${v}-${r.homeL}` },
  { key: "l10", label: "L10", get: (r) => r.last.filter((x) => x === "W").length, fmt: (v, r) => `${v}-${r.last.length - v}` },
  { key: "rpg", label: "R/G", get: (r) => r.rpg, fmt: f2, rate: true },
  { key: "avg", label: "AVG", get: (r) => r.avg, fmt: r3, rate: true },
  { key: "obp", label: "OBP", get: (r) => r.obp, fmt: r3, rate: true },
  { key: "slg", label: "SLG", get: (r) => r.slg, fmt: r3, rate: true },
  { key: "hr", label: "HR", get: (r) => r.hr },
  { key: "sb", label: "SB", get: (r) => r.sb },
  { key: "rapg", label: "RA/G", get: (r) => r.rapg, fmt: f2, low: true, rate: true },
  { key: "era", label: "ERA", get: (r) => r.era, fmt: f2, low: true, rate: true },
  { key: "fip", label: "FIP", get: (r) => r.fip, fmt: f2, low: true, rate: true },
  { key: "whip", label: "WHIP", get: (r) => r.whip, fmt: f2, low: true, rate: true },
  { key: "k9", label: "K/9", get: (r) => r.k9, fmt: f1, rate: true },
  { key: "bb9", label: "BB/9", get: (r) => r.bb9, fmt: f1, low: true, rate: true },
  { key: "pf", label: "Park", title: "Park run factor this season (100 = neutral)", get: (r) => r.pf * 100 },
  { key: "fld", label: "Fld runs", get: (r) => r.fld, fmt: sgn },
  { key: "bwar", label: "Bat WAR", get: (r) => r.batWar, fmt: f1 },
  { key: "pwar", label: "Pit WAR", get: (r) => r.pitWar, fmt: f1 },
  { key: "war", label: "WAR", get: (r) => r.war, fmt: f1 },
  { key: "pay", label: "Payroll", get: (r) => r.payroll, fmt: (v) => money(v) },
  { key: "wpm", label: "W/$M", title: "Wins per million dollars of payroll", get: (r) => r.w / Math.max(1, r.payroll), fmt: f2 },
];

type Who = (id: string, c?: Card) => React.ReactNode;

const median = (v: number[]) => { const x = v.filter(Number.isFinite).sort((a, b) => a - b); return x.length ? (x.length % 2 ? x[(x.length - 1) / 2]! : (x[x.length / 2 - 1]! + x[x.length / 2]!) / 2) : undefined; };
/**
 * The League average row (D-145): rates are the league's own (and 100 for the
 * plus stats); counting columns are the median qualified player, so a row
 * reads against a typical regular.
 */
function baseline<T>(cols: StatCol<T>[], typical: T[], league: Record<string, number | undefined>, note: string, skip: string[] = []): Baseline {
  const m = new Map<string, number | undefined>();
  for (const c of cols) {
    if (skip.includes(c.key)) continue;
    if (c.key in league) { m.set(c.key, league[c.key]); continue; }
    const v = typical.map((r) => c.get(r)).filter((x): x is number => typeof x === "number");
    if (v.length) m.set(c.key, median(v));
  }
  return { label: "League average", get: (k) => m.get(k), note };
}

function LeaderBoards({ a, who, human, onOpen }: { a: Analytics; who: Who; human: Set<string>; onOpen: (c?: Card) => void }) {
  const [side, setSide] = useState<"all" | "Hitting" | "Pitching">("all");
  const [depth, setDepth] = useState<5 | 10>(5);
  const qb = a.bat.filter((r) => r.t.PA >= a.lg.qPa), qp = a.pit.filter((r) => r.t.outs >= a.lg.qOuts);
  const all = [...playerWar(a)].map(([id, x]) => ({ id, club: id.slice(id.indexOf("@") + 1), card: (x.bat ?? x.pit)?.card, v: x.war }));
  type L = { label: string; rows: { id: string; club: string; card?: Card; v: number }[]; fmt: (x: number) => string };
  const top = <T extends { id: string; club: string; card?: Card }>(list: T[], f: (r: T) => number, low = false) =>
    list.map((r) => ({ id: r.id, club: r.club, card: r.card, v: f(r) })).sort((x, y) => (low ? x.v - y.v : y.v - x.v)).slice(0, 10);
  const int = (x: number) => String(Math.round(x));
  const boards: [string, L[]][] = [
    ["Most valuable", [
      { label: "WAR, hitters and pitchers", rows: all.sort((x, y) => y.v - x.v).slice(0, 10), fmt: f1 },
    ]],
    ["Hitting", [
      { label: "Batting WAR", rows: top(a.bat, (r) => r.war), fmt: f1 },
      { label: "wRC+", rows: top(qb, (r) => r.wrcPlus), fmt: int },
      { label: "OPS+", rows: top(qb, (r) => r.opsPlus), fmt: int },
      { label: "Batting average", rows: top(qb, (r) => r.avg), fmt: r3 },
      { label: "On-base %", rows: top(qb, (r) => r.obp), fmt: r3 },
      { label: "Slugging", rows: top(qb, (r) => r.slg), fmt: r3 },
      { label: "Home runs", rows: top(a.bat, (r) => r.t.HR), fmt: int },
      { label: "Runs batted in", rows: top(a.bat, (r) => r.t.RBI), fmt: int },
      { label: "Runs", rows: top(a.bat, (r) => r.t.R), fmt: int },
      { label: "Hits", rows: top(a.bat, (r) => r.t.H), fmt: int },
      { label: "Stolen bases", rows: top(a.bat, (r) => r.t.SB), fmt: int },
      { label: "Walks", rows: top(a.bat, (r) => r.t.BB), fmt: int },
      ...(a.bat.some((r) => r.wpa !== undefined) ? [{ label: "Win probability added", rows: top(a.bat, (r) => r.wpa ?? 0), fmt: (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}` }] : []),
    ]],
    ["Pitching", [
      { label: "Pitching WAR", rows: top(a.pit, (r) => r.war), fmt: f1 },
      { label: "Earned run average", rows: top(qp, (r) => r.era, true), fmt: f2 },
      { label: "FIP", rows: top(qp, (r) => r.fip, true), fmt: f2 },
      { label: "ERA+", rows: top(qp, (r) => r.eraPlus), fmt: int },
      { label: "Wins", rows: top(a.pit, (r) => r.t.W), fmt: int },
      { label: "Strikeouts", rows: top(a.pit, (r) => r.t.SO), fmt: int },
      { label: "Saves", rows: top(a.pit, (r) => r.t.SV), fmt: int },
      ...(a.pit.some((r) => r.wpa !== undefined) ? [{ label: "Win probability added", rows: top(a.pit, (r) => r.wpa ?? 0), fmt: (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}` }] : []),
      { label: "WHIP", rows: top(qp, (r) => r.whip, true), fmt: f2 },
      { label: "Strikeouts per 9", rows: top(qp, (r) => r.k9), fmt: f1 },
      { label: "Innings", rows: top(a.pit, (r) => r.t.outs), fmt: (x) => ipf(x) },
    ]],
  ];
  return (
    <>
      <div className="row lb-tools">
        <Seg label="Show" value={side} onChange={setSide} options={[{ value: "all", label: "Everything" }, { value: "Hitting", label: "Hitting" }, { value: "Pitching", label: "Pitching" }]} />
        <Seg label="Rows" value={depth} onChange={setDepth} options={[{ value: 5, label: "Top 5" }, { value: 10, label: "Top 10" }]} />
      </div>
      <p className="help">Rate stats need 3.1 plate appearances or 1 inning per team game. Tap a name for the player's card.</p>
      {boards.filter(([s]) => side === "all" || s === side || s === "Most valuable").map(([s, list]) => (
        <section key={s} style={{ marginTop: 16 }}>
          <h2 style={{ fontSize: 26 }}>{s}</h2>
          <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,280px),1fr))", gap: 14 }}>
            {list.map((L) => (
              <div key={L.label} className="card flat" style={{ padding: 0 }}>
                <div className="board" style={{ boxShadow: "none", border: 0, padding: "6px 10px" }}><span className="px">{L.label}</span></div>
                <table className="t">
                  <tbody>
                    {L.rows.slice(0, depth).map((r, i) => (
                      <tr key={r.id} className={human.has(r.club) ? "me" : ""} onClick={() => onOpen(r.card)} style={{ cursor: "pointer" }}>
                        <td style={{ width: 24 }}>{i + 1}</td>
                        <td className="name">{who(r.id, r.card)}</td>
                        <td>{L.fmt(r.v)}</td>
                      </tr>
                    ))}
                    {!L.rows.length && <tr><td className="l muted" style={{ fontFamily: "var(--read)" }}>Nobody qualifies yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Races({ a, who, onOpen, done }: { a: Analytics; who: Who; onOpen: (c?: Card) => void; done: boolean }) {
  const list = races(a);
  const ss = silverSluggers(a);
  const card = (id: string) => (a.bat.find((b) => b.id === id) ?? a.pit.find((p) => p.id === id))?.card;
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <p className="help" style={{ margin: 0 }}>{done ? "Final results of the regular season." : "Where the races stand today. They settle when the regular season ends."}</p>
      <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,340px),1fr))", gap: 14 }}>
        {list.map((r) => (
          <div key={r.title} className="card flat" style={{ padding: 0 }}>
            <div className="board" style={{ boxShadow: "none", border: 0, padding: "6px 10px" }}><span className="px">{r.title}</span></div>
            <ol className="race">
              {r.rows.map((x, i) => (
                <li key={x.id} onClick={() => onOpen(card(x.id))}>
                  <span className="rk">{i + 1}</span>
                  <span><b>{who(x.id, card(x.id))}</b><br /><span className="muted small">{x.line}</span>
                    {x.team && <><br /><span className="small race-team">{x.team}</span></>}
                    {x.parts && <span className="race-parts">{x.parts.map((p, k) => <span key={p.label} className={k && p.value < 0 ? "neg" : ""}>{k ? (p.value >= 0 ? "+" : "−") : ""}{Math.abs(p.value).toFixed(1)} {p.label}</span>)}</span>}
                  </span>
                  <span className="sc">{x.scoreLabel}</span>
                </li>
              ))}
            </ol>
            <p className="help" style={{ margin: "0 10px 10px" }}>{r.blurb}</p>
          </div>
        ))}
        {ss.length > 0 && (
          <div className="card flat" style={{ padding: 0 }}>
            <div className="board" style={{ boxShadow: "none", border: 0, padding: "6px 10px" }}><span className="px">Silver Sluggers</span></div>
            <ol className="race">
              {ss.map(({ pos, row }) => (
                <li key={pos} onClick={() => onOpen(row.card)}>
                  <span className="rk">{pos}</span>
                  <span><b>{who(row.id, row.card)}</b><br /><span className="muted small">{batLine(row)}</span></span>
                  <span className="sc">{sgn(row.bat)}</span>
                </li>
              ))}
            </ol>
            <p className="help" style={{ margin: "0 10px 10px" }}>Most batting runs at each position (at least 2 PA per team game).</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** The Manager of the Year race (D-109): who beat what their club was supposed to do. */
function ManagerRace() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const rows = useMemo(() => managerRace(save, pool), [save, pool]);
  const me = mineIds(save, g.account?.id);
  if (!rows.length) return null;
  const sg = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`;
  return (
    <section style={{ marginTop: 18 }}>
      <h2 style={{ fontSize: 24 }}>Manager of the Year race</h2>
      <p className="help">Score in wins: against the preseason projection (55%), against the run differential (30%, where the bullpen, bench and late calls show), and against last season (15%, from season two on).</p>
      <div className="scroll">
        <table className="t">
          <thead><tr><th className="l">#</th><th className="l">Club</th><th className="l">Manager</th><th>W-L</th><th>Proj</th><th>vs proj</th><th>vs runs</th><th>1-run</th><th>vs last</th><th>Score</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.club} className={me.has(r.club) ? "me" : ""}>
                <td className="l">{i + 1}</td><td className="l">{r.name}</td><td className="l">{r.manager}</td>
                <td>{r.w}-{r.l}</td><td>{r.proj.toFixed(0)}</td><td>{sg(r.w - r.proj)}</td><td>{sg(r.w - r.pyth)}</td>
                <td>{r.oneRun[0]}-{r.oneRun[1]}</td><td>{r.last !== undefined ? sg(r.w - r.last) : "-"}</td><td><b>{sg(r.score)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
