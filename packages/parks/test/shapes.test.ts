import { describe, expect, it } from "vitest";
import { fairArea, fenceAt, fieldSvg, NEUTRAL, parkFactors, type ParkSpec } from "../src/index.js";

const straight: ParkSpec = { ...NEUTRAL, name: "Flat walls", shape: { "lf-lcf": "straight", "lcf-cf": "straight", "cf-rcf": "straight", "rcf-rf": "straight" } };

describe("wall shapes (D-149)", () => {
  it("passes every fence point exactly, whatever the shape", () => {
    for (const shape of [undefined, straight.shape, { "lcf-cf": "step" as const }]) {
      expect(fenceAt(NEUTRAL.fence, -45, shape)).toBeCloseTo(330, 6);
      expect(fenceAt(NEUTRAL.fence, -22.5, shape)).toBeCloseTo(375, 6);
      expect(fenceAt(NEUTRAL.fence, 0, shape)).toBeCloseTo(400, 6);
    }
  });

  it("a straight wall cuts inside the curve: less room, more homers", () => {
    expect(fenceAt(NEUTRAL.fence, -11.25, straight.shape)).toBeLessThan(fenceAt(NEUTRAL.fence, -11.25));
    expect(fairArea(NEUTRAL.fence, straight.shape)).toBeLessThan(fairArea(NEUTRAL.fence));
    const f = parkFactors(straight, { limit: "off" });
    expect(f.named.HR).toBeGreaterThan(1.0);
    for (const x of f.pf) expect(Number.isFinite(x) && x > 0).toBe(true);
  });

  it("a step holds the first point's depth to the jog, then the second's", () => {
    const shape = { "lcf-cf": "step" as const };
    expect(fenceAt(NEUTRAL.fence, -15, shape)).toBeGreaterThan(370);
    expect(fenceAt(NEUTRAL.fence, -15, shape)).toBeLessThan(380);
    expect(fenceAt(NEUTRAL.fence, -5, shape)).toBeGreaterThan(395);
  });

  it("draws", () => {
    expect(fieldSvg(straight).length).toBeGreaterThan(1000);
    expect(fieldSvg({ ...NEUTRAL, shape: { "cf-rcf": "step" } }).length).toBeGreaterThan(1000);
  });
});
