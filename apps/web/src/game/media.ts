/**
 * The league paper (D-164): an edition written from where the league stands
 * today. Every story comes from the league's own results, moves and seasons:
 * the race, streaks, award races, leaders, players beating their card,
 * transactions, the dynasty offseason, and each club's local paper. Nothing is
 * stored; the edition is rebuilt from the save, so it is the same on every
 * device. Color only: no story changes a game.
 */
import type { Pool } from "@prime/draft";
import { Rng } from "@prime/engine";
import { cardIdOf, table, type SeasonState } from "@prime/season";
import { starStory } from "./allstar.js";
import { analyze, races } from "./analytics.js";
import { headline, paperName, situation, townOf } from "./identity.js";
import { hallClub } from "./hall.js";
import { nextPostGames, roundLabel } from "./league.js";
import { dayWords } from "./opening.js";
import { seasonNews, springNews, type LeagueSave, type NewsItem, type SeriesState } from "./model.js";
import { isHalf } from "./moves.js";
import { fates, gamesLeft, magic, racesOf } from "./race.js";
import { cardLabel } from "./rules.js";
import { onThisDate } from "./almanac.js";
import { flagged, inLine, pull, rivalries, rivalryOf, walkOff } from "./rivals.js";
import { skipperOf } from "./skippers.js";

export type Section = "front" | "race" | "october" | "rivals" | "stars" | "moves" | "offseason" | "local" | "wire";
export interface Story {
  id: string;
  section: Section;
  head: string;
  /** A line under the headline. */
  deck?: string;
  /** Who wrote it: a club's local paper. */
  byline?: string;
  /** Club ids the story is about, for "my club" and the club's colors. */
  clubs: string[];
  /** The wire's kind, for its mark. */
  kind?: NewsItem["kind"];
  day?: number;
}

