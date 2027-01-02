/**
 * The writing half of the player file (D-211): the data export and the tests use
 * it, the app never does. It turns cards into the whole numbers of `layout.ts`,
 * and a column into bytes by the guess that leaves the least to write.
 */
import { clubSeasons, leagueFamily } from "@prime/draft";
import { blank, NONE, walk, zig, type Columns, type Grid, type Kept, type Over, type Rule } from "./columns.js";
import { BAT_KEPT, edges, ESTIMATED, finder, GRADES, gradeRows, HANDS, HIT_R, hustle, lineRows, LINES, lists, orderOf, pace, peopleOf, PIT_KEPT, PIT_R, POS, rates, sheet, SPELLED, spotRows, stem, type Bat, type Leagues, type Lists, type Pit, type Sheet, type WebCard } from "./layout.js";

/** About how many bytes a column's leftovers come to: what its bytes say, plane by plane (Shannon). */
function weight({ z, there }: Over): number {
  const low = new Uint32Array(256), high = new Uint32Array(256), n = z.length;
  let big = 0;
  for (let j = 0; j < n; j++) { if (there && !there[j]) continue; const x = z[j]!; low[x & 255]!++; high[(x >>> 8) & 255]!++; if (x >>> 16) big++; }
  let bits = big * 10;
  for (const t of [low, high]) for (const c of t) if (c) bits -= c * Math.log2(c / n);
  return bits / 8;
}

export class Writer implements Columns {
  private readonly out: Uint8Array[] = [];
  /** What each column came to, for the curious. */
  readonly sizes: { rule?: Rule; n: number; bytes: number }[] = [];

  bytes(): Uint8Array {
    const all = new Uint8Array(this.out.reduce((t, b) => t + b.length, 0));
    let at = 0;
    for (const b of this.out) { all.set(b, at); at += b.length; }
    return all;
  }

  private planes({ rows }: Grid, { z, there }: Over, kept?: Kept): void {
    const n = rows.length, mask = new Uint8Array((n + 7) >> 3), have: number[] = [];
    let odd = 0, top = 0;
    for (let j = 0; j < n; j++) {
      const has = !there || there[j] === 1;
      if (has !== (!kept || kept(rows[j]!))) { odd = 1; mask[j >> 3]! |= 1 << (j & 7); }
      if (has) { have.push(z[j]! >>> 0); top = Math.max(top, z[j]! >>> 0); }
    }
    const width = top === 0 ? 0 : top < 256 ? 1 : top < 65536 ? 2 : top < 16777216 ? 3 : 4, b = new Uint8Array(1 + (odd ? mask.length : 0) + have.length * width);
    b[0] = width * 2 + odd;
    if (odd) b.set(mask, 1);
    for (let k = 0, at = 1 + (odd ? mask.length : 0); k < width; k++, at += have.length) for (let t = 0; t < have.length; t++) b[at + t] = have[t]! >>> (8 * k);
    this.out.push(b);
  }

  /** Which of these rows have a number, and room for what is left over. */
  private over(g: Grid, v: Int32Array): Over {
    const there = new Uint8Array(g.rows.length);
    let all = true;
    g.rows.forEach((i, j) => { if (v[i] === NONE) all = false; else there[j] = 1; });
    return { z: new Int32Array(g.rows.length), there: all ? undefined : there };
  }

