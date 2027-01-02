/**
 * The All-Star Game (D-206). A league with every era in it has an argument
 * that never ends, so halfway through the season its best players settle it:
 * the Old-Timers against the Moderns, split at the middle year of the
 * league's own regulars. A league that is all of one era (a real season), or
 * mostly made-up players, splits by age: the Veterans against the Kids.
 *
 * The sides are named about a week ahead. Fans vote in the nine starters,
 * half on this season and half on the name (what he costs); the managers pick
 * the reserves and the pitchers on this season alone; every club sends at
 * least one. The game is played the night of the halfway day, in the parks of
 * people's clubs first, a new one every season. It is an exhibition: nothing
 * in it touches the standings, the stats or a tired arm.
 *
 * Everything comes from the save and its seed, so every device (and the
 * league clock) names the same sides and plays the same game.
 */
import { battingOrder, defRuns, fieldPositions, isHitter, isPitcher, type Card, type Pool, type Pos } from "@prime/draft";
import { simulateGame, type LeagueContext, type PlannedSwap, type TeamInput } from "@prime/engine";
import { ALL_STAR, nicknameOf } from "@prime/league";
import { benchEntry, cardIdOf, POS_CODE, toPlayer, type GameSummary, type SeasonClub } from "@prime/season";
import { analyze, cyScore } from "./analytics.js";
import { gameStar } from "./boxes.js";
import { whole } from "./format.js";
import type { StoredGame } from "./league.js";
import type { ClubSave, LeagueSave, NewsItem, StarGame, StarSlot, StarSpot } from "./model.js";
import { parkName, parkWords } from "./parks.js";
import { cardLabel } from "./rules.js";

export type StarSide = "old" | "new";
export const STAR_SIDES: Record<StarGame["by"], Record<StarSide, { name: string; abbr: string }>> = {
  year: { old: { name: "Old-Timers", abbr: "OLD" }, new: { name: "Moderns", abbr: "MOD" } },
  age: { old: { name: "Veterans", abbr: "VET" }, new: { name: "Kids", abbr: "KID" } },
};
/** Who is on which side, in words: "seasons through 1968", "29 and older". */
export const sideWords = (s: Pick<StarGame, "by" | "at">, side: StarSide) =>
  s.by === "year" ? (side === "old" ? `seasons through ${s.at}` : `seasons since ${s.at + 1}`) : side === "old" ? `${s.at} and older` : `${s.at - 1} and younger`;

/** The day the sides are named and the day the game is played (schedule days), or null in a league that has none. */
export function starDays(save: Pick<LeagueSave, "season" | "settings" | "clubs">): { named: number; game: number } | null {
  const st = save.season, s = save.settings;
  if (!st || s.social.allStar === false || save.clubs.length < ALL_STAR.clubs || s.season.games < ALL_STAR.games) return null;
  const days = [...new Set(st.schedule.map((x) => x.day))], k = Math.floor(days.length / 2) - 1;
  const ahead = Math.max(1, Math.min(6, Math.round(days.length / 30)));
  return k >= ahead ? { named: days[k - ahead]!, game: days[k]! } : null;
}

/** This season's All-Star Game, once its sides are named. */
export const starGame = (save: Pick<LeagueSave, "star" | "seasonNo">): StarGame | undefined => (save.star?.season === (save.seasonNo ?? 1) ? save.star : undefined);
/** It's on the Season page from the day the sides are named until a week of games after it's played. */
export function starFresh(save: LeagueSave): boolean {
  const s = starGame(save);
  return !!s && save.phase === "season" && (!s.g || new Set(save.season!.games.map((x) => x.day).filter((d) => d > s.g!.day)).size <= 7);
}
export const starKey = (save: Pick<LeagueSave, "id">) => `${save.id}:s:0`;
export const isStarKey = (key: string) => key.endsWith(":s:0");

/** The park the game is in: people's clubs take their turns first, then the rest. */
export function starHost(save: Pick<LeagueSave, "clubs" | "seasonNo">): ClubSave {
  const turn = [...save.clubs.filter((c) => c.human), ...save.clubs.filter((c) => !c.human)];
  return turn[((save.seasonNo ?? 1) - 1) % turn.length]!;
}

// --- Who is a star ------------------------------------------------------------

