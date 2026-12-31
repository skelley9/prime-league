/**
 * What a person missed (D-195). A league with friends plays while nobody is
 * looking, so the Season page opens with it: their club's games since they
 * last looked at this league on this device, where that leaves the club and
 * where it stood before, how the friends did, and what happened to the club.
 * Days a person plays by hand get the same card, for the stretch just played.
 */
import type { GameSummary } from "@prime/season";
import { table } from "@prime/season";
import { homeClub, mineIds } from "../online/merge.js";
import { roundLabel, type StoredGame } from "./league.js";
import { seasonNews, type LeagueSave } from "./model.js";
import { gameDay, TAKEN_BACK } from "./moves.js";
import { fmtIp } from "./format.js";
import { theDiv, divOf, walkOff } from "./rivals.js";

/** How far a league had been followed: the season, its games, its playoff games and the newest line on the wire. */
export interface Mark { n: number; g: number; p: number; top?: string }

const tag = (x: { day: number; text: string }) => `${x.day}|${x.text.slice(0, 90)}`;
export const markOf = (s: LeagueSave): Mark => ({ n: s.seasonNo ?? 1, g: s.season?.games.length ?? 0, p: s.post?.state.games.length ?? 0, ...(s.news[0] ? { top: tag(s.news[0]) } : {}) });

export interface MissedGame { key: string; day: number; vs: string; home: boolean; us: number; them: number; note: string }
export interface Missed {
  club: string;
  /** First and last game day of the stretch (0-based), of the regular season or the playoffs. */
  days: [number, number];
  w: number;
  l: number;
  games: MissedGame[];
  /** Where the club stands now, in words. */
  stand: string;
  friends: { who: string; w: number; l: number }[];
  /** What happened to the club: trades, claims, injuries, big days. Newest first. */
  lines: string[];
}

const ORD = ["th", "st", "nd", "rd"];
const nth = (n: number) => `${n}${(n % 100 > 10 && n % 100 < 14 ? "th" : ORD[n % 10]) ?? "th"}`;
/** Games back, the way a paper prints it: 4½. */
const half = (x: number) => (x % 1 ? `${Math.floor(x) || ""}½` : String(x));
const back = (lead: { w: number; l: number }, me: { w: number; l: number }) => ((lead.w - me.w) + (me.l - lead.l)) / 2;

