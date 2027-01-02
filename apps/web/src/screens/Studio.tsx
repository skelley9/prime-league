/**
 * The club builder (D-150, D-173): one place to make a club, apart from
 * picking players, in the order a club is made. Eight steps: the home town
 * (real, or one you build), the name and its story, the club colors, the logo,
 * the uniforms (home, road and an alternate), the ballpark (the full park
 * builder, in the town's air), the voice on the radio, and the finished club card. A live look at the
 * club stays on screen while its colors, logo and uniforms change. Nothing
 * here changes a game except the park and the air of the town it stands in,
 * which lock at Opening Day; the rest can change any time. Everything saves as
 * it's made (D-202).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { nicknameOf, suggestClubNames, validateClubName } from "@prime/league";
import type { Card } from "@prime/draft";
import { fieldSvg, NEUTRAL } from "@prime/parks";
import { useGame } from "../App.js";
import { homeClub, runs } from "../online/merge.js";
import { abbr as makeAbbr, uid, updateClub } from "../game/league.js";
import { PENNANTS, type ClubIdentity, type ClubLogo, type ClubSave, type MyPark, type Place, type Uniform } from "../game/model.js";
import { changes, clubEdit, rebase, type ClubEdit } from "../game/clubedit.js";
import { KITS, PALETTES, PERSONAS, personaOf, SCENES, sceneOf, UNI_COLORS, uniformOf } from "../game/identity.js";
import { marketWord } from "../game/gate.js";
import { DEFAULT_ORIENT, moveTown, parkForPlace, placeLabel, weatherLine } from "../game/place.js";
import { townOpen } from "../game/homes.js";
import { buildsPark, choosesPark, parkName, parkSpecOf } from "../game/parks.js";
import { HomeFields } from "../ui/HomeFields.js";
import { PlacePicker } from "../ui/PlacePicker.js";
import { ColorPick, defaultLogo, LogoMaker, LogoMark } from "../ui/Logo.js";
import { UniformArt } from "../ui/Uniform.js";
import { ParkEditor } from "../ui/ParkEditor.js";
import { Press } from "../ui/Press.js";
import { RadioBooth } from "../ui/Radio.js";
import { voiceOf } from "../game/booth.js";
import { useKeep, useSteps } from "../ui/keep.js";
import { Pennant, Seg } from "../ui/kit.js";

const STEPS = ["Home town", "Name and story", "Colors", "Logo", "Uniforms", "Ballpark", "Radio", "Club card"] as const;
/** Steps that show the club's look beside the controls. */
const LOOK_STEPS = new Set([2, 3, 4]);
/** The step it opens at: the first, unless a link from another page points at one. */
let startAt = 0;
export function studioAt(step: (typeof STEPS)[number]) { startAt = STEPS.indexOf(step); }

export function Studio() {
  const g = useGame();
  const save = g.league!;
  const mine = save.clubs.map((c, i) => ({ c, i })).filter((x) => runs(save, x.c, g.account?.id) && !x.c.real);
  const [idx, setIdx] = useState(() => { const h = homeClub(save, g.account?.id); return mine.some((x) => x.i === h) ? h : mine[0]?.i ?? -1; });
  const club = save.clubs[idx];
  if (!club) return <div className="wrap"><h1 style={{ paddingTop: 16 }}>Club builder</h1><p className="note">You don't run a club of your own in this league{save.clubs.some((c) => c.real && runs(save, c, g.account?.id)) ? ": a real club keeps its real name, colors and park" : ""}.</p></div>;
  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div>
          <h1>Club builder</h1>
          <p className="muted" style={{ margin: 0 }}>Make the club, start to finish: its town, name, colors, logo, uniforms, ballpark and radio. Everything saves as you go.{save.phase === "build" ? " Players are picked in the draft room." : ""}</p>
        </div>
        {mine.length > 1 && (
          <select aria-label="Club" value={idx} onChange={(e) => setIdx(Number(e.target.value))} style={{ width: "auto", maxWidth: 260 }}>
            {mine.map(({ c, i }) => <option key={c.id} value={i}>{c.name}</option>)}
          </select>
        )}
      </div>
      <StudioFor key={club.id} idx={idx} club={club} />
    </div>
  );
}