const FIELD: StarSlot[] = ["C", "SS", "2B", "3B", "CF", "1B", "LF", "RF"];
const PLACES: Partial<Record<StarSlot, string[]>> = { rC: ["C"], rMI: ["SS", "2B"], rCI: ["1B", "3B"], rOF: ["CF", "LF", "RF"] };
const RESERVE = new Set<StarSlot>(["rC", "rMI", "rCI", "rOF", "rUT"]);
const isArm = (s: StarSlot) => s === "SP" || s === "RP";
export const isStarter = (s: StarSlot) => !isArm(s) && !RESERVE.has(s);
/** Twenty-one a side, twenty-six in a league of twenty clubs or more: about one player in seven. */
const slots = (clubs: number): StarSlot[] => {
  const big = clubs >= 20, n = (k: number, s: StarSlot) => Array.from({ length: k }, () => s);
  return [...FIELD, "DH", "rC", "rMI", "rCI", ...n(2, "rOF"), ...(big ? n(3, "rUT") : []), ...n(big ? 6 : 5, "SP"), ...n(big ? 3 : 2, "RP")];
};

interface Man {
  /** His season key, "cardId@clubId". */
  id: string;
  club: string;
  card: Card;
  /** What he has done this season, in wins (a pitcher as Cy Young voters see him), and that with what his price says he'd have done by now. */
  war: number;
  fans: number;
  /** His wins above replacement, as the Stats page has them. */
  said: number;
  /** Where he plays for his club, and where he could. Pitchers: none. */
  pos: string;
  can: Pos[];
  pit?: "SP" | "RP";
  /** Share of a regular's playing time. */
  share: number;
}

/** Every player on a club today who is fit on `day`, with the season he's having. */
function contenders(save: LeagueSave, pool: Pool, clubs: SeasonClub[], day: number): Man[] {
  const st = save.season!, a = analyze(save, st, pool);
  const bats = new Map(a.bat.map((b) => [b.id, b])), arms = new Map(a.pit.map((p) => [p.id, p]));
  const here = new Map(clubs.flatMap((c) => c.roster.map((k) => [k.id, { card: k, club: c.id }] as const)));
  // What a traded man did for his old club comes along with him.
  const copies = new Map<string, number>(), before = new Map<string, [war: number, said: number]>();
  for (const id of here.keys()) copies.set(cardIdOf(id), (copies.get(cardIdOf(id)) ?? 0) + 1);
  const left = (id: string, war: number, said: number) => { if (!here.has(id)) { const x = before.get(cardIdOf(id)) ?? [0, 0]; before.set(cardIdOf(id), [x[0] + war, x[1] + said]); } };
  for (const b of a.bat) if (b.pos !== "P") left(b.id, b.war, b.war);
  for (const p of a.pit) left(p.id, cyScore(p), p.war);

  const out: Man[] = [];
  for (const [id, { card, club }] of here) {
    if ((st.injured?.[id]?.until ?? -1) > day) continue;
    const b = isHitter(card) ? bats.get(id) : undefined, p = isPitcher(card) ? arms.get(id) : undefined, known = cardIdOf(id);
    const bw = b?.war ?? 0, pw = p ? cyScore(p) : 0, pitches = isPitcher(card) && (!isHitter(card) || pw > bw);
    const extra = (before.get(known) ?? [0, 0]).map((x) => x / (copies.get(known) ?? 1)) as [number, number];
    const role = p?.role ?? ((card.pit?.startOuts ?? 0) > 0 ? "SP" : "RP");
    const share = pitches ? (p?.t.outs ?? 0) / Math.max(1, a.lg.qOuts * (role === "SP" ? 1 : 0.35)) : (b?.t.PA ?? 0) / Math.max(1, a.lg.qPa);
    out.push({
      id, club, card, war: bw + pw + extra[0], said: bw + (p?.war ?? 0) + extra[1], fans: 0, share: Math.min(1, share), ...(pitches ? { pit: role } : {}),
      pos: pitches ? "" : b && b.pos !== "P" ? b.pos : card.pos, can: pitches ? [] : fieldPositions(card),
    });
  }
  // The name: what his salary stands for at the league's going rate, for as much as he has played.
  const pay = out.reduce((t, m) => t + m.card.salary, 0), wins = out.reduce((t, m) => t + Math.max(0, m.war), 0);
  for (const m of out) m.fans = m.war + (pay > 0 ? (m.card.salary * wins * m.share) / pay : 0);
  return out;
}

