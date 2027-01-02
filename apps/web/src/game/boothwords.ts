/**
 * Everything the radio can say (D-210). The choosing is in game/booth.ts.
 *
 * A line is told in two beats, split at the bar: what the field shows as the
 * ball leaves the bat, then how it ends, which waits until the ball is down.
 * Names in braces are filled in:
 *
 *   {B} the batter, or the man on the move     {P} the pitcher      {F} who fields it
 *   {to} "to short"   {in} "at short"   {dir} "to left-center"   {deep} "left-center"
 *   {hole} "through the left side"   {line} "left" or "right" (the near corner)
 *   {R} who scores    {X} who is put out on the bases    {ups} who moves up
 *   {G} {H} the relay on a double play   {C} the catcher, {Cs} his ("Bench's")
 *   {N} the club at bat, {O} the club in the field   {old} who he comes in for
 *   {hn} the club's hits, {wn} the pitcher's walks, {num} a fielder's number ({numw} inside a sentence, {nd} in digits), {nums} "Six-four-three"
 *
 * A hit, a walk, a strikeout and a home run always say whose it is.
 *
 * Calls are made up for this game. None of them is a real announcer's: if a
 * line sounds like somebody you have heard, write another one.
 */

/** How a voice sounds (the club builder lists them). */
export type Manner = "painter" | "siren" | "oldhand" | "believer" | "storyteller" | "scorekeeper";

/** What a voice says its own way: each list is mixed in with what anybody would say. */
interface Lines {
  /** Plays told its own way, by bank; `ours` and `theirs` when its own club is at bat, or in the field. */
  plays?: Record<string, string[]>;
  ours?: Record<string, string[]>;
  theirs?: Record<string, string[]>;
  /** The first words of a broadcast. {hello} "Good evening", {park}, {sky} (the weather, or nothing), {A} at {H}, {SA} against {SH}, {B1} leads off, {crowd}. */
  open: string[];
  /** Strikeouts, whoever is batting; `got` when the voice's own club gets one, `lost` when one of its own goes down. */
  k: string[];
  got?: string[];
  lost?: string[];
  /** After a home run by the other club, and after a fine catch at the wall by one of its own. */
  ouch: string[];
  gem: string[];
  /** Between innings. */
  aside: Aside[];
  /** Good night: its club won (or it has none in the game), its club lost. */
  won: string[];
  beaten: string[];
}
/** A thing said between innings, if it fits: `when` lists what has to be true. */
export interface Aside { say: string; when?: When[] }
export type When =
  | "day" | "night" | "open" | "roof" | "still" | "windy" | "late" | "early" | "close" | "tied" | "rout"
  /** The voice's club is ahead, behind by a little, behind by a lot. */
  | "ahead" | "behind" | "sunk"
  /** Three up and three down; a club with two hits or fewer by the sixth; what's around the park. */
  | "quick" | "quiet" | "farm" | "waterfront" | "mountains" | "woods" | "desert" | "downtown";

export interface MannerDef { id: Manner; label: string; /** One thing it would say, to know it by. */ quote: string; /** What it shouts when its club hits one out. */ calls: string[]; lines: Lines }