  ints(g: Grid, from: Int32Array | undefined, by: Int32Array[] = [], kept?: Kept, into: Int32Array = blank(g)): Int32Array {
    const v = from!, o = this.over(g, v), has = (j: number) => !o.there || o.there[j] === 1;
    let have = 0;
    for (let j = 0; j < g.rows.length; j++) if (has(j)) have++;
    /** What is left over when the column is guessed this way. */
    const left = (rule: Rule): number => { walk(g, rule.by ? by[rule.by - 1] : undefined, rule, v, o, false); return weight(o); };
    let best: Rule = { by: 0, keep: 255, pull: 0, rate: 0 }, least = Infinity;
    for (let way = 0; way <= by.length; way++) {
      let x = 0, c = 0;
      for (const i of g.rows) if (v[i] !== NONE) { const w = way ? by[way - 1]![i]! : 16; if (w !== NONE) { x += v[i]!; c += w; } }
      const rate = Math.max(-2147483648, Math.min(2147483647, Math.round((c ? x / c : 0) * 65536))), unit = have ? Math.abs(c) / have : 0;
      // No past at all, then his last year, then more and more of his career, each leaning on the usual rate a little or a lot.
      for (const keep of [255, 0, 1, 2, 3, 4]) for (const lean of keep === 255 ? [0] : keep === 0 ? [0, 0.3, 1] : [0.3, 1, 3]) {
        const rule = { by: way, keep, pull: Math.round(unit * lean), rate }, w = left(rule);
        if (w < least - 1e-9) { least = w; best = rule; }
      }
    }
    const head = new Uint8Array(10), view = new DataView(head.buffer);
    head[0] = best.by; head[1] = best.keep; view.setInt32(2, best.pull, true); view.setInt32(6, best.rate, true);
    this.out.push(head);
    left(best);
    this.planes(g, o, kept);
    this.sizes.push({ rule: best, n: g.rows.length, bytes: least });
    for (const i of g.rows) into[i] = v[i]!;
    return into;
  }

  near(g: Grid, from: Int32Array | undefined, guess: (i: number, so: Int32Array) => number, kept?: Kept): Int32Array {
    const v = from!, o = this.over(g, v), out = blank(g);
    g.rows.forEach((i, j) => { if (v[i] !== NONE) { o.z[j] = zig(v[i]! - guess(i, out)); out[i] = v[i]!; } });
    this.planes(g, o, kept);
    this.sizes.push({ n: g.rows.length, bytes: weight(o) });
    return out;
  }

  tags(g: Grid, from: Int32Array | undefined, expect: (i: number, so: Int32Array) => number): Int32Array {
    const v = from!, o: Over = { z: new Int32Array(g.rows.length) }, out = blank(g);
    g.rows.forEach((i, j) => { const x = v[i]!; if (x < 0) throw new Error("a label the player file can't hold"); o.z[j] = x === expect(i, out) ? 0 : x + 1; out[i] = x; });
    this.planes(g, o);
    this.sizes.push({ n: g.rows.length, bytes: weight(o) });
    return out;
  }

  text(from: string[] | undefined): string[] {
    const list = from!;
    if (list.some((t) => t.includes("\n"))) throw new Error("a line break in the player file's words");
    const words = new TextEncoder().encode(list.join("\n")), head = new Uint8Array(8), view = new DataView(head.buffer);
    view.setUint32(0, list.length, true); view.setUint32(4, words.length, true);
    this.out.push(head, words);
    this.sizes.push({ n: list.length, bytes: words.length / 2.3 });
    return list;
  }
}

/** To the nearest 1/k. A little less than nothing is nothing, not "minus zero". */
const near = (o: object | undefined, k: number, ...names: string[]) => { const x = o as Record<string, unknown> | undefined; for (const n of names) if (typeof x?.[n] === "number") x[n] = Math.round((x[n] as number) * k) / k + 0; };
/**
 * Cards as precise as the file keeps them, changed in place: nothing in the game
 * ever sees more. Rates go in hundredths of the league's, far inside what a
 * season's luck does, and a batting line's averages follow from its counts.
 */
export function shipped(cards: WebCard[]): WebCard[] {
  for (const c of cards) {
    near(c, 1000, "war", "batWar", "pitWar"); near(c, 100, "salary"); near(c, 10, "g162", "careerG162", "fldRuns", "spot");
    near(c.line, 1000, "obp"); near(c.pline, 100, "era", "fip"); near(c.bat, 100, "speed", "sbSucc"); near(c.bat, 1e4, "sbAtt"); near(c.pit, 100, "startOuts", "reliefOuts"); near(c.pit, 1000, "bfPerOut");
    if (c.ip !== undefined) c.ip = Math.round((Math.round(c.ip * 3) / 3) * 100) / 100;
    if (c.line) { const l = c.line, ab = l.ab!; l.avg = ab ? Math.round((l.h! / ab) * 1000) / 1000 : 0; l.slg = ab ? Math.round(((l.h! + l["2b"]! + 2 * l["3b"]! + 3 * l.hr!) / ab) * 1000) / 1000 : 0; }
    for (const s of [c.bat, c.pit]) if (s) { s.base = s.base.map((x) => Math.round(x * 1e6) / 1e6); s.rates = rates(ratio(s.rates, s.base).map((x) => [x]), 0, s.base); }
  }
  return cards;
}

