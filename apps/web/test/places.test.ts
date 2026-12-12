import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compass, nearestPlace, parsePlaces, searchPlaces } from "../src/data/places.js";
import { applyPlace, windToward, windWords } from "../src/game/place.js";
import { project, unproject } from "../src/ui/usmap.js";
import { NEUTRAL } from "@prime/parks";

const file = resolve(__dirname, "../public/data/places.json");
const have = existsSync(file);

describe("wind on the field", () => {
  it("turns a compass wind into a field direction", () => {
    // Park faces east-northeast (60): a wind from the west-southwest (240) blows straight out.
    expect(windToward(240, 60)).toBe(0);
    // From the south (180) toward north (0): out to left for a park facing 45.
    expect(windToward(180, 45)).toBe(-45);
    expect(windToward(60, 60)).toBe(180);
    expect(windWords(0, 0)).toBe("Still air");
    expect(windWords(-45, 3)).toContain("out to left");
    expect(compass(225)).toBe("SW");
  });
  it("puts a place's air into a park", () => {
    const s = applyPlace(structuredClone(NEUTRAL), { kind: "custom", name: "X", lat: 0, lon: 0, elev: 5280, temp: 80, humidity: 30, windMph: 4, windFrom: 270 }, 90);
    expect(s.altitude).toBe(5280);
    expect(s.wind).toEqual({ mph: 4, toward: 0 });
  });
});

describe("map projection", () => {
  it("round-trips the lower 48, Alaska and Hawaii", () => {
    for (const [la, lo] of [[39.74, -104.99], [61.2, -149.9], [21.3, -157.85], [25.77, -80.2], [47.6, -122.3], [44.3, -68.2]] as const) {
      const [x, y] = project(la, lo);
      expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(960); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(560);
      const [a, b] = unproject(x, y);
      expect(a).toBeCloseTo(la, 1); expect(b).toBeCloseTo(lo, 1);
    }
  });
});

describe.skipIf(!have)("every U.S. town", () => {
  const P = have ? parsePlaces(JSON.parse(readFileSync(file, "utf8"))) : null!;
  it("covers the country", () => {
    expect(P.all.length).toBeGreaterThan(80000);
    expect(new Set(P.all.map((p) => p.state)).size).toBe(51);
    for (const p of P.all) {
      expect(p.temp).toBeGreaterThan(25); expect(p.temp).toBeLessThan(110);
      expect(p.humidity).toBeGreaterThanOrEqual(1); expect(p.humidity).toBeLessThanOrEqual(100);
      expect(p.elev).toBeGreaterThan(-300); expect(p.elev).toBeLessThan(12000);
      expect(p.windMph).toBeGreaterThanOrEqual(0); expect(p.windMph).toBeLessThan(25);
    }
  });
  it("finds towns by name, state and ZIP", () => {
    expect(searchPlaces(P, "chicago")[0]).toMatchObject({ name: "Chicago", state: "IL" });
    expect(searchPlaces(P, "springfield mo")[0]).toMatchObject({ name: "Springfield", state: "MO" });
    expect(searchPlaces(P, "Springfield, Massachusetts")[0]).toMatchObject({ name: "Springfield", state: "MA" });
    expect(searchPlaces(P, "90210")[0]).toMatchObject({ kind: "z", near: "Beverly Hills" });
    // New England towns are county subdivisions, not Census places.
    expect(searchPlaces(P, "brookline ma").length).toBeGreaterThan(0);
  });
  it("has the weather you'd expect", () => {
    const denver = searchPlaces(P, "denver co")[0]!;
    expect(denver.elev).toBeGreaterThan(5000); expect(denver.elev).toBeLessThan(5600);
    const phx = searchPlaces(P, "phoenix az")[0]!, sea = searchPlaces(P, "seattle wa")[0]!, mia = searchPlaces(P, "miami fl")[0]!;
    expect(phx.temp).toBeGreaterThan(sea.temp + 15);
    expect(phx.humidity).toBeLessThan(mia.humidity - 30);
    expect(nearestPlace(P, 41.88, -87.63)?.state).toBe("IL");
  });
});