/** What anybody would say. */
export const PLAYS: Record<string, string[]> = {
  "OUT:GB": [
    "Ground ball {to}.|{F} throws to first, in time.",
    "{B} bounces one {to}.|{F} gets him at first.",
    "Chopper {to} by {B}.|{F} waits on it and throws him out.",
    "Grounder {to}.|{F} is up with it, over to first.",
    "{B} hits it on the ground {to}.|Easy play for {F}.",
    "{B} hits a hard grounder {to}.|{F} stays with it and gets the out.",
    "A roller {to}.|{F} charges, throws, got him!",
    "{B} grounds one {to}.|{F} to first, no trouble.",
  ],
  "OUT:GB:1B": [
    "Ground ball to first.|{F} takes it to the bag himself.",
    "{B} bounces one to first.|{F} gloves it and steps on the bag.",
    "Grounder down toward first.|{F} has it, and wins the race to the bag.",
  ],
  "OUT:GB:P": [
    "Right back to the mound.|{F} turns and throws him out.",
    "Comebacker.|{F} knocks it down, and there's time.",
    "{B} taps one back to the mound.|{F} tosses to first.",
  ],
  "OUT:FB": [
    "Fly ball {dir}.|{F} is under it, and he has it.",
    "{B} lifts one {dir}.|{F} drifts over and puts it away.",
    "High fly {dir} by {B}.|{F} waits for it to come down, and it does.",
    "{B} puts one in the air {dir}.|{F} makes the catch.",
    "{B} gets under one.|{F} takes it in {deep}.",
    "Lazy fly {dir}.|{F} hardly has to move.",
    "Up it goes, {dir}.|{F} has room, and he makes the catch.",
  ],
  "OUT:FB:short": [
    "{B} hits a shallow fly {dir}.|{F} trots in and has it.",
    "Little looper {dir}.|{F} comes on and makes the catch.",
    "Short fly {dir}.|{F} calls everybody off and takes it.",
  ],
  "OUT:FB:deep": [
    "{B} sends one deep {dir}!|{F} goes back on it, and he has it.",
    "{B} hits it well, {dir}.|{F} runs it down.",
    "Long drive {dir} by {B}.|{F} gets there, and that's all it is.",
    "That one has a chance, {dir}…|no, {F} has room, and he takes it.",
  ],
  "OUT:FB:wall": [
    "{B} drives one deep {dir}! {F} is at the track…|and he hauls it in!",
    "That one has a chance, {dir}…|no! {F} takes it with his back to the wall.",
    "Long, long drive {dir} by {B}…|{F} leans on the wall and pulls it in!",
  ],
  "OUT:LD": [
    "Line drive {dir} by {B}…|right at {F}.",
    "{B} hits it on the nose…|and {F} is standing there.",
    "A rope {dir}…|caught by {F}.",
    "Hit hard…|but {F} has it. Tough luck for {B}.",
    "Liner {dir}.|{F} takes it on the run.",
  ],
  "OUT:LD:in": [
    "Line drive…|{F} snares it {in}!",
    "Liner…|and {F} goes up and gets it!",
    "{B} hits a bullet…|right into the glove of {F}.",
    "Hit hard…|but {F} has it. Tough luck for {B}.",
  ],
  "OUT:PU": [
    "Popped up.|{F} calls for it, and he has it.",
    "Way up in the air.|{F} waits, and there it is.",
    "{B} pops it up.|{F} puts it away.",
    "High pop {to}.|{F} squeezes it.",
    "{B} gets under it, straight up.|{F} has all day.",
  ],
  K: [
    "{B} strikes out swinging.",
    "Swing and a miss! Strike three to {B}.",
    "{P} gets {B} swinging.",
    "Strike three! {B} goes down.",
    "{B} swings through it. Strike three.",
    "{P} strikes out {B}.",
    "{B} chases one, and that's strike three.",
  ],
  BB: [
    "Ball four. {B} walks.",
    "{B} works a walk.",
    "{P} misses again, and {B} takes first.",
    "Four balls to {B}, and he trots down to first.",
    "{B} lets it go by. Ball four.",
  ],
  "BB:run": ["Ball four to {B}, and that forces in {R}!", "{P} walks {B} with the bases full, and {R} comes home!"],
  IBB: ["They put {B} on. Four wide, and he takes first.", "They want no part of {B}. He gets the free pass."],
  "IBB:run": ["They walk {B} on purpose with the bases full, and {R} comes home!"],
  HBP: ["That one hit him. {B} takes first.", "{B} can't get out of the way. Hit by the pitch.", "Inside, and it catches {B}. Take your base."],
  "HBP:run": ["That one hit {B}, with the bases full, and {R} comes home!"],
  "1B:ground": [
    "Ground ball {hole}…|base hit for {B}.",
    "{B} bounces one {hole}.|Base hit.",
    "Grounder {hole}.|Nobody gets to it, and {B} is aboard.",
    "Hit on the ground…|and it finds a hole. {B} has a single.",
    "{B} slaps one {hole}…|and that's a single.",
  ],
  "1B": [
    "{B} lines one {dir}.|Base hit.",
    "Soft liner {dir}…|and it drops in front of {F}. {B} is on.",
    "Line drive {dir}…|down for a hit. {B} has a single.",
    "{B} sends one {dir}.|{F} plays it on a hop. Single.",
    "{B} loops one {dir}…|and it falls in.",
  ],
  "1B:BUNT": ["{B} lays one down…|and beats it out!", "Bunt!|Nobody is going to get him. {B} is on with a hit."],
  "2B": [
    "Drive {dir}…|it's off the wall! {B} pulls into second.",
    "{B} drives one {dir}…|over {Fs} head! That's a double.",
    "Hit hard {dir}…|and it rolls to the wall. {B} has a double.",
  ],
  "2B:gap": [
    "Into the gap in {deep}…|and {B} has himself a double.",
    "{B} splits the outfielders in {deep}…|a stand-up double.",
    "Drive to {deep}…|it's off the wall! {B} pulls into second.",
  ],
  "2B:line": [
    "Down the {line}-field line…|fair! {B} goes into second with a double.",
    "{B} hits one past the bag at {bag}…|and it rolls to the corner. A double.",
  ],
  "3B": [
    "Deep {dir}…|{F} can't get there! {B} is flying, and that's a triple!",
    "{B} drives one {dir}…|past {F}, and he'll run all day. A triple!",
    "Into the corner in {line}…|and it kicks around! {B} slides into third with a triple!",
  ],
  HR: [
    "{B} hits it high and deep {dir}…|and it's gone!",
    "Drive {dir} by {B}, way back…|and over the {wall}!",
    "{B} sends one deep {dir}! {F} goes back, looks up…|and it's gone!",
    "{B} gets all of one, {dir}…|that's a home run!",
    "{B} hits it in the air {dir}. It's carrying, carrying…|and it's out of the park!",
  ],
  "HR:just": ["{B} sends one deep {dir}! {F} leaps at the wall…|and can't get it! Home run!", "Long fly {dir} by {B}…|and it just clears the {wall}! Home run!"],
  "HR:far": ["{B} crushes one {dir}!|No doubt about it: {far}!", "Oh, {B} hit that one {dir}…|{far}!"],
  SH: ["{B} drops the bunt.|{F} takes the out at first. {ups}", "{B} gives himself up with a bunt.|It works. {ups}"],
  "SH:run": ["{B} bunts, and here comes {R}…|he's in! The squeeze is on, and it works!"],
  SF: ["Fly ball {dir}, deep enough…|{R} tags, and he scores.", "{B} gets it in the air {dir}.|{F} makes the catch, and {R} comes home."],
  FC: ["Ground ball {to}.|{F} gets the force at second, and {B} is on.", "{B} bounces one {to}.|They get {X} at second. {B} beats the relay.", "Grounder {to}.|{F} takes the sure one, {X} at second."],
  "FC:home": ["Ground ball {to}.|{F} comes home with it, and {X} is out at the plate!"],
  "FC:BUNT": ["{B} bunts, too hard.|{F} gets {X} at {base}.", "{B} bunts it right at {F}.|He goes to {base}, and {X} is out."],
  ROE: [
    "Ground ball {to}…|{F} boots it! {B} is safe on the error.",
    "Grounder {to}.|{F} throws it away! {B} is aboard.",
    "{B} bounces one {to}…|and {F} can't find the handle. Error.",
  ],
  DP: [
    "Ground ball {to}. {F}…|to {G}, to {H}. Double play!",
    "{B} bounces one {to}.|{F} to {G} to {H}, and they turn two!",
    "Grounder {to}, tailor-made…|{F}, {G}, {H}. Two outs on one swing!",
  ],
  "DP:1B": ["Ground ball to first. {F}…|to {G} and back again. Double play!"],
  LDP: ["Line drive…|{F} has it, and he doubles off {X}!", "{B} hits it hard…|right at {F}, and {X} can't get back! Double play!"],
  WP: ["In the dirt, and it gets past {C}. {ups}", "Wild pitch! {ups}"],
  PB: ["It gets away from {C}. {ups}", "Passed ball. {ups}"],
  BK: ["Balk! {ups}"],
  SB: ["There goes {B}…|{Cs} throw, and he's in there! Stolen base.", "{B} is running…|the throw is late! He steals {base}.", "{B} breaks for {base}…|and he had it all the way."],
  CS: ["There goes {B}…|{C} throws, and they get him!", "{B} is running…|and {C} cuts him down at {base}!"],
  "SUB:P": ["Pitching change. {P} comes in for {old}.", "That's all for {old}. {P} has the ball.", "Here comes the hook for {old}. {P} is on."],
  // To start an inning.
  "SUB:P:new": ["{P} comes out to pitch the {inn}.", "A new arm for the {O}: {P}, to start the {inn}.", "{P} has the ball for the {inn}."],
  "SUB:PH": ["{B} will hit for {old}.", "{B} comes off the bench to hit for {old}."],
  "SUB:PR": ["{B} comes in to run for {old}.", "Fresh legs: {B} runs for {old}."],
  "SUB:DEF": ["{B} takes over {in} for {old}.", "A new man {in}: {B}, for {old}."],
};

