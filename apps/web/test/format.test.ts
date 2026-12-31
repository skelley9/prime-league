import { describe, expect, it } from "vitest";
import { COL, fmt } from "../src/game/columns.js";
import { fmtIp, rate3 } from "../src/game/format.js";

describe("how baseball writes its numbers", () => {
  it("innings in thirds, averages without the zero", () => {
    expect([0, 1, 40, 1057].map(fmtIp)).toEqual(["0.0", "0.1", "13.1", "352.1"]);
    expect(fmt(COL.get("ip")!, 352.33)).toBe("352.1");
    expect([0.3124, 1].map(rate3)).toEqual([".312", "1.000"]);
  });
});
