/**
 * The next game for a person's club (D-199): who they meet, where, how the two
 * have done against each other, and the pitchers who would start it if nothing
 * changes, named by the rule the games themselves are played by.
 */
import type { Card, Pool } from "@prime/draft";
import { cardIdOf, probableStarters, type SeasonState } from "@prime/season";
import { homeClub, mineIds } from "../online/merge.js";
import { clubRoster, nextPostDay, nextPostGames, scopePlan } from "./league.js";
import type { ClubSave, LeagueSave } from "./model.js";

/** A pitcher as the season knows him (`who` is the club's own copy, "id@club") and his card. */
export interface Starter { who: string; card: Card }

export interface NextGame {
  us: ClubSave;
  them: ClubSave;
  home: boolean;
  /** Game day of the season, 0-based. */
  day: number;
  /** Game days that come first: 0 when it's played the next time the league plays. */
  wait: number;
  /** Ours and theirs; null when a staff is in the middle of a change. */
  starters: [Starter | null, Starter | null];
  /** Games between the two so far, from our side: this season's, or this series'. */
  met: { w: number; l: number };
  series?: { round: number; game: number; bestOf: number };
}

export function nextGame(save: LeagueSave, pool: Pool, uid: string | null | undefined): NextGame | null {
  const i = homeClub(save, uid), us = save.clubs[i];
  if (!us || !mineIds(save, uid).has(us.id)) return null;

  const starter = (st: SeasonState, club: ClubSave, days: number[]): Starter | null => {
    const roster = clubRoster(save, club, pool), ids = new Set(roster.map((c) => c.id)), depth = st.depth[st.clubs.indexOf(club.id)];
    if (!depth?.rotation.length || ![...depth.rotation, ...depth.bullpen.map((b) => b.id)].every((id) => ids.has(id))) return null;
    const who = probableStarters(st, { id: club.id, roster, plan: scopePlan(club) }, days).at(-1)!, card = pool.byId.get(cardIdOf(who));
    return card ? { who, card } : null;
  };

  if (save.phase === "post" && save.post) {
    const g = nextPostGames(save).find((x) => x.home === i || x.away === i);
    if (!g) return null;
    const x = g.series, them = save.clubs[x.a === i ? x.b : x.a]!, day = nextPostDay(save);
    return {
      us, them, home: g.home === i, day, wait: 0, starters: [starter(save.post.state, us, [day]), starter(save.post.state, them, [day])],
      met: x.a === i ? { w: x.winsA, l: x.winsB } : { w: x.winsB, l: x.winsA }, series: { round: x.round, game: g.game, bestOf: x.bestOf },
    };
  }

  const st = save.season;
  if (save.phase !== "season" || !st) return null;
  const ci = st.clubs.indexOf(us.id), left = st.schedule.slice(st.next), k = left.findIndex((g) => g.away === ci || g.home === ci), g = left[k];
  if (!g) return null;
  const foe = g.home === ci ? g.away : g.home, them = save.clubs.find((c) => c.id === st.clubs[foe])!;
  // A club with games to play before this one uses up a starter in each.
  const days = (club: number) => left.slice(0, k + 1).filter((x) => x.away === club || x.home === club).map((x) => x.day);
  const met = { w: 0, l: 0 };
  for (const x of st.games) {
    if (!(x.home === us.id && x.away === them.id) && !(x.home === them.id && x.away === us.id)) continue;
    const by = (x.homeRuns - x.awayRuns) * (x.home === us.id ? 1 : -1);
    if (by > 0) met.w++; else if (by < 0) met.l++;
  }
  return {
    us, them, home: g.home === ci, day: g.day, wait: new Set(left.slice(0, k).map((x) => x.day).filter((d) => d < g.day)).size,
    starters: [starter(st, us, days(ci)), starter(st, them, days(foe))], met,
  };
}
