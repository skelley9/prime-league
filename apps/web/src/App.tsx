/**
 * The app shell: one game state, hash routes (#draft, #season ...), the data
 * load with real progress, and saving after every change.
 */
import { loadProfile, saveProfile as saveLocalProfile } from "./game/profile.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Pool } from "@prime/draft";
import { fromPreset } from "@prime/league";
import { loadGame, readAhead, type Arrivals, type GameData } from "./data/load.js";
import { peakOf } from "./data/players.js";
import type { LeagueSave } from "./game/model.js";
import { environment, leaguePool } from "./game/rules.js";
import { dynCards, isDynasty } from "./game/dynasty.js";
import { makeStore, NewerSave, persistent, rememberMe, type LeagueSummary, type SaveStore } from "./game/store.js";
import type { StoredGame } from "./game/league.js";
import { askTime, newVersionOut, reloadQuietly, siteNow } from "./game/version.js";
import { openingDue, openSeason, turnToOpen } from "./game/opening.js";
import { met } from "./game/since.js";
import { Arriving } from "./ui/Arriving.js";
import { drawn } from "./ui/drawn.js";
import { Loading } from "./ui/kit.js";
import { Safety } from "./ui/Safety.js";
import { covered } from "./ui/back.js";
import { GoneLeague } from "./ui/Gone.js";
import { fetchLeague, LeagueGone, leagueVersion, markSent, markUnsent, onlineEnabled, pushLeague, unsent, watchAccount, watchLeague, type Account } from "./online/cloud.js";
import { oweGames, shareGames } from "./online/games.js";
import { settle } from "./game/moves.js";
import { arrivals, inbox, onClock, waiting } from "./game/inbox.js";
import { useLeagueChat, type LeagueChat } from "./online/useChat.js";
import { compactBox } from "./game/boxes.js";
import { Moves } from "./screens/Moves.js";
import { Chat } from "./screens/Chat.js";
import { editsOf, mergeLeague, mineIds, openClubs, reconcile, runs } from "./online/merge.js";
import { InviteSheet, Join, linkedCode, pendingCode, pickClubIn } from "./screens/Join.js";
import { Help } from "./screens/Help.js";
import { Title } from "./screens/Title.js";
import { NewLeague } from "./screens/NewLeague.js";
import { Saves } from "./screens/Saves.js";
import { Draft } from "./screens/Draft.js";
import { Season } from "./screens/Season.js";
import { Scores } from "./screens/Scores.js";
import { News } from "./screens/News.js";
import { Club } from "./screens/Club.js";
import { Studio } from "./screens/Studio.js";
import { Leaders } from "./screens/Leaders.js";
import { Cards } from "./screens/Cards.js";
import { Parks } from "./screens/Parks.js";
import { Live } from "./screens/Live.js";
import { Exhibition, linkedGame } from "./screens/Exhibition.js";
import { Stars } from "./screens/Stars.js";
import { Manager } from "./screens/Manager.js";
import { backupBoxes, backupLeague, freshenLeagues, pushRoom, syncAccount, syncRoom } from "./online/backup.js";
import { Room } from "./screens/Room.js";

export const APP_NAME = "Pennant Chase";

export type View = "title" | "new" | "saves" | "room" | "draft" | "season" | "scores" | "club" | "manager" | "leaders" | "cards" | "parks" | "howto" | "about" | "live" | "join" | "help" | "moves" | "chat" | "studio" | "news" | "stars" | "exhibition";
const VIEWS: View[] = ["join", "help", "title", "new", "saves", "room", "draft", "season", "scores", "club", "manager", "leaders", "cards", "parks", "howto", "about", "live", "moves", "chat", "studio", "news", "stars", "exhibition"];
const LEAGUE_VIEWS = new Set<View>(["draft", "season", "scores", "club", "manager", "leaders", "live", "moves", "chat", "studio", "news", "stars"]);

export interface Game {
  store: SaveStore;
  data: GameData | null;
  league: LeagueSave | null;
  pool: Pool | null;
  summaries: LeagueSummary[];
  go: (v: View) => void;
  view: View;
  toast: (msg: string) => void;
  ensureData: () => Promise<GameData>;
  /** Replace the league and save it (with any new box scores). */
  commit: (s: LeagueSave, games?: StoredGame[]) => Promise<void>;
  /** Change the open league as it is right now, if it's still the one open (D-202): for a page that saves by itself, maybe as it closes. */
  amend: (id: string, change: (now: LeagueSave) => LeagueSave | null) => Promise<void>;
  open: (id: string) => Promise<void>;
  close: () => void;
  refresh: () => Promise<void>;
  /** A pool priced for the Standard league, for browsing cards outside a league. */
  browsePool: () => Promise<Pool>;
  /** Show a full-screen working message (null clears it). */
  working: (label: string | null) => void;
  /** Price a league's pool (cached by its settings). */
  preparePool: (s: LeagueSave, d: GameData) => Promise<Pool>;
  /** Online play (D-106): on for this site, and who is signed in. */
  online: boolean;
  account: Account | null;
  /** Open a league from the league server (fetching the latest copy). */
  openCloud: (id: string) => Promise<void>;
  /** Where an online league stands with the server (D-191): everything sent, sending, waiting for a connection, or no longer there for this account. */
  sync: Sync;
  /**
   * The open league as it is now, checked against the server first when it is
   * online (D-191): what to build on before playing days or starting a season.
   * Null when the server can't be reached.
   */
  fresh: () => Promise<LeagueSave | null>;
  /** The open league's chat, live on every page (D-191). */
  chat: LeagueChat;
}
export type Sync = "live" | "sending" | "waiting" | "gone";

