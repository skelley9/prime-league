import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A browser's history for one tab, close enough: steps with a hash and a state, and Back that takes a moment. */
function browser(hash: string) {
  const steps: { hash: string; state: unknown }[] = [{ hash: "#saves", state: null }, { hash, state: null }];
  let i = 1;
  const pop: (() => void)[] = [];
  const fire = () => pop.forEach((f) => f());
  const history = {
    get state() { return steps[i]!.state; },
    pushState(state: unknown) { steps.splice(i + 1, Infinity, { hash: steps[i]!.hash, state }); i++; },
    back() { setTimeout(() => { if (i > 0) { i--; fire(); } }, 5); },
  };
  const location = {
    get hash() { return steps[i]!.hash; },
    set hash(h: string) { steps.splice(i + 1, Infinity, { hash: h, state: null }); i++; fire(); },
    replace(h: string) { steps[i] = { hash: h, state: null }; fire(); },
  };
  return { history, location, window: { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), addEventListener: (_: string, f: () => void) => { pop.push(f); } }, reload: () => { pop.length = 0; }, path: () => steps.slice(0, i + 1).map((s) => s.hash + (s.state ? "+" : "")).join(" ") };
}

describe("the Back button with something open on top (D-196)", () => {
  let b: ReturnType<typeof browser>, back: typeof import("../src/ui/back.js");
  const wait = () => vi.advanceTimersByTimeAsync(200);
  /** A card on screen: closing it, by its button or by Back, takes it off. */
  const card = (log: string[], name: string) => { const off = back.onTop(() => { log.push(name); off(); }); return off; };
  /** What `go` in App.tsx does. */
  const go = (page: string) => { if (back.covered()) b.location.replace(page); else b.location.hash = page; };
  beforeEach(async () => {
    vi.useFakeTimers();
    b = browser("#draft");
    vi.stubGlobal("history", b.history); vi.stubGlobal("location", b.location); vi.stubGlobal("window", b.window);
    vi.resetModules();
    back = await import("../src/ui/back.js");
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("closes the card and stays on the page; the next Back leaves it", async () => {
    const log: string[] = [];
    card(log, "card"); await wait();
    expect(b.path()).toBe("#saves #draft #draft+");
    b.history.back(); await wait();
    expect([log, b.path()]).toEqual([["card"], "#saves #draft"]);
    b.history.back(); await wait();
    expect([log, b.path()]).toEqual([["card"], "#saves"]);
  });

  it("after a card closed by its button, one Back leaves the page", async () => {
    const off = card([], "card"); await wait();
    off(); await wait();
    b.history.back(); await wait();
    expect(b.path()).toBe("#saves");
  });

  it("cards opened one after another share one step, and Back closes the one that's showing", async () => {
    const log: string[] = [];
    for (let k = 0; k < 5; k++) { card(log, "never")(); await wait(); }
    const off = card(log, "menu"); await wait();
    off(); card(log, "rename"); await wait();
    expect(b.path()).toBe("#saves #draft #draft+");
    b.history.back(); await wait();
    expect([log, b.path()]).toEqual([["rename"], "#saves #draft"]);
  });

  it("a card on top of a card: Back closes them one at a time", async () => {
    const log: string[] = [];
    card(log, "under"); await wait(); card(log, "over"); await wait();
    b.history.back(); await wait();
    expect([log, b.path()]).toEqual([["over"], "#saves #draft #draft+"]);
    b.history.back(); await wait();
    expect([log, b.path()]).toEqual([["over", "under"], "#saves #draft"]);
  });

  it("a button on a card that goes to another page: Back from there is the page the card was on", async () => {
    const off = card([], "card"); await wait();
    go("#season"); off(); await wait();
    expect(b.path()).toBe("#saves #draft #season");
    b.history.back(); await wait();
    expect(b.path()).toBe("#saves #draft");
  });

  it("a dialog that closes and changes the page a moment later stays on the new page (Play ball)", async () => {
    for (const ms of [0, 1, 4, 5, 6, 20]) {
      const off = card([], "dialog"); await wait();
      off(); await vi.advanceTimersByTimeAsync(ms);
      go("#season"); await wait();
      expect(b.path()).toBe("#saves #draft #season");
      b.history.back(); await wait();
      expect(b.path()).toBe("#saves #draft");
    }
  });

  it("a page loaded again on the extra step passes over it too", async () => {
    card([], "card")(); await wait();
    vi.resetModules();
    b.reload();
    back = await import("../src/ui/back.js");
    expect(b.path()).toBe("#saves #draft #draft+");
    b.history.back(); await wait();
    expect(b.path()).toBe("#saves");
  });
});
