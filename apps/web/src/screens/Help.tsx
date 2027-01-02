/**
 * The help hub: how to play in a few steps, the questions people ask, and a
 * searchable glossary of every stat and term on screen. Plain words first,
 * the math after.
 */
import { useMemo, useState } from "react";
import { useGame } from "../App.js";
import { Seg } from "../ui/kit.js";
import { About } from "./Info.js";

type Tab = "start" | "faq" | "terms" | "data";

const STEPS: { h: string; p: string }[] = [
  { h: "Start a league", p: "Tap New league. Sim League is the main game: 12 clubs, 162 games, a $200M cap, 26-man rosters. Name your club and pick a home town. Empty seats go to CPU clubs that build in their own styles." },
  { h: "Build your club, no clock", p: "In the draft room, tap an open spot to see who fits, or search any season: \"1986 red sox\", \"Gibson\", \"1927\". Sign, drop and swap as often as you like until Opening Day. Rivals can have the same players you do; you just can't carry one twice." },
  { h: "Mind the cap and the playing time", p: "Every card is priced by what it's worth in this league's sim. A card plays about as much as he really did (125% in a Sim League), so your club needs 4,800 real plate appearances and 1,200 real innings in all. The bar at the top keeps score." },
  { h: "Set your roster split", p: "13 pitchers at most. Workhorse starters and long men? Carry 11 pitchers and two more bats. No backup catcher is forced on you; the game warns you and lets you choose." },
  { h: "Run the club in the Manager's office", p: "Pick a philosophy (or keep Recommended), then go as deep as you like: batting orders vs righties and lefties, platoons, pinch-hit and pinch-run order, defensive subs, rest days, the rotation, bullpen roles, the hook." },
  { h: "Pick a park", p: "Any real park since 1871, or build one: fences, walls, altitude, wind. Parks matter, but not too much." },
  { h: "Play ball", p: "Play a day, a week, a month or the rest at once, or put the league on a calendar (one or more game days a day). Watch your next game live, pitch by pitch." },
  { h: "Win in October, then run it back", p: "The best records make the playoffs. They open after five days off, so your ace is ready for Game 1 and comes back as soon as he's rested. Awards come from the league's own WAR. Start the next season with the same clubs; every season goes in the record book." },
  { h: "Bring friends", p: "Tap Invite friends at the top of any league. Share the link or the 6-letter code. Friends make a free account (email and password, ten seconds) and pick a club." },
];

