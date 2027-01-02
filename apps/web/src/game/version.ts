/**
 * Which version of the game this page runs, and whether the site has moved on
 * (D-193). Phones keep a tab open for days, and a page left open keeps the
 * code it started with while friends play on a newer one.
 */
import type { View } from "../App.js";

const NAME = /index-[\w-]+\.js/;

/** The game's own script in a page: its name changes with every version. */
export const scriptIn = (text: string): string | null => NAME.exec(text)?.[0] ?? null;

/** Does the site serve a newer version than this page runs? False when that can't be told (no signal, a page run from a file or the development server). */
export async function newVersionOut(mine = scriptIn(import.meta.url)): Promise<boolean> {
  if (!mine) return false;
  try {
    // An address nobody asked for before: the site's own caches answer the usual one with an old page for a while.
    const r = await fetch(`${location.pathname}?fresh=${Date.now()}`, { cache: "no-store" });
    const now = r.ok ? scriptIn(await r.text()) : null;
    return !!now && now !== mine;
  } catch { return false; }
}

/** How far the site's clock is from this device's, once asked. */
let skew: number | null = null;
/** Ask the site what time it is, once (D-209): a device's own clock can be hours off, and a league's season or its next games mustn't start on its word. Without an answer the device's is all there is. */
export async function askTime(): Promise<void> {
  if (skew !== null) return;
  try {
    const asked = fetch(`${location.pathname}?fresh=${Date.now()}`, { method: "HEAD", cache: "no-store" });
    const r = await Promise.race([asked, new Promise<never>((_, no) => window.setTimeout(() => no(new Error("slow")), 4000))]), t = Date.parse(r.headers.get("date") ?? "");
    // The answer is to the second and a moment old: a few seconds apart is the same time.
    if (r.ok && Number.isFinite(t)) skew = Math.abs(t - Date.now()) < 5000 ? 0 : t - Date.now();
  } catch { /* no signal: ask again next time */ }
}
/** What time it is, by the site's clock once it has been asked. */
export const siteNow = (): number => Date.now() + (skew ?? 0);

/** Pages where everything is saved as it is tapped, so a reload loses nothing. The rest (making a league, a trade being put together, a game on the field) get the note and choose their moment. */
const KEEPS = new Set<View>(["title", "saves", "room", "draft", "season", "scores", "news", "club", "manager", "studio", "parks", "leaders", "cards", "help", "howto", "about"]);
/** Minutes away after which coming back may load the new version by itself. */
const AWAY = 10;

/** Load the new version now, or show the note? */
export const reloadQuietly = (x: { view: View; awayMs: number; unsent: boolean; busy: boolean }): boolean =>
  x.awayMs >= AWAY * 60_000 && KEEPS.has(x.view) && !x.unsent && !x.busy;
