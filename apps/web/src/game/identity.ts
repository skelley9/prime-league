/**
 * Club identity (D-150): who a club is, apart from who plays for it. A persona
 * (lovable losers, cursed blue bloods, a dynasty...), a nickname, a motto and
 * a uniform. None of it touches a game, a price or the cap. The persona sets
 * how the papers and the fans talk about a club, and how loyal the crowd is
 * when it loses (the gate, D-131, is color too). Everything here is
 * deterministic from the save, so every member of an online league reads the
 * same headline.
 */
import { Rng } from "@prime/engine";
import { table } from "@prime/season";
import { PENNANTS, type ClubSave, type LeagueSave, type Persona, type Place, type Scene, type Uniform } from "./model.js";

export interface PersonaDef {
  id: Persona;
  label: string;
  /** One line for the picker. */
  blurb: string;
  /** Fans: a shift in fervor (points on 0-100) and how hard the record swings them (1 = normal). */
  base: number;
  swing: number;
  /** What the fans say about it, in a word. */
  crowd: string;
}

export const PERSONAS: PersonaDef[] = [
  { id: "upstart", label: "Upstarts", blurb: "New in town and hungry. Nobody expects a thing, and the town will fall hard for a winner.", base: -6, swing: 1.3, crowd: "Curious, and waiting to be won over" },
  { id: "lovable", label: "Lovable losers", blurb: "Decades of heartbreak and a park everyone loves. The bleachers fill win or lose.", base: 10, swing: 0.55, crowd: "Loyal to a fault" },
  { id: "cursed", label: "Cursed blue bloods", blurb: "Old money, old glory, an old curse. Every October collapse is front-page news.", base: 6, swing: 1.25, crowd: "Proud, superstitious, braced for the worst" },
  { id: "powerhouse", label: "Powerhouse", blurb: "Big market, big payroll, big expectations. Anything short of a pennant is a failure.", base: 4, swing: 1.35, crowd: "Demanding" },
  { id: "dynasty", label: "Dynasty", blurb: "Banners in the rafters and rings on the fingers. They expect another.", base: 8, swing: 1.15, crowd: "Spoiled, and they know it" },
  { id: "bluecollar", label: "Blue-collar grinders", blurb: "Lunch-pail baseball for a working town. Hustle earns more cheers than home runs.", base: 2, swing: 0.8, crowd: "Steady, and fond of a dirty uniform" },
  { id: "glamour", label: "Glamour club", blurb: "Bright lights, celebrities behind the dugout, a crowd that arrives in the third inning.", base: 3, swing: 1.1, crowd: "Fashionable" },
  { id: "mavericks", label: "Mavericks", blurb: "Odd uniforms, odd strategies, an owner who does things their own way. Never boring.", base: 0, swing: 1.1, crowd: "In on the joke" },
];
export const personaOf = (id: Persona | undefined): PersonaDef | undefined => PERSONAS.find((p) => p.id === id);

/** Fan fervor (0-100, 50 = a .500 club) seen through a persona: loyal crowds hold up, demanding ones swing. */
export function personaFervor(id: Persona | undefined, fv: number): number {
  const p = personaOf(id);
  if (!p) return fv;
  return Math.max(0, Math.min(100, Math.round(50 + p.base + p.swing * (fv - 50))));
}

/** Where a club stands, for the press. */
export interface PressSituation {
  w: number;
  l: number;
  /** Games behind the leader (0 = in first), place in the table, clubs in it. */
  gb: number;
  place: number;
  clubs: number;
  /** "pre" before the opener, "post" in the playoffs, "done" after the last game; champion when it won the title. */
  phase: "pre" | "season" | "post" | "done";
  champion?: boolean;
  /** It made the playoffs, and is still in them or not (D-200). */
  october?: "alive" | "beaten";
}

