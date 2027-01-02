/**
 * What is in the player file, column by column (D-211). One description for both
 * ends: the writer (`pack.ts`) runs it over the cards it was given, and the
 * reader runs it over the bytes and gets the same numbers back.
 *
 * Most of a card follows from the rest of it. His price is what his wins cost,
 * his at-bats are his times up less the walks, and his hits are about what his
 * talent says for that many times up. So a column holds only how far off its
 * guess is, and the file is two fifths of what it was (`columns.ts`).
 *
 * Cards go man by man, his seasons in order. In the game's own order each man's
 * go by value, best first, which `rank` puts back.
 */
import { MLB_LEAGUES, type Card, type Hand, type Pos } from "@prime/draft";
import { blank, grid, NONE, some, type Columns, type Grid } from "./columns.js";

/** Raise it when a column is added, moved or guessed another way: a page never reads a file it wasn't made for. */
export const FORMAT = 1;

/** Fielding grades by position (D-090): [defense, range, hands, arm] on 20-80, null where unknown. */
export type DefGrades = Record<string, (number | null)[]>;
export type WebCard = Card & { def?: DefGrades; fldRuns?: number };

const BAT = ["g", "pa", "bb", "hbp", "1b", "2b", "3b", "hr", "so", "sh", "sf", "ibb", "gidp", "ab", "r", "rbi", "sb", "cs", "obp", "ops", "speed", "sbAtt", "sbSucc"] as const;
const PIT = ["g", "gs", "outs", "bf", "bb", "hbp", "so", "hr", "h", "r", "er", "w", "l", "gf", "sv", "cg", "sho", "wp", "bk", "ibb", "era", "fip", "eraPlus", "startOuts", "reliefOuts", "bfPerOut"] as const;
export type Bat = Record<(typeof BAT)[number], Int32Array>;
export type Pit = Record<(typeof PIT)[number], Int32Array>;
export const HIT_R = ["contact", "power", "eye", "avoid_k", "speed"] as const;
export const PIT_R = ["stuff", "control", "hr_avoid", "contact_mgmt", "stamina"] as const;
export const POS: Pos[] = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "P"];
export const HANDS: Hand[] = ["R", "L", "B", "?"];
export const ESTIMATED = ["", "b", "t", "bt"];
/** The fielding lines' positions (Lahman keeps one line for the whole outfield), and the fielding grades', in the order a card lists them. */
export const LINES = ["1B", "2B", "3B", "C", "OF", "P", "PH", "PR", "SS"] as const;
export const GRADES: Pos[] = ["1B", "2B", "3B", "C", "LF", "CF", "RF", "P", "SS"];

/** League-seasons: what every card of one is measured against. */
export interface Leagues {
  year: Int32Array; lg: Int32Array;
  /** Which counts it kept (`BAT_KEPT`, `PIT_KEPT` and the fielding line's, a bit each), the length of its schedule (twice the outs its middle club's pitchers got), and what OPS+ (two numbers), FIP and ERA+ were worked out from. */
  kept: Int32Array; sched: Int32Array; onBase: Int32Array; slug: Int32Array; fip: Int32Array; era: Int32Array;
  /** Steals caught for each that wasn't, where nobody counted them, and outs to a relief outing, both in ten-thousandths; batters faced for an out, in thousandths. */
  caught: Int32Array; relief: Int32Array; faced: Int32Array;
  /** The average and the spread of its steal tries, triples and runs for a man on base, in millionths: what speed is measured by. */
  legs: Int32Array[];
  /** Its average hitter's and pitcher's outcomes, in millionths. */
  bat: Int32Array[]; pit: Int32Array[];
}
/** The file's first part. `stray`: club-seasons of men who have no card for them ("1955|CHN|banksern01"). A Peak card answers to every club of his career. */
export interface Lists {
  leagues: string[]; clubs: string[]; stray: string[];
  /** Birthplaces, the commonest first. */
  places: string[];
  /** What turns talent into a 20-80 rating: a slope and a start for each of `HIT_R` and then `PIT_R`, in millionths. */
  scales: Int32Array;
  table: Leagues;
}

/** Some men and all their seasons, in whole numbers. */
export interface Sheet {
  /** By man. */
  names: string[]; ids: string[]; born: Int32Array;
  seasons: Int32Array; hands: Int32Array; est: Int32Array; ht: Int32Array; wt: Int32Array; birth: Int32Array;
  debut: Int32Array; career: Int32Array; first: Int32Array; negro: Int32Array;
  /** By card. */
  year: Int32Array; rank: Int32Array; pos: Int32Array; lg: Int32Array; sides: Int32Array; twoWay: Int32Array; stints: Int32Array;
  /** The clubs as his line names them ("MIN/BOS"): 0 is his only one, or the places of his stints in that order (`orderOf`), or SPELLED out in `named`. */
  team: Int32Array; named: string[];
  /** By stint, one card's after another's. */
  club: Int32Array; clubLg: Int32Array; clubG: Int32Array;
  bat: Bat; batQ: Int32Array[]; batR: Int32Array[]; ownBat: Int32Array; batBase: Int32Array[];
  pit: Pit; pitQ: Int32Array[]; pitR: Int32Array[]; ownPit: Int32Array; pitBase: Int32Array[];
  batWar: Int32Array; pitWar: Int32Array; war: Int32Array; salary: Int32Array; ovr: Int32Array; g162: Int32Array; spot: Int32Array; fldRuns: Int32Array;
  /** Where he has a fielding line, games and grades, a bit for each position; and the numbers, position after position (`lineRows` and the others). */
  lines: Int32Array; line: Int32Array[]; long: Int32Array; played: Int32Array; games: Int32Array; graded: Int32Array; grades: Int32Array[];
}

