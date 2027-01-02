/**
 * The radio (D-210). Every club has a voice: somebody made up, with a name, a
 * way of talking, a hardware store that pays for the broadcast and a home run
 * call of its own. A watched game is called by your own club's voice, or the
 * home club's when neither is yours.
 *
 * A call says what the field shows (both read game/flight.ts), then what it
 * means: the score, the outs, a third hit, a tenth strikeout, a pitcher nobody
 * has touched. It knows only what has happened so far, so it never gives a
 * game away. All of it comes from the game and the voice: the same replay
 * sounds the same every time, and nothing is stored but what a club's manager
 * writes in the club builder. The words are in game/boothwords.ts.
 */
import { leagueFamily, makeName, type Card } from "@prime/draft";
import { Rng, type PbpEvent } from "@prime/engine";
import { nicknameOf } from "@prime/league";
import { SECTOR_ANGLE, SECTORS, windWords, type ParkSpec } from "@prime/parks";
import { ASIDES, MANNERS, mannerOf, OUTS, PLAYS, RUNS, SHOT, SPONSOR, TRADES, WALKOFF, type Aside, type Manner, type When } from "./boothwords.js";
import { fenceOf, planPlay, type Flight } from "./flight.js";
import { inWords, nth, surname } from "./format.js";
import type { ClubSave, LeagueSave } from "./model.js";
import { parkWords } from "./parks.js";
import { basesBefore, glovesAt, isPA, matchup, movesOn } from "./runners.js";

// ---- the voices ----------------------------------------------------------

export interface Voice { name: string; manner: Manner; call: string; sponsor: string; slogan: string }
/** How long a club's own home run call can be. */
export const CALL_MAX = 44;

/** Real announcers the name maker could land on by chance. */
const REAL = ["bob neal", "chris wheeler", "dave sims", "don wells", "gary thorne", "jack buck", "jim britt", "jim day", "jim gordon", "joe buck", "john gordon", "pat hughes", "paul carey", "ray lane", "ray scott", "ross porter"];
const players = new WeakMap<Card[], Set<string>>();
/** Names no made-up voice may have: every player's in the data, and those of real announcers. */
function taken(cards: Card[]): Set<string> {
  let s = players.get(cards);
  if (!s) players.set(cards, (s = new Set([...REAL, ...cards.map((c) => c.name.toLowerCase())])));
  return s;
}
const hash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };

