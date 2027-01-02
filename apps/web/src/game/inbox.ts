/**
 * What is waiting for a person in a league, and what just happened to them
 * (D-191). An offer from a friend is no use if nobody hears about it: the
 * header, the Season page and the Moves tab all read from here.
 */
import { seasonNews, type LeagueSave, type Tx } from "./model.js";
import { commissioner, mineIds } from "../online/merge.js";
import { dayWords } from "./opening.js";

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

/** The rookie draft, when the pick on the clock belongs to one of this person's clubs (D-194). */
export function onClock(s: LeagueSave, uid: string | null | undefined): { pick: number; of: number; club: string } | null {
  const dr = s.phase === "build" ? s.dyn?.draft : undefined, club = dr?.order[dr.picks.length];
  return dr && club && mineIds(s, uid).has(club) ? { pick: dr.picks.length + 1, of: dr.order.length, club } : null;
}

/** Seats and jobs that changed hands (D-192): their own first, then friends coming in, then everybody being ready. */
function seatNews(was: LeagueSave, now: LeagueSave, uid: string): string[] {
  const out: string[] = [];
  if (was.online!.owner !== uid && now.online!.owner === uid) out.push("You're the commissioner now: you start the season, play the days and open seats.");
  const had = mineIds(was, uid), have = mineIds(now, uid);
  for (const c of now.clubs) if (had.has(c.id) && !have.has(c.id)) out.push(`You don't run the ${c.name} any more: the commissioner opened the seat.`);
  // The day the season starts was named, moved or dropped (D-209): everybody hears but the commissioner, whose doing it was.
  const day = now.opening?.at, before0 = was.opening?.at;
  if (was.phase === "build" && now.phase === "build" && now.online!.owner !== uid && day !== before0)
    out.push(day === undefined ? "Opening Day has no date any more: the commissioner starts the season when everyone's ready." : `Opening Day ${before0 === undefined ? "is set for" : "has moved to"} ${dayWords(day)}.`);
  const before = new Map(was.clubs.map((c) => [c.id, c.uid]));
  const came = now.clubs.filter((c) => c.uid && c.uid !== uid && !before.get(c.id));
  if (came.length > 2) out.push(`${came.length} managers just joined.`);
  else for (const c of came) out.push(`${c.manager} runs the ${c.name} now.`);
  const set = (s: LeagueSave) => { const people = s.clubs.filter((c) => c.uid); return s.phase === "build" && people.length > 1 && people.every((c) => c.ready || c.uid === uid); };
  if (now.online!.owner === uid && set(now) && !set(was)) out.push(now.clubs.some((c) => c.uid === uid && !c.ready) ? "Everyone else is done drafting. When your club is ready too, start the season." : "Everyone is done drafting: start the season whenever you like.");
  // The season opened (D-193): what the scouts did to their own roster comes with it.
  if (was.phase === "build" && now.phase !== "build") {
    const did = seasonNews(now).filter((n) => n.day === 0 && n.text.startsWith("The scouts ") && n.clubs.length === 1 && have.has(n.clubs[0]!)).map((n) => n.text);
    out.push([`Play ball! The ${now.name} season has started.`, ...did].join(" "));
  }
  return out;
}

/** What a newer copy of a league brings this person, most personal first: offers, how their own trades went, and who came and went. */
export function arrivals(was: LeagueSave, now: LeagueSave, uid: string | null | undefined): string[] {
  const mine = mineIds(now, uid), before = new Map(trades(was).map((t) => [t.id, t.status]));
  const out: string[] = uid && was.online && now.online ? seatNews(was, now, uid) : [];
  const turn = onClock(now, uid);
  if (turn && was.online && onClock(was, uid)?.pick !== turn.pick) out.unshift(`You're on the clock in the rookie draft: pick ${turn.pick} of ${turn.of}.`);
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
    // The league votes on it: everybody else hears once, while there's still time to object (D-200).
    else if (t.status === "review" && inbox(now, uid).vote.some((x) => x.id === t.id)) out.push(`The ${from} and the ${to} agreed on a trade. You can object on Moves before the next game day.`);
  }
  // A signing that went through here and turned out to be too late there (D-194): a friend got to him first.
  const signed = new Set((was.tx ?? []).filter((t) => t.kind === "sign" && t.status !== "failed").map((t) => t.id));
  for (const t of now.tx ?? []) if (t.kind === "sign" && t.status === "failed" && mine.has(t.club) && signed.has(t.id)) out.push(`A signing of yours didn't go through. ${t.note ?? ""}`.trim());
  return out;
}
