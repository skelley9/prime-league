/** A real club's men in the jobs they really had, batting where they really batted (D-208). */
import { describe, expect, it } from "vitest";
import { battingOrder } from "../src/lineup.js";
import { buildDir, loadPool } from "../src/node.js";
import { regulars, type ClubShape } from "../src/regulars.js";
import type { Card, Pos } from "../src/types.js";

const RATES = [0.18, 0.08, 0.01, 0.15, 0.045, 0.006, 0.025, 0.504];
/** A hitter of one made-up club, with his games by position; better bats have more singles. */
const bat = (id: string, posG: Partial<Record<Pos, number>>, over: Partial<Card> & { good?: number } = {}): Card => {
  const g = Math.max(...Object.values(posG)), { good = 0, ...rest } = over, rates = RATES.map((r, i) => (i === 3 ? r + good : i === 7 ? r - good : r));
  return {
    id, person: id, year: 1927, name: id, bats: "R", throws: "R", pos: Object.keys(posG)[0] as Pos, lg: "AL", war: 2, batWar: 2, salary: 5, twoWay: false, g162: g,
    stints: [["AAA", "AL", g]], posG, pa: g * 4, line: { g }, bat: { rates, base: RATES, speed: 0.5, sbAtt: 0.05, sbSucc: 0.7, ratings: { contact: 50, power: 50, eye: 50, avoid_k: 50, speed: 50 } }, ...rest,
  };
};
const arm = (id: string, gs: number, war: number, over: Partial<Card> = {}): Card => ({
  id, person: id, year: 1927, name: id, bats: "R", throws: "R", pos: "P", lg: "AL", war, pitWar: war, salary: 5, twoWay: false, g162: 40,
  stints: [["AAA", "AL", Math.max(gs, 40)]], posG: { P: Math.max(gs, 40) }, ip: gs * 7 + 40, pline: { g: Math.max(gs, 40), gs, sv: 0 },
  pit: { rates: RATES, base: RATES, bfPerOut: 1.4, startOuts: gs ? 20 : 0, reliefOuts: 4, ratings: { stuff: 50, control: 50, hr_avoid: 50, contact_mgmt: 50, stamina: 50 } }, ...over,
});
const EIGHT: [string, Pos][] = [["c", "C"], ["b1", "1B"], ["b2", "2B"], ["b3", "3B"], ["ss", "SS"], ["lf", "LF"], ["cf", "CF"], ["rf", "RF"]];
const club = () => [...EIGHT.map(([id, p]) => bat(id, { [p]: 140 })), arm("ace", 30, 6), arm("two", 34, 3), arm("three", 20, 4), arm("spot", 6, 5), arm("saves", 0, 2, { pline: { g: 50, gs: 0, sv: 12 } }), arm("long", 0, 1)];
const SHAPE: ClubShape = { dh: false, rotation: 3, bullpen: 2, bench: 2 };
const who = (r: Record<string, Card>) => Object.fromEntries(Object.entries(r).map(([k, c]) => [k, c.id]));

