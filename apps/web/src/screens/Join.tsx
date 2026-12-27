/**
 * Online play (D-106): your account, joining a friend's league by code or
 * link, and inviting friends to yours. Built to take a minute: one email
 * field (no password), one code, one tap on a club.
 */
import { useEffect, useRef, useState } from "react";
import { useGame } from "../App.js";
import { loadProfile, saveProfile as saveLocalProfile } from "../game/profile.js";
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { fetchLeague, inviteLink, joinLeague, myLeagues, peekLeague, publicLeagues, publishLeague, pushLeague, putBoxes, saveProfile, serverAwake, SERVER_DOWN, signIn, signOut, type LobbyLeague, type Peek } from "../online/cloud.js";
import { PRESETS } from "@prime/league";
import { dropBackup, isBackup } from "../online/backup.js";
import { compactBox } from "../game/boxes.js";
import { claimClub, openClubs } from "../online/merge.js";
import { ClubSeats, markInvited } from "../ui/ClubSeats.js";
import { Seg, Sheet } from "../ui/kit.js";

const PENDING = "pl-pending-join";
const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

/** A code in the address (?join=ABC123) or left over from before a sign-in. */
export function pendingCode(): string {
  try {
    const q = new URLSearchParams(location.search).get("join");
    if (q) { localStorage.setItem(PENDING, clean(q)); return clean(q); }
    return localStorage.getItem(PENDING) ?? "";
  } catch { return ""; }
}
const forget = () => { try { localStorage.removeItem(PENDING); } catch { /* ignore */ } };

