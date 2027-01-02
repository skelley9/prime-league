/**
 * The browser pool format, "pl-pool/2" (D-097).
 *
 * The data build's season_pool.json is 101 MB of objects; a phone can't take
 * that. This packs the same cards column by column (each field is one array
 * across all cards, which compresses far better than rows). People and league
 * baselines are stored once and referenced by index. A card's outcome rates
 * are ratios to its league baseline in 1% steps, with OUT as the remainder:
 * a .030 home-run rate is kept to within .00015, far inside the sim's own
 * noise. `decodePool` rebuilds the exact Card shape the draft and season
 * packages use, and a test round-trips the real pool.
 */
import type { BatLine, Card, Hand, PitLine, Pos } from "@prime/draft";

export const FORMAT = "pl-pool/3";

type Num = number | null;

export interface PackedPool {
  format: typeof FORMAT;
  dataset: string;
  mode: "season" | "prime";
  /** [person id, name, bats, throws, career games at a 162 pace x10, born, height in, weight lb, debut year, estimated hands ("b"/"t"/"bt", D-136)]. */
  persons: [string, string, string, string, number, string?, number?, number?, number?, string?][];
  /** League baselines, rates x 1e6. */
  bases: number[][];
  n: number;
  cols: Record<string, unknown[]>;
}

/** Rates: ratio to baseline in 1% steps; a baseline under 1e-4 (no HBP recorded) counts as 1e-4. */
const STEP = 100;
const FLOOR = 1e-4;
const toRatios = (rates: number[], base: number[]) => rates.slice(0, 7).map((r, i) => Math.round((r / Math.max(base[i]!, FLOOR)) * STEP));
function fromRatios(q: number[], base: number[]): number[] {
  const out = q.map((x, i) => (x / STEP) * Math.max(base[i]!, FLOOR));
  out.push(Math.max(0, 1 - out.reduce((a, b) => a + b, 0)));
  return out;
}

const q = (x: number | undefined | null, k: number): Num => (x === undefined || x === null ? null : Math.round(x * k));
const uq = (x: unknown, k: number): number | undefined => (x === null || x === undefined ? undefined : (x as number) / k);

const LINE_KEYS = ["ab", "h", "2b", "3b", "hr", "r", "rbi", "bb", "so", "sb", "g", "cs", "hbp", "sh", "sf", "ibb", "gidp", "opsPlus"] as const;
const PLINE_KEYS = ["g", "gs", "w", "l", "sv", "so", "bb", "hr", "h", "cg", "sho", "gf", "r", "er", "wp", "hbp", "bk", "bf", "ibb", "eraPlus"] as const;
const HIT_R = ["contact", "power", "eye", "avoid_k", "speed"] as const;
const PIT_R = ["stuff", "control", "hr_avoid", "contact_mgmt", "stamina"] as const;
const POS: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "P"];

/** Fielding grades by position (D-090): [range, hands, arm, overall] on 20-80, null where unknown. */
export type DefGrades = Record<string, (number | null)[]>;
export type WebCard = Card & { def?: DefGrades; fldRuns?: number };

const COLS = [
  "person", "year", "pos", "lg", "age", "war", "batWar", "pitWar", "salary", "ovr", "twoWay", "g162", "stints", "posG", "pa", "outs",
  "line", "obp", "pline", "era", "fip", "batQ", "batBase", "speed", "sbAtt", "sbSucc", "batR", "pitQ", "pitBase", "startOuts", "reliefOuts", "bfPerOut", "pitR",
  "def", "fldRuns", "team", "clubs", "fld", "spot",
] as const;
type Col = (typeof COLS)[number];

