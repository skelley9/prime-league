/**
 * From the player file's whole numbers back to cards (D-211): the exact cards
 * the data export was given, so that a league under way and an old exhibition
 * link play on as they were. `layout.ts` says what is in the file.
 */
import type { BatLine, PitLine, Pos } from "@prime/draft";
import { NONE, Reader } from "./columns.js";
import { ESTIMATED, GRADES, gradeRows, HANDS, HIT_R, lineRows, LINES, lists, finder, peopleOf, PIT_R, POS, rates, sheet, SPELLED, spotRows, stem, type Bat, type Lists, type Pit, type Sheet, type WebCard } from "./layout.js";

/** What the little players' faces need to know of a man's whole career (D-180), in a file that has one season of it. */
export interface Career { person: string; from: number; negro: boolean }

export function readLists(b: Uint8Array): Lists {
  const io = new Reader(b), L = lists(io);
  if (!io.done()) throw new Error("The player file doesn't read right.");
  return L;
}
/** One part's numbers: half the work of reading it, so that a page can catch its breath before `cardsOf` does the rest. */
export function readSheet(b: Uint8Array, L: Lists): Sheet {
  const io = new Reader(b), S = sheet(io, L);
  if (!io.done()) throw new Error("The player file doesn't read right.");
  return S;
}
/** The whole file at once: the export's own check, and the tests. */
export function readPlayers([first, ...rest]: Uint8Array[]): { cards: WebCard[]; careers: Career[]; stray: string[] } {
  const L = readLists(first!), parts = rest.map((b) => cardsOf(readSheet(b, L), L));
  return { cards: parts.flatMap((p) => p.cards), careers: parts.flatMap((p) => p.careers), stray: L.stray };
}

/** A Peak League's cards: each man's best season, which answers to every club of his career. */
export function peakOf(season: readonly WebCard[], stray: readonly string[]): WebCard[] {
  const more = new Map<string, [number, string][]>(), out: WebCard[] = [];
  for (const t of stray) { const [year, club, man] = t.split("|") as [string, string, string]; (more.get(man) ?? more.set(man, []).get(man)!).push([Number(year), club]); }
  for (let i = 0; i < season.length;) {
    const best = season[i]!, clubs = [...(more.get(best.person) ?? [])];
    for (; season[i]?.person === best.person; i++) for (const [t] of season[i]!.stints) clubs.push([season[i]!.year, t]);
    clubs.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    out.push({ ...best, clubs: clubs.filter((x, k) => x[0] !== clubs[k - 1]?.[0] || x[1] !== clubs[k - 1]![1]) });
  }
  return out;
}

const maybe = (x: number) => (x === NONE ? null : x);
const eight = (x: Int32Array[], i: number): number[] => [x[0]![i]! / 1e6, x[1]![i]! / 1e6, x[2]![i]! / 1e6, x[3]![i]! / 1e6, x[4]![i]! / 1e6, x[5]![i]! / 1e6, x[6]![i]! / 1e6, x[7]![i]! / 1e6];
/** His ratings, those he has. Spelled out, in the order of `HIT_R` and `PIT_R`: a hundred thousand cards come through here. */
function hitting(r: Int32Array[], i: number): Record<string, number> {
  const contact = r[0]![i]!, power = r[1]![i]!, eye = r[2]![i]!, avoid_k = r[3]![i]!, speed = r[4]![i]!;
  return contact === NONE || power === NONE || eye === NONE || avoid_k === NONE || speed === NONE ? some(HIT_R, r, i) : { contact, power, eye, avoid_k, speed };
}
function pitching(r: Int32Array[], i: number): Record<string, number> {
  const stuff = r[0]![i]!, control = r[1]![i]!, hr_avoid = r[2]![i]!, contact_mgmt = r[3]![i]!, stamina = r[4]![i]!;
  return stuff === NONE || control === NONE || hr_avoid === NONE || contact_mgmt === NONE || stamina === NONE ? some(PIT_R, r, i) : { stuff, control, hr_avoid, contact_mgmt, stamina };
}
const some = (names: readonly string[], r: Int32Array[], i: number): Record<string, number> => Object.fromEntries(names.flatMap((k, j) => (r[j]![i] === NONE ? [] : [[k, r[j]![i]!]])));