/** What a league's priced pool depends on. A dynasty's own players (D-163) change every offseason: they are part of it. */
function poolKey(s: LeagueSave): string {
  const dyn = dynCards(s);
  return `${s.id}|${JSON.stringify(s.settings.pool)}|${JSON.stringify(s.settings.economy)}|${s.settings.season.usageCap}|${s.settings.season.games}|${s.settings.rules.environment}|${s.settings.rules.environmentYear}|${s.settings.rules.environmentLeague}|${s.settings.rules.dh}|${s.settings.basics.teams}|${s.seasonNo}|${dyn.length}|${dyn[0]?.id ?? ""}`;
}
const gamesIn = (s: LeagueSave) => (s.season?.games.length ?? 0) + (s.post?.state.games.length ?? 0);

export const Ctx = createContext<Game | null>(null);
export const useGame = () => useContext(Ctx)!;

const LAST = "pl-last-league";
const readHash = (): View => {
  const h = location.hash.slice(1) as View;
  // An invite link (?join=CODE) lands on the join screen, even after a sign-in round trip.
  if (new URLSearchParams(location.search).has("join") && (h === "title" || !VIEWS.includes(h))) return "join";
  // So does a game a friend sent (?vs=, D-208).
  if (linkedGame() && (h === "title" || !VIEWS.includes(h))) return "exhibition";
  return VIEWS.includes(h) ? h : "title";
};

