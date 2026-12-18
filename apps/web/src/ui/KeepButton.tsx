/** "Keep this season": puts a club or player season in the trophy room (D-144), or takes it out. */
import { useEffect, useState } from "react";
import { useGame } from "../App.js";
import { keep, kept, unkeep, type Keepsake } from "../game/room.js";

export function KeepButton({ make }: { make: () => Keepsake | null }) {
  const g = useGame();
  const [k] = useState(make);
  const [on, setOn] = useState(() => !!k && kept(k.id));
  useEffect(() => { if (k) setOn(kept(k.id)); }, [k]);
  if (!k) return null;
  return (
    <button className={`btn small${on ? " on" : ""}`} aria-pressed={on} onClick={() => {
      if (on) { unkeep(k.id); setOn(false); g.toast("Taken out of your trophy room."); }
      else { keep({ ...k, at: Date.now() }); setOn(true); g.toast("Kept in your trophy room (main menu, Trophy room)."); }
    }}>{on ? "Kept in your trophy room" : "Keep this season"}</button>
  );
}
