# Build your own ballpark (D-095)

`packages/parks` turns a park you can draw into the outcome factors the engine
plays with. It also draws the field as SVG and names the real park-seasons it
plays most like.

```ts
import { ARCHETYPES, parkFactors, fieldSvg, playsLike, leagueFactors } from "@prime/parks";
import { loadParkCatalog } from "@prime/parks/node";

const f = parkFactors(spec);   // pf / pfL / pfR in engine order, runs, named factors, plain-English effects
fieldSvg(spec, { heat: true }); // top-down field, sectors shaded by home runs
playsLike(f, loadParkCatalog()); // nearest real park-decades, with a 0-100 likeness
leagueFactors(f, { limit: "mild", strength: 1 }); // what the league actually plays
```

## What you can build

| Control | Range | What it does |
|---|---|---|
| Fence at 5 points (lines, alleys, center) | lines 250-380, alleys 300-470, center 330-510 ft | A fence through the five points, shaped stretch by stretch (below). Homers are computed slice by slice along the fence exactly as drawn. |
| Wall shape, 4 stretches (D-149) | curve / straight / step | Each stretch of wall between two of the five points is a smooth curve, a straight wall with sharp corners (it cuts inside the curve: a little shallower, a few more homers), or a step that holds the first point's depth to halfway, then jogs to the next. Kits: Bowl, City block, Center notch, Short porch. Homers, fair area and the drawing all follow the shape. |
| Wall height at the same 5 points | 3-50 ft | Each foot over 8 ft plays like 1.2 ft of distance. Balls a tall wall keeps in become doubles off it. |
| Elevation | 0-7,500 ft | Thinner air: about 27 ft more carry at 5,200 ft. Breaking balls flatten (fewer strikeouts). Outfielders play deep (more bloops fall). |
| Temperature, humidity | 45-100 F, 10-95% | Warm, humid air is thinner: about 2.4 ft of carry per 10 F. |
| Prevailing wind | 0-20 mph, any direction | About 2 ft per mph along its path. Out to left helps righties; in from center hurts everyone. |
| Roof | open / retractable / dome | A dome is 72 F with still air. A retractable roof opens by the weather (D-176): open for games at 60-85 F (game temperatures spread 9 F about the average), closed otherwise, so a mild town plays mostly open air and a desert town mostly closed. |
| Grandstand (D-175) | bleachers / one deck / two decks / three decks / enclosed bowl | How much of the wind reaches the field: 115% / 108% / 100% / 90% / 75%. Two decks is the usual park the town's wind is read against. No effect under a dome. |
| Humidor | on/off | Takes back 1.5 ft plus 20% of any extra carry. |
| Surface | grass / turf | Turf: singles +2%, doubles +5%, triples +12%. |
| Infield | slow / normal / fast | Singles -2% / 0 / +2% (grass only). |
| Foul territory | 0-1 | Big foul ground catches pops: fewer hits and strikeouts. |
| Corners and caroms | 0-1 | Odd angles: triples up to +30%. |
| Batter's eye | poor / average / great | Strikeouts +4% / 0 / -3%. |

Every result comes with plain-English effects, for example "Left-center: 379
ft, 37 ft wall. Plays like 416 ft (the wall is worth +35 ft): homers there
-85%." The app shows these next to the controls before you save.

## Held to history

Each factor is held inside the 1st-99th percentile of real major-league
park-seasons:

| R | HR | 2B | 3B | 1B | K | BB |
|---|---|---|---|---|---|---|
| 0.87-1.20 | 0.41-1.91 | 0.80-1.24 | 0.56-1.66 | 0.95-1.08 | 0.87-1.12 | 0.95-1.05 |

If runs would still go past that range, every effect is toned down together,
in log space, until the park scores exactly at the edge. So the factors the
engine plays always agree with the run factor shown. The league's "Mild" limit
halves every effect. The park-strength dial scales them all.

