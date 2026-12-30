/**
 * The open league's chat, live for as long as the league is open (D-191): the
 * Chat page shows it, the header counts what this person hasn't read, and a
 * new message says so on any page. What has been read is remembered on this
 * device.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadChat, watchChat, type ChatMessage } from "./cloud.js";

const SEEN = "pl-chat-seen";
const seenMap = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(SEEN) ?? "{}") as Record<string, number>; } catch { return {}; } };

export interface LeagueChat {
  /** Oldest first; null while loading. */
  msgs: ChatMessage[] | null;
  /** Messages from other people since this person last had the chat open. */
  unread: number;
  error: string | null;
  /** Everything here has been read. */
  read: () => void;
  add: (m: ChatMessage) => void;
  drop: (id: number) => void;
}

const join = (have: ChatMessage[], more: ChatMessage[]) => {
  const ids = new Set(have.map((m) => m.id));
  const fresh = more.filter((m) => !ids.has(m.id));
  return fresh.length ? [...have, ...fresh].sort((a, b) => a.id - b.id) : have;
};

/** `id`: the online league's id, or undefined when there is no chat to follow. `hear`: a new message from somebody else. */
export function useLeagueChat(id: string | undefined, me: string | undefined, hear: (m: ChatMessage) => void): LeagueChat {
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(0);
  const now = useRef<ChatMessage[] | null>(null);
  now.current = msgs;
  const listen = useRef(hear);
  listen.current = hear;

  useEffect(() => {
    setMsgs(null); setError(null);
    if (!id || !me) return;
    setSeen(seenMap()[id] ?? 0);
    let on = true, off = () => {};
    // Everything so far, then only what is newer: a phone that slept through a few messages catches up when it wakes.
    const load = () => loadChat(id, now.current?.at(-1)?.id)
      .then((m) => { if (on) { setMsgs((cur) => join(cur ?? [], m)); setError(null); } })
      .catch((e) => { if (on && !now.current) setError(e instanceof Error ? e.message : String(e)); });
    void load();
    watchChat(id, {
      add: (m) => { setMsgs((cur) => join(cur ?? [], [m])); if (m.user_id !== me) listen.current(m); },
      remove: (gone) => setMsgs((cur) => cur?.filter((x) => x.id !== gone) ?? cur),
    }).then((f) => { if (on) off = f; else f(); }).catch(() => {});
    const wake = () => { if (document.visibilityState !== "hidden") void load(); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => { on = false; off(); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [id, me]);

  const read = useCallback(() => {
    const last = now.current?.at(-1)?.id;
    if (!id || !last) return;
    setSeen((s) => {
      if (last <= s) return s;
      try { localStorage.setItem(SEEN, JSON.stringify({ ...seenMap(), [id]: last })); } catch { /* storage may be off */ }
      return last;
    });
  }, [id]);
  const add = useCallback((m: ChatMessage) => setMsgs((cur) => join(cur ?? [], [m])), []);
  const drop = useCallback((gone: number) => setMsgs((cur) => cur?.filter((x) => x.id !== gone) ?? cur), []);
  return useMemo(() => ({ msgs, unread: msgs?.filter((m) => m.id > seen && m.user_id !== me).length ?? 0, error, read, add, drop }), [msgs, seen, me, error, read, add, drop]);
}
