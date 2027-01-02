/**
 * The draft room (Standard's open draft): take as long as you like. Pick a
 * spot, search the whole pool, read the card, sign him; drop, swap and re-sign
 * until Opening Day. The cap bar and the checklist say what's left to do.
 */
import { ScoutLadder } from "../ui/ScoutLadder.js";
import { useMemo, useState } from "react";
import { isHitter, isPitcher, pacePa, paceOuts, STYLES, styleById, ORDER_STYLES, type Card, type Filters } from "@prime/draft";
import { useGame } from "../App.js";
import { runs, commissioner, homeClub } from "../online/merge.js";
import { inviteLink } from "../online/cloud.js";
import { canStart, cpuDraftsLast, fillClub, fillSplit, setSlot, updateClub } from "../game/league.js";
import { dateWords, dayWords, openSeason, timeWords } from "../game/opening.js";
import { siteNow } from "../game/version.js";
import { whose, type ClubSave } from "../game/model.js";
import { runLine } from "../game/skippers.js";
import { parkName } from "../game/parks.js";
import { books } from "../game/money.js";
import { forSlot, remedy, type Query } from "../game/browse.js";
import { clubCards, fits, legality, payroll, personOf, realPool, reshape, rosterShape, shapeRange, slotsFor, takenElsewhere, cardLabel, yearLong, yearTag } from "../game/rules.js";
import { skipperOf } from "../game/skippers.js";
import { welcomed, welcomeFor } from "./Join.js";
import { PlayerCard } from "../ui/PlayerCard.js";
import { PlayingTime } from "../ui/PlayingTime.js";
import { ClubSeats, seats } from "../ui/ClubSeats.js";
import { PlayerBrowser } from "../ui/PlayerBrowser.js";
import { Reserve, RookieDraft } from "../ui/Dynasty.js";
import { draftView, isCreatedWorld, isDynasty } from "../game/dynasty.js";
import { Go } from "../ui/Go.js";
import { unplaced, whereabouts } from "../game/homes.js";
import { OpeningDay } from "../ui/OpeningDay.js";
import { Confirm, Hand, Meter, Pennant, Seg, Sheet, Slider, Stepper, money } from "../ui/kit.js";
import { SCOUTING } from "@prime/league";
import { RatingChips } from "../ui/Ratings.js";
import { Avatar } from "../ui/Avatar.js";

const r3 = (x?: number) => (x === undefined ? "–" : x.toFixed(3).replace(/^0/, ""));
const GROUP_NAME: Record<string, string> = { lineup: "Lineup", bench: "Bench", rotation: "Rotation", closer: "Closer", bullpen: "Bullpen" };
const WILD = [{ value: 0.15, label: "By the book" }, { value: 0.4, label: "Some flair" }, { value: 0.85, label: "Wild" }];
/** Styles that steer hitters, and styles that steer pitchers (D-151). */
const PITCHING_ONLY = new Set(["ace", "pen", "gas", "control"]), HITTING_ONLY = new Set(["power", "speed", "obp", "contact"]);
const BAT_STYLES = STYLES.filter((x) => !PITCHING_ONLY.has(x.id));
const PIT_STYLES = STYLES.filter((x) => !HITTING_ONLY.has(x.id));
const ERAS: { id: string; label: string; filters: Filters }[] = [
  { id: "any", label: "Any era", filters: {} },
  { id: "19c", label: "1871-1900: the 19th century", filters: { yearMin: 1871, yearMax: 1900 } },
  { id: "dead", label: "1901-1919: dead ball", filters: { yearMin: 1901, yearMax: 1919 } },
  { id: "live", label: "1920-1941: the live ball", filters: { yearMin: 1920, yearMax: 1941 } },
  { id: "war", label: "1942-1960: war and integration", filters: { yearMin: 1942, yearMax: 1960 } },
  { id: "exp", label: "1961-1976: expansion", filters: { yearMin: 1961, yearMax: 1976 } },
  { id: "turf", label: "1977-1993: turf and speed", filters: { yearMin: 1977, yearMax: 1993 } },
  { id: "bats", label: "1994-2005: big bats", filters: { yearMin: 1994, yearMax: 2005 } },
  { id: "now", label: "2006 to now: modern", filters: { yearMin: 2006 } },
  { id: "negro", label: "Negro Leagues only", filters: { family: ["negro"] } },
];

export function line(c: Card): string {
  if (isPitcher(c) && (c.pos === "P") && c.pline) return `${c.pline.era?.toFixed(2) ?? "–"} ERA · ${Math.round(c.ip ?? 0)} IP · ${c.pline.so ?? 0} K`;
  if (c.line) return `${r3(c.line.avg)}/${r3(c.line.obp)}/${r3(c.line.slg)} · ${c.line.hr ?? 0} HR`;
  return "";
}