const FAQ: { q: string; a: string; tags?: string }[] = [
  { q: "Is it free? Do I need an account?", a: "Free, no ads. Without an account your leagues are saved in this browser after every move, and clearing your history or site data deletes them. So does Safari, after a week without a visit. With an account (an email and a password) every league is also backed up to it a few seconds after each change and comes back when you sign in, on any device." },
  { q: "I cleared my history and my leagues are gone. Can I get them back?", a: "If you were signed in while you played, yes: sign in again and they come back to My leagues on their own. Leagues played while signed out are backed up the next time you sign in on that browser, so sign in before you clear anything. A save code (My leagues, More, Save code) is a backup you keep yourself." },
  { q: "How do I invite friends?", a: "When you make the league, pick Me and friends, online: the invite opens as soon as the league exists. In a league you already have, tap Invite friends at the top or the yellow banner in the draft room. The first time, make an account and the league goes online. Then share the link or the 6-letter code. Friends tap the link, make an account, and pick a club. You stay the commissioner." },
  { q: "How do I make an account?", a: "Tap Sign in (top right), pick Create an account, and type a manager name, your email and a password. That's it: there's no email to confirm. Sign in with the same email and password on any phone or computer." },
  { q: "I forgot my password. What now?", a: "There's no reset by email yet, so keep it in your phone's password manager. If it's lost: make a new account with another email, ask the commissioner to open your club's seat (Invite friends, Open this seat), and take the club again with the invite code. The club keeps its roster and record.", tags: "reset sign in locked out" },
  { q: "The season has started. Can a friend still join?", a: "Yes. The invite link works all season: they pick any club the CPU runs and take over its roster and record from that day. Drafted rosters are locked by then, so they build with trades and signings under Moves.", tags: "late join mid-season take over" },
  { q: "Somebody quit, or went quiet. What happens to their club?", a: "The CPU can run it. A manager can leave the league (My leagues, More, Leave the league), and the commissioner can open a quiet manager's seat (Invite friends, Open this seat). The club plays on, and anyone with the code can take it over.", tags: "leave quit inactive seat commissioner" },
  { q: "Can somebody else be the commissioner?", a: "Yes. The commissioner opens Invite friends, finds a manager and taps Make commissioner. The new commissioner can start the season, play days by hand and open seats. Only a commissioner can rename an online league or delete it for everyone.", tags: "hand over owner" },
  { q: "What if I make changes with no signal?", a: "They wait on your device, and the light at the top says so. They go to the league once you're back online, also if you closed the app in between. Your club is always yours: another manager's changes never undo your lineup.", tags: "offline sync connection saved" },
  { q: "Who plays the games in an online league?", a: "The commissioner (whoever made the league) starts the season and can play days by hand. On a league calendar, game days are due at their set times and play as soon as anyone in the league has it open at or after that, exactly the same way on every device. Everyone sees results the moment they happen. Each manager runs their own club: roster, lineups, rest and bullpen." },
  { q: "How do trades work?", a: "Open Moves during the season. Pick a partner, tick the players each side gives, and send the offer. If one side would go over the cap, the game works out the cash that makes it fit (the club sending the pricier player keeps paying part of his salary), when the league allows cash. A friend gets a note at the top of the screen and accepts or declines on their device; a CPU club answers at once, and it wants a little more value than it gives. Depending on the league, the commissioner reviews trades or the other managers can vote one down. Trades stop at the trade deadline.", tags: "cash offer accept veto review" },
  { q: "Can I watch a game that was already played?", a: "Yes: under Scores, tap a game and then Watch this game, or tap Watch my last game on the Season page. In an online league everyone can watch the last dozen game days or so of every game with a person's club in it, and the playoffs. Older games keep their box scores.", tags: "replay live rewatch" },
  { q: "Can I sign or release players mid-season?", a: "If the league has free agents on, yes. Open Moves, tap Add on a player and, if your roster is full, pick who makes way for him: the two together count as one move, and you see what it costs before you tap. You can sign anyone no club has (in a one-club-per-player league) or anyone at all (in a Sim League), within the cap. If the league limits moves, the page says how many you have left this week and when the next one opens. With waivers on, a released player sits on the wire for two game days and the worst record gets first claim. Name who you'd drop when you claim him; nobody sees your claim until it's settled, and you can take it back until then." },
  { q: "Can one person run more than one club?", a: "Only if the league turns on \"One person, several clubs\" (off by default). Then you can take another open club before the season starts. Trades between your own clubs are a separate switch, also off by default, so nobody can shuffle talent between their teams." },
  { q: "Are there injuries?", a: "Only if the league turns them on (off in a Sim League). Then players get hurt at about real-life rates: more for pitchers who throw a lot of pitches, and a few injuries last all season. The manager plays the next man up, and injured players show IL on your roster." },
  { q: "How does the All-Star Game work?", a: "Halfway through the season the league's best play an exhibition: the Old-Timers against the Moderns, split at the middle year of the players in your league. Where everyone is from one era, or made up, it's the Veterans against the Kids. Fans vote in the nine starters, half on this season and half on the name; the reserves and the pitchers go by this season alone, and every club sends at least one. See the vote from the league calendar on the Season page, then both teams about a week ahead. Nothing in the game counts, and nobody is tired after it. It takes six clubs and 40 games, and a league can turn it off when it's made." },
  { q: "How does someone get into the Hall of Fame?", a: "By what they did in this league for one club. A player can go in after two seasons with 15 WAR (scaled to 162 games), or 10 WAR with an MVP or Cy Young. At most three players go in each winter, the best careers first; the rest wait in line. A manager goes in with three championships, or five seasons at a .600 clip. The class is named when the next season opens. Records, under Stats, has the plaques and the ballot." },
  { q: "Can I play one game without making a league?", a: "Yes, and without an account. Tap Exhibition on the title screen and pick any two real clubs since 1871, for one game or a best of seven, at the home club's park and by its rules. When it's over, Send this game gives a friend a link to the very game you saw." },
  { q: "How real are the real clubs?", a: "In an exhibition, a Manager league or a Real Season, a real club starts the men who really played most at each position, in the order they really batted, with its real rotation, closer and manager, in its own park. The batting orders come from Retrosheet's line-ups: every big-league game since 1898 and more than half of the Negro Leagues games on file. Where nobody wrote them down, the men who came to the plate most bat first. A park nobody kept numbers for plays neutral. Your own club is yours to change." },
  { q: "Can I just play a seven-game series against a friend?", a: "Yes. Pick the Seven-Game Series preset when you make a league: two clubs, no regular season, straight to a best-of-seven. Build your clubs, start the season and play it out." },
  { q: "How do I share how my season went?", a: "When a season ends, tap Season recap image under the champions (or on any season in the record book). Download the picture or share it straight from your phone." },
  { q: "Can the season start at a set time?", a: "Yes, in an online league. The commissioner taps Set a date, in the draft room or under Invite friends, and picks the day and the hour. Everyone sees it count down in their own time zone, and can put it in their calendar. At that hour the season starts by itself, as soon as any manager has the league open: clubs with open spots keep the players they have, and the scouts fill the rest. The commissioner can move the day, drop it or start sooner.", tags: "opening day date countdown schedule begin calendar reminder deadline" },
  { q: "My friend hasn't finished their roster. Can we start?", a: "Yes. Once the commissioner's own club is done, the Next card says who isn't, with Remind them (it sends a message with the link) and Start without them. Starting fills a missing friend's open spots in their club's style and tells them who came. Rosters then lock until the season ends." },
  { q: "A friend joined and then stopped playing. What now?", a: "The commissioner opens their club: tap Invite friends, then Open this seat next to their name. The CPU runs it from there, and anyone with the invite code can take it over, record and roster included. A friend who comes back can take it again the same way." },
  { q: "It says a new version of the game is out. Is my league safe?", a: "Yes. Tap Load it and carry on where you were. The game gets better often, and a page left open for days keeps running the old one until it reloads.", tags: "update reload refresh" },
  { q: "Why can my rival have the same player as me?", a: "A Sim League works like WhatIfSports: every club drafts from the whole history of baseball. Two clubs can each have 1927 Lou Gehrig; one club can't carry him twice. A league can switch to one-club-per-player in its settings." },
  { q: "Why did my 1884 pitcher's numbers come down?", a: "Cards are true talent, not raw lines. A season is blended with the player's career and his era, and translated into your league's environment, so 678 innings or 30 hot at-bats can't break the game. Dead-ball and Negro Leagues stars still play great." },
  { q: "What's a card's price based on?", a: "Its wins above replacement in this league's sim, with its playing time, run environment and schedule, on a salary curve. Change the league's rules and prices change with them. Price is a guide, not destiny: many builds can win." },
  { q: "Why does a great closer cost more than his innings?", a: "Because of when he pitches. Over a season the manager gives the best relievers more outs than their real line and the late, close innings, where a run decides more games. We measured it in full seasons: a reliever's runs saved count about twice what the same runs spread over a starter's innings do, so an elite closer costs about a third of an ace, not a sixth.", tags: "bullpen reliever closer leverage price" },
  { q: "What do the playing-time minimums mean?", a: "Your hitters' real plate appearances must add up to 4,800, and your pitchers' real innings to 1,200 (in a Sim League). A card can play about 125% of his real season. Fall short and your bench plays more, or tired players play worse." },
  { q: "Do I have to carry a backup catcher?", a: "No. The game reminds you that without one your starter wears down faster and a replacement plays out of position, then lets you choose. Same with the bullpen: carry 11 to 13 pitchers, your call." },
  { q: "What does Recommended do in the Manager's office?", a: "It manages the way a sound modern skipper would: rests tired players, follows the platoon advantage, uses the closer in saves, pinch-hits for the pitcher. Every section can go back to Recommended with one tap." },
  { q: "Is there a best strategy?", a: "We test that it isn't. 19 CPU styles (power, speed, pitching, defense, platoons and more) play many seeded seasons, and we tune until no style runs away with it. Parks, eras and your manager settings all shift what works." },
  { q: "Does fielding matter?", a: "Yes. Every card has fielding grades by position from real data. A great shortstop turns more balls in play into outs; a slugger at short gives them back. Glove value is in each card's price." },
  { q: "How do I make my club: town, name, colors, logo, uniforms, park, radio?", a: "In the Club builder. It opens as soon as you create a league, and it's always in the menu (and in the draft room and My club). Eight steps, in the order a club is made: pick a real U.S. town or build your own (climate, what it looks like, nickname, what it's known for); name the club and give it a story and a persona; choose three club colors; design the logo (a badge, a roundel with words around it, a crest with a ribbon, a script wordmark, or crossed bats, with pixel icons); dress the club in home, road and alternate uniforms (pattern, lettering, number, cap with letters or the logo, sleeve patch, pants stripe, socks); build the ballpark with every park-builder tool, or pick a real one; choose the voice that calls your games on the radio, and its home run call; and see the finished club card. A live look at the club stays on screen while you work. It's separate from picking players. The town and park lock at Opening Day; the name, colors, logo, uniforms and radio can change any time." },
  { q: "Who is calling my games?", a: "Your club's voice on the radio. The league makes one up for every club: a name, a way of talking, a local shop that pays for the broadcast, and a home run call. When you watch a game of your own you hear your voice; otherwise it's the home club's. Make it your own in the Club builder, under Radio, home run call included. All of them are made up, words and all: none is a real announcer, and nothing they say changes a game. Slow, Normal and Fast set the pace, Pause stops it, and the game waits by itself when you put the phone away.", tags: "announcer booth commentary broadcast speed pause" },
  { q: "How does a Dynasty league work?", a: "It's a Sim League that keeps going. When a season ends, the commissioner starts the next one: every player is a year older and grows or slips by his own arc (half his real career, half history at his age), some veterans retire, and salaries are set again for what each player is now. Then comes a rookie draft of made-up prospects, worst record first, into your reserve. Call a prospect up when he's ready. Everything else in the draft room works as before. Pick the kind when you create it: a league of your own, a real club you take over, or your club dropped into a real league-season. In a real league, clubs sign free agents from that league's players (and made-up journeymen once it runs short), and a player who retires never comes back. In an all made-up league every player is generated, rookies to veterans, and unsigned players stay on the market a year older." },
  { q: "What are Now and Pot on a prospect?", a: "Both are on the 20-80 scale. Now is what he'd be worth today; Pot is the league's scouting report on his peak. Scouts miss by about half a win either way, and some prospects bloom early or late. With full scouting, a prospect built on a real player says who." },
  { q: "Does a persona (lovable losers, dynasty...) change games?", a: "No. A persona changes what the local paper writes about your club and how loyal your crowd stays through a losing streak. It never touches a game, a price or the cap." },
  { q: "Can I play on my phone?", a: "Yes, it's built phone first. On iPhone or Android, use Share, then Add to Home Screen, and it opens like an app. An iPhone may keep that app apart from Safari: if your leagues aren't in it, sign in there once and they come from your account." },
  { q: "How do I move a league to another device?", a: "Sign in on the other device: every league in your account, online or solo, comes to My leagues. Any league also has a save code (My leagues, More, Save code) you can paste on another device." },
  { q: "Where does the data come from?", a: "The Lahman Baseball Database (with Negro Leagues statistics from Seamheads), Retrosheet and the Chadwick Register; ballpark towns and weather from the U.S. Census and NOAA. No logos, no photos, no real franchise names for your clubs." },
  { q: "I found a bug. What now?", a: "Open an issue on the project's GitHub page with what you tapped and what you saw. A save code helps a lot." },
];