type Mood = "pre" | "early" | "hot" | "mid" | "cold" | "alive" | "beaten" | "missed" | "champ";
const moodOf = (s: PressSituation): Mood => {
  if (s.champion) return "champ";
  if (s.october) return s.october;
  if (s.phase === "post" || s.phase === "done") return "missed";
  if (s.phase === "pre" || s.w + s.l === 0) return "pre";
  // The first week says nothing yet, but camp is over (D-204).
  if (s.w + s.l < 6) return "early";
  const pct = s.w / (s.w + s.l);
  if (pct >= 0.56 || (s.place === 1 && s.gb === 0)) return "hot";
  if (pct < 0.45) return "cold";
  return "mid";
};

// {C} club name, {N} nickname, {T} town, {R} record.
const LINES: Record<Persona | "none", Record<Mood, string[]>> = {
  none: {
    pre: ["{C} open camp with questions and a new roster", "Fresh paint, fresh faces: {C} ready for the opener", "{T} waits to meet the new {N}", "Spring hope in {T} as {C} report", "Who starts for {C}? Camp will tell",
      "{C} say they like what they have", "{T} paints the seats and waits for the {N}", "New caps, same old hope in {T}", "The {N} break camp, mostly in one piece", "Bags packed, bats counted: {C} are on their way",
      "Rookies, old hands and a long list of maybes for {C}", "Somebody has to bat ninth, say the {N}"],
    early: ["{R} out of the gate for {C}", "Small sample in {T}: {C} at {R}", "{C} are {R}. It's early, says everyone", "A few games in, {T} already has opinions", "First looks at the {N}: {R}, with plenty to argue about",
      "Nobody wins a pennant in April, say the {N} at {R}", "{C} at {R}, and the chalk is still fresh", "The {N} unpack at {R}", "Scorecards out in {T}: the {N} are {R}", "The {N} shake off the winter: {R} so far",
      "{C} open at {R}, and {T} checks the standings twice", "Coats on in {T} for a {R} start"],
    hot: ["{C} keep rolling at {R}", "Nobody can cool off the {C}", "{T} is buzzing: {C} at {R}", "The {N} make it look easy", "Hot ticket in {T}: {C} win again",
      "{T} has stopped pretending to be calm about the {N}", "The standings look good from {T}: {C} at {R}", "The scoreboard man in {T} has earned a rest"],
    mid: ["{C} in the pack at {R}", "Up and down, {C} still in it", "{C} at {R}: a club still finding itself", "Good week, bad week for the {N}", "{T} waits for the {N} to get going",
      "{C} win one, lose one, and call it {R}", "At {R}, the {N} keep everyone guessing", "Neither here nor there: {C} at {R}"],
    cold: ["{C} sink to {R}", "Long faces in the {C} clubhouse", "Rough summer in {T}: {C} at {R}", "The {N} can't buy a win", "Changes coming for {C}?",
      "{T} turns to the crossword: {C} at {R}", "The {N} hold a meeting. Then another", "Even the peanuts are stale in {T}: {C} at {R}"],
    alive: ["October in {T}: {C} play on", "All of {T} is watching the {N}", "Bunting on Main Street: {C} in the playoffs", "{T} can't sleep: the {N} are still alive"],
    beaten: ["The ride is over for {C}", "So close: {C} go home", "{C} fall in October", "One round short for the {N}"],
    missed: ["{C} pack up at {R}", "Wait till next year, {T}", "{C} clean out their lockers at {R}", "What went wrong? {C} finish {R}", "{R} and done: the {N} look to spring", "October without {C}", "The {N} watch the playoffs from {T}", "{C} close the books at {R}"],
    champ: ["{C} are champions"],
  },
  upstart: {
    pre: ["Who are {C}? The town is about to find out", "Expansion-grade expectations for {C}"],
    early: ["{C} get their feet wet at {R}", "So these are {C}: {R} to start"],
    hot: ["{R} and nobody saw it coming: {N} are for real", "Upstart {C} crash the party"],
    mid: ["{C} learning on the job at {R}", "Growing pains, flashes of more for {C}"],
    cold: ["Rookie mistakes pile up for {C}", "{C} take their lumps at {R}"],
    alive: ["Nobody picked {C}, and here they are", "The kids from {T} are still playing"],
    beaten: ["They'll be back: {C} bow out", "A fine first act ends in October for {C}"],
    missed: ["{C} finish {R}, and {T} wants more", "Lessons learned at {R}, say the {N}"],
    champ: ["From nowhere to the top: {C} win it all"],
  },
  lovable: {
    pre: ["Hope springs eternal again for {C}", "This is the year, {T} says. Again."],
    early: ["{R}, and {T} is already in love", "{C} are {R}; the bleachers haven't stopped singing"],
    hot: ["Pinch yourself, {T}: {C} are {R}", "The {N} are winning and the whole town is nervous"],
    mid: ["{C} at {R}, and the bleachers are full anyway", "Same old {N}, same old full house"],
    cold: ["{C} lose again; the bleachers sing anyway", "{R}, and {T} wouldn't trade them"],
    alive: ["October in {T}. Somebody pinch us.", "The {N} are still alive and nobody knows how to act"],
    beaten: ["{C} lose in October, and {T} throws the parade anyway", "So close it hurts, {T}"],
    missed: ["Wait till next year, says {T}. It always does.", "{R}, and they cheered the last out"],
    champ: ["At long last: {C} are champions, and {T} weeps"],
  },
  cursed: {
    pre: ["Is this the year the curse lifts for {C}?", "{C} report to camp, and so does the curse"],
    early: ["{C} at {R}, and {T} is counting omens", "{R}, and nobody in {T} will say the word out loud"],
    hot: ["{C} at {R}; {T} refuses to say it out loud", "Don't jinx it: {C} in command"],
    mid: ["{C} stuck at {R}; the old-timers saw it coming", "Signs and omens: a muddled start for {C}"],
    cold: ["The curse strikes again: {C} fall to {R}", "Here we go again, {T}"],
    alive: ["{C} in the playoffs; {T} knocks on wood", "Say nothing, touch nothing: {C} are still alive"],
    beaten: ["Of course. {C} fall in October.", "The curse waited until October"],
    missed: ["The curse lives: {C} done at {R}", "There's always next year. There's always the curse."],
    champ: ["CURSE BROKEN: {C} win it all"],
  },
  powerhouse: {
    pre: ["Pennant or bust for the {N}", "The payroll is set; now {C} have to win"],
    early: ["{C} open at {R}, and {T} is keeping count", "{R} to start: the {N} know what's expected"],
    hot: ["{C} flex at {R}, as advertised", "The machine rolls: {C} in front"],
    mid: ["{R} isn't good enough, says {T}", "Talk radio wants answers from {C}"],
    cold: ["Heads will roll: {C} at {R}", "The most expensive mess in baseball: {C}"],
    alive: ["A title or nothing for {C}", "The {N} are right where they paid to be"],
    beaten: ["{R} means nothing now: {C} are out", "The best club money can buy goes home"],
    missed: ["All that money for {R}?", "{T} demands answers: no October for {C}"],
    champ: ["Mission accomplished: {C} win the title they bought"],
  },
  dynasty: {
    pre: ["{C} chase another banner", "The champs are back: same {C}, same goal"],
    early: ["Same club, new season: {C} at {R}", "{C} begin again at {R}"],
    hot: ["Here we go again: {C} at {R}", "Dynasty rolls on: {C} in charge"],
    mid: ["Is the dynasty showing its age? {C} at {R}", "{C} not quite themselves at {R}"],
    cold: ["The end of an era? {C} sink to {R}", "Dynasty in danger: {C} at {R}"],
    alive: ["October again: {C} feel at home", "{C} know the way from here"],
    beaten: ["The king is dead: {C} fall in October", "No banner this year for {C}"],
    missed: ["Somebody else's year: {C} finish {R}", "An October without {C}. Who remembers the last one?"],
    champ: ["Another ring: the {N} dynasty adds a banner"],
  },
  bluecollar: {
    pre: ["{C} punch the clock on a new season", "No stars, no excuses: {C} ready to grind"],
    early: ["{C} clock in at {R}", "First shift done: {C} at {R}"],
    hot: ["Hustle pays: {C} grind out a {R} start", "Dirty uniforms, clean record for {C}"],
    mid: ["{C} scrapping along at {R}", "Nothing pretty about it: {C} hanging in"],
    cold: ["{C} keep working at {R}", "A long shift for {C}"],
    alive: ["Overtime: {C} are still on the clock", "{C} grind on into October"],
    beaten: ["{C} left it all out there", "Nothing left in the tank: {C} go down swinging"],
    missed: ["{C} clock out at {R}", "An honest {R}: {C} head home"],
    champ: ["The working town's team: {C} are champions"],
  },
  glamour: {
    pre: ["Lights, camera: {C} unveil their new stars", "{T}'s hottest ticket is back"],
    early: ["The first reviews are in: {C} at {R}", "Opening nights in {T}: {C} at {R}"],
    hot: ["{C} are the show in town at {R}", "Red carpet, {R}: {C} are box office"],
    mid: ["The stars are out but {C} sit at {R}", "Big names, middling {R} for {C}"],
    cold: ["Empty seats behind the dugout: {C} at {R}", "The glitter fades for {C}"],
    alive: ["October is made for {C}", "Curtain up: {C} take the big stage"],
    beaten: ["No curtain call for {C}", "{C} exit before the last act"],
    missed: ["The lights go down on {C} at {R}", "Big names, no October: {C} close at {R}"],
    champ: ["Hollywood ending: {C} win it all"],
  },
  mavericks: {
    pre: ["Nobody knows what {C} will try this year", "Expect the unexpected from {C}"],
    early: ["{C} at {R}, by means unknown", "First returns on the {N} way: {R}"],
    hot: ["Crazy like a fox: {C} at {R}", "The {N} way is working"],
    mid: ["{C} at {R}, and never dull", "Wild nights and a {R} record for {C}"],
    cold: ["The experiment sputters: {C} at {R}", "Too clever by half? {C} at {R}"],
    alive: ["The {N} way works in October too", "Now {C} can really try something"],
    beaten: ["The {N} way falls a few wins short", "Wild idea, sad ending: {C} are out"],
    missed: ["Back to the lab: {C} finish {R}", "It was never dull: {C} done at {R}"],
    champ: ["They did it their way: {C} are champions"],
  },
};

