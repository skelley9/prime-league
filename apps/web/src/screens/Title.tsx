/**
 * The front door: a pixel-art night ballpark drawn from code (crowd, light
 * towers, scoreboard, mowed outfield), a game menu with an amber cursor, and
 * the league ticker. Motion stops under prefers-reduced-motion.
 */
import { useEffect, useRef, useState } from "react";
import { APP_NAME, useGame } from "../App.js";
import { tonight } from "../game/exhibition.js";
import { loadProfile } from "../game/profile.js";
import { drawPark, NIGHT } from "../ui/nightpark.js";
import { SignIn, waitingInvite } from "./Join.js";
import { nextLine } from "../game/store.js";

const FACTS = [
  "1927: Babe Ruth hits 60 home runs.",
  "1968: Bob Gibson finishes with a 1.12 ERA.",
  "1941: Ted Williams bats .406.",
  "1894: Hugh Duffy bats .440.",
  "1930: Hack Wilson drives in 191 runs.",
  "1884: Old Hoss Radbourn wins 60 games.",
  "1982: Rickey Henderson steals 130 bases.",
  "2004: Ichiro Suzuki collects 262 hits.",
  "1973: Nolan Ryan strikes out 383.",
  "2001: Barry Bonds hits 73 home runs.",
];

export function Title() {
  const g = useGame();
  const cv = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(0);
  const [me] = useState(loadProfile);
  const [later, setLater] = useState(() => { try { return sessionStorage.getItem("pl-auth-later") === "1"; } catch { return false; } });
  const needAuth = g.online && !g.account;
  let last: string | null = null;
  try { last = localStorage.getItem("pl-last-league"); } catch { /* storage off */ }
  const lastSummary = g.summaries.find((s) => s.id === last) ?? g.summaries[0];
  const [invite] = useState(waitingInvite);
  const [game] = useState(() => { const { dream } = tonight(); return dream.names.join(dream.bestOf ? " vs " : " at "); });
  const items: { label: string; sub?: string; act: () => void }[] = [
    ...(g.online && invite ? [{ label: `Join ${invite}`, sub: "your invite is waiting", act: () => g.go("join") }] : []),
    ...(g.online && !g.account && later ? [{ label: "Sign in", sub: "or create a free account", act: () => { setLater(false); try { sessionStorage.removeItem("pl-auth-later"); } catch { /* ignore */ } } }] : []),
    ...(lastSummary ? [{ label: "Continue", sub: `${lastSummary.name}${nextLine(lastSummary) ? ` · ${nextLine(lastSummary)}` : lastSummary.day ? ` · day ${lastSummary.day}` : ""}`, act: () => g.open(lastSummary.id) }] : []),
    { label: "New league", sub: "with friends, or against the CPU", act: () => g.go("new") },
    { label: "Exhibition", sub: game, act: () => g.go("exhibition") },
    { label: g.summaries.length ? `My leagues (${g.summaries.length})` : "My leagues", sub: g.summaries.length ? "find, open, rename, copy" : "or bring one in with a save code", act: () => g.go("saves") },
    { label: "Trophy room", sub: "titles, awards, kept seasons", act: () => g.go("room") },
    { label: "Park builder", sub: "draw a ballpark", act: () => g.go("parks") },
    { label: "Player cards", sub: "117,786 seasons", act: () => g.go("cards") },
    { label: "Join a league", sub: g.online ? "got a code from a friend?" : "play with friends", act: () => g.go("join") },
    { label: "Help", sub: "how to play, FAQ, glossary, data", act: () => g.go("help") },
  ];
  const news = g.league?.news.slice(0, 8).map((n) => n.text) ?? [];
  const ticker = [...news, ...FACTS];

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    c.width = NIGHT.w; c.height = NIGHT.h;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const frame = (t: number) => { drawPark(ctx, t, "PLAY BALL"); if (!still) raf = requestAnimationFrame(frame); };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") { setOn((i) => (i + 1) % items.length); e.preventDefault(); }
      if (e.key === "ArrowUp") { setOn((i) => (i - 1 + items.length) % items.length); e.preventDefault(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [items.length]);

  return (
    <div className={`title${needAuth && !later ? " meet" : ""}`}>
      <div className="stage">
        <canvas ref={cv} role="img" aria-label="A pixel-art ballpark at night: the crowd in the stands, light towers, a scoreboard and a pitch on its way" />
        <div className="marquee">
          <h1>{APP_NAME}</h1>
          <div className="px">{me ? `Welcome back, ${me.name} · ` : ""}Draft any season since 1871 · Negro Leagues included · Play the whole year</div>
        </div>
      </div>
      {/* Somebody new can watch a game before anything is asked of them (D-208). */}
      {needAuth && !later && <button type="button" className="title-game" onClick={() => g.go("exhibition")}><span><span className="px">New here? Watch one now</span><b>{game}</b></span><i aria-hidden="true">Play ball</i></button>}
      {needAuth && !later && (
        <section className="title-auth" aria-label="Sign in">
          <div className="title-auth-head">
            <span className="px">Player 1, sign in</span>
            <h2>Your account is your club's home</h2>
            <p>Free. Every league you make is backed up to your account, so clearing your history never loses one. Play with friends, pick up on any phone or computer, join with a code. No email to confirm.</p>
          </div>
          <SignIn />
          <button type="button" className="linkish" onClick={() => { setLater(true); try { sessionStorage.setItem("pl-auth-later", "1"); } catch { /* ignore */ } }}>Not now: play solo on this device</button>
        </section>
      )}
      {g.online && g.account && <div className="title-who"><span className="px">Signed in</span> {g.account.name || g.account.email} <button type="button" className="linkish" onClick={() => g.go("join")}>Account</button></div>}
      <nav className="menu" aria-label="Main menu">
        {items.map((it, i) => (
          <button key={it.label} data-on={i === on} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onClick={it.act}>
            {it.label}{it.sub && <small>{it.sub}</small>}
          </button>
        ))}
      </nav>
      <div className="ticker" aria-label="Around the league">
        <span className="lab">Around the league</span>
        <div style={{ overflow: "hidden", flex: 1 }}><div className="run">{ticker.map((t, i) => <span key={i}>{t}</span>)}</div></div>
      </div>
    </div>
  );
}
