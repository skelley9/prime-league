/**
 * What a saved league is (D-097). Plain JSON, versioned, so a league moves
 * between this browser, a copied save code and, later, the league server
 * without change. Cards are stored by id and looked up in the pool.
 */
import type { Moment } from "./rookies.js";
import type { AlmanacNote } from "./almanac.js";
import type { ExpansionPlan } from "./expand.js";
import type { FormState } from "./form.js";
import type { LeagueSettings } from "@prime/league";
import type { ParkSpec } from "@prime/parks";
import type { OrderStyle } from "@prime/draft";
import type { GameSummary, ManagerPlan, SeasonState } from "@prime/season";
import type { BullpenRole, ManagerSettings } from "@prime/engine";
import type { Manner } from "./boothwords.js";
import type { SeasonRecord } from "./history.js";
import type { Card, DevTraits } from "@prime/draft";

/** A dynasty's own players (D-163). Cards are full cards (the pool can't make them); real cards stay in the data. */
export interface DynastyState {
  /** This season's grown, aged and generated cards: every one on a roster or a reserve, and the rookie class still unsigned. */
  cards: Card[];
  /** Development traits by person id. */
  traits: Record<string, DevTraits>;
  /** Scouts' potential, 20-80, by card id (prospects): the league's one report, a little off the truth. */
  potential?: Record<string, number>;
  /** The rookie draft of this offseason. `order` is club ids, one per pick; `picks` fills as clubs choose (card id, or null for a pass). */
  draft?: { season: number; class: string[]; order: string[]; picks: (string | null)[] };
  /** The real player a generated prospect is built on ("Name 1985"), by person id: scouting reports only. */
  comps?: Record<string, string>;
  /** Who retired this offseason (names), for the news and the record. */
  retired?: string[];
  /** Every person who has retired in this league (D-165): never signed or drafted again. */
  gone?: string[];
  /** In-season development (D-172): this season's change for each player, and how much of it shows. */
  form?: FormState;
}

export const SAVE_VERSION = 11;

export type ParkChoice =
  | { kind: "neutral"; /** What a real club's park was called, where its numbers weren't kept and it plays like any other (D-208). */ name?: string }
  | { kind: "real"; key: string; name: string }
  | { kind: "custom"; name: string; spec: ParkSpec; libId?: string };

/**
 * Where a club or a park is: a real U.S. place (with its elevation and
 * game-time climate from public-domain federal data) or a made-up one with
 * everything set by hand.
 */
export interface Place {
  kind: "town" | "custom";
  name: string;
  /** Two-letter state for a real place. */
  state?: string;
  lat: number;
  lon: number;
  /** Feet above sea level. */
  elev: number;
  /** Game-time (evening, April-September) temperature F, humidity %, and the prevailing wind: mph and the compass bearing it blows FROM. */
  temp: number;
  humidity: number;
  windMph: number;
  windFrom: number;
  /** Average wind speed at game time, mph (a real place). The prevailing push above is what's left once a season of shifting winds cancels out. */
  windAvg?: number;
  /** Where the climate came from (station name), for a real place. */
  station?: string;
  /** People who live there (Census 2020 for a real place; set by hand for your own). Fills the stands; never changes a game. */
  pop?: number;
  /** A made-up place saved in the person's town library (D-131). */
  id?: string;
  /** What the town looks like around its park (D-150): it sets the neighborhood in the park drawing. Unset: from its size and elevation. */
  scene?: Scene;
  /** The town's nickname ("The Rail City"), what it's known for, and the year it was founded. Color only. */
  nick?: string;
  trade?: string;
  founded?: number;
  /** Not picked before Opening Day (D-204): the league found the club this town ("dealt"), or its manager has picked one since ("picked"). Either way it can still change this season. */
  late?: "dealt" | "picked";
}

/** Around the park (D-150). */
export type Scene = "town" | "downtown" | "waterfront" | "farm" | "desert" | "woods" | "mountains";