const TERMS: { t: string; d: string; k?: string }[] = [
  { t: "AVG / OBP / SLG", d: "Batting average (hits per at-bat), on-base percentage (times on base per plate appearance), slugging (total bases per at-bat). .300 / .380 / .500 is a star line in most eras." },
  { t: "OPS", d: "OBP plus SLG. A quick read on a hitter. .900 is excellent." },
  { t: "OPS+", d: "OPS against the league and park, where 100 is average. 150 means 50% better than a league-average hitter. Lets you compare 1908 to 2001." },
  { t: "WPA", d: "Win probability added: how much a player's plate appearances moved his club's chance to win, from the inning, outs, bases and score before and after. A walk-off homer can be worth +0.5 or more; a strikeout with the bases loaded in a tie game costs a lot. A season's WPA is roughly the wins a player swung, so a big hit late counts more than the same hit in a blowout. The chances come from how often this sim's clubs score from each spot. Box scores show the game's win probability as a chart and its biggest plays." },
  { t: "LI", d: "Leverage index for pitchers: how much rode on the batters he faced, measured as the average swing in win probability of those plate appearances against the league's average. 1.0 is average. A closer protecting one-run leads runs 1.5 to 2.5; a mop-up man in blowouts runs well under 1. It shows how a manager uses his bullpen." },
  { t: "RE24", d: "Runs added from the base-out state: for each plate appearance, the runs that scored plus the change in how many runs the inning was expected to produce. A leadoff walk adds about +0.4; a double play with a man on first and nobody out costs about -0.8. Unlike WPA it ignores the score and inning, so every run counts the same. The expected runs come from this sim's own scoring." },
  { t: "wRC+", d: "Weighted runs created plus: runs a hitter creates per plate appearance, against the league, where 100 is average. Weighs a walk, single, double and homer by what each is really worth." },
  { t: "ERA", d: "Earned runs per nine innings." },
  { t: "ERA+", d: "ERA against the league and park, where 100 is average and higher is better. 150 is an ace." },
  { t: "FIP", d: "Fielding-independent pitching: an ERA built from strikeouts, walks, hit batters and homers only, the things a pitcher controls most. Scaled to look like ERA." },
  { t: "WHIP", d: "Walks plus hits per inning pitched. 1.00 is elite." },
  { t: "K% / BB%", d: "Strikeouts and walks per plate appearance (batters faced, for pitchers)." },
  { t: "BABIP", d: "Batting average on balls in play: hits on balls that aren't homers, over balls put in play. Luck, speed, defense and the park all move it." },
  { t: "WAR", d: "Wins above replacement: all of a player's value (hitting, running, fielding, pitching) in wins over a freely available fill-in. Ours is computed from your league's own box scores." },
  { t: "PA / IP", d: "Plate appearances and innings pitched. The playing-time currency of the game." },
  { t: "Salary cap", d: "The most a club can spend on its roster. $200M in a Sim League. Each card's price comes from the sim." },
  { t: "Sim value", d: "What a card is worth in this league: its wins above replacement given its playing time, the run environment and the schedule. Prices come from it." },
  { t: "Open draft", d: "The Sim League's draft: no clock, no turns. Sign, drop and swap any time until the season starts." },
  { t: "Usage cap", d: "How much a card may play compared with his real season: 125% in a Sim League. A 40-game call-up can't play 162." },
  { t: "Playing-time minimums", d: "Real plate appearances and innings a roster must add up to: 4,800 PA and 1,200 IP in a Sim League." },
  { t: "Roster split", d: "How your 26 spots divide between pitchers and bench bats, and how many starters are in the rotation." },
  { t: "Platoon", d: "Two players sharing a position: one starts against right-handed pitchers, the other against lefties. Hitters usually hit better against the opposite hand." },
  { t: "Bats / Throws (L, R, S)", d: "Left, right or switch. Shown as a badge on every card: amber L, paper R, green S." },
  { t: "Pinch hitter (PH)", d: "A bench bat sent up for someone in a big spot, often for the pitcher in a league without the DH." },
  { t: "Pinch runner (PR)", d: "A faster player put on base in a late, close game." },
  { t: "Defensive sub", d: "A better glove sent in late to protect a lead." },
  { t: "DH", d: "Designated hitter: bats for the pitcher. A league setting." },
  { t: "Three-batter minimum", d: "A reliever must face three batters (or finish the inning) before he can come out. A league setting, on by default." },
  { t: "Closer / Setup / Middle / Long", d: "Bullpen roles. Closer gets the 9th with a lead (or the highest-leverage spot, if you choose); setup men the 7th and 8th; long men soak up innings early." },
  { t: "Hook", d: "How quickly the manager pulls a starter who's struggling or tiring." },
  { t: "Fatigue and wear", d: "Pitchers tire within a game and need rest between starts and relief days. Everyday players wear down over a long streak, catchers fastest. Rest days reset it." },
  { t: "Park factor", d: "How much a park lifts or lowers runs, homers and hits against an average park. 105 means 5% more." },
  { t: "Leverage", d: "How much a moment can swing the game. A one-run lead in the 9th is high leverage; a 9-run lead isn't." },
  { t: "Pythagorean record", d: "The record a club \"should\" have from its runs scored and allowed. Managers who beat it, with good decisions, get noticed for Manager of the Year." },
  { t: "Regularization", d: "Blending a season with the player's career and his era, so small samples and odd years don't make cartoon cards." },
  { t: "Era translation", d: "Converting a player's rates from his league's environment to yours, outcome by outcome: strikeouts, walks, homers and balls in play." },
  { t: "20-80 grades", d: "A scout's rough read, written in fives: 50 is an average regular, 60 plus, 70 plus-plus, 80 legendary. Overall is about 5 points a win (40 bench, 50 regular, 60 all-star, 70 MVP). Shown when a league's scouting includes grades; fielding grades always show." },
  { t: "Fielding grades", d: "Glove (the whole package), Range (plays made), Hands (errors avoided), Arm (outfield assists, a catcher's runners caught), on the 20-80 scale against regulars at the same position in his era. Each comes with the runs per 150 games it is worth in the sim." },
  { t: "0-100 ratings", d: "Video-game ratings for every skill, as percentiles: 75 means better than 75% of regulars in history at that skill, measured against his own league. A commissioner turns them on for a league." },
  { t: "Commissioner", d: "Whoever made an online league, or the manager they handed it to. Starts the season and can play the days by hand; on a calendar, anyone's device plays what's due." },
  { t: "Trade deadline", d: "The share of the season after which trades stop. 0.67 is about August 1." },
  { t: "Soft cap", d: "For leagues that run several seasons, like Dynasty; a Sim League uses a hard cap. A cap a club may go over, up to the apron, if it pays for it: luxury tax comes off next season's cap, and while over it can sign only minimum-salary players and can't take on salary in a trade. A hard cap can't be passed at all." },
  { t: "Luxury tax", d: "Soft-cap leagues only (Dynasty); a Sim League's hard cap has none of this. On a soft cap: for every $1M a payroll ends the season over the cap, this much comes off next season's cap. At 1.5, finishing $10M over costs $15M of next year's budget." },
  { t: "Apron", d: "Soft-cap leagues only (Dynasty); a Sim League's hard cap has none of this. On a soft cap: the most a payroll may ever be. A 15% apron on a $200M cap stops at $230M." },
  { t: "Dead money", d: "Soft-cap leagues only (Dynasty); a Sim League's hard cap has none of this. Salary still on the cap for a player a club released during the season. With the default, cut a $20M player halfway through and $10M stays on your books until the season ends." },
  { t: "Payroll floor", d: "The least a club may spend by Opening Day, as a share of the cap. Stops a club from fielding a cheap roster on purpose." },
  { t: "Rollover", d: "Soft-cap leagues only (Dynasty); a Sim League's hard cap has none of this. The share of a club's unspent cap room that carries into next season's cap, up to 10% of the cap. Bank money this year for a bigger build next year." },
  { t: "Trade review", d: "Who can stop a lopsided trade: nobody, the commissioner, or a vote of the other managers (a third of them vetoes it)." },
  { t: "Waivers", d: "Where released players wait two game days before they're free. The club with the worst record gets first claim. A claim can name who makes way if it wins; if it loses, nobody leaves." },
  { t: "Free agent", d: "A player no club has. With free agents on, sign one mid-season into an open roster spot, or in place of a player you let go, within the cap." },
  { t: "Cash in a trade", d: "Cap room sent with a trade: the club that sends $3M can spend $3M less, the other $3M more. The game fills in what a deal needs to fit under the cap." },
  { t: "IL (injured list)", d: "Players who are hurt and can't play until they heal. Only in leagues with injuries on." },
  { t: "Hall of Fame", d: "Great league careers with one club, inducted when a season ends. See Records, under Stats." },
  { t: "Game log", d: "A player's line in every game this season. Tap a player on your roster or in the leaders to see it." },
  { t: "Rookie moment", d: "A rookie's first hit, home run, win or strikeout for your club, and his call-up in a dynasty. They go in the paper and on the Rookie moments shelf of the trophy room." },
  { t: "Scout's take", d: "One line on a player from one of six made-up scouts. They're right most of the time, not always; once the season says enough, the player's season page shows whether he called it. No effect on games." },
  { t: "Almanac", d: "Stats, Almanac: every finished season on its own page (final table, October, awards, leaders, the rivalry of the year and the year's moments), and every day's best game and feats. The Season page and the paper show a line from the same day in a past season." },
  { t: "Expansion draft", d: "Between seasons the commissioner can add 1 to 4 clubs. Every club protects its best players (set your own list on the League page); the new clubs take turns picking from the rest, a few from each club at most. Clubs can also move to a new town then, and take its name." },
  { t: "Rivalry", d: "Heat between two clubs, 0 to 100: neighbors, the same division, close games, pennant races and playoff series make it, and any manager can name a rival on My club. Simmering, Heated, Bad blood, Blood feud. Bigger crowds and stories; no effect on how games play." },
  { t: "Public league", d: "A league listed in the lobby on the Join page, so anyone signed in can take an open club before the season starts. On a league calendar it keeps playing its game days even when nobody has it open." },
  { t: "Invite code", d: "Six letters and numbers that let a friend find and join your online league." },
];

