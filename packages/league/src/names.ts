/**
 * Club and league names. Real club names appear only as historical labels
 * (D-082): user clubs and leagues get names of their own. The suggester
 * offers period-flavored originals so nobody stares at an empty box.
 */
import { Rng } from "@prime/engine";

/** Nicknames of major league clubs, current and historical, and of Negro Leagues clubs (lowercase). */
const REAL_NICKNAMES = [
  // Current MLB.
  "diamondbacks", "d-backs", "braves", "orioles", "red sox", "cubs", "white sox", "reds", "guardians", "rockies", "tigers",
  "astros", "royals", "angels", "dodgers", "marlins", "brewers", "twins", "mets", "yankees", "athletics", "a's", "phillies",
  "pirates", "padres", "giants", "mariners", "cardinals", "rays", "devil rays", "rangers", "blue jays", "nationals",
  // Former MLB.
  "expos", "senators", "pilots", "colt .45s", "colt 45s", "browns", "naps", "highlanders", "superbas", "bridegrooms",
  "beaneaters", "doves", "rustlers", "bees", "spiders", "alleghenys", "infants", "orphans", "colts", "blues", "bronchos",
  "americans", "somersets", "pilgrims", "quakers", "grays", "wolverines", "maroons", "perfectos", "robins", "packers",
  "terrapins", "hoosiers", "whales", "tip-tops", "brookfeds", "rebels", "peppers", "buffeds",
  // Negro Leagues.
  "monarchs", "crawfords", "homestead grays", "black barons", "elite giants", "black yankees", "newark eagles", "american giants",
  "clowns", "buckeyes", "hilldales", "hilldale", "abc's", "black sox",
  "cuban stars", "new york cubans", "lincoln giants", "royal giants", "bacharach giants", "darby daisies",
];
const LEAGUE_NAMES = ["major league baseball", "mlb", "american league", "national league", "negro national league", "negro american league", "minor league baseball", "milb"];

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/**
 * True when a name is a real club's or league's: an exact nickname, or a name
 * ending in a distinctive one ("Boston Red Sox", "the Yankees"). Generic words
 * that a real club also used ("Stars", "Eagles") are fine on their own.
 */
export function isRealClubName(name: string): boolean {
  const n = fold(name).replace(/^the /, "");
  if (LEAGUE_NAMES.includes(n)) return true;
  return REAL_NICKNAMES.some((r) => n === r || n.endsWith(` ${r}`));
}

/**
 * Town and nickname pairs that belong together: the nickname is what the town
 * is known for (a foundry town's Ironmen, a harbor's Foghorns), not a random
 * draw. Used when a club has no home town yet, and for CPU clubs.
 */
const PAIRS: [string, string][] = [
  ["Harbor City", "Foghorns"], ["Lakeshore", "Gulls"], ["Iron Hill", "Miners"], ["Copper Falls", "Prospectors"],
  ["Union Station", "Conductors"], ["Dry Creek", "Twisters"], ["Bay Ridge", "Ferrymen"], ["Granite City", "Stonecutters"],
  ["Northside", "Streetcars"], ["Twin Rivers", "Rafters"], ["Foundry Row", "Ironmen"], ["Gaslight Hill", "Lamplighters"],
  ["Cedar Grove", "Woodchoppers"], ["Westfield", "Haymakers"], ["Brickyard", "Masons"], ["Bluff City", "Riverboats"],
  ["Steamtown", "Engineers"], ["Mill Creek", "Millers"], ["Kettle Hill", "Boilermakers"], ["Signal Hill", "Signalmen"],
  ["Riverbend", "Paddlers"], ["Salt Flats", "Speedsters"], ["Cannery Row", "Sardines"], ["Coal Valley", "Diggers"],
  ["Silver Lake", "Anglers"], ["Thunder Ridge", "Bolts"], ["Pine Hollow", "Owls"], ["Lighthouse Point", "Keepers"],
  ["Wheatland", "Harvesters"], ["Canal Street", "Lockkeepers"], ["Red Rock", "Roadrunners"], ["Hollow Creek", "Bullfrogs"],
];

/** Nicknames that suit any town: old ballpark words. */
const ANYWHERE = [
  "Barnstormers", "Night Owls", "Ballhawks", "Haymakers", "Sandlotters", "Fireflies", "Hot Stoves", "Lamplighters",
  "Bleacher Bums", "Knucklers", "Spitballers", "Fungo Kings", "Sluggers", "Railbirds", "Grinders", "Scorekeepers",
];

/** What a home town's climate and altitude suggest (the place data has all four). */
export interface HomeHint { town: string; elev?: number; temp?: number; humidity?: number; windMph?: number }

function fitting(h: HomeHint): string[] {
  const out: string[] = [];
  if ((h.elev ?? 0) >= 4000) out.push("Summits", "Peaks", "Altitude");
  if ((h.temp ?? 72) >= 82) out.push("Scorchers", "Dust Devils", "Sidewinders");
  if ((h.temp ?? 72) <= 64) out.push("Fog Cutters", "Icebreakers", "Frost");
  if ((h.windMph ?? 0) >= 11) out.push("Gales", "Windjammers", "Twisters");
  if ((h.humidity ?? 0) >= 75) out.push("Steamers", "Mosquitoes");
  return out;
}

