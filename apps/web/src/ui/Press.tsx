/**
 * The press box (D-150): the local paper's headline about a club, in its
 * persona's voice, from where it stands today. Color only.
 */
import { table } from "@prime/season";
import type { ClubSave, LeagueSave } from "../game/model.js";
import { headline, personaOf, type PressSituation } from "../game/identity.js";

export function situation(save: LeagueSave, club: ClubSave): PressSituation {
  const reg = save.season;
  const rows = reg ? table(reg) : [];
  const i = rows.findIndex((r) => r.club === club.id);
  const r = rows[i];
  const champ = save.post?.champion !== undefined && save.clubs[save.post.champion]?.id === club.id;
  return {
    w: r?.w ?? 0, l: r?.l ?? 0, gb: r?.gb ?? 0, place: i + 1, clubs: rows.length || save.clubs.length,
    phase: save.phase === "build" || !reg ? "pre" : save.phase === "done" ? "done" : "season",
    champion: champ && save.phase === "done",
  };
}

export function Press({ save, club, preview }: { save: LeagueSave; club: ClubSave; preview?: boolean }) {
  const s = situation(save, club);
  const day = save.season?.next ?? 0;
  const h = headline(club, s, `${save.seasonNo ?? 1}|${Math.floor(day / 7)}`);
  const town = club.home?.name ?? club.name.split(/\s+/)[0];
  const p = personaOf(club.identity?.persona);
  return (
    <figure className="press" aria-label="The local paper">
      <div className="masthead"><span>The {town} {p?.id === "glamour" ? "Star" : p?.id === "bluecollar" ? "Ledger" : p?.id === "cursed" ? "Courant" : "Herald"}</span><small>{preview ? "Preview" : s.phase === "pre" ? "Spring edition" : `Week ${Math.floor(day / 7) + 1}`}</small></div>
      <blockquote>{h.head}</blockquote>
      <figcaption>{h.fans}{club.identity?.motto ? ` Motto: "${club.identity.motto}"` : ""}</figcaption>
    </figure>
  );
}
