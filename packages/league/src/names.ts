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

const PLACES = [
  "Harbor City", "Riverbend", "Lakeshore", "Iron Hill", "Copper Falls", "Union Station", "Prairie", "Bay Ridge", "Granite",
  "Elm Street", "Northside", "Southpaw", "Twin Rivers", "Foundry", "Lamplight", "Cedar Grove", "Westfield", "Brickyard",
  "Bluff City", "Steamtown", "Mill Creek", "Ferry Point", "Ashland", "Pine Barrens", "Kettle Hill", "Signal Hill",
];
const NICKNAMES = [
  "Lamplighters", "Ironmen", "Pennants", "Hot Stoves", "Night Owls", "Bandboxes", "Barnstormers", "Ballhawks",
  "Spitballers", "Knucklers", "Sluggers", "Fungo Kings", "Shoebox Boys", "Scorekeepers", "Rail Splitters", "Steamers",
  "Haymakers", "Foghorns", "Grinders", "Railbirds", "Firemen", "Bleacher Bums", "Sandlotters", "Woodchoppers", "Box Scorers",
];

/** A few original club names for the name box, seeded so a reroll changes them. */
export function suggestClubNames(seed: string, n = 4, taken: string[] = []): string[] {
  const rng = new Rng(`names:${seed}`);
  const out = new Set<string>();
  const used = new Set(taken.map(fold));
  // A league reads better when no two clubs share a town or a nickname
  // ("Kettle Hill Ironmen" and "Kettle Hill Bleacher Bums"): avoid both while
  // the word lists last, then allow repeats rather than come up short.
  const towns = new Set<string>(), nicks = new Set<string>();
  for (const t of taken) for (const p of PLACES) if (fold(t).startsWith(`${fold(p)} `)) { towns.add(p); nicks.add(t.slice(p.length + 1)); }
  for (let tries = 0; out.size < n && tries < 400; tries++) {
    const town = PLACES[Math.floor(rng.next() * PLACES.length)]!, nick = NICKNAMES[Math.floor(rng.next() * NICKNAMES.length)]!;
    const fresh = tries < 300 ? !towns.has(town) && !nicks.has(nick) : true;
    const name = `${town} ${nick}`;
    if (fresh && !used.has(fold(name)) && !isRealClubName(name)) { out.add(name); towns.add(town); nicks.add(nick); }
  }
  return [...out];
}

export function validateClubName(name: string, others: string[] = []): string | null {
  const n = name.trim();
  if (!n) return "Give your club a name.";
  if (n.length > 32) return "Keep it to 32 characters.";
  if (isRealClubName(n)) return "That is a real club's name. Real names appear only as historical labels; pick one of your own.";
  if (others.some((o) => fold(o) === fold(n))) return "Another club in this league already has that name.";
  return null;
}
