/**
 * The phone's Back button (D-196). With a card or a dialog open, Back closes
 * it and leaves you on the page, the way apps do.
 *
 * The browser only tells a page about Back when there's a step in its history
 * to go back from, so the first thing opened on a page adds one, and the page
 * keeps it. Closing something by its button leaves the step where it is: the
 * next thing opened uses it again, going to another page takes its place, and
 * Back with nothing open passes over it. Taking the step out at once would be
 * tidier, but browsers do that a moment later, and a dialog that closes and
 * then changes the page ("Play ball") was pulled back to where it came from.
 */
import { useEffect, useRef } from "react";

const open: (() => void)[] = [];
/** The page the extra step in view belongs to; null on any other step. */
let on: string | null = null;
let timer = 0;

/** The step in view is the extra one: another page takes its place instead of following it. */
export const covered = () => !!(history.state as { over?: boolean } | null)?.over;
const look = () => { on = covered() ? location.hash : null; };

function step() {
  timer = 0;
  if (!open.length || covered()) return;
  // A browser may refuse (Safari allows 100 in 30 seconds): Back leaves the page then, as it always did.
  try { history.pushState({ over: true }, ""); } catch { /* no step */ }
  look();
}

function moved() {
  const was = on;
  look();
  if (was !== null && on === null && location.hash === was) {
    // Back, from the extra step to its page: close what's on top, or go on to where Back was meant to lead.
    const top = open.at(-1);
    if (!top) { history.back(); return; }
    top();
  }
  // Something is still open (a card under the one just closed): it needs a step of its own.
  if (open.length) timer ||= window.setTimeout(step, 60);
}

if (typeof window !== "undefined" && typeof history !== "undefined") { look(); window.addEventListener("popstate", moved); }

/** Something opened on top of the page. Call what it returns when that closes. */
export function onTop(close: () => void): () => void {
  open.push(close);
  step();
  return () => { const i = open.lastIndexOf(close); if (i >= 0) open.splice(i, 1); };
}

/** Back closes this while it's on screen. */
export function useBack(close: () => void): void {
  const now = useRef(close);
  now.current = close;
  useEffect(() => onTop(() => now.current()), []);
}
