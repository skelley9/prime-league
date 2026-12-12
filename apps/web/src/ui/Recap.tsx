/**
 * The season recap card (D-119): one shareable picture of a finished season,
 * drawn on a canvas in the scoreboard style (green board, chalk type, amber
 * numerals). 1080 x 1350 so it posts cleanly anywhere. Download it, or hand it
 * to the phone's share sheet where the browser can share files.
 */
import { useEffect, useRef, useState } from "react";
import type { SeasonRecord } from "../game/history.js";
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { Sheet } from "./kit.js";

const W = 1080, H = 1350;
const C = { board: "#1E3B2F", board2: "#163126", chalk: "#EDE6D3", dim: "#A9B8A6", amber: "#F2B53A", seam: "#E0604F", ink: "#1B1D1A", paper: "#F3EEE2", rule: "#2E5444" };
const F = { display: '"Big Shoulders Display", Impact, sans-serif', pixel: 'Silkscreen, "Courier New", monospace', vt: 'VT323, "Courier New", monospace', read: '"IBM Plex Sans Condensed", "Arial Narrow", sans-serif' };

const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, "") : "–");

/** Make sure the web fonts are in before drawing; a canvas won't wait for them. */
async function fontsReady() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([`900 40px ${F.display}`, `16px ${F.pixel}`, `40px ${F.vt}`, `600 20px ${F.read}`].map((f) => document.fonts.load(f).catch(() => undefined)));
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

