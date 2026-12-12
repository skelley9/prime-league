/**
 * New league in three steps (docs/LEAGUES.md): pick a preset, name the league
 * and the clubs of the people playing on this device, then review what the
 * settings mean, with every setting a tap away and problems fixed in one tap.
 */
import { useMemo, useState } from "react";
import { applyFix, changedFrom, consequences, fromPreset, FIELDS, PRESETS, SECTIONS, setPath, suggestClubNames, validate, validateClubName, type LeagueSettings } from "@prime/league";
import { useGame } from "../App.js";
import { cpuBuild, newLeague } from "../game/league.js";
import { environment } from "../game/rules.js";
import { FieldControl, NOT_YET } from "../ui/FieldControl.js";

const LEAGUE_NAMES = ["Sunday Sandlot League", "Hot Stove League", "Lamplight League", "Back Porch Baseball", "Bleacher Club", "Scorecard Society"];

export function NewLeague() {
  const g = useGame();
  const [step, setStep] = useState(0);
  const [presetId, setPresetId] = useState("standard");
  const [s, setS] = useState<LeagueSettings>(() => fromPreset("standard", LEAGUE_NAMES[Math.floor(Math.random() * LEAGUE_NAMES.length)]!));
  const [people, setPeople] = useState([{ manager: "", club: suggestClubNames(String(Date.now()), 1)[0]! }]);
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const issues = useMemo(() => validate(s), [s]);
  const errors = issues.filter((i) => i.level === "error");
  const peopleErr = people.map((p, i) => validateClubName(p.club, people.filter((_, j) => j !== i).map((q) => q.club)));
  const notPlayable = NOT_YET["pool.mode"]?.[s.pool.mode];

  const pick = (id: string) => { setPresetId(id); setS(fromPreset(id, s.basics.name)); };
  const set = (path: string, v: unknown) => setS((cur) => setPath(cur, path, v));

  async function create() {
    setMaking(true);
    try {
      const data = await g.ensureData();
      const settings = { ...s, basics: { ...s.basics, humanSeats: Math.max(people.length, Math.min(s.basics.humanSeats, s.basics.teams)) } };
      let save = newLeague({ settings, presetId, people: people.map((p, i) => ({ manager: p.manager.trim() || `Manager ${i + 1}`, club: p.club.trim() })), data });
      const pool = await g.preparePool(save, data);
      save = cpuBuild(save, pool, data.teams);
      await g.commit(save);
      await g.open(save.id);
      g.toast(`${save.name} is ready. The CPU clubs have built their rosters; take your time with yours.`);
    } catch (e) {
      g.toast(`Couldn't create the league: ${e instanceof Error ? e.message : e}`);
      setMaking(false);
    }
  }

  return (
    <div className="wrap section">
      <h1>New league</h1>
      <div className="steps" aria-label="Steps">
        {["Pick a format", "Name it", "Review and play"].map((t, i) => <span key={t} aria-current={i === step ? "step" : undefined}>{i + 1}. {t}</span>)}
      </div>

      {step === 0 && (
        <>
          <p className="muted">Every format is a starting point: change anything on the last step.</p>
          <div className="presets">
            {PRESETS.map((p) => (
              <button key={p.id} className="preset" aria-pressed={presetId === p.id} onClick={() => pick(p.id)}>
                <span className="px">{p.id === "standard" ? "The main game" : p.length}</span>
                <h3>{p.name}</h3>
                <span className="tagline">{p.tagline}</span>
                <span className="muted small">{p.pitch}</span>
              </button>
            ))}
          </div>
          <div className="row" style={{ marginTop: 18 }}><button className="btn go big" onClick={() => setStep(1)}>Next: name it</button></div>
        </>
      )}

      {step === 1 && (
        <div className="grid2" style={{ marginTop: 8 }}>
          <div className="card stack">
            <div>
              <label className="label" htmlFor="lname">League name</label>
              <input id="lname" type="text" value={s.basics.name} onChange={(e) => set("basics.name", e.target.value)} maxLength={40} />
              {issues.find((i) => i.path === "basics.name") && <div className="note err">{issues.find((i) => i.path === "basics.name")!.message}</div>}
            </div>
            <FieldControl f={FIELDS.find((f) => f.path === "basics.teams")!} s={s} onChange={set} />
          </div>
          <div className="card stack">
            <div>
              <span className="label">People playing on this device</span>
              <p className="help" style={{ marginTop: 0 }}>Each person runs a club and takes their turn here (pass the phone). Every other club is a CPU club. Online leagues with invites come with the league server.</p>
            </div>
            {people.map((p, i) => (
              <div key={i} className="stack" style={{ borderTop: i ? "1px dashed var(--rule)" : 0, paddingTop: i ? 10 : 0 }}>
                <div className="row">
                  <div style={{ flex: "1 1 140px" }}><label className="label" htmlFor={`m${i}`}>Manager</label><input id={`m${i}`} type="text" value={p.manager} placeholder={`Manager ${i + 1}`} onChange={(e) => setPeople(people.map((q, j) => (j === i ? { ...q, manager: e.target.value } : q)))} /></div>
                  <div style={{ flex: "2 1 200px" }}><label className="label" htmlFor={`c${i}`}>Club name</label><input id={`c${i}`} type="text" value={p.club} onChange={(e) => setPeople(people.map((q, j) => (j === i ? { ...q, club: e.target.value } : q)))} /></div>
                </div>
                {peopleErr[i] && <div className="note err">{peopleErr[i]}</div>}
                <div className="row">
                  {suggestClubNames(`${i}:${p.club}`, 3, people.map((q) => q.club)).map((n) => <button key={n} className="chip" onClick={() => setPeople(people.map((q, j) => (j === i ? { ...q, club: n } : q)))}>{n}</button>)}
                  {people.length > 1 && <button className="btn small warn" onClick={() => setPeople(people.filter((_, j) => j !== i))}>Remove</button>}
                </div>
              </div>
            ))}
            {people.length < Math.min(8, s.basics.teams) && <button className="btn" onClick={() => setPeople([...people, { manager: "", club: suggestClubNames(String(Math.random()), 1, people.map((q) => q.club))[0]! }])}>Add a person</button>}
          </div>
          <div className="row" style={{ gridColumn: "1/-1" }}>
            <button className="btn" onClick={() => setStep(0)}>Back</button>
            <button className="btn go big" disabled={peopleErr.some(Boolean) || !!issues.find((i) => i.path === "basics.name" && i.level === "error")} onClick={() => setStep(2)}>Next: review</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="board">
            <div className="px">{PRESETS.find((p) => p.id === presetId)?.name} · what this league is</div>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
              {consequences(s).map((c) => <li key={c} style={{ marginBottom: 4 }}>{c}</li>)}
              <li>Prices: every card is priced by what it's worth in this league's sim{g.data ? ` (${environment(s, g.data.envs).label})` : ""}.</li>
            </ul>
          </div>
          {issues.filter((i) => i.level !== "info").map((i) => (
            <div key={i.path + i.message} className={`note ${i.level === "error" ? "err" : "warn"}`}>
              <b>{i.level === "error" ? "Fix: " : "Heads up: "}</b>{i.message}{" "}
              {i.fix && <button className="btn small" onClick={() => setS(applyFix(s, i.fix!))}>{i.fix.label}</button>}
            </div>
          ))}
          {issues.filter((i) => i.level === "info").map((i) => <div key={i.path + i.message} className="note">{i.message}</div>)}
          {notPlayable && <div className="note err">{notPlayable} Pick Any season or Peak season.</div>}

          <h2 style={{ marginTop: 18 }}>Customize everything</h2>
          <p className="muted">{changedFrom(s, presetId).length ? `${changedFrom(s, presetId).length} changed from ${PRESETS.find((p) => p.id === presetId)?.name}.` : `Exactly ${PRESETS.find((p) => p.id === presetId)?.name}.`} Every setting has its help under it.</p>
          {SECTIONS.map((sec) => {
            const fs = FIELDS.filter((f) => f.path.startsWith(`${sec.key}.`) && f.path !== "basics.name");
            const base = fromPreset(presetId, s.basics.name);
            const changed = fs.filter((f) => JSON.stringify((base as never)[sec.key]?.[f.path.split(".")[1]!]) !== JSON.stringify((s as never)[sec.key]?.[f.path.split(".")[1]!])).length;
            const isOpen = open === sec.key;
            return (
              <div key={sec.key} className="card flat" style={{ padding: 0 }}>
                <button className="btn" style={{ width: "100%", justifyContent: "space-between", border: 0, boxShadow: "none", background: "transparent" }} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : sec.key)}>
                  <span style={{ textAlign: "left" }}><b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>{sec.title}</b><br /><span className="muted small">{sec.blurb}</span></span>
                  <span className="px">{changed ? `${changed} changed` : ""} {isOpen ? "▴" : "▾"}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: "0 16px 16px" }}>
                    <div className="fields">{fs.filter((f) => !f.more).map((f) => <FieldControl key={f.path} f={f} s={s} base={base} onChange={set} />)}</div>
                    {fs.some((f) => f.more) && (
                      <details className="more"><summary>More options ({fs.filter((f) => f.more).length})</summary>
                        <div className="fields">{fs.filter((f) => f.more).map((f) => <FieldControl key={f.path} f={f} s={s} base={base} onChange={set} />)}</div>
                      </details>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setStep(1)}>Back</button>
            <button className="btn go big" disabled={!!errors.length || !!notPlayable || making} onClick={create}>{making ? "Building the league…" : "Create league"}</button>
            {errors.length > 0 && <span className="muted">{errors.length} thing{errors.length > 1 ? "s" : ""} to fix first.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