/** How many are out, and the side retired. */
export const OUTS: string[][] = [[], ["One away.", "One down.", "One out."], ["Two away.", "Two down.", "Two out."], ["That's the side.", "And that's the inning.", "Side retired."]];

/** What a run does to the score: {n} the batting side's runs, {m} the other's. */
export const RUNS: Record<"first" | "lead" | "tie" | "near" | "back" | "pad", string[]> = {
  first: ["The {N} are on the board, {n}-{m}.", "That breaks the ice: {N} {n}, {O} {m}."],
  lead: ["The {N} lead, {n}-{m}!", "{n}-{m}, and the {N} are in front!"],
  tie: ["And we're tied at {n}!", "All even, {n}-{n}!"],
  near: ["It's a one-run game, {m}-{n}.", "{m}-{n} now, and it's a game again."],
  back: ["That makes it {m}-{n}.", "The {N} still trail, {m}-{n}."],
  pad: ["It's {n}-{m}, {N}.", "{n}-{m} now, {N}."],
};
/** What a home run is worth. */
export const SHOT = ["", "", "A two-run shot.", "Three runs score!", "A grand slam!"];
/** A win on the last swing. */
export const WALKOFF = ["And the {N} win it, {n}-{m}!", "That wins it! {N} {n}, {O} {m}!"];