/** The player file: the lists first, then the men in the order they come, in forty parts of about three thousand cards, with nobody split between two. */
export function packPlayers(cards: readonly WebCard[], stray: string[] = [], parts = 40): Uint8Array[] {
  const L = { ...listsOf(cards), stray }, first = new Writer(), out: Uint8Array[] = [];
  lists(first, L);
  out.push(first.bytes());
  for (let i = 0, k = 1; i < cards.length; k++) {
    let j = Math.max(i + 1, Math.round((k * cards.length) / parts));
    while (j < cards.length && cards[j]!.person === cards[j - 1]!.person) j++;
    const w = new Writer();
    sheet(w, L, sheetOf(cards.slice(i, j), L));
    out.push(w.bytes());
    i = j;
  }
  return out;
}

/** Club-seasons a Peak card answers to that no season card tells of: a man who was there too briefly to have one. */
export function strayOf(season: readonly WebCard[], peak: readonly WebCard[]): string[] {
  const told = new Set(season.flatMap((c) => c.stints.map(([t]) => `${c.year}|${t}|${c.person}`)));
  return peak.flatMap((c) => clubSeasons(c).map(([year, t]) => `${year}|${t}|${c.person}`)).filter((k) => !told.has(k));
}

/** A rate against its league's, in hundredths; where a league has next to none of something, against one in ten thousand. */
const ratio = (rates: number[], base: number[]) => rates.slice(0, 7).map((r, k) => Math.round((r / Math.max(Math.round(base[k]! * 1e6) / 1e6, 1e-4)) * 100));
const count = (x: number | null | undefined) => (x === null || x === undefined ? NONE : x);
const whole = (x: number | null | undefined, k: number) => (x === null || x === undefined ? NONE : Math.round(x * k));
function col<T>(list: ArrayLike<T>, f: (x: T, i: number) => number): Int32Array {
  const out = new Int32Array(list.length);
  for (let i = 0; i < list.length; i++) out[i] = f(list[i]!, i);
  return out;
}

