/**
 * The scouting ladder at a glance (D-129): every level, what it adds, and
 * which of them this league shows. Shown with the setting and in the draft room.
 */
import { SCOUTING, type Scouting } from "@prime/league";

export function ScoutLadder({ level }: { level: Scouting }) {
  const at = SCOUTING.findIndex((x) => x.value === level);
  return (
    <ol className="ladder" aria-label="What this league's scouting shows">
      {SCOUTING.map((x, j) => (
        <li key={x.value} className={j <= at ? "on" : "off"}>
          <span className="mark" aria-hidden="true">{j <= at ? "✓" : "–"}</span>
          <span><b>{x.label}</b>{j === at && <span className="tag">This league</span>}{j > at && <span className="muted small"> · hidden</span>}<br /><span className="small">{x.adds}</span></span>
        </li>
      ))}
    </ol>
  );
}