/** Can he fill this spot? First the men who play there for their clubs, then (`could`) the ones who have. */
function fits(m: Man, slot: StarSlot, could: boolean): boolean {
  if (isArm(slot)) return could ? !!m.pit : m.pit === slot;
  if (m.pit) return false;
  if (slot === "DH" || slot === "rUT") return true;
  return (PLACES[slot] ?? [slot]).some((p) => m.pos === p || (could && m.can.includes(p as Pos)));
}
const worth = (m: Man, slot: StarSlot) => (isStarter(slot) ? m.fans : m.war);

/** The best man left for a spot. Nobody is on a side twice, whoever's shirt he wears. */
function bestFor(men: Man[], slot: StarSlot, taken: Set<string>): Man | undefined {
  for (const could of [false, true]) {
    let top: Man | undefined;
    for (const m of men) if (!taken.has(cardIdOf(m.id)) && fits(m, slot, could) && (!top || worth(m, slot) > worth(top, slot))) top = m;
    if (top) return top;
  }
  return undefined;
}

interface Seat { slot: StarSlot; m?: Man; guest?: true }
function pickSide(men: Man[], want: StarSlot[]): Seat[] {
  const taken = new Set<string>();
  return want.map((slot) => {
    const m = bestFor(men, slot, taken);
    if (m) taken.add(cardIdOf(m.id));
    return { slot, ...(m ? { m } : {}) };
  });
}

/** Where to split the league: near the middle, moved a little where that leaves nobody to catch, or one side much the stronger. */
function split(men: Man[], want: StarSlot[]): { by: StarGame["by"]; at: number; older: (m: Man) => boolean } | null {
  const regulars = men.filter((m) => m.share >= 0.5);
  if (regulars.length < 20) return null;
  const sorted = (xs: number[]) => xs.sort((a, b) => a - b), mid = (xs: number[], q = 0.5) => xs[Math.floor(q * (xs.length - 1))]!;
  const years = sorted(regulars.map((m) => m.card.year)), ages = sorted(regulars.map((m) => m.card.age).filter((x): x is number => !!x));
  const madeUp = regulars.filter((m) => m.card.dyn?.gen).length / regulars.length;
  const eras = mid(years, 0.9) - mid(years, 0.1) >= 25 && madeUp < 0.25, age = (m: Man) => m.card.age || mid(ages) || 28;
  for (const by of eras ? (["year", "age"] as const) : (["age"] as const)) {
    let best: { at: number; cost: number } | undefined;
    for (const at of new Set(by === "year" ? years : ages)) {
      const older = (m: Man) => (by === "year" ? m.card.year <= at : age(m) >= at);
      const share = regulars.filter(older).length / regulars.length;
      if (share < 0.25 || share > 0.75) continue;
      const [a, b] = [men.filter(older), men.filter((m) => !older(m))].map((x) => pickSide(x, want)) as [Seat[], Seat[]];
      const holes = [...a, ...b].filter((x) => !x.m).length, pay = (x: Seat[]) => x.reduce((t, y) => t + (y.m?.card.salary ?? 0), 0);
      // Within a tenth of the middle the fairest fight wins; past that the line stops making sense (nobody calls 1934 modern).
      const off = Math.abs(share - 0.5), cost = off + 10 * Math.max(0, off - 0.1) + 0.15 * holes + (2.5 * Math.abs(pay(a) - pay(b))) / Math.max(1, pay(a) + pay(b));
      if (!best || cost < best.cost) best = { at, cost };
    }
    if (best) { const { at } = best; return { by, at, older: (m) => (by === "year" ? m.card.year <= at : age(m) >= at) }; }
  }
  return null;
}

