/**
 * What is waiting for a person in a league, and what just happened to them
 * (D-191). An offer from a friend is no use if nobody hears about it: the
 * header, the Season page and the Moves tab all read from here.
 */
import type { LeagueSave, Tx } from "./model.js";
import { commissioner, mineIds } from "../online/merge.js";

export type Trade = Extract<Tx, { kind: "trade" }>;

export interface Inbox {
  /** Offers to a club of theirs that need a yes or a no. */
  offers: Trade[];
  /** Agreed trades waiting for them as the commissioner. */
  approve: Trade[];
  /** Agreed trades between other clubs that they can still object to in a league vote. */
  vote: Trade[];
}

const trades = (s: LeagueSave) => (s.tx ?? []).filter((x): x is Trade => x.kind === "trade");
const nameOf = (s: LeagueSave, id: string) => s.clubs.find((c) => c.id === id)?.name ?? "other club";

export function inbox(s: LeagueSave, uid: string | null | undefined): Inbox {
  if (s.phase !== "season") return { offers: [], approve: [], vote: [] };
  const mine = mineIds(s, uid), all = trades(s), how = s.settings.moves.tradeReview;
  const others = (t: Trade) => !mine.has(t.from) && !mine.has(t.to);
  return {
    offers: all.filter((t) => t.status === "offered" && mine.has(t.to)),
    approve: how === "commissioner" && commissioner(s, uid) ? all.filter((t) => t.status === "review") : [],
    vote: how === "vote" && mine.size ? all.filter((t) => t.status === "review" && others(t) && !t.objections.some((c) => mine.has(c))) : [],
  };
}

/** How many things need an answer (a league vote is there to look at, not a chore). */
export const waiting = (b: Inbox) => b.offers.length + b.approve.length;

/** What a newer copy of a league brings this person, most personal first: offers, and how their own trades went. */
export function arrivals(was: LeagueSave, now: LeagueSave, uid: string | null | undefined): string[] {
  const mine = mineIds(now, uid), before = new Map(trades(was).map((t) => [t.id, t.status]));
  const out: string[] = [];
  for (const t of trades(now)) {
    if (before.get(t.id) === t.status) continue;
    const from = nameOf(now, t.from), to = nameOf(now, t.to);
    if (mine.has(t.to) && !mine.has(t.from)) {
      if (t.status === "offered") out.push(`The ${from} offer you a trade: it's on Moves.`);
      else if (t.status === "accepted") out.push(`Your trade with the ${from} went through.`);
      else if (t.status === "vetoed" || t.status === "failed") out.push(`Your trade with the ${from} is off. ${t.note ?? ""}`.trim());
      else if (t.status === "withdrawn" && before.has(t.id)) out.push(`The ${from} took their offer back.`);
    } else if (mine.has(t.from) && !mine.has(t.to)) {
      if (t.status === "accepted") out.push(before.get(t.id) === "review" ? `Your trade with the ${to} went through.` : `The ${to} said yes: the trade is done.`);
      else if (t.status === "review") out.push(`The ${to} said yes. The trade is under review.`);
      else if (t.status === "declined") out.push(`The ${to} said no to your offer.`);
      else if (t.status === "vetoed" || t.status === "failed") out.push(`Your trade with the ${to} is off. ${t.note ?? ""}`.trim());
    } else if (t.status === "review" && inbox(now, uid).approve.some((x) => x.id === t.id)) out.push(`The ${from} and the ${to} agreed on a trade: it needs your OK on Moves.`);
  }
  return out;
}