export function encodePool(cards: WebCard[], opts: { dataset: string; mode: "season" | "prime"; persons?: Map<string, number>; personRows?: PackedPool["persons"] }): PackedPool {
  const personIdx = opts.persons ?? new Map<string, number>();
  const persons = opts.personRows ?? [];
  const baseIdx = new Map<string, number>();
  const bases: number[][] = [];
  const base = (b: number[] | undefined) => {
    if (!b) return null;
    const ints = b.map((x) => Math.round(x * 1e6));
    const k = ints.join(",");
    let i = baseIdx.get(k);
    if (i === undefined) { i = bases.length; bases.push(ints); baseIdx.set(k, i); }
    return i;
  };
  // Ratios are taken against the baseline as it will be read back.
  const stored = (b: number[]) => b.map((x) => Math.round(x * 1e6) / 1e6);
  const cols = Object.fromEntries(COLS.map((c) => [c, [] as unknown[]])) as Record<Col, unknown[]>;
  for (const c of cards) {
    let pi = personIdx.get(c.person);
    if (pi === undefined) {
      pi = persons.length;
      const b = c.bio ?? {};
      const row: PackedPool["persons"][number] = [c.person, c.name, c.bats, c.throws, q(c.careerG162, 10) ?? 0];
      if (b.born || b.ht || b.wt || b.debut || c.handEst) row.push(b.born ?? "", b.ht ?? 0, b.wt ?? 0, b.debut ?? 0);
      if (c.handEst) row.push(c.handEst);
      persons.push(row);
      personIdx.set(c.person, pi);
    }
    const put = (k: Col, v: unknown) => cols[k].push(v === undefined ? null : v);
    put("person", pi); put("year", c.year); put("pos", POS.indexOf(c.pos)); put("lg", c.lg); put("age", c.age ?? null);
    put("war", q(c.war, 1000)); put("batWar", q(c.batWar, 1000)); put("pitWar", q(c.pitWar, 1000)); put("salary", q(c.salary, 100));
    put("ovr", c.ovr ?? null); put("twoWay", c.twoWay ? 1 : 0); put("g162", q(c.g162, 10));
    put("stints", c.stints.map(([t, lg, g]) => (lg === c.lg ? [t, g] : [t, g, lg])));
    put("posG", POS.flatMap((p) => (c.posG[p] ? [POS.indexOf(p), c.posG[p]!] : [])));
    put("pa", c.pa ?? null); put("outs", c.ip === undefined ? null : Math.round(c.ip * 3));
    put("line", c.line ? LINE_KEYS.map((k) => c.line![k] ?? null) : null); put("obp", q(c.line?.obp, 1000));
    put("pline", c.pline ? PLINE_KEYS.map((k) => c.pline![k] ?? null) : null); put("era", q(c.pline?.era, 100)); put("fip", q(c.pline?.fip, 100));
    put("batQ", c.bat ? toRatios(c.bat.rates, stored(c.bat.base)) : null); put("batBase", base(c.bat?.base));
    put("speed", q(c.bat?.speed, 100)); put("sbAtt", q(c.bat?.sbAtt, 1e4)); put("sbSucc", q(c.bat?.sbSucc, 100));
    put("batR", c.bat ? HIT_R.map((k) => c.bat!.ratings[k] ?? null) : null);
    put("pitQ", c.pit ? toRatios(c.pit.rates, stored(c.pit.base)) : null); put("pitBase", base(c.pit?.base));
    put("startOuts", q(c.pit?.startOuts, 100)); put("reliefOuts", q(c.pit?.reliefOuts, 100)); put("bfPerOut", q(c.pit?.bfPerOut, 1000));
    put("pitR", c.pit ? PIT_R.map((k) => c.pit!.ratings[k] ?? null) : null);
    put("def", c.def ? Object.entries(c.def).map(([p, g]) => [POS.indexOf(p as Pos), ...g]) : null);
    put("fldRuns", q(c.fldRuns, 10));
    put("team", c.team && c.team !== c.stints[0]?.[0] ? c.team : null);
    put("clubs", c.clubs ?? null);
    put("fld", c.fld ? Object.entries(c.fld).map(([p, l]) => [p, ...l]) : null);
    put("spot", q(c.spot, 10) ?? 0);
  }
  // A column that is all null is left out.
  for (const k of COLS) if (cols[k].every((v) => v === null)) delete (cols as Partial<Record<Col, unknown[]>>)[k];
  return { format: FORMAT, dataset: opts.dataset, mode: opts.mode, persons, bases, n: cards.length, cols };
}