const KNOWN_NICKS = [...PAIRS.map(([, k]) => k), ...ANYWHERE, ...fitting({ town: "", elev: 9999, temp: 99, windMph: 99, humidity: 99 }), ...fitting({ town: "", temp: 0 })];

/** Real clubs' nicknames of two words, so "Boston Red Sox" is the Red Sox and never the Sox (D-205). Labels for historical clubs only. */
const REAL_TWO = [
  "Red Sox", "White Sox", "Black Sox", "Grey Sox", "Blue Jays", "Devil Rays", "Red Stockings", "White Stockings", "Brown Stockings", "Blue Stockings",
  "Red Caps", "White Caps", "Black Caps", "Forest Citys", "Elm Citys", "Mountain City", "Dark Blues", "Blue Legs", "Ruby Legs", "Blue Birds", "Outlaw Reds", "Colt .45's",
  "Ward's Wonders", "Kelly's Killers", "Elite Giants", "Royal Giants", "American Giants", "Bacharach Giants", "Lincoln Giants", "Leland Giants", "Columbia Giants",
  "Quaker Giants", "Mohawk Giants", "Fence Giants", "X Giants", "Lincoln Stars", "Tate Stars", "Cuban Stars", "Black Barons", "Black Yankees", "Black Crackers", "Black Senators",
];

/** Every nickname of more than one word a club can have, longest first, folded once: names are read for every game of a season. */
const MANY_WORDS = [...KNOWN_NICKS, ...REAL_TWO].filter((k) => k.includes(" ")).map((k) => ({ k: fold(k), n: k.length })).sort((a, b) => b.n - a.n);

/** A club name's nickname: a known one of two words ("Bleacher Bums", "Red Sox"), else the last word. A place after "of" isn't it ("Los Angeles Angels of Anaheim"). */
export function nicknameOf(name: string): string {
  const n = name.trim().replace(/(\S+ \S+) of \S+$/, "$1"), f = fold(n);
  const known = MANY_WORDS.find((x) => f === x.k || f.endsWith(` ${x.k}`));
  return known ? n.slice(n.length - known.n) : n.split(/\s+/).slice(-1)[0] ?? n;
}
const nickOf = nicknameOf;

/**
 * A few club names for the name box, seeded so a reroll changes them. With a
 * home town, each is that town plus a nickname that fits it (its altitude and
 * game-time weather first, then classic ballpark words). Without one, they are
 * matched town-and-nickname pairs. No two clubs in `taken` share a town or a
 * nickname while the lists last.
 */
export function suggestClubNames(seed: string, n = 4, taken: string[] = [], home?: HomeHint): string[] {
  const rng = new Rng(`names:${seed}`);
  const used = new Set(taken.map(fold));
  const nicks = new Set(taken.map((t) => fold(nickOf(t))));
  const towns = new Set<string>();
  for (const t of taken) for (const [town] of PAIRS) if (fold(t).startsWith(`${fold(town)} `)) towns.add(town);
  const shuffle = <T,>(xs: T[]) => xs.map((x) => ({ x, k: rng.next() })).sort((a, b) => a.k - b.k).map((o) => o.x);
  const out: string[] = [];
  const ok = (name: string, nick: string) => name.length <= 32 && !used.has(fold(name)) && !nicks.has(fold(nick)) && !isRealClubName(name) && !out.includes(name);
  if (home?.town) {
    const town = home.town.trim();
    for (const nick of [...shuffle(fitting(home)), ...shuffle(ANYWHERE), ...shuffle(PAIRS.map(([, k]) => k))]) {
      if (out.length >= n) break;
      const name = `${town} ${nick}`;
      if (ok(name, nick)) out.push(name);
    }
    if (out.length) return out;
  }
  for (const pass of [0, 1]) {
    for (const [town, nick] of shuffle(PAIRS)) {
      if (out.length >= n) break;
      const name = `${town} ${nick}`;
      if (pass === 0 ? ok(name, nick) && !towns.has(town) : !used.has(fold(name)) && !out.includes(name)) { out.push(name); towns.add(town); }
    }
  }
  // A league bigger than the list: number the extra clubs rather than come up short.
  for (let i = 2; out.length < n; i++) out.push(`${PAIRS[i % PAIRS.length]![0]} ${PAIRS[i % PAIRS.length]![1]} ${i}`.slice(0, 32));
  return out;
}

export function validateClubName(name: string, others: string[] = []): string | null {
  const n = name.trim();
  if (!n) return "Give your club a name.";
  if (n.length > 32) return "Keep it to 32 characters.";
  if (isRealClubName(n)) return "That is a real club's name. Real names appear only as historical labels; pick one of your own.";
  if (others.some((o) => fold(o) === fold(n))) return "Another club in this league already has that name.";
  return null;
}
