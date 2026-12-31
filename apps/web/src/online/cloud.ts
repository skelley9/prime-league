/**
 * The league server (D-106): accounts and online leagues on Supabase.
 *
 * The project and its publishable key are in config.ts (D-111); a build can
 * override them or switch online play off (docs/ONLINE.md). The key is public by design:
 * row-level security in supabase/schema.sql decides who reads and writes what.
 * The client library loads only when online play is on.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { LeagueSave } from "../game/model.js";
import { migrate } from "../game/store.js";
import { inviteCode, mergeLeague, releaseClub, sameLeague } from "./merge.js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";

const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || "";
const URL_ = envUrl === "off" ? "" : envUrl || (import.meta.env.MODE === "test" ? "" : SUPABASE_URL);
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || (envUrl ? "" : SUPABASE_PUBLISHABLE_KEY);
export const onlineEnabled = !!(URL_ && KEY);

let client: Promise<SupabaseClient> | null = null;
export function sb(): Promise<SupabaseClient> {
  if (!onlineEnabled) return Promise.reject(new Error("Online play isn't switched on for this site."));
  client ??= import("@supabase/supabase-js").then(({ createClient }) => createClient(URL_!, KEY!, { auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true }, global: { fetch: plainFetch } }))
    // The library didn't arrive (no signal for a moment): the next call asks for it again, instead of online play being off until a reload (D-193).
    .catch(() => { client = null; throw new Error(SERVER_DOWN); });
  return client;
}

/** What a player reads when the league server can't be reached at all (D-190). */
export const SERVER_DOWN = "The league server isn't answering right now. Leagues on this device keep working, and online leagues catch up when it's back.";

/** fetch, with a network failure said in words a player understands instead of "Failed to fetch". */
const plainFetch: typeof fetch = async (input, init) => {
  try { return await fetch(input, init); } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    lastAwake = { at: Date.now(), ok: false };
    throw new Error(SERVER_DOWN);
  }
};

let lastAwake: { at: number; ok: boolean } | null = null;
/**
 * Whether the league server answers (a quick health check, cached a minute).
 * A free Supabase project that sleeps or is paused stops answering entirely.
 */
export async function serverAwake(): Promise<boolean> {
  if (!onlineEnabled) return false;
  if (lastAwake && Date.now() - lastAwake.at < 60_000) return lastAwake.ok;
  let ok = false;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`${URL_}/auth/v1/health`, { headers: { apikey: KEY! }, signal: ctl.signal });
    clearTimeout(t);
    ok = r.status < 500;
  } catch { ok = false; }
  lastAwake = { at: Date.now(), ok };
  return ok;
}

export interface Account { id: string; email: string; name: string; color: number }

const account = async (u: User | null): Promise<Account | null> => {
  if (!u) return null;
  const db = await sb();
  const { data } = await db.from("profiles").select("name,color").eq("id", u.id).maybeSingle();
  return { id: u.id, email: u.email ?? "", name: data?.name ?? (typeof u.user_metadata?.name === "string" && u.user_metadata.name.trim() ? u.user_metadata.name.trim().slice(0, 40) : "Manager"), color: data?.color ?? 0 };
};

/** The signed-in account now, and on every change (sign in, sign out). Returns an unsubscribe. */
export async function watchAccount(cb: (a: Account | null) => void): Promise<() => void> {
  if (!onlineEnabled) { cb(null); return () => {}; }
  const db = await sb();
  const { data } = await db.auth.getSession();
  cb(await account(data.session?.user ?? null));
  const { data: sub } = db.auth.onAuthStateChange((_e, s) => { void account(s?.user ?? null).then(cb); });
  return () => sub.subscription.unsubscribe();
}

/**
 * Make an account or sign in: an email and a password, nothing else. No email
 * is sent (docs/ONLINE.md turns confirmation off), so it works the moment you
 * press the button, on any device.
 */
export async function signIn(email: string, password: string, mode: "new" | "back", name?: string): Promise<void> {
  const db = await sb();
  const e = email.trim().toLowerCase();
  if (mode === "back") {
    const { error } = await db.auth.signInWithPassword({ email: e, password });
    if (error) throw new Error(/invalid/i.test(error.message) ? "That email and password don't match. New here? Pick Create an account." : error.message);
    return;
  }
  const { data, error } = await db.auth.signUp({ email: e, password, options: { data: { name } } });
  if (error) throw new Error(/registered|exists/i.test(error.message) ? "That email already has an account. Pick I have an account." : error.message);
  if (!data.session) throw new Error("Almost there: this site asks new accounts to confirm their email. Check your inbox, then sign in.");
  if (name?.trim()) await db.from("profiles").upsert({ id: data.session.user.id, name: name.trim().slice(0, 40), color: 0 });
}