/** Anybody's between-innings word from whoever pays for the broadcast. */
export const SPONSOR = ["This half inning is on {sponsor}. {slogan}", "A word from {sponsor}: {slogan}", "{sponsor} brings you this one. {slogan}"];
/** What is made or sold in town, and what they say about it. */
export const TRADES: [string, string][] = [
  ["Hardware", "If it squeaks, bring it in."], ["Radio Repair", "If you can hear this, you don't need us yet."], ["Auto Glass", "Park behind left field. We'll wait."],
  ["Dairy", "Milk on the step by six."], ["Bakery", "The rye is worth the walk."], ["Shoe Repair", "Your soles are safe with us."], ["Pickles", "A crunch you can hear from the cheap seats."],
  ["Root Beer", "Tastes like the seventh inning."], ["Furniture", "Sit down. You've earned it."], ["Hats", "Keep the sun in its place."], ["Laundry", "Grass stains are our life's work."],
  ["Ice & Coal", "Warm in January, cold in July."], ["Drug Store", "Two straws, no waiting."], ["Barber Shop", "Two bits, no sermons."], ["Bait & Tackle", "Open when the light is on."],
  ["Lumber", "Straight boards, straight answers."], ["Mattress Company", "Quiet since 1911."], ["Feed & Seed", "Everything starts small."], ["Plumbing", "We've seen worse."], ["Pie Shop", "Get there before the sixth."],
  ["Umbrellas", "It'll hold off. Buy one anyway."], ["Piano Tuning", "You know which key it is."],
];

/** Something for anybody to say between innings. */
export const ASIDES: Aside[] = [
  { say: "Time to stretch those legs.", when: ["late"] },
  { say: "The grounds crew is out dragging the infield." },
  { say: "Somebody left their headlights on. A green sedan, lot B.", when: ["night"] },
  { say: "The sun field is giving them fits out there.", when: ["day", "open"] },
  { say: "The roof is keeping the noise in.", when: ["roof", "close"] },
];