const kfmt = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1)}k` : String(Math.round(x)));

export function Draft() {
  const g = useGame();
  const save = g.league!, pool = g.pool!, data = g.data!;
  const [idx, setIdx] = useState(() => homeClub(save, g.account?.id));
  const club = save.clubs[idx]!;
  const s = save.settings;
  const build = save.phase === "build";
  const mine = runs(save, club, g.account?.id) && build;
  const boss = commissioner(save, g.account?.id);
  const slots = useMemo(() => slotsFor(s, club), [s, club]);
  const [sel, setSel] = useState<string | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [style, setStyle] = useState(club.style);
  const [wild, setWild] = useState(0.4);
  const [what, setWhat] = useState<"all" | "bat" | "pit">("all");
  const [split, setSplit] = useState(false);
  const [batStyle, setBatStyle] = useState(BAT_STYLES.some((x) => x.id === club.style) ? club.style : "balanced");
  const [pitStyle, setPitStyle] = useState("balanced");
  const [batShare, setBatShare] = useState(58);
  const [eraPick, setEraPick] = useState("any");
  const [maxPrice, setMaxPrice] = useState(0);
  const [ask, setAsk] = useState<null | "clear" | "start">(null);
  const [welcome, setWelcome] = useState(() => welcomeFor(save.id, "build"));
  const [notes, setNotes] = useState<string[]>([]);
  // On a phone the room shows one pane at a time (D-177): your roster, or the players for a spot.
  const [pane, setPane] = useState<"players" | "roster">("roster");
  /** What the player list should open on, when a button elsewhere asks for something. */
  const [asked, setAsked] = useState<Partial<Query> | undefined>();

  const cards = clubCards(club, pool);
  const bk = books(s, club, cards);
  const pay = bk.payroll;
  const open = slots.filter((x) => !club.slots[x.id] || !pool.byId.has(club.slots[x.id]!));
  const left = bk.room;
  const pa = Math.round(cards.filter(isHitter).reduce((t, c) => t + pacePa(c), 0));
  const ip = Math.round(cards.filter(isPitcher).reduce((t, c) => t + paceOuts(c), 0) / 3);
  const checks = legality(save, idx, pool);
  const selSlot = slots.find((x) => x.id === sel) ?? null;
  const taken = useMemo(() => takenElsewhere(save, idx), [save, idx]);
  // A dynasty (D-163): prospects still in the rookie draft can't be signed, and a club's own reserves are called up from the reserve.
  const dynasty = isDynasty(s);
  const hidden = useMemo(() => {
    if (!dynasty) return taken;
    const out = new Set(taken);
    const v = draftView(save);
    if (v && v.at !== null) for (const id of v.available) out.add(personOf(id));
    for (const id of club.farm ?? []) out.add(personOf(id));
    return out;
  }, [dynasty, taken, save, club.farm]);
  const ownPeople = new Set(cards.map((c) => c.person));

  // Manager mode (D-161): a real club picks only from its own players that season.
  const real = club.real;
  const dugout = real ? skipperOf(save, club, pool) : null;
  const only = useMemo(() => {
    const mine = real ? realPool(save, real) : null;
    if (!selSlot && !mine) return undefined;
    const spot = selSlot ? forSlot(selSlot) : null;
    return {
      ...spot,
      test: (c: Card) => (!mine || mine(c)) && (!spot || spot.test(c)),
      note: <>{real && <span className="tag">{dynasty && (save.seasonNo ?? 1) > 1 ? `The ${real.year} ${real.lg}'s free agents and prospects` : `The ${real.year} ${whose(club.name)} players`}</span>}{selSlot && <><span className="tag">Showing who can play {selSlot.label}</span><button className="btn small" onClick={() => setSel(null)}>Show everyone</button></>}</>,
    };
  }, [selSlot, real?.year, real?.id, club.name, dynasty, save.seasonNo, save.settings]);
  /** Who has the spot now: he makes way, and his salary with him. */
  const holds = selSlot ? pool.byId.get(club.slots[selSlot.id] ?? "") : undefined;
  const room = real ? Infinity : Math.max(s.economy.minSalary, left + (holds?.salary ?? 0));


  const commit = (next: typeof save) => g.commit(next);
  const whyNot = (c: Card): string | null => {
    if (taken.has(c.person)) return "Another club has him (one club per player in this league).";
    if (s.pool.duplicates !== "allowed" && ownPeople.has(c.person) && !cards.some((x) => x.id === c.id)) return "You already have another season of him. One per club.";
    return null;
  };
  const place = (c: Card, slotId: string) => {
    const dupe = cards.find((x) => x.person === c.person);
    let next = save;
    // Re-signing a different season of a player on the roster replaces it.
    if (dupe && s.pool.duplicates !== "allowed") {
      const at = Object.entries(club.slots).find(([, id]) => id === dupe.id)?.[0];
      if (at) next = setSlot(next, idx, at, null);
    }
    next = setSlot(next, idx, slotId, c.id);
    commit(next);
    const out = pool.byId.get(club.slots[slotId] ?? "");
    g.toast(`${cardLabel(c)} signed at ${slots.find((x) => x.id === slotId)?.label}${out ? `, in for ${out.name}` : ""}.`);
    setCard(null);
    const nextOpen = slots.find((x) => x.id !== slotId && !next.clubs[idx]!.slots[x.id]);
    setSel(nextOpen?.id ?? null);
    if (!nextOpen) setPane("roster");
  };
  const isBatSlot = (id: string) => { const gr = slots.find((x) => x.id === id)?.group; return gr === "lineup" || gr === "bench"; };
  const openBat = open.filter((x) => isBatSlot(x.id)), openPit = open.filter((x) => !isBatSlot(x.id));
  const target = what === "bat" ? openBat : what === "pit" ? openPit : open;
  const fill = () => {
    const era = ERAS.find((e) => e.id === eraPick)!;
    const filters = { ...era.filters, ...(maxPrice ? { salaryMax: maxPrice } : {}) };
    const seed = `${save.seed}:${club.id}:${Date.now()}`;
    const ids = target.map((x) => x.id);
    const r = split
      ? fillSplit(save, idx, pool, data.teams, { fill: ids, bat: batStyle, pit: pitStyle, batShare: what === "all" ? batShare / 100 : undefined, wildness: wild, filters, seed })
      : fillClub(save, idx, pool, data.teams, { styles: [{ id: style }], wildness: wild, fill: ids, filters, seed });
    commit(updateClub(save, idx, { slots: r.club.slots, style: split ? batStyle : style }));
    setNotes(r.notes);
    const how = split ? `${styleById(batStyle).name} bats and ${styleById(pitStyle).name} arms` : `the ${styleById(style).name} style`;
    g.toast(ids.length ? `Filled ${ids.length} spot${ids.length === 1 ? "" : "s"} with ${how}.` : "Nothing open to fill there.");
  };
  const start = async () => {
    if (humanProblems.length || !boss) return;
    // Online: a friend may have changed a roster a second ago, so start from what the server has (D-191).
    const now = await g.fresh();
    if (!now) { g.toast("The league server isn't answering, so the season didn't start. Check your connection and try again."); return; }
    if (now.phase !== "build") { g.go("season"); return; }
    const r = await openSeason(now, pool, data, { time: siteNow(), mine: (c) => runs(now, c, g.account?.id), onClub: (k, n) => g.working(`The CPU clubs are building their rosters: ${k + 1} of ${n}`) });
    g.working(null);
    if (r.why) { g.toast(`Can't start yet. ${r.why}`); return; }
    commit(r.save);
    g.go("season");
  };
  const placing = unplaced(save);
  const startCheck = canStart(save, pool);
  const humanProblems = startCheck.problems.filter((p) => { const c = save.clubs.find((x) => x.id === p.id); return !!c && runs(save, c, g.account?.id); });
  // The road to Opening Day (D-148): every club a person runs says it's done; offline, a legal roster is done.
  const legalClub = (c: ClubSave) => !startCheck.problems.some((p) => p.id === c.id);
  const seatList = seats(save, g.account?.id);
  const people = seatList.filter((x) => x.kind === "you" || x.kind === "friend" || x.kind === "device").length;
  const openSeats = seatList.filter((x) => x.kind === "open").length;
  // Offline, every CPU club is a seat a friend could take once the league goes online (D-181).
  const friendSeats = save.online ? openSeats : g.online ? seatList.filter((x) => x.kind === "cpu").length : 0;
  const doneClub = (c: ClubSave) => legalClub(c) && (!save.online || !!c.ready);
  const waiting = seatList.filter((x) => (x.kind === "you" || x.kind === "friend" || x.kind === "device") && !doneClub(save.clubs[x.idx]!));
  const allDone = waiting.length === 0;
  const myIdx = runs(save, club, g.account?.id) ? idx : save.clubs.findIndex((c) => runs(save, c, g.account?.id));
  const myClub = myIdx >= 0 ? save.clubs[myIdx] : undefined;
  const myLegal = !!myClub && legalClub(myClub);

  const slotFor = (c: Card) => Object.entries(club.slots).find(([, id]) => id === c.id)?.[0];
  const fitting = (c: Card) => slots.filter((x) => fits(c, x));

  const failing = checks.filter((x) => !x.ok);
  const filled = (grp: string) => { const l = slots.filter((x) => x.group === grp); return [l.filter((x) => club.slots[x.id] && pool.byId.has(club.slots[x.id]!)).length, l.length] as const; };
  const pickSlot = (id: string | null) => {
    setSel(id);
    if (!id) return;
    setPane("players");
    // On a phone the players pane replaces the roster: bring its top into view.
    const tabs = document.querySelector<HTMLElement>(".panes");
    if (tabs && tabs.offsetParent) requestAnimationFrame(() => tabs.scrollIntoView({ block: "start" }));
  };
  // On a phone the list isn't in sight from the roster, so a spot tapped there always opens it: tapping lets go of a spot only when the list is up (D-199).
  const picking = (id: string) => sel === id && pane === "players";
  const step = allDone ? 4 : 3;
  // What to do next, in one line, with its button (D-191): the first thing on the page for everyone.
  const names = (l: typeof waiting) => l.map((w) => (w.kind === "you" ? "you" : save.online ? save.clubs[w.idx]!.manager : w.name));
  const others = waiting.filter((w) => w.idx !== myIdx);
  const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
  const bossName = save.clubs.find((c) => c.uid && c.uid === save.online?.owner)?.manager ?? "The commissioner";
  // With a day set for it, the season starts by itself (D-209).
  const day = save.online ? save.opening?.at : undefined;
  const myOpen = myClub ? slotsFor(s, myClub).filter((x) => !myClub.slots[x.id] || !pool.byId.has(myClub.slots[x.id]!)).length : 0;
  const myIssue = myClub ? startCheck.problems.find((p) => p.id === myClub.id)?.issues[0] : undefined;
  // The swap that mends it, one tap away (D-198).
  const fix = myClub && myIssue ? remedy(legality(save, myIdx, pool).find((x) => !x.ok && x.hard), myClub, slotsFor(s, myClub), pool) : null;
  const rookies = startCheck.problems.find((p) => !p.id);
  const fillMine = () => {
    const ids = slotsFor(s, myClub!).filter((x) => !myClub!.slots[x.id] || !pool.byId.has(myClub!.slots[x.id]!)).map((x) => x.id);
    const r = fillClub(save, myIdx, pool, data.teams, { styles: [{ id: style }], fill: ids, seed: `${save.seed}:${myClub!.id}:${Date.now()}` });
    commit(updateClub(save, myIdx, { slots: r.club.slots, style }));
    setNotes(r.notes);
    g.toast(`Filled ${ids.length} spot${ids.length === 1 ? "" : "s"} with the ${styleById(style).name} style.${ids.length < slotsFor(s, myClub!).length ? " Your own picks stay." : ""}`);
  };
  // A nudge for the friends the league is waiting on, to send however they talk to each other.
  const remind = async (who: string) => {
    const text = `${save.name} on Pennant Chase is waiting on ${who} to finish drafting.${day ? ` Opening Day is ${dayWords(day, true)}.` : ""} Your club is right where you left it:`, url = inviteLink(save.online!.code);
    try {
      if (typeof navigator.share === "function") await navigator.share({ title: save.name, text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); g.toast("Reminder copied. Paste it to your friends."); }
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) g.toast("Couldn't copy the reminder. The invite link is under Invite."); }
  };
  // The rookie draft comes first: whose pick it is, and when yours comes (D-194).
  const draftCard = (issue: string): { say: string; more: string; act?: React.ReactNode } => {
    const dr = save.dyn?.draft, at = dr?.picks.length ?? 0, up = save.clubs.find((c) => c.id === dr?.order[at]);
    if (!dr || !up) return { say: "The rookie draft is on", more: issue };
    const mineAt = myClub ? dr.order.findIndex((id, k) => k >= at && id === myClub.id) : -1;
    if (mineAt === at) return { say: "You're on the clock", more: `Pick ${at + 1} of ${dr.order.length} in the rookie draft. Take a prospect, or let your scout pick.`, act: <button className="btn go" onClick={() => document.getElementById("rookies")?.scrollIntoView({ block: "start", behavior: "smooth" })}>See the prospects</button> };
    return { say: "The rookie draft is on", more: `${up.human ? up.manager : `The ${up.name}`} ${up.human ? "is" : "are"} on the clock with pick ${at + 1} of ${dr.order.length}.${mineAt >= 0 ? ` Yours is pick ${mineAt + 1}${save.online ? ", and you'll hear when it comes" : ""}.` : ""}` };
  };
  // Season 2 and after: the roster that's there is last season's (D-200).
  const back = (save.seasonNo ?? 1) > 1 && !dynasty ? `Your season ${save.seasonNo! - 1} roster came back with you. ` : "";
  const next: { say: string; more: string; act?: React.ReactNode } = !build ? { say: "", more: "" }
    : rookies ? draftCard(rookies.issues[0]!)
    : !myClub ? { say: "You're following this league", more: `Waiting on ${list(names(waiting)) || bossName}.` }
    : myOpen ? {
      say: `${myOpen} roster spot${myOpen === 1 ? "" : "s"} to fill`, more: "Tap a spot to find a player, or have the rest filled in and change what you like after." + (day ? " The scouts fill what's still open on Opening Day." : " Take all the time you want."),
      act: <button className="btn" onClick={fillMine}>Fill {myOpen === 1 ? "it" : "them"} for me</button>,
    }
    : myIssue ? { say: "Your roster needs a fix", more: myIssue, act: fix ? <button className="btn go" onClick={() => { setIdx(myIdx); setAsked({ ...fix.ask }); pickSlot(fix.slot); }}>{fix.go}</button> : undefined }
    : save.online && !myClub.ready ? {
      say: "Your club is ready to play", more: `${back}${back ? "Change what you like" : "Keep tinkering"}, or tell the league you're done. You can still change it until ${day ? "Opening Day" : `${boss ? "you start" : `${bossName} starts`} the season`}.`,
      act: <button className="btn go" onClick={() => commit(updateClub(save, myIdx, { ready: true }))}>I'm done drafting</button>,
    }
    : others.length ? {
      say: save.online ? "You're done drafting" : `Waiting on ${list(others.map((w) => w.name))}`,
      more: !save.online ? "Every club on this device needs a full roster. Pick one from the list above." : `Still drafting: ${list(names(others))}.${day ? " The season starts on the day, finished or not: the scouts fill the spots they leave open." : boss ? " Send them a reminder, or start without them: the scouts finish their rosters and keep the players they picked." : ""}`,
      act: save.online ? <div className="row">
        <button className="btn small" onClick={() => void remind(list(names(others)))}>Remind them</button>
        {boss && <button className="btn small" onClick={() => setAsk("start")}>{day ? "Start now" : "Start without them"}</button>}
        <button className="btn small" onClick={() => commit(updateClub(save, myIdx, { ready: false }))}>Reopen my draft</button>
      </div> : undefined,
    }
    : boss ? {
      say: "Ready for Opening Day", more: day ? "Everyone's done. The season starts by itself on the day, or start it now." : openSeats ? `Everyone's done. ${openSeats} open seat${openSeats === 1 ? "" : "s"} play${openSeats === 1 ? "s" : ""} as CPU clubs; a friend can still take one over later.` : cpuDraftsLast(s) && seatList.some((x) => x.kind === "cpu" && x.picked < x.total) ? "The CPU clubs draft from who's left when you start, and rosters lock." : `${save.online ? "" : back}Every club is set. Rosters lock when you start.`,
      act: <button className="btn go" onClick={() => setAsk("start")}>Start the season</button>,
    }
    : { say: "Everyone's done", more: day ? "The season starts by itself on Opening Day." : `${bossName} starts the season. It opens here by itself.`, act: <button className="btn small" onClick={() => commit(updateClub(save, myIdx, { ready: false }))}>Reopen my draft</button> };
  const greet = build && !!myClub && welcome;

  return (
    <div className="wrap draftroom">
      <div className="dr-head">
        <div className="row" style={{ flexWrap: "nowrap", minWidth: 0 }}>
          <Pennant color={club.color} abbr={club.abbr} logo={club.logo} />
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "clamp(26px,5vw,44px)" }}>{club.name}</h1>
            <div className="muted small">{runLine(save, club, g.pool)} · {parkName(club.park)}{club.home ? ` · ${club.home.name}${club.home.state ? `, ${club.home.state}` : ""}` : ""}</div>
          </div>
        </div>
        <div className="row dr-tools">
          <select id="clubpick" aria-label="Look at a club" value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setSel(null); }}>
            {save.clubs.map((c, i) => <option key={c.id} value={i}>{runs(save, c, g.account?.id) ? "★ " : ""}{c.name}{save.online && c.uid && !runs(save, c, g.account?.id) ? ` (${c.manager})` : ""}</option>)}
          </select>
          {mine && !club.real && <button className="btn small" onClick={() => g.go("studio")}>Club builder</button>}
        </div>
      </div>
      {!build && <div className="note">The season has started: rosters are locked. Lineup and rotation changes are on My club.</div>}
      {build && club.human && !mine && <div className="note">{club.manager} runs this club. You can look; only they can change it.</div>}
      {build && !club.human && <div className="note">{club.real ? `The CPU runs this club, with the players it really had${dugout ? ` and ${dugout} in the dugout` : ""}.` : `A CPU club (${styleById(club.style).name}).`} {open.length && cpuDraftsLast(s) ? "Here a player can be on one club only, so people pick first and the CPU clubs draft on Opening Day." : "You're looking; you can't change it."}</div>}

      {greet && myClub && !myClub.ready && (
        <div className="board welcome" role="region" aria-label="Welcome">
          <span className="px">Welcome to {save.name}</span>
          <p><b>The {myClub.name} are yours.</b> {myOpen ? "Pick your players from any season, or tap Fill them for me and change what you like after. While you're here:" : "They come with a full roster, so you could play today. Or make them your own:"}</p>
          <ul>
            {!myOpen && <li><b>Change players.</b> Tap a name for his card, ⇄ to replace him, ✕ to let him go. Or clear the roster and build from nothing.</li>}
            {!myClub.real && <li><b>Make it look like you.</b> <Go to="studio">Club builder</Go>: name, colors, logo, uniforms, radio voice, town and ballpark.</li>}
            {day ? <li><b>Be ready by Opening Day.</b> The season starts by itself on {dateWords(day)} at {timeWords(day)}, finished or not.</li> : <li><b>Say you're done.</b> {bossName} starts the season once everyone has. No clock.</li>}
          </ul>
          <button className="btn small" style={{ marginTop: 10 }} onClick={() => { welcomed(); setWelcome(false); }}>Got it</button>
        </div>
      )}
      {build && boss && friendSeats > 0 && (
        <div className="invite-cta" role="region" aria-label="Invite friends">
          <div>
            <b>{save.online ? `${openSeats} club${openSeats === 1 ? "" : "s"} open for friends` : "Playing with friends?"}</b>
            <p>{real
              ? save.online ? `Code ${save.online.code}. Anyone with it takes one of the other clubs, with its real roster, and runs it from their own phone.` : `Send a link. Each friend takes one of the ${friendSeats} other clubs, with its real roster, and runs it from their own phone.`
              : save.online ? `Code ${save.online.code}. Anyone with it takes a club and drafts on their own phone while you draft on yours.` : `Send a link. Each friend takes one of the ${friendSeats} CPU clubs and drafts on their own phone, at their own pace. No clock.`}</p>
          </div>
          <button className="btn" onClick={() => window.dispatchEvent(new Event("pl-invite"))}>{save.online ? "Share the invite" : "Invite friends"}</button>
        </div>
      )}
      {build && <OpeningDay save={save} boss={boss} />}
      {build && (
        <div className="nextup" role="status">
          <div><span className="px">Next</span><b>{next.say}</b><p>{next.more}</p></div>
          {next.act}
        </div>
      )}
      {build && (
        <details className="road">
          <summary>
            <span className="road-n">Step {step} of 4</span>
            <span>{save.online ? `${people} manager${people === 1 ? "" : "s"} in, ${people - waiting.length} done` : "The road to Opening Day"}</span>
            <span className="road-dots" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={n < step ? "done" : n === step ? "now" : ""} />)}</span>
          </summary>
          <ol className="lsteps" aria-label="Getting to Opening Day">
            <li className="done"><span className="n">1</span><div><b>League created</b><small>{save.clubs.length} clubs · {s.season.games ? `${s.season.games} games` : "series"}. Build your club: town, name, colors, logo, uniforms, park.</small></div></li>
            <li className={openSeats > 0 ? "now" : "done"}><span className="n">2</span><div><b>Invite friends</b><small>{save.online ? (openSeats ? `${people} in · ${openSeats} open seat${openSeats === 1 ? "" : "s"}. Keep drafting while they join.` : `${people} people, every seat taken.`) : "Solo so far: CPU clubs run the rest. Invite any time before Opening Day."}</small></div></li>
            <li className={allDone ? "done" : "now"}><span className="n">3</span><div><b>Draft</b><small>{waiting.length ? `Still drafting: ${list(names(waiting))}` : "Every club run by a person is done."}</small></div></li>
            <li className={allDone ? "now" : ""}><span className="n">4</span><div><b>Opening Day</b><small>{day ? `${dayWords(day)}, by itself${boss ? " unless you start it sooner" : ""}.` : allDone ? (boss ? (openSeats ? `Everyone's done. ${openSeats} open seat${openSeats === 1 ? "" : "s"} become CPU clubs.` : "Everyone's done.") : "Everyone's done: the commissioner starts the season.") : "Unlocks when every club run by a person is done."}</small></div></li>
          </ol>
          <span className="label">League clubs: {people} run by people, {seatList.filter((x) => x.stage === "done").length} done</span>
          <ClubSeats save={save} uid={g.account?.id} manage />
        </details>
      )}
      {build && dynasty && save.dyn?.draft && myIdx >= 0 && <RookieDraft save={save} pool={pool} mine={myIdx} />}
      <div className="capbar" style={{ marginTop: 12 }} aria-label="Payroll and playing time">
        {real ? <div><div className="k">Payroll</div><div className="v">{money(pay)}</div><div className="s">A real club: no cap</div></div> : <>
        <div><div className="k">Payroll</div><div className={`v ${pay > bk.cap ? "bad" : ""}`}>{money(pay)}</div><div className="s">of a {money(bk.cap)} {s.economy.capType} cap{bk.bonus ? ` (${bk.bonus > 0 ? "+" : ""}${money(bk.bonus)} from last season)` : ""}</div></div>
        <div><div className="k">Left</div><div className={`v ${left < 0 ? "bad" : ""}`}>{money(Math.abs(left))}{left < 0 ? " over" : ""}</div><div className="s">{left < 0 && bk.tax > 0 ? `${money(bk.tax)} tax next season` : open.length ? `${money(Math.max(0, left) / open.length)} per open spot` : bk.floor > 0 && pay < bk.floor ? `${money(bk.floor - pay)} under the floor` : "Roster full"}</div></div></>}
        <div><div className="k">Roster</div><div className="v">{slots.length - open.length}/{slots.length}</div><div className="s">{open.length ? `${open.length} open` : "Every spot filled"}</div></div>
        {s.roster.minRealPa > 0 && !real && <div><div className="k">Real PA</div><Meter value={pa} max={Math.max(pa, s.roster.minRealPa * 1.25)} min mark={s.roster.minRealPa} label={`${pa} of ${s.roster.minRealPa} real PA`} /><div className="s tally"><span className="full">{pa.toLocaleString("en-US")} / {s.roster.minRealPa.toLocaleString("en-US")}</span><span className={`short ${pa < s.roster.minRealPa ? "bad" : ""}`}>{pa < s.roster.minRealPa ? `${kfmt(pa)}/${kfmt(s.roster.minRealPa)}` : `${kfmt(pa)} ✓`}</span></div></div>}
        {s.roster.minRealIp > 0 && !real && <div><div className="k">Real IP</div><Meter value={ip} max={Math.max(ip, s.roster.minRealIp * 1.25)} min mark={s.roster.minRealIp} label={`${ip} of ${s.roster.minRealIp} real IP`} /><div className="s tally"><span className="full">{ip.toLocaleString("en-US")} / {s.roster.minRealIp.toLocaleString("en-US")}</span><span className={`short ${ip < s.roster.minRealIp ? "bad" : ""}`}>{ip < s.roster.minRealIp ? `${kfmt(ip)}/${kfmt(s.roster.minRealIp)}` : `${kfmt(ip)} ✓`}</span></div></div>}
      </div>

      <div className="panes" role="tablist" aria-label="Draft room">
        <button role="tab" aria-selected={pane === "players"} onClick={() => setPane("players")}>{selSlot ? `Players for ${selSlot.label}` : "Find players"}</button>
        <button role="tab" aria-selected={pane === "roster"} onClick={() => setPane("roster")}>My roster <span className="mono">{slots.length - open.length}/{slots.length}</span></button>
      </div>
      <div className={`room show-${pane}`}>
        <section aria-label="Player search" className="room-players">
          <PlayerBrowser id={`draft:${save.id}`} pool={pool} scouting={s.draft.scouting} ratings={!!s.draft.ratings} onOpen={setCard} exclude={hidden} only={only} ask={asked} {...(real ? {} : { room })} madeUp={isCreatedWorld(s)}
            rowClass={(c) => (slotFor(c) ? "me" : whyNot(c) ? "off" : "")}
            heading={<><div className="dr-sub"><h2>{selSlot ? `Players for ${selSlot.label}` : "Players"}</h2>{selSlot && <button className="btn small" onClick={() => { setSel(null); setPane("roster"); }}>Back to roster</button>}</div>{holds && <p className="help" style={{ margin: "0 0 8px" }}>In for <b>{cardLabel(holds)}</b> ({holds.pos === "P" ? `${Math.round(holds.ip ?? 0)} IP` : `${holds.pa ?? 0} PA`}{real ? "" : `, ${money(holds.salary)}`}).{real ? "" : ` You can spend up to ${money(room)}.`}</p>}</>} />
        </section>

        <section aria-label="Your roster" className="room-roster">
          {mine && open.length > 0 && (
            <div className="card flat autofill">
              <div className="spread"><h2>Auto-fill</h2><span className="help" style={{ margin: 0 }}>Fills only the open spots; your picks stay.</span></div>
              {!split ? (
                <div><select aria-label="Style" value={style} onChange={(e) => setStyle(e.target.value)}>{STYLES.map((x) => <option key={x.id} value={x.id}>{x.name}: {x.tagline}</option>)}</select><p className="help" style={{ margin: "4px 0 0" }}>{styleById(style).help}</p></div>
              ) : (
                <>
                  {what !== "pit" && <div><label className="label" htmlFor="af-bat">Hitting style</label><select id="af-bat" value={batStyle} onChange={(e) => setBatStyle(e.target.value)}>{BAT_STYLES.map((x) => <option key={x.id} value={x.id}>{x.name}: {x.tagline}</option>)}</select></div>}
                  {what !== "bat" && <div><label className="label" htmlFor="af-pit">Pitching style</label><select id="af-pit" value={pitStyle} onChange={(e) => setPitStyle(e.target.value)}>{PIT_STYLES.map((x) => <option key={x.id} value={x.id}>{x.name}: {x.tagline}</option>)}</select></div>}
                </>
              )}
              <div className="row">
                <button className="btn go" onClick={fill} disabled={!target.length}>Fill {target.length || ""} {what === "bat" ? "hitting " : what === "pit" ? "pitching " : "open "}spot{target.length === 1 ? "" : "s"}</button>
                <button className="btn warn small" onClick={() => setAsk("clear")} disabled={!cards.length}>Clear roster</button>
              </div>
              <details className="af-more">
                <summary>More options: which spots, eras, price, surprise</summary>
                <div className="stack" style={{ gap: 8, marginTop: 8 }}>
                  <Seg label="What to fill" value={what} onChange={setWhat} options={[{ value: "all", label: `All open (${open.length})` }, { value: "bat", label: `Hitters (${openBat.length})` }, { value: "pit", label: `Pitchers (${openPit.length})` }]} />
                  <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />A different style for hitters and pitchers</label>
                  {split && what === "all" && openBat.length > 0 && openPit.length > 0 && <Slider label="Money for hitters" unit="%" value={batShare} min={30} max={80} step={2} onChange={setBatShare} fmt={(v) => `${v}% bats · ${100 - v}% arms`} help={`Of the ${money(Math.max(0, left))} left. The pitchers get the rest, plus anything the hitters leave unspent.`} />}
                  <div className="row">
                    <div style={{ flex: "1 1 150px" }}><label className="label" htmlFor="af-era">Only from</label><select id="af-era" value={eraPick} onChange={(e) => setEraPick(e.target.value)}>{ERAS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></div>
                    <div style={{ flex: "1 1 120px" }}><label className="label" htmlFor="af-max">Most for one player</label><select id="af-max" value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))}>{[0, 30, 20, 12, 6].map((v) => <option key={v} value={v}>{v ? `$${v}M` : "No limit"}</option>)}</select></div>
                  </div>
                  <div><span className="label">Surprise</span><Seg label="Wildness" value={wild} onChange={setWild} options={WILD} /></div>
                  <p className="help" style={{ margin: 0 }}>Fill as often as you like: each fill is a fresh roll among sensible picks. If an era or price limit can't fill a spot, it goes outside it and says so.</p>
                </div>
              </details>
              {notes.length > 0 && <ul className="help" style={{ margin: 0, paddingLeft: 18 }}>{notes.slice(0, 4).map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          )}
          {mine && open.length === 0 && <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}><span className="muted small">Every spot is filled. Drop a player to open a spot, or start over.</span><button className="btn warn small" onClick={() => setAsk("clear")}>Clear roster</button></div>}
          {mine && <ShapeCard />}
          {(["lineup", "bench", "rotation", "closer", "bullpen"] as const).map((grp) => {
            const list = slots.filter((x) => x.group === grp);
            if (!list.length) return null;
            const [got, of] = filled(grp);
            return (
              <div key={grp}>
                <div className="groupname"><span>{GROUP_NAME[grp]}</span><span className={got === of ? "full" : ""}>{got}/{of}</span></div>
                {list.some((sl) => !club.slots[sl.id] || !pool.byId.has(club.slots[sl.id]!)) && (
                  <div className="opens" role="group" aria-label={`Open ${GROUP_NAME[grp]} spots`}>
                    {list.filter((sl) => !club.slots[sl.id] || !pool.byId.has(club.slots[sl.id]!)).map((sl) => (
                      <button key={sl.id} className="open-tile" aria-pressed={picking(sl.id)} disabled={!mine} onClick={() => pickSlot(picking(sl.id) ? null : sl.id)} aria-label={`Open spot ${sl.label}${mine ? ": find a player" : ""}`} title={mine ? `Find a player for ${sl.label}` : "Open"}>
                        <span>{sl.label}</span><small>{mine ? (picking(sl.id) ? "picking" : "+ find") : "open"}</small>
                      </button>
                    ))}
                  </div>
                )}
                <div className="slots">
                  {list.filter((sl) => club.slots[sl.id] && pool.byId.has(club.slots[sl.id]!)).map((sl) => {
                    const c = pool.byId.get(club.slots[sl.id]!)!;
                    return (
                      <div key={sl.id} className={`slot ${picking(sl.id) ? "sel" : ""}`}>
                        <span className="pos"><Avatar card={c} mug size={30} title="" />{sl.label}</span>
                        <button className="who" onClick={() => setCard(c)} aria-label={`${c.name}, ${sl.label}: open card`}>
                          <b><Hand est={c.handEst} bats={c.bats} throws={c.throws} role={sl.group === "lineup" || sl.group === "bench" ? "bat" : "pit"} />{c.name} <span className="muted" style={{ fontWeight: 400 }}>{yearTag(c)} {c.team ?? c.stints[0]?.[0]}</span></b><span>{line(c)}</span><RatingChips card={c} role={sl.group === "lineup" || sl.group === "bench" ? "bat" : "pit"} />
                        </button>
                        <span className="end">
                          <span className="price">{money(c.salary)}</span>
                          {mine && <button className="btn small icon" aria-label={`Find a replacement for ${sl.label}`} title="Replace" onClick={() => pickSlot(sl.id)}>⇄</button>}
                          {mine && <button className="btn small icon warn" aria-label={`Drop ${c.name}`} title="Drop" onClick={() => commit(setSlot(save, idx, sl.id, null))}>✕</button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {dynasty && <Reserve save={save} pool={pool} idx={idx} canEdit={mine} />}
          <div className="board ready" style={{ marginTop: 16 }}>
            <div className="spread"><div className="px">Opening Day</div><span className="small">{checks.length - failing.length} of {checks.length} checks pass</span></div>
            {failing.length > 0 ? (
              <ul className="ready-list">
                {failing.map((x) => <li key={x.label} className={x.hard ? "err" : "warn"}><b>{x.hard ? "✗" : "!"} {x.label}</b> <span>{x.detail}</span></li>)}
              </ul>
            ) : <p style={{ margin: "6px 0" }}>✓ {club.name} is legal and ready.</p>}
            {build && <>
              <p style={{ margin: "6px 0 10px" }}>{!mine ? "" : humanProblems.length ? `${humanProblems.map((p) => p.club).join(" and ")} ${humanProblems.length === 1 ? "isn't" : "aren't"} ready yet. Fix the ${humanProblems.length > 1 ? "lists" : "list"} above, or let auto-fill do it.` : allDone ? "Everyone's done. When you start, rosters lock for the season." : "Your club is legal."}</p>
              {save.online && mine && myLegal && !club.ready && <p className="small" style={{ margin: "0 0 10px" }}>Happy with it? Tap <b>I'm done drafting</b> so the league knows. You can still change it until Opening Day (that reopens your draft).</p>}
              {myClub && !myClub.ready && myLegal && save.online && <button className="btn go" style={{ marginBottom: 10 }} onClick={() => commit(updateClub(save, myIdx, { ready: true }))}>I'm done drafting</button>}
              {myClub?.ready && save.online && <button className="btn small" style={{ marginBottom: 10 }} onClick={() => commit(updateClub(save, myIdx, { ready: false }))}>Reopen my draft</button>}
              {waiting.length > 0 && <p className="small" style={{ margin: "0 0 10px", color: "#cfc8b2" }}>Waiting on: {waiting.map((w) => `${w.kind === "you" ? "you" : w.name} (${w.picked}/${w.total})`).join(", ")}.</p>}
              {boss
                ? allDone
                  ? <button className="btn big" onClick={() => setAsk("start")} disabled={humanProblems.length > 0}>Start the season</button>
                  : <details className="explain" style={{ marginTop: 0 }}><summary>Start without waiting</summary><p className="help">The commissioner can start now. The scouts finish friends' rosters in their club's style, keeping the players they picked, and open seats play as CPU clubs.</p><button className="btn" onClick={() => setAsk("start")} disabled={humanProblems.length > 0}>Start the season now</button></details>
                : <p className="small" style={{ margin: 0 }}>{day ? `The season starts by itself on ${dayWords(day)}.` : "The commissioner starts the season once everyone is done."} Your club saves as you go.</p>}
            </>}
          </div>
        </section>
      </div>

      <section className="dr-help" aria-label="How the draft works">
        <h2>How it works</h2>
        {mine && <p className="muted" style={{ margin: "0 0 8px" }}>{day ? "No clock." : "No clock, no deadline."} Build at your own pace: sign, drop and swap as often as you like until the season starts. {s.pool.duplicates === "perClub" ? "Rivals can have the same players; you just can't carry one twice." : s.pool.duplicates === "perLeague" ? "Each player can be on one club only." : "Anything goes: even two seasons of one player."}</p>}
        {(s.roster.minRealPa > 0 || s.roster.minRealIp > 0 || s.season.usageCap > 0) && (
          <details className="explain">
            <summary>Playing time: real PA, real IP, the cap and stamina</summary>
            {build && <PlayingTime settings={s} cards={cards} />}
            <ul>
              <li><b>Real PA and real IP</b> add up the plate appearances and innings your players had in their real seasons. They show your club has enough real playing time to cover a season, so you can't win with nine 40-game hot streaks.</li>
              {s.roster.minRealPa > 0 && <li>Your club needs at least <b>{s.roster.minRealPa.toLocaleString("en-US")} real PA</b> and <b>{s.roster.minRealIp.toLocaleString("en-US")} real IP</b>. A real team uses about 6,200 PA and 1,450 innings in 162 games; the gap is covered by the playing-time cap below.</li>}
              {s.season.usageCap > 0 ? <li><b>Playing-time cap {s.season.usageCap.toFixed(2)}x</b>: in the sim a player can take up to {Math.round(s.season.usageCap * 100)}% of his real season{s.season.games !== 162 ? `, scaled to ${s.season.games} games` : ""}. A 600-PA hitter gets about {Math.round(600 * s.season.usageCap * Math.max(s.season.games, 1) / 162)} PA; a 200-inning starter about {Math.round(200 * s.season.usageCap * Math.max(s.season.games, 1) / 162)} innings. Seasons from short schedules (60 or 154 games) are first scaled to a 162-game pace, so nobody loses time for his era. Past his budget he still plays when the manager has nobody else, at a cost.</li> : <li>The playing-time cap is off: any card can play every day.</li>}
              <li><b>Stamina</b> {s.rules.fatigue ? "is on: hitters wear down without rest days and pitchers need days between outings; tired players hit and pitch a little worse. Your manager rests people by your rest settings." : "is off: nobody tires."} A pitcher's real innings per start set how deep he goes.</li>
              <li>Stats on the cards are <b>real</b> (what he did). In your league each card is <b>translated</b> to the league's era and park, so a 1908 ERA and a 2000 ERA mean the same thing here.</li>
            </ul>
          </details>
        )}
        <details className="explain">
          <summary>Scouting: {SCOUTING.find((x) => x.value === s.draft.scouting)?.label ?? "Stat sheet"}. What you can see</summary>
          <ScoutLadder level={s.draft.scouting} />
          <p className="help">The commissioner picks the level in the league settings. It only changes what you see while building; players play exactly the same.</p>
        </details>
      </section>

      {card && (
        <Sheet bare title={`${card.name} · ${yearLong(card)}`} onClose={() => setCard(null)}>
          <PlayerCard card={card} settings={s} teams={data.teams} pool={pool} onPick={setCard} actions={mine ? <CardActions card={card} /> : undefined} />
        </Sheet>
      )}
      {ask === "clear" && <Confirm title="Clear the roster?" body="Every player leaves the club. You can rebuild or auto-fill right after." yes="Clear it" danger onYes={() => { commit(updateClub(save, idx, { slots: {} })); setAsk(null); }} onNo={() => setAsk(null)} />}
      {ask === "start" && <Confirm title="Start the season?" body={<>
        {day && <p>Opening Day is set for <b className="nw">{dayWords(day)}</b>. Starting now is for everyone, right away.</p>}
        {others.length > 0 && save.online && <p><b>{list(names(others))} {others.length === 1 ? "isn't" : "aren't"} done yet.</b> They keep the players they picked. The scouts fill any open spots and fix anything the rules refuse.</p>}
        <p>{s.season.games ? `${s.season.games} games, then the playoffs. ` : "Straight to the playoffs. "}{s.moves.trades || s.moves.freeAgency ? `After this, rosters change only by ${s.moves.trades && s.moves.freeAgency ? "trades and signings" : s.moves.trades ? "trades" : "signings"}.` : "Rosters lock until the season is over."}</p>
        {placing.length > 0 && <p className="muted small">{placing.length === 1 ? `The ${placing[0]!.name} have` : `${placing.length} clubs have`} no home town yet. The league finds {placing.length === 1 ? "them" : "each"} a real city {whereabouts(save)}, so there's a map and neighbors. Names stay{placing.some((c) => c.human) ? ", and people can still pick their own town" : ""}.</p>}
      </>} yes="Play ball" onYes={() => { setAsk(null); void start(); }} onNo={() => setAsk(null)} />}
    </div>
  );

  /** The club's roster split (D-104): pitchers vs bench bats, and how many start. */
  function ShapeCard() {
    const range = shapeRange(s), shape = rosterShape(s, club);
    const pitchers = shape.rotation + shape.bullpen;
    const set = (next: { pitchers: number; rotation: number }) => {
      const r = reshape(club, s, pool, next);
      if ("error" in r) { g.toast(r.error); return; }
      commit(updateClub(save, idx, { shape: r.club.shape, slots: r.club.slots }));
    };
    const lineup = range.lineup, starts = Math.round(s.season.games / shape.rotation);
    const w = (n: number) => `${(n / s.roster.active) * 100}%`;
    return (
      <details className="card flat shapecard" style={{ marginBottom: 12 }}>
        <summary><b style={{ font: "900 20px var(--display)", textTransform: "uppercase" }}>Roster split</b> <span className="muted small">{lineup} starters · {shape.bench} bench · {shape.rotation} SP · {shape.bullpen} RP</span></summary>
        <div className="split" aria-hidden="true">
          <span className="s-l" style={{ width: w(lineup) }}>Lineup {lineup}</span>
          <span className="s-b" style={{ width: w(shape.bench) }}>{shape.bench ? `Bench ${shape.bench}` : ""}</span>
          <span className="s-r" style={{ width: w(shape.rotation) }}>SP {shape.rotation}</span>
          <span className="s-p" style={{ width: w(shape.bullpen) }}>RP {shape.bullpen}</span>
        </div>
        <div className="stack" style={{ marginTop: 8 }}>
          <Stepper label="Pitchers" value={pitchers} min={range.pitchers[0]} max={range.pitchers[1]} unit={() => `${shape.bench} bench bats`} onChange={(v) => set({ pitchers: v, rotation: Math.min(shape.rotation, v - 1) })} />
          <Stepper label="Starting rotation" value={shape.rotation} min={range.rotation[0]} max={Math.min(range.rotation[1], pitchers - 1)} unit={() => `${starts} starts each`} onChange={(v) => set({ pitchers, rotation: v })} />
        </div>
        <p className="help">Spend your {s.roster.active} spots how you like{s.roster.maxPitchers > 0 ? ` (this league allows up to ${s.roster.maxPitchers} pitchers, the MLB rule)` : ""}. Workhorse starters and long relievers let you carry a short bullpen and more bats for pinch hitting, platoons and rest days. No spot is reserved for a backup catcher; the checklist warns you if you have none.</p>
        {shape.rotation <= 4 && s.rules.fatigue && <p className="note warn small" style={{ margin: 0 }}>A {shape.rotation}-man rotation: starters often go on three days' rest, at about 85% of their usual length, and burn through their real innings faster.</p>}
        {shape.bullpen <= 5 && <p className="note warn small" style={{ margin: "6px 0 0" }}>{shape.bullpen} relievers: with fatigue on, a few long games in a row can leave tired arms pitching. Long relievers help.</p>}
      </details>
    );
  }

  function CardActions({ card: c }: { card: Card }) {
    const on = slotFor(c);
    const why = whyNot(c);
    if (on) return <><span className="tag">On your roster: {slots.find((x) => x.id === on)?.label}</span><button className="btn warn" onClick={() => { commit(setSlot(save, idx, on, null)); setCard(null); }}>Drop</button></>;
    if (why) return <span className="note warn" style={{ margin: 0 }}>{why}</span>;
    const fitsSel = selSlot && fits(c, selSlot);
    const opens = fitting(c).filter((x) => !club.slots[x.id]);
    const fulls = fitting(c).filter((x) => club.slots[x.id]);
    const by = c.salary - (fitsSel && club.slots[selSlot!.id] ? pool.byId.get(club.slots[selSlot!.id]!)?.salary ?? 0 : 0) - left;
    const over = by > 1e-9;
    return (
      <div className="stack" style={{ width: "100%" }}>
        {over && <div className="note warn" style={{ margin: 0 }}>He'd put you {money(by)} over the cap. {s.economy.capType === "soft" ? `A soft cap allows it${Number.isFinite(bk.ceiling) ? ` up to the ${money(bk.ceiling)} apron` : ""}; finish the season over and you owe ${money(by * s.economy.luxuryTax)} of luxury tax out of next season's cap.` : "You can still sign him and make room later."}</div>}
        <div className="row">
          {fitsSel && <button className="btn go" onClick={() => place(c, selSlot!.id)}>{holds ? `Replace ${holds.name}` : "Sign"} at {selSlot!.label}</button>}
          {opens.filter((x) => x.id !== sel).slice(0, 4).map((x) => <button key={x.id} className="btn" onClick={() => place(c, x.id)}>Sign at {x.label}</button>)}
          {!fitsSel && !opens.length && fulls.slice(0, 3).map((x) => <button key={x.id} className="btn" onClick={() => place(c, x.id)}>Replace {pool.byId.get(club.slots[x.id]!)?.name} ({x.label})</button>)}
          {!fitting(c).length && <span className="muted">No spot on this roster fits him.</span>}
        </div>
      </div>
    );
  }
}
