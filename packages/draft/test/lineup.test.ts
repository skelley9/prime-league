import { describe, expect, it } from "vitest";
import { autoFill } from "../src/autofill.js";
import { assignPositions, battingOrder } from "../src/lineup.js";
import { hitterProfile } from "../src/traits.js";
import { syntheticPool } from "./fixtures.js";

const pool = syntheticPool();
const lineup = autoFill({ pool, seed: "lineup" }).picks.filter((p) => p.slot.group === "lineup").map((p) => p.card);

describe("lineup", () => {
  it("assigns every position once and keeps players at their positions when it can", () => {
    const placed = assignPositions(lineup, { dh: true });
    expect(new Set(placed.map((p) => p.pos)).size).toBe(9);
    expect(placed.filter((p) => p.outOfPosition)).toHaveLength(0);
  });

  it("honors a locked position", () => {
    const dh = lineup.find((c) => c.pos !== "DH")!;
    const placed = assignPositions(lineup, { dh: true, locked: { [dh.id]: "DH" } });
    expect(placed.find((p) => p.card === dh)!.pos).toBe("DH");
  });

  it("every order style uses each hitter once; locked spots stay put", () => {
    for (const style of ["modern", "classic", "speed", "zipper", "real"] as const) {
      const o = battingOrder({ hitters: lineup, style, locked: { [lineup[4]!.id]: 9 }, seed: 1 });
      expect(new Set(o.map((x) => x.card.id)).size).toBe(9);
      expect(o[8]!.card).toBe(lineup[4]);
    }
  });

  it("The Book bats a top-three hitter 1st, 2nd and 4th", () => {
    const top3 = [...lineup].sort((a, b) => hitterProfile(b)!.woba - hitterProfile(a)!.woba).slice(0, 3);
    const o = battingOrder({ hitters: lineup, style: "modern", wildness: 0 });
    for (const s of [0, 1, 3]) expect(top3).toContain(o[s]!.card);
  });
});
