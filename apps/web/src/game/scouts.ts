/**
 * Scouts with opinions (D-184). Six made-up scouts, each with an eye for
 * something and a blind spot, write one line on every player from his
 * ratings: his best tool, his worst, and a verdict. A scout is right most of
 * the time, by the scout's own track record; a wrong take misreads one thing
 * (calls a strength a weakness, or the other way) and the verdict moves a
 * notch with it. Who scouts whom, and which calls miss, is seeded by the
 * league, so it's the same on every device and different in every league.
 * The take never changes the player: the card's ratings and real stats are
 * the truth, and a finished season shows who was right.
 */
import { isPitcher, isStarter, overallOf, type AttrKey, type Card } from "@prime/draft";
import { Rng } from "@prime/engine";

export interface Scout {
  id: string;
  name: string;
  /** Where he's from in the game: color only. */
  beat: string;
  /** What he can't stop talking about (weighted up when he picks what to say). */
  loves: AttrKey[];
  /** Share of calls he gets right. */
  hits: number;
  /** Which way the scout leans on a miss: too high on what they love, too low on the rest. */
  voice: string;
}

export const SCOUTS: Scout[] = [
  { id: "haskins", name: "Red Haskins", beat: "old school, 40 years on the road", loves: ["contact", "speed", "avoidK"], hits: 0.8, voice: "Kid can play." },
  { id: "barrera", name: "Lou Barrera", beat: "the power guy", loves: ["power", "gap", "stuff"], hits: 0.78, voice: "Ball sounds different off his bat." },
  { id: "whitfield", name: "Dot Whitfield", beat: "pitching, pitching, pitching", loves: ["control", "hrAvoid", "stamina"], hits: 0.88, voice: "Watch the hands." },
  { id: "okafor", name: "Sal Okafor", beat: "the numbers desk", loves: ["eye", "hitPrevent", "avoidK"], hits: 0.9, voice: "The data agrees with the eyes here." },
  { id: "kowalski", name: "Hap Kowalski", beat: "gloves and arms", loves: ["glove", "arm", "range"], hits: 0.82, voice: "Defense travels." },
  { id: "tanaka", name: "June Tanaka", beat: "radar guns and spin", loves: ["stuff", "power", "steal"], hits: 0.84, voice: "Loud tools." },
];

type Lines = [string[], string[]];
const SAY: Partial<Record<AttrKey, Lines>> = {
  power: [["Light-tower power; mistakes leave the yard.", "Plus raw power to all fields.", "Real thunder in the bat."], ["Won't hit many out.", "Below-average pop.", "Power plays down."]],
  contact: [["Barrels everything and finds holes.", "The hit tool plays: line drives all day.", "Squares it up as well as anyone."], ["Weak contact, a lot of rollovers.", "Doesn't square it up enough.", "Soft contact when he does connect."]],
  avoidK: [["Puts the bat on the ball; hard to strike out.", "Two-strike hitter, never gives in."], ["The swing-and-miss is real.", "Strikes out a ton.", "Chases the high fastball."]],
  eye: [["Patient: knows the zone, takes his walks.", "Lays off the junk."], ["Free swinger who expands the zone.", "Walks are rare."]],
  gap: [["Doubles machine; uses the alleys.", "Drives the ball into the gaps."], ["Singles hitter.", "Little extra-base pop."]],
  speed: [["Plus-plus runner; turns singles into doubles.", "Burner: takes the extra base every time."], ["Station-to-station runner.", "Clogs the bases."]],
  steal: [["Steals a base whenever he wants.", "A pest on the bases."], ["Won't steal you anything.", "Thrown out too often to run."]],
  glove: [["Gold Glove caliber with the leather.", "A vacuum with the glove."], ["Bat first; the glove is a liability.", "Hide him on defense."]],
  arm: [["Cannon arm; runners don't test him.", "A hose from the outfield."], ["The arm plays below average.", "Runners take liberties on his arm."]],
  range: [["Covers ground in every direction.", "Range for days."], ["Limited range.", "Balls find their way past him."]],
  durability: [["Plays every day and never sits.", "Iron man."], ["Can't stay on the field.", "Needs regular rest."]],
  stuff: [["Swing-and-miss stuff; misses bats.", "Electric arm with a put-away pitch.", "Strikeout stuff."], ["Pitches to contact; won't miss many bats.", "Short on strikeout stuff."]],
  control: [["Paints the corners: pinpoint control.", "Never walks anybody.", "Command artist."], ["Command comes and goes.", "The walks will bite him.", "Wild in the zone and out of it."]],
  hrAvoid: [["Keeps the ball down and in the park.", "Hard to take deep."], ["Gives up the long ball.", "Leaves too many up."]],
  hitPrevent: [["Weak contact all day.", "Hitters beat it into the ground."], ["Hard contact against him.", "Hitters see the ball well."]],
  stamina: [["Workhorse; goes deep into games.", "Built to throw nine."], ["Five and dive.", "Runs out of gas early."]],
};
const BAT_KEYS: AttrKey[] = ["power", "contact", "avoidK", "eye", "gap", "speed", "steal", "glove", "arm", "range", "durability"];
const PIT_KEYS: AttrKey[] = ["stuff", "control", "hrAvoid", "hitPrevent", "stamina"];

