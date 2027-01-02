/**
 * Online play (D-106): your account, joining a friend's league by code or
 * link, and inviting friends to yours. An invite link leads with the invite
 * (D-191): what the game is, pick a club, one short form, and one button that
 * makes the account, takes the club and opens the draft room.
 */
import { useEffect, useRef, useState } from "react";
import { useGame } from "../App.js";
import { loadProfile, saveProfile as saveLocalProfile } from "../game/profile.js";
import type { LeagueSave } from "../game/model.js";
import { changeOnServer, fetchLeague, inviteLink, joinLeague, myLeagues, peekLeague, publicLeagues, publishLeague, putBoxes, saveProfile, serverAwake, SERVER_DOWN, signIn, signOut, type LobbyLeague, type Peek } from "../online/cloud.js";
import { PRESETS } from "@prime/league";
import { dropBackup, isBackup } from "../online/backup.js";
import { compactBox } from "../game/boxes.js";
import { claimClub, openClubs } from "../online/merge.js";
import { ClubSeats, markInvited } from "../ui/ClubSeats.js";
import { OpeningLine } from "../ui/OpeningDay.js";
import { dayWords } from "../game/opening.js";
import { Seg, Sheet } from "../ui/kit.js";

const PENDING = "pl-pending-join", PENDING_NAME = "pl-pending-name";
const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

/** The invite code in the address (?join=ABC123), if that's how somebody got here. */
export const linkedCode = () => clean(new URLSearchParams(location.search).get("join") ?? "");
/** A code in the address or left over from before a sign-in. */
export function pendingCode(): string {
  const q = linkedCode();
  try {
    if (q) localStorage.setItem(PENDING, q);
    return q || (localStorage.getItem(PENDING) ?? "");
  } catch { return q; }
}
/** Open the Join page on this league: for somebody already in it who has no club (D-192). */
export const pickClubIn = (code: string) => { try { localStorage.setItem(PENDING, clean(code)); localStorage.removeItem(PENDING_NAME); } catch { /* storage may be off */ } };
/** Done with this invite, address included: a `?join=` left there would bring it back (D-196). */
const forget = () => {
  try { localStorage.removeItem(PENDING); localStorage.removeItem(PENDING_NAME); } catch { /* ignore */ }
  if (linkedCode()) history.replaceState(history.state, "", location.pathname + location.hash);
};
/** An invite this person has seen and not answered: the main menu keeps it in reach (D-196). */
export function waitingInvite(): string {
  try { return localStorage.getItem(PENDING) ? localStorage.getItem(PENDING_NAME) ?? "" : ""; } catch { return ""; }
}

/** Which league to welcome its newest manager to, and when they came: the draft room, or the Season page once it's on, shows a short "here's what's next" once (D-191). Somebody who drafted with the rest isn't new on Opening Day. */
const WELCOME = "pl-welcome";
export const welcomeFor = (id: string, phase: "build" | "season") => { try { return localStorage.getItem(WELCOME) === `${id}|${phase}`; } catch { return false; } };
export const welcomed = () => { try { localStorage.removeItem(WELCOME); } catch { /* storage may be off */ } };