/** How a club is talked about (D-150): media and fan color, and a little fan loyalty at the gate. Never touches a game. */
export type Persona = "upstart" | "lovable" | "cursed" | "powerhouse" | "dynasty" | "bluecollar" | "glamour" | "mavericks";

/** A club's uniform (D-150): drawn in the studio, on cards and in the live game. Colors are hex. */
export interface Uniform {
  /** Home jersey, road jersey, the trim (piping, letters' outline), the letters, the cap and its brim. */
  home: string;
  road: string;
  trim: string;
  letters: string;
  cap: string;
  brim: string;
  pattern: "plain" | "pinstripes" | "piping" | "sash" | "vest" | "yoke" | "chest";
  font: "script" | "block" | "arched" | "pixel";
  /** What the chest says at home; the road jersey says the town when there is one. */
  word: "name" | "abbr" | "town";
  sleeves: "short" | "long" | "striped";
  socks: "stirrups" | "high" | "low";
  /** The alternate jersey's color (D-173); unset: no alternate. */
  alt?: string;
  /** What the cap wears: the letters, or the logo. */
  capMark?: "letters" | "logo";
  /** A number on the front, under the letters (0-99). */
  number?: number;
  /** The logo as a patch on the sleeve. */
  patch?: boolean;
  /** A stripe down the pants, in the trim. */
  pantStripe?: boolean;
  /** Belt color (unset: ink). */
  belt?: string;
}

export interface ClubIdentity {
  persona?: Persona;
  /** Year the club says it was founded (flavor). */
  founded?: number;
  /** What the papers call them ("the Bums"). */
  nickname?: string;
  motto?: string;
  uniform?: Uniform;
  /** The club's colors (D-173): main, second and accent. The logo, uniforms and park paint start from them. */
  colors?: [string, string, string];
  /** Its voice on the radio (D-210), where the manager has a say: the name, how it talks, and the home run call. Anything unset is the league's. */
  radio?: { name?: string; manner?: Manner; call?: string };
}

/** A park in the person's own library: kept across leagues, usable by any club they run. */
export interface MyPark {
  id: string;
  name: string;
  spec: ParkSpec;
  place?: Place;
  /** Compass bearing from home plate to center field (0 = north). */
  orient: number;
  created: number;
  updated: number;
}

/** A club logo from the designer (D-133): shape, colors, a monogram and an optional pixel icon. */
export interface ClubLogo {
  shape: "circle" | "shield" | "diamond" | "square" | "hex" | "pennant";
  bg: string;
  fg: string;
  accent: string;
  text: string;
  font: "block" | "serif" | "pixel";
  icon?: string;
  /**
   * How the pieces sit (D-173): a badge (the shape, letters and icon), a
   * roundel (a ring of words around them), a crest (a shield with a ribbon), a
   * script wordmark with a tail, or letters over crossed bats. Unset: badge.
   */
  layout?: "badge" | "roundel" | "crest" | "script" | "bats";
  /** The words on a roundel's ring or a crest's ribbon, and a script logo's wordmark. */
  words?: string;
  /** A year for the ring or ribbon ("EST. 1921"). */
  year?: number;
}