const VERDICT_BAT = ["Bench depth.", "A useful role player.", "An everyday regular.", "An All-Star.", "A franchise player."];
const VERDICT_SP = ["A swingman at best.", "Back-of-the-rotation arm.", "A solid starter.", "A front-line starter.", "An ace."];
const VERDICT_RP = ["Mop-up duty.", "A middle reliever.", "A setup man.", "A shutdown arm.", "An elite closer."];
const tier = (ovr: number) => (ovr >= 90 ? 4 : ovr >= 72 ? 3 : ovr >= 50 ? 2 : ovr >= 28 ? 1 : 0);

export interface Take {
  scout: Scout;
  /** The one-line report. */
  text: string;
  /** He missed on this one (shown once the season says so). */
  wrong: boolean;
  /** What he got wrong, in plain words. */
  miss?: string;
}

/**
 * The scout's take on a card from its 0-100 ratings. `seed` is the league's:
 * a player has one scout and one take per league.
 */
/** The 20-80 scale on the 0-100 one, for cards without a percentile overall (made-up players). */
const from2080 = (v: number) => Math.max(1, Math.min(99, Math.round(((v - 20) / 60) * 100)));

/** `ceiling` (20-80) makes it a prospect report: the verdict is on what he can become. */
export function scoutTake(card: Card, attrs: Partial<Record<AttrKey, number>>, seed: string, ceiling?: number): Take | null {
  const pit = isPitcher(card) && card.pos === "P";
  const keys = (pit ? PIT_KEYS : BAT_KEYS).filter((k) => attrs[k] !== undefined && !(k === "stamina" && pit && !isStarter(card)));
  const ovr = ceiling !== undefined ? from2080(ceiling) : attrs.ovr ?? from2080(overallOf(card.war));
  if (keys.length < 2) return null;
  const rng = new Rng(`scout|${seed}|${card.person}|${card.year}`);
  // The pitching scout doesn't write up hitters, and the glove man doesn't write up pitchers.
  const staff = SCOUTS.filter((x) => x.id !== (pit ? "kowalski" : "whitfield"));
  const scout = staff[Math.floor(rng.next() * staff.length)]!;
  const pickLine = (k: AttrKey, good: boolean) => { const l = SAY[k]![good ? 0 : 1]; return l[Math.floor(rng.next() * l.length)]!; };
  // What he notices: the furthest from average, and more so what he loves.
  const lean = (k: AttrKey) => (scout.loves.includes(k) ? 1.35 : 1);
  const best = [...keys].sort((a, b) => (attrs[b]! - 50) * lean(b) - (attrs[a]! - 50) * lean(a))[0]!;
  const worst = [...keys].filter((k) => k !== best).sort((a, b) => (attrs[a]! - 50) * lean(a) - (attrs[b]! - 50) * lean(b))[0]!;
  let goodTrait = attrs[best]! >= 55 ? best : null;
  let badTrait = attrs[worst]! <= 45 ? worst : null;
  let t = tier(ovr);
  const wrong = rng.next() > scout.hits;
  let miss: string | undefined;
  if (wrong) {
    // He misreads one tool, and his verdict moves with it.
    if (badTrait && (rng.next() < 0.5 || !goodTrait)) { miss = `He saw the ${label(badTrait)} as a strength. It isn't.`; goodTrait = badTrait; badTrait = null; t = Math.min(4, t + 1); }
    else if (goodTrait) { miss = `He doubted the ${label(goodTrait)}. It was the real thing.`; badTrait = goodTrait; goodTrait = null; t = Math.max(0, t - 1); }
    else { const up = rng.next() < 0.5; t = up ? Math.min(4, t + 1) : Math.max(0, t - 1); miss = up ? "He was too high on him." : "He sold him short."; }
  }
  const verdicts = pit ? (isStarter(card) ? VERDICT_SP : VERDICT_RP) : VERDICT_BAT;
  const parts = [goodTrait ? pickLine(goodTrait, true) : null, badTrait ? pickLine(badTrait, false) : null].filter(Boolean) as string[];
  if (!parts.length) parts.push(pit ? "Nothing jumps out; a pitcher who gets by." : "No loud tools; does a little of everything.");
  return { scout, text: `${parts.join(" ")} ${verdicts[t]}`, wrong, ...(miss ? { miss } : {}) };
}

const LABEL: Partial<Record<AttrKey, string>> = {
  power: "power", contact: "hit tool", avoidK: "contact", eye: "eye", gap: "gap power", speed: "speed", steal: "base stealing", glove: "glove",
  arm: "arm", range: "range", durability: "durability", stuff: "stuff", control: "control", hrAvoid: "home-run prevention", hitPrevent: "weak contact", stamina: "stamina",
};
const label = (k: AttrKey) => LABEL[k] ?? k;

/** Has the season shown who was right? Enough playing time this season, or the season is over. */
export const settled = (opts: { pa?: number; outs?: number; done: boolean }) => opts.done || (opts.pa ?? 0) >= 250 || (opts.outs ?? 0) >= 180;