export function Help() {
  const g = useGame();
  const [tab, setTab] = useState<Tab>(() => (location.hash.includes("faq") ? "faq" : location.hash.includes("about") ? "data" : "start"));
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const faq = useMemo(() => FAQ.filter((x) => !needle || (x.q + x.a).toLowerCase().includes(needle)), [needle]);
  const terms = useMemo(() => TERMS.filter((x) => !needle || (x.t + x.d).toLowerCase().includes(needle)), [needle]);
  return (
    <div className="wrap section narrow help-hub">
      <h1>Help</h1>
      <p className="lead">New here? Read the nine steps and you're ready. Stuck on a word? It's in the glossary.</p>
      <div className="row" style={{ marginBottom: 12 }}>
        <Seg label="Help section" value={tab} onChange={setTab} options={[{ value: "start", label: "How to play" }, { value: "faq", label: "FAQ" }, { value: "terms", label: "Glossary" }, { value: "data", label: "Data and sim" }]} />
        {(tab === "faq" || tab === "terms") && <input type="search" placeholder={tab === "faq" ? "Search questions" : "Search terms: OPS+, platoon, cap…"} aria-label="Search help" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 200px" }} />}
      </div>

      {tab === "start" && (
        <>
          <ol className="howsteps">
            {STEPS.map((s, i) => (
              <li key={s.h}><span className="stepn" aria-hidden="true">{i + 1}</span><div><h3>{s.h}</h3><p>{s.p}</p></div></li>
            ))}
          </ol>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn go big" onClick={() => g.go("new")}>Start a league</button>
            <button className="btn big" onClick={() => g.go("join")}>Join a friend's league</button>
          </div>
        </>
      )}

      {tab === "faq" && (
        <div className="stack">
          {faq.map((x) => (
            <details key={x.q} className="card faq">
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
          {!faq.length && <p className="muted">Nothing matches “{q}”. Try the glossary.</p>}
        </div>
      )}

      {tab === "data" && <About />}

      {tab === "terms" && (
        <dl className="glossary">
          {terms.map((x) => (
            <div key={x.t}><dt>{x.t}</dt><dd>{x.d}</dd></div>
          ))}
          {!terms.length && <p className="muted">No term matches “{q}”.</p>}
        </dl>
      )}
    </div>
  );
}