/** Counts that not every league kept in every season. */
export const BAT_KEPT = ["so", "cs", "hbp", "sh", "sf", "ibb", "gidp"] as const;
export const PIT_KEPT = ["gf", "wp", "hbp", "bk", "bf", "ibb"] as const;

const val = (x: number) => (x === NONE ? 0 : x);
const has = (mask: number, p: number) => (mask >> p) & 1;
const make = (n: number, f: (i: number) => number) => { const out = new Int32Array(n); for (let i = 0; i < n; i++) out[i] = f(i); return out; };
/** The first letters of an id: five of the last name and two of the first. */
export function stem(name: string): string {
  const [first = "", ...rest] = name.normalize("NFD").replace(/[^A-Za-z ]/g, "").toLowerCase().split(" ");
  return rest.join("").slice(0, 5) + first.slice(0, 2);
}
/** What a card's wins cost, in hundredths of a million, and its overall grade, both as the data build has them (`value.py`). */
const priceOf = (war: number) => { const w = Math.max(0, war) / 1000; return Math.round((0.5 + 3 * w + 0.3 * w * w) * 100); };
const overall = (war: number) => { const w = war / 1000; return Math.round(Math.min(80, Math.max(20, w <= 6 ? 50 + 5 * (w - 2) : 70 + 2.5 * (w - 6)))); };

/** Four figures, as the data build keeps them. */
const four = (x: number) => { let k = 1; while (k < 1e7 && Math.abs(x) * k < 1000) k *= 10; return Math.round(x * k) / k; };
/** Games at the pace of a 162-game season: the data build takes a club's game to be 26.6 outs (`build.py`). */
export const pace = (games: number, sched: number) => (games * 162 * 53.2) / sched;
/** The natural logarithm to nine places, worked out here: `Math.log` may differ in the last one from one browser to the next. */
function ln(x: number): number {
  let k = 0, t = 0;
  while (x > 1.5) { x /= 2; k++; }
  while (x < 0.75) { x *= 2; k--; }
  const z = (x - 1) / (x + 1);
  for (let n = 11; n > 0; n -= 2) t = t * z * z + 1 / n;
  return 2 * z * t + k * 0.6931471805599453;
}
/** How much better than his league, for each rating: the logarithm of his rate over the league's (`docs/RATINGS.md`). K BB HBP 1B 2B 3B HR OUT. */
const over = (x: number, y: number) => ln(Math.max(x, 1e-6) / Math.max(y, 1e-6)), fall = (x: number[]) => (x[3]! + x[4]! + x[5]!) / (x[3]! + x[4]! + x[5]! + x[7]!), far = (x: number[]) => (x[4]! + 2 * x[5]! + 3 * x[6]!) / (1 - x[0]! - x[1]! - x[2]!);
/** Hits on balls in play, extra bases, walks, strikeouts and home runs, in that order. */
export const edges = (r: number[], b: number[]): number[] => [over(fall(r), fall(b)), over(far(r), far(b)), over(r[1]! + r[2]!, b[1]! + b[2]!), over(r[0]!, b[0]!), over(r[6]!, b[6]!)];
/** What he does, from what his league does: each in hundredths of the average, and the rest of the time he makes an out. */
export function rates(q: ArrayLike<number>[], i: number, base: number[]): number[] {
  const of = (k: number) => (q[k]![i]! / 100) * Math.max(base[k]!, 1e-4), a = of(0), b = of(1), c = of(2), d = of(3), e = of(4), f = of(5), g = of(6);
  return [a, b, c, d, e, f, g, Math.max(0, 1 - (a + b + c + d + e + f + g))];
}
/** What speed is made of: how often he tries to steal, how often an extra-base hit is a triple, and how often he comes around to score; and how much each counts. */
const LEGS = [0.45, 0.25, 0.3];
export const hustle = (b: { r: number; hr: number; b2: number; b3: number; reached: number }, tries: number) => [tries, b.b3 / Math.max(1, b.b2 + b.b3), Math.max(0, b.r - b.hr) / Math.max(1, b.reached - b.hr)];

