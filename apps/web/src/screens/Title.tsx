/**
 * The front door: a pixel-art night ballpark drawn from code (crowd, light
 * towers, scoreboard, mowed outfield), a game menu with an amber cursor, and
 * the league ticker. Motion stops under prefers-reduced-motion.
 */
import { useEffect, useRef, useState } from "react";
import { APP_NAME, useGame, type View } from "../App.js";
import { loadProfile } from "../game/profile.js";
import { SignIn } from "./Join.js";

const W = 192, H = 108;

/** Seeded pixel noise, so the crowd is the same crowd every visit. */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function drawPark(ctx: CanvasRenderingContext2D, t: number, line: string) {
  const r = rng(7);
  const px = (x: number, y: number, c: string, w = 1, h = 1) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  // Sky in flat bands (no gradients).
  const sky = ["#0b1320", "#0e1828", "#111d30", "#142238", "#172840"];
  for (let i = 0; i < 5; i++) px(0, i * 8, sky[i]!, W, 8);
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(r() * W), y = Math.floor(r() * 34), tw = Math.sin(t / 600 + i) > 0.6;
    px(x, y, tw ? "#f3eee2" : "#6f7d93");
  }
  // Skyline behind the stands.
  let x = 0;
  while (x < W) {
    const w = 6 + Math.floor(r() * 12), h = 6 + Math.floor(r() * 16);
    px(x, 40 - h, "#0a0f17", w, h);
    for (let wy = 40 - h + 2; wy < 38; wy += 3) for (let wx = x + 1; wx < x + w - 1; wx += 3) if (r() > 0.55) px(wx, wy, "#d9a63a");
    x += w + 1;
  }
  // Upper deck and crowd.
  px(0, 38, "#2b2f36", W, 24);
  const shirts = ["#B3362B", "#F3EEE2", "#1F4E8C", "#F2B53A", "#C8692F", "#6E97CB", "#EDE6D3", "#4A4A42"];
  for (let y = 40; y < 60; y += 2) for (let cx = 0; cx < W; cx += 2) {
    if (r() > 0.18) {
      const c = shirts[Math.floor(r() * shirts.length)]!;
      const bob = Math.sin(t / 300 + cx * 0.7 + y) > 0.92 ? -1 : 0;
      px(cx, y + bob, c);
      px(cx, y + 1 + bob, "#d8b08c");
    }
  }
  // Light towers.
  for (const lx of [14, W - 22]) {
    px(lx + 3, 8, "#3a3f47", 2, 54);
    px(lx, 4, "#3a3f47", 9, 6);
    for (let by = 5; by < 9; by += 2) for (let bx = lx + 1; bx < lx + 8; bx += 2) px(bx, by, Math.sin(t / 900 + bx) > -0.9 ? "#fff6d6" : "#d9c27a");
  }
  // Outfield wall with the scoreboard.
  px(0, 62, "#1E3B2F", W, 8);
  px(0, 61, "#0d1714", W, 1);
  const sbx = 70, sbw = 52;
  px(sbx - 2, 44, "#0d1714", sbw + 4, 20);
  px(sbx, 46, "#163126", sbw, 16);
  ctx.fillStyle = "#F2B53A";
  ctx.font = "7px monospace";
  ctx.fillText(line.slice(0, 12), sbx + 2, 53);
  ctx.fillStyle = "#EDE6D3";
  ctx.fillText(new Date().getFullYear() > 2000 ? "1871-2025" : "", sbx + 2, 60);
  // Grass with mowing stripes, and the dirt.
  for (let y = 70; y < H; y++) px(0, y, (Math.floor((y - 70) / 4) % 2) ? "#2f7a3a" : "#348343", W, 1);
  const cx = W / 2;
  for (let y = 80; y < H; y++) {
    const half = (y - 80) * 2.2 + 6;
    px(Math.round(cx - half), y, "#a8693b", Math.round(half * 2), 1);
    const inner = (y - 86) * 1.5;
    if (y > 88 && inner > 0) px(Math.round(cx - inner), y, (Math.floor((y - 70) / 4) % 2) ? "#2f7a3a" : "#348343", Math.round(inner * 2), 1);
  }
  // Bases and mound.
  px(cx - 2, 89, "#c38150", 5, 3);
  px(cx - 1, 82, "#f3eee2", 2, 2);
  px(cx - 26, 93, "#f3eee2", 2, 2);
  px(cx + 24, 93, "#f3eee2", 2, 2);
  px(cx - 1, 104, "#f3eee2", 3, 2);
  // Pitcher and batter.
  px(cx, 86, "#f3eee2", 1, 3); px(cx, 85, "#d8b08c");
  px(cx + 4, 101, "#f3eee2", 1, 3); px(cx + 4, 100, "#d8b08c"); px(cx + 5, 99, "#8a5a2b", 1, 3);
  // A pitch on its way, now and then.
  const phase = (t / 1400) % 1;
  if (phase < 0.5) px(cx + Math.round(phase * 8), 88 + Math.round(phase * 26), "#ffffff");
}

const FACTS = [
  "1927: Babe Ruth hits 60 home runs.",
  "1968: Bob Gibson finishes with a 1.12 ERA.",
  "1941: Ted Williams bats .406.",
  "1894: Hugh Duffy bats .440.",
  "1930: Hack Wilson drives in 191 runs.",
  "1884: Old Hoss Radbourn wins 59 games.",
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
  const items: { label: string; sub?: string; act: () => void }[] = [
    ...(g.online && !g.account && later ? [{ label: "Sign in", sub: "or create a free account", act: () => { setLater(false); try { sessionStorage.removeItem("pl-auth-later"); } catch { /* ignore */ } } }] : []),
    ...(lastSummary ? [{ label: "Continue", sub: `${lastSummary.name}${lastSummary.next ? ` · ${lastSummary.next}` : lastSummary.day ? ` · day ${lastSummary.day}` : ""}`, act: () => g.open(lastSummary.id) }] : []),
    { label: "New league", sub: "Standard or any preset", act: () => g.go("new") },
    { label: g.summaries.length ? `My leagues (${g.summaries.length})` : "My leagues", sub: g.summaries.length ? "find, open, rename, copy" : "or bring one in with a save code", act: () => g.go("saves") },
    { label: "Trophy room", sub: "your titles, awards and kept seasons", act: () => g.go("room") },
    { label: "Park builder", act: () => g.go("parks") },
    { label: "Player cards", sub: "117,786 seasons", act: () => g.go("cards") },
    { label: "Join a league", sub: g.online ? "got a code from a friend?" : "play with friends", act: () => g.go("join") },
    { label: "Help", sub: "how to play, FAQ, glossary", act: () => g.go("help") },
    { label: "About and data", act: () => g.go("about" as View) },
  ];
  const news = g.league?.news.slice(0, 8).map((n) => n.text) ?? [];
  const ticker = [...news, ...FACTS];

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    c.width = W; c.height = H;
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
    <div className="title">
      <div className="stage">
        <canvas ref={cv} role="img" aria-label="A pixel-art ballpark at night: the crowd in the stands, light towers, a scoreboard and a pitch on its way" />
        <div className="marquee">
          <h1>{APP_NAME}</h1>
          <div className="px">{me ? `Welcome back, ${me.name} · ` : ""}Draft any season since 1871 · Negro Leagues included · Play the whole year</div>
        </div>
      </div>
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