/** Name the two sides from the season so far, for a game on `day`. Null when the league can't field them. */
export function nameSides(save: LeagueSave, pool: Pool, clubs: SeasonClub[], day: number): StarGame | null {
  const men = contenders(save, pool, clubs, day), want = slots(save.clubs.length), cut = split(men, want);
  if (!cut) return null;
  const at = (m: Man): StarSide => (cut.older(m) ? "old" : "new");
  const sides = { old: pickSide(men.filter((m) => at(m) === "old"), want), new: pickSide(men.filter((m) => at(m) === "new"), want) };
  const all = () => [...sides.old, ...sides.new], taken = () => new Set(all().flatMap((x) => (x.m ? [cardIdOf(x.m.id)] : [])));

  // Every club sends at least one: he takes the reserve's or pitcher's spot that gives up the least, from a club with two or more.
  for (const c of save.clubs) {
    const sent = (id: string) => all().filter((x) => x.m?.club === id).length;
    if (sent(c.id)) continue;
    const has = taken();
    let swap: { spot: Seat; m: Man; cost: number } | undefined;
    for (const m of men) {
      if (m.club !== c.id || has.has(cardIdOf(m.id))) continue;
      for (const spot of sides[at(m)]) {
        if (!spot.m || isStarter(spot.slot) || !fits(m, spot.slot, true) || sent(spot.m.club) < 2) continue;
        const cost = spot.m.war - m.war;
        if (!swap || cost < swap.cost) swap = { spot, m, cost };
      }
    }
    if (swap) swap.spot.m = swap.m;
  }
  // A side with nobody for a spot borrows the other side's best man left.
  for (const x of all()) if (!x.m) { const m = bestFor(men, x.slot, taken()); if (m) { x.m = m; x.guest = true; } }
  if (all().some((x) => !x.m && isStarter(x.slot)) || [sides.old, sides.new].some((s) => !s.some((x) => x.m && isArm(x.slot)))) return null;
  // The nine in order of votes, then the rest as they were picked.
  const spots = (s: Seat[]): StarSpot[] => [...s.filter((x) => isStarter(x.slot)).sort((a, b) => (b.m?.fans ?? 0) - (a.m?.fans ?? 0)), ...s.filter((x) => !isStarter(x.slot))]
    .flatMap((x) => (x.m ? [{ id: x.m.id, slot: x.slot, ...(x.guest ? { guest: true as const } : {}) }] : []));
  // Somebody always has a case: the best seasons that weren't picked.
  const has = taken(), out = men.filter((m) => !has.has(cardIdOf(m.id))).sort((a, b) => b.said - a.said)
    .filter((m, i, all) => all.findIndex((y) => cardIdOf(y.id) === cardIdOf(m.id)) === i).slice(0, 4).map((m) => ({ id: m.id, war: Math.round(m.said * 10) / 10 }));
  return { season: save.seasonNo ?? 1, by: cut.by, at: cut.at, host: starHost(save).id, old: spots(sides.old), new: spots(sides.new), out };
}

/** One spot on the ballot: who leads it and the next two, each with how his case stands against the leader's (0 to 1). */
export interface VoteRow { slot: StarSlot; top: { id: string; share: number }[] }
/** The vote before the sides are named, as it would come out today for a game on `day`. */
export function theVote(save: LeagueSave, pool: Pool, clubs: SeasonClub[], day: number): (Pick<StarGame, "by" | "at"> & Record<StarSide, VoteRow[]>) | null {
  const men = contenders(save, pool, clubs, day), cut = split(men, slots(save.clubs.length));
  if (!cut) return null;
  const rows = (side: StarSide): VoteRow[] => {
    const own = men.filter((m) => cut.older(m) === (side === "old")).sort((a, b) => b.fans - a.fans), seats = pickSide(own, [...FIELD, "DH"]);
    const has = new Set(seats.flatMap((x) => (x.m ? [cardIdOf(x.m.id)] : [])));
    return seats.flatMap(({ slot, m }) => (m ? [{ slot, top: [m, ...own.filter((x) => !has.has(cardIdOf(x.id)) && fits(x, slot, false)).slice(0, 2)].map((x) => ({ id: x.id, share: x === m ? 1 : Math.max(0, Math.min(1, x.fans / Math.max(0.01, m.fans))) })) }] : []));
  };
  return { by: cut.by, at: cut.at, old: rows("old"), new: rows("new") };
}

// --- The game -----------------------------------------------------------------

/** The Moderns bat last in odd seasons, the Old-Timers in even ones. */
export const homeSide = (s: Pick<StarGame, "season">): StarSide => (s.season % 2 ? "new" : "old");

