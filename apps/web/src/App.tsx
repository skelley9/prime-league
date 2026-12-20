/**
 * The app shell: one game state, hash routes (#draft, #season ...), the data
 * load with real progress, and saving after every change.
 */
import { loadProfile, saveProfile as saveLocalProfile } from "./game/profile.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Pool } from "@prime/draft";
import { fromPreset } from "@prime/league";
import { loadGame, loadPeak, type GameData } from "./data/load.js";
import type { LeagueSave } from "./game/model.js";
import { environment, leaguePool } from "./game/rules.js";
import { dynCards } from "./game/dynasty.js";
import { makeStore, persistent, type LeagueSummary, type SaveStore } from "./game/store.js";
import type { StoredGame } from "./game/league.js";
import { Loading } from "./ui/kit.js";
import { fetchLeague, onlineEnabled, pushLeague, putBoxes, watchAccount, watchLeague, type Account } from "./online/cloud.js";
import { settle } from "./game/moves.js";
import { compactBox } from "./game/boxes.js";
import { Moves } from "./screens/Moves.js";
import { Chat } from "./screens/Chat.js";
import { mergeLeague } from "./online/merge.js";
import { InviteSheet, Join, pendingCode } from "./screens/Join.js";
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
import { Manager } from "./screens/Manager.js";
import { backupBoxes, backupLeague, pushRoom, syncAccount, syncRoom } from "./online/backup.js";
import { Room } from "./screens/Room.js";

export const APP_NAME = "Pennant Chase";

export type View = "title" | "new" | "saves" | "room" | "draft" | "season" | "scores" | "club" | "manager" | "leaders" | "cards" | "parks" | "howto" | "about" | "live" | "join" | "help" | "moves" | "chat" | "studio" | "news";
const VIEWS: View[] = ["join", "help", "title", "new", "saves", "room", "draft", "season", "scores", "club", "manager", "leaders", "cards", "parks", "howto", "about", "live", "moves", "chat", "studio", "news"];
const LEAGUE_VIEWS = new Set<View>(["draft", "season", "scores", "club", "manager", "leaders", "live", "moves", "chat", "studio", "news"]);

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
}

export const Ctx = createContext<Game | null>(null);
export const useGame = () => useContext(Ctx)!;

const LAST = "pl-last-league";
const readHash = (): View => {
  const h = location.hash.slice(1) as View;
  // An invite link (?join=CODE) lands on the join screen, even after a sign-in round trip.
  if (new URLSearchParams(location.search).has("join") && (h === "title" || !VIEWS.includes(h))) return "join";
  return VIEWS.includes(h) ? h : "title";
};