const FANS: Record<Mood, string> = {
  pre: "Season tickets are moving.",
  early: "Blankets in the bleachers.",
  hot: "Standing room only.",
  mid: "The die-hards are here.",
  cold: "Plenty of good seats left.",
  alive: "Every seat went in an hour.",
  beaten: "They stood and clapped at the end.",
  missed: "The ballpark is dark until spring.",
  champ: "The whole town is in the streets.",
};

/** A club's town: its home, or its name less the nickname ("Salt Flats" for the Salt Flats Speedsters). */
export function townOf(club: Pick<ClubSave, "name" | "home">): string {
  if (club.home?.name) return club.home.name;
  const words = club.name.trim().split(/\s+/);
  return words.length > 1 ? words.slice(0, -1).join(" ") : club.name;
}

/**
 * A headline for a club, chosen deterministically for the day. Pass `used` to
 * keep one edition from running the same line for two clubs while others are
 * left (it records the line picked).
 */
export function headline(club: ClubSave, s: PressSituation, seed: string, used?: Set<string>): { head: string; fans: string; mood: Mood } {
  const mood = moodOf(s);
  const lines = LINES[club.identity?.persona ?? "none"][mood];
  const at = Math.floor(new Rng(`press|${club.id}|${seed}|${mood}`).next() * lines.length);
  let pick = lines[at]!;
  if (used) {
    pick = lines.map((_, k) => lines[(at + k) % lines.length]!).find((x) => !used.has(x)) ?? pick;
    used.add(pick);
  }
  const nick = club.identity?.nickname?.trim() || club.name.split(/\s+/).slice(-1)[0]!;
  const town = townOf(club);
  const head = pick.replace(/\{C\}/g, club.name).replace(/\{N\}/g, nick).replace(/\{T\}/g, town).replace(/\{R\}/g, `${s.w}-${s.l}`);
  const p = personaOf(club.identity?.persona);
  return { head, fans: p ? `${p.crowd}. ${FANS[mood]}` : FANS[mood], mood };
}

