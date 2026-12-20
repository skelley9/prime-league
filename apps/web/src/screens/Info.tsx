/** Where the numbers come from and how the sim works: the Data tab of Help (D-182). */
import { useGame } from "../App.js";

export function About() {
  const g = useGame();
  return (
    <div>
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
