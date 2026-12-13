import { describe, expect, it } from "vitest";
import { NEUTRAL } from "@prime/parks";
import { applyPlace, orientFor, siteIn, windToward } from "../src/game/place.js";
import type { Place } from "../src/game/model.js";

const denver: Place = { kind: "town", name: "Denver", state: "CO", lat: 39.7, lon: -105, elev: 5280, temp: 70, humidity: 40, windMph: 6, windFrom: 200 };
const boston: Place = { kind: "town", name: "Boston", state: "MA", lat: 42.4, lon: -71, elev: 20, temp: 68, humidity: 70, windMph: 9, windFrom: 250 };

describe("one wind per park (D-127, D-128)", () => {
  it("orientFor turns the park so the town's wind blows where asked", () => {
    for (const toward of [-45, 0, 45, 90, 180, -135]) {
      const t = windToward(denver.windFrom, orientFor(denver.windFrom, toward));
      expect(((t - toward + 540) % 360) - 180).toBeCloseTo(0, 5);
    }
  });
  it("siteIn moves a park to a town: the town's air and strength, the same field direction", () => {
    const inDenver = applyPlace(structuredClone(NEUTRAL), denver, orientFor(denver.windFrom, -45));
    const moved = siteIn(inDenver, boston);
    expect(moved.altitude).toBe(20);
    expect(moved.humidity).toBe(70);
    expect(moved.wind.mph).toBe(9);
    expect(((moved.wind.toward - inDenver.wind.toward + 540) % 360) - 180).toBeCloseTo(0, 5);
    expect(moved.fence).toEqual(inDenver.fence);
  });
});
