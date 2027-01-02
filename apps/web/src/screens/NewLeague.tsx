/**
 * New league in three steps (docs/LEAGUES.md): pick a format; say who's
 * playing (just you, friends on their own phones, or people taking turns on
 * this device) and name the league and your club; then review what the
 * settings mean, with every setting a tap away and problems fixed in one tap.
 * Friends online get the invite the moment the league exists (D-181).
 */
import { useEffect, useMemo, useState } from "react";
import { applyFix, change, changedFrom, consequences, FIELD_BY_PATH, FIELDS, type Fix, forNewLeague, fromPreset, GAME_MODES, lengthLine, PRESETS, SECTIONS, setPath, shown, suggestClubNames, validate, validateClubName, type Field, type LeagueSettings } from "@prime/league";
import { useGame } from "../App.js";
import { loadTeams } from "../data/load.js";
import { cantBuild, cpuBuildAsync, cpuDraftsLast, newLeague, poolShort } from "../game/league.js";
import { loadProfile, takeTemplate } from "../game/profile.js";
import { keepSaves } from "../game/store.js";
import { scriptIn } from "../game/version.js";
import { FieldControl } from "../ui/FieldControl.js";
import type { ParkChoice, Place } from "../game/model.js";
import { applyReal, findLeague, nextRealClub, realMode, realTargets, seatReal } from "../game/real.js";
import { createWorld, isCreatedWorld } from "../game/dynasty.js";
import { drawn } from "../ui/drawn.js";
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
const BIG_SWITCHES = ["rules.environment", "rules.environmentYear", "rules.dh", "draft.scouting", "draft.ratings", "season.games", "season.advance", "season.simsPerDay", "economy.cap"];

/**
 * The wizard's state outlives the screen: loading the player file swaps in the
 * loading screen (unmounting this one), and a person who leaves comes back to
 * where they were. It outlives the page too (D-202): a phone reloads a tab that
 * sat in the background. Cleared when a league is created.
 */
interface Memo { step: number; presetId: string; s: LeagueSettings; people: Person[]; who: Who; chose: boolean; /** Why the league couldn't be made, and the settings it was said of. */ short?: { s: LeagueSettings; why: string } | null }
const KEPT = "pl-wizard", VERSION = scriptIn(import.meta.url);
let MEMO: Memo | null = null;
function recall(): Memo | null {
  if (MEMO) return MEMO;
  try {
    // Only what this version of the game wrote: settings change shape between versions.
    const x = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { v: string | null; m: Memo } | null;
    return x && x.v === VERSION ? x.m : null;
  } catch { return null; }
}
function remember(m: Memo | null): void {
  MEMO = m;
  try { if (m) sessionStorage.setItem(KEPT, JSON.stringify({ v: VERSION, m })); else sessionStorage.removeItem(KEPT); } catch { /* storage may be off */ }
}

/** Who's playing (D-181): just you, friends on their own phones, or people passing this device. */
type Who = "solo" | "online" | "local";