/** Both sides as they are on the day: a traded man wears his new club's shirt, and the best man left takes a hurt one's place. */
function onTheDay(star: StarGame, men: Man[]): { star: StarGame; seat: Record<StarSide, (StarSpot & { m: Man })[]>; late: [string, string][] } | null {
  const byId = new Map(men.map((m) => [m.id, m])), taken = new Set([...star.old, ...star.new].map((x) => cardIdOf(x.id)));
  const ages = men.map((m) => m.card.age).filter((x): x is number => !!x).sort((a, b) => a - b), mid = ages[Math.floor(ages.length / 2)] ?? 28;
  const older = (m: Man) => (star.by === "year" ? m.card.year <= star.at : (m.card.age || mid) >= star.at);
  const late: [string, string][] = [];
  const seat = (side: StarSide) => star[side].flatMap((x) => {
    const m = byId.get(x.id) ?? men.find((y) => cardIdOf(y.id) === cardIdOf(x.id));
    if (m) return [{ ...x, id: m.id, m }];
    const own = bestFor(men.filter((y) => older(y) === (side === "old")), x.slot, taken), sub = own ?? bestFor(men, x.slot, taken);
    if (!sub) return [];
    taken.add(cardIdOf(sub.id));
    late.push([x.id, sub.id]);
    return [{ slot: x.slot, id: sub.id, ...(own ? {} : { guest: true as const }), m: sub }];
  });
  const s = { old: seat("old"), new: seat("new") };
  const ready = (x: (StarSpot & { m: Man })[]) => x.filter((y) => isStarter(y.slot)).length === FIELD.length + 1 && x.some((y) => isArm(y.slot));
  if (!ready(s.old) || !ready(s.new)) return null;
  const spots = (x: (StarSpot & { m: Man })[]): StarSpot[] => x.map(({ m: _m, ...rest }) => rest);
  return { star: { ...star, old: spots(s.old), new: spots(s.new) }, seat: s, late };
}

/** Which starter each reserve goes in for, by spot: his own first, and everyone gets one while there are spots they can play. */
function reliefOf(subs: (StarSpot & { m: Man })[]): Map<string, StarSpot & { m: Man }> {
  const by = new Map<string, StarSpot & { m: Man }>();
  const plays = (x: StarSpot & { m: Man }) => [x.m.pos, ...FIELD, "DH"].filter((p, i, all) => all.indexOf(p) === i && (p === "DH" || x.m.can.includes(p as Pos)));
  const seat = (x: StarSpot & { m: Man }, tried: Set<string>): boolean => plays(x).some((p) => {
    if (tried.has(p)) return false;
    tried.add(p);
    const had = by.get(p);
    if (had && !seat(had, tried)) return false;
    by.set(p, x);
    return true;
  });
  for (const x of subs) seat(x, new Set());
  return by;
}

/** A side as the engine plays it: two innings or so for the starter and one each for the others, and the reserves come in from the fifth on. */
function sideTeam(side: StarSide, spots: (StarSpot & { m: Man })[], seed: string): TeamInput {
  const nine = spots.filter((x) => isStarter(x.slot)), subs = spots.filter((x) => RESERVE.has(x.slot)), arms = spots.filter((x) => isArm(x.slot));
  const order = battingOrder({ hitters: nine.map((x) => x.m.card), style: side === "old" ? "classic" : "modern", wildness: 0, seed });
  const spotOf = new Map(nine.map((x) => [x.m.card.id, x.slot]));
  // Where two reserves play only the same spot, the second follows the first in the eighth.
  const swaps: PlannedSwap[] = [], now = new Map<string, string>(nine.map((x) => [x.slot, x.id]));
  for (let left = subs, late = false; left.length && !(late && left.length === subs.length); late = true) {
    const by = reliefOf(left);
    if (!by.size) break;
    for (const [p, x] of by) { swaps.push({ inning: late ? 8 : 5 + (subs.indexOf(x) % 3), out: now.get(p)!, in: x.id }); now.set(p, x.id); }
    left = left.filter((x) => ![...by.values()].includes(x));
  }
  const rp = arms.find((x) => x.slot === "RP");
  return {
    id: side,
    lineup: order.map(({ card }) => { const p = spotOf.get(card.id)!; return { player: toPlayer(card), pos: POS_CODE[p]!, def: p === "DH" ? 0 : defRuns(card, p as Pos) ?? -10 }; }),
    startingPitcher: toPlayer(arms[0]!.m.card, 6),
    bullpen: arms.slice(1).map((x, i) => {
      const p = toPlayer(x.m.card);
      return { player: { ...p, pit: p.pit && { ...p.pit, reliefOuts: 3 } }, role: x === rp ? "CL" as const : x.slot === "RP" ? "SU" as const : "MR" as const, weight: arms.length - i };
    }),
    bench: subs.map((x) => benchEntry(x.m.card)),
    swaps,
    // Nobody came to see a bunt or an intentional walk. The reserves' turns are set already.
    manager: { bunt: 0, ibb: 0, matchups: 0, defSubs: 0, pinchHit: 0, pinchRun: 0, closerMode: "save", keepBackupC: false },
  };
}

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const whoIs = (pool: Pool) => (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? cardLabel(c) : "a player"; };
const clubOf = (id: string) => id.slice(id.indexOf("@") + 1);
/** Where it's played, after "at": "Petco Park, home of the Streetcars", "the Astrodome, home of the Astros". */
export function starPark(save: Pick<LeagueSave, "clubs">, s: Pick<StarGame, "host">): string {
  const c = save.clubs.find((x) => x.id === s.host) ?? save.clubs[0]!, home = `the home of the ${nicknameOf(c.name)}`;
  return c.park.kind === "neutral" && !c.park.name ? home : `${parkWords(parkName(c.park))}, ${home.slice(4)}`;
}

