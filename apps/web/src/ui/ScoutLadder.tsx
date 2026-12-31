/**
 * The scouting ladder at a glance (D-129): every level, what it adds, and
 * which of them this league shows. In the draft room it only tells; on the
 * settings screen the rungs are the control (D-200), so a level is picked by
 * tapping what it would let you see.
 */
import { SCOUTING, type Scouting } from "@prime/league";

export function ScoutLadder({ level, onPick }: { level: Scouting; onPick?: (level: Scouting) => void }) {
  const at = SCOUTING.findIndex((x) => x.value === level);
  return (
    <ol className={`ladder${onPick ? " pick" : ""}`} aria-label="What this league's scouting shows">
      {SCOUTING.map((x, j) => {
        const rung = (
          <>
            <span className="mark" aria-hidden="true">{j <= at ? "✓" : "–"}</span>
            <span><b>{x.label}</b>{j === at && <span className="tag">This league</span>}{j > at && <span className="muted small"> · hidden</span>}<br /><span className="small">{x.adds}</span></span>
          </>
        );
        return <li key={x.value} className={`${j <= at ? "on" : "off"}${j === at ? " at" : ""}`}>{onPick ? <button type="button" aria-pressed={j === at} onClick={() => onPick(x.value)}>{rung}</button> : rung}</li>;
      })}
    </ol>
  );
}