export interface ClubSave {
  id: string;
  name: string;
  /** Three or four letters for scoreboards. */
  abbr: string;
  /** Run by a person on this device (several people can share a device and take turns). */
  human: boolean;
  /** Who runs it: a person's name, or the CPU style's name. */
  manager: string;
  /** Auto-fill style the CPU drafts with (and a person's "fill the rest" uses). */
  style: string;
  /** The club's own logo (D-133), from the built-in designer; unset shows the pennant. */
  logo?: ClubLogo;
  /** Pennant color index (PENNANTS). */
  color: number;
  /** Persona, nickname, motto and uniform (D-150). Media and fans only. */
  identity?: ClubIdentity;
  park: ParkChoice;
  /** The club's home town (real or made up). */
  home?: Place;
  /** How the club splits its roster (D-104): pitchers carried and starters among them. Unset: the league default. */
  shape?: { pitchers: number; rotation: number };
  /** A real club-season (D-161): its real roster, no cap, and the record to measure against. */
  real?: { year: number; id: string; lg: string; w?: number; l?: number; /** The man who really managed it (D-208). */ mgr?: string };
  /** Roster by slot id (C, 1B ... SP1, CL, RP1, BN1) -> card id. */
  slots: Record<string, string>;
  orderStyle: OrderStyle;
  /** In-game tendencies (engine ManagerSettings, D-105): hook, steals, bunts, and the newer ones when set. */
  tactics: { hook: number; steal: number; bunt: number } & Partial<Omit<ManagerSettings, "hook" | "steal" | "bunt">>;
  /**
   * The person's plan (D-105): platoons, batting orders, backups, rest, the
   * bench order, pitching rules and bullpen roles. Card ids as in `slots`.
   * Anything unset is the manager's call (recommended).
   */
  plan?: ManagerPlan & { roles?: Record<string, BullpenRole> };
  /** Dynasty (D-163): the reserve, card ids of players held outside the active roster and the cap (drafted rookies wait here). */
  farm?: string[];
  /** Its manager says the roster is done (D-148). Any roster change clears it. */
  ready?: boolean;
  /** Its manager left the rookie draft to the scouts (D-191): they make every pick the club has this offseason. */
  autoPick?: boolean;
  /** Online (D-106): the account that runs this club. */
  uid?: string;
  /** Cash sent or received in trades this season ($M): added to payroll against the cap (D-114). */
  capAdj?: number;
  /** Dead money this season ($M): what's still owed to players released in season (D-138). */
  dead?: number;
  /** This season's cap change carried from last season ($M): rollover in, luxury tax out (D-138). */
  capBonus?: number;
  /**
   * Rivalries (D-183): "auto" counts every rival the league makes (division,
   * distance, results, picks); "mine" shows only the clubs this club picked.
   * Names: what this club calls a rivalry, by the other club's id.
   */
  rivalry?: { mode?: "auto" | "mine"; picks?: string[]; names?: Record<string, string> };
  /** Where the club played before it moved (D-188): its old name and town, through season `until`. */
  formerly?: { name: string; town?: string; until: number }[];
  /** The season an expansion club first plays (D-188). */
  joined?: number;
}

/**
 * An in-season move (D-114): a trade, a release, a signing or a waiver claim.
 * Moves are a log every copy of the league shares; `LeagueSave.done` lists the
 * ones this copy has carried out, so two people acting at once never lose a
 * move and none is carried out twice (see game/moves.ts).
 */
export type Tx =
  | {
      id: string; kind: "trade"; at: number; day: number;
      /** Club ids: `from` offers, `to` answers. */
      from: string; to: string;
      /** Card ids `from` sends, and asks for back. */
      give: string[]; get: string[];
      /** $M `from` sends with the players (negative: asks for). */
      cash: number;
      status: "offered" | "review" | "accepted" | "declined" | "withdrawn" | "vetoed" | "failed";
      /** Bumped on every status change; the higher one wins when copies meet. */
      rev: number;
      /** Club ids whose managers object (league-vote review). */
      objections: string[];
      /** Game day the review ends. */
      reviewUntil?: number;
      note?: string;
    }
  /** `temp`: a stopgap making way for a claimed player (D-194): no dead money, and no move used up. */
  | { id: string; kind: "release"; at: number; day: number; club: string; card: string; note?: string; temp?: boolean }
  /** `drop`: the player he replaces, let go in the same move. */
  | { id: string; kind: "sign"; at: number; day: number; club: string; card: string; slot: string; drop?: string; temp?: boolean; note?: string; status?: "failed" }
  /** `drop`: who makes way for him if the claim wins (`temp`: a stopgap signed into the open spot he was claimed for). */
  | { id: string; kind: "claim"; at: number; day: number; club: string; card: string; slot: string; drop?: string; temp?: boolean; note?: string; status?: "won" | "lost" };

