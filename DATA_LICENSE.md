# Data sources, licenses and required notices

Prime League's player, team, league and park data is derived from the sources
below. The derived database we build (everything under `data/build/`, and any
copy of it loaded into the app) is a derivative of the Lahman Baseball Database
and is therefore released under the same license, **CC BY-SA 3.0**.

## Retrosheet (required notice)

> The information used here was obtained free of charge from and is
> copyrighted by Retrosheet. Interested parties may contact Retrosheet at
> www.retrosheet.org.

This notice must appear prominently anywhere Retrosheet-derived data is shown,
including the app footer, box scores, play-by-play pages, park factor pages and
any data export. Retrosheet-derived data in this project: game logs (schedules,
starting lineups, park IDs, per-game team totals) used for park factors and the
validation harness; the Negro Leagues game data (game information and per-game
team totals, 1903-1962) used for Negro Leagues park factors; and the ballpark
list (park names and cities by park code) used for the ballpark catalog.
Phase 1 adds play-by-play event data for splits.

## Lahman Baseball Database: CC BY-SA 3.0

Copyright 1996-2025 by SABR, via generous donation from Sean Lahman.
Licensed under the Creative Commons Attribution-ShareAlike 3.0 Unported
License: <http://creativecommons.org/licenses/by-sa/3.0/>.
Source: <https://sabr.org/lahman-database/> (2025 release, stats from 1871 to 2025).

Negro Leagues statistics in the Lahman Database are licensed from Seamheads.com
and follow the major-league designations of SABR's Negro Leagues Task Force
(2021) and Negro Leagues and Teams Special Committee (2024).

Share-alike obligations we follow:
- Credit SABR, Sean Lahman, and Seamheads (Negro Leagues data) wherever derived
  stats are displayed, and on the app's About/Data page.
- Any redistribution of our derived database (CSV exports, API dumps, the
  player-card tables) is licensed CC BY-SA 3.0 and carries this file.
- We note that the data was changed: our tables add park-neutralized rates,
  era contexts, ratings, values and salaries computed by our own methods.

## Chadwick Baseball Bureau Register: ODC-BY 1.0

Player ID crosswalk (Retrosheet, MLBAM, Baseball-Reference keys, Wikidata).
Data from the Chadwick Baseball Bureau (<https://github.com/chadwickbureau/register>),
made available under the Open Data Commons Attribution License v1.0.

## U.S. Census Bureau and NOAA: public domain

Town names, locations and population (Census Gazetteer Files 2024; Vintage
2024 population estimates) and ballpark weather (NOAA NCEI U.S. Climate
Normals 1991-2020, hourly; GHCN-Daily station list) are works of the U.S.
Government and in the public domain. We credit them anyway: "Places: U.S.
Census Bureau. Weather: NOAA National Centers for Environmental Information,
U.S. Climate Normals 1991-2020." Built by `python3 -m etl.prime_etl.cli
places` (D-099).

## What we do not use

- No scraping of Baseball-Reference, FanGraphs, or any site whose terms forbid
  it. Baseball-Reference *keys* (player ID strings) come from the Lahman and
  Chadwick datasets, not from that site.
- No MLB or team logos, no player photos, no real franchise names for user teams.
  Historical team names appear only as historical facts (e.g. in replays and
  the validation harness).