/** Numbers by position: a row for every card that has one there, position after position. `from` is where each block of them starts. */
export interface Rows { card: Int32Array; at: Int32Array; grid: Grid; from: number[] }
function rowsOf(man: Int32Array, mask: Int32Array, blocks: number[][]): Rows {
  // Count each block first, so that one pass over the cards can fill them all.
  const of = new Int32Array(16), next = new Int32Array(blocks.length + 1), last = new Int32Array(blocks.length).fill(-1);
  blocks.forEach((b, k) => { for (const p of b) of[p] = k; });
  for (let i = 0; i < mask.length; i++) for (let m = mask[i]!, p = 0; m > 0; m >>= 1, p++) if (m & 1) next[of[p]! + 1]!++;
  for (let k = 0; k < blocks.length; k++) next[k + 1]! += next[k]!;
  const from = [...next], size = from[blocks.length]!, card = new Int32Array(size), at = new Int32Array(size), same = new Uint8Array(size);
  for (let i = 0; i < mask.length; i++) for (let m = mask[i]!, p = 0; m > 0; m >>= 1, p++) if (m & 1) { const k = of[p]!, j = next[k]!++; same[j] = last[k] === man[i] ? 1 : 0; last[k] = man[i]!; card[j] = i; at[j] = p; }
  return { card, at, grid: grid(size, same), from };
}
/** One block of them. */
const block = (r: Rows, k: number): Grid => ({ size: r.grid.size, rows: r.grid.rows.subarray(r.from[k]!, r.from[k + 1]!), same: r.grid.same.subarray(r.from[k]!, r.from[k + 1]!) });
const BY_LINE = LINES.map((_, p) => [p]), BY_SPOT = POS.map((_, p) => [p]);
/** The outfield goes card by card: a man's three spots are nearly the same glove. */
const BY_GRADE = [[0], [1], [2], [3], [4, 5, 6], [7], [8]];
export const lineRows = (man: Int32Array, mask: Int32Array) => rowsOf(man, mask, BY_LINE);
export const spotRows = (man: Int32Array, mask: Int32Array) => rowsOf(man, mask, BY_SPOT);
export const gradeRows = (man: Int32Array, mask: Int32Array) => rowsOf(man, mask, BY_GRADE);
/** From a position on the field to its fielding line, and the other way for the infield. */
const LINE_OF = POS.map((p) => (["LF", "CF", "RF"].includes(p) ? 4 : (LINES as readonly string[]).indexOf(p))), OUTFIELD = [5, 6, 7];

/** A traded man's clubs, as his line names them: first to last, the place of each among his stints, in base eight. */
export const orderOf = (places: number[]) => places.reduceRight((t, p) => t * 8 + p + 1, 0);
const inOrder = (stints: number) => (stints < 2 ? 0 : orderOf(Array.from({ length: stints }, (_, k) => k)));
export const SPELLED = 1;

/** Who each card is of, from how many each man has. */
export function peopleOf(seasons: Int32Array): { man: Int32Array; same: Uint8Array; top: Int32Array } {
  let n = 0;
  for (const s of seasons) n += s;
  const man = new Int32Array(n), same = new Uint8Array(n), top = new Int32Array(seasons.length);
  for (let k = 0, i = 0; k < seasons.length; k++) { top[k] = i; for (let j = 0; j < seasons[k]!; j++, i++) { man[i] = k; same[i] = j ? 1 : 0; } }
  return { man, same, top };
}
/** Where each card's stints begin. */
function stops(stints: Int32Array): Int32Array {
  const out = new Int32Array(stints.length + 1);
  for (let i = 0; i < stints.length; i++) out[i + 1] = out[i]! + stints[i]!;
  return out;
}
/** Each man's cards by value, best first: the place each card would have, if nothing but its wins and its year decided. */
function places(seasons: Int32Array, top: Int32Array, war: Int32Array, year: Int32Array): Int32Array {
  const out = new Int32Array(war.length);
  for (let k = 0; k < seasons.length; k++) for (let i = top[k]!; i < top[k]! + seasons[k]!; i++) {
    // Everybody better goes ahead of him, and an earlier season of the same worth.
    let ahead = 0;
    for (let j = top[k]!; j < top[k]! + seasons[k]!; j++) if (war[j]! > war[i]! || (war[j] === war[i] && year[j]! < year[i]!)) ahead++;
    out[i] = ahead;
  }
  return out;
}

