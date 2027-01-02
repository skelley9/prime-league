/**
 * My leagues (D-101): every league on this device as a card that says where
 * it stands and what to do next, with search and sort, one-tap open, rename,
 * "new league like this", save codes, and deleting or leaving. The manager
 * profile and career, and bringing a league in from another device, sit below.
 */
import { useMemo, useRef, useState } from "react";
import { useGame } from "../App.js";
import { PENNANTS, type LeagueSave } from "../game/model.js";
import { ago, loadProfile, saveProfile, setTemplate, type Profile } from "../game/profile.js";
import { asCopy, exportCode, importCode, nextLine, persistent, type LeagueSummary } from "../game/store.js";
import { Confirm, Seg, Sheet } from "../ui/kit.js";
import { AccountBox } from "./Join.js";
import { dropBackup } from "../online/backup.js";
import { changeOnServer, deleteLeague, leaveLeague, markSent } from "../online/cloud.js";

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
    const named = (s: LeagueSave): LeagueSave => ({ ...s, name: clean, settings: { ...s.settings, basics: { ...s.settings.basics, name: clean } }, updated: Date.now() });
    setRename(null);
    if (g.league?.id === id) { await g.commit(named(g.league)); return; }
    const s = await g.store.load(id);
    if (!s) return;
    // An online league that isn't open here: the new name goes straight to the server, or nobody else would see it (D-191).
    if (s.online) {
      try { await changeOnServer(s.online.id, named); } catch (e) { g.toast(e instanceof Error ? e.message : String(e)); return; }
    }
    await g.store.save(named(s));
    await g.refresh();
  }
  /** Take a league away: an offline one is deleted, an online one is left, or deleted for everybody by its commissioner (D-191). */
  async function drop(l: LeagueSummary) {
    setDel(null);
    const s = await g.store.load(l.id);
    if (g.league?.id === l.id) { g.close(); g.go("saves"); }
    if (s?.online && g.account) {
      try { await (l.online?.boss ? deleteLeague(s.online.id, g.account) : leaveLeague(s.online.id, g.account)); }
      catch (e) { g.toast(e instanceof Error ? e.message : String(e)); return; }
      markSent(s.id);
    }
    await g.store.remove(l.id);
    if (!s?.online && g.account) void dropBackup(l.id, g.account).catch(() => {});
    await g.refresh();
    g.toast(!s?.online ? `${l.name} is deleted.` : !g.account ? `${l.name} is off this device. Sign in to get it back.` : l.online?.boss ? `${l.name} is deleted for everyone.` : `You left ${l.name}. The CPU runs your club until somebody takes it.`);
  }
  async function bring(text: string) {
    setErr(null);
    try {
      const from = await importCode(text.trim()), s = asCopy(from, (id) => g.summaries.some((x) => x.id === id), g.account?.id);
      await g.store.save(s);
      await g.refresh();
      setPaste("");
      g.toast(from.online ? `${s.name} loaded as a copy of your own. The online league goes on without it.` : `${s.name} loaded. Box scores stay on the device that played them.`);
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
      {g.summaries.length > 3 && (
        <div className="row hubtools">
          <input type="search" placeholder="Find a league, club or preset" aria-label="Find a league" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 220px" }} />
          <Seg label="Sort leagues" value={sort} onChange={setSort} options={[{ value: "recent", label: "Recent" }, { value: "phase", label: "Live first" }, { value: "name", label: "A-Z" }]} />
        </div>
      )}

      {!g.summaries.length && (
        <div className="card empty-hub">
          <h2>No leagues yet</h2>
          <p>A league is a set of clubs, a salary cap and a schedule. Start one in about a minute: pick Sim League, name your club, and the CPU fills the rest of the league. Every league you make is kept here, saved after every move.</p>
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
                  {s.online && <span className="tag">Online · {s.online.people} manager{s.online.people === 1 ? "" : "s"}</span>}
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
                <div className="lc-next">{nextLine(s) || (s.champion ? `Champions: ${s.champion}` : PHASE[s.phase])}</div>
              </div>
              <div className="lc-act">
                <button className="btn go" disabled={opening !== null} onClick={() => go(s.id)}>{opening === s.id ? "Opening…" : OPEN_LABEL[s.phase]}</button>
                <button className="btn" onClick={() => setMore(s)} aria-label={`More for ${s.name}`}>More</button>
              </div>
            </article>
          );
        })}
      </div>

      <div style={{ marginTop: 24 }}>
        <ManagerCard />
        {g.online && (g.account
          ? <div className="note ok" style={{ marginTop: 12 }}><b>Backed up.</b> Every league here is saved to your account a few seconds after each change, and comes back on any device, or after you clear this browser's history, when you sign in.</div>
          : <>
              <div className="note warn" style={{ marginTop: 12 }}><b>These leagues live only in this browser.</b> Clearing your history or site data deletes them, and Safari does that by itself after a week without a visit. Sign in (free: an email and a password) and every league is backed up to your account and comes back on any device.</div>
              <div style={{ marginTop: 12 }}><AccountBox /></div>
            </>)}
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
          <div className="acts">
            <button className="act go" onClick={() => { const id = more.id; setMore(null); go(id); }}><b>{OPEN_LABEL[more.phase]}</b><small>{nextLine(more)}</small></button>
            {(!more.online || more.online.boss) && <button className="act" onClick={() => { setRename({ id: more.id, name: more.name }); setMore(null); }}><b>Rename</b><small>{more.online ? "Everyone in the league sees the new name." : "The clubs and the season stay as they are."}</small></button>}
            <button className="act" onClick={() => { const id = more.id; setMore(null); like(id); }}><b>New league like this one</b><small>Same settings, new clubs: a rematch with friends, or another strategy.</small></button>
            <button className="act" onClick={() => { const id = more.id; setMore(null); share(id); }}><b>Save code</b><small>The whole league as text, to move it to another device or keep a backup.</small></button>
            <button className="act warn" onClick={() => { setDel(more); setMore(null); }}>
              <b>{!more.online ? "Delete" : !g.account ? "Take it off this device" : more.online.boss ? "Delete for everyone" : "Leave the league"}</b>
              <small>{!more.online ? "Gone for good, with its seasons and records." : !g.account ? "The league itself goes on without this device." : more.online.boss ? (more.online.people > 1 ? "Rather step back? Open the league, tap Invite, and make another manager the commissioner." : "Nobody else has a club in it yet.") : "The CPU takes your club until somebody else does."}</small>
            </button>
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
      {del && <Confirm danger onYes={() => void drop(del)} onNo={() => setDel(null)}
        title={!del.online || (del.online.boss && g.account) ? `Delete ${del.name}?` : g.account ? `Leave ${del.name}?` : `Take ${del.name} off this device?`}
        yes={!del.online ? "Delete" : !g.account ? "Take it off" : del.online.boss ? "Delete for everyone" : "Leave"}
        body={!del.online ? `The league, its seasons, its record book and its box scores ${g.account ? "leave this device and your account's backup" : "are gone"} for good. Copy its save code first if you might want it.`
          : !g.account ? "It stays on the league server for everyone in it, and comes back when you sign in and open it from Join."
          : del.online.boss ? `The league ends for all ${del.online.people} manager${del.online.people === 1 ? "" : "s"}: its seasons, chat and box scores are gone for good. Copy its save code first if you might want it.`
          : "Your club goes back to the CPU and its seat opens up for somebody else. The league goes on without you; with the code you can join again."} />}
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
        <div><dt>Seasons</dt><dd>{seasons}</dd></div>
        <div><dt>Record</dt><dd>{w}-{l}</dd></div>
        <div><dt>Titles</dt><dd>{titles}</dd></div>
      </dl>
      <button className="btn small" onClick={() => { setName(p.name); setColor(p.color); setEdit(true); }}>Edit</button>
    </div>
  );
}