/** Where a club stands today, for its paper. */
export function situation(save: LeagueSave, club: ClubSave): PressSituation {
  const reg = save.season;
  const rows = reg ? table(reg) : [];
  const i = rows.findIndex((r) => r.club === club.id);
  const r = rows[i];
  const post = save.post, at = save.clubs.findIndex((c) => c.id === club.id);
  // Without playoffs the best record takes the pennant.
  const champ = post ? post.champion === at : i === 0;
  const out = post?.series.some((x) => x.winner !== undefined && x.winner !== at && (x.a === at || x.b === at));
  return {
    w: r?.w ?? 0, l: r?.l ?? 0, gb: r?.gb ?? 0, place: i + 1, clubs: rows.length || save.clubs.length,
    phase: save.phase === "build" || !reg ? "pre" : save.phase,
    champion: champ && save.phase === "done",
    ...(post?.seeds.includes(at) ? { october: out ? "beaten" as const : "alive" as const } : {}),
  };
}

/** Nameplates for the local papers: made up, so no real paper is borrowed. */
const PAPERS = ["Bugle", "Lantern", "Clarion", "Argus", "Echo", "Comet", "Evening Bell", "Town Crier", "Broadside", "Whistle", "Weathervane", "Semaphore"];

/** The club's local paper, named for its town: "The Dayton Bugle". Some personas bring their own; the league's other clubs each get another (D-202: they were all the Herald). */
export function paperName(save: Pick<LeagueSave, "id" | "clubs">, club: Pick<ClubSave, "id" | "name" | "home" | "identity">): string {
  const p = club.identity?.persona, own = p === "glamour" ? "Star" : p === "bluecollar" ? "Ledger" : p === "cursed" ? "Courant" : null;
  const from = Math.floor(new Rng(`papers|${save.id}`).next() * PAPERS.length), at = Math.max(0, save.clubs.findIndex((c) => c.id === club.id));
  return `The ${townOf(club)} ${own ?? PAPERS[(from + at) % PAPERS.length]}`;
}