export function Join() {
  const g = useGame();
  const [code, setCode] = useState(pendingCode);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [looking, setLooking] = useState(() => g.online && clean(pendingCode()).length === 6);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [mine, setMine] = useState<{ id: string; name: string; updated: string }[] | null>(null);
  /** The club this person already runs in the league on show: null for none, undefined while finding out. */
  const [here, setHere] = useState<string | null | undefined>(undefined);
  // Signing in on the invite itself goes straight on to joining.
  const goOn = useRef(false);
  const picker = useRef<HTMLElement>(null);
  const member = !!peek && !!mine?.some((l) => l.id === peek.id);

  useEffect(() => { if (looking) void look(code); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (g.account) myLeagues(g.account).then((m) => setMine(m.filter((l) => !isBackup(l.id)))).catch(() => setMine([])); }, [g.account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const me = g.account;
    if (!peek || !member || !me) return;
    let on = true;
    setHere(undefined);
    fetchLeague(peek.id).then((s) => s.clubs.find((c) => c.uid === me.id)?.name ?? null, () => null).then((n) => { if (!on) return; setHere(n); if (n) forget(); });
    return () => { on = false; };
  }, [peek?.id, member, g.account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (g.account && goOn.current && peek) { goOn.current = false; void join(); } }, [g.account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Show a league's invite, with an open club already picked (the same one if it's still free). */
  const show = (p: Peek) => {
    setPeek(p);
    setPick((was) => { const free = p.clubs.filter((c) => !c.taken); return free.find((c) => c.id === was)?.id ?? free[0]?.id ?? null; });
  };

  async function look(c: string) {
    setErr(null); setPeek(null);
    const k = clean(c);
    if (k.length !== 6) { setLooking(false); setErr("Invite codes are 6 letters and numbers, like K7PM2Q."); return; }
    setLooking(true);
    try {
      const p = await peekLeague(k);
      if (!p) { setErr(`No league has the code ${k}. Check it with whoever sent it: the league may have been deleted.`); forget(); }
      else { show(p); try { localStorage.setItem(PENDING, k); localStorage.setItem(PENDING_NAME, p.name); } catch { /* ignore */ } }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setLooking(false);
  }

  /** Six characters are a whole code, so look it up without another tap (D-199). A pasted link, or the whole message it came in, has it after "join=". */
  const enter = (text: string) => {
    const c = clean(/[?&]join=([a-z0-9]+)/i.exec(text)?.[1] ?? text);
    setCode(c);
    if (c.length === 6 && c !== code) void look(c);
  };

  /** Join, and take the picked club (`follow`: just join). First come, first served: if someone was quicker, pick another. */
  async function join(follow = false) {
    const me = g.account;
    if (!peek || !me) return;
    setBusy(true); setErr(null);
    try {
      const id = await joinLeague(clean(code));
      let s: LeagueSave = await fetchLeague(id);
      const already = s.clubs.some((c) => c.uid === me.id);
      if (!already && !follow && openClubs(s).length) {
        s = await changeOnServer(id, (x) => claimClub(x, pick ?? openClubs(x)[0]!.id, me.id, me.name || loadProfile()?.name || "Manager"));
        try { localStorage.setItem(WELCOME, `${s.id}|${s.phase}`); } catch { /* storage may be off */ }
      }
      await g.store.save(s);
      forget();
      history.replaceState(null, "", location.pathname + (s.phase === "build" ? "#draft" : "#season"));
      await g.open(s.id);
      const club = s.clubs.find((c) => c.uid === me.id);
      // A club just taken has its own welcome on the page that opens.
      if (already || !club) g.toast(already ? `Welcome back to ${s.name}.` : `You're in. Follow ${s.name} here.`);
    } catch (e) {
      // Two people, one club (D-192): the first one has it, so say so and show what's left.
      const lost = follow ? undefined : peek.clubs.find((c) => c.id === pick);
      const now = await peekLeague(clean(code)).catch(() => null);
      const late = !!lost && !!now?.clubs.find((c) => c.id === lost.id)?.taken;
      if (now) show(now);
      setErr(!late ? (e instanceof Error ? e.message : String(e)) : `Somebody took the ${lost.name} a moment before you. ${now!.clubs.some((c) => !c.taken) ? "Pick another club and you're in." : "Every club has a manager now, but you can still follow the league."}`);
      myLeagues(me).then((m) => setMine(m.filter((l) => !isBackup(l.id)))).catch(() => {});
      window.setTimeout(() => picker.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    }
    setBusy(false);
  }

  if (!g.online) return (
    <div className="wrap section narrow">
      <h1>Play with friends</h1>
      <OfflineNote />
    </div>
  );
  if (looking) return <div className="wrap section narrow"><div className="board" role="status"><div className="px">Opening your invite…</div></div></div>;

  if (peek) {
    const open = peek.clubs.filter((c) => !c.taken), taken = peek.clubs.filter((c) => c.taken);
    const building = peek.phase === "build";
    const club = open.find((c) => c.id === pick);
    const take = club ? `Take the ${club.name}` : "Join the league";
    // Signed in: find out first whether they already run a club here, so the page doesn't change under a thumb.
    if (g.account && !busy && !err && (mine === null || (member && here === undefined))) return <div className="wrap section narrow"><div className="board" role="status"><div className="px">Opening your invite…</div></div></div>;
    return (
      <div className="wrap section narrow invited">
        <div className="board inv-head">
          <div className="px">You're invited</div>
          <h1 className="invite-name">{peek.name}</h1>
          <p className="inv-facts">{peek.commissioner}'s league · {peek.clubs.length} clubs, {open.length ? `${open.length} open` : "all taken"} · {building ? "building rosters now" : "season under way"}</p>
          <p>Pennant Chase is a free baseball game in your browser. Run a club of real players from any season since 1871, build it at your own pace, then play the season out against your friends. Nothing to install.</p>
        </div>

        {member && here ? (
          <div className="card stack">
            <p style={{ margin: 0 }}>You're already in this league: you run the <b>{here}</b>.</p>
            <div className="row"><button className="btn go big" disabled={busy} onClick={() => void join(true)}>{busy ? "Opening…" : "Open the league"}</button></div>
          </div>
        ) : <>
          {open.length > 0 ? (
            <section className="card stack" aria-labelledby="inv-pick" ref={picker} style={{ scrollMarginTop: 130 }}>
              {err && g.account && <div className="note err" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
              <h2 id="inv-pick" className="inv-step"><span className="n">1</span>Pick your club</h2>
              <p className="help" style={{ margin: "6px 0 0" }}>{building
                ? "Whichever you take is yours to build, any time before the season: the players, the name, colors, logo, uniforms and ballpark. In a hurry? One tap fills the roster for you."
                : "The season is on, but you can take over a club the computer runs. Its roster and record come with it; the lineup, the pitching and the moves are yours from today."}</p>
              <div className="clubpick" role="radiogroup" aria-label="Pick a club">
                {open.map((c) => (
                  <button key={c.id} type="button" role="radio" aria-checked={pick === c.id} className="clubopt" onClick={() => setPick(c.id)}>
                    <i aria-hidden="true">{c.name.slice(0, 1)}</i><span>{c.name}</span>
                  </button>
                ))}
              </div>
              {taken.length > 0 && <p className="help" style={{ margin: "14px 0 0" }}>Already taken: {taken.map((c) => c.name).join(", ")}.</p>}
            </section>
          ) : <div className="card">{err && g.account && <div className="note err" role="alert" style={{ marginBottom: 12 }}>{err}</div>}<p style={{ margin: 0 }}>Every club has a manager. You can still {member ? "follow the league" : "join to follow the league"} and chat, and take a club if one opens up.</p></div>}

          {g.account ? (
            <div className="joinbar">
              <button className="btn go big" disabled={busy} onClick={() => void join()}>{busy ? "Joining…" : take}</button>
              <span className="small">as {g.account.name}</span>
            </div>
          ) : (
            <section className="card stack" aria-labelledby="inv-acct">
              <h2 id="inv-acct" className="inv-step"><span className="n">{open.length ? 2 : 1}</span>Make your free account</h2>
              <p className="help" style={{ margin: "6px 0 0" }}>So your club is there on any phone or computer. Your email stays private.</p>
              <SignIn cta={{ new: take, back: take }} before={() => { goOn.current = true; }} failed={() => { goOn.current = false; }} />
            </section>
          )}
          {open.length > 0 && g.account && <p className="small muted">Rather watch? <button className="linkish" disabled={busy} onClick={() => void join(true)}>{member ? "Open the league without a club" : "Join without a club"}</button></p>}
        </>}
        <p className="small muted">Not the league you meant? <button className="linkish" onClick={() => { setPeek(null); setCode(""); setErr(null); forget(); }}>Enter another code</button></p>
      </div>
    );
  }

  return (
    <div className="wrap section narrow">
      <h1>Join a league</h1>
      <p className="lead">Got a link from a friend? Tap it and you're there. Got a code? Put it in here.</p>

      <form className="card stack" onSubmit={(e) => { e.preventDefault(); void look(code); }}>
        <label className="field"><span>Invite code</span>
          <input className="codein" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={(e) => enter(e.target.value)} placeholder="K7PM2Q" aria-describedby="code-help" />
        </label>
        <p id="code-help" className="help">Six letters and numbers. The whole link works too.</p>
        <div className="row"><button className="btn go" disabled={clean(code).length !== 6}>Find the league</button></div>
        {err && <div className="note err" role="alert">{err}</div>}
      </form>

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

      <Lobby onPick={(c) => { setCode(c); void look(c); window.scrollTo({ top: 0, behavior: "smooth" }); }} />

      <div style={{ marginTop: 24 }}><AccountBox /></div>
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

/** One small form: email, password, and a name the first time. `cta` names what the button does next (taking a club). */
export function SignIn({ why, cta, before, failed }: { why?: string; cta?: { new: string; back: string }; before?: () => void; failed?: () => void }) {
  const [mode, setMode] = useState<"new" | "back">(() => { try { return localStorage.getItem("pl-has-account") ? "back" : "new"; } catch { return "new"; } });
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState(() => loadProfile()?.name ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [down, setDown] = useState(false);
  useEffect(() => { let on = true; void serverAwake().then((a) => { if (on) setDown(!a); }); return () => { on = false; }; }, []);
  const [see, setSee] = useState(false);
  const missing = mode === "new" && !name.trim() ? "Add a manager name: it's what your friends see." : !/^\S+@\S+\.\S+$/.test(email.trim()) ? "That email doesn't look right." : pw.length < 6 ? "The password needs 6 or more characters." : null;
  return (
    <form className="stack signin" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (missing) { setErr(missing); return; }
      setErr(null); setBusy(true);
      before?.();
      try { await signIn(email, pw, mode, name); try { localStorage.setItem("pl-has-account", "1"); } catch { /* ignore */ } } catch (x) { failed?.(); setErr(x instanceof Error ? x.message : String(x)); }
      setBusy(false);
    }}>
      {down && <div className="note warn" role="status">{SERVER_DOWN}</div>}
      {why && <p style={{ margin: 0 }}>{why}</p>}
      <Seg label="New or returning" value={mode} onChange={(m) => { setMode(m); setErr(null); }} options={[{ value: "new", label: "Create an account" }, { value: "back", label: "I have an account" }]} />
      {mode === "new" && <label className="field"><span>Manager name (friends see this)</span><input maxLength={40} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name or a nickname" /></label>}
      <label className="field"><span>Email</span><input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
      <label className="field"><span>Password{mode === "new" ? " (6 or more characters)" : ""}</span><input type={see ? "text" : "password"} required minLength={6} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete={mode === "new" ? "new-password" : "current-password"} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="check small" style={{ marginTop: -6 }}><input type="checkbox" checked={see} onChange={(e) => setSee(e.target.checked)} />Show the password</label>
      <div className="row"><button className="btn go big" disabled={busy}>{busy ? "One moment…" : cta ? cta[mode] : mode === "new" ? "Create my account" : "Sign in"}</button></div>
      {err && <div className="note err" role="alert">{err}</div>}
      <p className="help" style={{ margin: "14px 0 0" }}>{mode === "new" ? "No email to confirm. Keep the password somewhere safe (let your phone save it): there's no reset by email yet. We never show your email to anyone." : "The email and password you made your account with. Forgot the password? There's no reset by email yet: make a new account, ask your commissioner to open your club's seat, and take it again with the invite code."}</p>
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
      const games = [...(await g.store.games(`${s.id}:r:`)), ...(await g.store.games(`${s.id}:p:`)), ...(await g.store.games(`${s.id}:s:`))];
      void putBoxes(next.online!.id, games.map((x) => ({ key: x.key, box: compactBox(x) }))).then(() => dropBackup(s.id, g.account!)).catch(() => {});
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    setBusy(false);
  };
  const tried = useRef(false);
  useEffect(() => {
    if (!auto || tried.current || !g.online || !g.account || s.online || s.phase !== "build") return;
    tried.current = true;
    void goOnline();
  }, [auto, g.online, g.account, s.online]); // eslint-disable-line react-hooks/exhaustive-deps
  // The lobby is offered only where the server has one (D-200).
  const [lobby, setLobby] = useState(false), mayList = !!s.online && s.online.owner === g.account?.id && s.phase === "build";
  useEffect(() => { if (mayList) publicLeagues().then((l) => setLobby(!!l), () => {}); }, [mayList]);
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
        {s.phase !== "build" && <div className="note">The season has started. A friend can still take over a CPU club: its roster and record come with it.</div>}
        {err && <div className="note err" role="alert">{err}</div>}
        <div className="row"><button className="btn go big" disabled={busy} onClick={() => void goOnline()}>{busy ? "Putting it online…" : "Put this league online"}</button></div>
      </div>
    </Sheet>
  );
  const code = s.online.code, link = inviteLink(code);
  const open = openClubs(s).length;
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); markInvited(s.id); g.toast(`${what} copied. Send it to a friend.`); } catch { g.toast("Couldn't copy: press and hold to select it."); } };
  const text = `Join my baseball league "${s.name}" on Pennant Chase. Pick a club, draft real players from any season since 1871, and play the season out against me. ${s.phase === "build" && s.opening ? `Opening Day is ${dayWords(s.opening.at, true)}. ` : ""}Free, in your browser.`;
  return (
    <Sheet title="Invite friends" onClose={onClose}>
      <div className="stack">
        <div className="board" style={{ textAlign: "center" }}>
          <div className="px">Invite code</div>
          <div className="bigcode" aria-label={`Invite code ${code.split("").join(" ")}`}>{code}</div>
          <div className="muted small">{!open ? "Every club has a manager" : s.phase === "build" ? `${open} club${open === 1 ? "" : "s"} still open` : `${open} CPU club${open === 1 ? "" : "s"} a friend can take over`}</div>
        </div>
        <div className="row">
          {typeof navigator.share === "function" && <button className="btn go big" onClick={() => navigator.share({ title: `${s.name} on Pennant Chase`, text, url: link }).then(() => markInvited(s.id)).catch(() => {})}>Share the invite</button>}
          <button className={`btn ${typeof navigator.share === "function" ? "" : "go big"}`} onClick={() => copy(`${text} ${link}`, "Invite")}>Copy the invite</button>
          <button className="btn" onClick={() => copy(link, "Link")}>Copy just the link</button>
          <button className="btn" onClick={() => copy(code, "Code")}>Copy the code</button>
        </div>
        <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" style={{ fontFamily: "var(--mono)", fontSize: 13 }} />
        {s.online.owner === g.account?.id && <OpeningLine save={s} />}
        {mayList && (lobby || s.settings.basics.visibility === "public") && (
          <label className="check">
            <input type="checkbox" checked={s.settings.basics.visibility === "public"} onChange={(e) => void g.commit({ ...s, settings: { ...s.settings, basics: { ...s.settings.basics, visibility: e.target.checked ? "public" : "link" } } })} />
            <span><b>List it in the public lobby</b><br /><small className="muted">Anyone signed in finds it on the Join page and can take an open club until the season starts. Off: only people with the code or link.</small></span>
          </label>
        )}
        <ClubSeats save={s} uid={g.account?.id} manage />
        <p className="help">Friends open the link (or tap Join and type the code), pick a club and make an account, all on one page. {s.phase === "build" ? s.opening ? "On Opening Day anyone still building gets their open spots filled." : "Start the season when everyone's ready; anyone still building gets their open spots filled." : "Mid-season they take over a CPU club as it stands."}</p>
      </div>
    </Sheet>
  );
}

/** What kind of league a lobby entry is, in a few words. */
function formatOf(l: LobbyLeague): string {
  if (l.real_mode === "join") return "Real Season";
  if (l.real_mode === "manage") return "Manager";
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