/** Cards into whole numbers. They come as the game lists them: each man's together, best season first. */
export function sheetOf(cards: readonly WebCard[], L: Lists): Sheet {
  const men: WebCard[][] = [], rank = new Map<WebCard, number>();
  for (const c of cards) { const last = men.at(-1); if (last?.[0]!.person === c.person) { rank.set(c, last.length); last.push(c); } else { rank.set(c, 0); men.push([c]); } }
  const list = men.flatMap((m) => [...m].sort((a, b) => a.year - b.year)), top = men.map((m) => m[0]!), find = finder(L.table);
  const clubAt = new Map(L.clubs.map((t, k) => [t, k])), lgAt = new Map(L.leagues.map((t, k) => [t, k])), placeAt = new Map(L.places.map((t, k) => [t, k]));
  const named: string[] = [], team = col(list, (c) => {
    if (!c.team || c.team === c.stints[0]?.[0]) return 0;
    const places = c.team.split("/").map((t) => c.stints.findIndex(([k]) => k === t));
    if (places.length > 1 && places.length < 8 && places.every((p) => p >= 0)) return orderOf(places);
    named.push(c.team);
    return SPELLED;
  });
  const legs = list.flatMap((c) => c.stints), same = (a: number[] | undefined, b: Int32Array[], at: number) => !!a && at >= 0 && a.every((x, k) => Math.round(x * 1e6) === b[k]![at]);
  const own = (side: "bat" | "pit") => {
    const o = col(list, (c) => (c[side] ? (same(c[side]!.base, L.table[side], find(c.year, lgAt.get(c.lg)!)) ? 0 : 1) : 0));
    return { o, base: Array.from({ length: 8 }, (_, k) => col(list, (c, i) => (o[i] ? Math.round(c[side]!.base[k]! * 1e6) : NONE))) };
  };
  const ob = own("bat"), op = own("pit"), seven = [0, 1, 2, 3, 4, 5, 6];
  const q = (side: "bat" | "pit") => { const r = list.map((c) => (c[side] ? ratio(c[side]!.rates, c[side]!.base) : null)); return seven.map((k) => col(r, (x) => (x ? x[k]! : NONE))); };
  const B = (f: (c: WebCard) => number | null | undefined, k = 1) => col(list, (c) => (c.line && c.bat ? whole(f(c), k) : NONE)), P = (f: (c: WebCard) => number | null | undefined, k = 1) => col(list, (c) => (c.pline && c.pit ? whole(f(c), k) : NONE));
  const l = (k: keyof NonNullable<WebCard["line"]>) => B((c) => c.line![k]), p = (k: keyof NonNullable<WebCard["pline"]>) => P((c) => c.pline![k]);
  const bat: Bat = {
    g: l("g"), pa: B((c) => c.pa), bb: l("bb"), hbp: l("hbp"), "1b": B((c) => c.line!.h! - c.line!["2b"]! - c.line!["3b"]! - c.line!.hr!), "2b": l("2b"), "3b": l("3b"), hr: l("hr"), so: l("so"), sh: l("sh"), sf: l("sf"), ibb: l("ibb"), gidp: l("gidp"),
    ab: l("ab"), r: l("r"), rbi: l("rbi"), sb: l("sb"), cs: l("cs"), obp: B((c) => c.line!.obp, 1000), ops: l("opsPlus"), speed: B((c) => c.bat!.speed, 100), sbAtt: B((c) => c.bat!.sbAtt, 1e4), sbSucc: B((c) => c.bat!.sbSucc, 100),
  };
  const pit: Pit = {
    g: p("g"), gs: p("gs"), outs: P((c) => c.ip! * 3), bf: p("bf"), bb: p("bb"), hbp: p("hbp"), so: p("so"), hr: p("hr"), h: p("h"), r: p("r"), er: p("er"), w: p("w"), l: p("l"), gf: p("gf"), sv: p("sv"), cg: p("cg"), sho: p("sho"), wp: p("wp"), bk: p("bk"), ibb: p("ibb"),
    era: P((c) => c.pline!.era, 100), fip: P((c) => c.pline!.fip, 100), eraPlus: p("eraPlus"), startOuts: P((c) => c.pit!.startOuts, 100), reliefOuts: P((c) => c.pit!.reliefOuts, 100), bfPerOut: P((c) => c.pit!.bfPerOut, 1000),
  };
  const seasons = col(men, (m) => m.length), { man } = peopleOf(seasons), sides = col(list, (c) => (c.bat ? 1 : 0) + (c.pit ? 2 : 0));
  const mask = <K extends string>(names: readonly K[], of: (c: WebCard) => object | undefined) => col(list, (c) => { const x = of(c); return x ? names.reduce((m, k, at) => (k in x ? m | (1 << at) : m), 0) : 0; });
  const lines = mask(LINES, (c) => c.fld), played = mask(POS, (c) => c.posG), graded = mask(GRADES, (c) => c.def), A = lineRows(man, lines), G = spotRows(man, played), D = gradeRows(man, graded);
  const fld = (k: number) => col(A.card, (i, j) => count(list[i]!.fld![LINES[A.at[j]!]!]![k]));
  return {
    names: top.map((c) => c.name), ids: top.map((c) => { const s = stem(c.name); return c.person.startsWith(s) ? c.person.slice(s.length) : `=${c.person}`; }), born: col(top, (c) => placeAt.get(c.bio?.born ?? "")!),
    seasons, hands: col(top, (c) => HANDS.indexOf(c.bats) * 4 + HANDS.indexOf(c.throws)), est: col(top, (c) => ESTIMATED.indexOf(c.handEst ?? "")), ht: col(top, (c) => c.bio?.ht || NONE), wt: col(top, (c) => c.bio?.wt || NONE),
    birth: col(top, (c) => (c.age === undefined || c.age === null ? NONE : c.year - c.age)), debut: col(top, (c) => c.bio?.debut || NONE), career: col(top, (c) => whole(c.careerG162 ?? 0, 10)),
    first: col(men, (m) => Math.min(...m.map((c) => c.year))), negro: col(men, (m) => (m.some((c) => leagueFamily(c.lg) === "negro") ? 1 : 0)),
    year: col(list, (c) => c.year), rank: col(list, (c) => rank.get(c)!), pos: col(list, (c) => POS.indexOf(c.pos)), lg: col(list, (c) => lgAt.get(c.lg)!), sides, twoWay: col(list, (c) => (c.twoWay ? 1 : 0)), stints: col(list, (c) => c.stints.length), team, named,
    club: col(legs, ([t]) => clubAt.get(t)!), clubLg: col(legs, ([, lg]) => lgAt.get(lg)!), clubG: col(legs, ([, , g]) => g),
    bat, batQ: q("bat"), batR: HIT_R.map((k) => B((c) => c.bat!.ratings[k])), ownBat: ob.o, batBase: ob.base,
    pit, pitQ: q("pit"), pitR: PIT_R.map((k) => P((c) => c.pit!.ratings[k])), ownPit: op.o, pitBase: op.base,
    batWar: col(list, (c) => whole(c.batWar, 1000)), pitWar: col(list, (c) => whole(c.pitWar, 1000)), war: col(list, (c) => whole(c.war, 1000)), salary: col(list, (c) => whole(c.salary, 100)), ovr: col(list, (c) => count(c.ovr)),
    g162: col(list, (c) => whole(c.g162, 10)), spot: col(list, (c) => whole(c.spot ?? 0, 10)), fldRuns: col(list, (c) => whole(c.fldRuns, 10)),
    lines, line: [0, 1, 2, 3, 4, 5, 6, 7].map(fld), long: col(A.card, (i, j) => (list[i]!.fld![LINES[A.at[j]!]!]!.length > 5 ? 1 : 0)),
    played, games: col(G.card, (i, j) => list[i]!.posG[POS[G.at[j]!]!]!), graded, grades: [0, 1, 2, 3].map((k) => col(D.card, (i, j) => count(list[i]!.def![GRADES[D.at[j]!]!]![k]))),
  };
}