export async function drawRecap(canvas: HTMLCanvasElement, save: LeagueSave, rec: SeasonRecord, mine?: string) {
  await fontsReady();
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left", max = 9999) => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
    ctx.fillText(fit(ctx, s, max), x, y);
  };
  // Board, frame, and the pixel stitch around the edge.
  ctx.fillStyle = C.ink; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.board; ctx.fillRect(16, 16, W - 32, H - 32);
  ctx.fillStyle = C.seam;
  for (let x = 40; x < W - 40; x += 24) { ctx.fillRect(x, 30, 10, 4); ctx.fillRect(x + 6, H - 34, 10, 4); }
  ctx.strokeStyle = C.rule; ctx.lineWidth = 2; ctx.strokeRect(40, 52, W - 80, H - 104);

  // Header.
  text("PENNANT CHASE", 64, 98, `20px ${F.pixel}`, C.amber);
  text(`SEASON ${rec.n}`, W - 64, 98, `20px ${F.pixel}`, C.amber, "right");
  text(save.name.toUpperCase(), 64, 160, `900 58px ${F.display}`, C.chalk, "left", W - 128);

  // The champion.
  const champ = rec.standings.find((s) => s.club === rec.champion);
  ctx.fillStyle = C.board2; ctx.fillRect(64, 190, W - 128, 236);
  if (champ) {
    const [bg, fg] = PENNANTS[champ.color % PENNANTS.length]!;
    // A pennant: a long triangle with the club's letters.
    ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(96, 230); ctx.lineTo(300, 282); ctx.lineTo(96, 334); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.chalk; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = C.chalk; ctx.fillRect(88, 222, 8, 180);
    text(champ.abbr, 168, 296, `900 40px ${F.display}`, fg, "center");
    text(rec.games ? "WORLD CHAMPIONS" : "SERIES WINNERS", 330, 246, `20px ${F.pixel}`, C.amber);
    text(champ.name.toUpperCase(), 330, 316, `900 72px ${F.display}`, C.amber, "left", W - 128 - 290);
    const f = rec.final;
    const fw = f ? (f.a === champ.club ? `${f.winsA}-${f.winsB}` : `${f.winsB}-${f.winsA}`) : "";
    text(rec.games ? `${champ.manager} · ${champ.w}-${champ.l} in the regular season` : `${champ.manager} · won the series ${fw}`, 330, 360, `600 26px ${F.read}`, C.chalk, "left", W - 128 - 290);
    const ru = rec.standings.find((s) => s.club === rec.runnerUp);
    if (ru && rec.games) text(`Beat the ${ru.name} in the final${fw ? `, ${fw}` : ""}`, 330, 398, `400 24px ${F.read}`, C.dim, "left", W - 128 - 290);
    else if (ru) text(`over the ${ru.name}, best of ${f?.bestOf ?? 7}`, 330, 398, `400 24px ${F.read}`, C.dim, "left", W - 128 - 290);
  } else {
    text("NO CHAMPION CROWNED", W / 2, 320, `900 56px ${F.display}`, C.amber, "center");
  }

  let y = 480;
  if (!rec.games && rec.final) {
    // A series league: the line score of the series, game by game.
    const f = rec.final;
    const nm = (id: string) => rec.standings.find((s) => s.club === id);
    const A = nm(f.a)!, B = nm(f.b)!;
    text("THE SERIES", 64, y, `20px ${F.pixel}`, C.amber);
    f.games.forEach((_, i) => text(String(i + 1), 520 + i * 64, y, `20px ${F.pixel}`, C.dim, "center"));
    text("W", W - 64, y, `20px ${F.pixel}`, C.dim, "right");
    const line = (club: typeof A, wins: number, yy: number) => {
      text(club.name, 70, yy, `700 34px ${F.read}`, club.club === rec.champion ? C.amber : C.chalk, "left", 380);
      f.games.forEach((g, i) => {
        const r = g.away === club.club ? g.ar : g.hr, o = g.away === club.club ? g.hr : g.ar;
        text(String(r), 520 + i * 64, yy, `52px ${F.vt}`, r > o ? C.amber : C.dim, "center");
      });
      text(String(wins), W - 64, yy, `64px ${F.vt}`, C.amber, "right");
    };
    line(A, f.winsA, y + 70);
    line(B, f.winsB, y + 140);
    ctx.fillStyle = C.rule; ctx.fillRect(64, y + 168, W - 128, 2);
    let yy = y + 220;
    text("GAME BY GAME", 64, yy, `20px ${F.pixel}`, C.amber);
    f.games.forEach((g, i) => {
      yy += 52;
      const away = nm(g.away)!, home = nm(g.home)!;
      text(`G${i + 1}`, 70, yy, `40px ${F.vt}`, C.dim);
      text(`${away.abbr} ${g.ar}`, 170, yy, `40px ${F.vt}`, g.ar > g.hr ? C.amber : C.chalk);
      text(`@ ${home.abbr} ${g.hr}`, 360, yy, `40px ${F.vt}`, g.hr > g.ar ? C.amber : C.chalk);
      if (g.inn !== 9) text(`${g.inn} inn`, 600, yy, `18px ${F.pixel}`, C.dim);
    });
  } else {
  // Final table as a scoreboard.
  text("FINAL TABLE", 64, y, `20px ${F.pixel}`, C.amber);
  text("W", 610, y, `20px ${F.pixel}`, C.dim, "right");
  text("L", 680, y, `20px ${F.pixel}`, C.dim, "right");
  text("PCT", 780, y, `20px ${F.pixel}`, C.dim, "right");
  text("DIFF", 900, y, `20px ${F.pixel}`, C.dim, "right");
  text("SEED", W - 64, y, `20px ${F.pixel}`, C.dim, "right");
  const rows = rec.standings.slice(0, 12);
  const rowH = Math.min(36, 408 / Math.max(1, rows.length));
  y += 14;
  rows.forEach((s, i) => {
    const ry = y + i * rowH;
    if (s.club === mine) { ctx.fillStyle = "rgba(242,181,58,0.16)"; ctx.fillRect(56, ry + 2, W - 112, rowH - 2); }
    const base = ry + rowH - 9;
    text(String(i + 1).padStart(2, " "), 70, base, `${rowH}px ${F.vt}`, C.dim);
    text(s.name, 118, base, `700 ${Math.round(rowH * 0.66)}px ${F.read}`, s.club === rec.champion ? C.amber : C.chalk, "left", 430);
    text(String(s.w), 610, base, `${rowH}px ${F.vt}`, C.amber, "right");
    text(String(s.l), 680, base, `${rowH}px ${F.vt}`, C.amber, "right");
    text(pct(s.w, s.l), 780, base, `${rowH}px ${F.vt}`, C.amber, "right");
    const d = s.rs - s.ra;
    text(`${d > 0 ? "+" : ""}${d}`, 900, base, `${rowH}px ${F.vt}`, d >= 0 ? C.chalk : C.seam, "right");
    text(s.seed ? String(s.seed) : "·", W - 64, base, `${rowH}px ${F.vt}`, C.dim, "right");
  });
  y += rows.length * rowH + 36;
  }

  // Awards and leaders, two columns.
  const awardOf = (t: string) => rec.awards.find((a) => a.title === t);
  const col = (x: number, title: string, items: [string, string][]) => {
    let yy = y;
    text(title, x, yy, `20px ${F.pixel}`, C.amber);
    yy += 12;
    for (const [k, v] of items) {
      yy += 30;
      text(k, x, yy, `16px ${F.pixel}`, C.dim);
      yy += 28;
      text(v, x, yy, `700 26px ${F.read}`, C.chalk, "left", (W - 128) / 2 - 24);
    }
  };
  const aw: [string, string][] = [["MVP", awardOf("Most Valuable Player")?.who ?? "–"], ["Cy Young", awardOf("Cy Young")?.who ?? "–"], ["Manager", awardOf("Manager of the Year")?.who ?? "–"]];
  const lead = (stat: string, fmt: (v: number) => string) => {
    const l = rec.leaders.find((x) => x.stat === stat)?.rows[0];
    return l ? `${fmt(l.value)} ${l.who}` : "–";
  };
  const ld: [string, string][] = [["Home runs", lead("HR", String)], ["Batting avg.", lead("AVG", (v) => v.toFixed(3).replace(/^0/, ""))], ["ERA", lead("ERA", (v) => v.toFixed(2))]];
  if (rec.games) { col(64, "AWARDS", aw); col(W / 2 + 12, "LEADERS", ld); }

  // Your club, then the footer.
  const me = rec.standings.find((s) => s.club === mine);
  if (me) {
    const place = rec.standings.indexOf(me) + 1;
    const how = rec.champion === me.club ? "Champions" : rec.runnerUp === me.club ? "Lost the final" : me.seed ? `Playoffs, seed ${me.seed}` : `Finished ${place} of ${rec.standings.length}`;
    ctx.fillStyle = C.amber; ctx.fillRect(64, H - 186, W - 128, 70);
    text(`YOUR ${me.name.toUpperCase()}`, 86, H - 140, `900 34px ${F.display}`, C.ink, "left", 560);
    const f = rec.final;
    const series = f && (f.a === me.club || f.b === me.club) ? (f.a === me.club ? `${f.winsA}-${f.winsB}` : `${f.winsB}-${f.winsA}`) : "";
    const tail = rec.games ? `${me.w}-${me.l} · ${how}` : rec.champion === me.club ? `Won the series ${series}` : `Lost the series ${series}`;
    text(tail, W - 86, H - 140, `700 28px ${F.read}`, C.ink, "right", 380);
  }
  text("Real player-seasons, 1871 to today. Stats: Lahman, Retrosheet.", 64, H - 74, `400 20px ${F.read}`, C.dim, "left", W - 128);
  text("SKELLEY9.GITHUB.IO/PRIME-LEAGUE", W - 64, H - 74, `14px ${F.pixel}`, C.amber, "right");
}

