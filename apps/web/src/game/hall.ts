/**
 * The league's Hall of Fame (D-115). Careers are what a player did for one
 * club in this league (rivals may carry the same real player, D-096, so a
 * person's plaque names the club he played for). Every finished season keeps
 * a short line for each player worth remembering; when a season is archived,
 * anyone whose league career now clears the bar is inducted, once.
 *
 * The bar, in WAR scaled to 162-game seasons so short leagues aren't shut out:
 *  - players: at least two seasons with the club and 15 WAR, or 10 WAR with an
 *    MVP or a Cy Young, and at most three of them a winter, the best careers
 *    first (D-207: left alone, a 12-club league put in about thirty in six seasons);
 *  - managers (people, not CPU clubs): three championships, or five seasons at
 *    a .600 clip.
 */
import type { Pool } from "@prime/draft";
import { cardIdOf } from "@prime/season";
import { playerWar, races, type Analytics } from "./analytics.js";
import type { SeasonRecord } from "./history.js";
import type { HallMember, LeagueSave } from "./model.js";

/** One player's season for one club, as the archive keeps it. */
export interface PlayerSeasonLine {
  person: string;
  card: string;
  name: string;
  club: string;
  war: number;
  mvp?: boolean;
  cy?: boolean;
  /** Named to the All-Star Game (D-206). */
  star?: boolean;
  /** "1927 card: .356/.486/.772, 47 HR" or "1968 card: 22-9, 1.12 ERA". */
  line: string;
}

export const HALL_BAR = { seasons: 2, war: 15, warWithAward: 10, perWinter: 3, titles: 3, longSeasons: 5, longPct: 0.6 };

/** The club on a plaque. */
export const hallClub = (h: Pick<HallMember, "kind" | "key">) => (h.kind === "manager" ? h.key : h.key.slice(h.key.lastIndexOf("|") + 1));

/** The lines a season keeps: everyone at 0.5 WAR or better, and award winners. */
export function playerLines(a: Analytics, pool: Pool): PlayerSeasonLine[] {
  const won = new Map<string, "mvp" | "cy">();
  for (const r of races(a, 1)) {
    const w = r.rows[0];
    if (!w) continue;
    if (r.title === "Most Valuable Player") won.set(w.id, "mvp");
    else if (r.title === "Cy Young" && !won.has(w.id)) won.set(w.id, "cy");
  }
  const out: PlayerSeasonLine[] = [];
  for (const [id, x] of playerWar(a)) {
    const award = won.get(id);
    if (x.war < 0.5 && !award) continue;
    const card = pool.byId.get(cardIdOf(id));
    if (!card) continue;
    const club = (x.bat ?? x.pit)!.club;
    const pitcher = !!x.pit && (!x.bat || x.pit.war > x.bat.war);
    const r3 = (v: number) => v.toFixed(3).replace(/^0/, "");
    const line = pitcher
      ? `${x.pit!.t.W}-${x.pit!.t.L}${x.pit!.t.SV ? `, ${x.pit!.t.SV} SV` : ""}, ${x.pit!.era.toFixed(2)} ERA`
      : `${r3(x.bat!.avg)}/${r3(x.bat!.obp)}/${r3(x.bat!.slg)}, ${x.bat!.t.HR} HR`;
    out.push({ person: card.person, card: card.id, name: card.name, club, war: Math.round(x.war * 10) / 10, ...(award === "mvp" ? { mvp: true } : award === "cy" ? { cy: true } : {}), line: `${card.dyn ? `Season ${card.dyn.season}` : card.year} card: ${line}` });
  }
  return out.sort((p, q) => q.war - p.war);
}

export interface Career {
  key: string;
  person: string;
  name: string;
  club: string;
  seasons: number;
  /** His first and last season with the club. */
  span: [number, number];
  /** WAR scaled to 162-game seasons. */
  war: number;
  mvps: number;
  cys: number;
  /** All-Star Games with the club (D-206). */
  stars: number;
  best: PlayerSeasonLine;
}

