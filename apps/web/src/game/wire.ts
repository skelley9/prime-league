/**
 * The wire (D-205): what a day's games are worth telling, a line each. Every
 * game puts forward what happened in it; the day adds the races, the streaks
 * and the season's round numbers; only the best few run. It used to print every
 * walk-off there was and little else, each one like the last.
 */
import type { GameResult, PbpEvent, TeamBox } from "@prime/engine";
import { nicknameOf } from "@prime/league";
import type { GameSummary, SeasonState } from "@prime/season";
import { inWords, nth } from "./format.js";
import type { ClubSave, LeagueSave, NewsItem } from "./model.js";
import { fates, gamesLeft, leadersNow, racesOf } from "./race.js";

/** A line, how much it is worth, and whether it is a player's day to remember. */
export interface Item extends NewsItem { s: number; feat?: true }
/** Below FLOOR isn't news; A_DAY lines at most, and whatever is worth ALWAYS. */
const FLOOR = 40, A_DAY = 3, ALWAYS = 85;
/** A player's day worth this much goes in the almanac, printed or not. */
const FEAT = 50;
/** What a person's club adds to a line: friends read about friends. */
const OURS = 15;

/** A club in a score: its nickname, or its whole name when two clubs share one. */
export function shortNames(save: LeagueSave): (c: ClubSave) => string {
  const n = new Map<string, number>();
  for (const c of save.clubs) n.set(nicknameOf(c.name), (n.get(nicknameOf(c.name)) ?? 0) + 1);
  return (c) => (n.get(nicknameOf(c.name)) === 1 ? nicknameOf(c.name) : c.name);
}

/** How a walk-off ended, from the play that scored the last run. */
function ending(e: PbpEvent | undefined, innings: number, who: (id: string) => string): { text: string; s: number } | null {
  if (!e) return null;
  const p = who(e.batter), at = `in the ${nth(innings)}`, ev = e.event;
  if (ev === "HR") return e.runs === 4 ? { text: `${p} ends it with a grand slam ${at}`, s: 25 } : { text: `${p} ends it with a home run ${at}`, s: 12 };
  const verb = ({ "1B": "singles in", "2B": "doubles in", "3B": "triples in", "1B:BUNT": "bunts in", SH: "squeezes in", "FC:BUNT": "squeezes in" } as Record<string, string>)[ev];
  const text = verb ? `${p} ${verb} the winner ${at}`
    : ev === "BB" || ev === "IBB" ? `${p} walks with the bases loaded to end it ${at}`
    : ev === "HBP" ? `${p} is hit with the bases loaded to end it ${at}`
    : ev === "ROE" ? `An error ends it ${at}`
    : ev === "WP" ? `A wild pitch ends it ${at}`
    : ev === "PB" ? `A passed ball ends it ${at}`
    : ev === "BK" ? `A balk ends it ${at}`
    : ev.startsWith("SB") ? `${p} steals home to end it ${at}`
    : ev === "SF" || ev === "OUT:FB" || ev === "OUT:LD" ? `${p} hits a fly ball deep enough to win it ${at}`
    : `${p} grounds in the winner ${at}`;
  return { text, s: ev === "ROE" || ev === "WP" || ev === "PB" || ev === "BK" || ev.startsWith("SB") ? 8 : 0 };
}

/** The most the winner trailed by, at the end of any half inning. */
function hole(g: GameSummary, r: GameResult): number {
  const a = r.away.lineScore, h = r.home.lineScore, home = g.homeRuns > g.awayRuns;
  let x = 0, y = 0, worst = 0;
  const look = () => { worst = Math.max(worst, home ? x - y : y - x); };
  for (let i = 0; i < Math.max(a.length, h.length); i++) { x += a[i] ?? 0; look(); y += h[i] ?? 0; look(); }
  return worst;
}