/** Everything since `from`, or null when this person's club hasn't played since. `name` names a card. */
export function missed(save: LeagueSave, uid: string | null | undefined, from: Mark, name: (id: string) => string): Missed | null {
  const st = save.season, i = homeClub(save, uid), c = save.clubs[i];
  if (!st || !c || !mineIds(save, uid).has(c.id)) return null;
  const rows = [
    ...st.games.slice(from.g).map((x, k) => ({ x, key: `${save.id}:r:${from.g + k}` })),
    ...(save.post?.state.games ?? []).slice(from.p).map((x, k) => ({ x, key: `${save.id}:p:${from.p + k}` })),
  ];
  const won = (x: GameSummary, id: string) => (x.homeRuns === x.awayRuns ? 0 : (x.homeRuns > x.awayRuns) === (x.home === id) ? 1 : -1);
  const tally = (id: string) => {
    let w = 0, l = 0;
    for (const { x } of rows) { if (x.home !== id && x.away !== id) continue; const r = won(x, id); if (r > 0) w++; else if (r < 0) l++; }
    return { w, l };
  };
  const games = rows.filter(({ x }) => x.home === c.id || x.away === c.id).map(({ x, key }): MissedGame => {
    const home = x.home === c.id;
    return { key, day: x.day, vs: home ? x.away : x.home, home, us: home ? x.homeRuns : x.awayRuns, them: home ? x.awayRuns : x.homeRuns, note: walkOff(x) ? "walk-off" : x.innings > 9 ? `${x.innings} innings` : "" };
  });
  if (!games.length) return null;

  // The race: the club's division (or the whole league), now and at the mark.
  const d = divOf(save, i), at = (id: string) => save.clubs.findIndex((x) => x.id === id);
  const now = table(st, d < 0 ? undefined : (id) => divOf(save, at(id)) === d);
  const me = now.find((r) => r.club === c.id);
  let stand = "";
  const series = save.post?.series.filter((x) => x.a === i || x.b === i).at(-1);
  if (series) {
    const us = series.a === i ? series.winsA : series.winsB, them = series.a === i ? series.winsB : series.winsA;
    const need = Math.floor(series.bestOf / 2) + 1, foe = save.clubs[series.a === i ? series.b : series.a]!.name;
    const round = roundLabel(save.settings.playoffs.rounds.length, series.round);
    const last = series.round === save.settings.playoffs.rounds.length - 1;
    stand = us >= need ? (last ? `Champions! They beat the ${foe} ${us}-${them} in the ${round}.` : `They won the ${round} ${us}-${them} over the ${foe}.`)
      : them >= need ? `Out of the playoffs: the ${foe} took the ${round} ${them}-${us}.`
      : us + them ? `${us > them ? `Up ${us}-${them} on` : us < them ? `Down ${us}-${them} to` : `Tied ${us}-${us} with`} the ${foe} in the ${round}, first to ${need}.`
      : `${series.round ? "They're through." : me && me.w + me.l ? `${me.w}-${me.l}, the No. ${series.a === i ? series.seedA : series.seedB} seed.` : ""} The ${round} is next: the ${foe}, first to ${need}.`.trim();
  } else if (save.post?.seeds.includes(i) && me) {
    stand = `${me.w}-${me.l}, the No. ${save.post.seeds.indexOf(i) + 1} seed. They sit out the first round.`;
  } else if (me) {
    const where = d < 0 ? "the league" : theDiv(save, d), gb = back(now[0]!, me);
    const was = new Map(now.map((r) => [r.club, { w: 0, l: 0 }]));
    for (const x of st.games.slice(0, from.g)) for (const id of [x.home, x.away]) { const r = was.get(id), v = won(x, id); if (r && v > 0) r.w++; else if (r && v < 0) r.l++; }
    const pct = (r: { w: number; l: number }) => (r.w + r.l ? r.w / (r.w + r.l) : 0);
    const then = from.g ? back([...was.values()].sort((a, b) => pct(b) - pct(a))[0]!, was.get(c.id)!) : null;
    const above = now.filter((r) => r.pct > me.pct).length, level = now.some((r) => r !== me && r.pct === me.pct);
    const up = !above && !level && now[1] ? back(me, now[1]) : 0;
    const row = st.standings.find((r) => r.club === c.id), run = row ? streak(row.last) : null;
    stand = `${save.phase === "season" ? `${me.w}-${me.l} now` : `Finished ${me.w}-${me.l}`}, ${level ? "tied for " : ""}${nth(above + 1)} in ${where}${up > 0 ? ` by ${half(up)}` : gb > 0 ? `, ${half(gb)} back` : ""}`
      + `${then !== null && then > 0 && then !== gb ? ` (was ${half(then)} back)` : ""}.${run ? ` ${run}` : ""}`;
  }

  const several = new Map<string, number>();
  for (const x of save.clubs) if (x.uid) several.set(x.uid, (several.get(x.uid) ?? 0) + 1);
  const friends = !save.online ? [] : save.clubs.filter((x) => x.uid && x.uid !== uid).map((x) => ({ who: several.get(x.uid!)! > 1 ? `${x.manager} (${x.abbr})` : x.manager, ...tally(x.id) }))
    .filter((x) => x.w + x.l > 0).sort((a, b) => (b.w - b.l) - (a.w - a.l));

  // The club's own news since then. Its manager's own signings and releases are no news to them, and a series has its line above.
  const news = seasonNews(save), seen = from.top ? news.findIndex((x) => tag(x) === from.top) : -1, before = from.g ? st.games[from.g - 1]!.day : -1;
  const wire = seen >= 0 ? news.slice(0, seen) : news.filter((x) => x.day > before);
  const lines = wire.filter((x) => x.clubs.includes(c.id) && x.kind !== "game" && !/^The .+ (sign|release) |^CHAMPIONS!|^The regular season is over|win the .+ over the /.test(x.text)).map((x) => x.text);
  // A claim that lost leaves no line on the wire.
  const start = from.g ? st.schedule[from.g]?.day ?? 0 : 0, today = gameDay(save);
  for (const t of save.tx ?? []) {
    if (t.kind !== "claim" || t.club !== c.id || t.status !== "lost" || t.note === TAKEN_BACK) continue;
    const let_go = (save.tx ?? []).find((x) => x.kind === "release" && x.card === t.card)?.day ?? t.day;
    if (let_go + 2 > start && let_go + 2 <= today) lines.push(`Your claim on ${name(t.card)} fell through. ${t.note ?? ""}`.trim());
  }
  return { club: c.name, days: [games[0]!.day, games.at(-1)!.day], ...tally(c.id), games, stand, friends, lines: [...new Set(lines)].map((x) => x.replace(`The ${c.name} claim `, "You claimed ")) };
}

/** Four or more in a row, either way. */
function streak(last: string[]): string | null {
  let n = 0;
  for (let k = last.length - 1; k >= 0 && last[k] === last.at(-1); k--) n++;
  // The standings keep the last ten: a full run is ten or more.
  return n < 4 ? null : last.at(-1) === "W" ? `${n >= 10 ? "Ten or more" : n} straight wins.` : last.at(-1) === "L" ? `${n >= 10 ? "Ten or more" : n} straight losses.` : null;
}

