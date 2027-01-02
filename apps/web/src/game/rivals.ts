/**
 * Rivalries (D-183). Every pair of clubs has a heat, 0 to 100, built from what
 * a real rivalry is made of:
 *
 *  - geography: neighbors (same metro, a short drive, the same state);
 *  - divisions: clubs chasing the same division title;
 *  - results: close games, walk-offs and extra innings between them, a race
 *    decided by a few games, one club owning the other, and above all
 *    playoff series (a seventh game, a final);
 *  - people: two clubs run by two people are rivals from the start (D-204),
 *    and a manager can name any club a rival, or keep only the rivals they
 *    pick.
 *
 * Old seasons count less each year. Heat is rebuilt from the save every time,
 * so every device sees the same rivalries. Color only: heat fills seats and
 * the paper, never changes a game.
 */
import type { GameSummary, SeasonState } from "@prime/season";
import { nicknameOf } from "@prime/league";
import { table } from "@prime/season";
import { sameManager, type ClubSave, type LeagueSave, type Place } from "./model.js";
import type { SeasonRecord } from "./history.js";
import { STATE_NAMES } from "../data/places.js";

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Great-circle miles between two places. */
export function miles(a: Pick<Place, "lat" | "lon">, b: Pick<Place, "lat" | "lon">): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// --- Divisions ---------------------------------------------------------------

const LETTER = (k: number) => `Division ${String.fromCharCode(65 + k)}`;

type DivSave = Pick<LeagueSave, "divs" | "settings"> & Partial<Pick<LeagueSave, "clubs" | "phase">>;
const live = new WeakMap<object, LeagueSave["divs"]>();
/** The divisions in force: set at Opening Day; before it, the ones the map would make (so the rivalries match the preview). */
function divsOf(save: DivSave): LeagueSave["divs"] {
  if (save.phase !== "build" || !save.clubs) return save.divs;
  if (!live.has(save)) live.set(save, seasonDivisions(save as Pick<LeagueSave, "settings" | "clubs">));
  return live.get(save);
}
/** A club's division by club index (-1 with no divisions): set at Opening Day, else club order. */
export function divOf(save: DivSave, ci: number): number {
  const d = save.settings.basics.divisions;
  if (d <= 0) return -1;
  return divsOf(save)?.of[ci] ?? ci % d;
}
export const divName = (save: DivSave, k: number) => divsOf(save)?.names[k] ?? LETTER(k);
/** A division in a sentence: "the East", "Division A". */
export const theDiv = (save: DivSave, k: number) => { const n = divName(save, k); return n.startsWith("Division ") ? n : `the ${n}`; };

/** Group sizes for n clubs in d divisions: the first ones take the extra club. */
const sizes = (n: number, d: number) => Array.from({ length: d }, (_, k) => Math.floor(n / d) + (k < n % d ? 1 : 0));

/**
 * Divisions by geography: clubs sorted west to east and cut into equal groups
 * (four divisions are quadrants: west and east, then north and south). Clubs
 * with no home town fill out the groups last. Null when fewer than half the
 * clubs have a home (club order then).
 */
export function geoDivisions(clubs: Pick<ClubSave, "home">[], d: number): { of: number[]; names: string[] } | null {
  const n = clubs.length;
  if (d <= 0 || n < d) return null;
  const homed = clubs.map((c, i) => ({ i, h: c.home })).filter((x) => !!x.h);
  if (homed.length * 2 < n) return null;
  const meanLon = homed.reduce((s, x) => s + x.h!.lon, 0) / homed.length;
  const meanLat = homed.reduce((s, x) => s + x.h!.lat, 0) / homed.length;
  const pts = clubs.map((c, i) => ({ i, lon: c.home?.lon ?? meanLon, lat: c.home?.lat ?? meanLat, homeless: !c.home }));
  const sz = sizes(n, d);
  const of = new Array<number>(n).fill(0);
  const byLon = [...pts].sort((a, b) => a.lon - b.lon || a.i - b.i);
  if (d === 4) {
    const west = byLon.slice(0, sz[0]! + sz[1]!), east = byLon.slice(sz[0]! + sz[1]!);
    const cut = (xs: typeof pts, a: number, nA: number) => [...xs].sort((p, q) => q.lat - p.lat || p.i - q.i).forEach((p, j) => { of[p.i] = j < nA ? a : a + 1; });
    cut(west, 0, sz[0]!);
    cut(east, 2, sz[2]!);
    return { of, names: ["Northwest", "Southwest", "Northeast", "Southeast"] };
  }
  let at = 0;
  sz.forEach((m, k) => { for (const p of byLon.slice(at, at + m)) of[p.i] = k; at += m; });
  const names = d === 1 ? ["League"] : d === 2 ? ["West", "East"] : d === 3 ? ["West", "Central", "East"]
    : d === 5 ? ["Pacific", "Mountain", "Central", "Great Lakes", "Atlantic"]
    : Array.from({ length: d }, (_, k) => (k === 0 ? "Far West" : k === d - 1 ? "Far East" : `${LETTER(k).slice(-1)} (${k < d / 2 ? "west" : "east"})`));
  return { of, names };
}

