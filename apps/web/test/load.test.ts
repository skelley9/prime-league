/** Bringing the players in (D-211): over a bad signal, from the device's own copy, and across a new version of the game. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FORMAT, type WebCard } from "../src/data/layout.js";
import type { Arrivals, GameData } from "../src/data/load.js";
import { packPlayers, shipped } from "../src/data/pack.js";

const man = (k: number, name = `Ann${"abcdefghij"[k]} Smith`): WebCard => {
  const person = `smith${name.slice(0, 2).toLowerCase()}0${k}`, base = [0.17, 0.08, 0.008, 0.16, 0.05, 0.005, 0.027, 0.5];
  return { id: `${person}-1950`, person, year: 1950, name, bats: "R", throws: "R", pos: "1B", lg: "AL", war: k, salary: 1, twoWay: false, stints: [["BOS", "AL", 99]], posG: { "1B": 99 }, careerG162: 99, team: "BOS", batWar: k, pa: 300, line: { ab: 280, h: 80, "2b": 9, "3b": 1, hr: 7, r: 40, rbi: 41, bb: 20, sb: 1, g: 99, obp: 0.333 }, bat: { rates: [...base], base: [...base], speed: 0, sbAtt: 0.01, sbSucc: 0.5, ratings: { contact: 50, power: 50, eye: 50, avoid_k: 50, speed: 50 } } } as WebCard;
};
/** The data folder of a site with these players, each part under a name that says which edition it is of. */
function site(cards: WebCard[], edition: string): Map<string, Uint8Array> {
  const files = packPlayers(shipped(cards), [], cards.length), text = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)), parts = files.map((b, k) => [`${edition}${k}.json`, b.length]);
  return new Map<string, Uint8Array>([["meta.json", text({ dataset: edition, cards: cards.length, players: { format: FORMAT, parts, sent: 1234 } })], ["teams.json?v=2", text([])], ["environments.json?v=2", text({})], ["parks.json", text([])], ["spread.json", text({ ref: {}, groups: {}, decades: {} })], ...files.map((b, k) => [`players/${edition}${k}.json`, b] as [string, Uint8Array])]);
}

let asked: string[] = [];
const names = (d: GameData) => d.season.map((c) => c.name);
/** A page opened afresh: its own copy of the loader. */
const page = async () => { vi.resetModules(); return import("../src/data/load.js"); };
/** Serve these files, `odd` first: what it answers goes instead. */
const serve = (files: () => Map<string, Uint8Array>, odd: (name: string, cache?: string) => Response | Error | undefined = () => undefined) => vi.stubGlobal("fetch", async (url: string, o?: { cache?: string }) => {
  const name = url.replace("./data/", ""), x = odd(name, o?.cache), b = files().get(name);
  asked.push(name);
  if (x instanceof Error) throw x;
  return x ?? (b ? new Response(b as BodyInit) : new Response("", { status: 404 }));
});
const parts = () => asked.filter((n) => n.startsWith("players/"));

describe("the players arrive", () => {
  const ten = Array.from({ length: 10 }, (_, k) => man(k)), today = site(ten, "a");
  beforeEach(() => { asked = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("all of them, in order, with the best of each part in the picture", async () => {
    serve(() => today);
    const { loadGame } = await page(), told: Arrivals[] = [], d = await loadGame((p) => told.push(p));
    expect(names(d)).toEqual(ten.map((c) => c.name));
    expect(told.map((p) => p.loaded)).toEqual([...told.map((p) => p.loaded)].sort((a, b) => a - b));
    const end = told.at(-1)!;
    expect([end.loaded, end.total, end.bytes]).toEqual([10, 10, 1234]);
    expect(end.picture.map((c) => c?.name)).toEqual(ten.map((c) => c.name));
  });

  it("through a signal that drops, cuts a part short and comes back", async () => {
    const down = new Map<string, Error | Response>([["players/a3.json", new TypeError("no signal")], ["players/a5.json", new Response(today.get("players/a5.json")!.slice(0, 50) as BodyInit)], ["teams.json?v=2", new Response("", { status: 503 })]]);
    serve(() => today, (n) => { const x = down.get(n); down.delete(n); return x; });
    const { loadGame } = await page(), told: Arrivals[] = [], d = await loadGame((p) => told.push(p));
    expect(names(d)).toEqual(ten.map((c) => c.name));
    expect(told.at(-1)!.loaded).toBe(10);
    expect(asked.filter((n) => n === "players/a3.json").length).toBe(2);
  });

  it("once: a page keeps what it fetched, and fetches only the parts that changed", async () => {
    const shelf = new Map<string, Uint8Array>();
    vi.stubGlobal("caches", { open: async () => ({
      match: async (u: string) => { const b = shelf.get(u); return b && new Response(b as BodyInit); }, put: async (u: string, r: Response) => { shelf.set(u, new Uint8Array(await r.arrayBuffer())); },
      keys: async () => [...shelf.keys()].map((u) => ({ url: `https://x/${u.slice(2)}`, at: u })), delete: async (r: { at: string }) => shelf.delete(r.at),
    }) });
    let now = today;
    serve(() => now);
    await (await page()).loadGame();
    await vi.waitFor(() => expect(shelf.size).toBe(11));
    asked = [];
    const told: Arrivals[] = [];
    expect(names(await (await page()).loadGame((p) => told.push(p)))).toEqual(ten.map((c) => c.name));
    expect(parts()).toEqual([]);
    expect(told.at(-1)).toMatchObject({ loaded: 10, bytes: undefined });
    // A copy that went bad is fetched again.
    shelf.set("./data/players/a4.json", new Uint8Array(3));
    await (await page()).loadGame();
    expect(parts()).toEqual(["players/a4.json"]);
    // New players: the old parts make room.
    now = site([...ten.slice(0, 9), man(9, "Zoe Smith")], "b");
    asked = [];
    expect(names(await (await page()).loadGame()).at(-1)).toBe("Zoe Smith");
    await vi.waitFor(() => expect([...shelf.keys()].every((u) => u.includes("/b"))).toBe(true));
  });

  it("across a new version: an old list in the browser's cache is asked for afresh", async () => {
    const old = new TextEncoder().encode(JSON.stringify({ dataset: "before", cards: 3 }));
    serve(() => today, (n, cache) => (n === "meta.json" && cache !== "reload" ? new Response(old) : undefined));
    expect(names(await (await page()).loadGame()).length).toBe(10);
    // And one that names parts the site no longer has.
    const gone = site(ten, "z").get("meta.json")!;
    serve(() => today, (n, cache) => (n === "meta.json" && cache !== "reload" ? new Response(gone as BodyInit) : undefined));
    expect(names(await (await page()).loadGame()).length).toBe(10);
  });

  it("or says so in plain words, and can be asked again", async () => {
    let up = false;
    serve(() => (up ? today : new Map()));
    const { loadGame } = await page();
    await expect(loadGame()).rejects.toThrow("The game has a newer version. Try again to load it.");
    up = true;
    expect(names(await loadGame()).length).toBe(10);
  });
});
