/**
 * The club studio (D-150): one place to make a club, apart from picking
 * players. Five steps: the home town (real, or one you build), the name and
 * its story (nickname, founding year, motto, persona), the colors (pennant or
 * logo, and a uniform), the ballpark, and the finished club card. Nothing here
 * changes a game except the park and the air of the town it stands in, which
 * lock at Opening Day; the rest can change any time.
 */
import { useMemo, useState } from "react";
import { nicknameOf, suggestClubNames, validateClubName } from "@prime/league";
import { fieldSvg } from "@prime/parks";
import { useGame } from "../App.js";
import { runs } from "../online/merge.js";
import { abbr as makeAbbr, updateClub } from "../game/league.js";
import { PENNANTS, type ClubIdentity, type ClubSave, type Place, type Uniform } from "../game/model.js";
import { KITS, PERSONAS, personaOf, SCENES, sceneOf, UNI_COLORS, uniformOf } from "../game/identity.js";
import { marketWord } from "../game/gate.js";
import { moveTown, placeLabel, weatherLine } from "../game/place.js";
import { parkName, parkSpecOf } from "../game/parks.js";
import { HomeFields } from "../ui/HomeFields.js";
import { PlacePicker } from "../ui/PlacePicker.js";
import { defaultLogo, LogoMaker, LogoMark } from "../ui/Logo.js";
import { UniformArt } from "../ui/Uniform.js";
import { Press } from "../ui/Press.js";
import { Pennant, Seg } from "../ui/kit.js";

type Edit = Pick<ClubSave, "name" | "abbr" | "color" | "logo" | "home" | "park" | "identity">;
const pick = (c: ClubSave): Edit => ({ name: c.name, abbr: c.abbr, color: c.color, logo: c.logo, home: c.home, park: c.park, identity: c.identity });

const STEPS = ["Home town", "Name and story", "Colors", "Ballpark", "Club card"] as const;