/** A club's voice on the radio. `cards`: every real season in the data, so nobody on the air has a player's name. */
export function voiceOf(save: Pick<LeagueSave, "seed" | "clubs">, club: Pick<ClubSave, "id" | "identity" | "real">, cards: Card[]): Voice {
  const seed = save.seed.split("#")[0]!, own = club.identity?.radio;
  // A real club keeps its voice from game to game and league to league.
  const key = club.real ? `${club.real.year}${club.real.id}` : `${seed}:${club.id}`;
  const rng = new Rng(`radio:${key}`), name = makeName(rng, taken(cards), new Set());
  const shop = surname(makeName(rng, new Set(), new Set())), [trade, slogan] = TRADES[Math.floor(rng.next() * TRADES.length)]!;
  // Six clubs in a row have six ways of talking.
  const i = save.clubs.findIndex((c) => c.id === club.id), turn = club.real ? hash(key) : hash(seed) + Math.max(0, i);
  const m = mannerOf(own?.manner) ?? MANNERS[turn % MANNERS.length]!;
  const call = own?.call?.trim();
  return { name: own?.name?.trim() || name, manner: m.id, call: call ? (/[.!?…"']$/.test(call) ? call : `${call}!`) : m.calls[Math.floor(rng.next() * m.calls.length)]!, sponsor: `${shop} ${trade}`, slogan };
}

/** Whether a game is played under the lights: two in three are, where there were any. */
export function underLights(key: string, home: Pick<ClubSave, "real" | "park">, always = false): boolean {
  const y = home.real?.year;
  if (y && y < (leagueFamily(home.real!.lg) === "negro" ? 1930 : 1935)) return false;
  if (y && y < 1988 && home.park.kind === "real" && home.park.key.startsWith("CHI11")) return false;
  return always || [...key].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 3 !== 0;
}

// ---- what everybody has done today ---------------------------------------

export interface BatDay { pa: number; ab: number; h: number; d2: number; d3: number; hr: number; bb: number; k: number; rbi: number; sb: number }
export interface PitDay { bf: number; outs: number; h: number; r: number; bb: number; hbp: number; k: number; /** Batters set down in a row. */ row: number }
const HITS: Record<string, "h" | "d2" | "d3" | "hr"> = { "1B": "h", "1B:BUNT": "h", "2B": "d2", "3B": "d3", HR: "hr" };
const same = (a: PbpEvent, b: PbpEvent | undefined) => !!b && a.inning === b.inning && a.top === b.top;
const TWO = new Set(["DP", "LDP"]), NONE = new Set(["1B", "1B:BUNT", "2B", "3B", "HR", "BB", "IBB", "HBP", "ROE"]);

/** Outs made on each event. The log says how many there were before it, so this looks ahead; a winning run in the last of the ninth ends it with fewer than three. */
export function outsMade(pbp: PbpEvent[]): number[] {
  /** The home club's lead. */
  let up = 0;
  return pbp.map((e, i) => {
    const before = up;
    up += e.top ? -e.runs : e.runs;
    const next = pbp[i + 1];
    if (same(e, next)) return next!.outsBefore - e.outsBefore;
    if (!next && !e.top && e.runs && before <= 0 && up > 0) return e.event === "K" || e.event.startsWith("OUT") || /^(SF|SH|FC)/.test(e.event) ? 1 : TWO.has(e.event) ? 2 : 0;
    return e.event.startsWith("SUB") ? 0 : 3 - e.outsBefore;
  });
}

/** The day so far of everybody who has batted or pitched. */
export class Day {
  bat = new Map<string, BatDay>();
  pit = new Map<string, PitDay>();
  /** Who put each man on base this half inning: a run is charged to him, whoever is pitching when it scores. */
  private put = new Map<string, string>();
  /** In extra innings a runner can start on second: his run goes to whoever was pitching when the half began. */
  private half = "";
  private placed: string | undefined;
  batter(id: string): BatDay { let d = this.bat.get(id); if (!d) this.bat.set(id, (d = { pa: 0, ab: 0, h: 0, d2: 0, d3: 0, hr: 0, bb: 0, k: 0, rbi: 0, sb: 0 })); return d; }
  pitcher(id: string): PitDay { let d = this.pit.get(id); if (!d) this.pit.set(id, (d = { bf: 0, outs: 0, h: 0, r: 0, bb: 0, hbp: 0, k: 0, row: 0 })); return d; }
  add(e: PbpEvent, outs: number): void {
    const half = `${e.inning}${e.top}`;
    if (half !== this.half) { this.half = half; this.put.clear(); this.placed = undefined; }
    if (!this.put.size && e.basesBefore) this.placed ??= e.event === "SUB:P" ? e.for : e.pitcher;
    if (e.event === "SUB:PR" && e.for) { const p = this.put.get(e.for); if (p) this.put.set(e.batter, p); }
    if (e.event.startsWith("SUB")) return;
    const p = this.pitcher(e.pitcher);
    p.outs += outs;
    if (e.event.startsWith("SB")) this.batter(e.batter).sb++;
    for (const id of e.scored ?? []) if (id !== e.batter) { this.pitcher(this.put.get(id) ?? this.placed ?? e.pitcher).r++; this.put.delete(id); }
    if (!isPA(e)) return;
    const b = this.batter(e.batter), hit = HITS[e.event];
    b.pa++; p.bf++;
    if (hit) { b.h++; p.h++; if (hit !== "h") b[hit]++; }
    if (e.event === "BB" || e.event === "IBB") { b.bb++; p.bb++; } else if (e.event === "HBP") p.hbp++;
    else if (!["SH", "SF"].includes(e.event)) b.ab++;
    if (e.event === "K") { b.k++; p.k++; }
    if (!["DP", "ROE", "SH", "1B:BUNT"].includes(e.event)) b.rbi += e.runs;
    if (e.scored?.includes(e.batter)) p.r++; else this.put.set(e.batter, e.pitcher);
    p.row = NONE.has(e.event) || e.event.startsWith("FC") ? 0 : p.row + 1;
  }
}
/** Everybody's day once the first `upto` events are played. */
export function dayOf(pbp: PbpEvent[], upto: number, outs = outsMade(pbp)): Day {
  const d = new Day();
  for (let i = 0; i < Math.min(upto, pbp.length); i++) d.add(pbp[i]!, outs[i]!);
  return d;
}
/** "2-for-3, HR, BB". */
export function batLine(d: BatDay | undefined): string {
  if (!d?.pa) return "First time up";
  const n = (k: number, w: string) => (k ? [k > 1 ? `${k} ${w}` : w] : []);
  return [d.ab ? `${d.h}-for-${d.ab}` : "No at-bats", ...n(d.hr, "HR"), ...n(d.d3, "3B"), ...n(d.d2, "2B"), ...n(d.bb, "BB"), ...n(d.sb, "SB"), ...(d.rbi > 1 ? [`${d.rbi} RBI`] : [])].join(", ");
}
/** "5.2 IP, 4 H, 2 R, 6 K". */
export const pitLine = (d: PitDay | undefined) => (d?.bf || d?.outs ? `${Math.floor(d.outs / 3)}.${d.outs % 3} IP, ${d.h} H, ${d.r} R, ${d.k} K` : "First batter");

// ---- the call --------------------------------------------------------------

export interface Call {
  /** Said as the ball leaves the bat (nothing on a pitch, a steal's lead is the runner going), and once it's down. */
  lead: string;
  rest: string;
  /** 1: worth a moment. 2: everybody stands up. */
  big: 0 | 1 | 2;
  flight: Flight;
}
export interface Show { open: string; calls: Call[]; close: string }
export interface BoothSide { /** The club's nickname, as a sentence has it. */ name: string; /** Where everybody started in the field. */ gloves: Record<string, string> }
export interface Broadcast {
  /** The game's key: the field draws from it too. */
  key: string;
  pbp: PbpEvent[];
  voice: Voice;
  away: BoothSide;
  home: BoothSide;
  /** The side the voice works for, if it's in the game. */
  own?: "away" | "home";
  night: boolean;
  spec: ParkSpec;
  /** The park's walls and what's around it are somebody's design, not a sketch. */
  built: boolean;
  park: string;
  /** Degrees and wind where they're known, and how many came. */
  temp?: number;
  wind?: { mph: number; toward: number };
  crowd?: number;
  /** A player's card. */
  card: (id: string) => Card | undefined;
  /** For a sample of the voice: its own way of saying everything it has one for. */
  vivid?: boolean;
}

/** What can be left unsaid is, once a call is this long: three lines on a phone. */
export const CALL_LONG = 140;
const TO: Record<string, string> = { P: "back to the mound", "1B": "to first", "2B": "to second", SS: "to short", "3B": "to third", LF: "to left", CF: "to center", RF: "to right" };
const IN = ["", "on the mound", "behind the plate", "at first", "at second", "at third", "at short", "in left", "in center", "in right"];
const SPOTS = ["", "P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
const BASE = ["home", "first", "second", "third", "home"];
const DIR = (d: number) => (d <= -38 ? "down the left-field line" : d < -20 ? "to left" : d < -9 ? "to left-center" : d <= 9 ? "to center" : d <= 20 ? "to right-center" : d < 38 ? "to right" : "down the right-field line");
const DEEP = (d: number) => (d < -20 ? "left" : d < -9 ? "left-center" : d <= 9 ? "center" : d <= 20 ? "right-center" : "right");
const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const ord = (n: number) => ORD[n] ?? nth(n);
const count = (n: number) => (n === 0 ? "none" : n < 10 ? inWords(n) : ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"][n - 10] ?? String(n));
const poss = (s: string) => (/s$/i.test(s) ? `${s}'` : `${s}'s`);
const cap = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
const list = (x: string[]) => (x.length < 2 ? x[0] ?? "" : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
/** Where a ball that leaves a park of somebody's own ends up. */
const BEYOND: Record<string, string> = { town: "headed for Main Street", downtown: "on its way downtown", waterfront: "headed for the water", farm: "into the next field over", desert: "out into the sand", woods: "off into the pines", mountains: "headed for the hills" };

/** Deals lines so none comes back until the others have been heard. */
class Deck {
  private left = new Map<string, string[]>();
  private last = new Map<string, string>();
  constructor(private rng: Rng) {}
  deal(key: string, lines: string[]): string {
    let l = this.left.get(key);
    if (!l?.length) {
      l = [...lines];
      for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(this.rng.next() * (i + 1)); [l[i], l[j]] = [l[j]!, l[i]!]; }
      if (l.length > 1 && l.at(-1) === this.last.get(key)) l.unshift(l.pop()!);
      this.left.set(key, l);
    }
    const s = l.pop() ?? "";
    this.last.set(key, s);
    return s;
  }
  chance(p: number) { return this.rng.next() < p; }
}
const fill = (t: string, f: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => f[k] ?? "").replace(/ {2,}/g, " ").trim();

/** The whole game, called. */
export function callGame(b: Broadcast): Show {
  const { pbp, voice, own } = b, says = mannerOf(voice.manner)!.lines;
  const deck = new Deck(new Rng(`${b.key}|${voice.name}|${voice.manner}`)), F = fenceOf(b.spec);
  const outs = outsMade(pbp), bases = basesBefore(pbp), day = new Day();
  const sides = { away: b.away, home: b.home };
  const tonight = b.night ? "tonight" : "today", when = b.night ? "night" : "day", roof = b.spec.roof === "dome";

  // What to call everybody: the surname, or the whole name where two men in the game share one.
  const sharing = new Map<string, Set<string>>();
  for (const id of new Set([...pbp.flatMap((e) => [e.batter, e.pitcher, e.for, ...(e.scored ?? [])]), ...Object.values(b.away.gloves), ...Object.values(b.home.gloves)])) {
    const c = id ? b.card(id) : undefined;
    if (c) { const s = surname(c.name); sharing.set(s, (sharing.get(s) ?? new Set()).add(c.name)); }
  }
  const who = (id: string | undefined) => { const c = id ? b.card(id) : undefined; return !c ? "the runner" : (sharing.get(surname(c.name))?.size ?? 0) > 1 ? c.name : surname(c.name); };

  const score = { away: 0, home: 0 }, hits = { away: 0, home: 0 }, lob = { away: 0, home: 0 };
  let inHalf = { runs: 0, hits: 0, batters: 0, on: 0 }, sponsored = 0;
  /** Each side's pitcher when he was last in the game: one hit for has gone before the next comes in. */
  const starter: Partial<Record<"away" | "home", string>> = {};
  const arms = { away: new Set<string>(), home: new Set<string>() };
  const said = new Set<string>();
  /** A voice's own way of saying a thing wears out: no line of it comes around a second time before the sixth, or a third time at all. */
  const worn = new Map<string, number>(), fresh = (kind: string, lines: string[], inning: number) => !!b.vivid || (worn.get(kind) ?? 0) < lines.length * (inning >= 6 ? 2 : 1) && deck.chance(0.45) && !!worn.set(kind, (worn.get(kind) ?? 0) + 1);
  const standing = () => (score.away === score.home ? (score.away ? `we're tied at ${score.away}` : "there's no score") : score.away > score.home ? `${b.away.name} ${score.away}, ${b.home.name} ${score.home}` : `${b.home.name} ${score.home}, ${b.away.name} ${score.away}`);

  const calls = pbp.map((e, i): Call => {
    const side = e.top ? "away" : "home", field = e.top ? "home" : "away", N = sides[side].name, O = sides[field].name;
    const next = pbp[i + 1], on = same(e, next), last = !next, made = outs[i]!, now = e.outsBefore + made, done3 = now >= 3 || last;
    const fly = planPlay(e, F, `${b.key}:${i + 1}`, b.card(e.batter)?.bats), deg = fly.deg ?? 0;
    const glove = glovesAt(sides[field].gloves, pbp, i, field), moves = movesOn(pbp, bases, i), runners = bases[i]!;
    const F_ = fly.who === "P" || !fly.who ? e.pitcher : glove[fly.who];
    // A man put out on the bases: the log says so only where it must be worked out.
    const lead = runners[1] ?? runners[0], scored = (e.scored ?? []).filter((id) => id !== e.batter);
    const out = (e.event === "FC" ? (runners.every(Boolean) ? runners[2] : runners[0]) : lead) ?? undefined;
    const was = { bat: score[side], fld: score[field] };
    score[side] += e.runs;
    const n = score[side], m = score[field];
    const big0 = HITS[e.event];
    if (big0) { hits[side]++; inHalf.hits++; }
    inHalf.runs += e.runs;
    const PA = isPA(e), before = day.pitcher(e.pitcher), clean = before.h === 0 && before.outs >= 15, row = before.row;
    if (PA) inHalf.batters++;
    if (NONE.has(e.event) || e.event.startsWith("FC")) inHalf.on++;
    arms[field].add(e.pitcher);
    starter[field] ??= e.event === "SUB:P" ? e.for : e.pitcher;
    const old = e.event === "SUB:P" ? day.pit.get(e.for ?? "") : undefined;
    day.add(e, made);
    const bd = PA ? day.batter(e.batter) : undefined, pd = day.pitcher(e.pitcher);

    const ups = (() => {
      const home = moves.filter((x) => !x.batter && x.to === 4), up = moves.filter((x) => !x.batter && !x.out && x.to > x.from && x.to < 4);
      if (home.length) return `${list(home.map((x) => who(x.id)))} ${home.length > 1 ? "score" : "scores"}${up.length ? ", and everybody moves up" : ""}!`;
      return up.length > 1 ? "Everybody moves up." : up.length ? `${who(up[0]!.id)} moves up to ${BASE[up[0]!.to]}.` : "";
    })();
    const sector = SECTORS.reduce((x, s) => (Math.abs(SECTOR_ANGLE[s] - deg) < Math.abs(SECTOR_ANGLE[x] - deg) ? s : x)), ft = b.spec.wall[sector], skin = b.spec.look?.wall;
    const wall = !b.built ? "wall" : skin === "ivy" ? "ivy" : skin === "brick" ? "bricks" : skin === "wood" ? "boards" : ft >= 20 ? "high wall" : "wall";
    const base = e.event === "FC:BUNT" ? (runners[1] ? "third" : "second") : e.event === "2B" ? (deg < 0 ? "third" : "first") : BASE[Number(e.event.slice(2, 3))] ?? "home";
    const pivot = fly.who === "2B" ? "SS" : fly.who === "1B" || fly.who === "P" ? "SS" : "2B";
    const f: Record<string, string> = {
      B: who(e.batter || matchup(pbp, i).batter), P: who(e.pitcher), Ps: poss(who(e.pitcher)), F: who(F_), Fs: poss(who(F_)), C: who(glove.C), Cs: poss(who(glove.C)),
      G: who(glove[pivot]), H: who(glove["1B"]), R: list(scored.map(who)), X: who(out), old: who(e.for), ups, base, bag: base, N, O, n: String(n), m: String(m), day: when,
      to: TO[fly.who ?? "P"] ?? "", in: e.event === "SUB:DEF" ? IN[e.pos ?? 0] || "on defense" : IN[SPOTS.indexOf(fly.who ?? "P")] ?? "",
      dir: DIR(deg), deep: DEEP(deg), line: deg < 0 ? "left" : "right", hole: Math.abs(deg) < 9 ? "up the middle" : deg < 0 ? "through the left side" : "through the right side",
      wall: `${wall} in ${DEEP(deg)}`, far: b.built && !roof && b.spec.look?.setting ? BEYOND[b.spec.look.setting]! : deg < -9 || deg > 9 ? `way up in the ${DEEP(deg)}-field seats` : "way up in the center-field bleachers",
      hn: count(hits[side]), wn: pd.bb === 1 ? "one" : count(pd.bb), num: cap(count(SPOTS.indexOf(fly.who ?? "P"))), numw: count(SPOTS.indexOf(fly.who ?? "P")), nd: String(SPOTS.indexOf(fly.who ?? "P")), nums: `${cap(count(SPOTS.indexOf(fly.who ?? "P")))}-${count(SPOTS.indexOf(pivot))}-three`,
      inn: ord(e.inning), kn: `${pd.k ? count(pd.k) : "no"} ${pd.k === 1 ? "strikeout" : "strikeouts"}`, kth: ord(pd.k),
    };

    // Which bank the play draws from.
    const bank = (() => {
      const ev = e.event;
      if (ev === "OUT:GB") return fly.who === "1B" || fly.who === "P" ? `${ev}:${fly.who}` : ev;
      if (ev === "OUT:FB") return (fly.deep ?? 0) > 0.93 ? `${ev}:wall` : (fly.deep ?? 0) > 0.86 ? `${ev}:deep` : (fly.deep ?? 1) < 0.72 ? `${ev}:short` : ev;
      if (ev === "OUT:LD") return ["LF", "CF", "RF"].includes(fly.who ?? "") ? ev : `${ev}:in`;
      if (ev === "1B") return fly.kind === "ground" ? "1B:ground" : ev;
      if (ev === "2B") return Math.abs(deg) >= 36 ? "2B:line" : /-/.test(DEEP(deg)) ? "2B:gap" : ev;
      if (ev === "HR") return (fly.past ?? 50) < 36 ? "HR:just" : (fly.past ?? 50) > 68 ? "HR:far" : ev;
      if (["BB", "IBB", "HBP", "SH"].includes(ev) && e.runs) return `${ev}:run`;
      if (ev === "FC") return runners.every(Boolean) ? "FC:home" : ev;
      if (ev === "DP") return fly.who === "1B" ? "DP:1B" : ev;
      if (ev === "SUB:P") return inHalf.batters ? ev : "SUB:P:new";
      return ev.startsWith("SB") ? "SB" : ev.startsWith("CS") ? "CS" : ev;
    })();
    let line = "";
    if (e.event === "K") {
      const mine = own === field ? says.got ?? says.k : own === side ? says.lost ?? says.k : says.k;
      // Counting strikeouts is worth it from the third.
      const kind = mine === says.k ? "k" : own === side ? "k:lost" : "k:got";
      line = mine.length && (voice.manner !== "scorekeeper" || pd.k > 2) && fresh(kind, mine, e.inning) ? deck.deal(kind, mine) : deck.deal("K", PLAYS.K!);
    } else {
      // Its own way of saying it, as often as not; a fly to the wall or a comebacker is told the plain way.
      const kind = bank.startsWith("2B") ? "2B" : bank === "HR:far" ? "HR" : bank, mine = (own === side ? says.ours : own === field ? says.theirs : undefined)?.[kind] ?? says.plays?.[kind];
      line = mine && fresh(`v:${kind}:${mine === says.plays?.[kind] ? "" : side}`, mine, e.inning) ? deck.deal(`v:${kind}:${mine === says.plays?.[kind] ? "" : side}`, mine) : deck.deal(bank, PLAYS[bank] ?? PLAYS[e.event] ?? [""]);
    }
    const [a = "", z] = line.split("|"), leads = z !== undefined;

    // What it adds up to, most important first; what doesn't fit isn't said.
    const more: [rank: number, place: number, text: string, aired?: () => void][] = [];
    const add = (rank: number, place: number, text: string, aired?: () => void) => { if (text) more.push([rank, place, fill(text, f), aired]); };
    let big: 0 | 1 | 2 = e.runs || fly.big || TWO.has(e.event) || /^(SB|CS)/.test(e.event) ? 1 : 0;
    const walk = last && !e.top && was.bat <= was.fld && n > m;

    if (HITS[e.event] && e.event !== "HR") {
      if (made) {
        // Thrown out going for one more: the man from second at the plate; the man from first at third on a single, at the plate on a double.
        const gone = e.event !== "2B" && runners[1] && !scored.includes(runners[1]) ? runners[1] : runners[0];
        add(0, 2, `${who(gone ?? undefined)} is thrown out at ${e.event === "2B" || gone === runners[1] ? "the plate" : "third"}!`);
        big = 1;
      }
      if (scored.length) add(0, 1, scored.length > 2 ? "Everybody scores!" : `${list(scored.map(who))} ${scored.length > 1 ? "score" : "scores"}!`);
      // The man who pulls up at third.
      const third = on ? moves.find((x) => !x.batter && !x.out && x.from < 3 && x.to === 3) : undefined;
      if (third) add(5, 2, `${who(third.id)} ${third.from === 1 && e.event !== "2B" ? "goes to" : "stops at"} third.`);
    } else if (scored.length && /^(OUT|ROE|DP|FC)/.test(e.event)) add(0, 1, `${list(scored.map(who))} ${scored.length > 1 ? "score" : "scores"} on the play.`);

    if (e.event === "HR") {
      big = 2;
      // A voice that belongs to neither club, or to the home club of a game it only happens to call, still has a favorite word.
      if (own === side) add(1, 1, voice.call);
      if (e.runs > 1) add(e.runs === 4 ? 1 : 4, 2, SHOT[e.runs]!);
      if (own === field && !walk) add(3, 2, deck.deal("ouch", says.ouch));
      if (bd!.hr > 1) add(3, 4, `That's ${count(bd!.hr)} for ${f.B} ${tonight}!`);
    }
    if (walk) { add(0, 9, deck.deal("walkoff", WALKOFF)); big = 2; }
    else if (e.runs) {
      const how = was.bat === 0 && was.fld === 0 ? "first" : n === m ? "tie" : was.bat <= was.fld && n > m ? "lead" : n < m ? (m - n === 1 ? "near" : "back") : "pad";
      add(0, 3, deck.deal(`runs:${how}`, RUNS[how]));
      if ((how === "lead" || how === "tie") && e.inning >= 7) big = 2;
    }

    // What he has done today.
    if (HITS[e.event] && !walk) {
      if (bd!.h - bd!.d2 - bd!.d3 - bd!.hr > 0 && bd!.d2 && bd!.d3 && bd!.hr && !said.has(`cycle:${e.batter}`)) { said.add(`cycle:${e.batter}`); add(1, 4, `And ${f.B} has hit for the cycle!`); big = 2; }
      else if (bd!.h >= 3 && e.event !== "HR") add(4, 4, `That's ${count(bd!.h)} hits for ${f.B} ${tonight}.`);
      if (clean && hits[side] === 1) { add(1, 4, `And that's the first hit off ${f.P}.`); big = Math.max(big, 1) as 1 | 2; }
    }
    if (e.event === "K" && pd.k >= 10 && voice.manner !== "scorekeeper") add(3, 4, `That's ${count(pd.k)} strikeouts for ${f.P}!`);
    else if (e.event !== "K" && made === 1 && row < 12 && pd.row >= 12) add(5, 4, `${f.P} has set down ${count(pd.row)} in a row.`);
    if (fly.caught && own === field && e.event === "OUT:FB" && (fly.deep ?? 0) > 0.93 && deck.chance(0.6)) { add(5, 4, deck.deal("gem", says.gem)); big = 1; }

    // What a starter leaves behind, or a man who has worked a while.
    if (old && (old.outs >= 12 || (old.outs && e.for === starter[field]))) add(4, 1, `${f.old} went ${old.outs >= 3 ? `${count(Math.floor(old.outs / 3))}${old.outs % 3 ? ` and ${old.outs % 3 === 1 ? "a third" : "two-thirds"}` : ""}` : old.outs === 1 ? "a third of an inning" : "two-thirds of an inning"}: ${old.r ? count(old.r) : "no"} ${old.r === 1 ? "run" : "runs"}, ${old.k ? count(old.k) : "no"} ${old.k === 1 ? "strikeout" : "strikeouts"}.`);

    const quiet = e.event.startsWith("SUB");
    if (!quiet && !last && !walk) {
      if (!done3) { if (made) add(2, 6, deck.deal(`outs:${now}`, OUTS[now]!)); }
      else if (!on) {
        const left = moves.filter((x) => !x.out && x.to > 0 && x.to < 4).length;
        lob[side] += left;
        const three = inHalf.batters === 3 && !inHalf.on;
        add(2, 6, three ? "Three up, three down." : deck.deal("outs:3", OUTS[3]!));
        // Nobody has touched him.
        const arm = [...arms[field]], p0 = pd;
        const nohit = hits[side] === 0 && arm.length === 1 && p0.outs >= 15;
        if (nohit) add(2, 7, voice.manner === "storyteller" ? `I won't say a word about ${f.P}. Look at the hit column.` : voice.manner === "oldhand" ? `Nobody has a hit off ${f.P}. I'm not supposed to say so.` : `${f.P} still hasn't given up a hit.`);
        if (!e.top) add(3, 7, e.inning >= 9 ? `We're going to the ${ord(e.inning + 1)}.` : `After ${count(e.inning)}, ${standing()}.`);
        else if (e.inning === 7) add(6, 7, "Time for the seventh-inning stretch.");
        // Something between innings, now and then, and the shop that pays for it: once early (by the fourth it goes ahead of the score), and perhaps once late.
        const gap = own ? score[own] - score[own === "away" ? "home" : "away"] : 0, diff = Math.abs(score.away - score.home);
        const holds = (w: When): boolean => ({
          day: !b.night, night: b.night, open: !roof, roof, still: b.wind !== undefined && b.wind.mph < 3 && !roof, windy: (b.wind?.mph ?? 0) >= 9 && !roof, late: e.inning >= 6, early: e.inning <= 4, close: diff <= 2, tied: diff === 0, rout: diff >= 6,
          ahead: gap > 0, behind: gap < 0 && gap > -4, sunk: gap <= -4, quick: three, quiet: hits[side] <= 2 && e.inning >= 6,
          farm: b.spec.look?.setting === "farm", waterfront: b.spec.look?.setting === "waterfront", mountains: b.spec.look?.setting === "mountains", woods: b.spec.look?.setting === "woods", desert: b.spec.look?.setting === "desert", downtown: b.spec.look?.setting === "downtown",
        })[w];
        if (nohit || inHalf.runs > 2) { /* the game is enough */ }
        else if ((!sponsored && e.inning >= 2) || (sponsored === 1 && e.inning >= 6 && deck.chance(0.5))) add(!sponsored && e.inning >= 4 ? 1.5 : 7, 8, `\n${deck.deal("sponsor", SPONSOR).replace("{sponsor}", voice.sponsor).replace("{slogan}", voice.slogan)}`, () => { sponsored++; });
        else if (deck.chance(0.34)) {
          const mine = says.aside.filter((x) => !said.has(x.say) && (x.when ?? []).every(holds)), any = ASIDES.filter((x) => !said.has(x.say) && (x.when ?? []).every(holds));
          const from: Aside[] = mine.length ? mine : any, x = from[Math.floor((hash(`${b.key}${i}`) / 4294967296) * from.length)];
          if (x) add(7, 8, `\n${fill(x.say, { Pd: f.P!, bf: count(pd.bf), on: count(pd.h + pd.bb + pd.hbp), kn: f.kn!, inn: count(e.inning), N, lob: count(lob[side]), A: b.away.name, H: b.home.name, ha: count(hits.away), hh: count(hits.home) })}`, () => said.add(x.say));
        }
      }
    }
    if (last && !walk) {
      // The last out. One man all the way through gets his due.
      const mine = arms[field], won = score[field] > score[side], alone = mine.size === 1 && pd.outs >= 15;
      big = 2;
      if (alone && won && hits[side] === 0) add(0, 9, pd.bf === pd.outs ? `A perfect game! ${f.P} has thrown a perfect game!` : `A no-hitter! ${f.P} has thrown a no-hitter!`);
      else if (alone && won) add(1, 9, score[side] === 0 ? `And ${f.P} goes all the way for the shutout!` : `And ${f.P} goes the distance!`);
      else add(1, 9, won && mine.size > 1 && f.F !== f.P && deck.chance(0.5) ? `${f.P} closes it out!` : deck.deal("over", ["And that's the ballgame!", "And this one is over!", "And that'll do it!"]));
    } else if (on && !done3 && !quiet) {
      // Who's next, when it matters.
      const nb = matchup(pbp, i + 1).batter, after = bases[i + 1]!, aboard = after.filter(Boolean).length, behind = score[field] - score[side];
      const up = nb ? who(nb) : "", farthest = after[2] ? 3 : after[1] ? 2 : 1;
      if (up && aboard === 3) add(4, 8, `Bases loaded for ${up}.`);
      else if (up && e.inning >= 8 && aboard) {
        if (!e.top && e.inning >= 9 && behind === 0) add(3, 8, `${up} comes up with the winning run ${IN[farthest === 3 ? 5 : farthest === 2 ? 4 : 3]}.`);
        else if (behind > 0 && behind <= aboard) add(3, 8, `The tying run is ${behind === aboard ? `${IN[after[0] ? 3 : after[1] ? 4 : 5]}` : "aboard"} for ${up}.`);
        else if (behind === aboard + 1) add(3, 8, `${up} is the tying run.`);
      }
    }
    if (!on) inHalf = { runs: 0, hits: 0, batters: 0, on: 0 };

    const head = fill(a, f), tail = leads ? fill(z!, f) : "";
    let room = CALL_LONG - head.length - tail.length;
    const keep = more.map((x, k) => ({ k, rank: x[0], place: x[1], text: x[2], aired: x[3] })).filter((x) => x.text).sort((x, y) => x.rank - y.rank || x.place - y.place).filter((x) => {
      const len = x.text.length + 1;
      if (len > room && x.rank > (e.event === "HR" ? 1 : 0)) return false;
      room -= len;
      x.aired?.();
      return true;
    }).sort((x, y) => x.place - y.place || x.k - y.k).map((x) => x.text.replace(/^\n/, ""));
    // After a pause the sentence goes on; otherwise it starts a new one.
    const rest = [leads ? tail : head, ...keep].filter(Boolean).join(" ");
    return { lead: leads ? head : "", rest: /…$/.test(head) && leads ? rest : cap(rest), big, flight: fly };
  });

  // Good evening, and good night.
  const first = pbp[0], hs = first?.pitcher, as = pbp.find((e) => !e.top)?.pitcher;
  const line = (id: string | undefined) => { const c = id ? b.card(id) : undefined, p = c?.pline; return p ? `${p.w ?? 0}-${p.l ?? 0}${p.era !== undefined ? `, ${p.era.toFixed(2)}` : ""}` : "the ball is his"; };
  const air = [...(b.temp !== undefined && !roof ? [`${Math.round(b.temp)} degrees`] : []), ...(roof ? ["we're under the roof"] : b.wind && b.wind.mph >= 3 ? [`the wind is blowing ${windWords(b.wind.toward)}`] : b.wind ? ["hardly a breeze"] : []), ...(b.crowd ? [`${b.crowd.toLocaleString("en-US")} in the seats`] : [])];
  const sky = air.length ? `${cap(air.length > 1 ? `${air.slice(0, -1).join(", ")}, and ${air.at(-1)}` : air[0]!)}.` : "";
  const open = fill(deck.deal("open", says.open), {
    hello: b.night ? "Good evening" : "Good afternoon", park: b.park, sky, A: b.away.name, H: b.home.name, SH: who(hs), SA: who(as), B1: who(first ? matchup(pbp, 0).batter : undefined), Us: own ? sides[own].name : b.home.name, lineA: line(as), lineH: line(hs),
  });
  const homeWon = score.home > score.away, w = homeWon ? b.home.name : b.away.name, l = homeWon ? b.away.name : b.home.name, hi = Math.max(score.home, score.away), lo = Math.min(score.home, score.away);
  const extra = (pbp.at(-1)?.inning ?? 9) > 9 ? ` in ${count(pbp.at(-1)!.inning)}` : "";
  const word = score.home === score.away ? "" : deck.deal("bye", own && (own === "home") !== homeWon ? says.beaten : says.won).replace("{day}", when);
  return { open: cap(open), calls, close: `${score.home === score.away ? `It ends in a tie, ${hi}-${lo}${extra}.` : `The ${w} beat the ${l}, ${hi}-${lo}${extra}.`} ${word} This is ${voice.name}, so long from ${b.park}.`.replace(/ {2,}/g, " ") };
}

// ---- putting it on the air -------------------------------------------------

/** A park as it's said out loud: nobody says "the Polo Grounds V". */
const aloud = (name: string) => parkWords(name.replace(/ [IVX]+$| \([^)]*\)$/g, ""));

/** What each side is called: by nickname, unless both have the same one. */
export function sideNames(away: Pick<ClubSave, "name">, home: Pick<ClubSave, "name">): [string, string] {
  const a = nicknameOf(away.name), h = nicknameOf(home.name);
  return a === h ? [away.name, home.name] : [a, h];
}

/**
 * Who calls a game: the voice of the club you follow, or the home club's. At
 * the All-Star Game it's the host's, unless that one can't help pulling for
 * somebody: then the next club's down the list has the night.
 */
export function whoCalls(save: LeagueSave, sides: { away: ClubSave; home: ClubSave }, cards: Card[], o: { mine?: "away" | "home"; host?: string } = {}): { voice: Voice; club: ClubSave; own?: "away" | "home" } {
  if (o.host) {
    const i = Math.max(0, save.clubs.findIndex((c) => c.id === o.host)), order = [...save.clubs.slice(i), ...save.clubs.slice(0, i)];
    const club = order.find((c) => voiceOf(save, c, cards).manner !== "believer") ?? order[0]!;
    return { voice: voiceOf(save, club, cards), club };
  }
  const own = o.mine ?? "home";
  return { voice: voiceOf(save, sides[own], cards), club: sides[own], own };
}

/** The broadcast of a game between two clubs. */
export function broadcast(p: {
  key: string; pbp: PbpEvent[]; voice: Voice; away: ClubSave; home: ClubSave; own?: "away" | "home"; gloves: { away: Record<string, string>; home: Record<string, string> };
  spec: ParkSpec; night: boolean; crowd?: number; card: (id: string) => Card | undefined;
}): Show {
  const [a, h] = sideNames(p.away, p.home), built = p.home.park.kind === "custom", at = p.home.home;
  return callGame({
    key: p.key, pbp: p.pbp, voice: p.voice, away: { name: a, gloves: p.gloves.away }, home: { name: h, gloves: p.gloves.home }, ...(p.own ? { own: p.own } : {}), night: p.night, spec: p.spec, built,
    park: aloud(p.spec.name), ...(built ? { temp: p.spec.temp, wind: p.spec.wind } : at ? { temp: at.temp } : {}), ...(p.crowd ? { crowd: p.crowd } : {}), card: p.card,
  });
}

/** Moments from an evening on the air, for the club builder: how this voice would tell them. `take`: another evening. */
export function sampleShow(voice: Voice, club: ClubSave, spec: ParkSpec, roster: Card[], rival: string, take = 0): { label: string; text: string }[] {
  const rng = new Rng(`sample:${club.id}:${take}`), made = new Set(roster.map((c) => c.name.toLowerCase())), ids = new Map<string, Card>();
  const arm = roster.find((c) => c.pos === "P"), bats = roster.filter((c) => c.pos !== "P");
  const man = (id: string, real?: Card) => { ids.set(id, real ?? ({ id, name: makeName(rng, made, made), bats: "R" } as Card)); return id; };
  const mine = { P: man("P", arm), ...Object.fromEntries(SPOTS.slice(2).map((s, i) => [s, man(s, bats.length > 8 ? bats[(i + take) % bats.length] : undefined)])) } as Record<string, string>;
  const theirs = Object.fromEntries(SPOTS.slice(1).map((s) => [s, man(`v${s}`)]));
  const play = (top: boolean, inning: number, outsBefore: number, batter: string, event: string, more: Partial<PbpEvent> = {}): PbpEvent => ({ inning, top, outsBefore, basesBefore: 0, batter, pitcher: top ? mine.P! : theirs.P!, event, runs: 0, ...more });
  const show = callGame({
    key: `sample:${club.id}:${take}`, voice, away: { name: rival, gloves: theirs }, home: { name: nicknameOf(club.name), gloves: mine }, own: "home", night: true, spec, built: club.park.kind === "custom", park: aloud(spec.name), card: (id) => ids.get(id), vivid: true,
    pbp: [
      play(true, 6, 0, theirs.SS!, "K"), play(true, 6, 1, theirs.CF!, "OUT:GB"), play(true, 6, 2, theirs.LF!, "OUT:FB"),
      play(false, 6, 0, mine.SS!, "1B"), play(false, 6, 0, mine.CF!, "HR", { basesBefore: 1, runs: 2, scored: [mine.SS!, mine.CF!] }), play(false, 6, 0, mine.LF!, "OUT:GB"), play(false, 6, 1, mine["1B"]!, "OUT:FB"), play(false, 6, 2, mine.C!, "OUT:PU"),
      play(true, 9, 2, theirs["1B"]!, "K"),
    ],
  });
  const say = (i: number) => `${show.calls[i]!.lead} ${show.calls[i]!.rest}`.trim();
  return [{ label: "First pitch", text: show.open }, { label: "A strikeout", text: say(0) }, { label: "An out", text: say(1) }, { label: "A base hit", text: say(3) }, { label: "Our home run", text: say(4) }, { label: "Good night", text: show.close }];
}