/** The club's look: logo and uniforms, as large as the space allows. */
function ClubLook({ d, uni, homeWord, roadWord, strip }: { d: ClubEdit; uni: Uniform; homeWord: string; roadWord: string; strip?: boolean }) {
  const s = strip ? 64 : 104;
  return (
    <div className={strip ? "look-strip" : "look-full"} aria-label="How the club looks">
      <figure>{d.logo ? <LogoMark logo={d.logo} size={strip ? 56 : 96} title={`${d.name} logo`} /> : <Pennant color={d.color} abbr={d.abbr} />}{!strip && <figcaption>Logo</figcaption>}</figure>
      <figure><UniformArt u={uni} word={homeWord} cap={d.abbr} logo={d.logo} size={s} title={`${d.name} home uniform`} /><figcaption>Home</figcaption></figure>
      <figure><UniformArt u={uni} word={roadWord} cap={d.abbr} logo={d.logo} road size={s} title={`${d.name} road uniform`} /><figcaption>Road</figcaption></figure>
      {uni.alt && <figure><UniformArt u={uni} word={homeWord} cap={d.abbr} logo={d.logo} alt size={s} title={`${d.name} alternate uniform`} /><figcaption>Alt</figcaption></figure>}
    </div>
  );
}

function StudioFor({ idx, club }: { idx: number; club: ClubSave }) {
  const g = useGame();
  const save = g.league!, data = g.data!;
  const build = save.phase === "build", movable = townOpen(save, club);
  const customParks = buildsPark(save.settings);
  const { now: d, change: setD, undo, reset } = useSteps<ClubEdit>(() => clubEdit(club));
  const [step, setStep] = useState(startAt);
  useEffect(() => { startAt = 0; }, []);
  // Every step starts at its top, and its number is in view where the row of them is wider than the screen.
  const strip = useRef<HTMLOListElement>(null), came = useRef(step);
  useEffect(() => {
    const ol = strip.current, li = ol?.children[step] as HTMLElement | undefined;
    if (!ol || !li) return;
    ol.scrollLeft += li.getBoundingClientRect().left - ol.getBoundingClientRect().left - (ol.clientWidth - li.clientWidth) / 2;
    if (came.current !== step) { came.current = step; ol.scrollIntoView({ block: "nearest" }); }
  }, [step]);
  const [town, setTown] = useState<null | "real" | "own">(null);
  const [more, setMore] = useState(0);
  const [orient, setOrient] = useState(DEFAULT_ORIENT);
  const [parkMode, setParkMode] = useState<"own" | "other">(club.park.kind === "custom" ? "own" : "other");
  const others = save.clubs.filter((c) => c.id !== club.id).map((c) => c.name);
  const err = validateClubName(d.name, others);
  // The club changed somewhere else, on another device of its manager's: take that, and keep what's being changed here.
  const read = useRef(clubEdit(club));
  useEffect(() => {
    const now = clubEdit(club), was = read.current;
    read.current = now;
    const news = changes(now, was), here = changes(d, now);
    if (Object.keys(news).some((k) => k in here)) reset((x) => rebase(x, was, now));
  }, [club]); // eslint-disable-line react-hooks/exhaustive-deps
  const what = changes(d, clubEdit(club));
  // A name that can't be used waits here; the rest of the club is saved without it.
  if (err) { delete what.name; delete what.abbr; }
  const dirty = Object.keys(what).length > 0;
  const id: ClubIdentity = d.identity ?? {};
  const setId = (patch: Partial<ClubIdentity>) => setD((x) => ({ ...x, identity: { ...x.identity, ...patch } }));
  const view: ClubSave = useMemo(() => ({ ...club, ...d }), [club, d]);
  const roster = useMemo(() => [...new Set(Object.values(club.slots))].map((x) => g.pool?.byId.get(x)).filter((c): c is Card => !!c), [club.slots, g.pool]);
  const uni = uniformOf(view);
  const setUni = (patch: Partial<Uniform>) => setId({ uniform: { ...uni, ...patch } });
  const [pbg, pfg] = PENNANTS[d.color % PENNANTS.length]!;
  const colors: [string, string, string] = id.colors ?? [d.logo?.bg ?? pbg, d.logo?.fg ?? pfg, d.logo?.accent ?? "#F2B53A"];
  const nick = id.nickname?.trim() || nicknameOf(d.name);
  const homeWord = uni.word === "abbr" ? d.abbr : uni.word === "town" && d.home ? d.home.name : nicknameOf(d.name);
  const roadWord = d.home ? d.home.name : nicknameOf(d.name);
  const parkSpec = useMemo(() => parkSpecOf(d.park, data.parks), [d.park, data.parks]);
  const parkSvg = useMemo(() => fieldSvg(parkSpec, { width: 560, labels: false, aspect: 0.8 }), [parkSpec]);
  const names = useMemo(() => suggestClubNames(`${club.id}:${more}`, 6, others.concat(d.name), d.home ? { town: d.home.name.replace(/^ZIP /, ""), elev: d.home.elev, temp: d.home.temp, humidity: d.home.humidity, windMph: d.home.windMph } : undefined),
    [club.id, more, others.join("|"), d.name, d.home]); // eslint-disable-line react-hooks/exhaustive-deps
  // A built park keeps the way it faces in the library; read it once.
  const made = useRef(0);
  const libId = d.park.kind === "custom" ? d.park.libId : undefined;
  useEffect(() => {
    if (!libId) return;
    let alive = true;
    g.store.parks().then((l) => { const p = l.find((x) => x.id === libId); if (alive && p) { setOrient(p.orient); made.current = p.created; } });
    return () => { alive = false; };
  }, [libId, g.store]);

  /** New club colors flow into the logo and the uniform's color roles; the jersey bases stay. */
  function paint(c: [string, string, string]) {
    setD((x) => {
      const u = uniformOf({ ...x, identity: { ...x.identity, colors: c } });
      const logo: ClubLogo | undefined = x.logo ? { ...x.logo, bg: c[0], fg: c[1], accent: c[2] } : undefined;
      return { ...x, logo, identity: { ...x.identity, colors: c, uniform: { ...u, letters: c[0], trim: c[1], cap: c[0], brim: c[0], ...(u.alt ? { alt: c[0] } : {}) } } };
    });
  }

  /** Save what changed since the last time, if anything did. */
  function keep() {
    if (!dirty) return;
    // A park built here goes into the person's park library too, to use in any league.
    if (build && what.park?.kind === "custom" && what.park.libId) {
      made.current ||= Date.now();
      void g.store.savePark({ id: what.park.libId, name: what.park.name, spec: what.park.spec, place: d.home, orient, created: made.current, updated: Date.now() });
    }
    void g.amend(save.id, (now) => {
      const i = now.clubs.findIndex((c) => c.id === club.id), { home, park: _park, ...look } = what;
      if (i < 0 || !runs(now, now.clubs[i]!, g.account?.id)) return null;
      return updateClub(now, i, now.phase === "build" ? what : { ...look, ...("home" in what && townOpen(now, now.clubs[i]!) ? { home } : {}) });
    });
  }
  useKeep(d, dirty, keep);
  // Leaving with a name that can't be used: say it wasn't.
  const refused = useRef("");
  useEffect(() => { refused.current = err ? `They're still the ${club.name}. ${err}` : ""; });
  useEffect(() => () => { if (refused.current) g.toast(refused.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const goTo = (i: number) => { keep(); setStep(i); };
  // Once the season is on, the park keeps the air its games are being played in (D-204).
  const moveTo = (h: Place) => setD((x) => (build ? { ...x, home: h, park: moveTown(x.home, x.park, h) } : { ...x, home: { ...h, late: "picked" } }));
  // The park being built, as the park editor holds it.
  const editing: MyPark | null = d.park.kind === "custom" ? { id: d.park.libId ?? "new", name: d.park.name, spec: d.park.spec, place: d.home, orient, created: 0, updated: 0 } : null;
  function startPark() {
    const p = d.home ? parkForPlace(d.home) : null;
    const name = d.home ? p!.name : `${nicknameOf(d.name)} Park`;
    const spec = p ? p.spec : structuredClone(NEUTRAL);
    setD((x) => ({ ...x, park: { kind: "custom", name, spec: { ...spec, name }, libId: uid() } }));
    setParkMode("own");
  }

  const look = LOOK_STEPS.has(step);
  return (
    <>
      <ol className="studio-steps" ref={strip} aria-label="Club builder steps">
        {STEPS.map((s, i) => (
          <li key={s}><button aria-current={step === i ? "step" : undefined} onClick={() => goTo(i)}><span className="n">{i + 1}</span>{s}</button></li>
        ))}
      </ol>

      <div className={look ? "builder with-look" : "builder"}>
        {look && <aside className="builder-look"><ClubLook d={d} uni={uni} homeWord={homeWord} roadWord={roadWord} strip /><ClubLook d={d} uni={uni} homeWord={homeWord} roadWord={roadWord} /></aside>}
        <div className="builder-main">

      {step === 0 && (
        <section className="studio-pane">
          <h2>Where do they play?</h2>
          <p className="help">Any real U.S. city, town or ZIP code, with its real elevation and ballpark weather, or a town you make up from scratch. The town sets the air in the park you build there (thin mountain air carries fly balls), the size of your crowds, the names suggested next, and what you see past the outfield.</p>
          {d.home ? (
            <div className="board towncard">
              <div className="px">{d.home.kind === "custom" ? "Your own town" : "A real town"} · {SCENES.find((x) => x.id === sceneOf(d.home))!.label}</div>
              <h3>{placeLabel(d.home)}</h3>
              {d.home.nick && <div className="tnick">"{d.home.nick}"</div>}
              <p style={{ margin: "6px 0 0" }}>{weatherLine(d.home)}</p>
              <p className="small" style={{ margin: "4px 0 0", color: "#cfc8b2" }}>
                {marketWord(d.home.pop)}{d.home.pop ? `, ${d.home.pop.toLocaleString("en-US")} people` : ""}
                {d.home.trade ? ` · known for ${d.home.trade.toLowerCase()}` : ""}
                {d.home.founded && d.home.founded >= 1600 ? ` · founded ${d.home.founded}` : ""}
              </p>
            </div>
          ) : <p className="note">No town yet. Clubs without one play in neutral air and draw an average crowd.</p>}
          {!build && movable && <p className="note">{d.home?.late === "dealt" ? `Nobody had picked a town by Opening Day, so the league found the ${nick} this one. Keep it, or pick your own.` : d.home ? "You picked this one with the season on, so you can still change your mind." : "You can still pick one this season."} The map, your neighbors and your crowds follow right away; your park and your division stay as they are this season.</p>}
          {movable ? (
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn go" onClick={() => setTown("real")}>Find a real town</button>
              <button className="btn" onClick={() => setTown("own")}>{d.home?.kind === "custom" ? "Edit or build a town" : "Build your own town"}</button>
              {build && d.home && <button className="btn small" onClick={() => setD((x) => ({ ...x, home: undefined }))}>No town</button>}
            </div>
          ) : <p className="note">The town is set for this season: its air is in your park's games. Change it before next season's opener.</p>}
          <p className="help">Building your own: drop a pin on the map, pick a climate (desert heat, mountain air, foggy coast...), what the town looks like around the park, its nickname, what it's known for and when it was founded. Your towns are kept for any league.</p>
          {town && <PlacePicker value={d.home} start={town} onPick={moveTo} onClose={() => setTown(null)} />}
        </section>
      )}

      {step === 1 && (
        <section className="studio-pane grid2" style={{ alignItems: "start" }}>
          <div className="stack">
            <h2>Who are they?</h2>
            <div>
              <label className="label" htmlFor="st-n">Club name</label>
              <input id="st-n" type="text" value={d.name} maxLength={32} onChange={(e) => { const v = e.target.value; setD((x) => ({ ...x, name: v, abbr: makeAbbr(v) })); }} />
              {err && <div className="note err">{err}</div>}
              <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {names.map((n) => <button key={n} className="chip" onClick={() => setD((x) => ({ ...x, name: n, abbr: makeAbbr(n) }))}>{n}</button>)}
                <button className="chip" onClick={() => setMore((m) => m + 1)}>More ideas</button>
              </div>
              <p className="help">{d.home ? `Ideas that fit ${d.home.name}'s weather and elevation.` : "Pick a town first for names that fit it."} Real big-league names are refused.</p>
            </div>
            <div className="row">
              <div style={{ flex: "0 1 110px" }}><label className="label" htmlFor="st-a">Scoreboard</label><input id="st-a" type="text" value={d.abbr} maxLength={4} onChange={(e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); setD((x) => ({ ...x, abbr: v })); }} /></div>
              <div style={{ flex: "1 1 160px" }}><label className="label" htmlFor="st-k">The papers call them</label><input id="st-k" type="text" value={id.nickname ?? ""} maxLength={24} placeholder={`the ${nicknameOf(d.name)}`} onChange={(e) => setId({ nickname: e.target.value || undefined })} /></div>
              <div style={{ flex: "0 1 100px" }}><label className="label" htmlFor="st-f">Founded</label><input id="st-f" type="number" inputMode="numeric" min={1} max={2100} value={id.founded ?? ""} placeholder="1901" onChange={(e) => { const v = Number(e.target.value); setId({ founded: e.target.value && v >= 1 && v <= 2100 ? Math.round(v) : undefined }); }} /></div>
            </div>
            <div><label className="label" htmlFor="st-m">Motto</label><input id="st-m" type="text" value={id.motto ?? ""} maxLength={60} placeholder="Wait till next year" onChange={(e) => setId({ motto: e.target.value || undefined })} /></div>
            <Press save={save} club={view} preview />
          </div>
          <div className="stack">
            <span className="label" id="st-p">Persona</span>
            <p className="help" style={{ margin: 0 }}>How the papers and the fans see the club. It changes headlines and how loyal the crowd stays through a losing streak. It never changes a game, a price or the cap.</p>
            <div className="personas" role="radiogroup" aria-labelledby="st-p">
              <button role="radio" aria-checked={!id.persona} className="persona" onClick={() => setId({ persona: undefined })}><b>No persona</b><small>Just a ball club. The papers play it straight.</small></button>
              {PERSONAS.map((p) => (
                <button key={p.id} role="radio" aria-checked={id.persona === p.id} className="persona" onClick={() => setId({ persona: p.id })}><b>{p.label}</b><small>{p.blurb}</small></button>
              ))}
            </div>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="studio-pane stack">
          <h2>Club colors</h2>
          <p className="help" style={{ margin: 0 }}>Three colors: the main one, a second and an accent. They paint the logo, the uniforms' letters, trim and caps, and are offered for the seats in your park. Pick a set, then change any of the three.</p>
          <div className="palettes" role="radiogroup" aria-label="Color sets">
            {PALETTES.map((p) => {
              const on = p.colors.every((c, i) => c.toLowerCase() === colors[i]!.toLowerCase());
              return (
                <button key={p.label} type="button" role="radio" aria-checked={on} className="palette" onClick={() => paint(p.colors)}>
                  <span className="bars" aria-hidden>{p.colors.map((c) => <i key={c} style={{ background: c }} />)}</span>
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
          <ColorPick label="Main" value={colors[0]} onChange={(c) => paint([c, colors[1], colors[2]])} />
          <ColorPick label="Second" value={colors[1]} onChange={(c) => paint([colors[0], c, colors[2]])} />
          <ColorPick label="Accent" value={colors[2]} onChange={(c) => paint([colors[0], colors[1], c])} />
          <div>
            <span className="label">Pennant on the standings (when there's no logo)</span>
            <div className="row" style={{ flexWrap: "wrap" }}>{PENNANTS.map((_, i) => <button key={i} className="chip" aria-pressed={d.color === i} aria-label={`Pennant color ${i + 1}`} onClick={() => setD((x) => ({ ...x, color: i }))}><Pennant color={i} abbr={d.abbr} /></button>)}</div>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="studio-pane stack">
          <h2>Logo</h2>
          {d.logo ? (
            <>
              <LogoMaker key={JSON.stringify(colors)} value={d.logo} abbr={d.abbr} words={(id.nickname?.trim() || nicknameOf(d.name)).toUpperCase()} year={id.founded} colors={colors} onChange={(l) => setD((x) => ({ ...x, logo: l }))} />
              <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setD((x) => ({ ...x, logo: undefined }))}>No logo: use the pennant</button>
            </>
          ) : (
            <div className="card flat stack">
              <p style={{ margin: 0 }}>The club flies its pennant until it has a logo. Design one: a badge, a roundel, a crest, a script wordmark or crossed bats, in the club colors. It goes on the standings, the scoreboard, the caps and the sleeve.</p>
              <button className="btn go" style={{ alignSelf: "flex-start" }} onClick={() => setD((x) => ({ ...x, logo: defaultLogo(x.abbr, x.color, colors) }))}>Design a logo</button>
            </div>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="studio-pane stack">
          <h2>Uniforms</h2>
          <div>
            <span className="label">Start from a look</span>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{KITS.map((k) => <button key={k.id} className="chip" onClick={() => setUni(k.make(colors[0], colors[1], colors[2]))}>{k.label}</button>)}</div>
            <p className="help" style={{ margin: "4px 0 0" }}>Each look uses the club colors. Then change anything below.</p>
          </div>
          <details className="card flat uni-sec" open>
            <summary>Jerseys</summary>
            <ColorPick small colors={UNI_COLORS} label="Home jersey" value={uni.home} onChange={(c) => setUni({ home: c })} />
            <ColorPick small colors={UNI_COLORS} label="Road jersey" value={uni.road} onChange={(c) => setUni({ road: c })} />
            <label className="check"><input type="checkbox" checked={!!uni.alt} onChange={(e) => setUni({ alt: e.target.checked ? colors[0] : undefined })} />An alternate jersey</label>
            {uni.alt && <ColorPick small colors={UNI_COLORS} label="Alternate jersey" value={uni.alt} onChange={(c) => setUni({ alt: c })} />}
            <div><span className="label">Pattern</span><Seg label="Pattern" value={uni.pattern} onChange={(v) => setUni({ pattern: v })} options={[{ value: "plain", label: "Plain" }, { value: "piping", label: "Piping" }, { value: "pinstripes", label: "Pinstripes" }, { value: "vest", label: "Vest" }, { value: "sash", label: "Sash" }, { value: "yoke", label: "Yoke" }, { value: "chest", label: "Chest stripes" }]} /></div>
            <div><span className="label">Sleeves</span><Seg label="Sleeves" value={uni.sleeves} onChange={(v) => setUni({ sleeves: v })} options={[{ value: "short", label: "Short" }, { value: "striped", label: "Striped" }, { value: "long", label: "Long" }]} /></div>
            <label className="check"><input type="checkbox" checked={!!uni.patch} disabled={!d.logo} onChange={(e) => setUni({ patch: e.target.checked || undefined })} />The logo as a sleeve patch{!d.logo ? " (design a logo first)" : ""}</label>
          </details>
          <details className="card flat uni-sec" open>
            <summary>Lettering</summary>
            <div><span className="label">Across the chest at home</span><Seg label="Across the chest" value={uni.word} onChange={(v) => setUni({ word: v })} options={[{ value: "name", label: nicknameOf(d.name) }, { value: "abbr", label: d.abbr || "Letters" }, ...(d.home ? [{ value: "town" as const, label: d.home.name }] : [])]} /></div>
            <div><span className="label">Lettering style</span><Seg label="Lettering" value={uni.font} onChange={(v) => setUni({ font: v })} options={[{ value: "script", label: "Script" }, { value: "block", label: "Block" }, { value: "arched", label: "Arched" }, { value: "pixel", label: "Pixel" }]} /></div>
            <ColorPick small colors={UNI_COLORS} label="Letters" value={uni.letters} onChange={(c) => setUni({ letters: c })} />
            <ColorPick small colors={UNI_COLORS} label="Trim, outline and piping" value={uni.trim} onChange={(c) => setUni({ trim: c })} />
            <div className="row">
              <label className="check"><input type="checkbox" checked={uni.number !== undefined} onChange={(e) => setUni({ number: e.target.checked ? 23 : undefined })} />A number on the front</label>
              {uni.number !== undefined && <input aria-label="Number" type="number" inputMode="numeric" min={0} max={99} value={uni.number} onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== "" && v >= 0 && v <= 99) setUni({ number: Math.round(v) }); }} style={{ maxWidth: 90 }} />}
            </div>
          </details>
          <details className="card flat uni-sec" open>
            <summary>Cap</summary>
            <ColorPick small colors={UNI_COLORS} label="Cap" value={uni.cap} onChange={(c) => setUni({ cap: c })} />
            <ColorPick small colors={UNI_COLORS} label="Brim" value={uni.brim} onChange={(c) => setUni({ brim: c })} />
            <div><span className="label">On the cap</span><Seg label="On the cap" value={uni.capMark === "logo" && d.logo ? "logo" : "letters"} onChange={(v) => setUni({ capMark: v })} options={[{ value: "letters", label: "Letters" }, ...(d.logo ? [{ value: "logo" as const, label: "The logo" }] : [])]} /></div>
          </details>
          <details className="card flat uni-sec">
            <summary>Pants, belt and socks</summary>
            <label className="check"><input type="checkbox" checked={!!uni.pantStripe} onChange={(e) => setUni({ pantStripe: e.target.checked || undefined })} />A stripe down the pants</label>
            <ColorPick small colors={UNI_COLORS} label="Belt" value={uni.belt ?? "#1B1D1A"} onChange={(c) => setUni({ belt: c })} />
            <div><span className="label">Socks</span><Seg label="Socks" value={uni.socks} onChange={(v) => setUni({ socks: v })} options={[{ value: "stirrups", label: "Stirrups" }, { value: "high", label: "High" }, { value: "low", label: "Low" }]} /></div>
          </details>
          <p className="help">Original designs only: no real team's logos or uniforms.</p>
        </section>
      )}

      {step === 5 && (
        <section className="studio-pane stack">
          <h2>The ballpark</h2>
          {!build || !choosesPark(save.settings) ? (
            <div className="grid2" style={{ alignItems: "start" }}>
              <p className="note">{save.settings.parks.home === "neutral" ? "Every park is neutral in this league: the same for everyone, so there's none to pick."
                : save.settings.parks.home === "random" ? `${parkName(d.park)} is home. This league deals every club its park, so build a roster that suits it.`
                : `${parkName(d.park)} is home for this season. Parks change before the next opener.`}</p>
              <div className="fieldview" dangerouslySetInnerHTML={{ __html: parkSvg }} role="img" aria-label={`Drawing of ${parkName(d.park)} from above`} />
            </div>
          ) : (
            <>
              {customParks && <Seg label="Ballpark" value={parkMode} onChange={(v) => { if (v === "own" && d.park.kind !== "custom") startPark(); else setParkMode(v); }} options={[{ value: "own", label: "Build our own park" }, { value: "other", label: "A real park, or neutral" }]} />}
              {(parkMode === "other" || !customParks) && (
                <div className="grid2" style={{ alignItems: "start" }}>
                  <div className="stack">
                    <HomeFields id="st" only="park" home={d.home} park={d.park} onHome={(h) => setD((x) => ({ ...x, home: h }))} onPark={(p) => setD((x) => ({ ...x, park: p }))} customParks={customParks} />
                    {!customParks && <p className="help">This league doesn't allow built parks: pick a real one, or neutral.</p>}
                  </div>
                  <div className="stack">
                    <div className="fieldview" dangerouslySetInnerHTML={{ __html: parkSvg }} role="img" aria-label={`Drawing of ${parkName(d.park)} from above`} />
                    <p className="small muted" style={{ textAlign: "center", margin: 0 }}>{parkName(d.park)}{d.home ? ` · ${placeLabel(d.home)}` : ""}</p>
                  </div>
                </div>
              )}
              {parkMode === "own" && customParks && editing && (
                <>
                  <div className="row">
                    <div style={{ flex: "1 1 220px" }}><label className="label" htmlFor="st-pk">Park name</label><input id="st-pk" type="text" maxLength={40} value={editing.name} onChange={(e) => { const name = e.target.value; setD((x) => (x.park.kind === "custom" ? { ...x, park: { ...x.park, name, spec: { ...x.park.spec, name } } } : x)); }} /></div>
                  </div>
                  <p className="help" style={{ margin: 0 }}>Every tool of the park builder, here: fences and walls, wall shapes, air and weather, wind, the field, and the look. It stands in {d.home ? placeLabel(d.home) : "your town"}{d.home ? "'s air" : ""}; moving it moves the club. The park goes in your park library too, for any league.</p>
                  <ParkEditor park={editing} limit={save.settings.parks.customParkLimit} colors={colors}
                    onChange={(p) => { setOrient(p.orient); setD((x) => ({ ...x, home: p.place ?? x.home, park: { kind: "custom", name: p.name, spec: p.spec, libId: (x.park.kind === "custom" && x.park.libId) || uid() } })); }} />
                </>
              )}
            </>
          )}
        </section>
      )}

      {step === 6 && <RadioBooth save={save} club={view} spec={parkSpec} roster={roster} cards={data.season} onChange={(radio) => setId({ radio })} />}

      {step === 7 && (
        <section className="studio-pane">
          <div className="clubcard">
            <div className="cc-top">
              {d.logo ? <LogoMark logo={d.logo} size={88} title={`${d.name} logo`} /> : <Pennant color={d.color} abbr={d.abbr} />}
              <div>
                <div className="px">{id.founded ? `Est. ${id.founded}` : "A new club"}{personaOf(id.persona) ? ` · ${personaOf(id.persona)!.label}` : ""}</div>
                <h2>{d.name}</h2>
                <div className="muted">{d.home ? placeLabel(d.home) : "No home town"}{d.home?.nick ? ` · "${d.home.nick}"` : ""}</div>
              </div>
            </div>
            <div className="cc-colors" aria-label="Club colors">{colors.map((c) => <i key={c} style={{ background: c }} />)}</div>
            <ClubLook d={d} uni={uni} homeWord={homeWord} roadWord={roadWord} />
            <div className="cc-body">
              <div className="fieldview cc-park" dangerouslySetInnerHTML={{ __html: parkSvg }} role="img" aria-label={`Drawing of ${parkName(d.park)} from above`} />
              <dl className="lineitems">
                <div><dt>Known as</dt><dd>the {nick}</dd></div>
                <div><dt>Scoreboard</dt><dd>{d.abbr}</dd></div>
                <div><dt>Ballpark</dt><dd>{parkName(d.park)}</dd></div>
                {d.home && <div><dt>Market</dt><dd>{marketWord(d.home.pop)}</dd></div>}
                {id.motto && <div><dt>Motto</dt><dd>"{id.motto}"</dd></div>}
                <div><dt>On the radio</dt><dd>{voiceOf(save, view, data.season).name}</dd></div>
                <div><dt>Manager</dt><dd>{club.manager}</dd></div>
              </dl>
            </div>
            <Press save={save} club={view} preview />
          </div>
        </section>
      )}
        </div>
      </div>

      <div className="studio-bar">
        <button className="btn" disabled={step === 0} onClick={() => goTo(step - 1)}>Back</button>
        {err && step !== 1 ? <button className="linkish fix" onClick={() => goTo(1)}>The name needs a fix</button> : <span className="muted small" role="status">{err ? "Not saved: the name" : dirty ? "Saving" : "Saved"}</span>}
        {undo && <button className="btn" onClick={undo}>Undo</button>}
        {step < STEPS.length - 1
          ? <button className="btn go" onClick={() => goTo(step + 1)}>Next: {STEPS[step + 1]}</button>
          : <button className="btn go" onClick={() => g.go(build ? "draft" : "club")}>{build ? "On to the draft room" : "Back to my club"}</button>}
      </div>
    </>
  );
}
