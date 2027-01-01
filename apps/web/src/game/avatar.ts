/**
 * The little players (D-180): every card gets a pixel ballplayer, part Retro
 * Bowl, part backyard ball, dressed for his era and marked by his season.
 *
 * The look is a cartoon, never a likeness. Skin, hair and face are dealt from
 * the player's id, so the same person looks the same in every season and
 * every league. Nothing about the individual is inferred; the only input is
 * the documented makeup of the leagues he played in: a Negro Leagues player
 * is dealt from the darker half of the palette, a player of the segregated
 * major leagues (a career begun before 1947) from the lighter half, everyone
 * else from all of it. The era dresses him (pillbox
 * caps and bib shirts in the 1870s, pullovers and stirrups in the 1970s, high
 * socks and arm sleeves today), the bio builds him (height and weight), and
 * the season gives him a signature: a pine-tar bat for a slugger, a dirty
 * jersey for a base stealer, a gold star for an MVP-type year, a flame on an
 * ace's glove.
 */
import { leagueFamily, type Card } from "@prime/draft";
import { BROWN } from "./looks.js";

export type Era = "pioneer" | "deadball" | "golden" | "postwar" | "seventies" | "eighties" | "nineties" | "aughts" | "modern";
export type Item =
  | "eyeblack" | "shades" | "glasses" | "chain" | "wristbands" | "gloves" | "armguard" | "sleeve" | "dirt" | "pinetar"
  | "forearms" | "star" | "flame" | "whiteshoes" | "goldcleats" | "goldglove" | "jawguard";

export interface Look {
  era: Era;
  role: "bat" | "pitch" | "catch";
  /** Bats left (a hitter) or throws left (a pitcher): the sprite is drawn mirrored. */
  lefty: boolean;
  skin: string;
  shade: string;
  hair: string;
  hairStyle: "short" | "crew" | "slick" | "big" | "mullet" | "long" | "shaved";
  face: "none" | "mustache" | "handlebar" | "walrus" | "goatee" | "beard" | "bigbeard" | "chinstrap" | "sideburns";
  build: "slim" | "avg" | "stocky";
  cap: "pillbox" | "deadball" | "classic" | "twotone" | "modern" | "helmet" | "backwards";
  /** Batting-helmet ear flaps. */
  flap: 0 | 1;
  collar: "bib" | "laced" | "buttons" | "pullover";
  sleeves: "long" | "short";
  legs: "knickers" | "stirrups" | "long" | "high";
  items: Item[];
  /** What makes him look this way, for the card: "1970s pullover", "pine-tar bat (41 HR)". */
  notes: string[];
}

/** Colors a uniform gives the sprite. */
export interface Kit {
  jersey: string;
  pants: string;
  trim: string;
  letters: string;
  cap: string;
  brim: string;
  pinstripes?: boolean;
  /** The undershirt and long sleeves. */
  under: string;
}

