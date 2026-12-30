/**
 * An open online league the server no longer shows this person (D-196): its
 * commissioner deleted it for everyone, or they left it on another device.
 * The page still has this device's last copy, so say what happened and offer
 * the ways on: keep playing it alone, join again, or clear it away.
 */
import { useEffect, useState } from "react";
import { useGame } from "../App.js";
import { asCopy } from "../game/store.js";
import { homeClub, mineIds } from "../online/merge.js";
import { markSent, peekLeague } from "../online/cloud.js";
import { pickClubIn } from "../screens/Join.js";

export function GoneLeague() {
  const g = useGame(), l = g.league, code = l?.online?.code, me = g.account?.id;
  /** Whether the server still has the league: undefined until it answers. */
  const [there, setThere] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!code) return;
    let on = true;
    peekLeague(code).then((p) => {
      if (!on) return;
      setThere(!!p);
      if (window.scrollY > 200) g.toast(p ? "You're not in this league any more. See the top of the page." : "This league was deleted. See the top of the page.");
    }).catch(() => {});
    return () => { on = false; };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!l?.online) return null;
  const club = mineIds(l, me).size ? l.clubs[homeClub(l, me)] : undefined;

  /** Take the online copy off this device. */
  async function clear() {
    g.close();
    await g.store.remove(l!.id);
    markSent(l!.id);
  }
  async function keep() {
    setBusy(true);
    const s = asCopy(l!, () => false, me), games = await g.store.games(`${l!.id}:`);
    await g.store.save({ ...s, active: homeClub(l!, me), updated: Date.now() });
    // Its box scores and replays come along under the copy's own name.
    if (games.length) await g.store.putGames(games.map((x) => ({ ...x, key: `${s.id}${x.key.slice(l!.id.length)}` })));
    await clear();
    await g.refresh();
    await g.open(s.id);
    g.toast(`${s.name} is yours now. Friends' clubs are run by the CPU.`);
  }
  async function off() {
    setBusy(true);
    await clear();
    await g.refresh();
    g.go("saves");
    g.toast(`${l!.name} is off this device.`);
  }
  return (
    <div className="wrap" style={{ paddingTop: 14 }}>
      <div className="note warn gone" role="status">
        <p><b>{there === false ? `${l.name} was deleted.` : there ? `You're not in ${l.name} any more.` : `${l.name} isn't on the league server any more, or you're no longer in it.`}</b>{" "}
          {there === false ? "Its commissioner ended it for everyone." : there ? "It goes on without you." : ""} You're looking at the last copy on this device.</p>
        <div className="row">
          {club && <button className="btn go small" disabled={busy} onClick={() => void keep()}>Keep playing on your own</button>}
          {there && code && <button className="btn small" disabled={busy} onClick={() => { pickClubIn(code); g.go("join"); }}>Join it again</button>}
          <button className="btn small" disabled={busy} onClick={() => void off()}>Take it off this device</button>
        </div>
        {club && <p className="small muted">On your own: the {club.name} stay yours, the CPU runs everyone else, and the season picks up where it stands.</p>}
      </div>
    </div>
  );
}