/** The file's first part: the leagues, the clubs, and what each league-season comes to. */
export function lists(io: Columns, S?: Lists): Lists {
  const leagues = io.text(S?.leagues), clubs = io.text(S?.clubs), stray = io.text(S?.stray), places = io.text(S?.places), scales = io.near(grid(20), S?.scales, () => 0), T = S?.table;
  const g = grid(io.near(grid(1), T && Int32Array.of(T.year.length), () => 0)[0]!), col = (from?: Int32Array) => io.near(g, from, (i, so) => (i ? so[i - 1]! : 0));
  const many = (n: number, from?: Int32Array[]) => Array.from({ length: n }, (_, k) => col(from?.[k]));
  return { leagues, clubs, stray, places, scales, table: { year: col(T?.year), lg: col(T?.lg), kept: col(T?.kept), sched: col(T?.sched), onBase: col(T?.onBase), slug: col(T?.slug), fip: col(T?.fip), era: col(T?.era), caught: col(T?.caught), relief: col(T?.relief), faced: col(T?.faced), legs: many(6, T?.legs), bat: many(8, T?.bat), pit: many(8, T?.pit) } };
}
/** Where a league-season is in the table, or -1. */
export function finder(t: Leagues): (year: number, lg: number) => number {
  const at = new Int32Array(65536).fill(-1), place = (year: number, lg: number) => ((year - 1800) << 8) | lg;
  for (let i = 0; i < t.year.length; i++) at[place(t.year[i]!, t.lg[i]!)] = i;
  return (year, lg) => at[place(year, lg)]!;
}