/** Button plus sheet: preview the card, download it or share it. */
export function RecapButton({ save, rec, mine, label = "Season recap image" }: { save: LeagueSave; rec: SeasonRecord | (() => SeasonRecord); mine?: string; label?: string }) {
  // The record is worked out when the sheet opens: a finished season's analytics aren't free.
  const [open, setOpen] = useState<SeasonRecord | null>(null);
  return (
    <>
      <button className="btn" onClick={() => setOpen(typeof rec === "function" ? rec() : rec)}>{label}</button>
      {open && <RecapSheet save={save} rec={open} mine={mine} onClose={() => setOpen(null)} />}
    </>
  );
}

function RecapSheet({ save, rec, mine, onClose }: { save: LeagueSave; rec: SeasonRecord; mine?: string; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let live = true;
    const c = ref.current;
    if (!c) return;
    drawRecap(c, save, rec, mine).then(() => c.toBlob((b) => live && setBlob(b), "image/png"));
    return () => { live = false; };
  }, [save, rec, mine]);
  const file = () => new File([blob!], `${save.name.replace(/[^\w-]+/g, "-").toLowerCase()}-season-${rec.n}.png`, { type: "image/png" });
  const canShare = !!blob && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file()] });
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob!);
    a.download = file().name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function share() {
    try { await navigator.share({ files: [file()], title: `${save.name}, season ${rec.n}` }); }
    catch (e) { if ((e as Error).name !== "AbortError") setMsg("Sharing didn't work here. Download the picture instead."); }
  }
  return (
    <Sheet title={`Season ${rec.n} recap`} onClose={onClose}>
      <canvas ref={ref} className="recap" width={W} height={H} aria-label={`Season ${rec.n} recap card`} />
      <div className="row" style={{ marginTop: 10 }}>
        {canShare && <button className="btn go" onClick={share}>Share</button>}
        <button className={`btn${canShare ? "" : " go"}`} disabled={!blob} onClick={download}>Download picture</button>
      </div>
      {msg && <p className="small" role="status">{msg}</p>}
      <p className="help">A 1080 by 1350 picture of the season: champion, final table, awards and leaders, with your club marked.</p>
    </Sheet>
  );
}