/** What one game puts forward: a line on how it went, if there is something to say, and a line for every player's big day in it. */
export function gameNews(g: GameSummary, r: GameResult, save: LeagueSave, who: (id: string) => string): { game: Item | null; stars: Item[] } {
  const club = (id: string) => save.clubs.find((c) => c.id === id)!, short = shortNames(save);
  const A = club(g.away), H = club(g.home), home = g.homeRuns > g.awayRuns, W = home ? H : A, L = home ? A : H;
  const ws = Math.max(g.homeRuns, g.awayRuns), ls = Math.min(g.homeRuns, g.awayRuns);
  const stars: Item[] = [], clubs = [A.id, H.id], score = `${short(W)} ${ws}, ${short(L)} ${ls}`;
  let game: Item | null = null;
  const how = (s: number, text: string) => { game = { day: g.day, kind: "game", clubs, text, s: s + (A.human || H.human ? OURS : 0) }; };
  const star = (s: number, c: ClubSave, text: string) => stars.push({ day: g.day, kind: s >= FEAT ? "milestone" : "game", clubs, text, s: s + (c.human ? OURS : 0), ...(s >= FEAT ? { feat: true as const } : {}) });

  // The game itself: one line, whichever says it best.
  if (ws !== ls) {
    const last = r.home.lineScore.length === r.innings ? r.home.lineScore[r.innings - 1] ?? 0 : 0;
    const walk = home && r.innings >= 9 && last > 0 && g.homeRuns - last <= g.awayRuns;
    const down = hole(g, r), from = down >= 5 ? `, from ${inWords(down)} down` : "";
    if (walk) {
      let e: PbpEvent | undefined;
      for (let i = (r.pbp?.length ?? 0) - 1; i >= 0 && !e; i--) if (r.pbp![i]!.runs > 0) e = r.pbp![i];
      const end = ending(e, r.innings, who);
      how(30 + (end?.s ?? 0) + (r.innings - 9) * 3 + (down >= 5 ? down * 5 : 0), `${end ? `${end.text}: ${score}` : `Walk-off: ${score}${r.innings > 9 ? `, in ${r.innings} innings` : ""}`}${from}.`);
    } else if (down >= 6) how(42 + (down - 6) * 12, `The ${W.name} come from ${inWords(down)} down to beat the ${L.name} ${ws}-${ls}.`);
    else if (r.innings >= 14) how(45 + (r.innings - 14) * 5, `It takes ${r.innings} innings: ${score}.`);
    else if (ws - ls >= 12) how(41 + (ws - ls - 12) * 4, `The ${W.name} ${["pound", "bury", "flatten", "maul"][(ws + ls) % 4]} the ${L.name} ${ws}-${ls}.`);
    else if (ws + ls >= 25) how(42 + (ws + ls - 25) * 3, `Nobody gets anybody out: ${score}.`);
  }

  for (const [bats, arms, me, them] of [[r.away, r.home, A, H], [r.home, r.away, H, A]] as [TeamBox, TeamBox, ClubSave, ClubSave][]) {
    const one = arms.pitching.length === 1 ? arms.pitching[0]! : undefined;
    if (!bats.hits) {
      const perfect = !bats.runs && !arms.errors && arms.pitching.every((p) => !p.BB && !p.HBP);
      if (perfect) star(140, them, `Perfect game! ${one ? `${who(one.id)} of the ${them.name} retires` : `The ${them.name} retire`} every one of the ${me.name}.`);
      else star(110, them, `No-hitter! ${one ? `${who(one.id)} of the ${them.name} holds` : `${inWords(arms.pitching.length).replace(/^./, (x) => x.toUpperCase())} ${nicknameOf(them.name)} hold`} the ${me.name} hitless.`);
    }
    for (const p of arms.pitching) {
      // A shutout he pitched by himself on three hits or fewer, and a pile of strikeouts.
      const few = p === one && !bats.runs && bats.hits <= 3 && r.innings >= 9 ? bats.hits : 0;
      const shut = few ? `shuts out the ${me.name} on ${few === 1 ? "one hit" : `${inWords(few)} hits`}` : "", s = [0, 80, 55, 41][few]!;
      if (p.SO >= 14) star(Math.max(s, 50 + (p.SO - 14) * 5) + (few ? 10 : 0), them, shut ? `${who(p.id)} strikes out ${p.SO} and ${shut}.` : `${who(p.id)} strikes out ${p.SO} for the ${them.name}.`);
      else if (few) star(s, them, `${who(p.id)} of the ${them.name} ${shut}.`);
    }
    for (const b of bats.batting) {
      const singles = b.H - b["2B"] - b["3B"] - b.HR, bits: [number, string][] = [];
      if (b.HR >= 3) bits.push([b.HR >= 4 ? 120 : 75, `hits ${inWords(b.HR)} home runs`]);
      if (singles > 0 && b["2B"] > 0 && b["3B"] > 0 && b.HR > 0) bits.push([90, "hits for the cycle"]);
      if (b.H >= 5) bits.push([b.H >= 6 ? 80 : 43, `goes ${b.H} for ${b.AB}`]);
      if (b.RBI >= 7) bits.push([55 + (b.RBI - 7) * 8, `drives in ${inWords(b.RBI)}`]);
      if (bits.length) star(Math.max(...bits.map((x) => x[0])) + 5 * (bits.length - 1), me, `${who(b.id)} ${bits.map((x) => x[1]).join(" and ")} for the ${me.name}.`);
    }
  }
  return { game, stars };
}

