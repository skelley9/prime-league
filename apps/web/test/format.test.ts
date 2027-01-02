import { describe, expect, it } from "vitest";
import { COL, fmt } from "../src/game/columns.js";
import { fmtIp, rate3, surname, whole } from "../src/game/format.js";

describe("how baseball writes its numbers", () => {
  it("innings in thirds, averages without the zero", () => {
    expect([0, 1, 40, 1057].map(fmtIp)).toEqual(["0.0", "0.1", "13.1", "352.1"]);
    expect(fmt(COL.get("ip")!, 352.33)).toBe("352.1");
    expect([0.3124, 1].map(rate3)).toEqual([".312", "1.000"]);
  });

  it("a record, a score and a count with its unit can't be split over two lines, and nothing else changes (D-204, D-208)", () => {
    expect(whole("2-for-4, 1 HR")).toBe("2-\u2060for-\u20604, 1\u00a0HR");
    expect(whole("Won 4-3, now 12-10 in the Akron-Canton Series")).toBe("Won 4-\u20603, now 12-\u206010 in the Akron-Canton Series");
    expect(whole("Babe Ruth 1927 hit 3 homers off Ed Walsh Jr. 1930.")).toBe("Babe Ruth\u00a01927 hit 3 homers off Ed Walsh Jr.\u00a01930.");
    expect(whole("3.0 IP, 2 H, 7 K")).toBe("3.0\u00a0IP, 2\u00a0H, 7\u00a0K");
  });

  it("calls a man what a scoreboard would (D-208)", () => {
    const names = ["Babe Ruth", "Ken Griffey Jr.", "Cal Ripken, Jr.", "Elly De La Cruz", "Andy Van Slyke", "Daniel Ponce de Leon", "Cool Papa Bell", "Ichiro Suzuki", "José Ramírez", "Pelé"];
    expect(names.map(surname)).toEqual(["Ruth", "Griffey", "Ripken", "De La Cruz", "Van Slyke", "Ponce de Leon", "Bell", "Suzuki", "Ramírez", "Pelé"]);
  });
});
