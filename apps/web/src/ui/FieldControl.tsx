/**
 * One control per league setting, generated from the field list in
 * packages/league (label, help, limits, choices). Nothing is written twice.
 * Read top to bottom (D-200): what it is, the control, what the league's own
 * value means, what it does in games, and anything wrong with it, with its fix.
 */
import { useEffect, useState } from "react";
import { getPath, type Field, type Fix, type Issue, type LeagueSettings, type Scouting } from "@prime/league";
import { roundLabel } from "../game/league.js";
import { PeoplePicker } from "./PeoplePicker.js";
import { ScoutLadder } from "./ScoutLadder.js";
import { SeasonPicker } from "./SeasonPicker.js";
import { Seg, useSteady } from "./kit.js";

/** A slider with a box to type in, in the unit people read: a share as a percent, money in millions. */
function NumberInput({ f, id, value, onChange }: { f: Field; id: string; value: number; onChange: (v: number) => void }) {
  const by = f.kind === "share" ? 100 : 1;
  const round = (x: number) => Math.round(x * 1e4) / 1e4;
  const shown = round(value * by);
  const [text, setText] = useState(String(shown));
  const st = useSteady<HTMLInputElement>();
  // What's being typed ("1." on the way to "1.5") stays as typed while it means the same number.
  useEffect(() => setText((t) => (t !== "" && Number(t) === shown ? t : String(shown))), [shown]);
  const step = round((f.step ?? (f.kind === "int" ? 1 : f.kind === "share" ? 0.05 : 0.1)) * by), min = round((f.min ?? 0) * by), max = round((f.max ?? 100) * by);
  const [before, after] = f.kind === "money" ? ["$", "M"] : ["", f.kind === "share" ? "%" : f.unit ?? ""];
  const set = (x: number) => onChange(round(x / by));
  return (
    <div className="sl num">
      <input ref={st.ref} type="range" min={min} max={max} step={step} value={shown} aria-label={f.label} onChange={(e) => { st.hold(); set(Number(e.target.value)); }} />
      <span className="numbox">
        {before}
        <input id={id} type="number" inputMode="decimal" value={text} step={step} min={min} max={max}
          onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v)) set(v); }}
          onBlur={() => setText(String(shown))} />
        {after}
      </span>
    </div>
  );
}

const clockTime = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

export function FieldControl({ f, s, base, issues = [], onChange, onFix }: { f: Field; s: LeagueSettings; base?: LeagueSettings; issues?: Issue[]; onChange: (path: string, v: unknown) => void; onFix?: (fix: Fix) => void }) {
  const v = getPath(s, f.path);
  const changed = base && JSON.stringify(getPath(base, f.path)) !== JSON.stringify(v);
  const id = `f-${f.path.replace(".", "-")}`;
  const set = (x: unknown) => onChange(f.path, x);
  // A choice kept only for leagues that already have it stays off everyone else's list.
  const choices = (f.choices ?? []).filter((c) => !c.old || c.value === v);
  const means = f.now?.(s) ?? f.choices?.find((c) => c.value === v)?.help;
  const hours = Array.isArray(v) ? (v as number[]) : [], season = f.path === "rules.environmentYear";
  return (
    <div className={`fieldbox${changed ? " changed" : ""}${season ? " wide" : ""}`}>
      {f.kind === "bool"
        ? <label className="check label"><input id={id} type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> {f.label}</label>
        : <label className="label" htmlFor={id}>{f.label}</label>}
      <p className="help">{f.help}</p>
      {season && <SeasonPicker id={id} s={s} onChange={onChange} />}
      {!season && (f.kind === "int" || f.kind === "number" || f.kind === "money" || f.kind === "share") && <NumberInput f={f} id={id} value={Number(v)} onChange={set} />}
      {f.path === "draft.scouting" && <ScoutLadder level={v as Scouting} onPick={set} />}
      {f.kind === "choice" && f.path !== "draft.scouting" && choices.length > 0 && (
        choices.length <= 4 ? (
          <div className="seg" role="group" aria-label={f.label} id={id}>
            {choices.map((c) => <button key={c.value} aria-pressed={v === c.value} onClick={() => set(c.value)}>{c.label}</button>)}
          </div>
        ) : (
          <select id={id} value={String(v)} onChange={(e) => set(e.target.value)}>
            {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        )
      )}
      {f.kind === "text" && <input id={id} type="text" value={String(v ?? "")} onChange={(e) => set(e.target.value)} />}
      {f.kind === "rounds" && (
        <div className="rounds" id={id}>
          {hours.map((g, r) => {
            const name = roundLabel(hours.length, r);
            return <div key={r}><span>{name}</span><Seg label={`${name}, best of`} value={g} options={[1, 3, 5, 7].map((n) => ({ value: n, label: String(n) }))} onChange={(n) => set(hours.map((x, j) => (j === r ? n : x)))} /></div>;
          })}
        </div>
      )}
      {f.kind === "hours" && (
        <div className="hours" id={id} role="group" aria-label={f.label}>
          {Array.from({ length: 24 }, (_, h) => <button key={h} type="button" className="chip" aria-pressed={hours.includes(h)} onClick={() => set(hours.includes(h) ? hours.filter((x) => x !== h) : [...hours, h])}>{clockTime(h)}</button>)}
        </div>
      )}
      {f.kind === "list" && <PeoplePicker id={id} ids={(v as string[]) ?? []} onChange={set} />}
      {means && f.path !== "draft.scouting" && <p className="means">{means}</p>}
      {f.plays && <div className="plays"><span className="px">In games</span> {f.plays}</div>}
      {issues.filter((i) => i.path === f.path).map((i) => (
        <div key={i.message} className={`note ${i.level === "error" ? "err" : i.level === "warning" ? "warn" : ""}`}>{i.message} {i.fix && onFix && <button className="btn small" onClick={() => onFix(i.fix!)}>{i.fix.label}</button>}</div>
      ))}
    </div>
  );
}