/** A Hall of Famer (D-115): a player by his league career, or a manager. */
export interface HallMember {
  kind: "player" | "manager";
  /** Person id for a player, club id for a manager. */
  key: string;
  name: string;
  /** Inducted after this season. */
  season: number;
  /** One plaque line: "41.2 WAR in 5 seasons, 2 MVPs". */
  line: string;
  clubs: string[];
  /** His best season's card, for the bust, and his first and last season with the club (D-207). */
  card?: string;
  span?: [number, number];
}

export interface SeriesState {
  round: number;
  /** Club indices; `a` is the higher seed and has home field. */
  a: number;
  b: number;
  seedA: number;
  seedB: number;
  bestOf: number;
  winsA: number;
  winsB: number;
  /** Indices into the postseason state's games list. */
  games: number[];
  winner?: number;
}

export interface Postseason {
  state: SeasonState;
  /** Seeds, best first: club indices. */
  seeds: number[];
  series: SeriesState[];
  round: number;
  champion?: number;
}

export interface NewsItem {
  day: number;
  text: string;
  /** Club ids the item is about. */
  clubs: string[];
  kind: "game" | "milestone" | "league";
  /** Front-page news: the paper leads with it for a few days (D-205). */
  big?: true;
}
/** The line a new season opens with. */
export const openLine = (n: number, league: string) => `Season ${n} of ${league} is open for building`;
/**
 * This season's news, newest first (D-201). The list runs on from one season
 * to the next, and a day's number says nothing about which: last season's day
 * 6 is not this season's. What was written with the line a season opens with
 * (the books, the Hall of Fame, a club that moved) is the new season's.
 */
export function seasonNews(save: Pick<LeagueSave, "news" | "seasonNo">): NewsItem[] {
  const n = save.seasonNo ?? 1;
  let end = save.news.findIndex((x) => x.day === 0 && x.text.startsWith(`Season ${n} of `) && x.text.includes(" is open for building"));
  if (end < 0) return save.news;
  while (save.news[end]?.day === 0) end++;
  return save.news.slice(0, end);
}

/** The lines of a list (newest first) written while the clubs were being built, before the first "Play ball!": there is no day 1 yet (D-207). */
export function springNews(save: Pick<LeagueSave, "phase">, list: NewsItem[]): Set<NewsItem> {
  const at = save.phase === "build" ? 0 : list.findIndex((x) => x.day === 0 && x.text.startsWith("Play ball!")) + 1;
  return new Set(save.phase !== "build" && !at ? [] : list.slice(at).filter((x) => x.day === 0));
}

/** What an All-Star was picked for (D-206): one of the nine, a reserve ("r": catcher, middle and corner infield, outfield, anywhere) or a pitcher. */
export type StarSlot = "C" | "1B" | "2B" | "3B" | "SS" | "LF" | "CF" | "RF" | "DH" | "rC" | "rMI" | "rCI" | "rOF" | "rUT" | "SP" | "RP";
/** One All-Star: his season key ("cardId@clubId"). A guest plays for the other side, which had nobody for the spot. */
export interface StarSpot { id: string; slot: StarSlot; guest?: true }
/** The All-Star Game (D-206, game/allstar.ts): its sides from the day they're named, and the game once it's played. */
export interface StarGame {
  /** The season it belongs to: an older one's is out of date. */
  season: number;
  /** "old" is seasons through `at` ("year"), or players of `at` and older ("age"); "new" is everyone else. */
  by: "year" | "age";
  at: number;
  /** The club whose park it's in. */
  host: string;
  /** The nine first, most votes first, then the reserves, then the pitchers, the starter ahead of the rest. */
  old: StarSpot[];
  new: StarSpot[];
  /** The best seasons that weren't picked, with their wins above replacement on the day. */
  out?: { id: string; war: number }[];
  /** Once it's played: the result ("old" and "new" are its clubs) and the most valuable player. */
  g?: GameSummary;
  mvp?: { id: string; line: string };
}