export const MANNERS: MannerDef[] = [
  {
    id: "painter", label: "The painter", quote: "Moths in the lights, and nobody in a hurry to go home.",
    calls: ["Gone, the way summer goes!", "Turn down the lamps and watch it go!", "That one belongs to the sky now!", "Out where the lights don't reach!"],
    lines: {
      open: [
        "{hello} from {park}. {sky} {SH} has the ball for the {H}, and {B1} steps in.",
        "The grass is cut, the lines are white, and it's the {A} at the {H}. {SA} against {SH}. {sky}",
      ],
      plays: {
        "1B": ["{B} drops one {dir}, soft as a hat on a bed.|Base hit.", "A clean line {dir}, like chalk on slate…|base hit for {B}."],
        "1B:ground": ["{B} sends one skipping {hole}…|and out onto the grass. Base hit.", "Ground ball {hole}, just past everybody's reach.|{B} has a single."],
        "OUT:GB": ["A bouncer {to}, quick as a rabbit.|{F} gathers it in and throws him out.", "{B} rolls one {to}, slow as a Sunday.|{F} picks it up, and across it goes. Out.", "On the ground {to}, kicking up a little dust.|{F} to first, and he's out."],
        "OUT:FB": ["{B} hits it high {dir}, small as an aspirin…|and {F} takes it out of the air.", "Up it floats, {dir}.|{F} drifts, and waits, and there it is.", "{B} sends one up to have a look around…|and it comes back down to {F}."],
        "OUT:LD": ["{B} hits it on a string, {dir}…|and {F} is at the other end of it."], "OUT:PU": ["Straight up, and it takes its time.|{F} waits underneath, and there it is."],
        "2B": ["{B} sends one {dir}, and it keeps on going…|he rounds first and takes second. A double."], HR: ["{B} lifts one {dir}, and everybody stands to watch…|it's gone!"],
        BB: ["Ball four, and {B} strolls down to first.", "{B} lets one drift by. Ball four."], DP: ["Ground ball {to}. {F}…|to {G}, to {H}, like passing the salt. Double play!"], "SUB:P": ["The bullpen gate swings open. {P} comes in for {old}."],
      },
      k: ["{B} swings at where it was. Strike three.", "Strike three, and {B} takes the long walk back.", "Nothing there but air. {B} strikes out."],
      ouch: ["Nothing to do but watch it.", "You could hear that one all the way out."],
      gem: ["{F} ran a long way to bring that one home.", "He made the whole outfield look small."],
      aside: [
        { say: "The shadows have reached the mound.", when: ["day", "late", "open"] }, { say: "There's a moon up over the left-field stands.", when: ["night", "open"] },
        { say: "The flag in center has gone to sleep.", when: ["still", "open"] }, { say: "The wind is worrying the flags in center.", when: ["windy"] },
        { say: "Moths in the lights, and nobody in a hurry to go home.", when: ["night", "open", "late"] }, { say: "You can smell cut hay when the wind turns.", when: ["farm"] },
        { say: "A boat horn, somewhere past right field.", when: ["waterfront"] }, { say: "The light is going gold on the grass.", when: ["day", "late", "open"] },
        { say: "The hills have gone blue behind center field.", when: ["mountains", "night"] }, { say: "It's gotten very quiet, the good kind.", when: ["tied", "late"] },
      ],
      won: ["Walk home slowly. It's that kind of {day}.", "Leave the radio warm."],
      beaten: ["They'll cut the grass in the morning and try again.", "The lights go out the same either way."],
    },
  },
  {
    id: "siren", label: "The siren", quote: "I can't sit down, and I've tried!",
    calls: ["Wake the neighbors!", "Ring every bell in town!", "Look out, Main Street!", "Call the mayor! Call your mother!"],
    lines: {
      open: ["It's baseball, everybody, from {park}! {SH} on the mound for the {H}, {B1} at the plate, and here we go!", "{hello}! The {A}! The {H}! {SA}! {SH}! I've been up since five!"],
      plays: {
        "1B": ["{B} hits one {dir}! Is it down?…|It's down! Base hit!", "Line drive {dir}!|It's a hit! It's a hit! {B} is on!"],
        "1B:ground": ["Ground ball {hole}! Will it get there?…|It's through! {B} is aboard!", "{B} bounces one {hole}! Somebody get over there!|Nobody does! Base hit!"],
        "OUT:GB": ["On the ground {to}! {F} has it! The throw…|out! Out by a step!", "{B} hits it hard {to}! {F} knocks it down…|and throws him out! What a play!", "Ground ball {to}! {B} is flying…|{F} gets him! By an eyelash!"],
        "OUT:FB": ["{B} hits it in the air {dir}! {F} is running!|He's got it!", "Up in the air! Way up! {F} is under it…|and he has it!", "High in the air {dir}! Will it stay in?|It stays in! {F} has it!"],
        "OUT:PU": ["Straight up! Way up! Look at it…|{F} has it!"], "2B": ["{B} hits a rocket {dir}!|He's going for two! He's in there!"], "3B": ["{B} hits it {dir}, and he's not stopping…|he's not stopping! A triple!"],
        HR: ["{B} hits it! It's way up there, {dir}! It won't come down…|it's gone!"], BB: ["Ball four! {B} is on! Anything can happen now!", "They walked {B}! Hold on to something!"], DP: ["On the ground {to}! They've got one…|they've got two! {F} to {G} to {H}!"],
        SB: ["He's going! {B} is going…|he's in there! Would you look at that!"],
      },
      k: ["Strike three, {B}! Sit him down!", "Swung right through it! {P} has {B}!", "Whiff! {B} missed it by a foot!"],
      ouch: ["Ohhh, that one hurts!", "Say it isn't so!"],
      gem: ["What a catch by {F}!", "How did he get there? How did {F} get there?"],
      aside: [
        { say: "If you're driving, pull over! This is a ballgame!", when: ["close", "late"] }, { say: "I threw my hat! I don't know where it went!", when: ["ahead"] },
        { say: "I can't sit down, and I've tried!", when: ["close"] }, { say: "They're on their feet down the third-base line!", when: ["late", "close"] },
        { say: "I have no voice left, and I'm not stopping!", when: ["late"] }, { say: "Somebody bring me a lemon drop!" }, { say: "Oh, I could do this all night!", when: ["night"] },
      ],
      won: ["What a ballgame! Hug somebody!", "I'm going to need a minute!"],
      beaten: ["I still love this game! I do!", "We'll be back, and we'll be loud!"],
    },
  },
  {
    id: "oldhand", label: "The old ballplayer", quote: "Throw strikes. That's all there is to it.",
    calls: ["Well. That one's gone.", "No sense running after that.", "He won't hit one better.", "That'll do."],
    lines: {
      open: ["{park}. {sky} {SH} pitching for the {H}, {B1} up first. That's all you need.", "{A} at {H}. {SA} and {SH}. Let's see who throws strikes."],
      plays: {
        "1B": ["{B} goes {dir} with it.|Single. Good piece of hitting.", "{B} lines one {dir}.|Base hit. He didn't try to do too much."],
        "1B:ground": ["{B} hits it where they aren't.|Single.", "Ground ball {hole} by {B}.|Base hit. Looks like a line drive in the paper."],
        "OUT:GB": ["Ground ball {to}.|Routine for {F}.", "{B} rolls over on one, {to}.|{F} throws him out. The pitch did that.", "Grounder {to}.|{F} makes the play. That's the job."],
        "OUT:FB": ["Fly ball {dir}.|Can of corn for {F}.", "{B} gets under one, {dir}.|{F} has it. He just missed it.", "In the air {dir}.|{F} could catch that one in his hat."],
        "OUT:LD": ["{B} hits it right on the screws.|{F} has it. That's the game for you."],
        "OUT:PU": ["{B} pops up.|{F} has it. Pitchers like those."], "2B": ["{B} hits one {dir}.|That's a double in any park."], HR: ["{B} got all of that one, {dir}…|gone."], BB: ["He walked {B}. You can't put a glove on a walk.", "Ball four to {B}. Those come around to score."],
        DP: ["Ground ball {to}.|{F}, {G}, {H}. Double play. Nice and clean."], ROE: ["Ground ball {to}…|{F} looked up too soon. Error, and {B} is on."], "SUB:P": ["{old} is done. {P} has it now."],
      },
      k: ["Struck out {B}. Good pitch.", "{B} was looking for something else. Strike three.", "{B} will want that one back. Strike three."],
      ouch: ["You can't leave it there. Not to {B}.", "He hung it. That's what happens."],
      gem: ["Good jump on it. That's the whole trick.", "{F} makes that look like nothing. It isn't."],
      aside: [
        { say: "Throw strikes. That's all there is to it." }, { say: "I played with a fellow who couldn't hit that either." }, { say: "Don't let the scoreboard fool you. This one's close.", when: ["close"] },
        { say: "Nice, quick inning. My knees thank them.", when: ["quick"] }, { say: "My knee says rain. My knee is usually wrong.", when: ["open"] }, { say: "You'd be surprised how heavy a bat gets in August." },
        { say: "This is where I'd have the bullpen up. Nobody asked.", when: ["late", "close"] }, { say: "They can hit. They just haven't yet.", when: ["quiet"] },
      ],
      won: ["Good one to win.", "I've seen worse. I've played in worse."],
      beaten: ["They'll take extra batting practice. I would.", "You lose some. Then you lose some more. Then you win one."],
    },
  },
  {
    id: "believer", label: "The true believer", quote: "We're fine. I'm not worried. We're fine.",
    calls: ["That's ours! Tell everybody you know!", "Oh, I love this ball club!", "Up out of your chairs! It's gone!", "Somebody hug me!"],
    lines: {
      open: ["Hello, friends! We're at {park}, and our {Us} are ready to go. {SA} against {SH} to start.", "{hello}, {Us} fans, and everybody else, I suppose. {SA} against {SH}, at {park}."],
      ours: {
        "1B": ["{B} sends one {dir}…|and that's a hit! Didn't I tell you?", "{B} lines one {dir}!|Base hit! I love that swing!"], "1B:ground": ["{B} bounces one {hole}!|Base hit! Put it in play and good things happen!"],
        "2B": ["{B} drives one {dir}…|go, go, go! A double!"], HR: ["{B} hits it high {dir}. Keep going, keep going…|it kept going!"], BB: ["Ball four! Good eye, {B}!", "Ball four! {B} knows a strike when he sees one."],
        "OUT:GB": ["{B} hits it {to}.|{F} throws him out. He hit it hard, though.", "{B} grounds one {to}.|{F} gets him. By a hair, if you ask me."],
        "OUT:FB": ["{B} hits it {dir}. I thought that was gone.|{F} has it. I still think it was gone.", "{B} lifts one {dir}.|{F} has it. A few more feet and we're dancing."], "OUT:LD": ["{B} rips one…|right at {F}. That's robbery."],
      },
      theirs: {
        "1B": ["{B} bloops one {dir}.|They'll call that a hit, I suppose.", "{B} sends one {dir}.|It finds some grass. It happens."], "1B:ground": ["{B} bounces one {hole}.|A hit, if you like that sort of thing."],
        "2B": ["{B} hits one {dir}.|A double. Lucky. Very lucky."], BB: ["Ball four to {B}. I had it as a strike. Two strikes.", "{P} walks {B}. He's just being careful."],
        "OUT:GB": ["Ground ball {to}.|That's {F} out there, and that's an out.", "{B} hits it {to}.|{F} throws him out! I never worried."], "OUT:FB": ["{B} hits it {dir}.|{F} has it. He always has it.", "High fly {dir}.|{F} is all over it. Out!"],
        "OUT:PU": ["{B} pops it up.|{F} has it. Thank you, {B}."], DP: ["Ground ball {to}. {F}…|to {G}, to {H}! Two of them! I could kiss somebody!"],
      },
      k: [],
      got: ["Got him! {P} strikes out {B}, and I like it!", "Strike three! Have a seat, {B}!", "{P} gets {B} swinging. That's our guy."],
      lost: ["Strike three on {B}. If you say so.", "{B} goes down swinging. He'll get the next one.", "They got {B} swinging. It happens to everybody."],
      ouch: ["Well, that's just rude.", "I'd rather not talk about it.", "The wind helped. I'm sure the wind helped."],
      gem: ["I'd like to see anybody else catch that.", "{F}! I've always said so!"],
      aside: [
        { say: "We're fine. I'm not worried. We're fine.", when: ["behind"] }, { say: "Plenty of baseball left, and plenty of us.", when: ["sunk"] }, { say: "I won't say it's over. I'm just going to hum a little.", when: ["rout", "ahead", "late"] },
        { say: "Is everybody enjoying this as much as I am?", when: ["ahead"] }, { say: "I've mailed the umpires my old glasses.", when: ["behind"] }, { say: "This is our inning. I can feel it. I felt the last one, too.", when: ["behind"] },
        { say: "I'm wearing the lucky tie. You can't see it. I am.", when: ["close"] },
      ],
      won: ["I never doubted it. Not once. Ask anybody.", "That's how we do it here!"],
      beaten: ["Well, I still think we're better.", "We'll get them next time, and bring a friend."],
    },
  },
  {
    id: "storyteller", label: "The storyteller", quote: "My aunt kept score on a flour sack. She never erased.",
    calls: ["Leave the porch light on for that one!", "Pack that ball a lunch!", "Somebody's cow just got a surprise!", "Set another place at the table!"],
    lines: {
      open: ["Pull up a chair. We're at {park}, {SH} is throwing for the {H}, and {B1} is up first. {sky}", "{hello}, neighbors. The {A} are in to see the {H}, and they didn't come for the pie. {SA} against {SH}."],
      plays: {
        "1B": ["{B} drops one {dir}, right where you'd put the picnic.|Base hit.", "{B} pokes one {dir}, like a fellow mailing a letter.|Base hit."],
        "1B:ground": ["{B} sends one {hole}, like it had a train to catch.|Base hit.", "Ground ball {hole}. Nobody home.|Base hit for {B}."],
        "OUT:GB": ["{B} hits a little one {to}.|{F} scoops it up like mashed potatoes, and throws him out.", "{B} rolls one {to}, like a marble off a table.|{F} picks it up, and that's an out.", "Ground ball {to}.|{F} could make that throw with a pie in the other hand. Out."],
        "OUT:FB": ["{B} hits it high {dir}. You could make a sandwich.|{F} has it.", "{B} hits one {dir}, up where the pigeons live.|{F} gets it back for us.", "Fly ball {dir}.|{F} puts it in the basket with the rest."],
        "OUT:LD": ["{B} hits one like he was mad at it…|and {F} takes it away from him."],
        "OUT:PU": ["{B} sends one straight up the chimney.|{F} waits underneath, and there it is."], "2B": ["{B} hits one {dir}, and it sounded like a barn door.|A double."],
        HR: ["{B} hits one {dir}, high as a church steeple…|and it's gone!"], BB: ["Ball four. {B} takes the scenic route to first.", "{B} looks at ball four like a bad melon, and walks."], DP: ["Ground ball {to}. {F}…|to {G}, to {H}. Two birds, and one very nice stone."],
        SB: ["There goes {B}, like he left the stove on…|and he's in there!"], CS: ["There goes {B}, like he left the stove on…|and {C} throws him out. The stove's still on."],
      },
      k: ["{B} swung like he was shooing bees. Strike three.", "Strike three. {B} couldn't have hit that with a porch door.", "{P} slips one past {B} like a cat past a screen door. Strike three."],
      ouch: ["Somebody's dog is going to bring that one back.", "Well, that takes the fizz out of the lemonade."],
      gem: ["{F} could catch a cold in July.", "My aunt caught a falling pie once. Not like that."],
      aside: [
        { say: "My neighbor grows tomatoes the size of a catcher's mitt. No story. Just tomatoes." }, { say: "There's a fellow in section nine who brought his own chair." },
        { say: "There's a boy by the dugout who hasn't blinked since the second.", when: ["late"] }, { say: "My aunt kept score on a flour sack. She never erased.", when: ["early"] },
        { say: "So quiet you can hear the popcorn.", when: ["tied", "late"] }, { say: "This one's gone longer than my brother-in-law's toast.", when: ["rout"] }, { say: "A dog got in by the bullpen. They gave him a ball and a job." },
        { say: "You can smell somebody's supper from up here.", when: ["open"] }, { say: "That wind took a fellow's hat in the fifth row. It's the next county's hat now.", when: ["windy"] },
      ],
      won: ["Drive careful, and wave if you pass my place.", "That one goes up on the mantel."],
      beaten: ["Well, the peanuts were good.", "Supper's cold, and so were the bats."],
    },
  },
  {
    id: "scorekeeper", label: "The scorekeeper", quote: "If you're keeping score at home, so am I.",
    calls: ["Write that one in ink!", "One swing, four bases, no erasing!", "Sharpen the pencil, that's a home run!", "That goes in the big column!"],
    lines: {
      open: ["From {park}: {SA} for the {A}, {SH} for the {H}. {B1} leads off. Pencils ready. {sky}", "{hello}. {A} at {H}. {SA}: {lineA}. {SH}: {lineH}. Pencils ready."],
      plays: {
        "1B": ["{B} lines one {dir}.|Single. Hit number {hn} for the {N}.", "{B} singles {dir}.|That makes {hn} for the {N}."], "1B:ground": ["{B} bounces one {hole}.|Single. That's hit number {hn}."],
        "OUT:GB": ["Ground ball {to} by {B}.|{num} to three, if you're scoring.", "{B} grounds one {to}.|{F} to first. {num}-three on your card.", "Grounder {to}.|{F} gets him. Mark it {numw} to three."],
        "OUT:FB": ["{B} flies {dir}.|{F} has it. That's an F{nd} in the book.", "Fly ball {dir} by {B}.|{F} makes the catch. F{nd}."], "OUT:PU": ["{B} pops it up.|{F} has it. Put a {numw} in a little circle."],
        "2B": ["{B} hits one {dir}.|A double. That's extra ink."], HR: ["{B} hits one deep {dir}…|and you can fill in the whole diamond! Home run!"], BB: ["Ball four, and {B} is on. {P} has walked {wn}."],
        DP: ["Ground ball {to} by {B}…|{nums}, if you're scoring. Double play!"],
      },
      k: ["{B} strikes out. That's {kn} for {P}.", "Put down a K for {B}, {Ps} {kth} of the {day}.", "Strike three to {B}. {P} has {kn}."],
      ouch: ["That goes in the other column.", "I write them all down. Even that one."],
      gem: ["Put a star next to {Fs} name for that one.", "That's a hit in a smaller park. I'm writing it down as an out."],
      aside: [
        { say: "{Pd} has faced {bf} and put {on} of them on.", when: ["late"] }, { say: "Hits so far: {A} {ha}, {H} {hh}." }, { say: "That's {lob} left on for the {N} so far.", when: ["late"] },
        { say: "My pencil is down to the eraser.", when: ["late"] }, { say: "{Pd} has {kn} through {inn}." }, { say: "If you're keeping score at home, so am I.", when: ["early"] },
      ],
      won: ["It adds up.", "And that balances the book."],
      beaten: ["The arithmetic went the other way.", "I checked it twice. It's still a loss."],
    },
  },
];
export const mannerOf = (id: Manner | undefined) => MANNERS.find((m) => m.id === id);