// --- uniforms ----------------------------------------------------------------

export const HEX = /^#[0-9a-f]{6}$/i;
const okHex = (c: string | undefined, d: string) => (c && HEX.test(c) ? c : d);

/** A club's uniform, or one made from its pennant colors. */
export function uniformOf(club: Pick<ClubSave, "color" | "logo" | "identity">): Uniform {
  const u = club.identity?.uniform;
  const [bg, fg] = PENNANTS[club.color % PENNANTS.length]!;
  const main = club.identity?.colors?.[0] ?? club.logo?.bg ?? bg;
  const second = club.identity?.colors?.[1] ?? club.logo?.fg ?? fg;
  const d: Uniform = { home: "#F3EEE2", road: "#A9A9A2", trim: second === "#F3EEE2" ? "#1B1D1A" : second, letters: main, cap: main, brim: main, pattern: "piping", font: "script", word: "name", sleeves: "short", socks: "stirrups" };
  if (!u) return d;
  return {
    ...d, ...u,
    home: okHex(u.home, d.home), road: okHex(u.road, d.road), trim: okHex(u.trim, d.trim), letters: okHex(u.letters, d.letters), cap: okHex(u.cap, d.cap), brim: okHex(u.brim, d.brim),
    alt: u.alt ? okHex(u.alt, main) : undefined, belt: u.belt ? okHex(u.belt, "#1B1D1A") : undefined,
    number: typeof u.number === "number" && u.number >= 0 && u.number <= 99 ? Math.round(u.number) : undefined,
  };
}