export function cardsOf(S: Sheet, L: Lists): { cards: WebCard[]; careers: Career[] } {
  const { man, top } = peopleOf(S.seasons), n = man.length, find = finder(L.table), cards = new Array<WebCard>(n), careers: Career[] = [];
  // Where he played and how well, by position.
  const posG: Partial<Record<Pos, number>>[] = [], fld: (Record<string, (number | null)[]> | undefined)[] = [], def: (Record<string, (number | null)[]> | undefined)[] = [];
  for (let i = 0; i < n; i++) { posG.push({}); fld.push(S.lines[i] ? {} : undefined); def.push(S.graded[i] ? {} : undefined); }
  const A = lineRows(man, S.lines), G = spotRows(man, S.played), D = gradeRows(man, S.graded), [g, po, as, er, dp, pb, sb, cs] = S.line as [Int32Array, ...Int32Array[]], [d0, d1, d2, d3] = S.grades;
  for (let j = 0; j < G.card.length; j++) posG[G.card[j]!]![POS[G.at[j]!]!] = S.games[j]!;
  for (let j = 0; j < A.card.length; j++) { const l = [maybe(g[j]!), maybe(po![j]!), maybe(as![j]!), maybe(er![j]!), maybe(dp![j]!)]; if (S.long[j]) l.push(maybe(pb![j]!), maybe(sb![j]!), maybe(cs![j]!)); fld[A.card[j]!]![LINES[A.at[j]!]!] = l; }
  for (let j = 0; j < D.card.length; j++) def[D.card[j]!]![GRADES[D.at[j]!]!] = [maybe(d0![j]!), maybe(d1![j]!), maybe(d2![j]!), maybe(d3![j]!)];
  // A league's own average is one list, shared by everybody measured against it.
  const shared = { bat: [] as number[][], pit: [] as number[][] };
  const base = (side: "bat" | "pit", i: number): number[] => {
    if ((side === "bat" ? S.ownBat : S.ownPit)[i]) return eight(side === "bat" ? S.batBase : S.pitBase, i);
    const at = find(S.year[i]!, S.lg[i]!);
    return (shared[side][at] ??= eight(L.table[side], at));
  };
  let spelled = 0, stop = 0;

  for (let k = 0; k < S.names.length; k++) {
    const name = S.names[k]!, tail = S.ids[k]!, person = tail.startsWith("=") ? tail.slice(1) : stem(name) + tail, hands = S.hands[k]!, bats = HANDS[hands >> 2]!, throws = HANDS[hands & 3]!, est = ESTIMATED[S.est[k]!]!;
    const born = L.places[S.born[k]!]!, ht = maybe(S.ht[k]!), wt = maybe(S.wt[k]!), debut = maybe(S.debut[k]!), careerG162 = S.career[k]! / 10;
    const bio = born || ht || wt || debut ? { ...(born ? { born } : {}), ...(ht ? { ht } : {}), ...(wt ? { wt } : {}), ...(debut ? { debut } : {}) } : undefined;
    careers.push({ person, from: S.first[k]!, negro: S.negro[k] === 1 });
    for (let i = top[k]!, end = i + S.seasons[k]!; i < end; i++) {
      const year = S.year[i]!, stints: [string, string, number][] = [], sides = S.sides[i]!;
      for (let t = stop, e = (stop += S.stints[i]!); t < e; t++) stints.push([L.clubs[S.club[t]!]!, L.leagues[S.clubLg[t]!]!, S.clubG[t]!]);
      const c: WebCard = {
        id: `${person}-${year}`, person, year, name, bats, throws, pos: POS[S.pos[i]!]!, lg: L.leagues[S.lg[i]!]!,
        war: S.war[i]! / 1000, salary: S.salary[i]! / 100, twoWay: S.twoWay[i] === 1, stints, posG: posG[i]!, careerG162,
      };
      if (S.birth[k] !== NONE) c.age = year - S.birth[k]!;
      if (est) c.handEst = est;
      if (bio) c.bio = bio;
      if (S.batWar[i] !== NONE) c.batWar = S.batWar[i]! / 1000;
      if (S.pitWar[i] !== NONE) c.pitWar = S.pitWar[i]! / 1000;
      if (S.ovr[i] !== NONE) c.ovr = S.ovr[i]!;
      if (S.g162[i] !== NONE) c.g162 = S.g162[i]! / 10;
      if (sides & 1) c.pa = S.bat.pa[i]!;
      if (sides & 2) c.ip = Math.round((S.pit.outs[i]! / 3) * 100) / 100;
      if (sides & 1) c.line = batLine(S.bat, i);
      if (sides & 2) c.pline = pitLine(S.pit, i);
      if (sides & 1) { const b = base("bat", i); c.bat = { rates: rates(S.batQ, i, b), base: b, speed: S.bat.speed[i]! / 100, sbAtt: S.bat.sbAtt[i]! / 1e4, sbSucc: S.bat.sbSucc[i]! / 100, ratings: hitting(S.batR, i) }; }
      if (sides & 2) {
        const b = base("pit", i), P = S.pit;
        c.pit = { rates: rates(S.pitQ, i, b), base: b, bfPerOut: P.bfPerOut[i]! / 1000, ratings: pitching(S.pitR, i) };
        if (P.startOuts[i] !== NONE) c.pit.startOuts = P.startOuts[i]! / 100;
        if (P.reliefOuts[i] !== NONE) c.pit.reliefOuts = P.reliefOuts[i]! / 100;
      }
      if (def[i]) c.def = def[i]!;
      if (S.fldRuns[i] !== NONE) c.fldRuns = S.fldRuns[i]! / 10;
      if (S.spot[i]) c.spot = S.spot[i]! / 10;
      if (fld[i]) c.fld = fld[i]!;
      let t = S.team[i]!, team = t ? "" : stints[0]?.[0];
      if (t === SPELLED) team = S.named[spelled++]!;
      else for (; t; t >>= 3) team += `${team && "/"}${stints[(t & 7) - 1]![0]}`;
      c.team = team!;
      cards[top[k]! + S.rank[i]!] = c;
    }
  }
  return { cards, careers };
}