/** "Old-Timers 5, Moderns 3, in 11 innings": the winner first. */
export function starScore(s: StarGame, g: Pick<GameSummary, "home" | "homeRuns" | "awayRuns" | "away" | "innings">): string {
  const homeWon = g.homeRuns > g.awayRuns, [w, l] = (homeWon ? [g.home, g.away] : [g.away, g.home]) as [StarSide, StarSide], name = STAR_SIDES[s.by];
  return `${name[w].name} ${Math.max(g.homeRuns, g.awayRuns)}, ${name[l].name} ${Math.min(g.homeRuns, g.awayRuns)}${g.innings > 9 ? `, in ${g.innings} innings` : ""}`;
}

export interface StarDay { star: StarGame; news: NewsItem[]; game?: StoredGame }

/**
 * What the All-Star Game adds to a day just played: the sides, on the day
 * they're named, and the game, on the night it's played. `save` has the day in it.
 */
export function starDay(save: LeagueSave, day: number, pool: Pool, clubs: SeasonClub[], ctx: LeagueContext): StarDay | null {
  const when = starDays(save);
  if (!when || day < when.named || day > when.game || starGame(save)?.g) return null;
  const news: NewsItem[] = [], name = whoIs(pool);
  const nick = (id: string) => nicknameOf(save.clubs.find((c) => c.id === id)?.name ?? "");
  let star: StarGame | undefined = starGame(save);
  if (!star) {
    const named = nameSides(save, pool, clubs, when.game);
    if (!named) return null;
    star = named;
    if (day < when.game) {
      const n = STAR_SIDES[star.by];
      news.push({ day, kind: "league", clubs: [], text: `The All-Star teams are in: the ${n.old.name} play the ${n.new.name} the night of day ${when.game + 1}, at ${starPark(save, star)}.` });
      for (const c of save.clubs.filter((x) => x.human)) {
        const mine = [...star.old, ...star.new].filter((x) => clubOf(x.id) === c.id);
        if (mine.length) news.push({ day, kind: "league", clubs: [c.id], text: `Going to the All-Star Game for the ${nicknameOf(c.name)}: ${list(mine.map((x) => name(x.id)))}.` });
      }
    }
  }
  if (day < when.game) return { star, news };

  const now = onTheDay(star, contenders(save, pool, clubs, day));
  if (!now) return null;
  star = now.star;
  for (const [out, sub] of now.late) news.push({ day, kind: "league", clubs: [...new Set([clubOf(out), clubOf(sub)])], text: `${name(sub)} of the ${nick(clubOf(sub))} takes ${name(out)}'s place in the All-Star Game.` });
  const home = homeSide(star), away: StarSide = home === "new" ? "old" : "new";
  const st = save.season!, seed = `${save.seed}|star|${star.season}`;
  const sides = { old: sideTeam("old", now.seat.old, seed), new: sideTeam("new", now.seat.new, seed) };
  const r = simulateGame({
    away: sides[away], home: sides[home], park: clubs.find((c) => c.id === star!.host)?.park ?? null, context: st.calib ? { ...ctx, calib: st.calib } : ctx,
    rules: { dh: true, extraInningsRunner: false, threeBatterMin: false }, ...(st.settings.platoon ? {} : { config: { platoon: [0, 0, 0, 0, 0, 0, 0, 0] } }),
    seed, recordPlayByPlay: true, recordSplits: true,
  });
  const g: GameSummary = {
    day, away, home, awayRuns: r.away.runs, homeRuns: r.home.runs, innings: r.innings, wp: r.winningPitcher, lp: r.losingPitcher, sv: r.savePitcher, seed,
    sp: [sides[away].startingPitcher.id, sides[home].startingPitcher.id], ls: [r.away.lineScore.filter(Number.isFinite), r.home.lineScore.filter(Number.isFinite)],
  };
  const box = { away: r.away, home: r.home, innings: r.innings, winner: r.winner, winningPitcher: r.winningPitcher, losingPitcher: r.losingPitcher, savePitcher: r.savePitcher };
  const best = gameStar(box, 0.6);
  star = { ...star, g, ...(best ? { mvp: best } : {}) };
  news.push({ day, kind: "league", clubs: best ? [clubOf(best.id)] : [], text: `The All-Star Game: ${starScore(star, g)}.${best ? ` ${name(best.id)} of the ${nick(clubOf(best.id))} is the MVP: ${best.line}.` : ""}` });
  return { star, news, game: { key: starKey(save), summary: g, box, pbp: r.pbp } };
}