/** The divisions to play a season with: by geography when the league says so and enough clubs have homes. */
export function seasonDivisions(save: Pick<LeagueSave, "settings" | "clubs">): LeagueSave["divs"] {
  const d = save.settings.basics.divisions;
  if (d <= 0 || save.settings.basics.divisionsBy !== "geography") return undefined;
  return geoDivisions(save.clubs, d) ?? undefined;
}

// --- Results between two clubs -----------------------------------------------

/** A walk-off: the home club trailed or was tied going into its last turn at bat, and won. */
export function walkOff(g: GameSummary): boolean {
  if (g.homeRuns <= g.awayRuns || !g.ls) return false;
  const h = g.ls[1];
  if (h.length !== g.innings) return false;
  return g.homeRuns - (h[h.length - 1] ?? 0) <= g.awayRuns;
}
/** One run, extra innings or a walk-off. */
export const closeGame = (g: GameSummary, regulation = 9) => Math.abs(g.homeRuns - g.awayRuns) === 1 || g.innings > regulation || walkOff(g);

/** Head to head from a list of games: by pair key, [wins of the first id, wins of the second, close games]. */
export function headToHead(games: GameSummary[]): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const g of games) {
    if (g.homeRuns === g.awayRuns) continue;
    const k = pairKey(g.away, g.home);
    const r = (out[k] ??= [0, 0, 0]);
    const winner = g.homeRuns > g.awayRuns ? g.home : g.away;
    r[winner === k.split("|")[0] ? 0 : 1]++;
    if (closeGame(g)) r[2]++;
  }
  return out;
}

/** The archive's playoff series for a season that just ended (club ids). */
export function meetingsOf(save: LeagueSave): NonNullable<SeasonRecord["meetings"]> {
  const post = save.post;
  if (!post) return [];
  const last = Math.max(0, ...post.series.map((s) => s.round));
  return post.series.filter((s) => s.winner !== undefined).map((s) => ({
    a: save.clubs[s.a]!.id, b: save.clubs[s.b]!.id, winner: save.clubs[s.winner!]!.id, round: s.round,
    winsA: s.winsA, winsB: s.winsB, bestOf: s.bestOf, final: s.round === last,
  }));
}

// --- Heat --------------------------------------------------------------------

export type Tier = "Simmering" | "Heated" | "Bad blood" | "Blood feud";
export const RIVAL_MIN = 20;
export const tierOf = (heat: number): Tier | null => (heat >= 80 ? "Blood feud" : heat >= 55 ? "Bad blood" : heat >= 35 ? "Heated" : heat >= RIVAL_MIN ? "Simmering" : null);

export interface Rivalry {
  /** Club indices; `a` is the club asked about (or the lower index). */
  a: number;
  b: number;
  key: string;
  heat: number;
  /** Heat before this season's games: what filled the seats at the first pitch. */
  base: number;
  tier: Tier | null;
  name: string;
  /** Why, in plain words, hottest first. */
  reasons: string[];
  /** Either club picked the other. */
  picked: boolean;
  /** Miles apart, if both have homes. */
  dist?: number;
  /** All-time and this season, from `a`'s side. */
  all: { w: number; l: number; close: number };
  now: { w: number; l: number; close: number };
  /** Playoff series between them, newest first. */
  series: { season: number; winner: number; wins: string; round: number; final: boolean; distance: boolean }[];
}

