/** How to play, and where the numbers come from. */
import { useGame } from "../App.js";

export function HowTo() {
  const g = useGame();
  return (
    <div className="wrap section" style={{ maxWidth: 820 }}>
      <h1>How to play</h1>
      <ol className="stack" style={{ paddingLeft: 20 }}>
        <li><b>Start a league.</b> Pick a format (Standard is the main game: 12 clubs, 162 games, a $200M cap). Name your club. Everyone on this device can run a club and take turns; the rest are CPU clubs that build their rosters in their own styles.</li>
        <li><b>Build your club, at your own pace.</b> There's no clock. Tap an open spot to see who can play there, search any real season since 1871 ("1986 red sox", "Gibson", "1927"), read the card, sign him. Drop, swap and re-sign as often as you like until Opening Day. Rivals can have the same players you do; you just can't carry one twice.</li>
        <li><b>Mind the cap and the playing time.</b> Every card is priced by what he's worth in this league's sim. A card can play about as much as he really did (125% of it in Standard), so a 40-game season won't carry your club. The bar at the top shows payroll, money per open spot, and your real plate appearances and innings against the league's minimums.</li>
        <li><b>Pick a home park.</b> Any real park from 1871 on, or one you build. Parks matter, but not too much.</li>
        <li><b>Play ball.</b> Sim a day, a week or the rest of the season, or watch your next game. Move players between the lineup and the bench, and the bullpen and the rotation, any time.</li>
        <li><b>Win in October.</b> The best records make the playoffs. Then the awards, from the league's own WAR: MVP, Cy Young, Reliever and Rookie of the Year, the Time Traveler (best pre-1920 card), Silver Sluggers, Manager and Executive of the Year.</li>
        <li><b>Run it back.</b> When a season ends, start the next one with the same clubs. The season goes into the league's record book: champions, award winners, single-season records and every club's all-time line.</li>
        <li><b>Keep as many leagues as you like.</b> My leagues lists them all with where each one stands and what to do next. Rename one, start a new league with the same settings, or move one to another device with its save code.</li>
      </ol>
      <div className="row"><button className="btn go big" onClick={() => g.go("new")}>Start a league</button></div>
    </div>
  );
}

export function About() {
  const g = useGame();
  return (
    <div className="wrap section" style={{ maxWidth: 820 }}>
      <h1>About and data</h1>
      <div className="card stack">
        <p><b>Retrosheet.</b> The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at <a href="https://www.retrosheet.org" target="_blank" rel="noreferrer">www.retrosheet.org</a>.</p>
        <p><b>Lahman Baseball Database</b> (Sean Lahman and SABR, CC BY-SA 3.0): every player, team and league season, 1871-2025, with Negro Leagues statistics from Seamheads.</p>
        <p><b>Chadwick Register</b> (ODC-BY): player IDs that tie the sources together.</p>
        <p><b>U.S. Census Bureau and NOAA</b> (public domain): every town and ZIP code from the 2024 Census Gazetteer, and ballpark weather from NOAA's U.S. Climate Normals 1991-2020.</p>
        <p className="muted small">Dataset {g.data?.meta.dataset ?? "(loads with the game)"}. Real club names appear only as historical labels on player seasons. No logos, no photos; not affiliated with Major League Baseball or any club.</p>
      </div>
      <h2 style={{ marginTop: 20, fontSize: 26 }}>How the sim works</h2>
      <div className="stack">
        <p><b>Every plate appearance</b> is drawn from the batter's and pitcher's rates against the league's, the odds-ratio way, then the park, the platoon split, home field and fatigue. Seeded: the same league plays the same way.</p>
        <p><b>Cards are true talent, not hot streaks.</b> A season is blended with the player's career and his era (regularized), so 30 at-bats can't make a legend and an 1884 pitching line can't break the game.</p>
        <p><b>Prices come from the sim itself:</b> each card's wins above replacement in this league's run environment, schedule and playing-time rules, on a salary curve.</p>
        <p><b>Validated</b> against real seasons from 1894 to 2025: team runs, standings and league stats. Known misses are written down in the project's validation report.</p>
      </div>
    </div>
  );
}