/** A count that wasn't kept is left out of the line. */
function batLine(B: Bat, i: number): BatLine {
  const ab = B.ab[i]!, b2 = B["2b"][i]!, b3 = B["3b"][i]!, hr = B.hr[i]!, h = B["1b"][i]! + b2 + b3 + hr;
  const l: BatLine = { ab, h, "2b": b2, "3b": b3, hr, r: B.r[i]!, rbi: B.rbi[i]!, bb: B.bb[i]! };
  if (B.so[i] !== NONE) l.so = B.so[i]!;
  l.sb = B.sb[i]!; l.g = B.g[i]!;
  if (B.cs[i] !== NONE) l.cs = B.cs[i]!;
  if (B.hbp[i] !== NONE) l.hbp = B.hbp[i]!;
  if (B.sh[i] !== NONE) l.sh = B.sh[i]!;
  if (B.sf[i] !== NONE) l.sf = B.sf[i]!;
  if (B.ibb[i] !== NONE) l.ibb = B.ibb[i]!;
  if (B.gidp[i] !== NONE) l.gidp = B.gidp[i]!;
  if (B.ops[i] !== NONE) l.opsPlus = B.ops[i]!;
  // AVG and SLG follow from the counts.
  l.obp = B.obp[i]! / 1000; l.avg = ab ? Math.round((h / ab) * 1000) / 1000 : 0; l.slg = ab ? Math.round(((h + b2 + 2 * b3 + 3 * hr) / ab) * 1000) / 1000 : 0;
  return l;
}
function pitLine(P: Pit, i: number): PitLine {
  const l: PitLine = { g: P.g[i]!, gs: P.gs[i]!, w: P.w[i]!, l: P.l[i]!, sv: P.sv[i]!, so: P.so[i]!, bb: P.bb[i]!, hr: P.hr[i]!, h: P.h[i]!, cg: P.cg[i]!, sho: P.sho[i]! };
  if (P.gf[i] !== NONE) l.gf = P.gf[i]!;
  l.r = P.r[i]!; l.er = P.er[i]!;
  if (P.wp[i] !== NONE) l.wp = P.wp[i]!;
  if (P.hbp[i] !== NONE) l.hbp = P.hbp[i]!;
  if (P.bk[i] !== NONE) l.bk = P.bk[i]!;
  if (P.bf[i] !== NONE) l.bf = P.bf[i]!;
  if (P.ibb[i] !== NONE) l.ibb = P.ibb[i]!;
  if (P.eraPlus[i] !== NONE) l.eraPlus = P.eraPlus[i]!;
  if (P.era[i] !== NONE) l.era = P.era[i]! / 100;
  if (P.fip[i] !== NONE) l.fip = P.fip[i]! / 100;
  return l;
}
