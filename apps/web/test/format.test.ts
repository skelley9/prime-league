import { describe, expect, it } from "vitest";
import { COL, fmt } from "../src/game/columns.js";
import { fmtIp, rate3, whole } from "../src/game/format.js";

describe("how baseball writes its numbers", () => {
  it("innings in thirds, averages without the zero", () => {
    expect([0, 1, 40, 1057].map(fmtIp)).toEqual(["0.0", "0.1", "13.1", "352.1"]);
    expect(fmt(COL.get("ip")!, 352.33)).toBe("352.1");
    expect([0.3124, 1].map(rate3)).toEqual([".312", "1.000"]);
  });

  it("a record and a score can't be split over two lines, and nothing else changes (D-204)", () => {
    expect(whole("2-for-4, 1 HR")).toBe("2-\u2060for-\u20604, 1 HR");
    expect(whole("Won 4-3, now 12-10 in the Akron-Canton Series")).toBe("Won 4-\u20603, now 12-\u206010 in the Akron-Canton Series");
    expect(whole("Babe Ruth 1927 hit 3 homers off Ed Walsh Jr. 1930.")).toBe("Babe Ruth\u00a01927 hit 3 homers off Ed Walsh Jr.\u00a01930.");
  });
});
