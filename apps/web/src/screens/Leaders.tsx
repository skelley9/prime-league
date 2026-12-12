/** League leaders: the top ten in each category, people's clubs highlighted. */
import { useMemo, useState } from "react";
import { useGame } from "../App.js";
import { leaders } from "../game/stats.js";
import { nameOf } from "../game/league.js";

export function Leaders() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const [which, setWhich] = useState<"reg" | "post">("reg");
  const st = which === "post" && save.post ? save.post.state : save.season;
  const data = useMemo(() => (st ? leaders(save, st) : null), [save, st]);
  const name = nameOf(pool);
  const human = new Set(save.clubs.filter((c) => c.human).map((c) => c.id));
  if (!data) return <div className="wrap section"><h1>Leaders</h1><p className="muted">No games played yet.</p></div>;
  const club = (id: string) => save.clubs.find((c) => c.id === id)?.abbr ?? "";
  return (
    <div className="wrap section">
      <div className="spread">
        <h1>Leaders</h1>
        {save.post && <div className="seg" role="group" aria-label="Season part"><button aria-pressed={which === "reg"} onClick={() => setWhich("reg")}>Regular season</button><button aria-pressed={which === "post"} onClick={() => setWhich("post")}>Playoffs</button></div>}
      </div>
      <p className="help">Rate stats need 3.1 plate appearances or 1 inning per team game.</p>
      {(["bat", "pit"] as const).map((side) => (
        <section key={side} style={{ marginTop: 16 }}>
          <h2 style={{ fontSize: 26 }}>{side === "bat" ? "Hitting" : "Pitching"}</h2>
          <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,280px),1fr))", gap: 14 }}>
            {data[side].map((L) => (
              <div key={L.key} className="card flat" style={{ padding: 0 }}>
                <div className="board" style={{ boxShadow: "none", border: 0, padding: "6px 10px" }}><span className="px">{L.label}</span></div>
                <table className="t">
                  <tbody>
                    {L.rows.map((r, i) => (
                      <tr key={r.id} className={human.has(r.club) ? "me" : ""}>
                        <td style={{ width: 24 }}>{i + 1}</td>
                        <td className="name">{name(r.id)} <span className="muted" style={{ fontWeight: 400 }}>{club(r.club)}</span></td>
                        <td>{L.fmt(r.v)}</td>
                      </tr>
                    ))}
                    {!L.rows.length && <tr><td className="l muted" style={{ fontFamily: "var(--read)" }}>Nobody qualifies yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