/** Uniform kits: a look in one tap, in the club's own colors. */
export const KITS: { id: string; label: string; make: (main: string, second: string, accent: string) => Partial<Uniform> }[] = [
  { id: "classic", label: "Classic home whites", make: (m, s) => ({ home: "#F3EEE2", road: "#A9A9A2", alt: m, letters: m, trim: s, cap: m, brim: m, pattern: "piping", font: "script", sleeves: "short", socks: "stirrups", capMark: "letters", patch: true }) },
  { id: "powder", label: "Powder-blue road", make: (m, s) => ({ home: "#F3EEE2", road: "#8FB8DE", alt: m, letters: m, trim: s, cap: m, brim: m, pattern: "piping", font: "block", sleeves: "short", socks: "high", pantStripe: true, belt: m }) },
  { id: "modern", label: "Modern two-tone", make: (m, s, a) => ({ home: "#F3EEE2", road: "#A9A9A2", alt: s, letters: m, trim: a, cap: m, brim: s, pattern: "plain", font: "block", sleeves: "short", socks: "low", capMark: "logo", patch: true, number: 23 }) },
  { id: "pins", label: "Pinstripes", make: (m) => ({ home: "#F3EEE2", road: "#8E9196", letters: m, trim: m, cap: m, brim: m, pattern: "pinstripes", font: "block", sleeves: "short", socks: "high" }) },
  { id: "flannel", label: "1910s flannel", make: (m) => ({ home: "#E6DCC3", road: "#7B746A", letters: m, trim: m, cap: "#E6DCC3", brim: m, pattern: "plain", font: "block", word: "abbr", sleeves: "long", socks: "stirrups" }) },
  { id: "seventies", label: "'70s pullover", make: (m, s) => ({ home: m, road: s, letters: "#F3EEE2", trim: "#F2B53A", cap: m, brim: "#F2B53A", pattern: "chest", font: "arched", sleeves: "striped", socks: "high" }) },
  { id: "vest", label: "Vest and undershirt", make: (m, s) => ({ home: "#F3EEE2", road: "#A9A9A2", letters: m, trim: s, cap: s, brim: m, pattern: "vest", font: "block", sleeves: "short", socks: "stirrups" }) },
  { id: "sash", label: "Sash", make: (m, s) => ({ home: "#F3EEE2", road: "#6B6F73", letters: m, trim: s, cap: m, brim: s, pattern: "sash", font: "block", sleeves: "short", socks: "stirrups" }) },
  { id: "arcade", label: "Arcade", make: (m, s) => ({ home: "#1B1D1A", road: m, letters: "#F2B53A", trim: s, cap: "#1B1D1A", brim: "#F2B53A", pattern: "yoke", font: "pixel", sleeves: "short", socks: "low" }) },
];

/** Colors offered in the uniform maker: the paper palette plus deeper team colors. */
/** Club color sets (D-173): plain color pairings, no franchise's. Main, second, accent. */
export const PALETTES: { label: string; colors: [string, string, string] }[] = [
  { label: "Navy and red", colors: ["#0F2A4A", "#B3362B", "#F3EEE2"] },
  { label: "Kelly and gold", colors: ["#2F6B3A", "#F2B53A", "#F3EEE2"] },
  { label: "Brick and cream", colors: ["#8A3B2A", "#E6DCC3", "#1B1D1A"] },
  { label: "Black and orange", colors: ["#1B1D1A", "#C8692F", "#F3EEE2"] },
  { label: "Royal and white", colors: ["#1F4E8C", "#F3EEE2", "#B3362B"] },
  { label: "Maroon and gold", colors: ["#7A1F3D", "#F2B53A", "#F3EEE2"] },
  { label: "Teal and sand", colors: ["#2A7A7A", "#E6DCC3", "#C8692F"] },
  { label: "Purple and silver", colors: ["#5B3F7F", "#A9A9A2", "#1B1D1A"] },
  { label: "Powder and navy", colors: ["#4F8FBF", "#0F2A4A", "#F2B53A"] },
  { label: "Sunset", colors: ["#C8692F", "#8A3B2A", "#F2B53A"] },
  { label: "Arcade", colors: ["#1B1D1A", "#F2B53A", "#2A7A7A"] },
  { label: "Ivy wall", colors: ["#2F6B3A", "#8A3B2A", "#E6DCC3"] },
  { label: "Steel", colors: ["#6B6F73", "#4F8FBF", "#F3EEE2"] },
  { label: "Cardinal", colors: ["#B3362B", "#F3EEE2", "#0F2A4A"] },
  { label: "Forest and orange", colors: ["#2F6B3A", "#C8692F", "#F3EEE2"] },
  { label: "Plum and teal", colors: ["#5B3F7F", "#2A7A7A", "#F2B53A"] },
];

