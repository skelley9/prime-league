/**
 * New league in three steps (docs/LEAGUES.md): pick a preset, name the league
 * and the clubs of the people playing on this device, then review what the
 * settings mean, with every setting a tap away and problems fixed in one tap.
 */
import { useEffect, useMemo, useState } from "react";
import { applyFix, changedFrom, consequences, fromPreset, FIELDS, GAME_MODES, PRESETS, SECTIONS, setPath, suggestClubNames, nicknameOf, validate, validateClubName, type LeagueSettings } from "@prime/league";
import { useGame } from "../App.js";
import { cpuBuildAsync, newLeague } from "../game/league.js";
import { loadProfile, takeTemplate } from "../game/profile.js";
import { environment } from "../game/rules.js";
import { FieldControl, NOT_YET } from "../ui/FieldControl.js";
import { HomeFields } from "../ui/HomeFields.js";
import type { ParkChoice, Place } from "../game/model.js";
import { applyReal, findLeague, nextRealClub, realMode, realTargets } from "../game/real.js";
import { createWorld, isCreatedWorld } from "../game/dynasty.js";
import { RealPicker } from "../ui/RealPicker.js";
import { Seg } from "../ui/kit.js";

/** The kinds of dynasty (D-165): a league of your own clubs, or a real league-season that goes on. */
const DYNASTY_KINDS = [
  { value: "off", label: "Custom league", help: "A Sim League that keeps going: your clubs and CPU clubs, drafted from any season." },
  { value: "manage", label: "Run a real club", help: "Take over a real club in a real league-season, then keep running it, season after season." },
  { value: "join", label: "Your club, real league", help: "Your drafted club takes a real club's place in a real league-season, and stays for good." },
  { value: "created", label: "All made up", help: "No real players at all: a whole league of generated players at every age, with their own names and careers. Draft your club from them." },
] as const;

interface Person { manager: string; club: string; color?: number; home?: Place; park?: ParkChoice; /** The person typed the club name, so picking a town doesn't rename it. */ typed?: boolean }

/** A town's name as a club's first word(s): "Near Topeka" and "Beverly Hills 90210" lose the extras. */
const townWord = (p: Place) => p.name.replace(/^Near /, "").replace(/\s+\d{5}$/, "").trim();

const LEAGUE_NAMES = ["Sunday Sandlot League", "Hot Stove League", "Lamplight League", "Back Porch Baseball", "Bleacher Club", "Scorecard Society"];

/** The settings most leagues argue about first, up top on the review step (D-100). Everything else is below. */
const BIG_SWITCHES = ["rules.dh", "draft.scouting", "draft.ratings", "season.games", "season.advance", "season.simsPerDay", "economy.cap"];

/**
 * The wizard's state outlives the screen: loading the player file swaps in the
 * loading screen (unmounting this one), and a person who leaves comes back to
 * where they were. Cleared when a league is created.
 */
let MEMO: { step: number; presetId: string; s: LeagueSettings; people: Person[] } | null = null;