/** The number inside the most of these gaps: what everybody's rounding agrees on. */
function shared(gaps: [number, number][], otherwise: number): number {
  const ends = gaps.flatMap(([a, b]) => [[a, 1], [b, -1]] as [number, number][]).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let open = 0, most = 0, at = otherwise;
  ends.forEach(([x, d], k) => { open += d; if (open > most) { most = open; at = Math.round((x + (ends[k + 1]?.[0] ?? x)) / 2); } });
  return at;
}

/** The leagues, the clubs, and what each league-season comes to, worked back from its own cards. */
export function listsOf(cards: readonly WebCard[]): Lists {
  const leagues = [...new Set(cards.flatMap((c) => [c.lg, ...c.stints.map(([, lg]) => lg)]))].sort(), clubs = [...new Set(cards.flatMap((c) => c.stints.map(([t]) => t)))].sort(), lgAt = new Map(leagues.map((t, k) => [t, k]));
  const by = new Map<number, WebCard[]>();
  for (const c of cards) { const k = c.year * 256 + lgAt.get(c.lg)!; (by.get(k) ?? by.set(k, []).get(k)!).push(c); }
  const keys = [...by.keys()].sort((a, b) => a - b), groups = keys.map((k) => by.get(k)!);
  const usual = (side: "bat" | "pit") => {
    const most = groups.map((g) => {
      const seen = new Map<string, number>();
      for (const c of g) if (c[side]) { const k = c[side]!.base.map((x) => Math.round(x * 1e6)).join(); seen.set(k, (seen.get(k) ?? 0) + 1); }
      return ([...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "0,0,0,0,0,0,0,0").split(",").map(Number);
    });
    return Array.from({ length: 8 }, (_, k) => Int32Array.from(most, (b) => b[k]!));
  };
  const home = (g: WebCard[]) => g.filter((c) => c.stints.length === 1);
  const kept = groups.map((g) => {
    let m = 0;
    const bit = (at: number, xs: (number | null | undefined)[]) => { if (xs.length && xs.filter((x) => x !== undefined && x !== null).length * 2 >= xs.length) m |= 1 << at; };
    BAT_KEPT.forEach((k, at) => bit(at, g.flatMap((c) => (c.line ? [c.line[k]] : []))));
    PIT_KEPT.forEach((k, at) => bit(BAT_KEPT.length + at, g.flatMap((c) => (c.pline ? [c.pline[k]] : []))));
    for (let k = 1; k < 8; k++) bit(12 + k, g.flatMap((c) => Object.values(c.fld ?? {}).flatMap((l) => (l.length > k ? [l[k]] : []))));
    return m;
  });
  const sched = groups.map((g) => shared(home(g).flatMap((c) => { const x = Math.round((c.g162 ?? 0) * 10), n = pace(c.stints[0]![2], 1) * 10; return x > 0 && x < 1620 ? [[n / (x + 0.5), n / (x - 0.5)] as [number, number]] : []; }), 8619));
  const fip = groups.map((g) => shared(g.flatMap((c) => { const l = c.pline; if (!l || l.fip === undefined || !c.ip) return []; const o = Math.round(c.ip * 3), x = Math.round(l.fip * 100) - (300 * (13 * l.hr! + 3 * (l.bb! + (l.hbp ?? 0)) - 2 * l.so!)) / o; return [[10 * (x - 0.5), 10 * (x + 0.5)] as [number, number]]; }), 3000));
  const era = groups.map((g) => shared(g.flatMap((c) => { const l = c.pline; if (!l?.eraPlus || !l.er || !c.ip) return []; const k = (270 * l.er) / Math.round(c.ip * 3); return [[k * (l.eraPlus - 0.5), k * (l.eraPlus + 0.5)] as [number, number]]; }), 4000));
  // OPS+ rests on two averages: start from the league's own and let the cards settle one, then the other.
  const two = groups.map((g) => {
    const has = g.flatMap((c) => (c.line?.opsPlus !== undefined && c.line.ab ? [{ on: Math.round(c.line.obp! * 1000), slug: Math.round((1000 * (c.line.h! + c.line["2b"]! + 2 * c.line["3b"]! + 3 * c.line.hr!)) / c.line.ab), x: c.line.opsPlus }] : []));
    const t = (f: (l: NonNullable<WebCard["line"]>) => number) => g.reduce((s, c) => s + (c.line ? f(c.line) : 0), 0), ab = t((l) => l.ab!) || 1, on = t((l) => l.h! + l.bb! + (l.hbp ?? 0)), up = t((l) => l.ab! + l.bb! + (l.hbp ?? 0) + (l.sf ?? 0)) || 1;
    let a = Math.round(1e6 / (on / up || 1)), b = Math.round(1e6 / (t((l) => l.h! + l["2b"]! + 2 * l["3b"]! + 3 * l.hr!) / ab || 1));
    for (let k = 0; k < 12; k++) {
      a = shared(has.flatMap((h) => (h.on ? [[((h.x + 99.5) * 1e7 - h.slug * b) / h.on, ((h.x + 100.5) * 1e7 - h.slug * b) / h.on] as [number, number]] : [])), a);
      b = shared(has.flatMap((h) => (h.slug ? [[((h.x + 99.5) * 1e7 - h.on * a) / h.slug, ((h.x + 100.5) * 1e7 - h.on * a) / h.slug] as [number, number]] : [])), b);
    }
    return [a, b] as const;
  });
  // Steals caught, where nobody counted them, and how long the league's relievers went.
  const caught = groups.map((g) => shared(home(g).flatMap((c) => { const l = c.line; if (!l || l.cs !== undefined || !l.sb) return []; const a = (s: number) => 1e4 * (((l.sb! + 6.8) / s - 10) / l.sb! - 1); return [[a(c.bat!.sbSucc + 0.005), a(c.bat!.sbSucc - 0.005)] as [number, number]]; }), 5500));
  const relief = groups.map((g) => shared(home(g).flatMap((c) => {
    const l = c.pline, p = c.pit, apps = l ? l.g! - l.gs! : 0;
    if (!l?.gs || !p || !apps) return [];
    const near: [number, number] = [1e4 * (p.reliefOuts! - 0.005), 1e4 * (p.reliefOuts! + 0.005)], o = Math.round(c.ip! * 3), a = (s: number) => (1e4 * (o - s * l.gs!)) / apps;
    return [near, ...(p.startOuts! > 6 && p.startOuts! < 30 ? [[a(p.startOuts! + 0.005), a(p.startOuts! - 0.005)] as [number, number]] : [])];
  }), 30000));
  const faced = groups.map((g) => Math.round(1000 * (g.find((c) => c.pit)?.pit!.bfPerOut ?? 1.4)));
  const bases = usual("bat"), legs = groups.map((g, at) => {
    const x = g.flatMap((c) => {
      const l = c.line, n = c.line ? c.pa! - (l!.sh ?? 0) : 0;
      if (!l || n < 100) return [];
      return [hustle({ r: l.r!, hr: l.hr!, b2: l["2b"]!, b3: l["3b"]!, reached: l.h! + l.bb! + (l.hbp ?? (n * bases[2]![at]!) / 1e6) }, c.bat!.sbAtt)];
    });
    return [0, 1, 2].flatMap((k) => { const m = x.reduce((t, v) => t + v[k]!, 0) / (x.length || 1), sd = Math.sqrt(x.reduce((t, v) => t + (v[k]! - m) ** 2, 0) / Math.max(1, x.length - 1)); return [Math.round(m * 1e6), Math.round(sd * 1e6)]; });
  });
  const table: Leagues = {
    year: Int32Array.from(keys, (k) => Math.floor(k / 256)), lg: Int32Array.from(keys, (k) => k % 256), kept: Int32Array.from(kept), sched: Int32Array.from(sched), onBase: Int32Array.from(two, (x) => x[0]), slug: Int32Array.from(two, (x) => x[1]),
    fip: Int32Array.from(fip), era: Int32Array.from(era),
    caught: Int32Array.from(caught), relief: Int32Array.from(relief), faced: Int32Array.from(faced), legs: Array.from({ length: 6 }, (_, k) => Int32Array.from(legs, (x) => x[k]!)), bat: bases, pit: usual("pit"),
  };
  const born = new Map<string, number>();
  let man = "";
  for (const c of cards) if (c.person !== man) { man = c.person; const t = c.bio?.born ?? ""; born.set(t, (born.get(t) ?? 0) + 1); }
  return { leagues, clubs, stray: [], places: [...born].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([t]) => t), scales: scalesOf(cards), table };
}