/** One part of the file. */
export function sheet(io: Columns, L: Lists, S?: Sheet): Sheet {
  const T = L.table, find = finder(T), five = [0, 1, 2, 3, 4], seven = [0, 1, 2, 3, 4, 5, 6], eight = [...seven, 7];

  // The men.
  const names = io.text(S?.names), ids = io.text(S?.ids), men = grid(names.length), born = io.tags(men, S?.born, () => 0);
  const hands = io.ints(men, S?.hands), est = io.ints(men, S?.est), ht = io.ints(men, S?.ht), wt = io.ints(men, S?.wt, [ht]), seasons = io.ints(men, S?.seasons);
  const { man, same, top } = peopleOf(seasons), n = man.length, all = grid(n, same), his = some(n, man, (i) => !!same[i]);

  // Their years. A man's seasons follow one another, and he is a year older in each.
  const start = io.ints(men, S && make(men.size, (k) => S.year[top[k]!]!)), gap = io.ints(his, S && make(n, (i) => (same[i] ? S.year[i]! - S.year[i - 1]! : 0)));
  const year = new Int32Array(n);
  for (let i = 0; i < n; i++) year[i] = same[i] ? year[i - 1]! + gap[i]! : start[man[i]!]!;
  const young = io.ints(men, S && make(men.size, (k) => (S.birth[k] === NONE ? NONE : start[k]! - S.birth[k]!))), birth = make(men.size, (k) => (young[k] === NONE ? NONE : start[k]! - young[k]!));

  // Where he played. He is usually where he was the year before, and a club in the league it was in.
  const pos = io.tags(all, S?.pos, (i, so) => (same[i] ? so[i - 1]! : 9)), sides = io.tags(all, S?.sides, (i, so) => (same[i] ? so[i - 1]! : pos[i] === 9 ? 2 : 1)), twoWay = io.tags(all, S?.twoWay, () => 0);
  const stints = io.ints(all, S?.stints), stop = stops(stints), legs = grid(stop[n]!), opens = new Int32Array(legs.size).fill(-1);
  for (let i = 0; i < n; i++) if (stints[i]) opens[stop[i]!] = i;
  const club = io.tags(legs, S?.club, (k, so) => (k && opens[k]! >= 0 && same[opens[k]!] ? so[k - 1]! : 0)), home = new Int32Array(L.clubs.length).fill(-1);
  const clubLg = io.tags(legs, S?.clubLg, (k, so) => { if (k) home[club[k - 1]!] = so[k - 1]!; return Math.max(0, home[club[k]!]!); });
  const lg = io.tags(all, S?.lg, (i) => (stints[i] ? clubLg[stop[i]!]! : 0)), season = make(n, (i) => find(year[i]!, lg[i]!)), named = io.text(S?.named), team = io.tags(all, S?.team, (i) => inOrder(stints[i]!));

  const keeps = (bit: number) => (i: number) => season[i]! < 0 || has(T.kept[season[i]!]!, bit) === 1;
  const batter = (k: (typeof BAT_KEPT)[number]) => keeps(BAT_KEPT.indexOf(k)), pitcher = (k: (typeof PIT_KEPT)[number]) => keeps(7 + PIT_KEPT.indexOf(k));
  /** The league a card is measured against, where it isn't the one he played in: a man traded between two has some of each. */
  const against = (rows: Grid, own: Int32Array | undefined, base: Int32Array[] | undefined, table: Int32Array[]): [Int32Array, Int32Array[]] => {
    const two = (i: number) => { let b = -1; for (let j = stop[i]!; j < stop[i + 1]!; j++) if (clubLg[j] !== clubLg[stop[i]!]) b = find(year[i]!, clubLg[j]!); return [find(year[i]!, clubLg[stop[i]!] ?? 255), b] as const; };
    const o = io.tags(rows, own, (i) => (season[i]! < 0 || (stints[i]! > 1 && two(i)[1] >= 0) ? 1 : 0)), mixed = some(n, man, (i) => o[i] === 1), cols: Int32Array[] = [];
    for (const k of eight) cols.push(io.near(mixed, base?.[k], (i) => {
      const [a, b] = two(i), t = table[k]!;
      if (a < 0 || b < 0) return 0;
      // How much of each league he had shows in the first of the eight, and holds for the rest.
      const x = table[0]![a]!, y = table[0]![b]!, share = k && x !== y ? (cols[0]![i]! - y) / (x - y) : 0.5;
      return Math.round(share * t[a]! + (1 - share) * t[b]!);
    }));
    return [o, cols];
  };
  /** About how often his talent makes an outcome happen in so many times up, in sixteenths. */
  const expected = (rows: Grid, pa: Int32Array, q: Int32Array[], own: Int32Array, base: Int32Array[], table: Int32Array[]) => seven.map((k) => {
    const out = blank(all), t = table[k]!, b = base[k]!, x = q[k]!;
    for (const i of rows.rows) out[i] = Math.round((val(pa[i]!) * (own[i] ? b[i]! : t[season[i]!]!) * x[i]!) / 6_250_000);
    return out;
  });

  /** His rating for each of these, by how far he is from his league. */
  const rated = (rows: Grid, from: Int32Array[] | undefined, q: Int32Array[], own: Int32Array, base: Int32Array[], table: Int32Array[], of: (i: number, e: number[]) => number[], first: number) => {
    const guess = five.map(() => new Int32Array(n)), b = [0, 0, 0, 0, 0, 0, 0, 0];
    for (const i of rows.rows) {
      for (let k = 0; k < 8; k++) b[k] = (own[i] ? base[k]![i]! : table[k]![season[i]!]!) / 1e6;
      const x = of(i, edges(rates(q, i, b), b));
      for (let k = 0; k < 5; k++) { const at = 2 * (first + k); guess[k]![i] = Math.round(Math.min(80, Math.max(20, (L.scales[at]! * x[k]! + L.scales[at + 1]!) / 1e6))); }
    }
    return five.map((k) => io.near(rows, from?.[k], (i) => guess[k]![i]!));
  };

  // At the plate.
  const B = S?.bat, bats = some(n, man, (i) => !!(sides[i]! & 1)), on = (f: (i: number) => number) => { const out = blank(all); for (const i of bats.rows) out[i] = f(i); return out; };
  const bg = io.ints(bats, B?.g), pa = io.ints(bats, B?.pa, [bg]), batQ = seven.map((k) => io.ints(bats, S?.batQ[k])), [ownBat, batBase] = against(bats, S?.ownBat, S?.batBase, T.bat);
  const e = expected(bats, pa, batQ, ownBat, batBase, T.bat), bb = io.ints(bats, B?.bb, [e[1]!]), hbp = io.ints(bats, B?.hbp, [e[2]!], batter("hbp")), b1 = io.ints(bats, B?.["1b"], [e[3]!]), b2 = io.ints(bats, B?.["2b"], [e[4]!]), b3 = io.ints(bats, B?.["3b"], [e[5]!]), hr = io.ints(bats, B?.hr, [e[6]!]), so = io.ints(bats, B?.so, [e[0]!], batter("so"));
  const sh = io.ints(bats, B?.sh, [pa], batter("sh")), sf = io.ints(bats, B?.sf, [pa], batter("sf")), ibb = io.ints(bats, B?.ibb, [bb, pa], batter("ibb")), gidp = io.ints(bats, B?.gidp, [pa], batter("gidp")), ab = io.near(bats, B?.ab, (i) => pa[i]! - val(bb[i]!) - val(hbp[i]!) - val(sh[i]!) - val(sf[i]!));
  const h = on((i) => b1[i]! + b2[i]! + b3[i]! + hr[i]!), bases = on((i) => h[i]! + b2[i]! + 2 * b3[i]! + 3 * hr[i]!), reached = on((i) => h[i]! + val(bb[i]!) + val(hbp[i]!)), onFirst = on((i) => reached[i]! - b2[i]! - b3[i]! - hr[i]!);
  const r = io.ints(bats, B?.r, [reached, bases]), rbi = io.ints(bats, B?.rbi, [bases, reached]), sb = io.ints(bats, B?.sb, [onFirst, r]), cs = io.ints(bats, B?.cs, [sb, onFirst], batter("cs"));
  const obp = io.near(bats, B?.obp, (i) => { const d = ab[i]! + val(bb[i]!) + val(hbp[i]!) + val(sf[i]!); return d ? Math.round((1000 * reached[i]!) / d) : 0; });
  const ops = io.near(bats, B?.ops, (i) => { const at = season[i]!; return at < 0 || !ab[i] ? 0 : Math.round((obp[i]! * T.onBase[at]! + Math.round((1000 * bases[i]!) / ab[i]!) * T.slug[at]!) / 1e7 - 100); }, (i) => ab[i]! > 0);
  // His speed is what he did with his legs against what his league did (`cards.py`).
  const out = (i: number) => (cs[i] !== NONE ? cs[i]! : (sb[i]! * (season[i]! < 0 ? 5500 : T.caught[season[i]!]!)) / 1e4), hurt = (i: number) => (hbp[i] !== NONE || season[i]! < 0 ? val(hbp[i]!) : ((pa[i]! - val(sh[i]!)) * T.bat[2]![season[i]!]!) / 1e6);
  const sbAtt = io.near(bats, B?.sbAtt, (i) => Math.round(1e4 * four(Math.min(1.2, ((sb[i]! + out(i)) * (year[i]! < 1898 ? 0.5 : 1)) / Math.max(1, b1[i]! + val(bb[i]!) + hurt(i))))));
  const sbSucc = io.near(bats, B?.sbSucc, (i) => Math.round(100 * four((sb[i]! + 6.8) / (sb[i]! + out(i) + 10))));
  const speed = io.near(bats, B?.speed, (i) => {
    const at = season[i]!, pas = pa[i]! - val(sh[i]!);
    if (at < 0) return 0;
    const x = hustle({ r: r[i]!, hr: hr[i]!, b2: b2[i]!, b3: b3[i]!, reached: h[i]! + val(bb[i]!) + hurt(i) }, sbAtt[i]! / 1e4);
    let t = 0;
    for (let k = 0; k < 3; k++) { const spread = T.legs[2 * k + 1]![at]!; if (spread) t += (LEGS[k]! * (1e6 * x[k]! - T.legs[2 * k]![at]!)) / spread; }
    return Math.round(100 * four(Math.min(2.5, Math.max(-2.5, (t * pas) / (pas + 150)))));
  });
  const batR = rated(bats, S?.batR, batQ, ownBat, batBase, T.bat, (i, [hits, power, walks, k]) => [hits!, power!, walks!, -k!, speed[i]! / 100], 0);

  // On the mound.
  const P = S?.pit, arms = some(n, man, (i) => !!(sides[i]! & 2)), up = (f: (i: number) => number) => { const out = blank(all); for (const i of arms.rows) out[i] = f(i); return out; };
  const pg = io.ints(arms, P?.g, [bg]), gs = io.ints(arms, P?.gs, [pg]), work = up((i) => 5 * gs[i]! + pg[i]!), outs = io.ints(arms, P?.outs, [work, pg]), bf = io.ints(arms, P?.bf, [outs], pitcher("bf"));
  const pitQ = seven.map((k) => io.ints(arms, S?.pitQ[k])), [ownPit, pitBase] = against(arms, S?.ownPit, S?.pitBase, T.pit), x = expected(arms, bf, pitQ, ownPit, pitBase, T.pit);
  const pbb = io.ints(arms, P?.bb, [x[1]!, outs]), phbp = io.ints(arms, P?.hbp, [x[2]!, outs], pitcher("hbp")), pso = io.ints(arms, P?.so, [x[0]!, outs]), phr = io.ints(arms, P?.hr, [x[6]!, outs]);
  const left = up((i) => (bf[i] === NONE ? NONE : bf[i]! - outs[i]! - pbb[i]! - val(phbp[i]!))), ph = io.ints(arms, P?.h, [left, outs]), allowed = up((i) => ph[i]! + pbb[i]! + val(phbp[i]!)), heavy = up((i) => allowed[i]! + 3 * phr[i]!);
  const pr = io.ints(arms, P?.r, [heavy, allowed]), er = io.ints(arms, P?.er, [pr]), w = io.ints(arms, P?.w, [outs, pg]), l = io.ints(arms, P?.l, [pr, outs]), pen = up((i) => pg[i]! - gs[i]!), gf = io.ints(arms, P?.gf, [pen], pitcher("gf")), sv = io.ints(arms, P?.sv, [gf]);
  const cg = io.ints(arms, P?.cg, [gs]), sho = io.ints(arms, P?.sho, [cg]), wp = io.ints(arms, P?.wp, [outs], pitcher("wp")), bk = io.ints(arms, P?.bk, [outs], pitcher("bk")), pibb = io.ints(arms, P?.ibb, [pbb, outs], pitcher("ibb"));
  const era = io.near(arms, P?.era, (i) => Math.round((2700 * er[i]!) / outs[i]!), (i) => outs[i]! > 0);
  const fip = io.near(arms, P?.fip, (i) => (season[i]! < 0 ? 0 : Math.round((300 * (13 * phr[i]! + 3 * (pbb[i]! + val(phbp[i]!)) - 2 * pso[i]!)) / outs[i]! + T.fip[season[i]!]! / 10)), (i) => outs[i]! > 0);
  const eraPlus = io.near(arms, P?.eraPlus, (i) => (er[i] && season[i]! >= 0 ? Math.round((T.era[season[i]!]! * outs[i]!) / (270 * er[i]!)) : 0), (i) => er[i]! > 0 && outs[i]! > 0);
  // How long he goes: a starter's relief outings count as long as the league's.
  const relief = (i: number) => (season[i]! < 0 ? 3 : T.relief[season[i]!]! / 1e4);
  const startOuts = io.near(some(n, man, (i) => gs[i]! > 0), P?.startOuts, (i) => Math.round(100 * four(Math.min(30, Math.max(6, (outs[i]! - (pg[i]! - gs[i]!) * relief(i)) / gs[i]!)))));
  const reliefOuts = io.near(some(n, man, (i) => pg[i]! > gs[i]!), P?.reliefOuts, (i) => Math.round(100 * four(gs[i] ? relief(i) : outs[i]! / pg[i]!)));
  const bfPerOut = io.near(arms, P?.bfPerOut, (i) => (season[i]! < 0 ? 1400 : T.faced[season[i]!]!));
  const pitR = rated(arms, S?.pitR, pitQ, ownPit, pitBase, T.pit, (i, [hits, , walks, k, hr]) => [k!, -walks!, -hr!, -hits!, (startOuts[i] !== NONE ? startOuts[i]! : reliefOuts[i] !== NONE ? reliefOuts[i]! : 300) / 100], 5);

  // What it was worth.
  const batWar = io.ints(all, S?.batWar, [pa]), pitWar = io.ints(all, S?.pitWar, [outs]), war = io.near(all, S?.war, (i) => val(batWar[i]!) + val(pitWar[i]!)), salary = io.near(all, S?.salary, (i) => priceOf(war[i]!)), ovr = io.near(all, S?.ovr, (i) => overall(war[i]!));
  const place = places(seasons, top, war, year), rank = io.near(all, S?.rank, (i) => place[i]!);

  // Games. All but the last club's are counted, and the last has the rest.
  const games_ = make(n, (i) => (sides[i]! & 1 ? bg[i]! : val(pg[i]!))), earlier = new Int32Array(legs.size), of = new Int32Array(legs.size);
  for (let i = 0; i < n; i++) for (let k = stop[i]!; k < stop[i + 1]!; k++) { of[k] = games_[i]!; earlier[k] = k < stop[i + 1]! - 1 ? 1 : 0; }
  const clubG = io.ints(some(legs.size, legs.rows, (k) => !!earlier[k]), S?.clubG, [of]);
  const last = io.near(some(legs.size, legs.rows, (k) => !earlier[k]), S?.clubG, (k) => { let t = of[k]!; for (let j = k - 1; j >= 0 && earlier[j]; j--) t -= clubG[j]!; return t; });
  for (let k = 0; k < legs.size; k++) if (!earlier[k]) clubG[k] = last[k]!;
  const full = Array.from({ length: n }, (_, i) => { let t = 0; for (let k = stop[i]!; k < stop[i + 1]!; k++) { const at = find(year[i]!, clubLg[k]!); t += pace(clubG[k]!, at < 0 ? 8619 : T.sched[at]!); } return Math.min(162, t); });
  const g162 = io.near(all, S?.g162, (i) => Math.round(10 * four(full[i]!))), sum = new Float64Array(men.size), early = new Int32Array(men.size).fill(9999), black = new Int32Array(men.size);
  for (let i = 0; i < n; i++) { const k = man[i]!; sum[k]! += full[i]!; early[k] = Math.min(early[k]!, year[i]!); if (!MLB_LEAGUES.has(L.leagues[lg[i]!]!)) black[k] = 1; }
  const career = io.near(men, S?.career, (k) => Math.round(10 * four(sum[k]!))), first = io.near(men, S?.first, (k) => early[k]!), negro = io.tags(men, S?.negro, (k) => black[k]!), debut = io.near(men, S?.debut, (k) => first[k]!);

  // In the field, a position at a time: a first baseman's putouts say nothing of a shortstop's.
  const lines = io.tags(all, S?.lines, (i, so) => (same[i] ? so[i - 1]! : LINE_OF[pos[i]!]! < 0 ? 0 : 1 << LINE_OF[pos[i]!]!)), L1 = lineRows(man, lines), rg = L1.grid;
  const fielder = make(rg.size, (j) => man[L1.card[j]!]!), total = make(rg.size, (j) => val(LINES[L1.at[j]!] === "P" ? pg[L1.card[j]!]! : games_[L1.card[j]!]!)), main = make(rg.size, (j) => (LINES[L1.at[j]!] === "P" ? 2 : LINE_OF[pos[L1.card[j]!]!] === L1.at[j] ? 1 : 0));
  const pick = (pass: (j: number) => boolean) => some(rg.size, fielder, pass), fg = new Int32Array(rg.size), elsewhere = new Int32Array(n), rest = new Int32Array(rg.size);
  for (const kind of [0, 1, 2]) {
    const g = pick((j) => main[j] === kind), x = io.ints(g, S?.line[0], kind === 1 ? [total, rest] : [total]);
    for (const j of g.rows) { fg[j] = x[j]!; elsewhere[L1.card[j]!]! += x[j]!; }
    // Where he mostly played, he has the games the other positions leave.
    if (!kind) for (let j = 0; j < rg.size; j++) rest[j] = Math.max(0, total[j]! - elsewhere[L1.card[j]!]!);
  }
  const long = io.tags(rg, S?.long, (j) => (LINES[L1.at[j]!] === "C" ? 1 : 0)), posts = LINES.map((_, p) => block(L1, p)), behind = pick((j) => long[j] === 1);
  const tally = (k: number, rows: Grid[], by: Int32Array[]) => { const all = blank(rg), kept = keeps(12 + k); for (const g of rows) io.ints(g, S?.line[k], by, (j) => kept(L1.card[j]!), all); return all; };
  const po = tally(1, posts, [fg]), as = tally(2, posts, [fg, po]), chances = make(rg.size, (j) => val(po[j]!) + val(as[j]!)), line = [fg, po, as, tally(3, posts, [chances, fg]), tally(4, posts, [as, fg]), ...[5, 6, 7].map((k) => tally(k, [behind], [fg]))];
  const at = LINES.map(() => new Int32Array(n).fill(NONE));
  for (let j = 0; j < rg.size; j++) at[L1.at[j]!]![L1.card[j]!] = fg[j]!;
  const played = io.tags(all, S?.played, (i, so) => {
    let m = 0;
    for (const p of [0, 1, 2, 3, 4, 9]) if (has(lines[i]!, LINE_OF[p]!)) m |= 1 << p;
    const was = same[i] ? so[i - 1]! : 1 << pos[i]!, out = was & 0xe0;
    return m | (has(lines[i]!, 4) ? out || 0x20 : 0) | (was & 0x100);
  });
  // A spot is settled when it's the only one its line covers, or the last of them.
  const R = spotRows(man, played), from = make(R.card.length, (j) => { const p = R.at[j]!; return LINE_OF[p]! < 0 ? games_[R.card[j]!]! : val(at[LINE_OF[p]!]![R.card[j]!]!); });
  const open = make(R.card.length, (j) => (R.at[j] === 8 || OUTFIELD.some((p) => p > R.at[j]! && R.at[j]! >= 5 && has(played[R.card[j]!]!, p)) ? 1 : 0)), whose = make(R.card.length, (j) => man[R.card[j]!]!);
  const games = io.ints(some(R.card.length, whose, (j) => !!open[j]), S?.games, [from]), taken = new Int32Array(n);
  for (let j = 0; j < R.card.length; j++) if (open[j] && R.at[j]! < 8) taken[R.card[j]!]! += games[j]!;
  const sure = io.near(some(R.card.length, whose, (j) => !open[j]), S?.games, (j) => { const p = R.at[j]!; return p >= 5 && p <= 7 ? Math.max(1, from[j]! - taken[R.card[j]!]!) : from[j]!; });
  for (let j = 0; j < R.card.length; j++) if (!open[j]) games[j] = sure[j]!;
  const graded = io.tags(all, S?.graded, (i) => { let m = 0; GRADES.forEach((p, k) => { const q = POS.indexOf(p); if (q >= 5 && q <= 7 ? has(played[i]!, q) : q < 5 && has(lines[i]!, LINE_OF[q]!)) m |= 1 << k; }); return m; });
  const G = gradeRows(man, graded), grades = [0, 1, 2, 3].map((k) => io.ints(G.grid, S?.grades[k])), saved = new Int32Array(n);
  for (let j = 0; j < G.card.length; j++) { const i = G.card[j]!, p = POS.indexOf(GRADES[G.at[j]!]!); if (grades[0]![j] !== NONE) saved[i]! += (grades[0]![j]! - 50) * val(at[LINE_OF[p]!]![i]!); }
  const fldRuns = io.ints(some(n, man, (i) => !!graded[i]), S?.fldRuns, [saved]), spot = io.ints(all, S?.spot);

  return {
    names, ids, born, seasons, hands, est, ht, wt, birth, debut, career, first, negro, year, rank, pos, lg, sides, twoWay, stints, team, named, club, clubLg, clubG,
    bat: { g: bg, pa, bb, hbp, "1b": b1, "2b": b2, "3b": b3, hr, so, sh, sf, ibb, gidp, ab, r, rbi, sb, cs, obp, ops, speed, sbAtt, sbSucc }, batQ, batR, ownBat, batBase,
    pit: { g: pg, gs, outs, bf, bb: pbb, hbp: phbp, so: pso, hr: phr, h: ph, r: pr, er, w, l, gf, sv, cg, sho, wp, bk, ibb: pibb, era, fip, eraPlus, startOuts, reliefOuts, bfPerOut }, pitQ, pitR, ownPit, pitBase,
    batWar, pitWar, war, salary, ovr, g162, spot, fldRuns, lines, line, long, played, games, graded, grades,
  };
}