export function App() {
  const [store, setStore] = useState<SaveStore | null>(null);
  const [data, setData] = useState<GameData | null>(null);
  const [progress, setProgress] = useState<Arrivals | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** The team picture stays up while the first cards are priced (D-211). */
  const picture = useRef<Arrivals | null>(null);
  const [league, setLeague] = useState<LeagueSave | null>(null);
  const [pool, setPool] = useState<Pool | null>(null);
  const [summaries, setSummaries] = useState<LeagueSummary[]>([]);
  const [view, setView] = useState<View>(readHash);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The site has a newer version of the game than this page runs (D-193). */
  const [newer, setNewer] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const poolFor = useRef<string>("");
  const poolRef = useRef<Pool | null>(null);
  // Priced for a copy of the league that is about to show.
  const priced = useRef<{ key: string; pool: Pool } | null>(null);
  const dataRef = useRef<GameData | null>(null);
  dataRef.current = data;
  const browse = useRef<Promise<Pool> | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const accountRef = useRef<Account | null>(null);
  const leagueRef = useRef<LeagueSave | null>(null);
  leagueRef.current = league;
  const pushTimer = useRef<number | null>(null);
  const pushing = useRef<Promise<void> | null>(null);
  const pulling = useRef<Promise<void> | null>(null);
  // What was changed while a push was on its way (it goes with the next one), and the newest version anybody mentioned.
  const since = useRef<Set<string>>(new Set());
  const heard = useRef(0);
  const lastCheck = useRef<{ id: string; at: number }>({ id: "", at: 0 });
  // Resolves once we know who is signed in (or that nobody is).
  const ready = useRef<{ p: Promise<void>; done: () => void } | null>(null);
  if (!ready.current) { let done = () => {}; const p = new Promise<void>((r) => { done = r; }); ready.current = { p, done }; }
  const [sync, setSync] = useState<Sync>("live");
  const backupTimer = useRef<number | null>(null);
  const backupBox = useRef<{ id: string; rows: { key: string; box: ReturnType<typeof compactBox> }[] }[]>([]);
  useEffect(() => {
    let off = () => {}, on = true, again = 0, wait = 2000, known = false;
    const start = (): Promise<void> => watchAccount((a) => {
      const signedIn = known && !accountRef.current;
      known = true;
      accountRef.current = a; setAccount(a);
      if (a && rememberMe(a.id)) void reindex();
      ready.current!.done();
      // One manager name (D-128): signed in, the account's name is the profile on this device too.
      if (a && a.name !== "Manager") { const me = loadProfile(); if (!me || me.name !== a.name) saveLocalProfile({ name: a.name, color: me?.color ?? a.color, created: me?.created ?? Date.now() }); }
      // Just signed in with an invite waiting: straight to it. Coming back another day, the main menu has it instead (D-196).
      if (a && signedIn && pendingCode() && location.hash !== "#join") location.hash = "join";
    }).then((f) => { if (on) off = f; else f(); }).catch(() => {
      // No signal as the page opened: go on without the account, and keep asking for it (D-193).
      ready.current!.done();
      if (on) { again = window.setTimeout(() => void start(), wait); wait = Math.min(60_000, wait * 2); }
    });
    void start();
    return () => { on = false; off(); window.clearTimeout(again); };
  }, []);

  // The title screen and My leagues show where every online league stands now, not when this device last had it open (D-191).
  useEffect(() => {
    if (!store || !account || (view !== "title" && view !== "saves")) return;
    let alive = true;
    const look = () => {
      if (document.visibilityState === "hidden") return;
      void freshenLeagues(store, leagueRef.current?.id).then(async (any) => { if (any && alive) setSummaries(await store.list()); }).catch(() => { /* offline: the list stays as it was */ });
    };
    look();
    const t = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener("visibilitychange", look); };
  }, [store, account?.id, view]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A different person signed in on this device: "my club" in the league list is now theirs. */
  const reindex = async () => {
    const st = await makeStore();
    for (const x of await st.list()) { const s = await st.load(x.id).catch(() => null); if (s?.online) await st.save(s); }
    setSummaries(await st.list());
  };

  useEffect(() => { makeStore().then(async (s) => { setStore(s); setSummaries(await s.list()); }); }, []);

  // Account backup (D-140): signed in, every league on this device goes to the
  // account and every league in the account comes back to this device.
  useEffect(() => {
    if (!store || !account) return;
    let alive = true;
    // Following an invite, the league just joined isn't "brought back".
    const joining = !!pendingCode();
    syncAccount(store, account).then(async (r) => {
      if (!alive) return;
      setSummaries(await store.list());
      if (r.restored && !joining) toast(`Brought back ${r.restored} league${r.restored === 1 ? "" : "s"} from your account.`);
      else if (r.sent) toast(`Backed up ${r.sent} league${r.sent === 1 ? "" : "s"} to your account.`);
    }).catch(() => { /* offline: the next sign-in or change tries again */ });
    void syncRoom(account).catch(() => {});
    // The trophy room follows the account too (D-144): a moment after each change.
    let t = 0;
    const onRoom = () => { window.clearTimeout(t); t = window.setTimeout(() => { if (accountRef.current) void pushRoom(accountRef.current).catch(() => {}); }, 1500); };
    window.addEventListener("pl-room", onRoom);
    return () => { alive = false; window.removeEventListener("pl-room", onRoom); window.clearTimeout(t); };
  }, [store, account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => setView(readHash());
    // popstate too: Back to an invite's address (?join=CODE) is no change of hash to a browser.
    for (const e of ["hashchange", "popstate"]) window.addEventListener(e, on);
    return () => { for (const e of ["hashchange", "popstate"]) window.removeEventListener(e, on); };
  }, []);

  const toast = useCallback((m: string) => { setMsg(m); window.setTimeout(() => setMsg((x) => (x === m ? null : x)), Math.max(3200, m.length * 60)); }, []);
  // A tap anywhere clears a message that has been up long enough to read at a glance: it never stays over a button (D-191).
  useEffect(() => {
    if (!msg) return;
    const since = Date.now(), tap = () => { if (Date.now() - since > 700) setMsg((x) => (x === msg ? null : x)); };
    window.addEventListener("pointerdown", tap, true);
    return () => window.removeEventListener("pointerdown", tap, true);
  }, [msg]);
  const go = useCallback((v: View) => {
    const to = v === "title" ? "" : v;
    // From a card or a dialog, the next page takes the place of the step Back would have closed it with (D-196).
    // Leaving an invite takes its code out of the address too, or the main menu would count as following the link again; the menu keeps the invite.
    if ((linkedCode() && v !== "join") || (linkedGame() && v !== "exhibition")) history[covered() ? "replaceState" : "pushState"](null, "", location.pathname + (to && `#${to}`));
    else if (location.hash.slice(1) !== v) { if (covered()) location.replace(`#${to}`); else location.hash = to; }
    setView(v);
    window.scrollTo(0, 0);
  }, []);

  const ensureData = useCallback(async () => {
    if (data) return data;
    try {
      const d = await loadGame((p) => { picture.current = p; setProgress(p); });
      setData(d);
      setProgress(null);
      return d;
    } catch (e) {
      setProgress(null);
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    }
  }, [data]);

  // Every road leads to the players: bring them in while somebody reads the title page or their invite (D-211).
  useEffect(() => { const t = window.setTimeout(readAhead, 1500); return () => window.clearTimeout(t); }, []);

  /** Work out what every card costs: about a second, with a word on screen first. */
  const pricing = useCallback(async (work: () => Pool, label = "Pricing every card for this league's sim"): Promise<Pool> => {
    setBusy(label);
    try { await drawn(); return work(); } finally { picture.current = null; setBusy(null); }
  }, []);
  /** A league's priced pool (kept until the league or its settings change). */
  const price = useCallback(async (s: LeagueSave, d: GameData): Promise<Pool> => {
    const key = poolKey(s);
    if (poolFor.current === key && poolRef.current) return poolRef.current;
    if (priced.current?.key === key) return priced.current.pool;
    const p = await pricing(() => {
      const dyn = dynCards(s), base = s.settings.pool.mode === "prime" ? peakOf(d.season, d.stray) : d.season;
      return leaguePool(dyn.length ? [...base, ...dyn] : base, s.settings, environment(s.settings, d.envs), d.teams, d.spread);
    });
    priced.current = { key, pool: p };
    return p;
  }, [pricing]);
  const showPool = useCallback((s: LeagueSave, p: Pool) => { poolFor.current = poolKey(s); poolRef.current = p; priced.current = null; setPool(p); }, []);
  const preparePool = useCallback(async (s: LeagueSave, d: GameData) => { const p = await price(s, d); showPool(s, p); return p; }, [price, showPool]);

  const refresh = useCallback(async () => { if (store) setSummaries(await store.list()); }, [store]);

  /** Say what a newer copy brought: Opening Day opens by itself, and new results are announced. */
  const announce = useCallback((was: LeagueSave, now: LeagueSave) => {
    const played = gamesIn(now) - gamesIn(was);
    const mine = arrivals(was, now, accountRef.current?.id);
    const opened = was.phase === "build" && now.phase !== "build";
    if (opened && ["#draft", "#studio"].includes(location.hash)) go("season");
    if (mine.length) toast(mine.slice(0, 2).join(" "));
    else if (opened) toast(`Play ball! The ${now.name} season has started.`);
    else if ((now.seasonNo ?? 1) > (was.seasonNo ?? 1)) toast(`Season ${now.seasonNo} is open. ${isDynasty(now.settings) ? "The rookie draft is in the draft room." : "Your roster came back with you: change what you like in the draft room, then say you're done."}`);
    else if (played > 0) toast(`${played} new result${played === 1 ? "" : "s"} just came in.`);
  }, [toast, go]);

  /** Take the server's copy into the open league, with what this device hasn't sent yet kept on top (D-191). */
  const take = useCallback(async (theirs: LeagueSave, edits: () => Iterable<string>) => {
    for (;;) {
      const now = leagueRef.current, me = accountRef.current;
      if (!me || !now?.online || now.id !== theirs.id) return;
      const mine = [...edits()], joined = mergeLeague(now, theirs, me.id, mine);
      // A new dynasty season has new players: price them first. Moves someone else made (D-114) are carried out here too.
      const p = dataRef.current ? await price(joined, dataRef.current) : null;
      if (leagueRef.current !== now) continue;
      const next = p ? reconcile(joined, now, me.id, mine, p) : joined;
      if (p && p !== poolRef.current) showPool(next, p);
      setLeague(next);
      leagueRef.current = next;
      announce(now, next);
      await store?.save(next);
      if (store) setSummaries(await store.list());
      return;
    }
  }, [store, price, showPool, announce]);

  /** Bring the open league up to date with the server's copy. One at a time; if more came in meanwhile, once more. */
  const pull = useCallback((id: string): Promise<void> => {
    pulling.current ??= (async () => {
      for (let i = 0; i < 4; i++) {
        const theirs = await fetchLeague(id);
        if (theirs.online!.version > (leagueRef.current?.online?.version ?? 0)) await take(theirs, () => unsent(id));
        if (leagueRef.current?.id !== id || heard.current <= (leagueRef.current.online?.version ?? 0)) break;
      }
    })().finally(() => { pulling.current = null; });
    return pulling.current;
  }, [take]);

  /**
   * Send the open online league now (D-191). One push at a time; a change made
   * while one is on its way goes with the next. What was changed is kept in
   * the browser until the server has it, so a phone that closes too soon
   * sends it later.
   */
  const pushNow = useCallback((): Promise<void> => {
    if (pushTimer.current) { window.clearTimeout(pushTimer.current); pushTimer.current = null; }
    if (pushing.current) return pushing.current;
    const me = accountRef.current, cur = leagueRef.current;
    if (!me || !cur?.online || !unsent(cur.id).size) return Promise.resolve();
    const id = cur.id, mine = [...unsent(id)];
    since.current = new Set();
    setSync("sending");
    pushing.current = (async () => {
      let ok = false;
      try {
        const sent = await pushLeague(cur, me, mine, async (m, was) => (dataRef.current ? reconcile(m, was, me.id, mine, await price(m, dataRef.current)) : m));
        markSent(id, since.current);
        await take(sent, () => since.current);
        setSync("live");
        ok = true;
        // The league has these days now: their box scores and replays follow.
        if (store) void shareGames(store, sent).catch(() => {});
      } catch (e) {
        // Kept on this device: the next change, a return to the app or a new connection sends it.
        setSync(e instanceof LeagueGone ? "gone" : "waiting");
        if (e instanceof NewerSave) setNewer(true);
      }
      pushing.current = null;
      const after = leagueRef.current;
      if (after?.online && unsent(after.id).size && (ok || after !== cur) && !pushTimer.current) pushTimer.current = window.setTimeout(() => void pushNow(), 1200);
      if (ok && after?.id === id && heard.current > (after.online?.version ?? 0)) void pull(id).catch(() => {});
    })();
    return pushing.current;
  }, [store, price, take, pull]);

  /** Send an online league to the server, a moment after the last change (D-106). */
  const schedulePush = useCallback((s: LeagueSave) => {
    if (!s.online) return;
    if (!accountRef.current) { setSync("waiting"); return; }
    setSync("sending");
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => void pushNow(), 1200);
  }, [pushNow]);

  /** Back up an offline league to the account, a few seconds after the last change (D-140). */
  const scheduleBackup = useCallback((s: LeagueSave, games?: StoredGame[]) => {
    if (s.online || !accountRef.current) return;
    if (games?.length) backupBox.current.push({ id: s.id, rows: games.map((x) => ({ key: x.key, box: compactBox(x) })) });
    if (backupTimer.current) window.clearTimeout(backupTimer.current);
    backupTimer.current = window.setTimeout(async () => {
      const me = accountRef.current, cur = leagueRef.current;
      if (!me || !cur || cur.online) return;
      try {
        await backupLeague(cur, me);
        const queued = backupBox.current;
        backupBox.current = [];
        for (const q of queued) if (q.id === cur.id) await backupBoxes(q.id, q.rows, me);
      } catch { /* the next change or sign-in tries again */ }
    }, 2500);
  }, []);

  const commit = useCallback(async (s0: LeagueSave, games?: StoredGame[]) => {
    const was = leagueRef.current, me = accountRef.current?.id;
    let s = { ...s0, updated: Date.now() };
    if (s.online) {
      const edits = editsOf(was, s);
      // A long job (a month played through) can finish after someone else's change came in: it goes on top of that one.
      if (me && was?.online && was.id === s.id && was.online.version > s.online.version) {
        const joined = mergeLeague(s, was, me, edits);
        s = poolRef.current && poolFor.current === poolKey(joined) ? reconcile(joined, s, me, edits, poolRef.current) : joined;
      }
      markUnsent(s.id, edits);
      if (pushing.current) for (const e of edits) since.current.add(e);
      // Everyone in the league gets the box scores (D-117) and can watch the recent games (D-191), once the server has the days.
      if (games?.length) oweGames(s.id, games.map((x) => x.key));
    }
    setLeague(s);
    leagueRef.current = s;
    if (!store) return;
    try {
      await store.save(s);
      if (games?.length) await store.putGames(games);
      localStorage.setItem(LAST, s.id);
    } catch (e) {
      toast(`Couldn't save: ${e instanceof Error ? e.message : e}`);
    }
    schedulePush(s);
    scheduleBackup(s, games);
    setSummaries(await store.list());
  }, [store, toast, schedulePush, scheduleBackup]);

  const amend = useCallback(async (id: string, change: (now: LeagueSave) => LeagueSave | null) => {
    const now = leagueRef.current, next = now?.id === id ? change(now) : null;
    if (next) await commit(next);
  }, [commit]);

  /** Compare the open online league with the server: take what's newer, send what's waiting. False when the server can't be reached. */
  const checkServer = useCallback(async (id: string): Promise<boolean> => {
    const cur = leagueRef.current;
    if (!cur?.online || cur.online.id !== id || !accountRef.current) return false;
    try {
      const v = await leagueVersion(id);
      if (v === null) { setSync("gone"); return false; }
      if (v > (leagueRef.current?.online?.version ?? 0)) await pull(id);
      if (unsent(id).size) { await pushNow(); if (unsent(id).size && !pushTimer.current) return false; }
      else { setSync("live"); if (store && leagueRef.current?.id === id) void shareGames(store, leagueRef.current).catch(() => {}); }
      lastCheck.current = { id, at: Date.now() };
      return true;
    } catch (e) { setSync(e instanceof LeagueGone ? "gone" : "waiting"); if (e instanceof NewerSave) setNewer(true); return false; }
  }, [store, pull, pushNow]);

  const fresh = useCallback(async (): Promise<LeagueSave | null> => {
    const cur = leagueRef.current;
    if (!cur?.online) return cur;
    await Promise.race([ready.current!.p, new Promise((r) => setTimeout(r, 5000))]);
    if (!accountRef.current) return null;
    const id = cur.online.id;
    if (navigator.onLine !== false && lastCheck.current.id === id && Date.now() - lastCheck.current.at < 5000) return leagueRef.current;
    return (await checkServer(id)) ? leagueRef.current : null;
  }, [checkServer]);

  /**
   * An online league that is open follows the server (D-106): someone else's
   * move or a new day shows up here. A phone that slept misses live updates,
   * so the league also checks (D-191) when it opens, when the app comes back
   * to the front or gets a connection, and every half minute; and it sends
   * any change that never got out.
   */
  useEffect(() => {
    if (!league?.online || !account) return;
    const id = league.online.id;
    let off = () => {}, on = true;
    const check = () => { if (on && document.visibilityState !== "hidden") void checkServer(id); };
    check();
    heard.current = 0;
    watchLeague(id, (v) => {
      heard.current = Math.max(heard.current, v);
      // Our own push coming back, or somebody else's while ours is on its way: that push settles it.
      const cur = leagueRef.current;
      if (!pushing.current && cur?.online?.id === id && v > cur.online.version) void pull(id).catch(() => {});
    })
      .then((f) => { if (on) off = f; else f(); }).catch(() => {});
    // Leaving the app: send what's waiting right away instead of after the pause.
    const seen = () => { if (document.visibilityState === "hidden") void pushNow(); else check(); };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("online", check);
    const t = window.setInterval(check, 30_000);
    return () => { on = false; off(); document.removeEventListener("visibilitychange", seen); window.removeEventListener("online", check); window.clearInterval(t); };
  }, [league?.online?.id, account?.id, pull, pushNow, checkServer]);

  /**
   * Opening Day by the calendar (D-209): when the hour a league set has come,
   * the season starts by itself, on the commissioner's device or, if that one
   * isn't there, the next manager's. Everyone else gets it like any change.
   */
  const opener = useRef({ on: false, stuck: "" });
  const openUp = useCallback(async () => {
    const o = opener.current, s = leagueRef.current, me = accountRef.current?.id, d = dataRef.current;
    const at = (x: LeagueSave) => `${x.id}|${x.online?.version}|${x.opening?.at}`;
    if (o.on || !s || !me || !d || !poolRef.current || o.stuck === at(s) || !openingDue(s, siteNow() - turnToOpen(s, me))) return;
    o.on = true;
    try {
      await askTime();
      const now = await fresh();
      if (!now || leagueRef.current !== now || !openingDue(now, siteNow())) return;
      const show = LEAGUE_VIEWS.has(viewRef.current);
      if (show) setBusy("It's Opening Day. Filling the last rosters");
      const r = await openSeason(now, await price(now, d), d, { time: siteNow(), ...(show ? { onClub: (k, n) => setBusy(`It's Opening Day. The CPU clubs are building their rosters: ${k + 1} of ${n}`) } : {}) });
      if (r.why) {
        o.stuck = at(now);
        if (now.online?.owner === me) toast(`It's Opening Day, but the season can't start yet. ${r.why}`);
        return;
      }
      // Somebody changed the league while the rosters were being filled: the next look starts from theirs.
      if (leagueRef.current !== now) return;
      await commit(r.save);
      announce(now, r.save);
    } finally { setBusy(null); o.on = false; }
  }, [fresh, price, commit, announce, toast]);
  useEffect(() => {
    if (!league?.online || !league.opening || league.phase !== "build" || !account || !pool) return;
    void askTime().then(openUp);
    const t = window.setInterval(() => void openUp(), 3000);
    return () => window.clearInterval(t);
  }, [league?.id, league?.phase, league?.opening?.at, account?.id, pool, openUp]); // eslint-disable-line react-hooks/exhaustive-deps

  // A page left open for days runs old code (D-193): coming back to it after a while loads the new version, and otherwise a note offers it.
  useEffect(() => {
    let hidden = 0, asked = Date.now(), on = true;
    const look = async (awayMs: number) => {
      if (Date.now() - asked < 5 * 60_000) return;
      asked = Date.now();
      if (!(await newVersionOut()) || !on) return;
      const id = leagueRef.current?.online?.id;
      const waiting = !!pushing.current || !!pushTimer.current || (!!id && unsent(id).size > 0), typing = document.activeElement?.matches("input,textarea,select") ?? false;
      if (reloadQuietly({ view: viewRef.current, awayMs, unsent: waiting, busy: typing || !!document.querySelector(".sheet") })) location.reload();
      else setNewer(true);
    };
    const seen = () => { if (document.visibilityState === "hidden") hidden = Date.now(); else { const away = hidden ? Date.now() - hidden : 0; hidden = 0; void look(away); } };
    document.addEventListener("visibilitychange", seen);
    const t = window.setInterval(() => { if (document.visibilityState !== "hidden") void look(0); }, 15 * 60_000);
    return () => { on = false; document.removeEventListener("visibilitychange", seen); window.clearInterval(t); };
  }, []);

  /** Open a league. `just`: the server's copy, when the caller has only now fetched it. `stay`: keep the page the address asks for (a reload). */
  const openWith = useCallback(async (id: string, just?: LeagueSave | null, stay = false) => {
    if (!store) return;
    // Leaving another league a second after a change to it: send that first.
    void pushNow();
    const d = await ensureData();
    const mine = await store.load(id);
    if (!mine) { toast("That league is gone."); return; }
    met(mine);
    let s = mine, theirs = just ?? null;
    // An online league: know who's signed in, then catch up with the server first.
    if (s.online) await Promise.race([ready.current!.p, new Promise((r) => setTimeout(r, 5000))]);
    const me = accountRef.current?.id, edits = [...unsent(id)];
    if (s.online && me) {
      try { theirs ??= await fetchLeague(s.online.id); } catch (e) { toast(e instanceof LeagueGone ? `${e.message} This is the last copy on this device.` : "Offline: showing this device's copy of the league."); }
      if (theirs) { s = mergeLeague(mine, theirs, me, edits); lastCheck.current = { id: s.id, at: Date.now() }; }
    }
    const p = await preparePool(s, d);
    if (theirs && me) { s = reconcile(s, mine, me, edits, p); await store.save(s); setSummaries(await store.list()); }
    else if (s.tx?.length) s = settle(s, p);
    setLeague(s);
    leagueRef.current = s;
    try { localStorage.setItem(LAST, id); } catch { /* storage may be off */ }
    // Phones reload a page that sat in the background: come back to the same one. A live game doesn't pick up where it was, so that one goes to the league.
    if (stay && LEAGUE_VIEWS.has(readHash()) && readHash() !== "live") return;
    go(s.phase === "build" ? "draft" : "season");
  }, [store, ensureData, preparePool, go, toast, pushNow]);
  const open = useCallback((id: string) => openWith(id), [openWith]);

  const openCloud = useCallback(async (id: string) => {
    if (!store) return;
    setBusy("Fetching the league");
    try {
      const theirs = await fetchLeague(id);
      if (!(await store.load(id))) await store.save(theirs);
      setBusy(null);
      await openWith(id, theirs);
    } catch (e) {
      setBusy(null);
      toast(`Couldn't open it: ${e instanceof Error ? e.message : e}`);
    }
  }, [store, openWith, toast]);

  const close = useCallback(() => { void pushNow(); setLeague(null); leagueRef.current = null; setPool(null); poolRef.current = null; poolFor.current = ""; go("title"); }, [go, pushNow]);

  const browsePool = useCallback(async () => {
    browse.current ??= (async () => {
      const d = await ensureData();
      const s = fromPreset("standard", "Browse");
      return pricing(() => leaguePool(d.season, s, environment(s, d.envs), d.teams, d.spread), "Pricing every card");
    })();
    return browse.current;
  }, [ensureData, pricing]);

  // A league view with no league open: reopen the last one, or go home.
  useEffect(() => {
    if (!store || league || !LEAGUE_VIEWS.has(view)) return;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch { /* ignore */ }
    if (last) openWith(last, null, true).catch(() => go("title")); else go("title");
  }, [store, league, view]);

  // A league loaded but its pool not ready (after an import): price it.
  useEffect(() => { if (league && data && !pool) preparePool(league, data); }, [league, data, pool]);

  // The league's chat follows along on every page: a new message says so unless the chat is on screen.
  const chatId = onlineEnabled && account && league?.online && league.settings.social.chat ? league.online.id : undefined;
  const chat = useLeagueChat(chatId, account?.id, (m) => { if (location.hash !== "#chat") toast(`${m.name}: ${m.body.length > 90 ? `${m.body.slice(0, 87).trimEnd()}...` : m.body}`); });

  const game = useMemo<Game | null>(() => store && {
    store, data, league, pool, summaries, go, view, toast, ensureData, commit, amend, open, close, refresh, browsePool, preparePool, working: setBusy,
    online: onlineEnabled, account, openCloud, sync, fresh, chat,
  }, [store, data, league, pool, summaries, go, view, toast, ensureData, commit, amend, open, close, refresh, browsePool, preparePool, account, openCloud, sync, fresh, chat]);

  if (!game) return <Loading label="Opening the clubhouse" />;
  const needsLeague = LEAGUE_VIEWS.has(view);
  let body: React.ReactNode;
  if (error) body = <div className="wrap section"><div className="card"><h2>Couldn't load the game</h2><p>{error}</p><button className="btn go" onClick={() => { setError(null); location.reload(); }}>Try again</button></div></div>;
  else if (progress) body = <Arriving {...progress} />;
  else if (busy) body = picture.current ? <Arriving {...picture.current} note={busy} /> : <Loading label={busy} />;
  else if (needsLeague && (!league || !pool)) body = <Loading label="Opening your league" />;
  else body = (
    <>
      {view === "title" && <Title />}
      {view === "new" && <NewLeague />}
      {view === "saves" && <Saves />}
      {view === "room" && <Room />}
      {view === "draft" && <Draft />}
      {view === "season" && <Season />}
      {view === "scores" && <Scores />}
      {view === "news" && <News />}
      {view === "club" && <Club />}
      {view === "studio" && <Studio />}
      {view === "manager" && <Manager />}
      {view === "leaders" && <Leaders />}
      {view === "live" && <Live />}
      {view === "stars" && <Stars />}
      {view === "exhibition" && <Exhibition />}
      {view === "cards" && <Cards />}
      {view === "parks" && <Parks />}
      {view === "howto" && <Help />}
      {view === "about" && <Help />}
      {view === "join" && <Join />}
      {view === "help" && <Help />}
      {view === "moves" && <Moves />}
      {view === "chat" && <Chat />}
    </>
  );
  return (
    <Ctx.Provider value={game}>
      {view !== "title" && <TopBar />}
      <main style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {newer && <div className="wrap" style={{ paddingTop: 14 }}><div className="note newver" role="status"><span><b>A new version of the game is out.</b> Your leagues carry on where they are.</span><button className="btn go small" onClick={() => location.reload()}>Load it</button></div></div>}
        <Safety at={`${view}|${league?.id ?? ""}`} onMenu={view === "title" ? undefined : () => go("title")}>{league?.online && account && sync === "gone" && LEAGUE_VIEWS.has(view) && <GoneLeague key={league.id} />}<NoClub />{body}</Safety>
      </main>
      {view !== "title" && <Footer />}
      {!persistent && view !== "title" && <div className="toast" role="status">This browser isn't keeping saves (private mode?). Copy a save code from My leagues before you leave.</div>}
      {msg && <div className="toast" role="status">{msg}</div>}
    </Ctx.Provider>
  );
}

