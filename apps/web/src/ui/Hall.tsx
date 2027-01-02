/**
 * The league's Hall of Fame on screen (D-115, D-207): a bronze plaque for
 * everyone in it, the newest class in view and the earlier ones folded away,
 * each player's bust in his club's cap, and the ballot: who is in line and who
 * is close.
 */
import type { LeagueSave } from "../game/model.js";
import type { SeasonRecord } from "../game/history.js";
import { ballot, careers, hallClub, HALL_BAR } from "../game/hall.js";
import { kitFromUniform } from "../game/avatar.js";
import { uniformOf } from "../game/identity.js";
import { whole } from "../game/format.js";
import { mineIds } from "../online/merge.js";
import { useGame } from "../App.js";
import { Avatar } from "./Avatar.js";
import { Pennant } from "./kit.js";

/** `closing`: the newest season here is over and not archived yet, so the next class is known. */
export function HallOfFame({ save, seasons, closing }: { save: LeagueSave; seasons: SeasonRecord[]; closing: boolean }) {
  const g = useGame(), mine = mineIds(save, g.account?.id);
  const best = new Map(careers(seasons).map((c) => [c.key, c.best.card]));
  const near = ballot(save, seasons, closing), classes = [...new Set((save.hall ?? []).map((h) => h.season))].sort((a, b) => b - a);
  const hallClass = (n: number) => (
    <div key={n} className="hall-class">
      <h3 className="px">Class of season {n}</h3>
      <div className="plaques">
        {save.hall!.filter((h) => h.season === n).map((h) => {
          const club = save.clubs.find((c) => c.id === hallClub(h)), card = h.kind === "player" ? g.pool?.byId.get(h.card ?? best.get(h.key) ?? "") : undefined;
          return (
            <article key={`${h.kind}|${h.key}`} className={`plaque${mine.has(hallClub(h)) ? " own" : ""}`}>
              <div className="bust">{card ? <Avatar card={card} kit={club && kitFromUniform(uniformOf(club))} size={64} mug backdrop={false} title="" /> : club && <Pennant color={club.color} abbr={club.abbr} logo={club.logo} />}</div>
              <h4>{h.name}</h4>
              <div className="plaque-club">{h.clubs.join(", ")}{h.kind === "manager" ? ", manager" : ""}{h.span ? <><br />{h.span[0] === h.span[1] ? `Season ${h.span[0]}` : `Seasons ${h.span[0]} to ${h.span[1]}`}</> : null}</div>
              <p>{whole(h.line)}</p>
            </article>
          );
        })}
      </div>
    </div>
  );
  return (
    <section>
      <h2 style={{ fontSize: 24 }}>Hall of Fame</h2>
      <p className="help">Careers in this league, with one club. A player can go in after {HALL_BAR.seasons} seasons with {HALL_BAR.war} WAR (scaled to 162 games), or {HALL_BAR.warWithAward} with an MVP or Cy Young. At most {HALL_BAR.perWinter} players go in each winter, the best careers first; the rest wait. A manager goes in with {HALL_BAR.titles} championships, or {HALL_BAR.longSeasons} seasons at .{String(HALL_BAR.longPct * 1000)}.</p>
      {!classes.length && <p className="muted small">No one is in yet.</p>}
      {classes[0] !== undefined && hallClass(classes[0])}
      {classes.length > 1 && <details className="more" style={{ marginTop: 14 }}><summary>Earlier classes ({save.hall!.length - save.hall!.filter((h) => h.season === classes[0]).length} plaques)</summary>{classes.slice(1).map(hallClass)}</details>}
      {near.length > 0 && (
        <div className="scroll" style={{ marginTop: 14 }}>
          <table className="t ballot">
            <caption className="px">On the ballot</caption>
            <thead><tr><th className="l">Player</th><th title="Seasons">Yrs</th><th>WAR</th><th className="l">Where he stands</th></tr></thead>
            <tbody>{near.map((c) => (
              <tr key={c.key} className={mine.has(c.club) ? "me" : ""}>
                <td className="name">{c.name}<small>{[save.clubs.find((x) => x.id === c.club)?.name ?? c.club, c.mvps && `${c.mvps} MVP`, c.cys && `${c.cys} Cy Young`].filter(Boolean).join(" · ")}</small></td>
                <td>{c.seasons}</td><td>{c.war.toFixed(1)}</td><td className="txt">{whole(c.need)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
