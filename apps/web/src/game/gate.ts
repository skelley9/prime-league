/**
 * The gate (D-131): how many people came to each home game, and how big a
 * club's following is. Pure color: nothing here touches the sim, the cap or a
 * game. Deterministic from the save, so every member of an online league sees
 * the same crowds.
 *
 * Demand for a game comes from the town (population: a big market draws more,
 * with sharply diminishing returns), fan fervor (how the club has won, this
 * season and last), the day (opening day, Friday and Saturday crowds), the
 * month and the pennant race, and the visitors. The park's seats cap it.
 */
import { baseHeat, pairKey } from "./rivals.js";
import { leagueFamily } from "@prime/draft";
import { Rng } from "@prime/engine";
import type { GameSummary } from "@prime/season";
import type { ClubSave, LeagueSave, ParkChoice } from "./model.js";
import { personaFervor } from "./identity.js";
import { realMode } from "./real.js";

/**
 * Seats in a park. A built park says; a real one gets its era's typical size (no openly licensed capacity list exists). So
 * does any other park in a real league, `then` being its year and league: nobody drew 38,000 in 1876 (D-208).
 */
export function seatsOf(park: ParkChoice, then?: { year: number; lg: string }): number {
  if (park.kind === "custom") return park.spec.seats ?? 40000;
  if (park.kind === "neutral" && !then) return 40000;
  const m = park.kind === "real" ? /-(\d{4})(n?)$/.exec(park.key) : null;
  const decade = m ? Number(m[1]) : then?.year ?? 1990;
  if (m ? m[2] : then && leagueFamily(then.lg) === "negro") return 9000; // Negro Leagues parks: often a borrowed field with small stands
  return decade < 1900 ? 10000 : decade < 1910 ? 15000 : decade < 1950 ? 32000 : decade < 1990 ? 45000 : 42000;
}

const then = (save: LeagueSave, c: ClubSave) => c.real ?? (realMode(save.settings) !== "off" ? save.settings.real : undefined);

/** People drawn by the town alone, per game, before winning and the calendar. */
export function marketDraw(pop: number | undefined): number {
  const p = Math.max(500, pop ?? 250000);
  return Math.round(8000 + 11000 * Math.log10(1 + p / 20000));
}

export const marketWord = (pop: number | undefined) => {
  const p = pop ?? 250000;
  return p >= 2_000_000 ? "Big market" : p >= 500_000 ? "Mid-size market" : p >= 100_000 ? "Small market" : p >= 20_000 ? "Small town" : "Hamlet";
};

/** Fan fervor, 0-100 (50 = a .500 club): this season's winning so far (shrunk toward .500 early) and last season's finish. */
export function fervor(w: number, l: number, lastPct?: number): number {
  const now = (w + 20 * 0.5) / (w + l + 20);
  const past = lastPct ?? 0.5;
  const blend = w + l >= 20 ? 0.7 * now + 0.3 * past : 0.4 * now + 0.6 * past;
  return Math.max(0, Math.min(100, Math.round(50 + 250 * (blend - 0.5))));
}

export interface GameGate { index: number; day: number; home: string; away: string; att: number; seats: number; sellout: boolean }

