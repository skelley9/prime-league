/** The player list (D-198): a spot on the roster lists who can fill it, whatever the list was showing before. */
import { describe, expect, it } from "vitest";
import { isHitter, isPitcher, paceOuts, pacePa, Pool, type Card } from "@prime/draft";
import { loadPool } from "@prime/draft/node";
import { fromPreset } from "@prime/league";
import { blankQuery, browse, forSlot, forSpot, remedy, viewFor, type Query } from "../src/game/browse.js";
import { COL, HITTING_KEYS, PITCHING_KEYS, SAMPLE, VIEWS } from "../src/game/columns.js";
import type { ClubSave } from "../src/game/model.js";
import { fits, slotsFor } from "../src/game/rules.js";

const loaded = loadPool("season");

describe.skipIf(!loaded)("the player list", () => {
  const s = fromPreset("standard", "List League"), slots = slotsFor(s);
  const pool = loaded ? new Pool(loaded.pool.cards.filter((c) => (c.pa ?? 0) >= 50 || (c.ip ?? 0) >= 25), loaded.pool.teams) : (null as unknown as Pool);
  const list = (q: Query, slot = slots[0]!) => { const only = forSlot(slot); return browse(pool, forSpot(q, only.role), { scouting: s.draft.scouting, only }); };

  it("lists everyone who can fill a spot, and nobody else, straight from a new list", () => {
    for (const slot of slots) {
      const r = list(blankQuery(), slot), found = new Set(r.cards.map((c) => c.id));
      const can = pool.cards.filter((c) => fits(c, slot));
      expect(found.size, slot.label).toBe(can.length);
      expect(can.every((c) => found.has(c.id)), slot.label).toBe(true);
    }
    // The first look at a starter's spot: real starters, best ERA+ first, in pitching columns.
    const sp = slots.find((x) => x.group === "rotation")!, q = forSpot(blankQuery(), "pitcher"), r = list(blankQuery(), sp);
    expect([q.view, q.sort, q.dir]).toEqual(["keyp", "eraPlus", "desc"]);
    expect(r.cards.length).toBeGreaterThan(10_000);
    const top = r.cards.slice(0, 50), plus = top.map((c) => c.pline!.eraPlus!);
    expect(top.every((c) => (c.ip ?? 0) >= SAMPLE.ip)).toBe(true);
    expect(plus).toEqual([...plus].sort((a, b) => b - a));
    expect(list({ ...blankQuery(), text: "Mathewson 1908" }, sp).cards.map((c) => c.name)).toEqual(["Christy Mathewson"]);
  });

  it("drops the filters that say nothing about the spot's kind of player, and keeps them for later", () => {
    const sluggers: Query = { ...blankQuery(), view: "bat", sort: "hr", minPA: 300, bats: ["L"], pos: "LF", yearMin: 1961, rules: [{ key: "hr", op: ">=", value: 30 }, { key: "salary", op: "<=", value: 20 }] };
    const sp = slots.find((x) => x.group === "rotation")!, left = slots.find((x) => x.pos === "LF")!;
    const arms = list(sluggers, sp).cards;
    expect(arms.length).toBeGreaterThan(5_000);
    expect(arms.every((c) => isPitcher(c) && c.year >= 1961 && c.salary <= 20)).toBe(true);
    const q = forSpot(sluggers, "pitcher");
    expect([q.view, q.sort]).toEqual(["pit", "eraPlus"]);
    // Back to a hitter's spot: the same search as before.
    const bats = list(sluggers, left).cards;
    expect(bats.length).toBeGreaterThan(0);
    expect(bats.every((c: Card) => isHitter(c) && c.bats === "L" && (c.pa ?? 0) >= 300 && (c.line?.hr ?? 0) >= 30 && c.year >= 1961)).toBe(true);
    expect([forSpot(sluggers, "hitter").view, forSpot(sluggers, "hitter").sort]).toEqual(["bat", "hr"]);
    // A pitching search does the same to a hitter's spot.
    const aces: Query = { ...blankQuery(), role: "pitcher", view: "pitx", sort: "so9", minIP: 162, throws: ["L"], rules: [{ key: "so9", op: ">=", value: 8 }] };
    expect(list(aces, left).cards.length).toBe(pool.cards.filter((c) => fits(c, left)).length);
  });

  it("opens a roster that fails a check on the swap that mends it", () => {
    // A roster signed by hand, spot by spot, the way that comes up short: great rates, short seasons.
    const cap = 200, club = { slots: {} as Record<string, string> } as ClubSave, used = new Set<string>();
    const sign = (id: string, ok: (c: Card) => boolean) => {
      const slot = slots.find((x) => x.id === id)!, c = list(blankQuery(), slot).cards.find((x) => !used.has(x.person) && ok(x))!;
      used.add(c.person); club.slots[id] = c.id; return c;
    };
    for (const x of slots) sign(x.id, (c) => c.salary < 7.5 && (forSlot(x).role === "pitcher" ? paceOuts(c) < 3 * 95 : pacePa(c) < 340));
    const cards = () => Object.values(club.slots).map((id) => pool.byId.get(id)!);
    const pay = () => cards().reduce((t, c) => t + c.salary, 0), ip = () => cards().filter(isPitcher).reduce((t, c) => t + paceOuts(c), 0) / 3, pa = () => cards().filter(isHitter).reduce((t, c) => t + pacePa(c), 0);
    // Tapping the button and taking the first man listed, again and again, gets there, under the cap all the way.
    const mend = (key: "ip" | "pa", short: () => number) => {
      let swaps = 0;
      for (; short() > 0 && swaps < 13; swaps++) {
        const fix = remedy({ key, by: short() }, club, slots, pool)!, slot = slots.find((x) => x.id === fix.slot)!, only = forSlot(slot), was = pool.byId.get(club.slots[slot.id]!)!;
        const people = new Set(cards().map((c) => c.person)), before = short();
        const found = browse(pool, forSpot({ ...blankQuery(), ...fix.ask }, only.role), { scouting: "stats", only, room: cap - pay() + was.salary, exclude: people }).cards;
        club.slots[slot.id] = found[0]!.id;
        expect(short(), `${key}, swap ${swaps + 1}`).toBeLessThan(before);
        expect(pay()).toBeLessThanOrEqual(cap + 1e-9);
      }
      return swaps;
    };
    expect(1200 - ip()).toBeGreaterThan(200);
    expect(4800 - pa()).toBeGreaterThan(200);
    expect(mend("ip", () => 1200 - ip())).toBeLessThanOrEqual(4);
    expect(mend("pa", () => 4800 - pa())).toBeLessThanOrEqual(6);
    // Over the cap by $5M: not the star, but the smallest contract that covers it with room for his replacement.
    const rich = sign("SS", (c) => c.salary > 30), fix = remedy({ key: "payroll", by: 5 }, club, slots, pool)!, out = pool.byId.get(club.slots[fix.slot]!)!;
    expect(out.salary).toBeGreaterThanOrEqual(8);
    expect(out.salary).toBeLessThan(rich.salary);
    // Nothing to swap when the answer is to sign somebody, or to look elsewhere.
    expect(remedy({ key: "roster", by: 3 }, club, slots, pool)).toBeNull();
    expect(remedy(undefined, club, slots, pool)).toBeNull();
    expect(remedy({ key: "ip", by: 100 }, { ...club, slots: {} }, slots, pool)).toBeNull();
  });

  it("has columns for both kinds of player behind every tab, sorted by one of them", () => {
    for (const v of VIEWS) for (const role of ["hitter", "pitcher"] as const) {
      const shown = viewFor({ ...blankQuery(), view: v.id, sort: v.sort }, role), w = VIEWS.find((x) => x.id === shown.view)!;
      expect(!w.role || w.role === role, `${v.id} for a ${role}`).toBe(true);
      expect(w.cols.includes(shown.sort) && COL.has(shown.sort), `${v.id} for a ${role}`).toBe(true);
    }
    expect([...HITTING_KEYS].some((k) => PITCHING_KEYS.has(k))).toBe(true); // the overall rating is in both
  });
});
