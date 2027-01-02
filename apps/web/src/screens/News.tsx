/**
 * The league paper (D-164): today's edition, written from the league's own
 * results. Scroll it like a paper: the front page, the race, the stars, the
 * moves, the offseason, every club's local paper, and the wire. "My club"
 * keeps only the stories about your clubs.
 */
import { useMemo, useState } from "react";
import { useGame } from "../App.js";
import { whole } from "../game/format.js";
import { edition, SECTION_NAME, type Section, type Story } from "../game/media.js";
import { runs } from "../online/merge.js";
import { Pennant, Seg } from "../ui/kit.js";

const ORDER: Section[] = ["front", "october", "race", "rivals", "stars", "moves", "offseason", "local", "wire"];

export function News() {
  const g = useGame();
  const save = g.league!, pool = g.pool!;
  const paper = useMemo(() => edition(save, pool), [save, pool]);
  const mine = useMemo(() => new Set(save.clubs.filter((c) => runs(save, c, g.account?.id)).map((c) => c.id)), [save, g.account?.id]);
  const [only, setOnly] = useState<"all" | "mine">("all");
  const clubs = new Map(save.clubs.map((c) => [c.id, c]));
  const shown = paper.stories.filter((s) => only === "all" || s.clubs.some((c) => mine.has(c)));
  const front = shown.find((s) => s.section === "front");
  const mark = (s: Story) => {
    const c = s.clubs.length === 1 ? clubs.get(s.clubs[0]!) : undefined;
    return c ? <Pennant color={c.color} abbr={c.abbr} logo={c.logo} /> : null;
  };
  return (
    <div className="wrap section">
      <article className="paper" aria-label={paper.title}>
        <header className="paper-head">
          <h1>{paper.title}</h1>
          <div className="paper-date"><span>{paper.dateline}</span><span>Written from this league's games and moves</span></div>
        </header>
        {mine.size > 0 && <Seg label="Which stories" value={only} onChange={setOnly} options={[{ value: "all", label: "Every story" }, { value: "mine", label: "My club" }]} />}
        {front && (
          <section className="paper-front">
            <h2>{whole(front.head)}</h2>
            {front.deck && <p>{whole(front.deck)}</p>}
            {front.id === "star" && <button className="btn small" onClick={() => g.go("stars")}>See both teams</button>}
          </section>
        )}
        {ORDER.filter((x) => x !== "front").map((sec) => {
          const list = shown.filter((s) => s.section === sec);
          if (!list.length) return null;
          return (
            <section key={sec} className={`paper-sec in-${sec}`}>
              <h3>{SECTION_NAME[sec]}</h3>
              {sec === "wire" ? (
                <ul className="news">{list.map((s) => <li key={s.id} className={s.kind}><small>{s.day === undefined ? "Spring" : `Day ${s.day + 1}`}</small>{whole(s.head)}</li>)}</ul>
              ) : (
                <div className="paper-cols">
                  {list.map((s) => (
                    <div key={s.id} className={`story${s.clubs.some((c) => mine.has(c)) ? " me" : ""}`}>
                      {s.byline && <small className="byline">{s.byline}</small>}
                      <h4>{mark(s)}{whole(s.head)}</h4>
                      {s.deck && <p>{whole(s.deck)}</p>}
                      {s.day !== undefined && sec === "moves" && <small className="muted">Day {s.day + 1}</small>}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {!shown.length && <p className="muted">No stories about your club yet. Play some games.</p>}
      </article>
    </div>
  );
}