export function Join() {
  const g = useGame();
  const [code, setCode] = useState(pendingCode);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [mine, setMine] = useState<{ id: string; name: string; updated: string }[] | null>(null);

  useEffect(() => { if (g.online && clean(code).length === 6 && !peek) void look(code); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (g.account) myLeagues(g.account).then((m) => setMine(m.filter((l) => !isBackup(l.id)))).catch(() => setMine([])); }, [g.account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function look(c: string) {
    setErr(null); setPeek(null); setPick(null);
    const k = clean(c);
    if (k.length !== 6) { setErr("Invite codes are 6 letters and numbers, like K7PM2Q."); return; }
    setBusy(true);
    try {
      const p = await peekLeague(k);
      if (!p) setErr("No league has that code. Check it with whoever sent it.");
      else { setPeek(p); try { localStorage.setItem(PENDING, k); } catch { /* ignore */ } }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  async function join() {
    if (!peek || !g.account) return;
    setBusy(true); setErr(null);
    try {
      const id = await joinLeague(clean(code));
      let s: LeagueSave = await fetchLeague(id);
      const already = s.clubs.find((c) => c.uid === g.account!.id);
      if (!already) {
        if (!pick) { setErr("Pick a club to run."); setBusy(false); return; }
        const p = loadProfile();
        s = claimClub(s, pick, g.account.id, g.account.name || p?.name || "Manager");
        s = await pushLeague(s, g.account);
      }
      await g.store.save(s);
      forget();
      history.replaceState(null, "", location.pathname + "#draft");
      await g.open(s.id);
      g.toast(already ? `Welcome back to ${s.name}.` : `You're in. ${s.clubs.find((c) => c.uid === g.account!.id)?.name} is yours: build it in the draft room.`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  if (!g.online) return (
    <div className="wrap section narrow">
      <h1>Play with friends</h1>
      <OfflineNote />
    </div>
  );

  const open = peek?.clubs.filter((c) => !c.taken) ?? [];
  return (
    <div className="wrap section narrow">
      <h1>Join a league</h1>
      <p className="lead">Got a code or a link from a friend? Put the code in, sign in with your email, pick a club. That's it.</p>

      <form className="card stack" onSubmit={(e) => { e.preventDefault(); void look(code); }}>
        <label className="field"><span>Invite code</span>
          <input className="codein" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={8} value={code} onChange={(e) => setCode(clean(e.target.value))} placeholder="K7PM2Q" aria-describedby="code-help" />
        </label>
        <p id="code-help" className="help">Six letters and numbers. A link with <code>?join=</code> fills this in for you.</p>
        <div className="row"><button className="btn go" disabled={busy || clean(code).length !== 6}>{busy && !peek ? "Looking…" : "Find the league"}</button></div>
        {err && <div className="note err" role="alert">{err}</div>}
      </form>

      {peek && (
        <div className="board stack" style={{ marginTop: 16 }}>
          <div className="px">You're invited</div>
          <div className="invite-name">{peek.name}</div>
          <div className="muted">Commissioner: {peek.commissioner} · {peek.clubs.length} clubs · {peek.phase === "build" ? "building rosters now" : "season under way"}</div>
          {!g.account ? <SignIn why="Make a free account (ten seconds) or sign in to take a club." /> : (
            <>
              {peek.phase !== "build" && <p>The season has started, so the clubs are set. You can still join to follow along live.</p>}
              {peek.phase === "build" && (open.length ? (
                <>
                  <p style={{ margin: 0 }}>Pick your club. CPU clubs come with a roster you can keep, tweak or tear up.</p>
                  <div className="clubpick" role="radiogroup" aria-label="Pick a club">
                    {peek.clubs.map((c, i) => {
                      const [bg, fg] = PENNANTS[i % PENNANTS.length]!;
                      return (
                        <button key={c.id} type="button" role="radio" aria-checked={pick === c.id} disabled={c.taken} className="clubopt" onClick={() => setPick(c.id)}>
                          <i style={{ background: bg, color: fg }} aria-hidden="true">{c.name.slice(0, 1)}</i>
                          <span>{c.name}<small>{c.taken ? "taken" : "open"}</small></span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : <p>Every club already has a manager. Ask the commissioner to add a club.</p>)}
              <div className="row"><button className="btn go big" disabled={busy || (peek.phase === "build" && open.length > 0 && !pick)} onClick={join}>{busy ? "Joining…" : pick ? "Join and build my club" : "Join the league"}</button></div>
            </>
          )}
        </div>
      )}

      <Lobby onPick={(c) => { setCode(c); void look(c); window.scrollTo({ top: 0, behavior: "smooth" }); }} />

      <div style={{ marginTop: 24 }}><AccountBox /></div>

      {g.account && mine && mine.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 24 }}>Your online leagues</h2>
          <div className="stack">
            {mine.map((l) => (
              <div key={l.id} className="card flat spread">
                <div><b>{l.name}</b><div className="muted small">Last move {new Date(l.updated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div></div>
                <button className="btn go" onClick={() => g.openCloud(l.id)}>Open</button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function OfflineNote() {
  return (
    <div className="card stack">
      <p><b>Online leagues aren't switched on for this copy of the game.</b> Everything else works: build a league, play it, keep as many as you like.</p>
      <p>To play with friends right now: everyone can run a club on one device (pass it around), or send the whole league as a save code (My leagues, More, Save code).</p>
      <p className="help">Running your own copy? docs/ONLINE.md shows how to switch online play on in about ten minutes, free.</p>
    </div>
  );
}

/** One small form: email, password, and a name the first time. */
export function SignIn({ why }: { why?: string }) {
  const [mode, setMode] = useState<"new" | "back">(() => { try { return localStorage.getItem("pl-has-account") ? "back" : "new"; } catch { return "new"; } });
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState(() => loadProfile()?.name ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [down, setDown] = useState(false);
  useEffect(() => { let on = true; void serverAwake().then((a) => { if (on) setDown(!a); }); return () => { on = false; }; }, []);
  const ok = email.includes("@") && pw.length >= 6 && (mode === "back" || name.trim().length > 0);
  return (
    <form className="stack signin" onSubmit={async (e) => {
      e.preventDefault(); setErr(null); setBusy(true);
      try { await signIn(email, pw, mode, name); try { localStorage.setItem("pl-has-account", "1"); } catch { /* ignore */ } } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
      setBusy(false);
    }}>
      {down && <div className="note warn" role="status">{SERVER_DOWN}</div>}
      {why && <p style={{ margin: 0 }}>{why}</p>}
      <Seg label="New or returning" value={mode} onChange={(m) => { setMode(m); setErr(null); }} options={[{ value: "new", label: "Create an account" }, { value: "back", label: "I have an account" }]} />
      {mode === "new" && <label className="field"><span>Manager name (friends see this)</span><input maxLength={40} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name or a nickname" /></label>}
      <label className="field"><span>Email</span><input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
      <label className="field"><span>Password{mode === "new" ? " (6 or more characters)" : ""}</span><input type="password" required minLength={6} autoComplete={mode === "new" ? "new-password" : "current-password"} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <div className="row"><button className="btn go big" disabled={busy || !ok}>{busy ? "One moment…" : mode === "new" ? "Create my account" : "Sign in"}</button></div>
      <p className="help" style={{ margin: 0 }}>{mode === "new" ? "That's all: no email to confirm. Use the same email and password on any phone or computer." : "Same email and password you made your account with."} We never show your email to anyone.</p>
      {err && <div className="note err" role="alert">{err}</div>}
    </form>
  );
}

/** Who you are online: sign in, your name, sign out. */
export function AccountBox() {
  const g = useGame();
  const [name, setName] = useState(g.account?.name ?? "");
  const [saved, setSaved] = useState(false);
  useEffect(() => { setName(g.account?.name ?? ""); }, [g.account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g.online) return null;
  if (!g.account) return (
    <div className="card">
      <h2 style={{ fontSize: 22 }}>Your account</h2>
      <SignIn why="Sign in to play leagues with friends on any device. Leagues on this device stay here either way." />
    </div>
  );
  const a = g.account;
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault();
      try { await saveProfile(a, name, loadProfile()?.color ?? a.color); const me = loadProfile(); saveLocalProfile({ name: name.trim().slice(0, 40) || "Manager", color: me?.color ?? a.color, created: me?.created ?? Date.now() }); setSaved(true); setTimeout(() => setSaved(false), 2000); } catch (x) { g.toast(x instanceof Error ? x.message : String(x)); }
    }}>
      <div className="spread"><h2 style={{ fontSize: 22, margin: 0 }}>Signed in</h2><span className="muted small">{a.email}</span></div>
      <label className="field"><span>Manager name your friends see</span><input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="row">
        <button className="btn go">{saved ? "Saved" : "Save name"}</button>
        <button type="button" className="btn" onClick={() => signOut().then(() => g.toast("Signed out. Leagues on this device stay here."))}>Sign out</button>
      </div>
    </form>
  );
}

/** Invite friends: put the league online if it isn't, then a big code and a link to share. */
export function InviteSheet({ onClose, auto }: { onClose: () => void; /** Just made the league to play with friends (D-181): put it online without asking. */ auto?: boolean }) {
  const g = useGame();
  const s = g.league!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const goOnline = async () => {
    setBusy(true); setErr(null);
    try {
      const next = await publishLeague(s, g.account!);
      await g.commit(next);
      // The online copy is the account's copy from now on: its box scores go with it, and the private backup goes (D-140).
      const games = [...(await g.store.games(`${s.id}:r:`)), ...(await g.store.games(`${s.id}:p:`))];
      void putBoxes(next.online!.id, games.map((x) => ({ key: x.key, box: compactBox(x) }))).then(() => dropBackup(s.id)).catch(() => {});
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    setBusy(false);
  };
  const tried = useRef(false);
  useEffect(() => {
    if (!auto || tried.current || !g.online || !g.account || s.online || s.phase !== "build") return;
    tried.current = true;
    void goOnline();
  }, [auto, g.online, g.account, s.online]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g.online) return <Sheet title="Invite friends" onClose={onClose}><OfflineNote /></Sheet>;
  if (!g.account) return <Sheet title="Invite friends" onClose={onClose}>{auto && <div className="note" style={{ marginBottom: 10 }}><b>{s.name}</b> is made. One step before the invite: sign in (or make an account) so the league is yours online. Then the link and code appear here.</div>}<SignIn why="Sign in first: your league goes online under your account, and you stay its commissioner." /></Sheet>;
  if (!s.online) return (
    <Sheet title="Invite friends" onClose={onClose}>
      <div className="stack">
        <p>Put <b>{s.name}</b> online and anyone with the code can take one of its CPU clubs. You stay the commissioner: you start the season and play the days, and everyone sees results live.</p>
        <ul className="ticks">
          <li>Your clubs and rosters come along as they are.</li>
          <li>Friends build their own clubs, at their own pace, until you start the season.</li>
          <li>The league keeps working on this device, online or not.</li>
        </ul>
        <ClubSeats save={s} uid={g.account?.id} compact />
        {s.phase !== "build" && <div className="note warn">This league's season has started, so friends can follow along but can't take a club until the next season.</div>}
        {err && <div className="note err" role="alert">{err}</div>}
        <div className="row"><button className="btn go big" disabled={busy} onClick={() => void goOnline()}>{busy ? "Putting it online…" : "Put this league online"}</button></div>
      </div>
    </Sheet>
  );
  const code = s.online.code, link = inviteLink(code);
  const open = openClubs(s).length;
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); markInvited(s.id); g.toast(`${what} copied. Send it to a friend.`); } catch { g.toast("Couldn't copy: press and hold to select it."); } };
  const text = `Join my baseball league "${s.name}" on Pennant Chase. Draft any player-season since 1871 and play a full season. Code ${code}: ${link}`;
  return (
    <Sheet title="Invite friends" onClose={onClose}>
      <div className="stack">
        <div className="board" style={{ textAlign: "center" }}>
          <div className="px">Invite code</div>
          <div className="bigcode" aria-label={`Invite code ${code.split("").join(" ")}`}>{code}</div>
          <div className="muted small">{open ? `${open} club${open === 1 ? "" : "s"} still open` : "Every club has a manager"}</div>
        </div>
        <div className="row">
          {typeof navigator.share === "function" && <button className="btn go big" onClick={() => navigator.share({ title: s.name, text, url: link }).then(() => markInvited(s.id)).catch(() => {})}>Share the invite</button>}
          <button className={`btn ${typeof navigator.share === "function" ? "" : "go big"}`} onClick={() => copy(link, "Link")}>Copy the link</button>
          <button className="btn" onClick={() => copy(code, "Code")}>Copy the code</button>
        </div>
        <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" style={{ fontFamily: "var(--mono)", fontSize: 13 }} />
        {s.online.owner === g.account.id && s.phase === "build" && (
          <label className="check">
            <input type="checkbox" checked={s.settings.basics.visibility === "public"} onChange={(e) => void g.commit({ ...s, settings: { ...s.settings, basics: { ...s.settings.basics, visibility: e.target.checked ? "public" : "link" } } })} />
            <span><b>List it in the public lobby</b><br /><small className="muted">Anyone signed in finds it on the Join page and can take an open club until the season starts. Off: only people with the code or link.</small></span>
          </label>
        )}
        <ClubSeats save={s} uid={g.account?.id} manage />
        <p className="help">Friends open the link (or tap Join and type the code), sign in with their email, and pick a club. {s.phase === "build" ? "Start the season when everyone's ready; anyone still building gets their open spots auto-filled." : "Clubs open up again before the next season."}</p>
      </div>
    </Sheet>
  );
}

/** What kind of league a lobby entry is, in a few words. */
function formatOf(l: LobbyLeague): string {
  if (l.real === "join") return "Real Season";
  if (l.real === "manage") return "Manager";
  if (l.dynasty) return "Dynasty";
  return PRESETS.find((p) => p.id === l.preset)?.name ?? "Custom";
}

/**
 * The lobby (D-189): public leagues anyone can join, still building, with
 * open clubs. A commissioner lists one by setting Who can join to Public and
 * putting the league online.
 */
function Lobby({ onPick }: { onPick: (code: string) => void }) {
  const [list, setList] = useState<LobbyLeague[] | null | undefined>(undefined);
  const [kind, setKind] = useState("all");
  useEffect(() => { publicLeagues().then(setList, () => setList(null)); }, []);
  if (list === null) return null;
  const kinds = ["all", ...new Set((list ?? []).map(formatOf))];
  const shown = (list ?? []).filter((l) => kind === "all" || formatOf(l) === kind);
  return (
    <section style={{ marginTop: 24 }} aria-label="Public leagues">
      <h2 style={{ fontSize: 24 }}>Public leagues</h2>
      <p className="help">Leagues anyone can join, still building their rosters. Pick one, take an open club, and you're in. To list yours: Invite friends, then List it in the public lobby.</p>
      {list === undefined ? <p className="muted">Looking…</p> : !list.length ? <p className="muted">No public league has an open club right now. Start one: make a league, open Invite friends and list it.</p> : (
        <>
          {kinds.length > 2 && <Seg label="Format" value={kind} onChange={setKind} options={kinds.map((k) => ({ value: k, label: k === "all" ? "All" : k }))} />}
          <div className="lobby">
            {shown.map((l) => (
              <div key={l.id} className="card flat lobby-row">
                <div>
                  <b>{l.name}</b>
                  <div className="muted small">{formatOf(l)} · {l.commissioner} · season {l.season}</div>
                  <div className="lobby-facts">
                    <span><small>Open</small>{l.open} of {l.clubs}</span>
                    <span><small>Games</small>{l.games || "Series"}</span>
                    <span><small>Cap</small>${Math.round(l.cap)}M</span>
                    <span><small>Pace</small>{l.advance === "scheduled" ? `${l.per_day ?? 3} days a day` : "Commissioner"}</span>
                  </div>
                </div>
                <button className="btn go" onClick={() => onPick(l.code)}>Take a club</button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
