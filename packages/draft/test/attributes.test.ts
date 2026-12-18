import { describe, expect, it } from "vitest";
import { attributes, buildAttrScale, pctOf } from "../src/index.js";
import { loadPool } from "../src/node.js";

describe("0-100 ratings (D-147)", () => {
  it("reads a quantile table as a 1-99 percentile", () => {
    const t = Array.from({ length: 101 }, (_, i) => i / 100);
    expect(pctOf(0.5, t)).toBe(50);
    expect(pctOf(-1, t)).toBe(1);
    expect(pctOf(2, t)).toBe(99);
    expect(pctOf(0.735, t)).toBe(74);
  });
});

const pool = loadPool("season");
describe.skipIf(!pool)("0-100 ratings on the real pool", () => {
  // the body runs at collection even when skipped: no data build on CI, so guard it
  const cards = pool?.pool.cards ?? [];
  const scale = pool ? buildAttrScale(cards) : (null as never);
  const find = (id: string) => { const c = cards.find((x) => x.id === id); expect(c, id).toBeDefined(); return attributes(c!, scale); };

  it("puts famous skills where anyone would", () => {
    expect(find("ruthba01-1927").power).toBeGreaterThanOrEqual(97);
    expect(find("bondsba01-2004").eye).toBeGreaterThanOrEqual(98);
    expect(find("gwynnto01-1994").avoidK).toBeGreaterThanOrEqual(95);
    expect(find("gwynnto01-1994").hit).toBeGreaterThanOrEqual(95);
    expect(find("suzukic01-2004").hit).toBeGreaterThanOrEqual(95);
    expect(find("henderi01-1982").steal).toBeGreaterThanOrEqual(97);
    expect(find("kingmda01-1979").avoidK).toBeLessThanOrEqual(25);
    expect(find("jonesan01-1998").glove).toBeGreaterThanOrEqual(97);
    expect(find("jeterde01-2005").glove).toBeLessThanOrEqual(20);
    expect(find("martipe02-2000").stuff).toBeGreaterThanOrEqual(97);
    expect(find("maddugr01-1997").control).toBeGreaterThanOrEqual(95);
  });

  it("spreads regulars across the scale: about half above 50", () => {
    const regs = cards.filter((c) => c.bat && c.pos !== "P" && (c.pa ?? 0) >= 300);
    const vals = regs.map((c) => attributes(c, scale).power!).filter((x) => x !== undefined);
    const mid = vals.filter((v) => v > 50).length / vals.length;
    expect(mid).toBeGreaterThan(0.45);
    expect(mid).toBeLessThan(0.55);
    expect(vals.filter((v) => v >= 90).length / vals.length).toBeGreaterThan(0.08);
  });
});
