# True-talent cards: real stats, regularized over years and eras

Every Prime League card starts from what the player actually did that season,
taken from his real, park-neutral rates for K, BB, HBP, 1B, 2B, 3B and HR
(outs are whatever is left). Two adjustments make seasons from 1871 to 2025
comparable. Both are estimated from the data, not tuned by hand. Code:
`etl/prime_etl/regularize.py`. Decisions: D-049, D-047, D-048.

## 1. Over years: sample-size regularization

A 280-PA season is a noisier read of a player than a 700-PA season, and some
stats settle faster than others. Each rate is regularized where the talent
actually lives:

- K, BB and HBP per plate appearance;
- HR per contact (PA minus K, BB and HBP);
- 1B, 2B and 3B per ball in play (contact minus HR).

Per-PA rates are rebuilt from that chain. Shrinking per-PA hit rates directly
would give a high-strikeout reliever too many hits on the few balls put in play.

For each rate the card keeps the share `n / (n + k)` of the player's own
deviation from league average, where `n` counts that rate's trials:

- `k = (1 - p) / (p * v)`, where `p` is the league rate and `v` is the
  true-talent variance of that outcome's relative deviation in that league and
  decade. `v` is the observed variance across seasons with 100+ PA, minus the
  binomial noise that sample size alone would produce (method of moments). It is
  blended toward the decade, then the all-time value, with 200 pseudo-seasons,
  so a thin league stays stable.
- The part that is shrunk away does not go to league average. It goes to the
  player's **own neighboring seasons** (within 3 years, weight 0.7 per year of
  distance), which are themselves shrunk by how much playing time they hold.
  A great hitter's short season shrinks toward his own great level; a
  one-year fluke shrinks toward average.

Typical reliability for a modern hitter with about 600 PA: K 0.92, BB 0.85,
HR per contact 0.84, HBP 0.73, and hits per ball in play 0.44 to 0.57.
Strikeouts tell you who a hitter is almost at once; batting average on balls in
play takes years.

Imputed values (strikeouts missing in some early and Negro Leagues seasons)
carry no player information and are treated as league average.

### Does it work? Held-out test

The test asks each method to predict a hitter's **next** season. That season is
not used anywhere in the method, and this test version shrinks toward league
average only, with no neighboring seasons. Sample: 26,417 consecutive pairs,
1901–2025, at least 50 PA in the first season and 200 in the next. The table
shows weighted RMSE of relative deviation from league; lower is better.

| Outcome | League avg | Raw season | v0 single weight | v1 per-outcome |
|---|---|---|---|---|
| K | 0.359 | 0.240 | **0.220** | 0.223 |
| BB | 0.394 | 0.296 | 0.275 | **0.269** |
| HBP | 0.912 | 0.967 | 0.868 | **0.782** |
| 1B | 0.174 | 0.174 | 0.156 | **0.147** |
| 2B | 0.295 | 0.364 | 0.327 | **0.276** |
| 3B | 0.820 | 0.985 | 0.870 | **0.748** |
| HR | 0.838 | 0.691 | 0.645 | **0.606** |

v1 beats the raw season on every outcome and beats the v0 single weight on six
of seven. On strikeouts it shrinks slightly too little, which is a candidate
for a later fit.

## 2. Over eras: talent-spread normalization

Early leagues had a wider spread of talent: rosters were thin, and the best
players stood further from the pack. Being 3x the league home-run rate in 1884
is not the same feat as in 2004. For each league and decade we measure the
true-talent spread of run value per PA relative to league runs per PA. That is
a wRC+-style number, with observed variance minus multinomial noise. The
reference spread is the AL/NL from 1990 to 2025.

Every outcome's relative deviation is multiplied by one factor:

`scale = (sd_ref / sd_league_decade) ^ lambda`, with lambda = 0.5, clipped to
0.55–1.05.

Using one factor for all outcomes keeps the card's shape: Ruth is still the
home-run and walk machine, and Cobb is still the singles-and-speed hitter. Only
the size of the edge is put on a common footing. Hitter factors run from about
0.78 for 1880s–1900s leagues to about 1.0 for the 2000s and later.

**Why lambda 0.5 and not 1.** Full equalization made every decade's spread
identical. It cut Ruth's 1921 season to the level of an ordinary star, which
breaks the first promise of the game, that real stats come first. At 0.5,
Bonds 2001, Ruth, Josh Gibson, Cobb, Ted Williams, Judge 2024 and Maddux 1994
are all at the top, and 19th-century outliers are pulled most of the way in.

## 3. Across eras in one league: per-outcome translation (D-098)

Section 2 puts a card's overall edge on a common footing, but the engine plays
each outcome as a ratio to the card's own league, and the spread of each
outcome differs by era. In a league where home runs were rare, a slugger's HR
ratio is enormous (Ruth's 1920 HR rate was 13x his league's), so dropping that
card into a modern league multiplied a modern HR rate by 13. When a league
mixes eras, the draft package translates every card to the league's
environment first:

`log(rate / base) *= clip((sd_target / sd_card) ^ 0.75, 0.35, 1.15)`

per outcome (K, BB, HBP, 1B, 2B, 3B, HR), where sd is the true-talent spread of
that outcome's log-ratio in the card's league-decade and in the target
(`talent_spread.csv` from the ETL). Then OUT takes the rest and the row is
renormalized. A card in its own league is unchanged. An outcome the league
didn't record (base below 1e-4, like HBP in the 1870s) plays as average.

Each card's ratios on the 1990-2025 reference base (`hitterProfile`, measured):

| Card | Untranslated: HR/600, wOBA | Translated (lambda 0.75) |
|---|---|---|
| Josh Gibson 1943 | 169, .909 | 79, .584 |
| Babe Ruth 1920 | 131, .735 | 70, .555 |
| Barry Bonds 2001 | 81, .600 | 76, .574 |

Lambda 0.75 rather than 1 for the same reason as section 2: real stats come
first, and the greats should still look like the greats.

## What this does not do

It does not make every era equally represented among elite cards. History is
not evenly distributed. The 1920s–30s Negro Leagues and the 19th century still
produce more 70+ cards than their share of the pool (see the balance monitor).
That is fine as long as each card's **price** matches what it does in the sim.
A meta comes from mispricing, and the Phase 2 balance harness measures sim win
impact per dollar and moves prices until no era, build or strategy is a shortcut
(PRODUCT.md targets).

## Knobs

| Constant | Value | Meaning |
|---|---|---|
| `ERA_SPREAD_LAMBDA` | 0.5 | 0 keeps raw era spread, 1 equalizes it |
| `NEIGHBOR_YEARS`, `NEIGHBOR_DECAY` | 3, 0.7 | how far and how strongly other seasons inform the prior |
| `MIN_N_SPREAD` | 100 | PA/BF for a season to inform spread estimates |
| `GROUP_PRIOR_N` | 200 | stabilizes thin league-decades |
| `RA9_STABILIZE_BF` | 400 | pitchers' actual RA9 is half-signal at this BF |
| `TRANSLATE_LAMBDA`, `TRANSLATE_CLIP` | 0.75, 0.35-1.15 | per-outcome era translation (draft package, D-098) |

Outputs: `talent_spread.csv` (per outcome k inputs), `era_scale.csv` (per
league-decade factor), and `rel_<o>` and `era_scale` on every card.