/** The line that turns talent into each rating, drawn through the ratings themselves. */
function scalesOf(cards: readonly WebCard[]): Int32Array {
  const fit = (points: [number, number][]) => {
    const p = points.filter(([, y]) => y > 20 && y < 80), n = p.length || 1, mx = p.reduce((t, [x]) => t + x, 0) / n, my = p.reduce((t, [, y]) => t + y, 0) / n;
    const b = p.reduce((t, [x, y]) => t + (x - mx) * (y - my), 0) / (p.reduce((t, [x]) => t + (x - mx) ** 2, 0) || 1);
    return [Math.round(b * 1e6), Math.round((my - b * mx) * 1e6)];
  };
  const at = (side: "bat" | "pit", k: string, f: (c: WebCard, e: number[]) => number) => cards.flatMap((c) => { const y = (c[side]?.ratings as Record<string, number | null> | undefined)?.[k]; return y === undefined || y === null ? [] : [[f(c, edges(c[side]!.rates, c[side]!.base)), y] as [number, number]]; });
  return Int32Array.from([
    at("bat", "contact", (_, [hits]) => hits!), at("bat", "power", (_, [, power]) => power!), at("bat", "eye", (_, [, , walks]) => walks!), at("bat", "avoid_k", (_, [, , , k]) => -k!), at("bat", "speed", (c) => c.bat!.speed),
    at("pit", "stuff", (_, [, , , k]) => k!), at("pit", "control", (_, [, , walks]) => -walks!), at("pit", "hr_avoid", (_, [, , , , hr]) => -hr!), at("pit", "contact_mgmt", (_, [hits]) => -hits!), at("pit", "stamina", (c) => c.pit!.startOuts ?? c.pit!.reliefOuts ?? 3),
  ].flatMap(fit));
}
