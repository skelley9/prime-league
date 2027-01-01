/**
 * The press box (D-150): the local paper's headline about a club, in its
 * persona's voice, from where it stands today. Color only.
 */
import type { ClubSave, LeagueSave } from "../game/model.js";
import { whole } from "../game/format.js";
import { headline, paperName, situation } from "../game/identity.js";

export function Press({ save, club, preview }: { save: LeagueSave; club: ClubSave; preview?: boolean }) {
  const s = situation(save, club);
  // The game day last played (`next` counts games, not days).
  const day = save.post?.state.games.at(-1)?.day ?? save.season?.games.at(-1)?.day ?? 0;
  const h = headline(club, s, `${save.seasonNo ?? 1}|${Math.floor(day / 7)}`);
  return (
    <figure className="press" aria-label="The local paper">
      <div className="masthead"><span>{paperName(save, club)}</span><small>{preview ? "Preview" : s.phase === "pre" ? "Spring edition" : s.phase === "post" ? "Playoff edition" : s.phase === "done" ? "Final edition" : `Week ${Math.floor(day / 7) + 1}`}</small></div>
      <blockquote>{whole(h.head)}</blockquote>
      <figcaption>{h.fans}{club.identity?.motto ? ` Motto: "${club.identity.motto}"` : ""}</figcaption>
    </figure>
  );
}