/** What people in the league care about first: the hotter the better, and two managers' clubs over two of the CPU's (D-204). */
export const pull = (save: LeagueSave, r: Rivalry) => r.heat + (save.clubs[r.a]!.human && save.clubs[r.b]!.human ? 30 : 0);

/** How many different people run clubs. */
const managers = (clubs: ClubSave[], save: LeagueSave) => clubs.filter((c, i) => c.human && !clubs.slice(0, i).some((x) => sameManager(save, x, c))).length;

/**
 * Worth calling a rivalry on a scoreboard or in the paper (D-205): heated or
 * hotter, picked by a manager, or two people's clubs in a league with a few of
 * them. Every pair in a division simmers by summer, and a tag on every game
 * says nothing.
 */
export function flagged(save: LeagueSave, r: Rivalry): boolean {
  const A = save.clubs[r.a]!, B = save.clubs[r.b]!;
  return r.picked || r.heat >= 35 || (!!r.tier && A.human && B.human && !sameManager(save, A, B) && managers(save.clubs, save) <= 4);
}

/** A rivalry name inside a sentence: "a win in the Akron-Canton Series". */
export const inLine = (name: string) => name.replace(/^The /, "the ");

const nick = (c: ClubSave) => nicknameOf(c.name);

/** The rivalry's name: a manager's own, or one the league gives it from where the clubs are and what happened. */
function nameFor(A: ClubSave, B: ClubSave, ai: number, bi: number, dist: number | undefined, met: boolean, war: boolean): string {
  const own = (ai < bi ? [A.rivalry?.names?.[B.id], B.rivalry?.names?.[A.id]] : [B.rivalry?.names?.[A.id], A.rivalry?.names?.[B.id]]).find((x) => !!x?.trim());
  if (own) return own.trim();
  const [w, e] = A.home && B.home && A.home.lon > B.home.lon ? [B, A] : [A, B];
  if (dist !== undefined && A.home && B.home) {
    if (dist <= 30 && A.home.name === B.home.name) return `The ${A.home.name} Crosstown Classic`;
    // The bigger town first: the Seattle-Tacoma Series.
    const [big, small] = (B.home.pop ?? 0) > (A.home.pop ?? 0) ? [B, A] : [A, B];
    if (dist <= 160) return `The ${big.home!.name}-${small.home!.name} Series`;
    if (A.home.state && A.home.state === B.home.state) return `The Battle of ${STATE_NAMES[A.home.state] ?? A.home.state}`;
  }
  if (met) return `The ${nick(w)}-${nick(e)} October Grudge`;
  return `The ${nick(w)}-${nick(e)} ${war ? "War" : "Rivalry"}`;
}

const pct = (x: number) => Math.round(x);

interface Acc { pts: [number, string][]; base: number }

const cache = new WeakMap<LeagueSave, Rivalry[]>();