export interface Star { id: string; pit: boolean; line: string }
/** The club's best player over these games: linear weights for the bats, runs kept off the board for the arms. */
export function starOf(games: Pick<StoredGame, "summary" | "box">[], club: string): Star | null {
  const bat = new Map<string, { AB: number; H: number; D: number; T: number; HR: number; BB: number; RBI: number }>(), pit = new Map<string, { outs: number; H: number; R: number; SO: number; G: number }>();
  for (const g of games) {
    const side = g.summary.home === club ? g.box.home : g.summary.away === club ? g.box.away : null;
    if (!side) continue;
    for (const b of side.batting) {
      const t = bat.get(b.id) ?? { AB: 0, H: 0, D: 0, T: 0, HR: 0, BB: 0, RBI: 0 };
      t.AB += b.AB; t.H += b.H; t.D += b["2B"]; t.T += b["3B"]; t.HR += b.HR; t.BB += b.BB + b.HBP; t.RBI += b.RBI;
      bat.set(b.id, t);
    }
    for (const p of side.pitching) {
      const t = pit.get(p.id) ?? { outs: 0, H: 0, R: 0, SO: 0, G: 0 };
      t.outs += p.outs; t.H += p.H; t.R += p.R; t.SO += p.SO; t.G++;
      pit.set(p.id, t);
    }
  }
  let best: (Star & { v: number }) | null = null;
  // A number and its unit stay on one line.
  const some = (n: number, what: string) => (n ? [n === 1 ? what : `${n}\u00a0${what}`] : []);
  for (const [id, b] of bat) {
    const v = 0.47 * (b.H - b.D - b.T - b.HR) + 0.77 * b.D + 1.05 * b.T + 1.4 * b.HR + 0.32 * b.BB - 0.27 * (b.AB - b.H);
    if (!best || v > best.v) best = { id, pit: false, v, line: [`${b.H} for ${b.AB}`, ...some(b.HR, "HR"), ...(b.HR ? [] : [...some(b.T, "triple"), ...some(b.D, "double")]), ...some(b.RBI, "RBI"), ...some(b.BB, "BB")].slice(0, 4).join(", ") };
  }
  for (const [id, p] of pit) {
    const v = (p.outs / 27) * 4.6 - p.R;
    if (!best || v > best.v) best = { id, pit: true, v, line: `${p.outs % 3 ? fmtIp(p.outs) : p.outs / 3}\u00a0IP, ${p.H}\u00a0H, ${p.R}\u00a0R, ${p.SO}\u00a0K${p.G > 1 ? ` in ${p.G}\u00a0games` : ""}` };
  }
  return best && best.v > 0.5 ? { id: best.id, pit: best.pit, line: best.line } : null;
}

// --- What this device has seen ------------------------------------------------

const KEY = "pl-mark";
type How = "away" | "played";
const visits = new Map<string, { mark: Mark; how: How }>();
const kept = (): Record<string, Mark> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Mark>; } catch { return {}; } };

/** Where this visit started: what this device had seen of the league before it. A league it never saw starts from now. */
export function visitOf(save: LeagueSave): { mark: Mark; how: How } {
  const now = markOf(save);
  let v = visits.get(save.id);
  if (!v) visits.set(save.id, (v = { mark: kept()[save.id] ?? now, how: "away" }));
  // A new season starts from its Opening Day; a copy older than what was seen starts from itself.
  if (v.mark.n < now.n) visits.set(save.id, (v = { mark: { n: now.n, g: 0, p: 0 }, how: v.how }));
  else if (v.mark.n > now.n || v.mark.g > now.g || v.mark.p > now.p) visits.set(save.id, (v = { mark: now, how: v.how }));
  return v;
}

/** This person has seen the league as it is now: their next visit starts from here. */
export function saw(save: LeagueSave) {
  const all = kept(), m = markOf(save), was = all[save.id];
  if (was && was.n === m.n && was.g === m.g && was.p === m.p && was.top === m.top) return;
  delete all[save.id];
  const rest = Object.entries(all).slice(-59);
  try { localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(rest), [save.id]: m })); } catch { /* storage may be off: this visit still knows */ }
}
/** The first time a league is opened on this device, so its first games are news. */
export const met = (save: LeagueSave) => { if (!kept()[save.id]) saw(save); };
/** Start over from here: the card was read, or a stretch is about to be played by hand. */
export const startFrom = (save: LeagueSave, how: How) => { visits.set(save.id, { mark: markOf(save), how }); };
