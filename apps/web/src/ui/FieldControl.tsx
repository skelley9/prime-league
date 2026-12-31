/**
 * One control per league setting, generated from the field list in
 * packages/league (label, help, limits, choices). Nothing is written twice.
 */
import type { Scouting } from "@prime/league";
import { ScoutLadder } from "./ScoutLadder.js";
import { useEffect, useState } from "react";
import { useSteady } from "./kit.js";
import { getPath, type Field, type LeagueSettings } from "@prime/league";

/** Settings the app can't play yet, said plainly instead of hidden. */
export const NOT_YET: Record<string, Record<string, string>> = {
  "pool.mode": { career: "Career-average cards aren't built yet." },
};
/** Settings that do nothing in this league yet: shown, explained, and locked. */
export const notYet = (path: string, s: LeagueSettings): string | undefined => {
  if (path === "roster.reserve" && !s.dynasty.on) return "The reserve holds rookie draft picks in a dynasty. Turn Dynasty on to use it.";
  if (path.startsWith("dynasty.") && path !== "dynasty.on" && !s.dynasty.on) return "Turn Dynasty on to use this.";
  // A made-up league (D-166) has no real players: the real pool's settings and the real league do nothing.
  if (s.dynasty.on && s.dynasty.world === "created" && ((path.startsWith("pool.") && path !== "pool.duplicates" && path !== "pool.mode") || path.startsWith("real."))) return "Every player in this league is made up, so this setting does nothing.";
  return undefined;
};

function NumberInput({ f, value, onChange }: { f: Field; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const st = useSteady<HTMLInputElement>();
  useEffect(() => setText(String(value)), [value]);
  const step = f.step ?? (f.kind === "int" ? 1 : f.kind === "share" ? 0.05 : 0.1);
  const show = f.kind === "share" && (f.max ?? 1) <= 2 ? `${Math.round(value * 100)}%` : `${f.kind === "money" ? "$" : ""}${value}${f.unit && f.unit !== "$M" ? ` ${f.unit}` : f.unit === "$M" ? "M" : ""}`;
  return (
    <div className="sl num">
      <input ref={st.ref} type="range" min={f.min ?? 0} max={f.max ?? 100} step={step} value={value} aria-label={f.label} onChange={(e) => { st.hold(); onChange(Number(e.target.value)); }} />
      <input type="number" inputMode="decimal" aria-label={`${f.label} value`} value={text} step={step} min={f.min} max={f.max}
        onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v)) onChange(v); }} style={{ minHeight: 40, padding: "4px 6px" }} />
      <span className="help" style={{ gridColumn: "1/-1", marginTop: 0 }}>{show}</span>
    </div>
  );
}

const listText = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");

export function FieldControl({ f, s, base, onChange }: { f: Field; s: LeagueSettings; base?: LeagueSettings; onChange: (path: string, v: unknown) => void }) {
  const v = getPath(s, f.path);
  const changed = base && JSON.stringify(getPath(base, f.path)) !== JSON.stringify(v);
  const id = `f-${f.path.replace(".", "-")}`;
  const later = notYet(f.path, s);
  // A choice kept only for leagues that already have it stays off everyone else's list.
  const choices = (f.choices ?? []).filter((c) => !c.old || c.value === v);
  return (
    <div className={`fieldbox${changed ? " changed" : ""}`}>
      {f.kind !== "bool" && <label className="label" htmlFor={id}>{f.label}</label>}
      {f.kind === "bool" && (
        <label className="check"><input id={id} type="checkbox" checked={!!v} onChange={(e) => onChange(f.path, e.target.checked)} /> <b>{f.label}</b></label>
      )}
      {(f.kind === "int" || f.kind === "number" || f.kind === "money" || f.kind === "share") && <NumberInput f={f} value={Number(v)} onChange={(x) => onChange(f.path, x)} />}
      {f.kind === "choice" && choices.length > 0 && (
        choices.length <= 4 ? (
          <div className="seg" role="radiogroup" aria-label={f.label} id={id}>
            {choices.map((c) => {
              const no = NOT_YET[f.path]?.[c.value];
              return <button key={c.value} role="radio" aria-checked={v === c.value} aria-pressed={v === c.value} disabled={!!no} title={no ?? c.help} onClick={() => onChange(f.path, c.value)}>{c.label}</button>;
            })}
          </div>
        ) : (
          <select id={id} value={String(v)} onChange={(e) => onChange(f.path, e.target.value)}>
            {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        )
      )}
      {f.kind === "text" && <input id={id} type="text" value={String(v ?? "")} onChange={(e) => onChange(f.path, e.target.value)} placeholder={f.path === "draft.lockDate" ? "YYYY-MM-DD (blank: the season start)" : ""} />}
      {(f.kind === "hours" || f.kind === "rounds") && (
        <input id={id} type="text" defaultValue={listText(v)} onBlur={(e) => onChange(f.path, e.target.value.split(/[,\s]+/).filter(Boolean).map(Number).filter((x) => Number.isFinite(x)))} />
      )}
      {f.kind === "list" && <input id={id} type="text" defaultValue={listText(v)} placeholder="Player ids, e.g. cobbty01" onBlur={(e) => onChange(f.path, e.target.value.split(/[,\s]+/).filter(Boolean))} />}
      <div className="help">{f.choices?.find((c) => c.value === v)?.help ?? f.help}</div>
      {f.kind === "choice" && f.choices?.find((c) => c.value === v) && <div className="help" style={{ marginTop: 0 }}>{f.help}</div>}
      {f.path === "draft.scouting" && <ScoutLadder level={v as Scouting} />}
      {f.plays && <div className="plays"><span className="px">In games</span> {f.plays}</div>}
      {later && <div className="help"><span className="tag">{s.dynasty.on ? "Not used" : "Dynasty only"}</span> {later}</div>}
    </div>
  );
}