/** Every pair of clubs with any heat at all, hottest first (club `a` is the lower index). */
export function rivalries(save: LeagueSave): Rivalry[] {
  const hit = cache.get(save);
  if (hit) return hit;
  const clubs = save.clubs;
  const ix = new Map(clubs.map((c, i) => [c.id, i]));
  const acc = new Map<string, Acc>();
  const add = (k: string, n: number, why: string, base: boolean) => {
    if (n <= 0) return;
    const a = acc.get(k) ?? { pts: [], base: 0 };
    a.pts.push([n, why]);
    if (base) a.base += n;
    acc.set(k, a);
  };
  const d = save.settings.basics.divisions;
  const dist = new Map<string, number>();
  // People against people (D-204): friends are rivals before a pitch is thrown. In a league full of them, less so.
  const duel = 24 * Math.min(1, 3 / Math.max(1, managers(clubs, save) - 1));

  // Geography and divisions: there before a pitch is thrown.
  for (let i = 0; i < clubs.length; i++) for (let j = i + 1; j < clubs.length; j++) {
    const A = clubs[i]!, B = clubs[j]!, k = pairKey(A.id, B.id);
    if (A.home && B.home) {
      const m = miles(A.home, B.home);
      dist.set(k, m);
      add(k, m <= 25 ? 34 : 34 * Math.exp(-(m - 25) / 300), m <= 25 ? "Same town: a crosstown rivalry" : `${Math.round(m).toLocaleString("en-US")} miles apart`, true);
      if (A.home.state && A.home.state === B.home.state && m > 25) add(k, 6, `Both in ${STATE_NAMES[A.home.state] ?? A.home.state}`, true);
    }
    if (d > 0 && divOf(save, i) === divOf(save, j)) add(k, 14, `Same division: ${theDiv(save, divOf(save, i))}`, true);
    if (A.human && B.human && !sameManager(save, A, B)) add(k, duel, `${A.manager} against ${B.manager}`, true);
    const pick = [A.rivalry?.picks?.includes(B.id) && A.name, B.rivalry?.picks?.includes(A.id) && B.name].filter(Boolean) as string[];
    if (pick.length) add(k, 35, pick.length === 2 ? "Both clubs call it a rivalry" : `The ${pick[0]} call it a rivalry`, true);
  }

  // Seasons past: each one counts a quarter less than the one after it.
  const hist = save.history ?? [];
  const allH2h = new Map<string, [number, number, number]>();
  const seriesOf = new Map<string, Rivalry["series"]>();
  hist.forEach((h, idx) => {
    const age = hist.length - 1 - idx;
    const wgt = 0.75 ** age;
    const when = `season ${h.n}`;
    for (const [k, r] of Object.entries(h.h2h ?? {})) {
      const t = allH2h.get(k) ?? [0, 0, 0];
      allH2h.set(k, [t[0] + r[0], t[1] + r[1], t[2] + r[2]]);
      add(k, Math.min(8, 0.8 * r[2]) * wgt, `${r[2]} close games in ${when}`, true);
      const games = r[0] + r[1];
      if (games >= 8 && Math.max(r[0], r[1]) / games >= 0.75) {
        const [x, y] = k.split("|");
        const boss = r[0] > r[1] ? x! : y!;
        const bc = clubs[ix.get(boss) ?? -1];
        if (bc) add(k, 4 * wgt, `The ${bc.name} owned them in ${when}, ${Math.max(r[0], r[1])}-${Math.min(r[0], r[1])}`, true);
      }
    }
    // A race decided by a few games near the top.
    const top = h.standings.slice(0, Math.max(3, Math.ceil(h.standings.length / 4)));
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      const p = top[i]!, q = top[j]!;
      const gap = Math.abs((p.w - p.l) - (q.w - q.l)) / 2;
      if (gap <= 4) add(pairKey(p.club, q.club), 7 * wgt, `${gap === 0 ? "Tied" : `${gap} games apart`} in the ${when} race`, true);
    }
    for (const m of h.meetings ?? []) {
      const k = pairKey(m.a, m.b);
      const distance = m.winsA + m.winsB === m.bestOf && m.bestOf > 1;
      const w = clubs[ix.get(m.winner) ?? -1];
      add(k, (14 + (distance ? 6 : 0) + (m.final ? 6 : 0)) * wgt, `${m.final ? "The final" : "A playoff series"} in ${when}${distance ? ", the distance" : ""}${w ? `: the ${w.name} won ${Math.max(m.winsA, m.winsB)}-${Math.min(m.winsA, m.winsB)}` : ""}`, true);
      const list = seriesOf.get(k) ?? [];
      list.unshift({ season: h.n, winner: ix.get(m.winner) ?? -1, wins: `${Math.max(m.winsA, m.winsB)}-${Math.min(m.winsA, m.winsB)}`, round: m.round, final: m.final, distance });
      seriesOf.set(k, list);
    }
  });

  // This season: the games so far, the race and the playoffs.
  const st = save.season;
  const nowGames: GameSummary[] = [...(st?.games ?? []), ...(save.post?.state.games ?? [])];
  const nowH2h = headToHead(nowGames);
  const walk = new Map<string, number>();
  for (const g of nowGames) if (walkOff(g)) { const k = pairKey(g.away, g.home); walk.set(k, (walk.get(k) ?? 0) + 1); }
  for (const [k, r] of Object.entries(nowH2h)) {
    const w = walk.get(k) ?? 0;
    add(k, Math.min(10, 0.8 * r[2] + 0.7 * w), `${r[2]} close game${r[2] === 1 ? "" : "s"} this season${w ? `, ${w} walk-off${w === 1 ? "" : "s"}` : ""}`, false);
    const games = r[0] + r[1];
    if (games >= 8 && Math.max(r[0], r[1]) / games >= 0.75) {
      const [x, y] = k.split("|");
      const bc = clubs[ix.get(r[0] > r[1] ? x! : y!) ?? -1];
      if (bc) add(k, 4, `The ${bc.name} own them this season, ${Math.max(r[0], r[1])}-${Math.min(r[0], r[1])}`, false);
    }
  }
  if (st && save.settings.season.games > 0) {
    const rows = table(st);
    const played = rows.length ? rows.reduce((s, r) => s + r.w + r.l, 0) / rows.length : 0;
    const share = Math.min(1, played / save.settings.season.games);
    const top = rows.slice(0, Math.max(3, Math.ceil(rows.length / 4)));
    if (share >= 0.25) for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      const gap = Math.abs(top[i]!.gb - top[j]!.gb);
      if (gap <= 3) add(pairKey(top[i]!.club, top[j]!.club), 7 * share, `${gap === 0 ? "Even" : `${gap} game${gap === 1 ? "" : "s"} apart`} in this season's race`, false);
    }
  }
  for (const s of save.post?.series ?? []) {
    const A = clubs[s.a], B = clubs[s.b];
    if (!A || !B || s.winsA + s.winsB === 0) continue;
    const k = pairKey(A.id, B.id);
    const distance = s.winsA + s.winsB === s.bestOf && s.bestOf > 1;
    add(k, 14 + (distance ? 6 : 0), `Meeting in the playoffs this season${s.winner !== undefined ? `: the ${clubs[s.winner]!.name} won ${Math.max(s.winsA, s.winsB)}-${Math.min(s.winsA, s.winsB)}` : `, ${s.winsA}-${s.winsB}`}`, false);
  }

  const out: Rivalry[] = [];
  for (const [k, a] of acc) {
    const [x, y] = k.split("|");
    const i = ix.get(x!), j = ix.get(y!);
    if (i === undefined || j === undefined) continue;
    const [ai, bi] = i < j ? [i, j] : [j, i];
    const A = clubs[ai]!, B = clubs[bi]!;
    const heat = pct(Math.min(100, a.pts.reduce((s, p) => s + p[0], 0)));
    if (heat <= 0) continue;
    const picked = !!(A.rivalry?.picks?.includes(B.id) || B.rivalry?.picks?.includes(A.id));
    // Oriented to club a: the key is sorted by id, not index.
    const flip = (r?: [number, number, number]) => (!r ? { w: 0, l: 0, close: 0 } : A.id === x ? { w: r[0], l: r[1], close: r[2] } : { w: r[1], l: r[0], close: r[2] });
    const nowR = flip(nowH2h[k]);
    const pastR = flip(allH2h.get(k));
    const met = (seriesOf.get(k)?.length ?? 0) > 0 || (save.post?.series ?? []).some((s) => pairKey(clubs[s.a]!.id, clubs[s.b]!.id) === k);
    const sameDiv = d > 0 && divOf(save, ai) === divOf(save, bi);
    out.push({
      a: ai, b: bi, key: k, heat, base: pct(Math.min(100, a.base)), tier: picked ? tierOf(Math.max(heat, 35)) : tierOf(heat),
      name: nameFor(A, B, ai, bi, dist.get(k), met, sameDiv && heat >= 55), reasons: [...a.pts].sort((p, q) => q[0] - p[0]).map((p) => p[1]), picked,
      ...(dist.has(k) ? { dist: dist.get(k)! } : {}),
      all: { w: pastR.w + nowR.w, l: pastR.l + nowR.l, close: pastR.close + nowR.close }, now: nowR, series: seriesOf.get(k) ?? [],
    });
  }
  out.sort((p, q) => q.heat - p.heat || p.a - q.a || p.b - q.b);
  cache.set(save, out);
  return out;
}