/** The season's round numbers. `first`: only the first man in the league to get there is news. */
const ROUND: { of: "bat" | "pit"; stat: string; at: number; s: number; first?: true; say: string }[] = [
  ...[[10, 41], [20, 45], [30, 50]].map(([at, s]) => ({ of: "bat" as const, stat: "HR", at: at!, s: s!, first: true as const, say: `to ${at} home runs` })),
  ...[[40, 55], [50, 85], [60, 130], [70, 150]].map(([at, s]) => ({ of: "bat" as const, stat: "HR", at: at!, s: s!, say: `hits home run No. ${at}` })),
  { of: "bat", stat: "RBI", at: 100, s: 48, first: true, say: "to drive in 100" },
  { of: "bat", stat: "RBI", at: 150, s: 85, say: "drives in run No. 150" },
  { of: "bat", stat: "H", at: 200, s: 65, say: "has his 200th hit" },
  { of: "bat", stat: "SB", at: 50, s: 45, first: true, say: "to steal 50" },
  { of: "bat", stat: "SB", at: 100, s: 100, say: "steals base No. 100" },
  { of: "pit", stat: "W", at: 15, s: 43, first: true, say: "to win 15" },
  { of: "pit", stat: "W", at: 20, s: 70, say: "wins his 20th" },
  { of: "pit", stat: "W", at: 25, s: 95, say: "wins his 25th" },
  { of: "pit", stat: "SO", at: 200, s: 45, first: true, say: "to 200 strikeouts" },
  { of: "pit", stat: "SO", at: 300, s: 90, say: "strikes out his 300th" },
  { of: "pit", stat: "SV", at: 40, s: 50, say: "saves his 40th" },
];

/** A club's run of wins or losses through its last game in `games`. */
export function runOf(games: GameSummary[], club: string): { won: boolean; n: number } | null {
  let won = false, n = 0;
  for (let k = games.length - 1; k >= 0; k--) {
    const g = games[k]!;
    if ((g.home !== club && g.away !== club) || g.homeRuns === g.awayRuns) continue;
    const w = (g.homeRuns > g.awayRuns) === (g.home === club);
    if (n && w !== won) break;
    won = w;
    n++;
  }
  return n ? { won, n } : null;
}

const plain = ({ s, feat: _f, ...x }: Item): NewsItem => (s >= ALWAYS ? { ...x, big: true } : x);

/**
 * The day's news, and the players' days the almanac keeps whether they ran or
 * not. `before` and `after` are the season around the day. Smallest story
 * first, so the newest line on the wire is the biggest.
 */
