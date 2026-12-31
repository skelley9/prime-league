/**
 * Work that saves itself (D-202). The club and park builders used to hold
 * everything until "Save" was pressed, and tapping another page threw it away
 * without a word.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** Call `keep` a moment after the last change, when the page is left, and when the phone is put away. It gets called with nothing to save, too. */
export function useKeep(work: unknown, dirty: boolean, keep: () => void): void {
  const last = useRef(keep);
  useEffect(() => { last.current = keep; });
  useEffect(() => {
    if (!dirty) return;
    const t = window.setTimeout(() => last.current(), 2000);
    return () => window.clearTimeout(t);
  }, [work, dirty]);
  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") last.current(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); last.current(); };
  }, []);
}

export interface Steps<T> { now: T; past: T[]; at: number }
/** A change on top of the last one: a run of quick ones (typing, dragging) is one step. */
export function step<T>(s: Steps<T>, next: T, at: number): Steps<T> {
  if (JSON.stringify(next) === JSON.stringify(s.now)) return s;
  return { now: next, past: s.past.length && at - s.at < 800 ? s.past : [...s.past, s.now].slice(-50), at };
}
export const back = <T,>(s: Steps<T>): Steps<T> => (s.past.length ? { now: s.past.at(-1)!, past: s.past.slice(0, -1), at: 0 } : s);

/** State with an Undo that takes back one step at a time. `reset` replaces it from outside, and what came before can't be undone any more. */
export function useSteps<T>(first: () => T): { now: T; change: (f: (x: T) => T) => void; undo: (() => void) | null; reset: (f: (x: T) => T) => void } {
  const [s, set] = useState<Steps<T>>(() => ({ now: first(), past: [], at: 0 }));
  const change = useCallback((f: (x: T) => T) => set((x) => step(x, f(x.now), Date.now())), []);
  const reset = useCallback((f: (x: T) => T) => set((x) => ({ now: f(x.now), past: [], at: 0 })), []);
  const undo = useCallback(() => set(back), []);
  return { now: s.now, change, reset, undo: s.past.length ? undo : null };
}
