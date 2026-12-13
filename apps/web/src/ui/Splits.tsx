/**
 * Season splits (D-130): a player's (or a club's) sim stats cut by situation,
 * all from this league's games, so every group adds up to the season line.
 */
import { SPLIT_KEYS, type SplitSet } from "@prime/engine";
import { BAT_SPLIT_KEYS, MONTHS, PIT_SPLIT_KEYS, named, type SideSplits } from "@prime/season";
import { fmtIp, rate3 } from "../game/stats.js";

/** The counting stats a slash line needs; missing ones are zero. */
interface Slash { G?: number; GS?: number; PA: number; AB: number; R?: number; H: number; "2B": number; "3B": number; HR: number; RBI?: number; BB: number; HBP: number; SO: number; SB?: number; SF: number; outs?: number; ER?: number; W?: number; L?: number; SV?: number }

const sit = (sp: SplitSet, k: keyof SplitSet): Slash | null => named(SPLIT_KEYS, sp[k]) as Slash | null;
const batGame = (a: number[] | null | undefined): Slash | null => {
  const n = named(BAT_SPLIT_KEYS, a);
  return n ? ({ ...n } as Slash) : null;
};
/** A pitcher's game line: innings and runs (the slash line against him is kept by plate appearance only). */
const pitGame = (a: number[] | null | undefined): Slash | null => {
  const n = named(PIT_SPLIT_KEYS, a);
  return n ? { G: n.G, GS: n.GS, PA: n.BF, AB: n.BF - n.BB - n.HBP, H: n.H, "2B": 0, "3B": 0, HR: n.HR, BB: n.BB, HBP: n.HBP, SO: n.SO, SF: 0, outs: n.outs, ER: n.ER, R: n.R, W: n.W, L: n.L, SV: n.SV } : null;
};