export const UNI_COLORS = ["#F3EEE2", "#E6DCC3", "#A9A9A2", "#6B6F73", "#1B1D1A", "#B3362B", "#8A3B2A", "#C8692F", "#F2B53A", "#2F6B3A", "#2A7A7A", "#1F4E8C", "#4F8FBF", "#5B3F7F", "#7A1F3D", "#0F2A4A"];

// --- towns -------------------------------------------------------------------

export const SCENES: { id: Scene; label: string; blurb: string }[] = [
  { id: "town", label: "Main Street", blurb: "Houses, shops and shade trees around the park." },
  { id: "downtown", label: "Downtown", blurb: "Office towers and rooftops crowd the outfield." },
  { id: "waterfront", label: "Waterfront", blurb: "A river, a bay or a lake just past the fence." },
  { id: "farm", label: "Farm country", blurb: "Fields and grain elevators to the horizon." },
  { id: "desert", label: "Desert", blurb: "Sand, scrub and a hard sun." },
  { id: "woods", label: "North woods", blurb: "Pines on every side." },
  { id: "mountains", label: "Mountains", blurb: "Ridges past the bleachers." },
];

/** A town's scene: its own, or a guess from its size and elevation. */
export function sceneOf(p: Place | undefined): Scene {
  if (!p) return "town";
  if (p.scene) return p.scene;
  if (p.elev >= 4500) return "mountains";
  if ((p.pop ?? 0) >= 700_000) return "downtown";
  if (p.temp >= 86 && p.humidity <= 35) return "desert";
  return "town";
}

/** Climates for a made-up town: one tap sets elevation, heat, humidity and wind. */
export const CLIMATES: { id: string; label: string; set: Pick<Place, "elev" | "temp" | "humidity" | "windMph">; scene?: Scene }[] = [
  { id: "temperate", label: "Temperate", set: { elev: 600, temp: 74, humidity: 60, windMph: 2 } },
  { id: "humid", label: "Gulf heat", set: { elev: 40, temp: 87, humidity: 74, windMph: 3 } },
  { id: "desert", label: "Desert", set: { elev: 1200, temp: 95, humidity: 20, windMph: 3 }, scene: "desert" },
  { id: "mountain", label: "Mountain air", set: { elev: 5600, temp: 74, humidity: 35, windMph: 3 }, scene: "mountains" },
  { id: "coast", label: "Foggy coast", set: { elev: 30, temp: 60, humidity: 78, windMph: 9 }, scene: "waterfront" },
  { id: "lake", label: "Lake breeze", set: { elev: 600, temp: 70, humidity: 65, windMph: 8 }, scene: "waterfront" },
  { id: "prairie", label: "Prairie wind", set: { elev: 1300, temp: 78, humidity: 55, windMph: 11 }, scene: "farm" },
  { id: "north", label: "North woods", set: { elev: 1100, temp: 64, humidity: 68, windMph: 4 }, scene: "woods" },
];

export const TRADES = ["Railroads", "Steel", "Shipping", "Farming", "Oil", "Mining", "Lumber", "Autos", "Textiles", "Fishing", "Film", "Tech", "Tourism", "Universities", "Government", "Brewing", "Ranching", "Aerospace"];