export function App() {
  const [store, setStore] = useState<SaveStore | null>(null);
  const [data, setData] = useState<GameData | null>(null);
  const [progress, setProgress] = useState<{ label: string; loaded: number; total: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [league, setLeague] = useState<LeagueSave | null>(null);
  const [pool, setPool] = useState<Pool | null>(null);
  const [summaries, setSummaries] = useState<LeagueSummary[]>([]);
  const [view, setView] = useState<View>(readHash);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const poolFor = useRef<string>("");
  const poolRef = useRef<Pool | null>(null);
  const browse = useRef<Promise<Pool> | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const accountRef = useRef<Account | null>(null);
  const leagueRef = useRef<LeagueSave | null>(null);
  leagueRef.current = league;
  const pushTimer = useRef<number | null>(null);
  const backupTimer = useRef<number | null>(null);
  const backupBox = useRef<{ id: string; rows: { key: string; box: ReturnType<typeof compactBox> }[] }[]>([]);
  useEffect(() => {
    let off = () => {};
    watchAccount((a) => {
      accountRef.current = a; setAccount(a);
      // One manager name (D-128): signed in, the account's name is the profile on this device too.
      if (a && a.name !== "Manager") { const me = loadProfile(); if (!me || me.name !== a.name) saveLocalProfile({ name: a.name, color: me?.color ?? a.color, created: me?.created ?? Date.now() }); }
      // Just signed in with an invite waiting: straight to it.
      if (a && pendingCode() && location.hash !== "#join") location.hash = "join";
    }).then((f) => { off = f; }).catch(() => {});
    return () => off();
  }, []);

  useEffect(() => { makeStore().then(async (s) => { setStore(s); setSummaries(await s.list()); }); }, []);

  // Account backup (D-140): signed in, every league on this device goes to the
  // account and every league in the account comes back to this device.
  useEffect(() => {
    if (!store || !account) return;
    let alive = true;
    syncAccount(store, account).then(async (r) => {
      if (!alive) return;
      setSummaries(await store.list());
      if (r.restored) toast(`Brought back ${r.restored} league${r.restored === 1 ? "" : "s"} from your account.`);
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
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const toast = useCallback((m: string) => { setMsg(m); window.setTimeout(() => setMsg((x) => (x === m ? null : x)), 3200); }, []);
  const go = useCallback((v: View) => {
    if (location.hash.slice(1) !== v) location.hash = v === "title" ? "" : v;
    setView(v);
    window.scrollTo(0, 0);
  }, []);

  const ensureData = useCallback(async () => {
    if (data) return data;
    try {
      const d = await loadGame((p) => setProgress(p));
      setData(d);
      setProgress(null);
      return d;
    } catch (e) {
      setProgress(null);
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    }
  }, [data]);

  /** Price the league's pool (about a second) when the league or its settings change. */
  const preparePool = useCallback(async (s: LeagueSave, d: GameData) => {
    // A dynasty's own players (D-163) change every offseason: they are part of the key.
    const dyn = dynCards(s);
    const key = `${s.id}|${JSON.stringify(s.settings.pool)}|${JSON.stringify(s.settings.economy)}|${s.settings.season.usageCap}|${s.settings.season.games}|${s.settings.rules.environment}|${s.settings.rules.environmentYear}|${s.settings.rules.dh}|${s.settings.basics.teams}|${s.seasonNo}|${dyn.length}|${dyn[0]?.id ?? ""}`;
    if (poolFor.current === key && poolRef.current) { setPool(poolRef.current); return poolRef.current; }
    setBusy("Pricing every card for this league's sim");
    await new Promise((r) => setTimeout(r, 30));
    const base = s.settings.pool.mode === "prime" ? await loadPeak(d, (p) => setProgress(p)) : d.season;
    const cards = dyn.length ? [...base, ...dyn] : base;
    setProgress(null);
    const p = leaguePool(cards, s.settings, environment(s.settings, d.envs), d.teams, d.spread);
    poolFor.current = key;
    poolRef.current = p;
    setPool(p);
    setBusy(null);
    return p;
  }, []);

  const refresh = useCallback(async () => { if (store) setSummaries(await store.list()); }, [store]);

  /** Send an online league to the server, a moment after the last change (D-106). */
  const schedulePush = useCallback((s: LeagueSave) => {
    if (!s.online || !accountRef.current) return;
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(async () => {
      const me = accountRef.current, cur = leagueRef.current;
      if (!me || !cur || cur.id !== s.id) return;
      try {
        const sent = await pushLeague(cur, me);
        // Keep the version (and anything merged in from others) without undoing newer local changes.
        if (leagueRef.current?.id === sent.id) {
          const now = leagueRef.current!;
          const next = now === cur ? sent : { ...now, online: sent.online };
          setLeague(next);
          await store?.save(next);
        }
      } catch (e) {
        toast(`Couldn't reach the league server: ${e instanceof Error ? e.message : e}. Your changes are kept here and sent next time.`);
      }
    }, 1200);
  }, [store, toast]);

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
        for (const q of queued) if (q.id === cur.id) await backupBoxes(q.id, q.rows);
      } catch { /* the next change or sign-in tries again */ }
    }, 2500);
  }, []);

  const commit = useCallback(async (s0: LeagueSave, games?: StoredGame[]) => {
    const s = { ...s0, updated: Date.now() };
    setLeague(s);
    leagueRef.current = s;
    if (!store) return;
    try {
      await store.save(s);
      if (games?.length) {
        await store.putGames(games);
        // Online: everyone in the league gets the box scores for game logs (D-117).
        if (s.online && accountRef.current) void putBoxes(s.online.id, games.map((x) => ({ key: x.key, box: compactBox(x) }))).catch(() => {});
      }
      localStorage.setItem(LAST, s.id);
    } catch (e) {
      toast(`Couldn't save: ${e instanceof Error ? e.message : e}`);
    }
    schedulePush(s);
    scheduleBackup(s, games);
    setSummaries(await store.list());
  }, [store, toast, schedulePush, scheduleBackup]);

  // An online league that is open follows the server: someone else's move or a new day shows up here.
  useEffect(() => {
    if (!league?.online || !account) return;
    let off = () => {};
    const id = league.online.id;
    watchLeague(id, async (v) => {
      const cur = leagueRef.current;
      if (!cur?.online || cur.id !== id || v <= cur.online.version) return;
      try {
        const remote = await fetchLeague(id);
        const joined = mergeLeague(leagueRef.current!, remote, account.id);
        // Moves someone else made (D-114) are carried out here too.
        const merged = poolRef.current && poolFor.current.startsWith(`${id}|`) ? settle(joined, poolRef.current) : joined;
        setLeague(merged);
        leagueRef.current = merged;
        await store?.save(merged);
      } catch { /* the next change will try again */ }
    }).then((f) => { off = f; }).catch(() => {});
    return () => off();
  }, [league?.online?.id, account?.id, store]);

  const open = useCallback(async (id: string) => {
    if (!store) return;
    const d = await ensureData();
    let s = await store.load(id);
    if (!s) { toast("That league is gone."); return; }
    // An online league: catch up with the server first.
    if (s.online && accountRef.current) {
      try { s = mergeLeague(s, await fetchLeague(s.online.id), accountRef.current.id); await store.save(s); } catch { toast("Offline: showing this device's copy of the league."); }
    }
    const p = await preparePool(s, d);
    if (s.tx?.length) s = settle(s, p);
    setLeague(s);
    try { localStorage.setItem(LAST, id); } catch { /* storage may be off */ }
    go(s.phase === "build" ? "draft" : "season");
  }, [store, ensureData, preparePool, go, toast]);

  const openCloud = useCallback(async (id: string) => {
    if (!store) return;
    setBusy("Fetching the league");
    try {
      const remote = await fetchLeague(id);
      const local = await store.load(id);
      const s = local && accountRef.current ? mergeLeague(local, remote, accountRef.current.id) : remote;
      await store.save(s);
      setBusy(null);
      await open(id);
    } catch (e) {
      setBusy(null);
      toast(`Couldn't open it: ${e instanceof Error ? e.message : e}`);
    }
  }, [store, open, toast]);

  const close = useCallback(() => { setLeague(null); setPool(null); poolRef.current = null; poolFor.current = ""; go("title"); }, [go]);

  const browsePool = useCallback(async () => {
    browse.current ??= (async () => {
      const d = await ensureData();
      const s = fromPreset("standard", "Browse");
      return leaguePool(d.season, s, environment(s, d.envs), d.teams, d.spread);
    })();
    return browse.current;
  }, [ensureData]);

  // A league view with no league open: reopen the last one, or go home.
  useEffect(() => {
    if (!store || league || !LEAGUE_VIEWS.has(view)) return;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch { /* ignore */ }
    if (last) open(last).catch(() => go("title")); else go("title");
  }, [store, league, view]);

  // A league loaded but its pool not ready (after an import): price it.
  useEffect(() => { if (league && data && !pool) preparePool(league, data); }, [league, data, pool]);

  const game = useMemo<Game | null>(() => store && {
    store, data, league, pool, summaries, go, view, toast, ensureData, commit, open, close, refresh, browsePool, preparePool, working: setBusy,
    online: onlineEnabled, account, openCloud,
  }, [store, data, league, pool, summaries, go, view, toast, ensureData, commit, open, close, refresh, browsePool, preparePool, account, openCloud]);

  if (!game) return <Loading label="Opening the clubhouse" />;
  const needsLeague = LEAGUE_VIEWS.has(view);
  let body: React.ReactNode;
  if (error) body = <div className="wrap section"><div className="card"><h2>Couldn't load the game</h2><p>{error}</p><button className="btn go" onClick={() => { setError(null); location.reload(); }}>Try again</button></div></div>;
  else if (progress) body = <Loading label={progress.label} loaded={progress.loaded} total={progress.total} />;
  else if (busy) body = <Loading label={busy} />;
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
      <main style={{ flex: 1, display: "flex", flexDirection: "column" }}>{body}</main>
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
  const builds = !!l?.clubs.some((c) => c.human && !c.real);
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
    : [["saves", "My leagues"], ["new", "New league"], ["join", "Join"], ["room", "Trophy room"], ["cards", "Players"], ["parks", "Parks"], ["help", "Help"]];
  return (
    <header className="top" ref={headRef}>
      <div className="wrap">
        <button className="brand" onClick={() => g.go("title")} aria-label={`${APP_NAME}: main menu`}><i />{APP_NAME}</button>
        {l && <span className="leaguebar">{l.name}</span>}
        <nav aria-label="Main" ref={navRef} onScroll={measure} data-more={more || undefined}>
          {tabs.map(([v, label]) => <button key={v} aria-current={g.view === v ? "page" : undefined} onClick={() => g.go(v)}>{label}</button>)}
          {l && <button className="invite" onClick={() => { setAuto(false); setInvite(true); }}>{l.online ? "Invite" : "Invite friends"}</button>}
          {!l && g.online && <button className={`invite${g.account ? "" : " cta"}`} onClick={() => g.go("join")}>{g.account ? "Account" : "Sign in"}</button>}
          <button onClick={() => g.go("title")}>Menu</button>
        </nav>
      </div>
      {invite && <InviteSheet auto={auto} onClose={() => { setInvite(false); setAuto(false); }} />}
    </header>
  );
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