export const SKINS = ["#f3d2b8", "#e8b892", "#d49d74", "#b97c52", "#8e5b3a", "#603c27"];
const SHADES = ["#dcb393", "#cf9b74", "#b98159", "#9c633e", "#72452a", "#4a2c1c"];
/** Around the middle of the palette, for a player nobody has said anything about (D-204). */
const MIDDLE = [["#dca77f", "#c18b63"], ["#d49d74", "#b98159"], ["#ca9169", "#ae7750"]] as const;
const HAIRS = ["#17120e", "#2e1f16", "#4b2f1c", "#7b4a24", "#a8742f", "#cfa85c"];
const GRAY = "#9a968c";

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}
/** A seeded 0-1 stream. */
export function stream(seed: string): () => number {
  let s = hash(seed) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function eraOf(year: number): Era {
  return year < 1890 ? "pioneer" : year < 1920 ? "deadball" : year < 1946 ? "golden" : year < 1965 ? "postwar" : year < 1980 ? "seventies" : year < 1990 ? "eighties" : year < 2000 ? "nineties" : year < 2010 ? "aughts" : "modern";
}

export const ERA_LABEL: Record<Era, string> = {
  pioneer: "1870s-80s: pillbox cap, bib shirt", deadball: "Dead-ball era: laced collar, knickers", golden: "1920s-40s: wool flannels",
  postwar: "1950s: flannels and crew cuts", seventies: "1970s: pullovers and stirrups", eighties: "1980s: stirrups and batting gloves",
  nineties: "1990s: baggy pants", aughts: "2000s: arm guards and goatees", modern: "Today: high socks and beards",
};

/** Pick by weights: [[value, weight], ...] with a 0-1 draw. */
function pick<T>(r: number, opts: [T, number][]): T {
  const tot = opts.reduce((a, [, w]) => a + w, 0);
  let x = r * tot;
  for (const [v, w] of opts) { if ((x -= w) < 0) return v; }
  return opts[opts.length - 1]![0];
}

/** The season's signature, from the real line. */
export function signature(c: Card): { items: Item[]; notes: string[] } {
  const items: Item[] = [], notes: string[] = [];
  const L = c.line ?? {}, P = c.pline ?? {}, y = c.year;
  const pitcher = c.pos === "P" && !c.twoWay;
  const hr = L.hr ?? 0, sb = L.sb ?? 0, so = P.so ?? 0, ip = c.ip ?? 0, sv = P.sv ?? 0;
  if (!pitcher) {
    if (hr >= (y < 1920 ? 9 : y < 1947 ? 25 : 30)) { items.push("pinetar", "forearms"); notes.push(`Pine-tar bat (${hr} HR)`); }
    if (sb >= (y < 1900 ? 60 : 35)) { items.push("dirt"); notes.push(`Dirty jersey (${sb} SB)`); }
    if ((c.fldRuns ?? 0) >= 12) { items.push("goldglove"); notes.push("Gold-laced glove (fielding)"); }
  } else {
    const k9 = ip > 0 ? (so * 9) / ip : 0;
    if (ip >= 40 && k9 >= (y < 1960 ? 6.5 : y < 1990 ? 8 : 10)) { items.push("flame"); notes.push(`Flame glove (${k9.toFixed(1)} K/9)`); }
    if (sv >= (y < 1980 ? 15 : 25)) { items.push("shades"); notes.push(`Closer's shades (${sv} SV)`); }
  }
  const war = c.war ?? 0;
  if (war >= 6) { items.push("star"); notes.push(`Gold star (${war.toFixed(1)} WAR pace)`); }
  return { items, notes };
}

/**
 * Where and when each person played, from the whole record (D-204). A league's
 * own pool can hold a single season of a career (1949 Jackie Robinson in a real
 * 1949 league), and a face must be the same everywhere.
 */
const record = new Map<string, { negro: boolean; from: number }>();
export function recordCareers(cards: Iterable<Card>): void {
  for (const c of cards) {
    const negro = leagueFamily(c.lg) === "negro", r = record.get(c.person);
    if (!r) record.set(c.person, { negro, from: c.year });
    else { r.negro ||= negro; if (c.year < r.from) r.from = c.year; }
  }
}

/** A player's look: the person's face, the era's clothes, the season's signature. */
export function lookOf(c: Card, career?: readonly Card[]): Look {
  const me = stream(`look:${c.person}`);
  const all = career?.length ? career : [c];
  const era = eraOf(c.year);
  const role: Look["role"] = c.pos === "P" ? "pitch" : c.pos === "C" ? "catch" : "bat";
  const lefty = role === "pitch" ? c.throws === "L" : c.bats === "L" || (c.bats === "B" && hash(c.id) % 2 === 1);
  // The person: drawn once, the same in every season.
  const rec = c.dyn?.gen ? undefined : record.get(c.person);
  const madeUp = !!c.dyn?.gen;
  const brown = !madeUp && (rec?.negro || BROWN.has(c.person) || all.some((x) => leagueFamily(x.lg) === "negro"));
  const segregated = !madeUp && !brown && Math.min(rec?.from ?? c.year, ...all.map((x) => x.year)) < 1947;
  const tr = me(), hairPick = me();
  const ti = brown ? 3 + Math.floor(tr * 3) : Math.floor(tr * (segregated ? 3 : SKINS.length));
  const [skin, shade] = brown || segregated || madeUp ? [SKINS[ti]!, SHADES[ti]!] : MIDDLE[Math.floor(tr * MIDDLE.length)]!;
  const hi = brown || (madeUp && ti >= 4) ? (hairPick < 0.8 ? 0 : 1) : madeUp && ti >= 3 ? Math.floor(hairPick * 3) : Math.floor(hairPick * (segregated || madeUp ? HAIRS.length : 4));
  const fr = me(), hr = me(), ir = me(), jr = me(), kr = me();
  const age = c.age ?? 28;
  let hair = HAIRS[hi]!;
  if (age >= 37) hair = GRAY; else if (age >= 34 && fr > 0.6) hair = "#6f6a60";
  // The build, from the bio when it's there.
  const ht = c.bio?.ht, wt = c.bio?.wt;
  const bmi = ht && wt ? (703 * wt) / (ht * ht) : 24 + (me() - 0.5) * 4;
  const build: Look["build"] = bmi >= 27.5 ? "stocky" : bmi < 22.8 ? "slim" : "avg";

  const items: Item[] = [];
  const notes: string[] = [ERA_LABEL[era]];
  let hairStyle: Look["hairStyle"] = "short", face: Look["face"] = "none";
  let cap: Look["cap"] = "classic", collar: Look["collar"] = "buttons", sleeves: Look["sleeves"] = "short", legs: Look["legs"] = "stirrups";
  let flap: Look["flap"] = 0;
  const helmet = role === "bat";
  switch (era) {
    case "pioneer":
      cap = pick(jr, [["pillbox", 6], ["deadball", 4]]); collar = "bib"; sleeves = "long"; legs = "knickers"; hairStyle = "slick";
      face = pick(fr, [["handlebar", 35], ["walrus", 20], ["mustache", 15], ["beard", 8], ["none", 22]]);
      break;
    case "deadball":
      cap = "deadball"; collar = "laced"; sleeves = "long"; legs = "knickers"; hairStyle = pick(hr, [["slick", 6], ["short", 4]]);
      face = pick(fr, [["mustache", 22], ["handlebar", 6], ["none", 72]]);
      break;
    case "golden":
      cap = "classic"; sleeves = "long"; legs = "knickers"; hairStyle = "slick";
      face = pick(fr, [["mustache", 4], ["none", 96]]);
      break;
    case "postwar":
      cap = helmet && c.year >= 1956 ? "helmet" : "classic"; legs = pick(jr, [["knickers", 5], ["stirrups", 5]]);
      hairStyle = pick(hr, [["crew", 6], ["slick", 4]]); face = pick(fr, [["none", 97], ["mustache", 3]]);
      break;
    case "seventies":
      cap = helmet ? "helmet" : c.year >= 1970 && jr < 0.45 ? "twotone" : "classic"; collar = c.year >= 1971 && kr < 0.5 ? "pullover" : "buttons";
      legs = "stirrups"; hairStyle = pick(hr, [["big", 30], ["short", 50], ["long", 20]]);
      face = pick(fr, [["mustache", 38], ["sideburns", 25], ["handlebar", 4], ["beard", 3], ["none", 30]]);
      if (ir < 0.12) items.push("whiteshoes");
      break;
    case "eighties":
      cap = helmet ? "helmet" : "classic"; flap = c.year >= 1983 || jr < 0.4 ? 1 : 0; collar = c.year < 1987 && kr < 0.35 ? "pullover" : "buttons";
      legs = pick(jr, [["stirrups", 8], ["high", 2]]); hairStyle = pick(hr, [["mullet", 22], ["short", 58], ["big", 20]]);
      face = pick(fr, [["mustache", 38], ["none", 52], ["beard", 6], ["goatee", 4]]);
      if (ir < 0.22) items.push("eyeblack");
      if (role === "bat" && kr < 0.7) items.push("gloves");
      if (ir > 0.6) items.push("wristbands");
      break;
    case "nineties":
      cap = helmet ? "helmet" : "modern"; flap = 1; legs = pick(jr, [["long", 6], ["stirrups", 3], ["high", 1]]);
      hairStyle = pick(hr, [["short", 60], ["long", 15], ["shaved", 10], ["crew", 15]]);
      face = pick(fr, [["goatee", 30], ["mustache", 15], ["none", 45], ["chinstrap", 10]]);
      if (role === "bat") items.push("gloves");
      if (ir > 0.6) items.push("wristbands");
      if (ir < 0.1) items.push("eyeblack");
      break;
    case "aughts":
      cap = helmet ? "helmet" : "modern"; flap = 1; legs = pick(jr, [["long", 7], ["high", 3]]);
      hairStyle = pick(hr, [["short", 50], ["long", 18], ["shaved", 17], ["crew", 15]]);
      face = pick(fr, [["goatee", 30], ["chinstrap", 15], ["beard", 12], ["none", 43]]);
      if (role === "bat") { items.push("gloves"); if (kr < 0.35) items.push("armguard"); }
      if (ir < 0.25) items.push("eyeblack");
      if (ir > 0.75) items.push("wristbands");
      break;
    case "modern":
      cap = helmet ? "helmet" : "modern"; flap = 1; legs = pick(jr, [["long", 6], ["high", 4]]);
      hairStyle = pick(hr, [["short", 45], ["long", 22], ["shaved", 13], ["crew", 20]]);
      face = pick(fr, [["beard", 35], ["bigbeard", 15], ["goatee", 10], ["none", 40]]);
      if (role === "bat") { items.push("gloves"); if (kr < 0.3) items.push("armguard"); if (kr > 0.9) items.push("jawguard"); }
      if (ir < 0.25) items.push("sleeve");
      if (ir > 0.82) items.push("chain");
      break;
  }
  if (role === "catch") cap = "backwards";
  if (age <= 22 && face !== "none" && (era === "golden" || era === "postwar" || fr > 0.5)) face = "none";
  if (me() < 0.04) items.push("glasses");
  const sig = signature(c);
  for (const it of sig.items) if (!items.includes(it)) items.push(it);
  // A star of the modern game gets the gold.
  if (sig.items.includes("star") && (era === "modern" || era === "aughts" || era === "nineties") && role !== "catch") {
    if (!items.includes("chain")) items.push("chain");
    if (era === "modern" && hr < 0.5) items.push("goldcleats");
  }
  if (items.includes("shades") && items.includes("glasses")) items.splice(items.indexOf("glasses"), 1);
  notes.push(...sig.notes);
  return { era, role, lefty, skin, shade, hair, hairStyle, face, build, cap, flap, collar, sleeves, legs, items, notes };
}

// --- Kits --------------------------------------------------------------------

const VINTAGE = ["#8c2f24", "#22466b", "#2f5a3a", "#5a3f7f", "#b3362b", "#0f2a4a", "#7a1f3d", "#1f4e8c", "#c8692f", "#2a7a7a", "#6b4a1f", "#1b1d1a"];
const LOUD = ["#f2b53a", "#4f8fbf", "#c8692f", "#2f6b3a", "#b3362b", "#e3d36b"];

/** A real club-season's kit (no real colors: a period palette dealt by the club id). */
export function kitOf(team: string | undefined, year: number, away = false): Kit {
  const h = hash(team ?? "x");
  const trim = VINTAGE[h % VINTAGE.length]!;
  const old = year < 1960;
  const base = away ? (old ? "#9f9a8c" : "#b4b3ab") : old ? "#efe5cc" : "#f4f1e8";
  const era = eraOf(year);
  // The seventies' bright pullovers, for some clubs.
  if (era === "seventies" && year >= 1971 && (h >> 4) % 3 === 0 && !away) {
    const loud = LOUD[(h >> 8) % LOUD.length]!;
    return { jersey: loud, pants: (h >> 12) % 2 ? loud : "#f4f1e8", trim, letters: trim, cap: trim, brim: loud, under: trim };
  }
  return { jersey: base, pants: base, trim, letters: trim, cap: trim, brim: era === "seventies" && (h >> 6) % 2 ? "#f4f1e8" : trim, pinstripes: !away && (h >> 10) % 5 === 0, under: old ? "#2a2724" : trim };
}

/** A club's own uniform as a sprite kit. */
export function kitFromUniform(u: { home: string; road: string; trim: string; letters: string; cap: string; brim: string; pattern: string; alt?: string }, away = false): Kit {
  const jersey = away ? u.road : u.home;
  return { jersey, pants: jersey, trim: u.trim, letters: u.letters, cap: u.cap, brim: u.brim, pinstripes: u.pattern === "pinstripes" && !away, under: u.trim };
}