const avg = (s: Slash) => (s.AB ? s.H / s.AB : 0);
const obp = (s: Slash) => { const d = s.AB + s.BB + s.HBP + s.SF; return d ? (s.H + s.BB + s.HBP) / d : 0; };
const slg = (s: Slash) => (s.AB ? (s.H + s["2B"] + 2 * s["3B"] + 3 * s.HR) / s.AB : 0);
/** tOPS+: the split against the player's own season, 100 = the same (Baseball-Reference's definition). */
const tops = (s: Slash, t: Slash) => (obp(t) && slg(t) ? 100 * (obp(s) / obp(t) + slg(s) / slg(t) - 1) : 0);
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}` : "–");

type Row = { label: string; s: Slash | null; group: string };

/** Sum a list of split sets (a club's hitters). */
export function mergeSides(list: (SideSplits | undefined)[]): SideSplits {
  const out: SideSplits = { sp: {}, home: [], away: [], month: [] };
  const add = (into: number[], from: number[] | null | undefined) => {
    if (!from?.length) return;
    if (!into.length) into.push(...from.map(() => 0));
    from.forEach((x, i) => { into[i]! += x; });
  };
  for (const s of list) {
    if (!s) continue;
    for (const k of Object.keys(s.sp) as (keyof SplitSet)[]) add((out.sp[k] ??= []), s.sp[k]);
    add(out.home, s.home);
    add(out.away, s.away);
    s.month.forEach((m, i) => { while (out.month.length <= i) out.month.push(null); if (m) add((out.month[i] ??= []), m); });
  }
  return out;
}

export function SplitsTable({ side, pitcher, team }: { side: SideSplits; pitcher: boolean; team?: boolean }) {
  const sp = side.sp;
  const game = pitcher ? pitGame : batGame;
  const both = (a: Slash | null, b: Slash | null) => (a && b ? sum(a, b) : a ?? b);
  let total = both(sit(sp, "E"), sit(sp, "O"));
  if (total && pitcher) { const g = both(pitGame(side.home), pitGame(side.away)); total = { ...total, outs: g?.outs ?? 0, ER: g?.ER ?? 0 }; }
  if (!total || !total.PA) return <p className="muted">No splits yet: they fill in as games are played.</p>;
  const hand = pitcher ? ["vs LHB", "vs RHB"] : ["vs LHP", "vs RHP"];
  const rows: Row[] = [
    { label: hand[0]!, s: sit(sp, "L"), group: "Platoon" },
    { label: hand[1]!, s: sit(sp, "R"), group: "Platoon" },
    { label: "Home", s: game(side.home), group: "Home and away" },
    { label: "Away", s: game(side.away), group: "Home and away" },
    { label: "Bases empty", s: sit(sp, "E"), group: "Situation" },
    { label: "Men on", s: sit(sp, "O"), group: "Situation" },
    { label: "Scoring position", s: sit(sp, "S"), group: "Situation" },
    { label: "Late and close", s: sit(sp, "C"), group: "Situation" },
    ...MONTHS.map((m, i) => ({ label: m, s: game(side.month[i]), group: "By month" })).filter((r) => r.s),
  ];
  const small = pitcher ? 40 : 30;
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <div className="stack">
      <div className="scroll">
        <table className="t splits">
          <thead>
            <tr>
              <th className="l">Split</th><th title={pitcher ? "Batters faced" : "Plate appearances"}>{pitcher ? "BF" : "PA"}</th>
              {pitcher && <><th>IP</th><th>ERA</th></>}
              <th>{pitcher ? "Opp AVG" : "AVG"}</th><th>OBP</th><th>SLG</th><th>OPS</th>
              <th title="This split's OBP and SLG against the season's: 100 is the same">tOPS+</th>
              {!pitcher && <><th>AB</th><th>H</th></>}<th>HR</th><th>BB</th><th>K</th>{!pitcher && <th>RBI</th>}<th>K%</th><th>BB%</th>
            </tr>
          </thead>
          <tbody>
            <tr className="tot"><td className="l">{team ? "Club" : "Season"}</td>{cells(total, total, pitcher, true)}</tr>
            {groups.map((g) => [
              <tr key={g} className="grp"><td className="l" colSpan={16}>{g}</td></tr>,
              ...rows.filter((r) => r.group === g).map((r) => (
                <tr key={r.label} className={!r.s || r.s.PA < small ? "thin" : undefined}>
                  <td className="l">{r.label}</td>
                  {r.s && r.s.PA ? cells(r.s, total, pitcher, !(pitcher && (r.group === "Home and away" || r.group === "By month"))) : <td colSpan={15} className="l muted">–</td>}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <p className="help">
        From this league's games only. {pitcher ? "Against batters by the side they hit from (a switch hitter bats opposite the pitcher). Opp AVG, OBP and SLG are what batters hit off him; by game (home, away, month) he has innings and ERA instead." : "Against pitchers by the hand they throw with."} Scoring position: a runner on second or third. Late and close: the 7th inning on, within a run. tOPS+ compares the split with {team ? "the club's" : "his"} season: 120 is 20% better{pitcher ? " for the batters" : ""}. Faded rows are small samples (under {small} {pitcher ? "batters" : "PA"}). The months follow a real calendar from April 1, one game day a day.
      </p>
    </div>
  );
}

function sum(a: Slash, b: Slash): Slash {
  const o = { ...a } as Record<string, number>;
  for (const [k, v] of Object.entries(b)) o[k] = (o[k] ?? 0) + (v as number);
  return o as unknown as Slash;
}

function cells(s: Slash, t: Slash, pitcher: boolean, slash: boolean) {
  const t3 = (x: number) => rate3(x);
  const ipEra = pitcher ? (s.outs !== undefined ? [<td key="ip">{fmtIp(s.outs)}</td>, <td key="era">{s.outs ? ((27 * (s.ER ?? 0)) / s.outs).toFixed(2) : "–"}</td>] : [<td key="ip">–</td>, <td key="era">–</td>]) : null;
  const tp = slash ? Math.round(tops(s, t)) : null;
  return (
    <>
      <td>{s.PA}</td>{ipEra}
      <td>{slash ? t3(avg(s)) : "–"}</td><td>{slash ? t3(obp(s)) : "–"}</td><td>{slash ? t3(slg(s)) : "–"}</td><td>{slash ? t3(obp(s) + slg(s)) : "–"}</td>
      <td className="topsc">{tp === null ? "–" : <><span className="bar" aria-hidden style={{ width: `${Math.max(2, Math.min(100, tp / 2))}%` }} data-dir={(pitcher ? tp < 100 : tp > 100) ? "good" : "bad"} />{tp}</>}</td>
      {!pitcher && <><td>{s.AB}</td><td>{s.H}</td></>}<td>{s.HR}</td><td>{s.BB}</td><td>{s.SO}</td>{!pitcher && <td>{s.RBI ?? "–"}</td>}
      <td>{pct(s.SO, s.PA)}</td><td>{pct(s.BB, s.PA)}</td>
    </>
  );
}

/** One player's headline splits, for the league-wide splits table. */
export interface SplitRow {
  id: string; club: string; pitcher: boolean;
  pa: number; paL: number; paR: number;
  opsL?: number; opsR?: number; gap?: number;
  paS: number; avgS?: number; opsS?: number; opsC?: number;
  opsHome?: number; opsAway?: number; eraHome?: number; eraAway?: number;
}

const opsOf = (s: Slash | null, min: number) => (s && s.PA >= min ? obp(s) + slg(s) : undefined);

/** Every player's splits in a season (hitters, or pitchers as OPS against). `min` hides rates from tiny samples. */
export function splitRows(all: Record<string, { bat?: SideSplits; pit?: SideSplits }>, pitcher: boolean, min = 20): SplitRow[] {
  const out: SplitRow[] = [];
  for (const [id, ps] of Object.entries(all)) {
    const side = pitcher ? ps.pit : ps.bat;
    if (!side) continue;
    const L = sit(side.sp, "L"), R = sit(side.sp, "R"), S = sit(side.sp, "S"), C = sit(side.sp, "C");
    const pa = (side.sp.E?.[0] ?? 0) + (side.sp.O?.[0] ?? 0);
    if (!pa) continue;
    const opsL = opsOf(L, min), opsR = opsOf(R, min);
    const row: SplitRow = {
      id, club: id.slice(id.indexOf("@") + 1), pitcher, pa, paL: L?.PA ?? 0, paR: R?.PA ?? 0, opsL, opsR,
      gap: opsL !== undefined && opsR !== undefined ? opsL - opsR : undefined,
      paS: S?.PA ?? 0, avgS: S && S.PA >= min && S.AB ? avg(S) : undefined, opsS: opsOf(S, min), opsC: opsOf(C, min),
    };
    if (pitcher) {
      const h = pitGame(side.home), a = pitGame(side.away);
      row.eraHome = h?.outs && h.outs >= 3 * 5 ? (27 * (h.ER ?? 0)) / h.outs : undefined;
      row.eraAway = a?.outs && a.outs >= 3 * 5 ? (27 * (a.ER ?? 0)) / a.outs : undefined;
    } else {
      row.opsHome = opsOf(batGame(side.home), min);
      row.opsAway = opsOf(batGame(side.away), min);
    }
    out.push(row);
  }
  return out;
}