describe("the regulars of a real club (D-208)", () => {
  it("starts the men who played most, not the best bats", () => {
    const r = who(regulars([...club(), bat("callup", { "3B": 20 }, { good: 0.1, war: 9 }), bat("backup", { C: 40 })], "AAA", SHAPE));
    expect(r).toMatchObject({ C: "c", "1B": "b1", "3B": "b3", SS: "ss", SP1: "ace", SP2: "three", SP3: "two", CL: "saves", BN1: "backup", BN2: "callup" });
    expect(r.DH).toBeUndefined();
  });

  it("finds a job for a man who moved around, and counts only what he did here", () => {
    // He played second, short and right, more games than anyone; and a better man came over in September.
    const everywhere = bat("everywhere", { RF: 60, SS: 55, "2B": 35 }, { line: { g: 150 } }), part = bat("part", { RF: 70 });
    const late = bat("late", { LF: 150 }, { stints: [["BBB", "AL", 130], ["AAA", "AL", 20]] });
    const r = who(regulars([...club().filter((c) => c.id !== "rf"), everywhere, part, late], "AAA", SHAPE));
    expect([r.RF, r.LF, r.SS]).toEqual(["everywhere", "lf", "ss"]);
  });

  it("names the DH who did it, or the best bat left where a club never had one", () => {
    const bats = [bat("dh", { DH: 90, "1B": 10 }), bat("slugger", { LF: 60 }, { good: 0.05 }), bat("glove", { "2B": 60 })];
    expect(who(regulars([...club(), ...bats], "AAA", { ...SHAPE, dh: true })).DH).toBe("dh");
    expect(who(regulars([...club(), ...bats.slice(1)], "AAA", { ...SHAPE, dh: true })).DH).toBe("slugger");
  });

  it("keeps a pitcher on the mound where the field would take every one it has", () => {
    // Boston, 1883: two men pitched, and each played the outfield on the other's days.
    const both = (id: string, gs: number, of: Pos, g: number) => arm(id, gs, 4, { twoWay: true, pos: "P", posG: { P: gs, [of]: g }, pa: 400, line: { g: gs + g }, bat: bat(id, { [of]: g }).bat! });
    const r = who(regulars([...club().slice(0, 6), both("whitney", 56, "CF", 40), both("buffinton", 41, "RF", 51), bat("sub", { CF: 30 })], "AAA", { ...SHAPE, rotation: 1 }));
    expect(r).toMatchObject({ SP1: "whitney", RF: "buffinton", CF: "sub" });
  });

  it("bats each man where he usually batted, and the rest by their trips to the plate (D-208)", () => {
    const spots: Record<string, number> = { cf: 1, ss: 2, rf: 3, b1: 4, lf: 5, b2: 6, b3: 7, c: 8 };
    const nine = EIGHT.map(([id, p]) => bat(id, { [p]: 140 }, { spot: spots[id]!, pa: 500 }));
    const order = (men: Card[]) => battingOrder({ hitters: men, style: "real", wildness: 0 }).map((o) => o.card.id).join(" ");
    expect(order(nine)).toBe("cf ss rf b1 lf b2 b3 c");
    // Nobody wrote the third baseman's spot down: he came up as often as a second hitter would.
    const { spot: _, ...b3 } = nine.find((c) => c.id === "b3")!;
    expect(order([...nine.filter((c) => c.id !== "b3").map((c) => ({ ...c, pa: c.id === "cf" ? 680 : 560 })), { ...b3, pa: 640 }])).toBe("cf b3 ss rf b1 lf b2 c");
  });
});

const dir = buildDir(), real = dir ? loadPool("season") : null;
describe.skipIf(!real)("the regulars of clubs everybody knows (D-208)", () => {
  const men = (year: number, id: string, shape: Partial<ClubShape> = {}) => regulars(real!.pool.cards.filter((c) => c.year === year && c.stints.some((s) => s[0] === id)), id, { dh: false, rotation: 4, bullpen: 4, bench: 5, ...shape });
  const FIELD = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"];
  const order = (r: Record<string, Card>, dh = false) => battingOrder({ hitters: [...FIELD, ...(dh ? ["DH"] : [])].map((k) => r[k]!), style: "real", wildness: 0 }).map((o) => o.card.name.replace(/^.* /, "")).join(" ");

  it("the 1927 Yankees and the 1975 Reds bat the way they did", () => {
    expect(order(men(1927, "NYA"))).toBe("Combs Koenig Ruth Gehrig Meusel Lazzeri Dugan Collins");
    const reds = men(1975, "CIN");
    expect(new Set(order(reds).split(" ")), "the eight").toEqual(new Set(["Rose", "Griffey", "Morgan", "Bench", "Perez", "Foster", "Concepcion", "Geronimo"]));
    expect(order(reds)).toMatch(/^Rose (Griffey Morgan|Morgan Griffey) (Bench Perez|Perez Bench) /);
  });

  it("Mookie Betts plays and Jim Whitney pitches", () => {
    expect(Object.entries(men(2024, "LAN", { dh: true })).find(([, c]) => c.name === "Mookie Betts")![0]).toBe("RF");
    const boston = men(1883, "BSN", { rotation: 2 });
    expect([boston.SP1!.name, boston.RF!.name]).toEqual(["Jim Whitney", "Charlie Buffinton"]);
  });
});
