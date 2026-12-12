import { describe, expect, it } from "vitest";
import { Rng } from "../src/index.js";

describe("Rng", () => {
  it("is deterministic per seed", () => {
    const a = new Rng("game-1");
    const b = new Rng("game-1");
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });
  it("differs across seeds", () => {
    const a = new Rng("game-1");
    const b = new Rng("game-2");
    let same = 0;
    for (let i = 0; i < 100; i++) if (a.next() === b.next()) same++;
    expect(same).toBeLessThan(2);
  });
  it("is uniform enough", () => {
    const r = new Rng(42);
    const bins = new Array(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) bins[Math.floor(r.next() * 10)]++;
    for (const b of bins) expect(Math.abs(b / n - 0.1)).toBeLessThan(0.005);
  });
  it("pins the stream so cross-platform replays stay identical", () => {
    const r = new Rng("prime-league");
    expect([r.nextU32(), r.nextU32(), r.nextU32()]).toMatchSnapshot();
  });
});