export const SECTION_NAME: Record<Section, string> = {
  front: "Front page", race: "The race", october: "The playoffs", rivals: "Rivalries", stars: "Stars", moves: "Transactions",
  offseason: "Offseason", local: "Around the league", wire: "The wire",
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const games = (n: number) => (n === 0.5 ? "a half game" : Number.isInteger(n) ? plural(n, "game") : `${n.toFixed(1)} games`);
const r3 = (x: number) => x.toFixed(3).replace(/^0/, "");
/** "An 83", "A 122": the article as the number is said (eight, eleven, eighteen, eighty-, eight hundred). */
export const aNum = (n: number) => `${n === 8 || n === 11 || n === 18 || (n >= 80 && n <= 89) || (n >= 800 && n <= 899) ? "An" : "A"} ${n}`;

/** The current streak in a club's last results: ["W", 6] for six straight wins. */
export function streakOf(last: string[]): [string, number] {
  const end = last[last.length - 1];
  if (!end) return ["", 0];
  let n = 0;
  for (let i = last.length - 1; i >= 0 && last[i] === end; i--) n++;
  return [end, n];
}

/** One race as a story: who leads it, by how much, who is chasing, and what is left. */
function raceStory(save: LeagueSave, st: SeasonState, race: { name: string; clubs: string[] }, say: (...xs: string[]) => string): Story | null {
  const t = table(st, (id) => race.clubs.includes(id)), [a, b] = t;
  if (!a || !b || a.w + a.l === 0) return null;
  const nm = (id: string) => save.clubs.find((c) => c.id === id)?.name ?? "?";
  const all = race.name === "first place" || race.name === "the pennant", left = gamesLeft(st).get(a.club) ?? 0;
  const story = (head: string, deck: string): Story => ({ id: `race-${race.name}`, section: "race", clubs: [a.club, b.club], head, deck });
  if (fates(save, st).get(a.club) === "won") return story(`${nm(a.club)} win ${race.name}`, `${a.w}-${a.l}, and nobody can catch them.`);
  const level = t.filter((r) => r.pct === a.pct), rest = left ? ` ${plural(left, "game")} to play.` : "", top = all ? "at the top" : `in ${race.name}`;
  if (level.length > 2) return story(`${level.length} clubs level ${top}`, `The ${level.map((r) => `${nm(r.club)} (${r.w}-${r.l})`).join(", the ")}.${rest}`);
  if (level.length > 1) return story(`${nm(a.club)} and ${nm(b.club)} level ${top}`, `${a.w === b.w ? `${a.w}-${a.l} each` : `${a.w}-${a.l} and ${b.w}-${b.l}`}.${rest}`);
  const m = magic(save, st).find((x) => x.club === a.club), where = all ? "the league" : race.name;
  // Ahead on percentage alone: the clubs have played a different number of games.
  return story(b.gb <= 0 ? `${nm(a.club)} lead ${where} by percentage points` : say(`${nm(a.club)} lead ${where} by ${games(b.gb)}`, `${nm(a.club)} ${games(b.gb)} up ${all ? "on the league" : `in ${race.name}`}`),
    `${a.w}-${a.l}. The ${nm(b.club)} are next at ${b.w}-${b.l}.${m && m.n <= 30 ? ` The magic number is ${m.n}.` : rest}`);
}

/** Today's edition of the league paper. */
export function edition(save: LeagueSave, pool: Pool): { title: string; dateline: string; stories: Story[] } {
  const st = save.season;
  const clubs = new Map(save.clubs.map((c) => [c.id, c]));
  const nm = (id: string) => clubs.get(id)?.name ?? "?";
  const player = (id: string) => { const c = pool.byId.get(cardIdOf(id)); return c ? cardLabel(c) : "?"; };
  // The game day last played, as the Season page counts it (`next` counts games, not days).
  const post = save.phase === "build" ? undefined : save.post;
  const day = post?.state.games.at(-1)?.day ?? st?.games.at(-1)?.day ?? 0;
  const n = save.seasonNo ?? 1;
  const rng = new Rng(`${save.seed}|paper|${n}|${day}`);
  const say = (...xs: string[]) => xs[Math.floor(rng.next() * xs.length)]!;
  const out: Story[] = [];
  const rows = st ? table(st) : [];
  const played = rows.length ? rows.reduce((s, r) => s + r.w + r.l + r.t, 0) / rows.length : 0;
  const total = save.settings.season.games || 7;

  // --- Front page -----------------------------------------------------------
  const champ = post?.champion !== undefined ? save.clubs[post.champion] : undefined;
  const rec = (id: string) => { const r = rows.find((x) => x.club === id); return r && r.w + r.l ? `${r.w}-${r.l}` : ""; };
  const round = (r: number) => roundLabel(save.settings.playoffs.rounds.length, r).toLowerCase();
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
  // One series in the playoffs, told by its last game (D-200).
  const seriesStory = (x: SeriesState, section: Section): Story => {
    const A = save.clubs[x.a]!, B = save.clubs[x.b]!, last = post!.state.games[x.games.at(-1)!]!;
    const hi = Math.max(last.homeRuns, last.awayRuns), lo = Math.min(last.homeRuns, last.awayRuns);
    const [w, l] = last.homeRuns > last.awayRuns ? [last.home, last.away] : [last.away, last.home];
    const [top, low] = x.winsA >= x.winsB ? [A, B] : [B, A], score = `${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}`;
    const next = nextPostGames(save).find((y) => y.series === x), how = walkOff(last) ? "A walk-off. " : last.innings > 9 ? `In ${last.innings} innings. ` : "";
    const state = x.winner !== undefined ? `The ${top.name} win the ${round(x.round)}, ${score}, and the ${low.name} go home.`
      : x.winsA === x.winsB ? `The ${round(x.round)} is tied at ${x.winsA}.` : `The ${top.name} lead the ${round(x.round)}, ${score}.`;
    return { id: `series-${x.round}-${x.a}-${x.b}`, section, clubs: [A.id, B.id], head: `${nm(w)} ${hi}, ${nm(l)} ${lo}`, deck: `${how}${state}${next ? ` Game ${next.game} is at ${townOf(save.clubs[next.home]!)}.` : ""}` };
  };
  if (save.phase === "done" && champ) {
    const path = post!.series.filter((x) => x.winner === post!.champion).map((x) => `the ${save.clubs[x.a === post!.champion ? x.b : x.a]!.name} ${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)}`);
    out.push({ id: "champ", section: "front", clubs: [champ.id], head: `${champ.name.toUpperCase()} WIN IT ALL`, deck: `${rec(champ.id) ? `${rec(champ.id)} in the regular season. ` : ""}They beat ${list(path)} to take season ${n} of ${save.name}.` });
  } else if (save.phase === "done" && rows[0]) {
    out.push({ id: "champ", section: "front", clubs: [rows[0].club], head: `${nm(rows[0].club).toUpperCase()} WIN THE PENNANT`, deck: `${rec(rows[0].club)}${rows[1] ? `, ${rows[1].gb ? `${games(rows[1].gb)} ahead of` : "level with"} the ${nm(rows[1].club)}` : ""}.` });
  } else if (save.phase === "post" && post) {
    const now = post.series.filter((x) => x.round === post.round), started = now.filter((x) => x.games.length);
    // The latest game leads, a series won before one still going; else who meets whom.
    const lead = [...started].sort((x, y) => (post.state.games[y.games.at(-1)!]!.day - post.state.games[x.games.at(-1)!]!.day) || +(y.winner !== undefined) - +(x.winner !== undefined) || Math.min(x.seedA, x.seedB) - Math.min(y.seedA, y.seedB))[0];
    if (lead) {
      out.push(seriesStory(lead, "front"));
      for (const x of started) if (x !== lead) out.push(seriesStory(x, "october"));
    } else {
      const meet = now.map((x) => { const say1 = (i: number, seed: number) => `No. ${seed} ${save.clubs[i]!.name}${rec(save.clubs[i]!.id) ? ` (${rec(save.clubs[i]!.id)})` : ""}`; return `${say1(x.b, x.seedB)} at ${say1(x.a, x.seedA)}`; });
      out.push({ id: "post", section: "front", clubs: now.flatMap((x) => [save.clubs[x.a]!.id, save.clubs[x.b]!.id]), head: post.round ? `The ${round(post.round)} ${now.length > 1 ? "matchups are" : "is"} set` : say("October is here", "The playoffs are on", "Every game matters now"), deck: `${meet.join("; ")}. Best of ${now[0]?.bestOf ?? 7}.` });
    }
  } else if (save.phase === "build" || !played) {
    const pay = save.clubs.map((c) => ({ c, pay: Object.values(c.slots).reduce((s, id) => s + (pool.byId.get(id)?.salary ?? 0), 0), size: Object.keys(c.slots).length }))
      .filter((x) => x.size > 0).sort((a, b) => b.pay - a.pay);
    // The champions are the story of a second spring (D-205).
    const won = clubs.get(save.history?.at(-1)?.champion ?? "")?.name;
    out.push({ id: "spring", section: "front", clubs: [], head: n > 1 ? (won ? say(`Season ${n}: who can catch the ${won}?`, `${won} open camp as champions`, `Season ${n}: the ${won} defend their title`) : `Season ${n}: spring training opens`) : say("Spring training opens", "Pitchers and catchers report"), deck: `${pay[0] ? `The ${pay[0].c.name} have spent the most so far, $${pay[0].pay.toFixed(1)}M on ${plural(pay[0].size, "player")}.` : "Every club is still building."}${save.phase === "build" && save.opening ? ` Opening Day is ${dayWords(save.opening.at)}.` : ""}` });
  } else if (rows.length > 1) {
    // The biggest news of the last few days, else the race the best club leads (D-205). Every other race has its own story.
    const big = seasonNews(save).find((x) => x.big && x.day >= day - 2), star = starStory(save, pool, day);
    const lead = racesOf(save).map((x) => raceStory(save, st!, x, say)).filter((x) => x !== null).sort((x, y) => rows.findIndex((r) => r.club === x.clubs[0]) - rows.findIndex((r) => r.club === y.clubs[0]));
    if (star) out.push({ id: "star", section: "front", ...star });
    else if (big) {
      // The leader's own race goes under it; any other news stands alone, as the race has its own story below.
      const c = big.clubs.length === 1 ? lead.find((x) => x.clubs[0] === big.clubs[0]) : undefined;
      out.push({ id: "big", section: "front", clubs: big.clubs, head: big.text.replace(/\.$/, ""), ...(c ? { deck: c.deck } : {}), day: big.day });
    }
    lead.forEach((x, i) => out.push({ ...x, section: !i && !big && !star ? "front" : "race" }));
  }

  // Series already decided: earlier rounds in the playoffs, all of them once it's over.
  if (post && save.phase !== "season") for (const x of [...post.series].reverse()) {
    if (x.winner === undefined || (save.phase === "post" && x.round === post.round)) continue;
    const W = save.clubs[x.winner]!, L = save.clubs[x.winner === x.a ? x.b : x.a]!;
    out.push({ id: `won-${x.round}-${x.a}-${x.b}`, section: "october", clubs: [W.id, L.id], head: `${W.name} beat the ${L.name}`, deck: `${Math.max(x.winsA, x.winsB)}-${Math.min(x.winsA, x.winsB)} in the ${round(x.round)}.` });
  }

  // --- The race: streaks and the bottom ---------------------------------------
  if (played >= 5 && save.phase === "season") {
    // Behind in its own race, as the standings have it (D-205).
    const back = (id: string) => { const race = racesOf(save).find((x) => x.clubs.includes(id)); return table(st!, (x) => !race || race.clubs.includes(x)).find((r) => r.club === id)?.gb ?? 0; };
    const last = rows[rows.length - 1]!, cellar = played >= 20 && last.w + last.l > 0 && last.w / (last.w + last.l) < 0.4;
    // A season like that costs a CPU club's skipper the job (`letGo` in skippers.ts).
    const skipper = cellar && played >= total / 2 ? skipperOf(save, clubs.get(last.club)!, pool) : null;
    const bottom = `${last.w}-${last.l}, ${games(back(last.club))} back.${skipper ? ` Skipper ${skipper} may not be around for the next one.` : ""}`;
    const hot = rows.map((r) => ({ r, s: streakOf(r.last) })).filter((x) => x.s[1] >= 5).sort((p, q) => q.s[1] - p.s[1]);
    for (const { r, s } of hot.slice(0, 3)) {
      out.push(s[0] === "W"
        ? { id: `hot-${r.club}`, section: "race", clubs: [r.club], head: say(`${nm(r.club)} have won ${s[1]} straight`, `${nm(r.club)} can't lose: ${s[1]} in a row`), deck: `Now ${r.w}-${r.l}.` }
        : { id: `cold-${r.club}`, section: "race", clubs: [r.club], head: say(`${nm(r.club)} drop ${s[1]} straight`, `The skid reaches ${s[1]} for the ${nm(r.club)}`), deck: cellar && r === last ? `Now ${bottom}` : `Now ${r.w}-${r.l}.` });
    }
    // One story a club: a skid at the bottom has already said it.
    if (cellar && !out.some((x) => x.id === `cold-${last.club}`)) out.push({ id: "cellar", section: "race", clubs: [last.club], head: `Long season for the ${nm(last.club)}`, deck: bottom });
  }

  // --- Stars: award races, leaders, players beating their card ------------------
  if (st && played >= Math.min(15, total * 0.15) && st.games.length) {
    const a = analyze(save, st, pool);
    const rc = races(a, 2);
    const mvp = rc.find((r) => r.title === "Most Valuable Player")?.rows ?? [];
    const cy = rc.find((r) => r.title === "Cy Young")?.rows ?? [];
    const done = save.phase !== "season";
    if (mvp[0]) out.push({ id: "mvp", section: "stars", clubs: [mvp[0].club], head: done ? `${player(mvp[0].id)} wins the MVP` : say(`${player(mvp[0].id)} leads the MVP race`, `MVP watch: ${player(mvp[0].id)}`), deck: `${mvp[0].line} for the ${nm(mvp[0].club)}.${mvp[1] ? ` ${player(mvp[1].id)} of the ${nm(mvp[1].club)} is ${done ? "second" : "next"}.` : ""}` });
    if (cy[0] && cy[0].id === mvp[0]?.id) out[out.length - 1]!.head = done ? `${player(cy[0].id)} wins the MVP and the Cy Young` : `${player(cy[0].id)} leads the MVP and Cy Young races`;
    else if (cy[0]) out.push({ id: "cy", section: "stars", clubs: [cy[0].club], head: done ? `${player(cy[0].id)} wins the Cy Young` : `${player(cy[0].id)} out front for the Cy Young`, deck: `${cy[0].line} for the ${nm(cy[0].club)}.` });
    const q = a.bat.filter((b) => b.t.PA >= a.lg.qPa);
    const top = <T,>(xs: T[], f: (x: T) => number) => xs.reduce<T | undefined>((m, x) => (m === undefined || f(x) > f(m) ? x : m), undefined);
    const hr = top(a.bat, (b) => b.t.HR), ba = top(q, (b) => b.avg);
    const qp = a.pit.filter((p) => p.t.outs >= a.lg.qOuts);
    const low = top(qp, (p) => -p.era), k = top(a.pit, (p) => p.t.SO);
    const leaders = [
      hr && hr.t.HR > 0 ? `HR: ${player(hr.id)}, ${hr.t.HR}` : "",
      ba ? `AVG: ${player(ba.id)}, ${r3(ba.avg)}` : "",
      low ? `ERA: ${player(low.id)}, ${low.era.toFixed(2)}` : "",
      k && k.t.SO > 0 ? `K: ${player(k.id)}, ${k.t.SO}` : "",
    ].filter(Boolean);
    if (leaders.length) out.push({ id: "leaders", section: "stars", clubs: [], head: "League leaders", deck: leaders.join(" · ") });
    // Playing above (or below) his card: this league's OPS+ against his real season's.
    const real = a.bat.filter((b) => b.realOpsPlus !== undefined && !b.card?.dyn && b.t.PA >= a.lg.qPa * 0.6);
    const up = top(real, (b) => b.opsPlus - b.realOpsPlus!), down = top(real, (b) => b.realOpsPlus! - b.opsPlus);
    if (up && up.opsPlus - up.realOpsPlus! >= 30) out.push({ id: `up-${up.id}`, section: "stars", clubs: [up.club], head: done ? `${player(up.id)} beat his card` : say(`${player(up.id)} is better than his card`, `Breakout: ${player(up.id)}`), deck: `${aNum(Math.round(up.opsPlus))} OPS+ for the ${nm(up.club)}, against ${Math.round(up.realOpsPlus!)} in his real season.` });
    if (down && down.realOpsPlus! - down.opsPlus >= 35) out.push({ id: `down-${down.id}`, section: "stars", clubs: [down.club], head: done ? `${player(down.id)} never got going` : `What's wrong with ${player(down.id)}?`, deck: `${aNum(Math.round(down.opsPlus))} OPS+ for the ${nm(down.club)}, against ${Math.round(down.realOpsPlus!)} in his real season.` });
  }

  // --- Transactions ------------------------------------------------------------
  // Only moves that happened: accepted trades, and releases, signings and won claims this copy carried out (a note on one is why it didn't).
  const did = new Set(save.done ?? []);
  const tx = (save.tx ?? []).filter((t) => t.kind === "trade" ? t.status === "accepted" : did.has(t.id) && !t.note && !isHalf(t) && (t.kind !== "claim" || t.status === "won"));
  const room = (t: { drop?: string }) => (t.drop ? { deck: `${player(t.drop)} makes way.` } : {});
  // What one side of a trade gets: its players, and the cash sent its way ($M).
  const side = (ids: string[], cash: number) => [...ids.map(player), ...(cash > 0 ? [`$${cash}M`] : [])].join(", ") || "nothing";
  for (const t of tx.slice(-8).reverse()) {
    if (t.kind === "trade") out.push({ id: t.id, section: "moves", day: t.day, clubs: [t.from, t.to], head: `${nm(t.from)} and ${nm(t.to)} make a deal`, deck: `${nm(t.from)} get ${side(t.get, -t.cash)}; ${nm(t.to)} get ${side(t.give, t.cash)}.` });
    else if (t.kind === "sign") out.push({ id: t.id, section: "moves", day: t.day, clubs: [t.club], head: `${nm(t.club)} sign ${player(t.card)}`, ...room(t) });
    else if (t.kind === "claim") out.push({ id: t.id, section: "moves", day: t.day, clubs: [t.club], head: `${nm(t.club)} claim ${player(t.card)} off waivers`, ...room(t) });
    else out.push({ id: t.id, section: "moves", day: t.day, clubs: [t.club], head: `${nm(t.club)} release ${player(t.card)}` });
  }

  // --- A dynasty's offseason (D-163) ------------------------------------------
  const dr = save.dyn?.draft;
  if (dr && dr.season === n) {
    const first = dr.picks.findIndex((x) => !!x);
    if (first >= 0) {
      const c = pool.byId.get(dr.picks[first]!);
      const pot = save.dyn?.potential?.[dr.picks[first]!];
      if (c) out.push({ id: "pick1", section: "offseason", clubs: [dr.order[first]!], head: `${nm(dr.order[first]!)} take ${c.name} first`, deck: `${c.pit ? (c.pit.startOuts ? "A starter" : "A reliever") : `A ${c.pos}`}, ${c.age}${pot ? `, scouted at a ${pot} ceiling` : ""}. ${plural(dr.picks.filter(Boolean).length, "prospect")} drafted so far.` });
    } else out.push({ id: "class", section: "offseason", clubs: [dr.order[0]!], head: `Rookie draft: the ${nm(dr.order[0]!)} are on the clock`, deck: `${plural(dr.class.length, "prospect")}, ${plural(Math.round(dr.order.length / Math.max(1, save.clubs.length)), "round")}.` });
  }
  // The winter's class in the Hall of Fame (D-207).
  const into = (save.hall ?? []).filter((h) => h.season === n - 1);
  if (into.length && (save.phase === "build" || played < 10)) {
    const names = list(into.map((h) => h.name));
    out.push({ id: "hall", section: "offseason", clubs: into.map(hallClub), head: say(`${names} ${into.length > 1 ? "go" : "goes"} into the Hall of Fame`, `Bronze for ${names}`), deck: into.map((h) => `${h.name}, ${nm(hallClub(h))}: ${h.line}`).join(" ") });
  }
  const gone = save.dyn?.retired ?? [];
  if (gone.length && (save.phase === "build" || played < 10)) out.push({ id: "retired", section: "offseason", clubs: [], head: `${plural(gone.length, "player")} retire`, deck: `${gone.slice(0, 6).join("; ")}${gone.length > 6 ? `; and ${gone.length - 6} more` : ""}.` });

  // --- Rivalries (D-183): the next rivalry series, the last rivalry game, the hottest feud. One story a pair, two managers' clubs first (D-204) ---
  const hotList = rivalries(save).filter((r) => r.tier && flagged(save, r)).sort((x, y) => pull(save, y) - pull(save, x));
  if (hotList.length) {
    const told = new Set<string>();
    const isRival = (x: { away: string; home: string }) => { const r = rivalryOf(save, x.home, x.away); return r && flagged(save, r) ? r : undefined; };
    const pickOf = <T extends { away: string; home: string }>(xs: T[]): T | undefined => {
      const fresh = xs.filter((x) => { const r = isRival(x); return !!r && !told.has(r.key); });
      return fresh.find((x) => clubs.get(x.away)?.human && clubs.get(x.home)?.human) ?? fresh[0];
    };
    const sched = st && save.phase === "season" ? st.schedule.slice(st.next, st.next + save.clubs.length * 3).map((x) => ({ day: x.day, away: st.clubs[x.away]!, home: st.clubs[x.home]! })) : [];
    const up = pickOf(sched);
    if (up) {
      const r = isRival(up)!, met = r.all.w + r.all.l > 0;
      told.add(r.key);
      out.push({ id: `rv-up-${up.home}-${up.away}`, section: "rivals", clubs: [up.home, up.away], head: say(`Rivalry week: the ${nm(up.home)} host the ${nm(up.away)}`, `${r.name} ${met ? "resumes" : "opens"} on day ${up.day + 1}`), deck: `${r.tier}. ${met ? `All time, the ${nm(up.home)} are ${r.all.w}-${r.all.l} against them.` : "They've never met."}${r.reasons[0] ? ` ${r.reasons[0]}.` : ""}` });
    }
    const last = pickOf([...(st?.games ?? []), ...(post?.state.games ?? [])].reverse().slice(0, save.clubs.length).filter((x) => x.homeRuns !== x.awayRuns));
    if (last) {
      const hw = last.homeRuns > last.awayRuns;
      const [w, l] = hw ? [last.home, last.away] : [last.away, last.home];
      const r = rivalryOf(save, w, l)!;
      told.add(r.key);
      out.push({ id: `rv-last-${last.day}-${w}`, section: "rivals", clubs: [w, l], head: say(`${nm(w)} take one in ${inLine(r.name)}`, `${nm(w)} ${Math.max(last.homeRuns, last.awayRuns)}, ${nm(l)} ${Math.min(last.homeRuns, last.awayRuns)}`), deck: `${walkOff(last) ? "A walk-off. " : ""}${r.now.w}-${r.now.l} against the ${nm(l)} this season.` });
    }
    const top = hotList.find((r) => !told.has(r.key));
    if (top) {
      const A = save.clubs[top.a]!, B = save.clubs[top.b]!;
      out.push({ id: `rv-top-${top.key}`, section: "rivals", clubs: [A.id, B.id], head: `${top.name}: ${top.tier!.toLowerCase()}`, deck: `${top.reasons.slice(0, 2).join(". ")}. ${top.all.w + top.all.l ? `All time, ${A.name} ${top.all.w}, ${B.name} ${top.all.l}.` : "They've yet to meet."}` });
    }
  }

  // --- Around the league: every club's local paper ------------------------------
  const week = Math.floor(day / 7);
  const used = new Set<string>();
  for (const c of save.clubs) {
    const h = headline(c, situation(save, c), `${n}|${week}`, used);
    out.push({ id: `local-${c.id}`, section: "local", clubs: [c.id], head: h.head, byline: paperName(save, c) });
  }

  // --- The wire ----------------------------------------------------------------
  const otd = onThisDate(save, save.phase === "season" ? day : 0);
  if (otd && (save.phase === "season" || save.phase === "build")) out.push({ id: `otd-${otd.season}-${otd.day}`, section: "wire", clubs: [], head: `${otd.day === 0 ? "On Opening Day" : "On this date"} in season ${otd.season}: ${otd.text}`, ...(save.phase === "build" ? {} : { day: otd.day }) });
  const led = out.find((x) => x.id === "big"), stars = out.some((x) => x.id === "star");
  // What's on the front page isn't on the wire under it as well.
  const wire = seasonNews(save), spring = springNews(save, wire);
  wire.filter((x) => (!led || x.day !== led.day || x.text.replace(/\.$/, "") !== led.head) && !(stars && /^The All-Star (Game:|teams)/.test(x.text))).slice(0, 30).forEach((x, i) => out.push({ id: `wire-${i}`, section: "wire", clubs: x.clubs, head: x.text, kind: x.kind, ...(spring.has(x) ? {} : { day: x.day }) }));

  const phase = save.phase === "build" ? "Spring" : save.phase === "post" ? roundLabel(save.settings.playoffs.rounds.length, post?.round ?? 0) : save.phase === "done" ? "Final" : `Day ${day + 1}`;
  return { title: `The ${save.name} Daily`, dateline: `Season ${n} · ${phase}`, stories: out };
}
