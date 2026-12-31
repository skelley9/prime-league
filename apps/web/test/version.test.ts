import { afterEach, describe, expect, it, vi } from "vitest";
import { migrate, NewerSave } from "../src/game/store.js";
import { SAVE_VERSION } from "../src/game/model.js";
import { newVersionOut, reloadQuietly, scriptIn } from "../src/game/version.js";

const page = (script: string) => `<!DOCTYPE html><script type="module" crossorigin src="./assets/${script}"></script>`;

describe("a page left open while the game moves on (D-193)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const site = (body: string, ok = true) => { vi.stubGlobal("location", { pathname: "/prime-league/" }); vi.stubGlobal("fetch", vi.fn(async () => ({ ok, text: async () => body }))); };

  it("knows a new version by its script's name", async () => {
    expect(scriptIn("https://x.test/prime-league/assets/index-DK0a6_Y1.js")).toBe("index-DK0a6_Y1.js");
    expect(scriptIn("/src/game/version.ts")).toBeNull();
    site(page("index-New_1-a.js"));
    expect(await newVersionOut("index-Old.js")).toBe(true);
    expect(await newVersionOut("index-New_1-a.js")).toBe(false);
    // The development server, and a page run from a file, have no versions.
    expect(await newVersionOut(null)).toBe(false);
  });

  it("no signal, or a page that isn't the game's, is no news", async () => {
    site("<p>Site not found</p>", false);
    expect(await newVersionOut("index-Old.js")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await newVersionOut("index-Old.js")).toBe(false);
  });

  it("loads it by itself only after a while away, with nothing half done", () => {
    const back = { view: "season" as const, awayMs: 3600_000, unsent: false, busy: false };
    expect(reloadQuietly(back)).toBe(true);
    expect(reloadQuietly({ ...back, awayMs: 60_000 })).toBe(false);
    expect(reloadQuietly({ ...back, unsent: true })).toBe(false);
    expect(reloadQuietly({ ...back, busy: true })).toBe(false);
    for (const view of ["new", "live", "moves", "join"] as const) expect(reloadQuietly({ ...back, view }), view).toBe(false);
    // The club and park builders save as they go (D-202).
    for (const view of ["studio", "parks", "manager"] as const) expect(reloadQuietly({ ...back, view }), view).toBe(true);
  });

  it("a league saved by a newer version says so", () => {
    expect(() => migrate({ v: SAVE_VERSION + 1, clubs: [], settings: {} })).toThrow(NewerSave);
  });
});
