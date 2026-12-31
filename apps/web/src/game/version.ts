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

/** Pages where everything is saved as it is tapped, so a reload loses nothing. The rest (making a league, a trade being put together, a game on the field) get the note and choose their moment. */
const KEEPS = new Set<View>(["title", "saves", "room", "draft", "season", "scores", "news", "club", "manager", "studio", "parks", "leaders", "cards", "help", "howto", "about"]);
/** Minutes away after which coming back may load the new version by itself. */
const AWAY = 10;

/** Load the new version now, or show the note? */
export const reloadQuietly = (x: { view: View; awayMs: number; unsent: boolean; busy: boolean }): boolean =>
  x.awayMs >= AWAY * 60_000 && KEEPS.has(x.view) && !x.unsent && !x.busy;
