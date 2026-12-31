import { describe, expect, it } from "vitest";
import { arrivals, inbox, onClock, waiting, type Trade } from "../src/game/inbox.js";
import type { LeagueSave } from "../src/game/model.js";

const trade = (id: string, from: string, to: string, status: Trade["status"], extra: Partial<Trade> = {}): Trade => ({ id, kind: "trade", at: 1, day: 3, from, to, give: [], get: [], cash: 0, status, rev: 1, objections: [], ...extra });
const league = (tx: Trade[], tradeReview: "none" | "commissioner" | "vote" = "vote", phase: LeagueSave["phase"] = "season"): LeagueSave => ({
  id: "L", phase, tx, online: { id: "L", code: "ABC234", owner: "ann", version: 1 }, settings: { moves: { tradeReview } },
  clubs: [{ id: "a", name: "Owls", human: true, uid: "ann" }, { id: "b", name: "Foghorns", human: true, uid: "bo" }, { id: "c", name: "Dabbers", human: true, uid: "cy" }, { id: "d", name: "Robots", human: false }],
}) as unknown as LeagueSave;

describe("what's waiting for a manager (D-191)", () => {
  it("an offer waits for the club it was made to, and nobody else", () => {
    const s = league([trade("t", "a", "b", "offered")]);
    expect(inbox(s, "bo").offers.map((t) => t.id)).toEqual(["t"]);
    expect(waiting(inbox(s, "bo"))).toBe(1);
    expect(waiting(inbox(s, "ann"))).toBe(0);
    expect(waiting(inbox(s, "cy"))).toBe(0);
    // Once the season is over there is nothing left to answer.
    expect(waiting(inbox(league([trade("t", "a", "b", "offered")], "vote", "post"), "bo"))).toBe(0);
  });

  it("the commissioner approves; a league vote only shows the others, until they object", () => {
    const t = trade("t", "a", "b", "review");
    expect(inbox(league([t], "commissioner"), "ann").approve).toHaveLength(1);
    expect(inbox(league([t], "commissioner"), "bo").approve).toHaveLength(0);
    const vote = inbox(league([t]), "cy");
    expect(vote.vote).toHaveLength(1);
    expect(waiting(vote)).toBe(0);
    expect(inbox(league([t]), "bo").vote).toHaveLength(0);
    expect(inbox(league([{ ...t, objections: ["c"] }]), "cy").vote).toHaveLength(0);
  });

  it("says what a newer copy brings: an offer, an answer, a trade that went through or fell apart", () => {
    const say = (was: Trade[], now: Trade[], uid: string, how: "none" | "commissioner" | "vote" = "vote") => arrivals(league(was, how), league(now, how), uid);
    expect(say([], [trade("t", "a", "b", "offered")], "bo")).toEqual(["The Owls offer you a trade: it's on Moves."]);
    expect(say([], [trade("t", "a", "b", "offered")], "cy")).toEqual([]);
    const offered = [trade("t", "a", "b", "offered")], review = [trade("t", "a", "b", "review")];
    expect(say(offered, [trade("t", "a", "b", "accepted")], "ann")).toEqual(["The Foghorns said yes: the trade is done."]);
    expect(say(offered, [trade("t", "a", "b", "declined")], "ann")).toEqual(["The Foghorns said no to your offer."]);
    expect(say(offered, review, "ann")).toEqual(["The Foghorns said yes. The trade is under review."]);
    expect(say(review, [trade("t", "a", "b", "accepted")], "ann")).toEqual(["Your trade with the Foghorns went through."]);
    expect(say(review, [trade("t", "a", "b", "accepted")], "bo")).toEqual(["Your trade with the Owls went through."]);
    expect(say(review, [trade("t", "a", "b", "vetoed", { note: "Vetoed: 2 managers objected." })], "bo")).toEqual(["Your trade with the Owls is off. Vetoed: 2 managers objected."]);
    expect(say(offered, [trade("t", "a", "b", "withdrawn")], "bo")).toEqual(["The Owls took their offer back."]);
    expect(say([trade("u", "b", "c", "offered")], [trade("u", "b", "c", "review")], "ann", "commissioner")).toEqual(["The Foghorns and the Dabbers agreed on a trade: it needs your OK on Moves."]);
    expect(say(review, review, "bo")).toEqual([]);
    // A league vote: everybody else hears of it once, in time to object (D-200).
    expect(say(offered, review, "cy")).toEqual(["The Owls and the Foghorns agreed on a trade. You can object on Moves before the next game day."]);
    expect(say(review, review, "cy")).toEqual([]);
    expect(say(offered, review, "cy", "commissioner")).toEqual([]);
  });

  it("says when a seat or the commissioner's job changes hands, and when everybody is ready (D-192)", () => {
    const build = (over: (s: LeagueSave) => void = () => {}) => { const s = structuredClone(league([], "vote", "build")); over(s); return s; };
    const was = build((s) => { s.clubs[2] = { ...s.clubs[2]!, uid: undefined, human: false }; });
    // A friend comes in: the others hear it, the friend doesn't.
    expect(arrivals(was, build((s) => { s.clubs[2]!.manager = "Cy"; }), "ann")).toEqual(["Cy runs the Dabbers now."]);
    expect(arrivals(was, build((s) => { s.clubs[2]!.manager = "Cy"; }), "cy")).toEqual([]);
    // The commissioner opened a seat: its manager hears it.
    expect(arrivals(build(), was, "cy")).toEqual(["You don't run the Dabbers any more: the commissioner opened the seat."]);
    expect(arrivals(build(), was, "bo")).toEqual([]);
    // A new commissioner.
    expect(arrivals(build(), build((s) => { s.online!.owner = "bo"; }), "bo")).toEqual(["You're the commissioner now: you start the season, play the days and open seats."]);
    // The last friend is done: only the commissioner hears it.
    const near = build((s) => { s.clubs[1]!.ready = true; }), all = build((s) => { s.clubs[1]!.ready = true; s.clubs[2]!.ready = true; });
    expect(arrivals(near, all, "ann")).toEqual(["Everyone else is done drafting. When your club is ready too, start the season."]);
    const mine = (s: LeagueSave) => { const x = structuredClone(s); x.clubs[0]!.ready = true; return x; };
    expect(arrivals(mine(near), mine(all), "ann")).toEqual(["Everyone is done drafting: start the season whenever you like."]);
    expect(arrivals(near, all, "bo")).toEqual([]);
    expect(arrivals(all, all, "ann")).toEqual([]);
  });

  it("the rookie draft tells a manager when the pick comes to them, once (D-194)", () => {
    const draft = (picks: (string | null)[], phase: LeagueSave["phase"] = "build") => { const s = structuredClone(league([], "vote", phase)); s.dyn = { draft: { order: ["b", "a", "d", "b"], picks, class: [], season: 2 } } as unknown as LeagueSave["dyn"]; return s; };
    expect(onClock(draft([]), "bo")).toEqual({ pick: 1, of: 4, club: "b" });
    expect(onClock(draft([]), "ann")).toBeNull();
    expect(onClock(draft(["x"]), "ann")).toEqual({ pick: 2, of: 4, club: "a" });
    // The CPU's pick is nobody's, a full board is over, and so is the draft once the season is on.
    for (const uid of ["ann", "bo", "cy"]) expect(onClock(draft(["x", "y"]), uid)).toBeNull();
    expect(onClock(draft(["x", "y", "z", null]), "bo")).toBeNull();
    expect(onClock(draft([], "season"), "bo")).toBeNull();
    // Heard when the pick arrives, and not again while it stays.
    expect(arrivals(draft(["x"]), draft(["x", "y", "z"]), "bo")).toEqual(["You're on the clock in the rookie draft: pick 4 of 4."]);
    expect(arrivals(draft(["x", "y", "z"]), draft(["x", "y", "z"]), "bo")).toEqual([]);
    expect(arrivals(draft(["x"]), draft(["x", "y", "z"]), "ann")).toEqual([]);
  });

  it("Opening Day says what the scouts did to your roster, and nothing else (D-193)", () => {
    const was = league([], "vote", "build"), now = structuredClone(was);
    now.phase = "season";
    now.news = [
      { day: 0, kind: "league", text: "The scouts fill 2 open spots on the Dabbers' roster for Opening Day: X and Y.", clubs: [now.clubs[2]!.id] },
      { day: 0, kind: "league", text: "Bo takes over the Beans.", clubs: [now.clubs[1]!.id] },
    ];
    expect(arrivals(was, now, "bo")).toEqual([`Play ball! The ${now.name} season has started.`]);
    expect(arrivals(was, now, "cy")).toEqual([`Play ball! The ${now.name} season has started. The scouts fill 2 open spots on the Dabbers' roster for Opening Day: X and Y.`]);
  });
});
