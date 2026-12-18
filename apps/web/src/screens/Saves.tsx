/**
 * My leagues (D-101): every league on this device as a card that says where
 * it stands and what to do next, with search and sort, one-tap open, rename,
 * "new league like this", save codes and delete. The manager profile and
 * career sit on top; bringing a league in from another device sits below.
 */
import { useMemo, useRef, useState } from "react";
import { useGame } from "../App.js";
import { PENNANTS } from "../game/model.js";
import { ago, loadProfile, saveProfile, setTemplate, type Profile } from "../game/profile.js";
import { exportCode, importCode, persistent, type LeagueSummary } from "../game/store.js";
import { Confirm, Seg, Sheet } from "../ui/kit.js";
import { AccountBox } from "./Join.js";
import { dropBackup, forgetOnline } from "../online/backup.js";

const PHASE: Record<string, string> = { build: "Building", season: "In season", post: "Playoffs", done: "Final" };
const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const OPEN_LABEL: Record<string, string> = { build: "Draft room", season: "Play on", post: "Playoffs", done: "See the finish" };

type Sort = "recent" | "name" | "phase";

export function Saves() {
  const g = useGame();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [more, setMore] = useState<LeagueSummary | null>(null);
  const [del, setDel] = useState<LeagueSummary | null>(null);
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [code, setCode] = useState<{ name: string; text: string } | null>(null);
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = g.summaries.filter((s) => !needle || [s.name, s.preset, ...s.you, s.champion].some((x) => x?.toLowerCase().includes(needle)));
    const phaseOrder = { season: 0, post: 1, build: 2, done: 3 } as const;
    if (sort === "name") rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "phase") rows.sort((a, b) => phaseOrder[a.phase] - phaseOrder[b.phase] || b.updated - a.updated);
    else rows.sort((a, b) => b.updated - a.updated);
    return rows;
  }, [g.summaries, q, sort]);

  async function go(id: string) {
    setOpening(id);
    try { await g.open(id); } finally { setOpening(null); }
  }
  async function share(id: string) {
    const s = await g.store.load(id);
    if (s) setCode({ name: s.name, text: await exportCode(s) });
  }
  async function like(id: string) {
    const s = await g.store.load(id);
    if (!s) return;
    setTemplate({ settings: s.settings, presetId: s.presetId, name: `${s.name} II` });
    g.go("new");
  }
  async function doRename(id: string, name: string) {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    const s = await g.store.load(id);
    if (!s) return;
    const next = { ...s, name: clean, settings: { ...s.settings, basics: { ...s.settings.basics, name: clean } }, updated: Date.now() };
    if (g.league?.id === id) await g.commit(next); else { await g.store.save(next); await g.refresh(); }
    setRename(null);
  }
  async function bring(text: string) {
    setErr(null);
    try {
      const s = await importCode(text.trim());
      // A league brought in twice gets its own copy instead of overwriting.
      if (g.summaries.some((x) => x.id === s.id)) s.id = `${s.id}-${Date.now().toString(36).slice(-4)}`;
      await g.store.save(s);
      await g.refresh();
      setPaste("");
      g.toast(`${s.name} loaded. Box scores stay on the device that played them.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="wrap section">
      <div className="spread">
        <h1>My leagues</h1>
        <button className="btn go" onClick={() => g.go("new")}>New league</button>
      </div>
      {!persistent && <div className="note warn">This browser isn't keeping saves (private browsing?). Leagues last until you close the tab; copy a save code to keep one.</div>}
      <ManagerCard />
      {g.online && (g.account
        ? <div className="note ok" style={{ marginTop: 12 }}><b>Backed up.</b> Every league here is saved to your account a few seconds after each change, and comes back on any device, or after you clear this browser's history, when you sign in.</div>
        : <>
            <div className="note warn" style={{ marginTop: 12 }}><b>These leagues live only in this browser.</b> Clearing your history or site data deletes them. Sign in (free: an email and a password) and every league is backed up to your account and comes back on any device.</div>
            <div style={{ marginTop: 12 }}><AccountBox /></div>
          </>)}

      {g.summaries.length > 0 && (
        <div className="row hubtools">
          <input type="search" placeholder="Find a league, club or preset" aria-label="Find a league" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 220px" }} />
          <Seg label="Sort leagues" value={sort} onChange={setSort} options={[{ value: "recent", label: "Recent" }, { value: "phase", label: "Live first" }, { value: "name", label: "A-Z" }]} />
        </div>
      )}

      {!g.summaries.length && (
        <div className="card empty-hub">
          <h2>No leagues yet</h2>
          <p>A league is a set of clubs, a salary cap and a schedule. Start one in about a minute: pick Standard, name your club, and the CPU fills the rest of the league. Every league you make is kept here, saved after every move.</p>
          <button className="btn go" onClick={() => g.go("new")}>Start a league</button>
        </div>
      )}
      {g.summaries.length > 0 && !list.length && <p className="muted">No league matches “{q}”.</p>}

      <div className="hubgrid">
        {list.map((s) => {
          const m = s.mine;
          const [bg, fg] = PENNANTS[(m?.color ?? 0) % PENNANTS.length]!;
          return (
            <article key={s.id} className={`lcard ph-${s.phase}`} aria-label={s.name}>
              <div className="lc-flag" style={{ background: bg, color: fg }} aria-hidden="true">{m?.abbr.slice(0, 3) ?? "CPU"}</div>
              <div className="lc-body">
                <div className="lc-top">
                  <span className={`lc-phase ph-${s.phase}`}>{PHASE[s.phase]}</span>
                  <span className="muted small">Season {s.season ?? 1} · {ago(s.updated)}</span>
                </div>
                <h3>{s.name}</h3>
                <div className="muted small">{s.preset ?? "League"} · {s.clubs} clubs · {s.games} games{s.cap ? ` · $${s.cap}M cap` : ""}{s.pool === "prime" ? " · peak seasons" : ""}</div>
                {m ? (
                  <div className="lc-me">
                    <b>{m.name}</b>
                    {s.phase !== "build" ? <span className="lc-rec">{m.w}-{m.l}{m.rank ? `, ${ORD(m.rank)}` : ""}</span> : null}
                    {m.titles > 0 && <span className="lc-title">{m.titles} title{m.titles === 1 ? "" : "s"}</span>}
                  </div>
                ) : <div className="lc-me muted">Watching: every club is CPU</div>}
                <div className="lc-next">{s.next ?? (s.champion ? `Champions: ${s.champion}` : PHASE[s.phase])}</div>
              </div>
              <div className="lc-act">
                <button className="btn go" disabled={opening !== null} onClick={() => go(s.id)}>{opening === s.id ? "Opening…" : OPEN_LABEL[s.phase]}</button>
                <button className="btn" onClick={() => setMore(s)} aria-label={`More for ${s.name}`}>More</button>
              </div>
            </article>
          );
        })}
      </div>

      <details className="card import" style={{ marginTop: 24 }}>
        <summary><h2 style={{ fontSize: 22, display: "inline" }}>Bring a league in</h2> <span className="muted small">from a save code or file</span></summary>
        <p className="help">Every league has a save code (More, then Save code). Paste one from another device, or pick a saved .txt file. The league arrives as a copy; the original stays where it was.</p>
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="PL1Z.…" aria-label="Save code" />
        {err && <div className="note err">{err}</div>}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn go" disabled={!paste.trim()} onClick={() => bring(paste)}>Load from code</button>
          <button className="btn" onClick={() => file.current?.click()}>Choose a file</button>
          <input ref={file} type="file" accept=".txt,.json,text/plain,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) bring(await f.text()); e.target.value = ""; }} />
        </div>
      </details>

      {more && (
        <Sheet title={more.name} onClose={() => setMore(null)}>
          <div className="stack">
            <button className="btn go" onClick={() => { const id = more.id; setMore(null); go(id); }}>{OPEN_LABEL[more.phase]}</button>
            <button className="btn" onClick={() => { setRename({ id: more.id, name: more.name }); setMore(null); }}>Rename</button>
            <button className="btn" onClick={() => { const id = more.id; setMore(null); like(id); }}>New league like this one</button>
            <p className="help" style={{ marginTop: -4 }}>Same settings, new clubs: handy for a rematch with friends or trying another strategy.</p>
            <button className="btn" onClick={() => { const id = more.id; setMore(null); share(id); }}>Save code</button>
            <p className="help" style={{ marginTop: -4 }}>The whole league as text, to move it to another device or keep a backup.</p>
            <button className="btn warn" onClick={() => { setDel(more); setMore(null); }}>Delete</button>
          </div>
        </Sheet>
      )}
      {rename && (
        <Sheet title="Rename the league" onClose={() => setRename(null)}>
          <form onSubmit={(e) => { e.preventDefault(); doRename(rename.id, rename.name); }}>
            <label className="field"><span>League name</span><input autoFocus maxLength={60} value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })} /></label>
            <div className="row" style={{ marginTop: 10 }}><button className="btn go" disabled={!rename.name.trim()}>Save</button><button type="button" className="btn" onClick={() => setRename(null)}>Cancel</button></div>
          </form>
        </Sheet>
      )}
      {del && <Confirm title={`Delete ${del.name}?`} body={g.account ? "The league, its seasons, its record book and its box scores leave this device and your account's backup for good. An online league stays on the server for its other members. Copy its save code first if you might want it." : "The league, its seasons, its record book and its box scores are gone for good. Copy its save code first if you might want it."} yes="Delete" danger onYes={async () => { const sv = await g.store.load(del.id); await g.store.remove(del.id); if (sv?.online) forgetOnline(sv.id); else if (g.account) void dropBackup(del.id).catch(() => {}); if (g.league?.id === del.id) g.close(); await g.refresh(); setDel(null); }} onNo={() => setDel(null)} />}
      {code && (
        <Sheet title={`Save code: ${code.name}`} onClose={() => setCode(null)}>
          <p className="help">This code is the whole league. Paste it into My leagues, Bring a league in, on any device to carry on there.</p>
          <textarea readOnly rows={8} value={code.text} onFocus={(e) => e.currentTarget.select()} aria-label="Save code" style={{ fontFamily: "var(--mono)", fontSize: 12 }} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn go" onClick={async () => { try { await navigator.clipboard.writeText(code.text); g.toast("Copied."); } catch { g.toast("Couldn't copy: select the text and copy it."); } }}>Copy</button>
            <button className="btn" onClick={() => { const b = new Blob([code.text], { type: "text/plain" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${code.name.replace(/[^\w-]+/g, "-")}.txt`; a.click(); URL.revokeObjectURL(a.href); }}>Download</button>
            <span className="muted small">{(code.text.length / 1024).toFixed(0)} KB</span>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** The manager profile and career across every league on this device. */
function ManagerCard() {
  const g = useGame();
  const [p, setP] = useState<Profile | null>(loadProfile);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(p?.name ?? "");
  const [color, setColor] = useState(p?.color ?? 0);
  const mine = g.summaries.map((s) => s.mine).filter((m): m is NonNullable<LeagueSummary["mine"]> => !!m);
  const w = mine.reduce((n, m) => n + m.allW, 0), l = mine.reduce((n, m) => n + m.allL, 0);
  const titles = mine.reduce((n, m) => n + m.titles, 0);
  const seasons = g.summaries.reduce((n, s) => n + (s.seasons ?? 0) + (s.phase === "done" ? 1 : 0), 0);
  const [bg, fg] = PENNANTS[(p?.color ?? color) % PENNANTS.length]!;
  const save = () => { const next = { name: name.trim().slice(0, 40) || "Skipper", color, created: p?.created ?? Date.now() }; saveProfile(next); setP(next); setEdit(false); if (g.account) void import("../online/cloud.js").then((c) => c.saveProfile(g.account!, next.name, next.color)).catch(() => g.toast("Saved here; the account name didn't update. Try again online.")); };

  if (edit || !p) return (
    <form className="card mgr" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h2 style={{ fontSize: 22 }}>{p ? "Your manager profile" : "Who's the skipper?"}</h2>
      <p className="help">One name everywhere: it goes on every league you start{g.account ? " and is the name friends see online" : ""}.{!g.account && g.online ? " Sign in (top right) to play leagues with friends." : ""}</p>
      <label className="field"><span>Manager name</span><input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Skip" /></label>
      <div className="field"><span>Pennant</span>
        <div className="row swatches" role="radiogroup" aria-label="Pennant color">
          {PENNANTS.map(([b, f], i) => <button type="button" key={i} role="radio" aria-checked={color === i} aria-label={`Color ${i + 1}`} className="swatch" style={{ background: b, color: f }} onClick={() => setColor(i)}>{color === i ? "✓" : ""}</button>)}
        </div>
      </div>
      <div className="row" style={{ marginTop: 10 }}><button className="btn go">Save profile</button>{p && <button type="button" className="btn" onClick={() => setEdit(false)}>Cancel</button>}</div>
    </form>
  );
  return (
    <div className="card mgr spread">
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <span className="mgr-flag" style={{ background: bg, color: fg }} aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
        <div>
          <div className="px muted">Manager</div>
          <h2 style={{ fontSize: 26, margin: 0 }}>{p.name}</h2>
        </div>
      </div>
      <dl className="career">
        <div><dt>Leagues</dt><dd>{g.summaries.length}</dd></div>
        <div><dt>Seasons done</dt><dd>{seasons}</dd></div>
        <div><dt>Record</dt><dd>{w}-{l}</dd></div>
        <div><dt>Titles</dt><dd>{titles}</dd></div>
      </dl>
      <button className="btn small" onClick={() => { setName(p.name); setColor(p.color); setEdit(true); }}>Edit</button>
    </div>
  );
}