export interface LeagueSave {
  v: number;
  id: string;
  name: string;
  presetId: string;
  settings: LeagueSettings;
  dataset: string;
  seed: string;
  created: number;
  updated: number;
  clubs: ClubSave[];
  /** Build: the open draft. Season: the regular season. Post: playoffs. Done: a champion. */
  phase: "build" | "season" | "post" | "done";
  /** The club on screen (a person's club). */
  active: number;
  season?: SeasonState;
  post?: Postseason;
  news: NewsItem[];
  /** A scheduled league's calendar (D-100): see clock.ts. */
  clock?: { start: number; done: number; tz?: number };
  /** The moment the season starts by itself, and the clock it was set on (D-209): named by the commissioner, gone once it has. See opening.ts. */
  opening?: { at: number; tz: number };
  /** Which season this is, from 1 (D-101). */
  seasonNo: number;
  /** Finished seasons, oldest first (D-101): the record book reads these. */
  history: SeasonRecord[];
  /** An online league (D-106): its row on the league server, invite code, commissioner and the version this copy was built on. */
  online?: { id: string; code: string; owner: string; version: number };
  /** In-season moves, oldest first, and the ids this copy has carried out (D-114). */
  tx?: Tx[];
  done?: string[];
  /** Dynasty (D-163): every player who has grown, aged or been made up in this league, his traits, and this offseason's rookie draft. */
  dyn?: DynastyState;
  /** The Hall of Fame (D-115), in order of induction. */
  hall?: HallMember[];
  /** Rookie moments (D-185): call-ups and firsts, oldest first. */
  moments?: Moment[];
  /** This season's feats for the almanac (D-186), moved to the archive when the season closes. */
  notes?: AlmanacNote[];
  /** This season's All-Star Game (D-206), or an older one's until the next is named: read it with `starGame`. */
  star?: StarGame;
  /** An expansion being planned this offseason (D-188). */
  expansion?: ExpansionPlan;
  /** Every expansion draft: the season the new clubs joined, and who they took from whom. */
  expansionLog?: { season: number; clubs: string[]; picks: { to: string; card: string; from: string }[] }[];
  /**
   * Who holds each club's seat, and since when (D-190): the latest change wins
   * when two copies meet, so a seat given back or freed by the commissioner
   * stays free even if the old manager's device saves later.
   */
  seats?: Record<string, { uid?: string; at: number }>;
  /** Divisions set at Opening Day (D-183): each club's division by club index, and the division names. Unset: club order. */
  divs?: { of: number[]; names: string[] };
}

/** One person runs both clubs: the same account online; offline, the same manager name on two human clubs. */
export function sameManager(save: LeagueSave, a: ClubSave, b: ClubSave): boolean {
  if (!a.human || !b.human) return false;
  if (save.online) return !!a.uid && a.uid === b.uid;
  return a.manager.trim().toLowerCase() === b.manager.trim().toLowerCase();
}

/** "Owls'", "Big Train's": a name as an owner. */
export const whose = (name: string) => `${name}${/s$/i.test(name) ? "'" : "'s"}`;

/** Pennant colors: ink-safe pairs drawn from the design palette (field, letter). */
export const PENNANTS: [string, string][] = [
  ["#1E3B2F", "#F2B53A"], ["#B3362B", "#F3EEE2"], ["#1F4E8C", "#F3EEE2"], ["#D0743A", "#1B1D1A"],
  ["#1B1D1A", "#F2B53A"], ["#5B3A6E", "#F3EEE2"], ["#2F6B5A", "#F3EEE2"], ["#B08A2E", "#1B1D1A"],
  ["#6E97CB", "#1B1D1A"], ["#E39A6B", "#1B1D1A"], ["#4A4A42", "#F3EEE2"], ["#7A2E3A", "#F3EEE2"],
];