export function dayNews(save: LeagueSave, before: SeasonState, after: SeasonState, games: { g: GameSummary; r: GameResult }[], who: (id: string) => string): { news: NewsItem[]; feats: Item[] } {
  const day = games[0]?.g.day ?? 0, club = (id: string) => save.clubs.find((c) => c.id === id);
  const all: Item[] = games.flatMap(({ g, r }) => { const x = gameNews(g, r, save, who); return [...(x.game ? [x.game] : []), ...x.stars]; });
  const put = (s: number, kind: NewsItem["kind"], ids: string[], text: string) => all.push({ day, kind, clubs: ids, text, s: s + (ids.some((x) => club(x)?.human) ? OURS : 0) });

  for (const m of ROUND) {
    const was = before[m.of] as unknown as Record<string, Record<string, number> | undefined>, now = after[m.of] as unknown as Record<string, Record<string, number>>;
    const there = Object.keys(now).filter((id) => (now[id]![m.stat] ?? 0) >= m.at), fresh = there.filter((id) => (was[id]?.[m.stat] ?? 0) < m.at);
    if (m.first && (there.length !== 1 || !fresh.length)) continue;
    for (const id of fresh) {
      const c = club(id.slice(id.indexOf("@") + 1));
      if (c) put(m.s, m.s >= FEAT ? "milestone" : "game", [c.id], m.first ? `${who(id)} of the ${c.name} is the first ${m.say}.` : `${who(id)} ${m.say} for the ${c.name}.`);
    }
  }

  for (const { g } of games) for (const [id, foe] of [[g.home, g.away], [g.away, g.home]] as const) {
    const c = club(id), o = club(foe), now = runOf(after.games, id), was = runOf(before.games, id), score = `${Math.max(g.homeRuns, g.awayRuns)}-${Math.min(g.homeRuns, g.awayRuns)}`;
    if (!c || !o || !now) continue;
    if (now.won && now.n >= 10) put(60 + now.n, "game", [id], `The ${c.name} win again: ${now.n} in a row.`);
    else if (now.won && now.n === 7) put(50, "game", [id], `The ${c.name} have won seven in a row.`);
    if (!now.won && (now.n === 7 || now.n === 10 || now.n >= 13)) put(40 + now.n, "game", [id], `The ${c.name} lose again: ${inWords(now.n)} in a row.`);
    if (now.won && was && !was.won && was.n >= 7) put(40 + was.n, "game", [id, foe], `The ${c.name} beat the ${o.name} ${score}, their first win after ${inWords(was.n)} losses.`);
    const his = now.won ? runOf(before.games, foe) : null;
    if (his?.won && his.n >= 8) put(50 + his.n, "game", [id, foe], `The ${c.name} end the ${inWords(his.n)}-game winning streak of the ${o.name}.`);
  }

  // The races: who is in front, who is sure of it, and (people's clubs only) who is out of it.
  const then = fates(save, before), now = fates(save, after), left = gamesLeft(after), races = racesOf(save);
  const toPlay = (id: string) => { const n = left.get(id) ?? 0; return n ? `with ${n} ${n === 1 ? "game" : "games"} to play` : "in their last game"; };
  for (const c of save.clubs) {
    const f = now.get(c.id);
    if (!f || f === then.get(c.id)) continue;
    if (f === "won") put(200, "league", [c.id], `The ${c.name} clinch ${races.find((x) => x.clubs.includes(c.id))?.name ?? "first place"} ${toPlay(c.id)}.`);
    else if (f === "in") put(150, "league", [c.id], `The ${c.name} clinch a playoff spot ${toPlay(c.id)}.`);
    else if (c.human) put(90, "league", [c.id], `The ${c.name} are out of the race ${toPlay(c.id)}.`);
  }
  for (const x of leadersNow(save, after)) {
    const up = x.now && club(x.now), down = x.then && club(x.then);
    if (up && down && up !== down && now.get(up.id) !== "won") put(55, "game", [up.id, down.id], `The ${up.name} pass the ${down.name} for ${x.race === "first place" || x.race === "the pennant" ? "first" : `first in ${x.race}`}.`);
  }

  const best = all.filter((x) => x.s >= FLOOR).sort((a, b) => b.s - a.s);
  return { news: best.filter((x, i) => i < A_DAY || x.s >= ALWAYS).reverse().map(plain), feats: all.filter((x) => x.feat) };
}

/** A playoff game: every one of them is a story. How it went, then `state` (where the series stands), and the players' big days. */
export function postNews(g: GameSummary, r: GameResult, save: LeagueSave, who: (id: string) => string, state: string): NewsItem[] {
  const { game, stars } = gameNews(g, r, save, who), short = shortNames(save), club = (id: string) => save.clubs.find((c) => c.id === id)!;
  const [w, l] = g.homeRuns > g.awayRuns ? [g.home, g.away] : [g.away, g.home];
  const how = game?.text ?? `${short(club(w))} ${Math.max(g.homeRuns, g.awayRuns)}, ${short(club(l))} ${Math.min(g.homeRuns, g.awayRuns)}.`;
  return [{ day: g.day, kind: "game", clubs: [g.away, g.home], text: state ? `${how} ${state}` : how }, ...stars.filter((x) => x.feat).map(plain)];
}