export function NewLeague() {
  const g = useGame();
  // "New league like this one" hands its settings over; otherwise where you were, or Standard. The profile names the first manager.
  const [tpl] = useState(() => takeTemplate<LeagueSettings>());
  const [memo] = useState(() => (tpl ? null : MEMO));
  const [step, setStep] = useState(memo?.step ?? 0);
  const [presetId, setPresetId] = useState(tpl?.presetId ?? memo?.presetId ?? "standard");
  const [s, setS] = useState<LeagueSettings>(() => tpl ? { ...tpl.settings, basics: { ...tpl.settings.basics, name: tpl.name.slice(0, 60) } } : memo?.s ?? fromPreset("standard", LEAGUE_NAMES[Math.floor(Math.random() * LEAGUE_NAMES.length)]!));
  const [me] = useState(() => loadProfile());
  const [people, setPeople] = useState<Person[]>(() => memo?.people ?? [{ manager: me?.name ?? "", color: me?.color, club: suggestClubNames(String(Date.now()), 1)[0]! }]);
  useEffect(() => { MEMO = { step, presetId, s, people }; }, [step, presetId, s, people]);
  const edit = (i: number, patch: Partial<Person>) => setPeople((ps) => ps.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const issues = useMemo(() => validate(s), [s]);
  const errors = issues.filter((i) => i.level === "error");
  const peopleErr = people.map((p, i) => validateClubName(p.club, people.filter((_, j) => j !== i).map((q) => q.club)));
  const notPlayable = NOT_YET["pool.mode"]?.[s.pool.mode];

  const pick = (id: string) => { setPresetId(id); setS(fromPreset(id, s.basics.name)); };
  const set = (path: string, v: unknown) => setS((cur) => setPath(cur, path, v));
  const mode = PRESETS.find((p) => p.id === presetId)?.mode ?? "league";
  const real = realMode(s);
  const kind = isCreatedWorld(s) ? "created" : real;
  // A real league needs the record book: load it, then size the league to that season (D-161).
  const [teams, setTeams] = useState(g.data?.teams ?? null);
  useEffect(() => {
    if (real === "off") return;
    let live = true;
    g.ensureData().then((d) => { if (live) { setTeams(d.teams); setS((cur) => applyReal(cur, d.teams)); } }).catch(() => {});
    return () => { live = false; };
  }, [real]);
  // A real league (D-171): one real club per person, the rest CPU clubs, or none.
  const rl = teams && real !== "off" && s.real ? findLeague(teams, s.real.year, s.real.lg) : undefined;
  const targets = rl ? realTargets(rl, real, s.real) : [];
  const maxPeople = rl ? rl.teams.length : Math.min(8, s.basics.teams);
  const newPerson = (): Person => ({ manager: "", club: suggestClubNames(String(Math.random()), 1, people.map((q) => q.club))[0]! });
  const addPerson = () => {
    if (rl && teams) {
      const next = nextRealClub(rl, real, targets);
      if (!next) return;
      setS(applyReal(setPath(s, "real.more", [...targets.slice(1).map((t) => t.id), next.id]), teams));
    }
    setPeople([...people, newPerson()]);
  };
  const removePerson = (i: number) => {
    if (rl && teams) {
      const ids = targets.map((t) => t.id).filter((_, j) => j !== i);
      setS(applyReal(setPath(setPath(s, "real.team", ids[0] ?? ""), "real.more", ids.slice(1)), teams));
    }
    setPeople(people.filter((_, j) => j !== i));
  };
  // Every person listed has a real club: switching into a real league with three people seats all three.
  useEffect(() => {
    if (!rl || !teams || targets.length === people.length) return;
    let ids = targets.map((t) => t.id);
    if (ids.length > people.length) ids = ids.slice(0, Math.max(1, people.length));
    else for (let k = ids.length; k < Math.min(people.length, rl.teams.length); k++) { const nx = nextRealClub(rl, real, ids.map((id) => rl.teams.find((t) => t.id === id)!)); if (nx) ids.push(nx.id); }
    if (people.length > rl.teams.length) setPeople((ps) => ps.slice(0, rl.teams.length));
    setS((cur) => applyReal(setPath(setPath(cur, "real.team", ids[0]!), "real.more", ids.slice(1)), teams));
  }, [rl, targets.length, people.length]);
  const pickReal = (i: number, id: string) => {
    if (!teams) return;
    const ids = targets.map((t) => t.id);
    ids[i] = id;
    setS(applyReal(setPath(setPath(s, "real.team", ids[0]!), "real.more", ids.slice(1)), teams));
  };

  async function create() {
    setMaking(true);
    try {
      const data = await g.ensureData();
      const settings = { ...s, basics: { ...s.basics, humanSeats: Math.max(people.length, Math.min(s.basics.humanSeats, s.basics.teams)) } };
      let save = newLeague({ settings, presetId, people: people.map((p, i) => ({ manager: p.manager.trim() || `Manager ${i + 1}`, club: p.club.trim(), home: p.home, park: p.park, color: p.color })), data });
      // A made-up league (D-166): every player is generated before anyone drafts.
      if (isCreatedWorld(settings)) {
        g.working("Making up a league of players: rookies to veterans");
        await new Promise((r) => setTimeout(r, 30));
        save = createWorld(save, data);
      }
      const pool = await g.preparePool(save, data);
      save = await cpuBuildAsync(save, pool, data.teams, (k, n) => g.working(`The CPU clubs are building their rosters: ${k + 1} of ${n}`));
      g.working(null);
      MEMO = null;
      await g.commit(save);
      await g.open(save.id);
      g.toast(`${save.name} is ready. The CPU clubs have built their rosters; take your time with yours.`);
    } catch (e) {
      g.working(null);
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
          {tpl ? <div className="note">Settings copied from your other league. Keep them (Next), or pick a format to start over from it.</div> : <p className="muted">Every format is a starting point: change anything on the last step.</p>}
          <div className="presets modes" role="group" aria-label="Game mode">
            {GAME_MODES.map((m) => (
              <button key={m.id} className={`preset${m.id === "league" ? " main" : ""}`} aria-pressed={mode === m.id} onClick={() => pick(m.preset)}>
                <span className="px">{m.id === "league" ? "The main game" : m.badge ?? "Mode"}</span>
                <h3>{m.name}</h3>
                <span className="tagline">{m.tagline}</span>
                <span className="muted small">{m.pitch}</span>
              </button>
            ))}
          </div>
          {mode === "dynasty" && (
            <div className="card flat stack" style={{ marginTop: 12 }}>
              <span className="label">Kind of dynasty</span>
              <Seg label="Kind of dynasty" value={kind} onChange={(v) => { const base = fromPreset("dynasty", s.basics.name); setS(v === "created" ? setPath(base, "dynasty.world", "created") : setPath(base, "real.mode", v)); }} options={DYNASTY_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
              <p className="help" style={{ margin: 0 }}>{DYNASTY_KINDS.find((k) => k.value === kind)?.help}{real !== "off" ? " Pick the league-season on the next step." : ""}</p>
            </div>
          )}
          {mode === "league" && (
            <details className="explain" open={PRESETS.find((p) => p.id === presetId)?.beta && !PRESETS.find((p) => p.id === presetId)?.mode}>
              <summary>Other Sim League formats (beta)</summary>
              <p className="help">Standard is the game we're polishing first. These work, but they're still being tuned and may change.</p>
              <div className="presets">
                {PRESETS.filter((p) => p.beta && !p.mode).map((p) => (
                  <button key={p.id} className="preset beta" aria-pressed={presetId === p.id} onClick={() => pick(p.id)}>
                    <span className="px">Beta · {p.length}</span>
                    <h3>{p.name}</h3>
                    <span className="tagline">{p.tagline}</span>
                    <span className="muted small">{p.pitch}</span>
                  </button>
                ))}
              </div>
            </details>
          )}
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
            {real === "off" && <FieldControl f={FIELDS.find((f) => f.path === "basics.teams")!} s={s} onChange={set} />}
          </div>
          {real !== "off" && (
            <div className="card stack" style={{ gridColumn: "1/-1" }}>
              {teams ? <RealPicker s={s} teams={teams} onChange={(next) => setS(applyReal(next, teams))} /> : <p className="muted">Opening the record book…</p>}
            </div>
          )}
          <div className="card stack">
            <div>
              <span className="label">{real === "off" ? "People playing on this device" : real === "manage" ? "Who runs which club" : "Drafted clubs"}</span>
              <p className="help" style={{ marginTop: 0 }}>
                {real === "manage" ? "Each person runs a real club with its real players. Add a person per club for a league of friends; give every club a person for no CPU at all. The rest play their real rosters."
                  : real === "join" ? "Each person builds a club in the draft room, under the cap, from any season, and it takes the place of the real club picked for them. Every other club plays its real roster."
                  : "Each person runs a club and takes their turn here (pass the phone). Every other club is a CPU club."}
                {" "}Friends on their own phones: create the league, then tap <b>Invite friends</b> in the draft room; each friend takes a CPU club.
              </p>
            </div>
            {people.map((p, i) => (
              <div key={i} className="stack" style={{ borderTop: i ? "1px dashed var(--rule)" : 0, paddingTop: i ? 10 : 0 }}>
                <div className="row">
                  {i === 0 && me ? <div style={{ flex: "1 1 140px" }}><span className="label">Manager</span><b>{me.name}</b><div className="help" style={{ marginTop: 0 }}>Your name; change it on My leagues.</div></div>
                    : <div style={{ flex: "1 1 140px" }}><label className="label" htmlFor={`m${i}`}>Manager</label><input id={`m${i}`} type="text" value={p.manager} placeholder={`Manager ${i + 1}`} onChange={(e) => edit(i, { manager: e.target.value })} /></div>}
                  {real !== "manage" && <div style={{ flex: "2 1 200px" }}><label className="label" htmlFor={`c${i}`}>Club name</label><input id={`c${i}`} type="text" value={p.club} onChange={(e) => edit(i, { club: e.target.value, typed: true })} /></div>}
                  {rl && targets[i] && (
                    <div style={{ flex: "2 1 200px" }}>
                      <label className="label" htmlFor={`rt${i}`}>{real === "join" ? "Takes the place of" : "Runs"}</label>
                      <select id={`rt${i}`} value={targets[i]!.id} onChange={(e) => pickReal(i, e.target.value)}>
                        {rl.teams.filter((t) => !targets.some((x, j) => j !== i && x.id === t.id)).map((t) => <option key={t.id} value={t.id}>{t.name} · {t.w ?? "?"}-{t.l ?? "?"}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                {real !== "manage" && peopleErr[i] && <div className="note err">{peopleErr[i]}</div>}
                {real !== "manage" && (
                  <>
                    <HomeFields id={`h${i}`} home={p.home} park={p.park ?? { kind: "neutral" }} customParks={s.parks.customParks && s.parks.home !== "neutral"}
                      onHome={(home) => edit(i, { home, club: home && !p.typed ? `${townWord(home)} ${nicknameOf(p.club)}`.slice(0, 32) : p.club })}
                      onPark={(park) => edit(i, { park })} />
                    {s.parks.home === "neutral" && p.park && p.park.kind !== "neutral" && <p className="help" style={{ margin: 0 }}>This format plays every game in a neutral park; change Home parks under Parks on the last step to use yours.</p>}
                    <div className="row">
                      <span className="muted small">Ideas{p.home ? ` for ${townWord(p.home)}` : ""}:</span>
                      {suggestClubNames(`${i}:${p.club}`, 3, people.filter((_, j) => j !== i).map((q) => q.club).concat(p.club), p.home ? { town: townWord(p.home), elev: p.home.elev, temp: p.home.temp, humidity: p.home.humidity, windMph: p.home.windMph } : undefined).map((n) => <button key={n} className="chip" onClick={() => edit(i, { club: n, typed: false })}>{n}</button>)}
                    </div>
                  </>
                )}
                {people.length > 1 && <div className="row"><button className="btn small warn" onClick={() => removePerson(i)}>Remove {p.manager.trim() || `Manager ${i + 1}`}</button></div>}
              </div>
            ))}
            {people.length < maxPeople && <button className="btn" onClick={addPerson}>Add a person</button>}
            {real !== "off" && rl && <p className="help" style={{ margin: 0 }}>{people.length >= rl.teams.length ? "Every club has a person: no CPU clubs." : `${people.length} of ${rl.teams.length} clubs run by people; ${rl.teams.length - people.length} CPU club${rl.teams.length - people.length === 1 ? "" : "s"}.`}</p>}
          </div>
          <div className="row" style={{ gridColumn: "1/-1" }}>
            <button className="btn" onClick={() => setStep(0)}>Back</button>
            <button className="btn go big" disabled={peopleErr.some(Boolean) || !!issues.find((i) => i.path === "basics.name" && i.level === "error")} onClick={() => setStep(2)}>Next: review</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="card stack">
            <div className="px">The big switches</div>
            <div className="fields">
              {BIG_SWITCHES.map((p) => FIELDS.find((f) => f.path === p)).filter((f): f is (typeof FIELDS)[number] => !!f).map((f) => <FieldControl key={f.path} f={f} s={s} base={fromPreset(presetId, s.basics.name)} onChange={set} />)}
            </div>
          </div>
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
            const fs = FIELDS.filter((f) => f.path.startsWith(`${sec.key}.`) && f.path !== "basics.name" && (!f.shownIf || f.shownIf(s)));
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
