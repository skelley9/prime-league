/**
 * Rookie moments (D-185). A rookie's firsts in a league are worth keeping:
 * the call-up, his first hit, first home run, first win and first strikeout.
 * They're found by comparing a club's season totals before and after a game
 * day, kept in the save (`moments`, shared like the rest of the league) and
 * reported on the wire. The trophy room keeps your own clubs' moments.
 *
 * A rookie: a real card from his debut season, or a dynasty player in his
 * first year with the club (a drafted prospect or a made-up player) who has
 * no moment of that kind in this league yet. A season here makes him a veteran
 * (D-205): a card kept for season 2 was "rookie" again.
 */
import type { Card, Pool } from "@prime/draft";
import type { GameResult } from "@prime/engine";
import { cardIdOf, type GameSummary, type SeasonState } from "@prime/season";
import type { LeagueSave, NewsItem } from "./model.js";
import { cardLabel } from "./rules.js";

export type MomentKind = "callup" | "hit" | "hr" | "win" | "k";
export interface Moment {
  /** Deterministic: league, person and kind, so a moment is kept once. */
  id: string;
  kind: MomentKind;
  person: string;
  /** Card id as rostered (with "@club"). */
  card: string;
  club: string;
  season: number;
  day: number;
  /** The opponent's club id, for a game moment. */
  vs?: string;
  /** The pitcher he got it off (or the batter he struck out). */
  off?: string;
  text: string;
}

export const MOMENT_TITLE: Record<MomentKind, string> = { callup: "Called up", hit: "First hit", hr: "First home run", win: "First win", k: "First strikeout" };

/** Everyone with a line in an earlier season of this league (`playerLines` keeps those worth half a win or more). */
export function veterans(save: LeagueSave): Set<string> {
  const now = save.seasonNo ?? 1;
  return new Set((save.history ?? []).filter((h) => h.n < now).flatMap((h) => (h.players ?? []).map((p) => p.person)));
}

export function isRookie(card: Card | undefined, save: LeagueSave): boolean {
  if (!card) return false;
  const first = card.dyn ? !!card.dyn.gen && (card.age ?? 99) <= 26 : !!card.bio?.debut && card.bio.debut === card.year;
  return first && !veterans(save).has(card.person);
}

const momentId = (save: LeagueSave, person: string, kind: MomentKind) => `${save.id}:${person}:${kind}`;
const has = (save: LeagueSave, person: string, kind: MomentKind) => (save.moments ?? []).some((m) => m.person === person && m.kind === kind);

/**
 * The firsts on one game day: `before` and `after` are the season state around
 * the day, `games` that day's results. Only clubs run by people get moments.
 */
export function firstsOfDay(save: LeagueSave, pool: Pool, before: SeasonState, after: SeasonState, games: { g: GameSummary; r: GameResult }[]): { moments: Moment[]; news: NewsItem[] } {
  const people = new Set(save.clubs.filter((c) => c.human).map((c) => c.id));
  if (!people.size) return { moments: [], news: [] };
  const n = save.seasonNo ?? 1;
  const club = (id: string) => save.clubs.find((c) => c.id === id);
  const name = (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? cardLabel(c) : "?"; };
  const out: Moment[] = [];
  const news: NewsItem[] = [];
  const where = (id: string) => games.find(({ r }) => r.away.batting.some((b) => b.id === id) || r.home.batting.some((b) => b.id === id) || r.away.pitching.some((p) => p.id === id) || r.home.pitching.some((p) => p.id === id));
  const add = (id: string, kind: MomentKind, text: (vs: string, day: number) => string) => {
    const clubId = id.slice(id.indexOf("@") + 1);
    if (!people.has(clubId)) return;
    const card = pool.byId.get(cardIdOf(id));
    if (!card || !isRookie(card, save) || has(save, card.person, kind) || out.some((m) => m.person === card.person && m.kind === kind)) return;
    const gm = where(id);
    if (!gm) return;
    const vs = gm.g.home === clubId ? gm.g.away : gm.g.home;
    const m: Moment = { id: momentId(save, card.person, kind), kind, person: card.person, card: id, club: clubId, season: n, day: gm.g.day, vs, text: text(club(vs)?.name ?? "?", gm.g.day) };
    out.push(m);
    news.push({ day: gm.g.day, kind: "milestone", clubs: [clubId, vs], text: m.text });
  };
  for (const [id, b] of Object.entries(after.bat)) {
    const was = before.bat[id];
    if ((b.H ?? 0) > 0 && !(was?.H)) add(id, "hit", (vs) => `First hit! Rookie ${name(id)} of the ${club(id.slice(id.indexOf("@") + 1))?.name} gets his first in the league, against the ${vs}.`);
    if ((b.HR ?? 0) > 0 && !(was?.HR)) add(id, "hr", (vs) => `First home run! Rookie ${name(id)} goes deep for the first time, against the ${vs}.`);
  }
  for (const [id, p] of Object.entries(after.pit)) {
    const was = before.pit[id];
    if ((p.W ?? 0) > 0 && !(was?.W)) add(id, "win", (vs) => `First win! Rookie ${name(id)} picks up his first, against the ${vs}.`);
    if ((p.SO ?? 0) > 0 && !(was?.SO)) add(id, "k", (vs) => `First strikeout for rookie ${name(id)}, against the ${vs}.`);
  }
  return { moments: out, news };
}

/** A call-up from the reserve: the moment, to add to the save. */
export function callUpMoment(save: LeagueSave, pool: Pool, clubIdx: number, cardId: string): Moment | null {
  const card = pool.byId.get(cardIdOf(cardId));
  const club = save.clubs[clubIdx];
  if (!card || !club || has(save, card.person, "callup")) return null;
  const day = save.season?.games.at(-1)?.day ?? 0;
  return { id: momentId(save, card.person, "callup"), kind: "callup", person: card.person, card: `${cardIdOf(cardId)}@${club.id}`, club: club.id, season: save.seasonNo ?? 1, day, text: `Called up: the ${club.name} bring up ${cardLabel(card)}${card.age ? `, ${card.age}` : ""}.` };
}