export async function signOut(): Promise<void> { await (await sb()).auth.signOut(); }

export async function saveProfile(a: Account, name: string, color: number): Promise<void> {
  const db = await sb();
  const { error } = await db.from("profiles").upsert({ id: a.id, name: name.trim().slice(0, 40) || "Manager", color, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Put a league online: the server keeps the copy everyone plays, under a fresh invite code. */
export async function publishLeague(s: LeagueSave, me: Account): Promise<LeagueSave> {
  const db = await sb();
  // The creator runs the clubs this device ran.
  const clubs = s.clubs.map((c) => (c.human ? { ...c, uid: c.uid ?? me.id } : c));
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = inviteCode();
    const save: LeagueSave = { ...s, clubs, online: { id: s.id, code, owner: me.id, version: 1 } };
    const { error } = await db.from("leagues").insert({ id: s.id, name: s.name, code, owner: me.id, save, version: 1 });
    if (error?.code === "23505" && error.message.includes("code")) continue;
    if (error?.code === "23505") throw new Error("This league is already online. Open it from Join, Your online leagues.");
    if (error) throw new Error(error.message);
    // The server makes the commissioner a member (a trigger in schema.sql).
    return save;
  }
  throw new Error("Couldn't make an invite code. Try again.");
}

export async function myLeagues(me: Account): Promise<{ id: string; name: string; updated: string; owner: string }[]> {
  const db = await sb();
  const { data, error } = await db.from("members").select("league_id, leagues(id,name,updated_at,owner)").eq("user_id", me.id);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((r) => {
    const l = (r as unknown as { leagues: { id: string; name: string; updated_at: string; owner: string } | null }).leagues;
    return l ? [{ id: l.id, name: l.name, updated: l.updated_at, owner: l.owner }] : [];
  });
}

/** The server no longer shows this league to this account: it was deleted, or this person left it. */
export class LeagueGone extends Error {
  constructor() { super("This league isn't on the league server any more, or you're no longer in it."); }
}

export async function fetchLeague(id: string): Promise<LeagueSave> {
  const db = await sb();
  const { data, error } = await db.from("leagues").select("save,version,code,owner").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new LeagueGone();
  // An older client may have saved it: bring it forward like a local save (D-138).
  return { ...migrate(data.save), online: { id, code: data.code, owner: data.owner, version: data.version } };
}

/**
 * The version the server has now (a few bytes), or null when this account can't see the league any more.
 * With no signal it's asked once (D-201): the library would try for seven seconds while "Play a day" spins.
 */
export async function leagueVersion(id: string): Promise<number | null> {
  const db = await sb();
  const { data, error } = await db.from("leagues").select("version").eq("id", id).maybeSingle().retry(navigator.onLine !== false);
  if (error) throw new Error(error.message);
  return data ? (data.version as number) : null;
}

/**
 * What this device changed in each online league and hasn't sent (D-191), as
 * the notes `editsOf` writes. Kept in the browser too, so a phone that closed
 * too soon, or had no signal, sends its change the next time it opens.
 */
const UNSENT = "pl-unsent";
const waiting = new Map<string, Set<string>>();
const stored = (): Record<string, string[]> => {
  try { const x = JSON.parse(localStorage.getItem(UNSENT) ?? "{}") as Record<string, string[]>; return x && !Array.isArray(x) ? x : {}; } catch { return {}; }
};
const keep = (id: string, edits: string[]) => {
  const all = stored();
  if (edits.length) all[id] = edits; else delete all[id];
  try { localStorage.setItem(UNSENT, JSON.stringify(all)); } catch { /* storage may be off or full: this visit still knows */ }
};
/** The league's unsent changes; empty when the server has everything. */
export function unsent(id: string): Set<string> {
  let s = waiting.get(id);
  if (!s) waiting.set(id, (s = new Set(stored()[id] ?? [])));
  return s;
}
export function markUnsent(id: string, edits: Iterable<string>): void {
  const s = unsent(id);
  for (const e of edits) s.add(e);
  keep(id, [...s]);
}
/** The server has everything, but for what changed while it was on its way. */
export function markSent(id: string, still: Iterable<string> = []): void {
  waiting.set(id, new Set(still));
  keep(id, [...still]);
}

/**
 * Send this device's copy. If someone else changed the league since (the
 * version moved), take in theirs with `edits` kept on top (merge.ts) and try
 * again; `after` finishes each merge where the league's cards are at hand.
 * Returns the copy that is now on the server.
 */
export async function pushLeague(s: LeagueSave, me: Account, edits: Iterable<string>, after?: (merged: LeagueSave, mine: LeagueSave) => LeagueSave | Promise<LeagueSave>): Promise<LeagueSave> {
  if (!s.online) return s;
  const mine = [...edits];
  let cur = s;
  for (let attempt = 0; attempt < 6; attempt++) {
    const next = await pushIfCurrent(cur);
    if (next) return next;
    // A friend was quicker. On a busy draft night, step out of each other's way.
    if (attempt) await new Promise((r) => setTimeout(r, 150 * attempt + Math.random() * 250));
    const theirs = await fetchLeague(cur.online!.id), joined = mergeLeague(cur, theirs, me.id, mine);
    cur = after ? await after(joined, cur) : joined;
    if (sameLeague(cur, theirs)) return cur;
  }
  throw new Error("The league kept changing while saving. Try again in a moment.");
}

/** Send this copy only if nobody changed the league since; null if somebody did. Taking a club uses it as is: first come, first served (D-191). */
export async function pushIfCurrent(s: LeagueSave): Promise<LeagueSave | null> {
  const db = await sb();
  const v = s.online!.version;
  const next = { ...s, online: { ...s.online!, version: v + 1 } };
  const { data, error } = await db.from("leagues").update({ save: next, name: next.name, version: v + 1, updated_at: new Date().toISOString() }).eq("id", s.online!.id).eq("version", v).select("version");
  if (error) throw new Error(error.message);
  return data?.length ? next : null;
}

export interface Peek { id: string; name: string; commissioner: string; phase: string; clubs: { id: string; name: string; taken: boolean }[] }

export async function peekLeague(code: string): Promise<Peek | null> {
  const db = await sb();
  const { data, error } = await db.rpc("peek_league", { p_code: code });
  if (error) throw new Error(error.message);
  const row = (data as Peek[] | null)?.[0];
  return row ?? null;
}

/** A league in the lobby (D-189): public, still building, with open clubs. */
export interface LobbyLeague { id: string; name: string; code: string; commissioner: string; preset: string; dynasty: boolean; real_mode: string; clubs: number; open: number; games: number; cap: number; advance: string; per_day: number | null; season: number; updated_at: string }

/** The public lobby, or null when this server doesn't have one yet. */
export async function publicLeagues(): Promise<LobbyLeague[] | null> {
  const db = await sb();
  const { data, error } = await db.rpc("public_leagues");
  if (error) return null;
  return (data as LobbyLeague[] | null) ?? [];
}

export async function joinLeague(code: string): Promise<string> {
  const db = await sb();
  const { data, error } = await db.rpc("join_league", { p_code: code });
  if (error) throw new Error(error.message);
  return data as string;
}

/** Change the server's copy of a league: always from the latest one, and again if somebody else was quicker (D-191). */
export async function changeOnServer(id: string, change: (s: LeagueSave) => LeagueSave): Promise<LeagueSave> {
  for (let i = 0; i < 6; i++) {
    const s = await fetchLeague(id), next = change(s);
    if (next === s) return s;
    const sent = await pushIfCurrent(next);
    if (sent) return sent;
    await new Promise((r) => setTimeout(r, 150 * (i + 1) + Math.random() * 250));
  }
  throw new Error("The league is busy right now. Try again in a moment.");
}

/** Leave an online league for good (D-191): my clubs go back to the CPU, as open seats, and I'm off its member list. */
export async function leaveLeague(id: string, me: Account): Promise<void> {
  try {
    await changeOnServer(id, (s) => s.clubs.filter((c) => c.uid === me.id).reduce((x, c) => releaseClub(x, c.id, me.id), s));
  } catch (e) { if (!(e instanceof LeagueGone)) throw e; }
  const db = await sb();
  const { error } = await db.from("members").delete().eq("league_id", id).eq("user_id", me.id);
  if (error) throw new Error(error.message);
}

/** Delete an online league for everybody in it, chat and box scores included. Its commissioner only (schema.sql checks too). */
export async function deleteLeague(id: string, me: Account): Promise<void> {
  const db = await sb();
  const { data, error } = await db.from("leagues").delete().eq("id", id).eq("owner", me.id).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length && (await leagueVersion(id)) !== null) throw new Error("Only the commissioner can delete the league.");
}

/** Make the person who runs a club the commissioner (D-191). The old one stays in the league as a manager. */
export async function handLeague(id: string, clubId: string): Promise<void> {
  const db = await sb();
  for (let i = 0; i < 6; i++) {
    const s = await fetchLeague(id), v = s.online!.version;
    const c = s.clubs.find((x) => x.id === clubId);
    if (!c?.uid) throw new Error("Nobody runs that club any more.");
    const save: LeagueSave = {
      ...s, updated: Date.now(), online: { ...s.online!, owner: c.uid, version: v + 1 },
      news: [{ day: s.season?.schedule[s.season.next]?.day ?? 0, kind: "league" as const, clubs: [c.id], text: `${c.manager} is the new commissioner.` }, ...s.news],
    };
    const { data, error } = await db.from("leagues").update({ save, owner: c.uid, version: v + 1, updated_at: new Date().toISOString() }).eq("id", id).eq("version", v).select("version");
    if (error) throw new Error(error.message);
    if (data?.length) return;
  }
  throw new Error("The league is busy right now. Try again in a moment.");
}

/**
 * Call `cb` whenever the league changes on the server. Only the version comes
 * along (D-191): a late-season save is close to a megabyte, and everyone
 * watching used to get all of it with every change, then fetch it again.
 * Returns an unsubscribe.
 */
export async function watchLeague(id: string, cb: (version: number) => void): Promise<() => void> {
  const db = await sb();
  const ch = db.channel(`league:${id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "leagues", filter: `id=eq.${id}`, select: ["id", "version"] }, (p) => cb((p.new as { version: number }).version)).subscribe();
  return () => { void db.removeChannel(ch); };
}

/** The invite link for a code: opens the site straight on the join screen. */
export const inviteLink = (code: string) => `${location.origin}${location.pathname}?join=${code}#join`;

// --- League chat (D-116) -----------------------------------------------------------

export interface ChatMessage { id: number; user_id: string; name: string; body: string; created_at: string }

/** The latest messages, oldest first; with `after`, only the ones newer than that message. */
export async function loadChat(leagueId: string, after = 0, limit = 100): Promise<ChatMessage[]> {
  const db = await sb();
  const { data, error } = await db.from("chat").select("id,user_id,name,body,created_at").eq("league_id", leagueId).gt("id", after).order("id", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as ChatMessage[]).reverse();
}

/** Send a message; the row comes back, so it shows even when the live line is down. */
export async function sendChat(leagueId: string, me: Account, body: string): Promise<ChatMessage | null> {
  const text = body.trim().slice(0, 1000);
  if (!text) return null;
  const db = await sb();
  const { data, error } = await db.from("chat").insert({ league_id: leagueId, user_id: me.id, name: (me.name || "Manager").slice(0, 40), body: text }).select("id,user_id,name,body,created_at").single();
  if (error) throw new Error(error.message.includes("Slow down") ? "Slow down: 20 messages a minute at most." : error.message);
  return data as ChatMessage;
}

export async function deleteChat(id: number): Promise<void> {
  const db = await sb();
  const { error } = await db.from("chat").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** New and deleted messages as they happen. Returns an unsubscribe. */
export async function watchChat(leagueId: string, on: { add: (m: ChatMessage) => void; remove: (id: number) => void }): Promise<() => void> {
  const db = await sb();
  const ch = db.channel(`chat:${leagueId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat", filter: `league_id=eq.${leagueId}` }, (p) => on.add(p.new as ChatMessage))
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat" }, (p) => on.remove((p.old as { id: number }).id))
    .subscribe();
  return () => { void db.removeChannel(ch); };
}

// --- Box scores for game logs (D-117) -------------------------------------------------

/** A game's lines, compact: what a game log needs and no more. */
export interface CompactBox {
  day: number; away: string; home: string; ar: number; hr: number;
  /** Errors, away and home (D-191). */
  e?: [number, number];
  /** [card id@club, PA, AB, R, H, 2B, 3B, HR, RBI, BB, SO, SB, HBP, WPA?] (WPA from D-135) */
  bat: (string | number)[][];
  /** [card id@club, outs, H, R, ER, BB, SO, HR, pitches, GS, W, L, SV, WPA?] */
  pit: (string | number)[][];
}

export async function putBoxes(leagueId: string, rows: { key: string; box: CompactBox }[]): Promise<void> {
  if (!rows.length) return;
  const db = await sb();
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from("boxes").upsert(rows.slice(i, i + 200).map((r) => ({ league_id: leagueId, key: r.key, day: r.box.day, box: r.box })));
    if (error) throw new Error(error.message);
  }
}

/** The boxes of a league's games on these days (a full season is about a thousand games). */
export async function loadBoxDays(leagueId: string, prefix: string, from: number, to: number): Promise<{ key: string; box: CompactBox }[]> {
  const db = await sb();
  const out: { key: string; box: CompactBox }[] = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await db.from("boxes").select("key,box").eq("league_id", leagueId).like("key", `${prefix}%`).gte("day", from).lte("day", to).order("key").range(at, at + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as { key: string; box: CompactBox }[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** One row of the box-score table: a game's compact box, or a replay (games.ts). */
export async function loadBoxRow<T>(leagueId: string, key: string): Promise<T | null> {
  const db = await sb();
  const { data, error } = await db.from("boxes").select("box").eq("league_id", leagueId).eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.box as T | undefined) ?? null;
}