export function decodePool(p: PackedPool, personsFrom?: PackedPool["persons"]): WebCard[] {
  if (p.format !== FORMAT) throw new Error(`This app reads pool format ${FORMAT}, not ${p.format}. Re-run the data export.`);
  const persons = p.persons.length ? p.persons : personsFrom ?? [];
  const bases = p.bases.map((b) => b.map((x) => x / 1e6));
  const empty: unknown[] = [];
  const col = (k: Col) => p.cols[k] ?? empty;
  const C = Object.fromEntries(COLS.map((k) => [k, col(k)])) as Record<Col, unknown[]>;
  const out: WebCard[] = new Array(p.n);
  for (let i = 0; i < p.n; i++) {
    const v = (k: Col) => { const x = C[k][i]; return x === undefined ? null : x; };
    const [person, name, bats, throws, cg, born, ht, wt, debut, handEst] = persons[v("person") as number]!;
    const year = v("year") as number;
    const lg = v("lg") as string;
    const stints = (v("stints") as (string | number)[][]).map(([t, g, l]) => [t as string, (l as string) ?? lg, g as number] as [string, string, number]);
    const posGArr = (v("posG") as number[]) ?? [];
    const posG: Partial<Record<Pos, number>> = {};
    for (let j = 0; j < posGArr.length; j += 2) posG[POS[posGArr[j]!]!] = posGArr[j + 1]!;
    const c: WebCard = {
      id: `${person}-${year}`, person, year, name, bats: bats as Hand, throws: throws as Hand, pos: POS[v("pos") as number]!, lg,
      war: (v("war") as number) / 1000, salary: (v("salary") as number) / 100, twoWay: v("twoWay") === 1, stints, posG, careerG162: cg / 10,
    };
    const set = <K extends keyof WebCard>(k: K, x: WebCard[K] | undefined) => { if (x !== undefined) c[k] = x; };
    set("age", (v("age") as number | null) ?? undefined);
    if (handEst) c.handEst = handEst;
    if (born || ht || wt || debut) c.bio = { ...(born ? { born } : {}), ...(ht ? { ht } : {}), ...(wt ? { wt } : {}), ...(debut ? { debut } : {}) };
    set("batWar", uq(v("batWar"), 1000));
    set("pitWar", uq(v("pitWar"), 1000));
    set("ovr", (v("ovr") as number | null) ?? undefined);
    set("g162", uq(v("g162"), 10));
    set("pa", (v("pa") as number | null) ?? undefined);
    const outs = v("outs") as number | null;
    if (outs !== null) c.ip = Math.round((outs / 3) * 100) / 100;
    const line = v("line") as Num[] | null;
    if (line) {
      const l: BatLine = {};
      LINE_KEYS.forEach((k, j) => { if (line[j] !== null) l[k] = line[j]!; });
      const obp = v("obp") as number | null;
      if (obp !== null) l.obp = obp / 1000;
      // AVG and SLG follow from the counts.
      const ab = l.ab ?? 0;
      l.avg = ab ? Math.round(((l.h ?? 0) / ab) * 1000) / 1000 : 0;
      l.slg = ab ? Math.round((((l.h ?? 0) + (l["2b"] ?? 0) + 2 * (l["3b"] ?? 0) + 3 * (l.hr ?? 0)) / ab) * 1000) / 1000 : 0;
      c.line = l;
    }
    const pline = v("pline") as Num[] | null;
    if (pline) {
      const l: PitLine = {};
      PLINE_KEYS.forEach((k, j) => { if (pline[j] !== null) l[k] = pline[j]!; });
      const era = v("era") as number | null;
      if (era !== null) l.era = era / 100;
      const fip = v("fip") as number | null;
      if (fip !== null) l.fip = fip / 100;
      c.pline = l;
    }
    const bq = v("batQ") as number[] | null;
    if (bq) {
      const base = bases[v("batBase") as number]!;
      const ratings: Record<string, number> = {};
      (v("batR") as Num[]).forEach((x, j) => { if (x !== null) ratings[HIT_R[j]!] = x; });
      c.bat = { rates: fromRatios(bq, base), base, speed: (v("speed") as number) / 100, sbAtt: (v("sbAtt") as number) / 1e4, sbSucc: (v("sbSucc") as number) / 100, ratings };
    }
    const pq = v("pitQ") as number[] | null;
    if (pq) {
      const base = bases[v("pitBase") as number]!;
      const ratings: Record<string, number> = {};
      (v("pitR") as Num[]).forEach((x, j) => { if (x !== null) ratings[PIT_R[j]!] = x; });
      c.pit = { rates: fromRatios(pq, base), base, bfPerOut: (v("bfPerOut") as number) / 1000, ratings };
      const so = uq(v("startOuts"), 100); if (so !== undefined) c.pit.startOuts = so;
      const ro = uq(v("reliefOuts"), 100); if (ro !== undefined) c.pit.reliefOuts = ro;
    }
    const def = v("def") as Num[][] | null;
    if (def) c.def = Object.fromEntries(def.map(([pp, ...g]) => [POS[pp!]!, g]));
    set("fldRuns", uq(v("fldRuns"), 10));
    if (v("spot")) c.spot = (v("spot") as number) / 10;
    const fld = v("fld") as (string | number | null)[][] | null;
    if (fld) c.fld = Object.fromEntries(fld.map(([pp, ...l]) => [pp as string, l as (number | null)[]]));
    c.team = (v("team") as string | null) ?? stints[0]?.[0];
    const clubs = v("clubs") as [number, string][] | null;
    if (clubs) c.clubs = clubs;
    out[i] = c;
  }
  return out;
}