**Limits off (D-096, made truly limitless in D-103).** `parks.customParkLimit`
is a league option: "Within real history" (default), "Mild" or "No limits".
With no limits the builder opens every slider wide (`LIMITS_OFF`: 150-ft to
900-ft fences, walls from 0 to 200 ft, 1,400 ft below sea level to the top of
Everest, -20 F to 130 F, winds to 100 mph) and `parkFactors(spec, { limit:
"off" })` applies no clamp of any kind: the physics answer is what plays. The
only guard is numeric: each factor must be finite and not negative. The engine
multiplies outcome weights by the factors and renormalizes, so every rate stays
a valid probability. Tests play a "moon" park (150-ft fences, no walls, 29,000
ft, 100 mph out: HR factor above 4, more than 9 runs a game) and a "vault" park
(900-ft center, 200-ft walls, 100 mph in: no homers at all) through the engine,
and the builder shows in red each factor that is past real history.

**The drawing (D-103).** `fieldSvg` draws the whole ballpark: a seating bowl
that follows the fences, upper decks, aisles, the batter's eye, bullpens,
dugouts, light towers, a scoreboard with the park's factors, a dome or
retractable roof, parking, trees and hills at altitude, a mowed outfield, and
the wall drawn by its height. It has a day and a night look, live wind
streamers (still under reduced motion) and a flag on the pole. **Wind** is set
on a 3x3 pad ("Out to left", "In from center", "Across to right" and so on) and
a "how hard" slider, with the wind said in one plain sentence. When the park has
a real town, the town's prevailing wind is turned into a field direction by the
"Home plate faces" control, and the panel explains why.

## How it was set

There is no public dimension dataset we can use for calibration, so the
constants come from ball-flight physics with known sizes:
- carry from air density (altitude, temperature, humidity);
- about 3 ft per mph for a steady wind (we use 2 for "prevailing");
- a fly-ball distance tail wide enough that moving a fence 10 ft changes that
  sector's homers by about 20-25%, as real fence moves did.

The model was then checked against our own real factors:

| Shape (approximate real dimensions) | Model | Real |
|---|---|---|
| Coors-like, humidor era | R 1.20, HR 1.15, 3B 1.56, K 0.88 | R 1.18-1.19, HR 1.13-1.17, 3B 1.37-1.72, K 0.90-0.91 |
| Fenway-like (37-ft wall at 310) | R 0.94, HR 0.79 (righties 0.69), 2B 1.10 | R 1.02, HR 0.90-0.96, 2B 1.13-1.22 |
| Oakland-like (cool, damp, vast foul ground) | R 0.94, HR 0.86 | about 0.92-0.95 |

The archetypes play like real parks: Mile High Yard plays like Coors Field in
the 2020s (likeness 72), and the Turf Dome like Target Field and Exhibition
Stadium.

**Known limits.**
- Five fence points can't draw every real shape. A Polo Grounds-style
  horseshoe, whose short porches ran a long way out from the poles, needs its
  alley points set short to play like the real thing.
- Pre-humidor Coors (HR 1.5-1.7) plays higher than the model's 1.32 for the
  same shape. We don't model the dry ball separately.

## Archetypes

All are original parks; "plays most like" names the real ones.

| Park | How it plays |
|---|---|
| Neutral Grounds | 1.00 everything |
| The Bandbox | HR 1.51, R 1.20 |
| The Cathedral | HR 0.65, R 0.87 |
| Mile High Yard | R 1.20, 3B 1.46, K 0.90 |
| The Green Wall | 2B 1.10, righties' HR 0.71, lefties' 0.87 |
| The Horseshoe | 2B 0.89, HR 0.97 |
| Triples Alley | 3B 1.45, HR 0.57 |
| The Turf Dome | R 1.04, 3B 1.11, K 0.96 |
| The Wind Tunnel | righties' HR 1.47, lefties' 1.30 |
| Lakefront Park | HR 0.70, R 0.88 |
| The Sandlot | HR 1.61, K 1.07 |

## The builder page

