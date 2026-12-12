/** Load a league, delete one, or move one between devices with a save code. */
import { useRef, useState } from "react";
import { useGame } from "../App.js";
import { exportCode, importCode, persistent } from "../game/store.js";
import { Confirm, Sheet } from "../ui/kit.js";

const PHASE: Record<string, string> = { build: "Building rosters", season: "Regular season", post: "Playoffs", done: "Finished" };

export function Saves() {
  const g = useGame();
  const [del, setDel] = useState<string | null>(null);
  const [code, setCode] = useState<{ name: string; text: string } | null>(null);
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function share(id: string) {
    const s = await g.store.load(id);
    if (s) setCode({ name: s.name, text: await exportCode(s) });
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
      <h1>Load a league</h1>
      {!persistent && <div className="note warn">This browser isn't keeping saves (private browsing?). Leagues last until you close the tab; copy a save code to keep one.</div>}
      {!g.summaries.length && <p className="muted">No leagues on this device yet. <button className="btn small go" onClick={() => g.go("new")}>Start one</button></p>}
      <div className="stack">
        {g.summaries.map((s) => (
          <div key={s.id} className="card spread">
            <div>
              <h3>{s.name}</h3>
              <div className="muted small">{PHASE[s.phase]}{s.phase !== "build" ? ` · day ${s.day}` : ""} · {s.clubs} clubs · you: {s.you.join(", ") || "watching"}{s.champion ? ` · champions: ${s.champion}` : ""}</div>
              <div className="muted small">Saved {new Date(s.updated).toLocaleString()}</div>
            </div>
            <div className="row">
              <button className="btn go" onClick={() => g.open(s.id)}>Open</button>
              <button className="btn" onClick={() => share(s.id)}>Save code</button>
              <button className="btn warn" onClick={() => setDel(s.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 24 }}>Bring a league in</h2>
        <p className="help">Paste a save code from another device, or pick a saved .txt file.</p>
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="PL1Z.…" aria-label="Save code" />
        {err && <div className="note err">{err}</div>}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn go" disabled={!paste.trim()} onClick={() => bring(paste)}>Load from code</button>
          <button className="btn" onClick={() => file.current?.click()}>Choose a file</button>
          <input ref={file} type="file" accept=".txt,.json,text/plain,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) bring(await f.text()); e.target.value = ""; }} />
        </div>
      </div>

      {del && <Confirm title="Delete this league?" body="The league, its season and its box scores are gone for good. Copy its save code first if you might want it." yes="Delete" danger onYes={async () => { await g.store.remove(del); await g.refresh(); setDel(null); }} onNo={() => setDel(null)} />}
      {code && (
        <Sheet title={`Save code: ${code.name}`} onClose={() => setCode(null)}>
          <p className="help">This code is the whole league. Paste it into Load league on any device to carry on there.</p>
          <textarea readOnly rows={8} value={code.text} onFocus={(e) => e.currentTarget.select()} aria-label="Save code" style={{ fontFamily: "var(--mono)", fontSize: 12 }} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn go" onClick={async () => { try { await navigator.clipboard.writeText(code.text); g.toast("Copied."); } catch { g.toast("Couldn't copy: select the text and copy it."); } }}>Copy</button>
            <span className="muted small">{(code.text.length / 1024).toFixed(0)} KB</span>
          </div>
        </Sheet>
      )}
    </div>
  );
}