/** Attendance for every game of a season, in order. `lastPct`: each club's winning percentage last season, if any. */
export function seasonGate(save: LeagueSave, games: GameSummary[], opts: { post?: boolean; lastPct?: Record<string, number> } = {}): GameGate[] {
  const club = new Map(save.clubs.map((c) => [c.id, c]));
  const rec = new Map<string, { w: number; l: number }>();
  const lastDay = games.at(-1)?.day ?? 0;
  const out: GameGate[] = [];
  // Rivalry games draw more (D-183): heat before the season's first pitch, up to a quarter more people.
  const heat = baseHeat(save);
  games.forEach((g, index) => {
    const h = club.get(g.home), a = club.get(g.away);
    const hr = rec.get(g.home) ?? { w: 0, l: 0 }, ar = rec.get(g.away) ?? { w: 0, l: 0 };
    const seats = h ? seatsOf(h.park, then(save, h)) : 40000;
    const rng = new Rng(`gate|${save.id}|${opts.post ? "p" : "r"}|${index}|${g.seed}`);
    let att: number;
    if (opts.post) att = seats * (0.97 + 0.03 * rng.next());
    else {
      const fv = personaFervor(h?.identity?.persona, fervor(hr.w, hr.l, opts.lastPct?.[g.home]));
      let d = marketDraw(h?.home?.pop) * (0.55 + 0.009 * fv);
      const weekday = g.day % 7; // day 0 is opening day, a Thursday
      if (g.day === 0 || (hr.w + hr.l === 0)) d *= 1.6; // opening day at home
      else if (weekday === 1 || weekday === 2) d *= 1.18; // Friday, Saturday
      else if (weekday === 3) d *= 1.08; // Sunday
      else if (weekday === 4 || weekday === 5) d *= 0.9; // Monday, Tuesday
      if (g.day < 30) d *= 0.92; // cold April
      else if (g.day >= 61 && g.day < 153) d *= 1.05; // summer
      if (h?.home && h.home.temp < 55) d *= 0.93;
      // The visitors: a good club draws a few more.
      const ap = (ar.w + 10) / (ar.w + ar.l + 20);
      d *= 1 + 0.3 * (ap - 0.5);
      // September with something to play for.
      if (lastDay > 0 && g.day > lastDay * 0.83 && fv >= 60) d *= 1.12;
      const hot = heat.get(pairKey(g.home, g.away)) ?? 0;
      if (hot >= 20) d *= 1 + 0.25 * Math.min(1, hot / 100);
      d *= Math.exp(0.09 * (rng.next() + rng.next() + rng.next() - 1.5));
      att = Math.min(seats, d);
    }
    const n = Math.round(att);
    out.push({ index, day: g.day, home: g.home, away: g.away, att: n, seats, sellout: n >= seats * 0.995 });
    const hw = g.homeRuns > g.awayRuns;
    if (g.homeRuns !== g.awayRuns) {
      rec.set(g.home, { w: hr.w + (hw ? 1 : 0), l: hr.l + (hw ? 0 : 1) });
      rec.set(g.away, { w: ar.w + (hw ? 0 : 1), l: ar.l + (hw ? 1 : 0) });
    }
  });
  return out;
}

export interface ClubGate { club: string; games: number; total: number; avg: number; fill: number; sellouts: number; best: number; seats: number; rank: number; fervor: number }

/** Each club's gate for the season, ranked by average attendance. */
export function clubGates(save: LeagueSave, gates: GameGate[], lastPct?: Record<string, number>, rec?: Map<string, { w: number; l: number }>): ClubGate[] {
  const rows = save.clubs.map((c: ClubSave) => {
    const mine = gates.filter((x) => x.home === c.id);
    const total = mine.reduce((s, x) => s + x.att, 0);
    const seats = seatsOf(c.park, then(save, c));
    const r = rec?.get(c.id);
    return {
      club: c.id, games: mine.length, total, avg: mine.length ? total / mine.length : 0, seats,
      fill: mine.length ? total / (mine.length * seats) : 0, sellouts: mine.filter((x) => x.sellout).length,
      best: Math.max(0, ...mine.map((x) => x.att)), rank: 0, fervor: personaFervor(c.identity?.persona, fervor(r?.w ?? 0, r?.l ?? 0, lastPct?.[c.id])),
    };
  });
  [...rows].sort((a, b) => b.avg - a.avg).forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

/** The crowd at one game, by its key. None is counted at the All-Star Game. */
export function gateOf(save: LeagueSave, key: string): GameGate | undefined {
  const m = /:(r|p):(\d+)$/.exec(key), games = m?.[1] === "r" ? save.season?.games : m ? save.post?.state.games : undefined, i = Number(m?.[2]);
  return games?.[i] ? seasonGate(save, games.slice(0, i + 1), { post: m![1] === "p", lastPct: lastSeasonPct(save) }).at(-1) : undefined;
}

/** Last season's winning percentage by club, from the save's archive. */
export function lastSeasonPct(save: LeagueSave): Record<string, number> {
  const last = save.history?.at(-1);
  if (!last) return {};
  return Object.fromEntries(last.standings.map((s) => [s.club, s.w + s.l ? s.w / (s.w + s.l) : 0.5]));
}