`design/park-builder/` holds an interactive builder. It runs this exact model,
bundled in, with the real-park catalog from the current data build. Build it
with `npx tsx design/park-builder/build.ts` (writes `index.html` beside it). It
has archetypes, fence and wall sliders, air, weather and wind, roof, ground,
undo and redo, a home-run zone overlay, a scoreboard of factors against
history's range, "plays most like", and the plain-English effects.

## Where it is (D-099)

A park can sit in any of 83,134 U.S. cities, towns, townships and ZIP codes,
or in a place you make up. Picking a town sets the park's elevation and
game-time weather from public-domain Census and NOAA data:

- **Elevation:** the nearest GHCN-Daily station (78,000 in the U.S.).
- **Temperature and humidity:** the 1991-2020 hourly normals at 6-9 pm local
  standard time, April-September, from the three nearest of 461 hourly
  stations, moved to the town's elevation.
- **Wind:** the nearest station's prevailing (vector-mean) wind at those
  hours.

**Home plate faces** is the compass bearing from home to center field (the
default is 60°, east-northeast, like most big-league parks). The park turns the
town's wind into "out to left", "in from center" and so on, and turning the
park changes it. Every number stays editable after you pick a town, and a town
past the history limits (Leadville, 10,203 ft) is stored as it is; the league's
limit decides how it plays.

A club also has a home town of its own. In the new-league screen and in club
settings, one tap ("Play in Boise City's air") builds a neutral-shaped park in
the town's weather, saves it to your library and makes it the club's home.
The data is built by `python3 -m etl.prime_etl.cli places` into
`data/build/places/<version>/`, and the web export writes `places.json`, which
loads only when the town picker opens, and `cities.json`, the 670 places of
60,000 people or more, which gives CPU clubs their towns on Opening Day
(D-196).

## Seats and crowds (D-131)

A built park has seats (3,000 to 80,000). They size the stands in the drawing
and cap the crowd at each home game; they never change how the park plays.
Crowds come from the town's population, fan fervor, the calendar and the
visitors (`apps/web/src/game/gate.ts`) and are shown in box scores and on the
club page. Made-up towns are saved in a town library on the device.

The grandstand (D-175) is the one part of the seating that plays: tall decks
and a closed bowl block the prevailing wind, open bleachers let more in
(table above). With 8 mph blowing out to center the home-run factor (limits
off) is 1.42 with bleachers only, 1.39 with one deck, 1.36 with two, 1.32 with
three and 1.26 in an enclosed bowl. The drawing shows each: bleachers all
around, one deck, two, three with a second facade, or a bowl that carries the
upper deck around the outfield.

## The look (D-132)

`spec.look` sets seat color, wall finish (padded, ivy, brick, wood,
chain-link), foul poles, mowing pattern, bullpen placement, a center-field
hill, football yard lines and words painted behind the plate. Only the hill
and bullpens in foul ground change play, through the park's odd bounces
(`quirkOf`); everything else is paint (tested).

## Around the park and the club studio (D-150)

`look.setting` draws what surrounds a park: Main Street (houses and shade
trees), Downtown (towers with shadows, lit windows at night), Waterfront (water
past the outfield, a shore and piers), Farm country (crop rows, a barn and a
silo), Desert (sand and scrub), North woods (pines) or Mountains (pines and
contour lines). Looks only. A park built in a town starts with the town's
scene: its own for a made-up town, otherwise from its size and elevation
(700,000+ people is downtown, 4,500+ ft is mountains, hot and dry is desert).

The club builder (D-173; it opens after a league is made, and it's in the menu
any time) brings the town, the club's identity and its park into one flow,
separate from picking players: home town, name and story, club colors, logo,
uniforms, ballpark, club card. Its ballpark step holds the whole park editor
(`ui/ParkEditor.tsx`, the same one the Parks page uses), in the town's air,
with the club colors offered for the seats. The park goes in the person's
library too. Both pages save as you go (D-202).