/** Every player's league career with each club, from the archive. */
export function careers(history: SeasonRecord[]): Career[] {
  const m = new Map<string, Career>();
  for (const rec of history) {
    const g = rec.standings[0] ? rec.standings[0].w + rec.standings[0].l : 0;
    const scale = g > 0 ? 162 / g : 1;
    for (const p of rec.players ?? []) {
      const key = `${p.person}|${p.club}`;
      const c = m.get(key) ?? { key, person: p.person, name: p.name, club: p.club, seasons: 0, span: [rec.n, rec.n], war: 0, mvps: 0, cys: 0, stars: 0, best: p };
      c.seasons++;
      c.span = [c.span[0], rec.n];
      c.war += p.war * scale;
      if (p.mvp) c.mvps++;
      if (p.cy) c.cys++;
      if (p.star) c.stars++;
      if (p.war > c.best.war) c.best = p;
      m.set(key, c);
    }
  }
  return [...m.values()].sort((a, b) => b.war - a.war);
}

const qualifies = (c: Career) => c.seasons >= HALL_BAR.seasons && (c.war >= HALL_BAR.war || (c.war >= HALL_BAR.warWithAward && c.mvps + c.cys > 0));

/** Everyone who clears the bar and isn't in, the best career first: each MVP or Cy Young counts as much as it takes off the bar. */
function inLine(all: Career[], inHall: (key: string) => boolean): Career[] {
  const credit = (c: Career) => c.war + (c.mvps + c.cys) * (HALL_BAR.war - HALL_BAR.warWithAward);
  return all.filter((c) => qualifies(c) && !inHall(c.key)).sort((a, b) => credit(b) - credit(a));
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function plaque(c: Career): string {
  const honors = [c.mvps ? plural(c.mvps, "MVP") : "", c.cys ? plural(c.cys, "Cy Young") : "", c.stars ? plural(c.stars, "All-Star Game") : ""].filter(Boolean).join(", ");
  return `${c.war.toFixed(1)} WAR in ${plural(c.seasons, "season")}${honors ? `, ${honors}` : ""}. Best: ${c.best.line}.`;
}

/** This winter's class. `history` must include the season just archived. */
export function inductions(save: LeagueSave, history: SeasonRecord[]): HallMember[] {
  if (!save.settings.social.hallOfFame || !history.length) return [];
  const n = history[history.length - 1]!.n;
  const inHall = new Set((save.hall ?? []).map((h) => `${h.kind}|${h.key}`));
  const clubName = (id: string) => save.clubs.find((c) => c.id === id)?.name ?? id;
  const out: HallMember[] = [];
  for (const c of inLine(careers(history), (key) => inHall.has(`player|${key}`)).slice(0, HALL_BAR.perWinter)) {
    out.push({ kind: "player", key: c.key, name: c.name, season: n, line: plaque(c), clubs: [clubName(c.club)], card: c.best.card, span: c.span });
  }
  for (const club of save.clubs) {
    if (!club.human || inHall.has(`manager|${club.id}`)) continue;
    const lines = history.map((r) => r.standings.find((s) => s.club === club.id)).filter((x) => !!x);
    const titles = history.filter((r) => r.champion === club.id).length;
    const w = lines.reduce((s, x) => s + x.w, 0), l = lines.reduce((s, x) => s + x.l, 0);
    const pct = w / Math.max(1, w + l);
    if (titles >= HALL_BAR.titles || (lines.length >= HALL_BAR.longSeasons && pct >= HALL_BAR.longPct)) {
      out.push({ kind: "manager", key: club.id, name: club.manager, season: n, line: `${plural(titles, "championship")}, ${w}-${l} (${pct.toFixed(3).replace(/^0/, "")}) in ${plural(lines.length, "season")}.`, clubs: [club.name] });
    }
  }
  return out;
}

/**
 * The ballot: the first in line of those who clear the bar, then the nearest
 * who don't. `closing`: the newest season is over, so the next class is known.
 */
export function ballot(save: LeagueSave, history: SeasonRecord[], closing = false, n = 5): (Career & { need: string })[] {
  const inHall = new Set((save.hall ?? []).filter((h) => h.kind === "player").map((h) => h.key));
  const all = careers(history), line = inLine(all, (key) => inHall.has(key));
  return [
    ...line.slice(0, n).map((c, k) => ({ ...c, need: closing && k < HALL_BAR.perWinter ? `goes in when season ${history.at(-1)!.n + 1} opens` : `clears the bar, No. ${k + 1} in line` })),
    ...all.filter((c) => !inHall.has(c.key) && !qualifies(c)).slice(0, n).map((c) => ({
      ...c,
      need: c.seasons < HALL_BAR.seasons
        ? "needs a second season"
        : `${(Math.min(HALL_BAR.war, c.mvps + c.cys ? HALL_BAR.warWithAward : HALL_BAR.war) - c.war).toFixed(1)} WAR to go`,
    })),
  ];
}
