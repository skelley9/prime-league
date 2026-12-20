/**
 * The trophy room (D-144): your personal hall of fame across every league.
 * Titles, best records and awards come in on their own; club and player
 * seasons you keep from the club page and the player card.
 */
import { useEffect, useMemo, useState } from "react";
import { useGame } from "../App.js";
import { loadRoom, unkeep, type KeepKind, type Keepsake } from "../game/room.js";
import { Confirm, Pennant, Seg } from "../ui/kit.js";
import { Trophy, trophyFor } from "../ui/Trophy.js";

const SHELVES: { kind: KeepKind[]; title: string; empty: string }[] = [
  { kind: ["title"], title: "Championships", empty: "Win a title and the cup lands here." },
  { kind: ["pennant"], title: "Best records", empty: "Finish first in the regular season." },
  { kind: ["award"], title: "Awards", empty: "MVPs, Cy Youngs and the rest won by your players." },
  { kind: ["club"], title: "Kept club seasons", empty: "On My club, tap Keep this season." },
  { kind: ["player"], title: "Kept player seasons", empty: "On any of your players' cards, tap Keep this season." },
  { kind: ["rookie"], title: "Rookie moments", empty: "Your rookies' call-ups, first hits, homers, wins and strikeouts land here." },
];

export function Room() {
  const g = useGame();
  const [list, setList] = useState<Keepsake[]>(loadRoom);
  const [q, setQ] = useState("");
  const [shelf, setShelf] = useState<"all" | KeepKind>("all");
  const [del, setDel] = useState<Keepsake | null>(null);
  useEffect(() => {
    const on = () => setList(loadRoom());
    window.addEventListener("pl-room", on);
    return () => window.removeEventListener("pl-room", on);
  }, []);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return list.filter((k) => (shelf === "all" || k.kind === shelf) && (!n || [k.who, k.title, k.leagueName, k.club?.name].some((x) => x?.toLowerCase().includes(n))));
  }, [list, q, shelf]);
  const count = (k: KeepKind) => list.filter((x) => x.kind === k).length;

  return (
    <div className="wrap section">
      <h1>Trophy room</h1>
      <p className="muted">Your hall of fame across every league. Titles, best records and awards your clubs win are added at the end of each season; keep any club or player season by hand.{g.account ? " Saved to your account." : " Sign in to keep it on every device."}</p>
      <div className="board room-sum">
        {(["title", "pennant", "award", "club", "player"] as KeepKind[]).map((k) => (
          <div key={k}><Trophy kind={k === "title" || k === "pennant" ? "cup" : k === "award" ? "star" : k === "player" ? "bat" : "ball"} size={36} silver={k === "pennant"} /><b className="vt">{count(k)}</b><span className="px">{k === "title" ? "Titles" : k === "pennant" ? "Best records" : k === "award" ? "Awards" : k === "club" ? "Clubs kept" : "Players kept"}</span></div>
        ))}
      </div>
      <div className="row hubtools">
        <input type="search" placeholder="Find a player, club or league" aria-label="Find in the trophy room" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 200px" }} />
        <Seg label="Shelf" value={shelf} onChange={setShelf} options={[{ value: "all", label: "All" }, { value: "title", label: "Titles" }, { value: "award", label: "Awards" }, { value: "club", label: "Clubs" }, { value: "player", label: "Players" }]} />
      </div>
      {SHELVES.filter((s) => shelf === "all" || s.kind.includes(shelf as KeepKind)).map((s) => {
        const rows = shown.filter((k) => s.kind.includes(k.kind));
        if (!rows.length && (q || shelf === "all") && list.length) return null;
        return (
          <section key={s.title} style={{ marginTop: 16 }}>
            <h2 style={{ fontSize: 24 }}>{s.title}</h2>
            {!rows.length && <p className="muted">{s.empty}</p>}
            <div className="room-grid">
              {rows.map((k) => (
                <article key={k.id} className={`keep k-${k.kind}`}>
                  <div className="keep-t"><Trophy kind={k.kind === "title" || k.kind === "pennant" ? "cup" : k.kind === "award" ? trophyFor(k.title) : k.kind === "player" ? "bat" : "ball"} size={48} silver={k.kind === "pennant" || k.kind === "club" || k.kind === "player"} /></div>
                  <div className="keep-b">
                    <div className="px keep-title">{k.title}</div>
                    <h3>{k.who}</h3>
                    {k.club && k.kind !== "club" && k.kind !== "title" && k.kind !== "pennant" && <div className="small row" style={{ gap: 6 }}><Pennant color={k.club.color} abbr={k.club.abbr} />{k.club.name}</div>}
                    <div className="keep-line">{k.line}</div>
                    {k.detail && k.detail.length > 0 && <ul className="keep-d">{k.detail.map((d, i) => <li key={i}>{d}</li>)}</ul>}
                    <div className="muted small">{k.leagueName} · season {k.season}</div>
                  </div>
                  <button className="btn small keep-x" onClick={() => setDel(k)} aria-label={`Take ${k.who} out of the trophy room`}>Remove</button>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {!list.length && <div className="card empty-hub" style={{ marginTop: 16 }}><h2>The shelves are empty</h2><p>Finish a season: titles, best records and awards won by your clubs come here on their own. Keep a favorite club or player season with Keep this season on My club or a player's card.</p><button className="btn go" onClick={() => g.go(g.summaries.length ? "saves" : "new")}>{g.summaries.length ? "Open a league" : "Start a league"}</button></div>}
      {del && <Confirm title={`Remove ${del.who}?`} body="It leaves the trophy room on every device. The league itself is unchanged." yes="Remove" danger onYes={() => { unkeep(del.id); setDel(null); }} onNo={() => setDel(null)} />}
    </div>
  );
}
