import { describe, expect, it } from "vitest";
import {
  airDensity, ARCHETYPES, leagueFactors, fairArea, fenceAt, fieldSvg, fitName, NEUTRAL, parkFactors, playsLike, quirkOf, REAL_RANGE, roofOpen, runFactor, SECTORS,
  type ParkSpec, type RealPark,
} from "../src/index.js";
import { loadParkCatalog, parseCsv } from "../src/node.js";

const P = (o: Partial<ParkSpec>): ParkSpec => ({ ...NEUTRAL, ...o });
const shift = (d: number) => Object.fromEntries(SECTORS.map((s) => [s, NEUTRAL.fence[s] + d])) as ParkSpec["fence"];

describe("ballpark builder (D-095)", () => {
  it("the neutral park is exactly neutral", () => {
    const f = parkFactors(NEUTRAL);
    for (const x of [...f.pf, ...f.pfL, ...f.pfR]) expect(x).toBeCloseTo(1, 9);
    expect(f.runs).toBeCloseTo(1, 9);
    expect(f.clamped).toEqual([]);
  });

  it("the fence curve passes through its five points and the area grows with the fences", () => {
    for (const s of SECTORS) expect(fenceAt(NEUTRAL.fence, { lf: -45, lcf: -22.5, cf: 0, rcf: 22.5, rf: 45 }[s])).toBeCloseTo(NEUTRAL.fence[s], 9);
    expect(fairArea(shift(20))).toBeGreaterThan(fairArea(NEUTRAL.fence) * 1.1);
  });

  it("every lever moves the factors the right way, and only a little at a time", () => {
    const hr = (o: Partial<ParkSpec>) => parkFactors(P(o)).named.HR;
    expect(hr({ fence: shift(-10) })).toBeGreaterThan(1.15);
    expect(hr({ fence: shift(-10) })).toBeLessThan(1.35); // ~10 ft in: +15-35%, as real fence moves
    expect(hr({ fence: shift(10) })).toBeLessThan(0.87);
    expect(hr({ altitude: 5200 })).toBeGreaterThan(1.2); // ~27 ft of carry with neutral fences
    expect(hr({ altitude: 5200, humidor: true })).toBeLessThan(hr({ altitude: 5200 }));
    expect(hr({ temp: 90 })).toBeGreaterThan(hr({ temp: 60 }));
    expect(hr({ wind: { mph: 10, toward: 0 } })).toBeGreaterThan(1.2);
    expect(hr({ wind: { mph: 10, toward: 180 } })).toBeLessThan(0.85);
    // A dome ignores the weather.
    expect(hr({ roof: "dome", temp: 95, wind: { mph: 15, toward: 0 } })).toBeCloseTo(hr({ roof: "dome" }), 9);
    // A tall wall: fewer homers that way, more doubles.
    const wall = parkFactors(P({ wall: { ...NEUTRAL.wall, lf: 37, lcf: 37 } }));
    expect(wall.named.HR_R).toBeLessThan(wall.named.HR_L);
    expect(wall.named["2B"]).toBeGreaterThan(1.05);
    // Turf: more singles, doubles and triples; deep gaps: more triples.
    const turf = parkFactors(P({ surface: "turf" })).named;
    expect(turf["1B"]).toBeGreaterThan(1);
    expect(turf["3B"]).toBeGreaterThan(1.1);
    expect(parkFactors(P({ fence: { ...NEUTRAL.fence, lcf: 410, rcf: 410 } })).named["3B"]).toBeGreaterThan(1.2);
    // Thin air flattens breaking balls; foul ground ends at-bats.
    expect(parkFactors(P({ altitude: 5200 })).named.K).toBeLessThan(0.96); // toned down with the rest: this park hits the run ceiling
    expect(parkFactors(P({ foul: 1 })).runs).toBeLessThan(1);
  });

  it("a short right-field porch helps lefties; wind out to left helps righties", () => {
    const porch = parkFactors(P({ fence: { ...NEUTRAL.fence, rf: 300, rcf: 355 } })).named;
    expect(porch.HR_L).toBeGreaterThan(porch.HR_R);
    const wind = parkFactors(P({ wind: { mph: 10, toward: -40 } })).named;
    expect(wind.HR_R).toBeGreaterThan(wind.HR_L);
  });

  it("nothing plays beyond history, and the engine's factors agree with the run factor", () => {
    const wild = parkFactors(P({ fence: { lf: 250, lcf: 300, cf: 330, rcf: 300, rf: 250 }, wall: { lf: 3, lcf: 3, cf: 3, rcf: 3, rf: 3 }, altitude: 7500, temp: 100, wind: { mph: 20, toward: 0 } }));
    expect(wild.runs).toBeCloseTo(REAL_RANGE.R[1], 6);
    expect(runFactor(wild.pf)).toBeCloseTo(wild.runs, 9);
    expect(wild.clamped.map((c) => c.factor)).toContain("R");
    expect(wild.effects.some((e) => e.label.startsWith("Held to history"))).toBe(true);
    const tomb = parkFactors(P({ fence: { lf: 380, lcf: 470, cf: 510, rcf: 470, rf: 380 }, wall: { lf: 50, lcf: 50, cf: 50, rcf: 50, rf: 50 }, temp: 45, wind: { mph: 20, toward: 180 } }));
    expect(tomb.runs).toBeGreaterThanOrEqual(REAL_RANGE.R[0] - 1e-9);
    expect(tomb.runs).toBeLessThan(0.9);
    expect(tomb.clamped.map((c) => c.factor)).toContain("HR");
    for (const f of [wild, tomb]) {
      for (const [k, [lo, hi]] of Object.entries(REAL_RANGE)) {
        const v = f.named[k as keyof typeof REAL_RANGE];
        expect(v).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(v).toBeLessThanOrEqual(hi + 1e-9);
      }
    }
  });

  it("shapes like famous parks land near their real factors", () => {
    // A Coors-like park in the humidor era plays about 1.15-1.2 runs and homers.
    const coors = parkFactors(P({ fence: { lf: 347, lcf: 390, cf: 415, rcf: 375, rf: 350 }, wall: { lf: 8, lcf: 8, cf: 8, rcf: 14, rf: 14 }, altitude: 5200, temp: 78, humidity: 35, humidor: true })).named;
    expect(coors.R).toBeGreaterThan(1.12);
    expect(coors.HR).toBeGreaterThan(1.0);
    expect(coors.HR).toBeLessThan(1.35);
    expect(coors["3B"]).toBeGreaterThan(1.3);
    expect(coors.K).toBeLessThan(0.93);
    // A tall wall in a short left field: fewer homers for righties, more doubles.
    const wall = parkFactors(P({ fence: { lf: 310, lcf: 379, cf: 390, rcf: 380, rf: 302 }, wall: { lf: 37, lcf: 37, cf: 17, rcf: 5, rf: 4 }, altitude: 20, quirk: 0.3, foul: 0.25 })).named;
    expect(wall["2B"]).toBeGreaterThan(1.08);
    expect(wall.HR_R).toBeLessThan(0.85);
    expect(wall.R).toBeGreaterThan(0.9);
    expect(wall.R).toBeLessThan(1.06);
  });

  it("archetypes are distinct and none needs holding to history except on purpose", () => {
    const seen = new Set<string>();
    for (const a of ARCHETYPES) {
      const f = parkFactors(a.spec);
      const key = Object.values(f.named).map((x) => x.toFixed(2)).join(",");
      expect(seen.has(key), a.id).toBe(false);
      seen.add(key);
      expect(f.clamped.filter((c) => c.factor === "HR"), a.id).toEqual([]);
    }
  });

  it("draws an accessible SVG with every fence distance", () => {
    const svg = fieldSvg(ARCHETYPES[4]!.spec, { heat: true });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<title>");
    for (const s of SECTORS) expect(svg).toContain(`>${ARCHETYPES[4]!.spec.fence[s]}<`);
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it("a league's mild limit halves every effect; strength 0 is neutral", () => {
    const f = parkFactors(ARCHETYPES.find((a) => a.id === "bandbox")!.spec);
    const mild = leagueFactors(f, { limit: "mild" });
    expect(mild.pf[6]).toBeCloseTo(Math.sqrt(f.pf[6]!), 9);
    expect(mild.runs - 1).toBeLessThan((f.runs - 1) * 0.6);
    for (const x of leagueFactors(f, { strength: 0 }).pf) expect(x).toBeCloseTo(1, 12);
  });

  it("limits off (D-103): truly no limits, and still valid probabilities", () => {
    const wild = P({ fence: { lf: 220, lcf: 260, cf: 280, rcf: 260, rf: 220 }, wall: { lf: 2, lcf: 2, cf: 2, rcf: 2, rf: 2 }, altitude: 10000, temp: 110, humidity: 90, wind: { mph: 30, toward: 0 } });
    const held = parkFactors(wild);
    const free = parkFactors(wild, { limit: "off" });
    expect(held.pf[6]).toBeLessThanOrEqual(REAL_RANGE.HR[1] + 1e-9);
    expect(held.runs).toBeLessThanOrEqual(REAL_RANGE.R[1] + 1e-9);
    expect(free.pf[6]!).toBeGreaterThan(REAL_RANGE.HR[1]);
    expect(free.runs).toBeGreaterThan(REAL_RANGE.R[1]);
    for (const x of [...free.pf, ...free.pfL, ...free.pfR]) {
      expect(Number.isFinite(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(0);
    }
    expect(free.clamped).toEqual([]);
    expect(free.effects.some((e) => e.label.startsWith("Held to"))).toBe(false);
    expect(free.effects.some((e) => e.label.startsWith("Past history"))).toBe(true);
    // The wildest builds the sliders allow: Everest with a hurricane blowing out
    // to 150-ft fences, and a 900-ft canyon behind 200-ft walls at the Dead Sea.
    const moon = P({ fence: { lf: 150, lcf: 150, cf: 150, rcf: 150, rf: 150 }, wall: { lf: 0, lcf: 0, cf: 0, rcf: 0, rf: 0 }, altitude: 29000, temp: 130, humidity: 0, wind: { mph: 100, toward: 0 } });
    const vault = P({ fence: { lf: 700, lcf: 800, cf: 900, rcf: 800, rf: 700 }, wall: { lf: 200, lcf: 200, cf: 200, rcf: 200, rf: 200 }, altitude: -1400, temp: -20, humidity: 100, wind: { mph: 100, toward: 180 } });
    const base = [0.225, 0.085, 0.01, 0.14, 0.044, 0.0045, 0.037];
    for (const park of [moon, vault]) {
      const f = parkFactors(park, { limit: "off" });
      for (const lf of [f, leagueFactors(f, { limit: "off", strength: 1.5 }), leagueFactors(f, { limit: "off", strength: 0 })]) {
        for (const x of lf.pf) { expect(Number.isFinite(x)).toBe(true); expect(x).toBeGreaterThanOrEqual(0); }
        // What the engine does with them: weights times factors, renormalized.
        const w = [...base, 1 - base.reduce((a, b) => a + b, 0)].map((b, i) => b * lf.pf[i]!);
        const sum = w.reduce((a, b) => a + b, 0);
        expect(sum).toBeGreaterThan(0);
        const probs = w.map((x) => x / sum);
        expect(probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
        for (const q of probs) { expect(q).toBeGreaterThanOrEqual(0); expect(q).toBeLessThanOrEqual(1); }
        expect(Number.isFinite(lf.runs)).toBe(true);
      }
      expect(fieldSvg(park, { heat: true, time: "night", orient: 60 })).not.toMatch(/NaN|undefined|Infinity/);
    }
    expect(parkFactors(moon, { limit: "off" }).pf[6]!).toBeGreaterThan(4);
    expect(parkFactors(vault, { limit: "off" }).pf[6]!).toBeLessThan(0.05);
    expect(leagueFactors(free, { limit: "off" }).runs).toBeCloseTo(free.runs, 9);
    // A neutral park is the same either way.
    expect(parkFactors(NEUTRAL, { limit: "off" }).runs).toBeCloseTo(1, 9);
  });

  it("air density: thinner up high and in heat", () => {
    expect(airDensity(5200, 72, 50)).toBeLessThan(airDensity(0, 72, 50) * 0.85);
    expect(airDensity(0, 95, 50)).toBeLessThan(airDensity(0, 55, 50));
  });

  it("finds the real park a design plays like", () => {
    const catalog: RealPark[] = [
      { key: "A", name: "Thin Air Field", league: "mlb", from: 2010, to: 2019, games: 800, f: { R: 1.19, HR: 1.15, "2B": 1.2, "3B": 1.6, "1B": 1.08, K: 0.9, BB: 1.03 } },
      { key: "B", name: "Sea Level Park", league: "mlb", from: 2010, to: 2019, games: 800, f: { R: 0.92, HR: 0.85, "2B": 0.97, "3B": 0.95, "1B": 0.98, K: 1.02, BB: 1 } },
    ];
    const mile = parkFactors(ARCHETYPES.find((a) => a.id === "milehigh")!.spec);
    expect(playsLike(mile, catalog, 1)[0]!.park.key).toBe("A");
    expect(playsLike(parkFactors(ARCHETYPES.find((a) => a.id === "lakefront")!.spec), catalog, 1)[0]!.park.key).toBe("B");
  });

  it("reads CSV with quotes, and the real catalog when a build is present", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([{ a: "x, y", b: 'say "hi"' }]);
    const cat = loadParkCatalog();
    if (!cat.length) return;
    expect(cat.length).toBeGreaterThan(200);
    for (const p of cat) for (const v of Object.values(p.f)) expect(Number.isFinite(v) && v > 0.2 && v < 3).toBe(true);
  });
});

describe("the look (D-132)", () => {
  it("paint, seats and finish never change how a park plays; a hill and bullpens in play add odd bounces", () => {
    const plain = parkFactors(NEUTRAL).named;
    const painted = parkFactors({ ...NEUTRAL, seats: 9000, look: { seats: "#9e2f2a", wall: "ivy", poles: "screen", mow: "rings", gridiron: true, brand: "Hello", bullpens: "none" } }).named;
    expect(painted).toEqual(plain);
    const hill = parkFactors({ ...NEUTRAL, look: { hill: true, bullpens: "foul" } }).named;
    expect(hill["3B"]).toBeGreaterThan(plain["3B"]);
    expect(quirkOf({ ...NEUTRAL, quirk: 0.95, look: { hill: true } })).toBe(1);
    expect(fieldSvg({ ...NEUTRAL, look: { wall: "brick", mow: "checker", hill: true, gridiron: true, brand: "<x>" } })).toContain("&lt;X&gt;");
    // A name too long for the scoreboard ends between words (D-202).
    expect(["Lift Bridge Field", "Three Rivers Stadium", "Oriole Park at Camden Yards", "Dodger Stadium", "Llanfairpwllgwyngyll"].map((n) => fitName(n, 16))).toEqual(["Lift Bridge", "Three Rivers", "Oriole Park", "Dodger Stadium", "Llanfairpwllgwyn"]);
  });
});

describe("grandstand (D-175)", () => {
  const hrOf = (o: Partial<ParkSpec>) => parkFactors(P(o), { limit: "off" }).named.HR;
  const out = { mph: 8, toward: 0 };
  it("tall decks block the wind; open bleachers let more in; two decks is unchanged", () => {
    expect(hrOf({ wind: out, stands: "double" })).toBeCloseTo(hrOf({ wind: out }), 12);
    expect(hrOf({ wind: out, stands: "bowl" })).toBeLessThan(hrOf({ wind: out, stands: "triple" }));
    expect(hrOf({ wind: out, stands: "triple" })).toBeLessThan(hrOf({ wind: out }));
    expect(hrOf({ wind: out, stands: "bleachers" })).toBeGreaterThan(hrOf({ wind: out, stands: "single" }));
    expect(hrOf({ wind: out, stands: "single" })).toBeGreaterThan(hrOf({ wind: out }));
    // No wind, no difference; under a dome the decks are only for looks.
    expect(hrOf({ stands: "bowl" })).toBeCloseTo(hrOf({}), 12);
    expect(hrOf({ roof: "dome", wind: out, stands: "bleachers" })).toBeCloseTo(hrOf({ roof: "dome" }), 12);
    // A bad saved value plays as two decks.
    expect(hrOf({ wind: out, stands: "moat" as ParkSpec["stands"] })).toBeCloseTo(hrOf({ wind: out }), 12);
  });
  it("every grandstand draws cleanly, day and night", () => {
    for (const stands of ["bleachers", "single", "double", "triple", "bowl"] as const)
      for (const time of ["day", "night"] as const) expect(fieldSvg(P({ stands, wind: out, seats: 60000 }), { heat: true, time })).not.toMatch(/NaN|undefined|Infinity/);
  });
});

describe("a retractable roof opens by the weather (D-176)", () => {
  const roofed = (temp: number) => ({ ...NEUTRAL, roof: "retractable" as const, temp, wind: { mph: 8, toward: 0 } });
  it("mild towns play mostly open, hot and cold towns mostly closed", () => {
    expect(roofOpen(roofed(72)).share).toBeGreaterThan(0.8);
    expect(roofOpen(roofed(100)).share).toBeLessThan(0.1);
    expect(roofOpen(roofed(50)).share).toBeLessThan(0.2);
    expect(roofOpen({ roof: "open", temp: 100 }).share).toBe(1);
    expect(roofOpen({ roof: "dome", temp: 72 }).share).toBe(0);
    // Open games are inside the window; a hot town's roof brings it toward 72 F.
    const hot = roofOpen(roofed(95));
    expect(hot.temp).toBeGreaterThan(60); expect(hot.temp).toBeLessThan(85);
    const hr = (p: ParkSpec) => parkFactors(p, { limit: "off" }).named.HR;
    expect(hr(roofed(95))).toBeLessThan(hr({ ...roofed(95), roof: "open" }));
    expect(hr(roofed(95))).toBeGreaterThan(hr({ ...roofed(95), roof: "dome" }) - 1e-9);
  });
});