function TopBar() {
  const g = useGame();
  const l = g.league;
  const [invite, setInvite] = useState(false);
  const [auto, setAuto] = useState(false);
  // Phones: the menu scrolls sideways. Fade the edge that has more tabs past it,
  // and bring the current tab into view.
  const navRef = useRef<HTMLElement>(null);
  // The header's height, for things that stick just under it (the club builder's live look, D-173).
  const headRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = headRef.current;
    if (!h || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--top-h", `${h.offsetHeight}px`));
    ro.observe(h);
    return () => ro.disconnect();
  }, []);
  const [more, setMore] = useState("");
  const measure = useCallback(() => {
    const n = navRef.current;
    if (!n) return;
    const left = n.scrollLeft > 4, right = n.scrollLeft + n.clientWidth < n.scrollWidth - 4;
    setMore(left && right ? "both" : left ? "left" : right ? "right" : "");
  }, []);
  useEffect(() => {
    const n = navRef.current;
    const cur = n?.querySelector<HTMLElement>("[aria-current=page]");
    if (n && cur && n.scrollWidth > n.clientWidth) n.scrollTo({ left: Math.max(0, cur.offsetLeft - n.clientWidth / 2 + cur.offsetWidth / 2) });
    measure();
  }, [g.view, l?.phase, measure]);
  useEffect(() => { window.addEventListener("resize", measure); return () => window.removeEventListener("resize", measure); }, [measure]);
  // The draft room's "Invite friends" step opens the same sheet (D-148).
  useEffect(() => {
    const open = (e: Event) => { setAuto(!!(e as CustomEvent<{ auto?: boolean }>).detail?.auto); setInvite(true); };
    window.addEventListener("pl-invite", open);
    return () => window.removeEventListener("pl-invite", open);
  }, []);
  // A club of your own to build: the builder is a tab until Opening Day, then a button on My club (D-182).
  const builds = !!l?.clubs.some((c) => !c.real && runs(l, c, g.account?.id));
  const box = useMemo(() => (l ? inbox(l, g.account?.id) : null), [l, g.account?.id]);
  const calls = box ? waiting(box) : 0, unread = g.chat.unread, turn = l?.online && onClock(l, g.account?.id) ? 1 : 0;
  const count: Partial<Record<View, number>> = { moves: calls, chat: unread, draft: turn }, all = calls + unread + turn;
  const what = [turn ? "your pick in the rookie draft" : "", box?.offers.length ? `${box.offers.length} trade offer${box.offers.length === 1 ? "" : "s"}` : "", box?.approve.length ? `${box.approve.length} trade${box.approve.length === 1 ? "" : "s"} to approve` : "", unread ? `${unread} new message${unread === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  // A tab in the background says so in its title.
  useEffect(() => { document.title = all ? `(${all}) ${APP_NAME}` : APP_NAME; return () => { document.title = APP_NAME; }; }, [all]);
  const tabs: [View, string][] = l
    ? [
        ["draft", l.phase === "build" ? "Draft room" : "Roster"], ["season", l.phase === "build" ? "League" : "Season"],
        ...(l.phase !== "build" ? [["scores", "Scores"] as [View, string]] : []),
        ...(l.settings.social.newspaper ? [["news", "News"] as [View, string]] : []),
        ["club", "My club"], ...(builds && l.phase === "build" ? [["studio", "Club builder"] as [View, string]] : []), ["manager", "Manager"],
        ...(l.phase !== "build" && (l.settings.moves.trades || l.settings.moves.freeAgency || l.settings.rules.injuries) ? [["moves", "Moves"] as [View, string]] : []),
        ["leaders", "Stats"],
        ...(l.settings.social.chat ? [["chat", "Chat"] as [View, string]] : []),
        // The club builder holds the park editor (D-173); the park library stays on the main menu (D-182).
        ...(builds ? [] : [["parks", "Parks"] as [View, string]]), ["saves", "My leagues"],
      ]
    : [["saves", "My leagues"], ["new", "New league"], ["join", "Join"], ["exhibition", "Exhibition"], ["room", "Trophy room"], ["cards", "Players"], ["parks", "Parks"], ["help", "Help"]];
  return (
    <header className={`top${g.view === "live" ? " at-live" : ""}`} ref={headRef}>
      <div className="wrap">
        <button className="brand" onClick={() => g.go("title")} aria-label={`${APP_NAME}: main menu`}><i />{APP_NAME}</button>
        {l && <span className="leaguebar">{l.name}</span>}
        {what && <button className="mailsign" title={what} aria-label={`Waiting for you: ${what}`} onClick={() => g.go(turn ? "draft" : calls ? "moves" : "chat")}><Envelope />{all > 9 ? "9+" : all}</button>}
        {l?.online && <SyncSign />}
        <nav aria-label="Main" ref={navRef} onScroll={measure} data-more={more || undefined}>
          {tabs.map(([v, label]) => <button key={v} aria-current={g.view === v || (g.view === "stars" && v === "season") ? "page" : undefined} onClick={() => g.go(v)}>{label}{count[v] ? <span className="count" aria-label={`, ${count[v]} new`}>{count[v]! > 9 ? "9+" : count[v]}</span> : null}</button>)}
          {l && <button className="invite" onClick={() => { setAuto(false); setInvite(true); }}>{l.online ? "Invite" : "Invite friends"}</button>}
          {!l && g.online && <button className={`invite${g.account ? "" : " cta"}`} onClick={() => g.go("join")}>{g.account ? "Account" : "Sign in"}</button>}
          <button onClick={() => g.go("title")}>Menu</button>
        </nav>
      </div>
      {invite && <InviteSheet auto={auto} onClose={() => { setInvite(false); setAuto(false); }} />}
    </header>
  );
}

/** The pages about running a club. */
const CLUB_VIEWS = new Set<View>(["draft", "season", "club", "studio", "manager", "moves"]);
/** For somebody in an online league with no club of their own (they lost a race for one, came to follow, or their seat was opened): the way to get one (D-192). */
function NoClub() {
  const g = useGame(), l = g.league;
  if (!l?.online || !g.account || g.sync === "gone" || !CLUB_VIEWS.has(g.view) || mineIds(l, g.account.id).size) return null;
  const open = openClubs(l).length, code = l.online.code;
  if (!open) return null;
  return (
    <div className="wrap" style={{ paddingTop: 14 }}>
      <div className="note noclub"><span>You don't run a club in this league. {open === 1 ? "One is" : `${open} are`} open.</span><button className="btn go small" onClick={() => { pickClubIn(code); g.go("join"); }}>Pick a club</button></div>
    </div>
  );
}

/** A pixel envelope, drawn on a 12 by 9 grid. */
const Envelope = () => (
  <svg width="18" height="14" viewBox="0 0 12 9" shapeRendering="crispEdges" aria-hidden="true">
    <path fill="currentColor" d="M0 0h12v9H0z" /><path fill="#1E3B2F" d="M1 1h1v1H1zM2 2h1v1H2zM3 3h1v1H3zM4 4h1v1H4zM5 5h2v1H5zM7 4h1v1H7zM8 3h1v1H8zM9 2h1v1H9zM10 1h1v1h-1z" />
  </svg>
);

/** Where an online league stands with the server (D-191), in a word. Tap it for what that means. */
function SyncSign() {
  const g = useGame();
  const [word, more] = !g.account ? ["Signed out", "Sign in (Join page) to send your changes and see everyone else's."]
    : g.sync === "sending" ? ["Sending", "Your last change is on its way to the league."]
    : g.sync === "gone" ? ["Not in this league", "This league isn't on the league server any more, or you're no longer in it. This device keeps its last copy."]
    : g.sync === "waiting" && !(g.league && unsent(g.league.id).size) ? ["No signal", "The league server can't be reached, so this is the league as you last saw it. Nothing of yours is waiting to go out."]
    : g.sync === "waiting" ? ["Not sent yet", "The league server can't be reached. Your changes are safe on this device and go out as soon as it answers."]
    : ["Live", "Everything here is up to date with the league. Friends' moves and new results show up by themselves."];
  return <button className={`syncsign ${g.account ? g.sync : "waiting"}`} title={more} aria-label={`${word}: ${more}`} onClick={() => (g.account ? g.toast(more) : g.go("join"))}><i aria-hidden="true" /><span>{word}</span></button>;
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <p><b>Data.</b> The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at <a href="https://www.retrosheet.org" target="_blank" rel="noreferrer">www.retrosheet.org</a>.</p>
        <p>Player, team and league statistics from the Lahman Baseball Database (SABR, CC BY-SA 3.0), with Negro Leagues statistics from Seamheads; player IDs from the Chadwick Register (ODC-BY). Real club names appear only as historical labels. No logos, no photos, not affiliated with any league.</p>
      </div>
    </footer>
  );
}