// --- On screen ----------------------------------------------------------------

/** The two sides as clubs, for the pages that look a club up by its id: their own colors and badge, in the host's park and town. */
export function starClubs(save: LeagueSave, star: StarGame): ClubSave[] {
  const host = save.clubs.find((c) => c.id === star.host) ?? save.clubs[0]!;
  return (["old", "new"] as const).map((id) => {
    const { name, abbr } = STAR_SIDES[star.by][id], bg = id === "old" ? "#7A2E3A" : "#1F4E8C";
    return {
      id, name, abbr, human: false, manager: "", style: "balanced", color: id === "old" ? 11 : 2, park: host.park, ...(host.home ? { home: host.home } : {}), slots: {}, orderStyle: "modern",
      tactics: { hook: 1, steal: 1, bunt: 0 }, logo: { shape: "circle", bg, fg: "#F3EEE2", accent: "#F2B53A", text: abbr, font: "block", icon: "star" },
    };
  });
}
/** The league with the two sides among its clubs, for the box score and the live game. */
export const withStars = (save: LeagueSave): LeagueSave => { const s = starGame(save); return s ? { ...save, clubs: [...save.clubs, ...starClubs(save, s)] } : save; };
/** Which side a player's line belongs to, where a box only has his season key. */
export function starSideOf(save: LeagueSave): (id: string) => StarSide | undefined {
  const s = starGame(save), old = new Set(s?.old.map((x) => x.id)), nu = new Set(s?.new.map((x) => x.id));
  return (id) => (old.has(id) ? "old" : nu.has(id) ? "new" : undefined);
}

/** A player's season so far, with what he did for the club that traded him. */
export interface SoFar { ab: number; h: number; hr: number; rbi: number; w: number; l: number; sv: number; outs: number; er: number; so: number; war: number }
export function soFar(save: LeagueSave, pool: Pool): (id: string) => SoFar {
  const a = analyze(save, save.season!, pool), here = new Set(save.clubs.flatMap((c) => [...Object.values(c.slots), ...(c.farm ?? [])].map((k) => `${k}@${c.id}`)));
  return (id) => {
    const his = (x: { id: string }) => x.id === id || (cardIdOf(x.id) === cardIdOf(id) && !here.has(x.id));
    const b = a.bat.filter(his), p = a.pit.filter(his), sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
    return {
      ab: sum(b, (x) => x.t.AB), h: sum(b, (x) => x.t.H), hr: sum(b, (x) => x.t.HR), rbi: sum(b, (x) => x.t.RBI),
      w: sum(p, (x) => x.t.W), l: sum(p, (x) => x.t.L), sv: sum(p, (x) => x.t.SV), outs: sum(p, (x) => x.t.outs), er: sum(p, (x) => x.t.ER), so: sum(p, (x) => x.t.SO),
      war: sum(b, (x) => x.war) + sum(p, (x) => x.war),
    };
  };
}

