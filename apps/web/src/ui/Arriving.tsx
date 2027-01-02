/**
 * The players on their way in (D-211). The file comes in forty parts, a few
 * hundred men to each, and the best of every part takes his place in the team
 * picture as it arrives: forty ballplayers from Hank Aaron to Cy Young.
 */
import { memo } from "react";
import type { Arrivals } from "../data/load.js";
import type { WebCard } from "../data/layout.js";
import { cardLabel } from "../game/rules.js";
import { Avatar } from "./Avatar.js";

const Face = memo(({ card }: { card: WebCard }) => <Avatar card={card} mug size={40} title="" />);

/** `note`: everybody is here, and this is what the game is doing with them. */
export function Arriving({ loaded, total, bytes, picture, last, note }: Arrivals & { note?: string }) {
  const pct = note ? 100 : Math.min(100, Math.floor((100 * loaded) / total));
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <div className="board arriving">
        <div className="px">Player cards</div>
        <div className="vt" style={{ fontSize: 48 }}>{pct}%</div>
        <div className="meter" role="progressbar" aria-label="Player cards" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
        <div className="picture" aria-hidden="true">{picture.map((c, k) => <span key={k}>{c && <Face card={c} />}</span>)}</div>
        <p className="just" aria-hidden={!note}>{note ?? (last ? cardLabel(last) : "")}</p>
        <p className="muted small">{loaded.toLocaleString("en-US")} of {total.toLocaleString("en-US")} player-seasons. {bytes ? `${(bytes / 1e6).toFixed(1)} MB, this once: they stay on your device.` : "They're on your device already."}</p>
      </div>
    </div>
  );
}
