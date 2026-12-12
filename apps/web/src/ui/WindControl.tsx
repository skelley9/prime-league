/**
 * The wind, in plain words (D-103). One sentence says what the wind does; a
 * pad of eight directions (seen from home plate) and a calm button set where
 * it blows; a slider sets how hard. When the park sits in a real town, the
 * town's wind comes from a compass direction, and turning the park decides
 * whether that wind blows out or in: that is explained right here.
 */
import type { Carry, ParkSpec } from "@prime/parks";
import { compass } from "../data/places.js";
import { windStrength, windWhere } from "../game/place.js";
import type { Place } from "../game/model.js";
import { Slider } from "./kit.js";

/** The pad, row by row as seen from home plate looking out: where the wind blows TOWARD. */
const PAD: { toward: number | null; label: string }[] = [
  { toward: -45, label: "Out to left" }, { toward: 0, label: "Out to center" }, { toward: 45, label: "Out to right" },
  { toward: -90, label: "Across to left" }, { toward: null, label: "Calm" }, { toward: 90, label: "Across to right" },
  { toward: -135, label: "In from right" }, { toward: 180, label: "In from center" }, { toward: 135, label: "In from left" },
];

const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) <= 22.5;

function Arrow({ toward }: { toward: number }) {
  return (
    <svg viewBox="-12 -12 24 24" width="26" height="26" aria-hidden="true" style={{ transform: `rotate(${toward}deg)` }}>
      <path d="M0 -10L6 -2H2.5V10H-2.5V-2H-6Z" fill="currentColor" />
    </svg>
  );
}

const SECTOR_WORD: Record<string, string> = { lf: "left field", lcf: "left-center", cf: "center", rcf: "right-center", rf: "right field" };

export function WindControl(p: {
  spec: ParkSpec; carry: Carry; max: number; place?: Place; orient: number;
  onWind: (w: ParkSpec["wind"]) => void; onTurn: (orient: number) => void;
}) {
  const { spec, carry } = p;
  const mph = spec.wind.mph, toward = spec.wind.toward;
  const calm = mph < 0.5;
  const roofNote = spec.roof === "dome" ? " A dome keeps the wind out entirely." : spec.roof === "retractable" ? " The retractable roof closes in bad weather, so the park feels half of it." : "";
  const entries = Object.entries(carry.wind) as [string, number][];
  const best = entries.reduce((a, b) => (b[1] > a[1] ? b : a));
  const worst = entries.reduce((a, b) => (b[1] < a[1] ? b : a));
  const effect = carry.windMph < 0.5 ? "" : [best[1] >= 1 ? `fly balls to ${SECTOR_WORD[best[0]]} carry ${Math.round(best[1])} ft farther` : "", worst[1] <= -1 ? `to ${SECTOR_WORD[worst[0]]} they die ${Math.round(-worst[1])} ft shorter` : ""].filter(Boolean).join("; ");

  return (
    <div className="windctl">
      <div className="wind-say" aria-live="polite">
        <b>{calm ? "Calm: no wind." : `${windStrength(mph)}: ${mph.toFixed(mph < 10 ? 1 : 0)} mph, blowing ${windWhere(toward)}.`}</b>
        {effect && <span> In this park, {effect}.</span>}
        {roofNote && <span className="muted">{roofNote}</span>}
      </div>
      <div className="wind-grid">
        <div className="wind-pad" role="group" aria-label="Where the wind blows, seen from home plate">
          {PAD.map((d) => {
            const on = d.toward === null ? calm : !calm && near(toward, d.toward);
            return (
              <button key={d.label} type="button" aria-pressed={on} title={d.label}
                onClick={() => p.onWind(d.toward === null ? { mph: 0, toward } : { mph: calm ? 8 : mph, toward: d.toward })}>
                {d.toward === null ? <span className="calm">Calm</span> : <><Arrow toward={d.toward} /><small>{d.label}</small></>}
              </button>
            );
          })}
          <span className="pad-home" aria-hidden="true">Home plate</span>
        </div>
        <div className="stack" style={{ gap: 4 }}>
          <Slider label="How hard" unit="mph" value={mph} min={0} max={Math.max(p.max, mph)} step={0.5} fmt={(v) => `${v.toFixed(v < 10 ? 1 : 0)} mph`} onChange={(v) => p.onWind({ mph: v, toward })} help="A steady 10 mph wind moves a long fly ball about 20 ft. Real parks average 5 to 10 mph." />
          <details>
            <summary className="small" style={{ cursor: "pointer", minHeight: 36 }}>Fine-tune the direction</summary>
            <Slider label="Blows toward" value={toward} min={-180} max={180} step={5} fmt={(v) => windWhere(v)} onChange={(v) => p.onWind({ mph, toward: v })} help="Turn the arrow a few degrees at a time." />
          </details>
        </div>
      </div>
      {p.place && (
        <div className="note" style={{ marginTop: 8 }}>
          <b>Why this direction?</b> In {p.place.name}, the wind comes from the {compass(p.place.windFrom)} at {p.place.windMph.toFixed(1)} mph. Home plate faces {compass(p.orient)} (toward center field), so it blows {windWhere(toward)}. Turn the park to change that, the way real parks are built with the wind in mind.
          <Slider label="Home plate faces" value={p.orient} min={0} max={355} step={5} fmt={(v) => `${compass(v)} (${v}°)`} onChange={p.onTurn} help="Most big-league parks face east-northeast, so a west wind blows out." />
        </div>
      )}
    </div>
  );
}