export function NewLeague() {
  const g = useGame();
  // "New league like this one" hands its settings over; otherwise where you were, or Standard. The profile names the first manager.
  const [tpl] = useState(() => takeTemplate<LeagueSettings>());
  const [memo] = useState(() => (tpl ? null : recall()));
  const [step, setStep] = useState(memo?.step ?? 0);
  const [presetId, setPresetId] = useState(tpl?.presetId ?? memo?.presetId ?? "standard");
  const [s, setS] = useState<LeagueSettings>(() => tpl ? { ...forNewLeague(tpl.settings), basics: { ...tpl.settings.basics, name: tpl.name.slice(0, 60) } } : memo?.s ?? fromPreset("standard", LEAGUE_NAMES[Math.floor(Math.random() * LEAGUE_NAMES.length)]!));
  const mode = PRESETS.find((p) => p.id === presetId)?.mode ?? "league";
  const [me] = useState(() => loadProfile());
  const [people, setPeople] = useState<Person[]>(() => memo?.people ?? [{ manager: me?.name ?? "", color: me?.color, club: suggestClubNames(String(Date.now()), 1)[0]! }]);
  const [who, setWho] = useState<Who>(() => memo?.who ?? "solo");
  /** Friends first (D-194): signed in, a league you can play with friends starts out online. The person's own tap always wins. */
  const [chose, setChose] = useState(!!memo?.chose);
  const signedIn = g.online && !!g.account;
  /** The player pool came up short when it was counted (D-199): said here until the settings change. */
  const [short, setShort] = useState(memo?.short ?? null);
  useEffect(() => { if (!chose) setWho(signedIn && ["league", "dynasty"].includes(mode) ? "online" : "solo"); }, [chose, signedIn, presetId]);
  useEffect(() => remember({ step, presetId, s, people, who, chose, short }), [step, presetId, s, people, who, chose, short]);
  // Every step opens at its top.
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  const pickWho = (w: Who) => {
    setWho(w); setChose(true);
    // Only "pass this device" lists more than one person here; friends online pick their clubs themselves.
    if (w !== "local" && people.length > 1) setPeople((ps) => ps.slice(0, 1));
    if (w === "local" && people.length < 2 && people.length < maxPeople) addPerson();
  };
  const edit = (i: number, patch: Partial<Person>) => setPeople((ps) => ps.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const issues = useMemo(() => validate(s), [s]);
  const errors = issues.filter((i) => i.level === "error");
  const peopleErr = people.map((p, i) => validateClubName(p.club, people.filter((_, j) => j !== i).map((q) => q.club)));

  const pick = (id: string) => { setPresetId(id); setS(fromPreset(id, s.basics.name)); };
  const real = realMode(s);
  const kind = isCreatedWorld(s) ? "created" : real;
  // A real league needs the record book, not its players (D-211): load it, then size the league to its season (D-161). One that names a club already is.
  const [teams, setTeams] = useState(g.data?.teams ?? null), [lost, setLost] = useState(false);
  useEffect(() => {
    if (real === "off" || lost) return;
    let live = true;
    loadTeams().then((t) => { if (live) { setTeams(t); setS((cur) => (cur.real.team ? cur : applyReal(cur, t))); } }, () => { if (live) setLost(true); });
    return () => { live = false; };
  }, [real, s.real.team, lost]);
  /** The format as it came, sized to its real season: what a person's own changes are measured from. */
  const base = useMemo(() => {
    let b = fromPreset(presetId, s.basics.name);
    if (isCreatedWorld(s)) b = setPath(b, "dynasty.world", "created");
    if (real !== "off") b = teams ? applyReal({ ...b, real: s.real }, teams) : { ...b, real: s.real };
    return b;
  }, [presetId, s.basics.name, s.dynasty.world, real, s.real, teams]);
  const set = (path: string, v: unknown) => setS((cur) => change(cur, path, v, base));
  const fix = (x: Fix) => setS((cur) => applyFix(cur, x));
  const diff = new Set(changedFrom(s, base).map(([p]) => p));
  /** A section's settings, leaving out what means nothing in this league. */
  const fieldsOf = (key: string) => FIELDS.filter((f) => f.path.startsWith(`${key}.`) && f.path !== "basics.name" && shown(f, s));
  const changed = SECTIONS.flatMap((sec) => fieldsOf(sec.key)).filter((f) => diff.has(f.path)).length;
  const format = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0]!;
  const control = (f: Field) => <FieldControl key={f.path} f={f} s={s} base={base} issues={issues} onChange={set} onFix={fix} />;
  // A real league (D-171): one real club per person, the rest CPU clubs, or none.
  const rl = teams && real !== "off" && s.real ? findLeague(teams, s.real.year, s.real.lg) : undefined;
  const targets = rl ? realTargets(rl, real, s.real) : [];
  const maxPeople = rl ? rl.teams.length : Math.min(8, s.basics.teams);
  const newPerson = (): Person => ({ manager: "", club: suggestClubNames(String(Math.random()), 1, people.map((q) => q.club))[0]! });
  const addPerson = () => {
    if (rl && teams) {
      const next = nextRealClub(rl, real, targets);
      if (!next) return;
      setS(seatReal(setPath(s, "real.more", [...targets.slice(1).map((t) => t.id), next.id]), teams));
    }
    setPeople([...people, newPerson()]);
  };
  const removePerson = (i: number) => {
    if (rl && teams) {
      const ids = targets.map((t) => t.id).filter((_, j) => j !== i);
      setS(seatReal(setPath(setPath(s, "real.team", ids[0] ?? ""), "real.more", ids.slice(1)), teams));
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
    setS((cur) => seatReal(setPath(setPath(cur, "real.team", ids[0]!), "real.more", ids.slice(1)), teams));
  }, [rl, targets.length, people.length]);
  const pickReal = (i: number, id: string) => {
    if (!teams) return;
    const ids = targets.map((t) => t.id);
    ids[i] = id;
    setS(seatReal(setPath(setPath(s, "real.team", ids[0]!), "real.more", ids.slice(1)), teams));
  };

  async function create() {
    setMaking(true);
    try {
      const data = await g.ensureData();
      const settings = s;
      let save = newLeague({ settings, presetId, people: people.map((p, i) => ({ manager: p.manager.trim() || (i ? `Player ${i + 1}` : "Skipper"), club: p.club.trim(), home: p.home, park: p.park, color: p.color })), data });
      // A made-up league (D-166): every player is generated before anyone drafts.
      if (isCreatedWorld(settings)) {
        g.working("Making up a league of players: rookies to veterans");
        await drawn();
        save = createWorld(save, data);
      }
      const pool = await g.preparePool(save, data), why = poolShort(settings, pool) ?? cantBuild(save, pool, data.teams);
      if (why) {
        // The loading screen took this one's place, as a rule: the next one to open says it.
        const said = { s, why };
        remember({ step, presetId, s, people, who, chose, short: said });
        setShort(said); setMaking(false);
        g.working(null);
        await drawn();
        document.getElementById("pool-short")?.scrollIntoView({ block: "center" });
        return;
      }
      if (!cpuDraftsLast(settings)) save = await cpuBuildAsync(save, pool, data.teams, (k, n) => g.working(`The CPU clubs are building their rosters: ${k + 1} of ${n}`));
      // The board stays up until the next page is there: this screen would open again from its first step.
      g.working("Opening your league");
      remember(null);
      keepSaves();
      await g.commit(save);
      await g.open(save.id);
      // Friends online (D-181): the invite comes first, on top of the club builder: sign in if need be, the league goes online, then the link and the code.
      if (who === "online") {
        g.go(save.clubs.some((c) => c.human && !c.real) ? "studio" : "draft");
        g.working(null);
        await drawn();
        window.dispatchEvent(new CustomEvent("pl-invite", { detail: { auto: true } }));
      } else if (save.clubs.some((c) => c.human && !c.real)) {
        // A club of your own is built first (D-173): town, colors, logo, uniforms, park. Then the draft room.
        g.go("studio");
        g.toast(`${save.name} is ready. Build your club first: its town, colors, logo, uniforms and ballpark. Then pick your players.`);
      } else g.toast(`${save.name} is ready. ${cpuDraftsLast(settings) ? "The CPU clubs draft after everyone else, on Opening Day." : "The CPU clubs have built their rosters; take your time with yours."}`);
    } catch (e) {
      g.toast(`Couldn't create the league: ${e instanceof Error ? e.message : e}`);
      setMaking(false);
    } finally { g.working(null); }
  }

  return (
    <div className="wrap section">
      <h1>New league</h1>
      <div className="steps" aria-label="Steps">
        {["Pick a format", "Who's playing", "Review and create"].map((t, i) => <span key={t} aria-current={i === step ? "step" : undefined}>{i + 1}. {t}</span>)}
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
              <p className="help">The Sim League is the game we're polishing first. These work, but they're still being tuned and may change.</p>
              <div className="presets">
                {PRESETS.filter((p) => p.beta && !p.mode).map((p) => (
                  <button key={p.id} className="preset beta" aria-pressed={presetId === p.id} onClick={() => pick(p.id)}>
                    <span className="px">Beta · {lengthLine(fromPreset(p.id))}</span>
                    <h3>{p.name}</h3>
                    <span className="tagline">{p.tagline}</span>
                    <span className="muted small">{p.pitch}</span>
                  </button>
                ))}
              </div>
            </details>
          )}
          <div className="wizbar"><button className="btn go big" onClick={() => setStep(1)}>Next: who's playing</button></div>
        </>
      )}

      {step === 1 && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="card stack">
            <div>
              <label className="label" htmlFor="lname">League name</label>
              <input id="lname" type="text" value={s.basics.name} onChange={(e) => set("basics.name", e.target.value)} maxLength={40} />
              {issues.find((i) => i.path === "basics.name") && <div className="note err">{issues.find((i) => i.path === "basics.name")!.message}</div>}
            </div>
          </div>
          {real !== "off" && (
            <div className="card stack">
              {teams ? <RealPicker s={s} teams={teams} onChange={(next) => setS((next.real.year === s.real.year && next.real.lg === s.real.lg ? seatReal : applyReal)(next, teams))} />
                : lost ? <div className="row"><span>The real clubs didn't come through. Check your connection.</span><button className="btn" onClick={() => setLost(false)}>Try again</button></div>
                : <p className="muted">Opening the record book…</p>}
            </div>
          )}

          <h2 style={{ margin: "24px 0 0" }}>Who's playing?</h2>
          <div className="presets who" role="group" aria-label="Who's playing">
            <button className="preset main" aria-pressed={who === "online"} disabled={!g.online} onClick={() => pickWho("online")}>
              <span className="px">Best with friends</span>
              <h3>Me and friends, online</h3>
              <span className="tagline">Everyone on their own phone.</span>
              <span className="muted small">{g.online ? "As soon as the league exists you get a link and a 6-letter code to send. Friends tap it, sign in and pick a club." : "Online play isn't set up in this copy of the game."}</span>
            </button>
            <button className="preset" aria-pressed={who === "solo"} onClick={() => pickWho("solo")}>
              <span className="px">Solo</span>
              <h3>Just me</h3>
              <span className="tagline">You against CPU clubs.</span>
              <span className="muted small">Start right away. You can still invite friends any time before Opening Day.</span>
            </button>
            <button className="preset" aria-pressed={who === "local"} onClick={() => pickWho("local")}>
              <span className="px">Couch</span>
              <h3>Pass this device</h3>
              <span className="tagline">Two or more people, one screen.</span>
              <span className="muted small">Each person runs a club and takes their turn here.</span>
            </button>
          </div>

          {who === "online" && (
            <div className="board invite-plan" role="note">
              <div className="px">How friends get in</div>
              <ol>
                <li><b>Create the league</b> on the next step.{g.account ? <> You're signed in as <b>{g.account.name || g.account.email}</b>.</> : " You'll sign in with your email first (about ten seconds), so the league is yours."}</li>
                <li><b>Send the invite:</b> share the link, or read out the code. It opens by itself.</li>
                <li><b>Friends pick a club</b> and build it at their own pace. You start the season when everyone's ready; nobody has to finish at once.</li>
              </ol>
              <p className="small" style={{ margin: 0 }}>{real === "off" ? `With ${s.basics.teams} clubs, up to ${s.basics.teams - people.length} friends can join. Any club nobody takes is run by the CPU.` : "Each friend takes one of the real clubs. Any club nobody takes plays its real roster."}</p>
            </div>
          )}

          <div className="grid2">
            {real === "off" && <div className="card stack"><FieldControl f={FIELD_BY_PATH.get("basics.teams")!} s={s} issues={issues} onChange={set} onFix={fix} /></div>}
            <div className="card stack" style={{ gridColumn: real === "off" ? undefined : "1/-1" }}>
              <span className="label">{who === "local" ? (real === "manage" ? "Who runs which club" : "The people on this device") : real === "manage" ? "The club you run" : "Your club"}</span>
              {who === "local" && <p className="help" style={{ marginTop: 0 }}>{real === "manage" ? "Each person runs a real club with its real players; give every club a person for no CPU at all." : real === "join" ? "Each person builds a club in the draft room, and it takes the place of the real club picked for them." : "Each person runs a club and takes their turn here. Every other club is a CPU club."}</p>}
              {people.map((p, i) => (
                <div key={i} className="stack person" style={{ borderTop: i ? "1px dashed var(--rule)" : 0, paddingTop: i ? 10 : 0 }}>
                  <div className="row">
                    {i === 0 && me ? <div style={{ flex: "1 1 140px" }}><span className="label">Manager</span><b>{me.name}</b><div className="help" style={{ marginTop: 0 }}>You. Change your name on My leagues.</div></div>
                      : <div style={{ flex: "1 1 140px" }}><label className="label" htmlFor={`m${i}`}>Manager</label><input id={`m${i}`} type="text" value={p.manager} placeholder={i === 0 ? "Your name" : `Player ${i + 1}`} onChange={(e) => edit(i, { manager: e.target.value })} /></div>}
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
                    <div className="row">
                      <span className="muted small">Ideas:</span>
                      {suggestClubNames(`${i}:${p.club}`, 3, people.filter((_, j) => j !== i).map((q) => q.club).concat(p.club), p.home ? { town: townWord(p.home), elev: p.home.elev, temp: p.home.temp, humidity: p.home.humidity, windMph: p.home.windMph } : undefined).map((n) => <button key={n} className="chip" onClick={() => edit(i, { club: n, typed: false })}>{n}</button>)}
                    </div>
                  )}
                  {i > 0 && <div className="row"><button className="btn small warn" onClick={() => { removePerson(i); if (people.length <= 2) setWho("solo"); }}>Remove {p.manager.trim() || `Player ${i + 1}`}</button></div>}
                </div>
              ))}
              {who === "local" && people.length < maxPeople && <button className="btn go" onClick={addPerson}>Add another person</button>}
              {who !== "local" && people.length < maxPeople && <button className="btn small" onClick={() => pickWho("local")}>Someone else is here with me</button>}
              {real !== "off" && rl && <p className="help" style={{ margin: "12px 0 0" }}>{people.length >= rl.teams.length ? "Every club has a person: no CPU clubs." : `${people.length} of ${rl.teams.length} clubs run by people here; ${rl.teams.length - people.length} ${who === "online" ? "open to friends, or" : ""} CPU.`}</p>}
            </div>
          </div>
          {real !== "manage" && <p className="help" style={{ margin: "16px 0 0" }}>After the league is made: {who === "online" ? "send the invite, then " : ""}build your club (town, colors, logo, uniforms and ballpark), then pick your players in the draft room.</p>}
          <div className="wizbar">
            <button className="btn" onClick={() => setStep(0)}>Back</button>
            <button className="btn go big" disabled={peopleErr.some(Boolean) || !!issues.find((i) => i.path === "basics.name" && i.level === "error")} onClick={() => setStep(2)}>Next: review</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="stack" style={{ marginTop: 8 }}>
          <p className="muted" style={{ margin: 0 }}>{errors.length ? "Nearly there: this league needs a fix first." : <>Good to go as it is: {format.name}, {s.basics.teams} clubs, {s.season.games ? `${s.season.games} games` : "straight to a series"}{real === "manage" ? "" : `, a $${s.economy.cap}M cap`}{s.season.games > 0 && s.season.advance === "scheduled" ? `, ${s.season.simsPerDay} game day${s.season.simsPerDay === 1 ? "" : "s"} played every day` : ""}. Create it now, or change anything below first.</>}</p>
          {issues.filter((i) => i.level !== "info").map((i) => (
            <div key={i.path + i.message} className={`note ${i.level === "error" ? "err" : "warn"}`}>
              <b>{i.level === "error" ? "Fix: " : "Heads up: "}</b>{i.message}{" "}
              {i.fix && <button className="btn small" onClick={() => fix(i.fix!)}>{i.fix.label}</button>}
            </div>
          ))}
          {short?.s === s && <div className="note err" role="alert" id="pool-short">{short.why}</div>}
          <div className="card stack">
            <div className="px">The big switches</div>
            <div className="fields">{BIG_SWITCHES.map((p) => FIELD_BY_PATH.get(p)!).filter((f) => shown(f, s)).map(control)}</div>
          </div>
          <div className="board">
            <div className="px">{format.name} · what this league is</div>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
              {consequences(s).map((c) => <li key={c} style={{ marginBottom: 4 }}>{c}</li>)}
            </ul>
          </div>

          <h2 style={{ marginTop: 18 }}>Every setting</h2>
          <p className="muted">{changed ? `${changed} changed from the usual ${format.name}.` : `The usual ${format.name}, nothing changed.`} Tap a section to open it.{real !== "off" ? ` The clubs${real === "manage" ? ", their players and their parks" : ""} are the real ones, so there's nothing to set for them.` : ""}</p>
          {SECTIONS.map((sec) => {
            const fs = fieldsOf(sec.key);
            if (!fs.length) return null;
            const more = fs.filter((f) => f.more), n = fs.filter((f) => diff.has(f.path)).length, wrong = errors.filter((i) => i.path.startsWith(`${sec.key}.`)).length;
            const isOpen = open === sec.key;
            return (
              <div key={sec.key} className="card flat" style={{ padding: 0 }}>
                <button className="btn sec" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : sec.key)}>
                  <span><b>{sec.title}</b><small className="muted">{sec.blurb}</small></span>
                  <span className="px">{wrong ? <span className="bad">{wrong} to fix</span> : n ? `${n} changed` : ""} {isOpen ? "▴" : "▾"}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: "0 16px 16px" }}>
                    <div className="fields">{fs.filter((f) => !f.more).map(control)}</div>
                    {more.length > 0 && <details className="more"><summary>More options ({more.length})</summary><div className="fields">{more.map(control)}</div></details>}
                  </div>
                )}
              </div>
            );
          })}
          <div className="wizbar">
            {errors.length > 0 && <span className="muted">{errors.length} thing{errors.length > 1 ? "s" : ""} to fix first.</span>}
            <button className="btn" onClick={() => setStep(1)}>Back</button>
            <button className="btn go big" disabled={!!errors.length || making} onClick={create}>{making ? "Building the league…" : who === "online" ? "Create league and invite friends" : "Create league"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