/** Turn a rivalry around so `ci` is club a. */
export function facing(r: Rivalry, ci: number): Rivalry {
  if (r.a === ci) return r;
  return { ...r, a: r.b, b: r.a, all: { w: r.all.l, l: r.all.w, close: r.all.close }, now: { w: r.now.l, l: r.now.w, close: r.now.close } };
}

/** A club's rivals, hottest first: the league's, or only the ones it picked. */
export function rivalsOf(save: LeagueSave, ci: number, n = 3): Rivalry[] {
  const club = save.clubs[ci];
  if (!club) return [];
  const mine = club.rivalry?.mode === "mine";
  const picks = new Set(club.rivalry?.picks ?? []);
  return rivalries(save)
    .filter((r) => r.a === ci || r.b === ci)
    .map((r) => facing(r, ci))
    .filter((r) => (mine ? picks.has(save.clubs[r.b]!.id) : r.tier !== null))
    .slice(0, n);
}

/** The rivalry between two clubs if it is one (tiered or picked), by club id. */
export function rivalryOf(save: LeagueSave, idA: string, idB: string): Rivalry | undefined {
  const k = pairKey(idA, idB);
  const r = rivalries(save).find((x) => x.key === k);
  if (!r || (!r.tier && !r.picked)) return undefined;
  const ai = save.clubs.findIndex((c) => c.id === idA);
  return facing(r, ai);
}