/** How many All-Star Games a player has been named to with a club, this season's included. */
export function timesNamed(save: LeagueSave, card: Pick<Card, "person">, who: string): number {
  const s = starGame(save), club = clubOf(who), now = !!s && [...s.old, ...s.new].some((x) => x.id === who);
  return (save.history ?? []).filter((r) => r.players?.some((p) => p.star && p.person === card.person && p.club === club)).length + (now ? 1 : 0);
}

/** What the archive keeps of it (D-186). */
export interface StarLine {
  by: StarGame["by"]; at: number; old: number; new: number; innings: number;
  /** Where it was: the park, and the club whose park it is. */
  park: string; host: string;
  mvp?: { who: string; club: string; line: string };
  /** Everyone named, each as [player, club id]. */
  men: [string, string][];
}
export function starLine(save: LeagueSave, pool: Pool): StarLine | undefined {
  const s = starGame(save), g = s?.g;
  if (!s || !g) return undefined;
  const who = whoIs(pool);
  return {
    by: s.by, at: s.at, old: g.home === "old" ? g.homeRuns : g.awayRuns, new: g.home === "new" ? g.homeRuns : g.awayRuns, innings: g.innings,
    park: parkName(save.clubs.find((c) => c.id === s.host)!.park), host: s.host,
    ...(s.mvp ? { mvp: { who: who(s.mvp.id), club: clubOf(s.mvp.id), line: s.mvp.line } } : {}),
    men: [...s.old, ...s.new].map((x) => [who(x.id), clubOf(x.id)]),
  };
}
/** The same score from the archive: "Old-Timers 5, Moderns 3". */
export function lineScore(x: StarLine): string {
  const n = STAR_SIDES[x.by], [w, l]: [StarSide, StarSide] = x.old > x.new ? ["old", "new"] : ["new", "old"];
  return whole(`${n[w].name} ${x[w]}, ${n[l].name} ${x[l]}${x.innings > 9 ? `, in ${x.innings} innings` : ""}`);
}
/** Games won by each side over the seasons split the same way, this season's included: the argument, settled so far. */
export function allTime(save: LeagueSave, by: StarGame["by"]): { old: number; new: number } {
  const s = starGame(save), past = save.history ?? [];
  const now = s?.g && s.by === by && !past.some((r) => r.n === s.season) ? [{ old: s.g.home === "old" ? s.g.homeRuns : s.g.awayRuns, new: s.g.home === "new" ? s.g.homeRuns : s.g.awayRuns }] : [];
  const all = [...past.flatMap((r) => (r.star?.by === by ? [r.star] : [])), ...now];
  return { old: all.filter((x) => x.old > x.new).length, new: all.filter((x) => x.new > x.old).length };
}
/** "The Moderns lead the series 3-2." Nothing until there has been a second game. */
export function seriesWords(save: LeagueSave, by: StarGame["by"]): string {
  const x = allTime(save, by), n = STAR_SIDES[by];
  if (x.old + x.new < 2) return "";
  return x.old === x.new ? `The series is tied at ${x.old}.` : `The ${x.old > x.new ? n.old.name : n.new.name} lead the series ${Math.max(x.old, x.new)}-${Math.min(x.old, x.new)}.`;
}

/** The front page while it's news: from the day the sides are named to two days after the game. */
export function starStory(save: LeagueSave, pool: Pool, day: number): { head: string; deck: string; clubs: string[]; day: number } | null {
  const s = starGame(save), when = starDays(save), name = whoIs(pool);
  if (!s || !when || save.phase !== "season" || day > when.game + 2) return null;
  const n = STAR_SIDES[s.by], club = (id: string) => nicknameOf(save.clubs.find((c) => c.id === clubOf(id))?.name ?? "");
  if (!s.g) return {
    head: "The All-Star teams are in", clubs: [], day: when.named,
    deck: `${name(s.old[0]!.id)} got the most votes of the ${n.old.name} (${sideWords(s, "old")}), ${name(s.new[0]!.id)} of the ${n.new.name}. They play the night of day ${when.game + 1}, at ${starPark(save, s)}.`,
  };
  const series = seriesWords(save, s.by);
  return {
    head: starScore(s, s.g), clubs: s.mvp ? [clubOf(s.mvp.id)] : [], day: s.g.day,
    deck: `The All-Star Game, at ${starPark(save, s)}.${s.mvp ? ` ${name(s.mvp.id)} of the ${club(s.mvp.id)} is the MVP: ${s.mvp.line}.` : ""}${series ? ` ${series}` : ""}`,
  };
}