export function Studio() {
  const g = useGame();
  const save = g.league!;
  const mine = save.clubs.map((c, i) => ({ c, i })).filter((x) => runs(save, x.c, g.account?.id));
  const [idx, setIdx] = useState(mine.some((x) => x.i === save.active) ? save.active : mine[0]?.i ?? -1);
  const club = save.clubs[idx];
  if (!club) return <div className="wrap"><h1 style={{ paddingTop: 16 }}>Club studio</h1><p className="note">You don't run a club in this league.</p></div>;
  return (
    <div className="wrap">
      <div className="spread" style={{ paddingTop: 16 }}>
        <div>
          <h1>Club studio</h1>
          <p className="muted" style={{ margin: 0 }}>Make the club: where it plays, who it is, how it looks, and its park. Players are picked in the draft room.</p>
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

function StudioFor({ idx, club }: { idx: number; club: ClubSave }) {
  const g = useGame();
  const save = g.league!, data = g.data!;
  const build = save.phase === "build";
  const customParks = save.settings.parks.customParks && save.settings.parks.home !== "neutral";
  const [d, setD] = useState<Edit>(() => pick(club));
  const [step, setStep] = useState(0);
  const [town, setTown] = useState<null | "real" | "own">(null);
  const [designing, setDesigning] = useState(false);
  const [more, setMore] = useState(0);
  const others = save.clubs.filter((c) => c.id !== club.id).map((c) => c.name);
  const err = validateClubName(d.name, others);
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(club));
  const id: ClubIdentity = d.identity ?? {};
  const setId = (patch: Partial<ClubIdentity>) => setD((x) => ({ ...x, identity: { ...x.identity, ...patch } }));
  const view: ClubSave = { ...club, ...d };
  const uni = uniformOf(view);
  const setUni = (patch: Partial<Uniform>) => setId({ uniform: { ...uni, ...patch } });
  const [bg, fg] = PENNANTS[d.color % PENNANTS.length]!;
  const main = d.logo?.bg ?? bg, second = d.logo?.fg ?? fg;
  const nick = id.nickname?.trim() || nicknameOf(d.name);
  const homeWord = uni.word === "abbr" ? d.abbr : uni.word === "town" && d.home ? d.home.name : nicknameOf(d.name);
  const roadWord = d.home ? d.home.name : nicknameOf(d.name);
  const parkSpec = useMemo(() => parkSpecOf(d.park, data.parks), [d.park, data.parks]);
  const parkSvg = useMemo(() => fieldSvg(parkSpec, { width: 560, labels: false, aspect: 0.8 }), [parkSpec]);
  const names = useMemo(() => suggestClubNames(`${club.id}:${more}`, 6, others.concat(d.name), d.home ? { town: d.home.name.replace(/^ZIP /, ""), elev: d.home.elev, temp: d.home.temp, humidity: d.home.humidity, windMph: d.home.windMph } : undefined),
    [club.id, more, others.join("|"), d.name, d.home]); // eslint-disable-line react-hooks/exhaustive-deps

  function commit(): boolean {
    if (err) { g.toast(err); setStep(1); return false; }
    const patch: Partial<ClubSave> = { name: d.name.trim(), abbr: d.abbr || makeAbbr(d.name), color: d.color, logo: d.logo, identity: d.identity };
    if (build) { patch.home = d.home; patch.park = d.park; }
    g.commit(updateClub(save, idx, patch));
    return true;
  }
  const saveNow = () => { if (commit()) g.toast(`${d.name.trim()} saved.`); };
  const moveTo = (h: Place) => setD((x) => ({ ...x, home: h, park: moveTown(x.home, x.park, h) }));

  return (
    <>
      <ol className="studio-steps" aria-label="Club studio steps">
        {STEPS.map((s, i) => (
          <li key={s}><button aria-current={step === i ? "step" : undefined} onClick={() => setStep(i)}><span className="n">{i + 1}</span>{s}</button></li>
        ))}
      </ol>

      {step === 0 && (
        <section className="studio-pane">
          <h2>Where do they play?</h2>
          <p className="help">Any real U.S. city, town or ZIP code, with its real elevation and ballpark weather, or a town you make up from scratch. The town sets the air in a park you build there (thin mountain air carries fly balls), the size of your crowds, and the names suggested next. A real historic park plays the way it really did, wherever your town is.</p>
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
          {build ? (
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => setTown("real")}>Find a real town</button>
              <button className="btn" onClick={() => setTown("own")}>{d.home?.kind === "custom" ? "Edit or build a town" : "Build your own town"}</button>
              {d.home && <button className="btn small" onClick={() => setD((x) => ({ ...x, home: undefined }))}>No town</button>}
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
        <section className="studio-pane grid2" style={{ alignItems: "start" }}>
          <div className="stack">
            <h2>Colors</h2>
            <div>
              <span className="label">Pennant</span>
              <div className="row" style={{ flexWrap: "wrap" }}>{PENNANTS.map((_, i) => <button key={i} className="chip" aria-pressed={!d.logo && d.color === i} aria-label={`Pennant color ${i + 1}`} onClick={() => setD((x) => ({ ...x, color: i, logo: undefined }))}><Pennant color={i} abbr={d.abbr} /></button>)}</div>
            </div>
            <div>
              <span className="label">Logo</span>
              <div className="row">
                {d.logo && <LogoMark logo={d.logo} size={44} title="Your logo" />}
                <button className="btn small" onClick={() => { if (!d.logo) setD((x) => ({ ...x, logo: defaultLogo(x.abbr, x.color) })); setDesigning((v) => !v); }}>{designing ? "Done designing" : d.logo ? "Change the logo" : "Design a logo"}</button>
                {d.logo && <button className="btn small" onClick={() => { setD((x) => ({ ...x, logo: undefined })); setDesigning(false); }}>Use the pennant</button>}
              </div>
              {designing && d.logo && <div className="card flat" style={{ marginTop: 8 }}><LogoMaker value={d.logo} abbr={d.abbr} onChange={(l) => setD((x) => ({ ...x, logo: l }))} /></div>}
            </div>
            <div>
              <span className="label">Uniform: start from a look</span>
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{KITS.map((k) => <button key={k.id} className="chip" onClick={() => setUni(k.make(main, second))}>{k.label}</button>)}</div>
              <p className="help" style={{ margin: "4px 0 0" }}>Each look uses your {d.logo ? "logo's" : "pennant's"} colors. Then change anything below.</p>
            </div>
            {([["home", "Home jersey"], ["road", "Road jersey"], ["letters", "Letters"], ["trim", "Trim and piping"], ["cap", "Cap"], ["brim", "Brim"]] as const).map(([k, label]) => (
              <div key={k}>
                <span className="label" id={`st-${k}`}>{label}</span>
                <div className="swatches" role="radiogroup" aria-labelledby={`st-${k}`}>
                  {UNI_COLORS.map((hex) => <button key={hex} role="radio" aria-checked={uni[k] === hex} aria-label={hex} title={hex} className="cswatch sm" style={{ background: hex }} onClick={() => setUni({ [k]: hex })} />)}
                </div>
              </div>
            ))}
            <div><span className="label">Pattern</span><Seg label="Pattern" value={uni.pattern} onChange={(v) => setUni({ pattern: v })} options={[{ value: "plain", label: "Plain" }, { value: "piping", label: "Piping" }, { value: "pinstripes", label: "Pinstripes" }, { value: "vest", label: "Vest" }, { value: "sash", label: "Sash" }, { value: "yoke", label: "Yoke" }, { value: "chest", label: "Chest stripes" }]} /></div>
            <div><span className="label">Lettering</span><Seg label="Lettering" value={uni.font} onChange={(v) => setUni({ font: v })} options={[{ value: "script", label: "Script" }, { value: "block", label: "Block" }, { value: "arched", label: "Arched" }, { value: "pixel", label: "Pixel" }]} /></div>
            <div><span className="label">Across the chest at home</span><Seg label="Across the chest" value={uni.word} onChange={(v) => setUni({ word: v })} options={[{ value: "name", label: nicknameOf(d.name) }, { value: "abbr", label: d.abbr || "Letters" }, ...(d.home ? [{ value: "town" as const, label: d.home.name }] : [])]} /></div>
            <div><span className="label">Sleeves</span><Seg label="Sleeves" value={uni.sleeves} onChange={(v) => setUni({ sleeves: v })} options={[{ value: "short", label: "Short" }, { value: "striped", label: "Striped" }, { value: "long", label: "Long" }]} /></div>
            <div><span className="label">Socks</span><Seg label="Socks" value={uni.socks} onChange={(v) => setUni({ socks: v })} options={[{ value: "stirrups", label: "Stirrups" }, { value: "high", label: "High" }, { value: "low", label: "Low" }]} /></div>
          </div>
          <div className="stack uni-preview">
            <div className="row" style={{ justifyContent: "center", gap: 18, alignItems: "flex-end" }}>
              <figure style={{ margin: 0, textAlign: "center" }}><UniformArt u={uni} word={homeWord} cap={d.abbr} size={140} title={`${d.name} home uniform`} /><figcaption className="small muted">Home</figcaption></figure>
              <figure style={{ margin: 0, textAlign: "center" }}><UniformArt u={uni} word={roadWord} cap={d.abbr} road size={140} title={`${d.name} road uniform`} /><figcaption className="small muted">Road</figcaption></figure>
            </div>
            <div className="row" style={{ justifyContent: "center" }}><Pennant color={d.color} abbr={d.abbr} logo={d.logo} /></div>
            <p className="help" style={{ textAlign: "center" }}>Original designs only: no real team's logos or uniforms.</p>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="studio-pane grid2" style={{ alignItems: "start" }}>
          <div className="stack">
            <h2>The ballpark</h2>
            {build ? (
              <HomeFields id="st" only="park" home={d.home} park={d.park} onHome={(h) => setD((x) => ({ ...x, home: h }))} onPark={(p) => setD((x) => ({ ...x, park: p }))} customParks={customParks} />
            ) : <p className="note">{parkName(d.park)} is home for this season. Parks change before the next opener.</p>}
            {customParks && (
              <div className="card flat stack">
                <b>Build it your way</b>
                <p className="help" style={{ margin: 0 }}>The park builder has every tool: fence distances at five points, wall heights, wall shapes (curved, straight or stepped), roof, turf, foul ground, a hill in center, bullpens in play, seat colors, the wall's finish, the mowing, what surrounds the park, and how it all plays, held to history or not, as your league allows.</p>
                <button className="btn go" style={{ alignSelf: "flex-start" }} onClick={() => { if (dirty && !commit()) return; if (d.park.kind === "custom" && d.park.libId) sessionStorage.setItem("pl-park", d.park.libId); g.go("parks"); }}>{dirty ? "Save and open the park builder" : "Open the park builder"}</button>
              </div>
            )}
            {!customParks && <p className="help">This league doesn't allow built parks: pick a real one, or neutral.</p>}
          </div>
          <div className="stack">
            <div className="fieldview" dangerouslySetInnerHTML={{ __html: parkSvg }} role="img" aria-label={`Drawing of ${parkName(d.park)} from above`} />
            <p className="small muted" style={{ textAlign: "center", margin: 0 }}>{parkName(d.park)}{d.home ? ` · ${placeLabel(d.home)}` : ""}</p>
          </div>
        </section>
      )}

      {step === 4 && (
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
            <div className="cc-body">
              <UniformArt u={uni} word={homeWord} cap={d.abbr} size={110} />
              <dl className="lineitems">
                <div><dt>Known as</dt><dd>the {nick}</dd></div>
                <div><dt>Scoreboard</dt><dd>{d.abbr}</dd></div>
                <div><dt>Ballpark</dt><dd>{parkName(d.park)}</dd></div>
                {d.home && <div><dt>Market</dt><dd>{marketWord(d.home.pop)}</dd></div>}
                {id.motto && <div><dt>Motto</dt><dd>"{id.motto}"</dd></div>}
                <div><dt>Manager</dt><dd>{club.manager}</dd></div>
              </dl>
            </div>
            <Press save={save} club={view} preview />
          </div>
        </section>
      )}

      <div className="studio-bar">
        <button className="btn" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</button>
        <span className="muted small">{dirty ? "Unsaved changes" : "All saved"}</span>
        <div className="row">
          {dirty && <button className="btn" onClick={() => setD(pick(club))}>Undo</button>}
          {step < STEPS.length - 1
            ? <button className="btn go" onClick={() => setStep((s) => s + 1)}>Next: {STEPS[step + 1]}</button>
            : <button className="btn go" disabled={!dirty || !!err} onClick={saveNow}>Save the club</button>}
          {step < STEPS.length - 1 && dirty && <button className="btn" disabled={!!err} onClick={saveNow}>Save</button>}
        </div>
      </div>
      {step === STEPS.length - 1 && !dirty && build && <p className="help" style={{ textAlign: "center" }}>Done here? <button className="linkish" onClick={() => g.go("draft")}>Go pick your players in the draft room.</button></p>}
    </>
  );
}