/**
 * Two clubs' records against each other as a game began, or with `after` as it ended (D-208). A page that plays a game
 * out mustn't say who won it at the first pitch, nor what happened in the ones after it.
 */
export function goingIn(save: LeagueSave, r: Rivalry, key: string, after = false): { all: { w: number; l: number }; now: { w: number; l: number } } {
  const m = /:(r|p):(\d+)$/.exec(key), reg = save.season?.games ?? [], all = [...reg, ...(save.post?.state.games ?? [])];
  const at = m ? Number(m[2]) + (m[1] === "p" ? reg.length : 0) : all.length, t = headToHead(all.slice(at + (after ? 1 : 0)))[r.key] ?? [0, 0, 0];
  const [w, l] = save.clubs[r.a]!.id === r.key.split("|")[0] ? t : [t[1], t[0]];
  return { all: { w: r.all.w - w, l: r.all.l - l }, now: { w: r.now.w - w, l: r.now.l - l } };
}

/** Heat before this season's first pitch, by pair key (for the gate). */
export function baseHeat(save: LeagueSave): Map<string, number> {
  return new Map(rivalries(save).map((r) => [r.key, r.base]));
}

/** What this season keeps for the archive. */
export function rivalArchive(save: LeagueSave, st: SeasonState): Pick<SeasonRecord, "h2h" | "meetings" | "divs"> {
  const d = save.settings.basics.divisions;
  return {
    h2h: headToHead([...st.games, ...(save.post?.state.games ?? [])]),
    meetings: meetingsOf(save),
    ...(d > 0 ? { divs: Object.fromEntries(save.clubs.map((c, i) => [c.id, divName(save, divOf(save, i))])) } : {}),
  };
}

/** Set or clear a rival pick, keep a name, or change the mode. */
export function setRivalry(club: ClubSave, change: { pick?: string; unpick?: string; mode?: "auto" | "mine"; name?: [string, string] }): ClubSave {
  const r = { ...(club.rivalry ?? {}) };
  if (change.pick) r.picks = [...new Set([...(r.picks ?? []), change.pick])].slice(-3);
  if (change.unpick) r.picks = (r.picks ?? []).filter((x) => x !== change.unpick);
  if (change.mode) r.mode = change.mode;
  if (change.name) {
    const names = { ...(r.names ?? {}) };
    const v = change.name[1].trim().slice(0, 40);
    if (v) names[change.name[0]] = v; else delete names[change.name[0]];
    r.names = names;
  }
  return { ...club, rivalry: r };
}
