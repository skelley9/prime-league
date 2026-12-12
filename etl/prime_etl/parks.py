"""Park factors by outcome from Retrosheet game logs.

Method (documented in docs/PARK_FACTORS.md):
  1. For each park-season, pool both teams' events per PA in games at the park.
  2. Compare with the road games of the clubs that call it home.
  3. Correct for the mix of parks those road games were played in, iterating
     to a fixed point, then normalize so the league's PA-weighted mean is 1.
  4. Smooth over adjacent seasons in the same park (+-1 year, PA weighted).
  5. Regress toward 1.0 with an outcome-specific constant k (in PA):
       PF = 1 + (PF_raw - 1) * n / (n + k)
Handedness-specific factors need play-by-play and arrive in Phase 1; until
then the L and R columns carry the same value and `hand_source` is "none".

Coverage (D-089): every game has a final score, but box totals (AB, H, 2B...)
are missing for all of the 1880s and most of the 1870s and 1890s. Runs use
every scored game (exposure: 76 PA-equivalents per game, so the regression
constants stay in PA units); each outcome uses only the games that recorded
it. Outcome factors are regressed toward the value their park's run factor
implies (fitted on park-seasons with full box data), not toward 1.0, so a
park with only scores still gets outcome factors, and `pf_source` says which.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

PF_OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT", "R"]

# Regression constants in plate appearances (home + visitor PA at the park).
REGRESS_K = {
    "K": 7000, "BB": 25000, "HBP": 50000, "1B": 15000, "2B": 12000,
    "3B": 6000, "HR": 4000, "OUT": 15000, "R": 8000,
}
# PA-equivalents per game for the run exposure (both teams, about 38 PA each).
PA_PER_GAME = 76.0
# Park-seasons whose box exposure (PA in the smoothing window) qualifies them to fit run-implied outcome factors.
FIT_MIN_PA = 15000


def _game_side_counts(gl: pd.DataFrame, side: str) -> pd.DataFrame:
    """Per-game counts for one team; NaN where the source did not record the stat."""
    c = lambda k: gl[f"{side}_{k}"]  # noqa: E731
    z = lambda k: gl[f"{side}_{k}"].fillna(0)  # noqa: E731
    out = pd.DataFrame(index=gl.index)
    out["PA"] = c("AB") + z("BB") + z("HBP") + z("SF")
    out["K"] = c("SO")
    out["BB"] = c("BB")
    out["HBP"] = c("HBP")
    out["2B"] = c("2B")
    out["3B"] = c("3B")
    out["HR"] = c("HR")
    out["1B"] = c("H") - c("2B") - c("3B") - c("HR")
    out["OUT"] = c("AB") - c("H") - c("SO") + z("SF")
    out["R"] = gl["vis_score" if side == "v" else "home_score"].astype(float)
    return out


def _masked_totals(v: pd.DataFrame, h: pd.DataFrame) -> pd.DataFrame:
    """Sum both teams; for each outcome keep a PA denominator only from games where it was recorded."""
    pa = v["PA"] + h["PA"]
    ok_game = pa.notna() & (pa > 0)
    tot = pd.DataFrame(index=v.index)
    tot["PA"] = pa.where(ok_game, 0)
    for o in PF_OUTCOMES:
        val = v[o] + h[o]
        if o == "R":
            # Every scored game counts for runs, box score or not.
            valid = val.notna()
            tot[o] = val.where(valid, 0)
            tot[f"PA_{o}"] = np.where(valid, PA_PER_GAME, 0.0)
            continue
        valid = ok_game & val.notna()
        tot[o] = val.where(valid, 0)
        tot[f"PA_{o}"] = pa.where(valid, 0)
    return tot


def park_factors(gl: pd.DataFrame, iterations: int = 6, prior: pd.DataFrame | None = None, betas: dict | None = None) -> pd.DataFrame:
    """Park-season factors. `prior` (park, year, pf_*) replaces 1.0 / the run-implied value as the
    regression target where a park has one; `betas` reuses run-to-outcome slopes fitted elsewhere."""
    gl = gl.copy()
    v = _game_side_counts(gl, "v")
    h = _game_side_counts(gl, "h")
    tot = _masked_totals(v, h)
    tot["year"] = gl["year"].values
    tot["park"] = gl["park"].values
    tot["home"] = gl["home"].values
    tot["vis"] = gl["vis"].values
    tot["lg"] = gl["home_lg"].values
    tot = tot[tot["PA_R"] > 0]

    results = []
    for year, g in tot.groupby("year"):
        # Home park(s) of each team: parks where it hosted >= 10% of its home games.
        host = g.groupby(["home", "park"]).size().rename("n").reset_index()
        host["share"] = host["n"] / host.groupby("home")["n"].transform("sum")
        host = host[host["share"] >= 0.10]
        parks = sorted(g["park"].unique())
        pf = {p: {o: 1.0 for o in PF_OUTCOMES} for p in parks}
        park_sum = g.groupby("park")[["PA"] + PF_OUTCOMES + [f"PA_{o}" for o in PF_OUTCOMES]].sum()

        # Precompute, per park, its home clubs' road totals and road-park PA weights.
        road: dict[str, tuple[pd.Series, pd.Series]] = {}
        for p in parks:
            clubs = host.loc[host["park"] == p, "home"].unique()
            if len(clubs) == 0:
                continue
            rg = g[((g["home"].isin(clubs)) | (g["vis"].isin(clubs))) & (g["park"] != p)]
            if len(rg) == 0:
                continue
            road[p] = (rg[["PA"] + PF_OUTCOMES + [f"PA_{o}" for o in PF_OUTCOMES]].sum(),
                       rg.groupby("park")[[f"PA_{o}" for o in PF_OUTCOMES]].sum())

        for _ in range(iterations):
            new = {}
            for p in parks:
                ps = park_sum.loc[p]
                if p not in road or ps["PA_R"] <= 0:
                    new[p] = {o: 1.0 for o in PF_OUTCOMES}
                    continue
                rs, w = road[p]
                row = {}
                for o in PF_OUTCOMES:
                    if ps[f"PA_{o}"] <= 0 or rs[f"PA_{o}"] <= 0:
                        row[o] = 1.0
                        continue
                    num = ps[o] / ps[f"PA_{o}"]
                    den = rs[o] / rs[f"PA_{o}"]
                    if num <= 0 or den <= 0:
                        row[o] = 1.0
                        continue
                    wo = w[f"PA_{o}"]
                    road_pf = float(sum(pf[q][o] * wo[q] for q in wo.index) / wo.sum())
                    row[o] = (num / den) * road_pf
                new[p] = row
            # Normalize to an exposure-weighted league mean of 1, per outcome.
            for o in PF_OUTCOMES:
                pw = park_sum[f"PA_{o}"]
                wsum = float(pw.sum())
                if wsum <= 0:
                    continue
                mean = sum(new[p][o] * pw[p] for p in parks) / wsum
                for p in parks:
                    new[p][o] /= mean
            pf = new

        for p in parks:
            rec = {"year": int(year), "park": p, "pa": float(park_sum.loc[p, "PA"]),
                   "games": int((g["park"] == p).sum())}
            rec.update({f"pa_{o}": float(park_sum.loc[p, f"PA_{o}"]) for o in PF_OUTCOMES})
            rec.update({f"raw_{o}": pf[p][o] for o in PF_OUTCOMES})
            results.append(rec)

    raw = pd.DataFrame(results)
    return _smooth_and_regress(raw, prior, betas)


def _smooth_and_regress(raw: pd.DataFrame, prior: pd.DataFrame | None = None, betas: dict | None = None) -> pd.DataFrame:
    raw = raw.sort_values(["park", "year"]).reset_index(drop=True)
    out_rows = []
    for park, g in raw.groupby("park"):
        g = g.set_index("year")
        for year in g.index:
            win = g.loc[[y for y in (year - 1, year, year + 1) if y in g.index]]
            center = np.where(win.index == year, 2.0, 1.0)
            rec = {"park": park, "year": int(year), "games": int(g.loc[year, "games"]), "pa_window": float(win["pa"].sum())}
            for o in PF_OUTCOMES:
                n = float(win[f"pa_{o}"].sum())
                wts = win[f"pa_{o}"] * center
                if n <= 0 or wts.sum() <= 0:
                    rec[f"sm_{o}"], rec[f"n_{o}"] = 1.0, 0.0
                    continue
                rec[f"sm_{o}"] = float(np.exp((np.log(win[f"raw_{o}"].clip(lower=0.2)) * wts).sum() / wts.sum()))
                rec[f"n_{o}"] = n
            out_rows.append(rec)
    sm = pd.DataFrame(out_rows)

    if prior is not None:
        sm = sm.merge(prior[["park", "year"] + [f"pf_{o}" for o in PF_OUTCOMES]].rename(columns={f"pf_{o}": f"prior_{o}" for o in PF_OUTCOMES}), on=["park", "year"], how="left")
    has_prior = sm["prior_R"].notna() if "prior_R" in sm else pd.Series(False, index=sm.index)
    # Runs first, toward 1.0 (or the park's prior).
    r = sm["n_R"] / (sm["n_R"] + REGRESS_K["R"])
    base_r = sm["prior_R"].where(has_prior, 1.0) if "prior_R" in sm else 1.0
    sm["pf_R"] = base_r + (sm["sm_R"] - base_r) * r
    # How each outcome moves with runs across parks with full box data: (pf_o - 1) = beta_o (pf_R - 1).
    if betas is None:
        fit = sm[sm[[f"n_{o}" for o in PF_OUTCOMES if o != "R"]].min(axis=1) >= FIT_MIN_PA]
        betas = {}
        x = np.log(fit["sm_R"].clip(lower=0.2))
        for o in PF_OUTCOMES:
            if o == "R":
                continue
            y = np.log(fit[f"sm_{o}"].clip(lower=0.2))
            wt = fit[f"n_{o}"]
            betas[o] = float((wt * x * y).sum() / (wt * x * x).sum()) if len(fit) else 0.0
    for o in PF_OUTCOMES:
        if o == "R":
            continue
        target = np.exp(betas[o] * np.log(sm["pf_R"].clip(lower=0.2)))
        if "prior_R" in sm:
            target = sm[f"prior_{o}"].where(has_prior, target)
        ro = sm[f"n_{o}"] / (sm[f"n_{o}"] + REGRESS_K[o])
        sm[f"pf_{o}"] = target + (sm[f"sm_{o}"] - target) * ro
    sm["pf_source"] = np.where(sm[[f"n_{o}" for o in ("1B", "HR", "OUT")]].min(axis=1) > 0, "box", "runs")
    sm.loc[has_prior.values, "pf_source"] = "shared"
    pf = sm[["park", "year", "games", "pa_window"] + [f"pf_{o}" for o in PF_OUTCOMES] + ["pf_source"]].copy()
    pf.attrs["betas"] = betas
    # Placeholder handedness columns until Phase 1 (identical to overall).
    for o in ["1B", "2B", "3B", "HR"]:
        pf[f"pf_{o}_L"] = pf[f"pf_{o}"]
        pf[f"pf_{o}_R"] = pf[f"pf_{o}"]
    pf["hand_source"] = "none"
    return pf


def team_home_parks(gl: pd.DataFrame) -> pd.DataFrame:
    """Primary home park and home-game share per Retrosheet team-season."""
    c = gl.groupby(["year", "home", "park"]).size().rename("n").reset_index()
    c["share"] = c["n"] / c.groupby(["year", "home"])["n"].transform("sum")
    return c.rename(columns={"home": "team_retro"})


def team_park_factors(gl: pd.DataFrame, pf: pd.DataFrame) -> pd.DataFrame:
    """Home-game-weighted park factor per Retrosheet team-season."""
    hp = team_home_parks(gl).merge(pf, on=["year", "park"], how="left")
    cols = [c for c in pf.columns if c.startswith("pf_") and c != "pf_source"]
    for c in cols:
        hp[c] = hp[c].fillna(1.0) * hp["share"]
    agg = hp.groupby(["year", "team_retro"])[cols].sum().reset_index()
    prim = hp.sort_values("share", ascending=False).drop_duplicates(["year", "team_retro"])[["year", "team_retro", "park"]]
    return agg.merge(prim, on=["year", "team_retro"])


# Negro Leagues (D-093) ------------------------------------------------------

PRIOR_MAX_GAP = 3  # years: an MLB factor for the same park this close is the regression target
FALLBACK_DECAY = 0.85  # per year away, when a team-season borrows its park's factor from another season
FALLBACK_MAX_GAP = 10  # beyond this the borrowed factor would be within ~20% of neutral: call it neutral


def mlb_prior(pf: pd.DataFrame, nel: pd.DataFrame) -> pd.DataFrame:
    """For Negro Leagues park-seasons in a park the majors also used: the MLB factor from the nearest season."""
    cols = [f"pf_{o}" for o in PF_OUTCOMES]
    rows = []
    by_park = {p: g for p, g in pf.groupby("park")}
    for park, year in nel[["park", "year"]].drop_duplicates().itertuples(index=False):
        g = by_park.get(park)
        if g is None:
            continue
        gap = (g["year"] - year).abs()
        if gap.min() > PRIOR_MAX_GAP:
            continue
        rows.append({"park": park, "year": int(year), **g.loc[gap.idxmin(), cols].to_dict()})
    return pd.DataFrame(rows, columns=["park", "year", *cols])


def nel_park_factors(nel: pd.DataFrame, pf_mlb: pd.DataFrame) -> pd.DataFrame:
    """Negro Leagues park-season factors, normalized within the Negro Leagues.

    Same method as the majors, on Retrosheet's Negro Leagues games, with the majors'
    run-to-outcome slopes. Where the park also hosted major-league games within three
    seasons (Griffith Stadium, Forbes Field, Yankee Stadium...), the small Negro Leagues
    sample is regressed toward that park's MLB factor instead of toward 1.0.
    """
    prior = mlb_prior(pf_mlb, nel)
    return park_factors(nel, prior=prior if len(prior) else None, betas=pf_mlb.attrs.get("betas"))


def _norm(name: str) -> str:
    import re
    s = re.sub(r"[^a-z0-9 ]", " ", str(name).lower())
    return re.sub(r"\s+", " ", s).strip()


# New York's boroughs count as one city when matching a club to its park, and a few
# Negro Leagues home towns are suburbs of the city whose parks they used.
_BOROUGHS = {"brooklyn", "queens", "bronx", "manhattan", "staten island", "maspeth", "new york"}
_METRO = {"homestead": "pittsburgh", "darby": "philadelphia", "newburgh heights": "cleveland", "hamtramck": "detroit"}


def _city(name: str) -> str:
    c = _norm(name)
    return "new york" if c in _BOROUGHS else _METRO.get(c, c)


def _base(name: str) -> str:
    """Park name without a trailing Roman numeral ("Association Park II" -> "association park")."""
    import re
    return re.sub(r"\s+(i|ii|iii|iv|v)$", "", _norm(name))


def fallback_team_factors(teams: pd.DataFrame, have: set, pf_all: pd.DataFrame, retro_parks: pd.DataFrame, lahman_parks: pd.DataFrame,
                          home_parks: pd.DataFrame | None = None) -> pd.DataFrame:
    """Team-seasons with no logged home games: borrow their home park's factor from the nearest season.

    The park comes from Lahman's Teams.park name, matched to a park code through
    Retrosheet's ballpark list (name, open in that year) or Lahman's park names and
    aliases, and must be in the club's city when the club's name carries one ("Chicago
    Unions" cannot borrow Baltimore's Union Park). The borrowed factor is regressed
    toward 1.0 by 0.85 per year of distance, up to ten years.
    Team-seasons whose park cannot be matched, or has no factor in any season, stay neutral.
    """
    cols = [f"pf_{o}" for o in PF_OUTCOMES]
    rp = retro_parks.copy()
    rp["n"] = rp["name"].map(_norm)
    rp["y0"] = pd.to_numeric(rp["first_g"].str[:4], errors="coerce")
    rp["y1"] = pd.to_numeric(rp["last_g"].str[:4], errors="coerce")
    # Retrosheet owns its park codes, so code -> name and city come only from its list.
    # Lahman's Parks.csv numbers about 30 Negro Leagues grounds differently (its DET06 is
    # Mack Park, Retrosheet's is Hamtramck Stadium), so Lahman is used only to translate an
    # old or alternate name ("Muehlebach Field") to a park name, which is then looked up by name.
    primary: dict[str, list[tuple[str, float, float]]] = {}
    city: dict[str, set[str]] = {}
    for r in rp.itertuples(index=False):
        primary.setdefault(r.n, []).append((r.site, r.y0, r.y1))
        city.setdefault(r.site, set()).add(_city(r.city))
    alias_to: dict[str, set[str]] = {}
    for r in lahman_parks.itertuples(index=False):
        for nm in (str(r.parkalias).split(";") if pd.notna(r.parkalias) else []):
            alias_to.setdefault(_norm(nm), set()).add(_norm(r.parkname))
    base: dict[str, list[tuple[str, float, float]]] = {}
    for r in rp.itertuples(index=False):
        base.setdefault(_base(r.name), []).append((r.site, r.y0, r.y1))
    all_cities = {c for cs in city.values() for c in cs if len(c) > 3} | _BOROUGHS | set(_METRO)
    # Parks each club hosted logged games in, any season (for clubs whose name carries no city).
    hosted: dict[str, set[str]] = {}
    hosted_by_year: dict[str, list[tuple[int, str, int]]] = {}
    if home_parks is not None:
        for r in home_parks.itertuples(index=False):
            hosted.setdefault(r.team_retro, set()).add(r.park)
            hosted_by_year.setdefault(r.team_retro, []).append((int(r.year), r.park, int(r.n)))

    def club_city(name: str) -> str | None:
        n = " " + _norm(name) + " "
        hits = [c for c in all_cities if f" {c} " in n]
        return _city(max(hits, key=len)) if hits else None

    by_park = {p: g.sort_values("year") for p, g in pf_all.groupby("park")}
    rows = []
    for t in teams.itertuples(index=False):
        key = (t.yearID, t.teamIDretro)
        if key in have or pd.isna(t.park):
            continue
        cc = club_city(getattr(t, "name", ""))
        cands: list[str] = []
        # 1. the exact name; 2. a Lahman alias's park name; 3. the name without a Roman
        # numeral (city required).
        tries = [primary.get(_norm(t.park), []), [x for nm in sorted(alias_to.get(_norm(t.park), ())) for x in primary.get(nm, [])]]
        if cc is not None:
            tries.append(base.get(_base(t.park), []))
        for found in tries:
            open_then = [s for s, y0, y1 in found if np.isnan(y0) or y0 - 1 <= t.yearID <= y1 + 1]
            found = [s for s in (open_then or [s for s, _, _ in found]) if s in by_park]
            if cc is not None:
                found = [s for s in found if cc in city.get(s, set())]
            else:
                found = [s for s in found if s in hosted.get(t.teamIDretro, set())]
            if found:
                cands = found
                break
        if not cands and _norm(t.park) not in primary:
            # 4. A name Retrosheet does not know: the park where the club hosted the most logged
            # games within three seasons (Retrosheet files Memphis's Lewis Park games under
            # the code of its successor, Martin Stadium).
            near = [(n, p) for y, p, n in hosted_by_year.get(t.teamIDretro, []) if abs(y - t.yearID) <= 3 and n >= 3 and p in by_park
                    and (cc is None or cc in city.get(p, set()))]  # a franchise that moved keeps its code
            if near:
                cands = [max(near)[1]]
        if not cands:
            continue
        best = None
        for s in cands:
            g = by_park[s]
            gap = (g["year"] - t.yearID).abs()
            i = gap.idxmin()
            if best is None or gap[i] < best[1]:
                best = (s, int(gap[i]), g.loc[i])
        site, gap, row = best
        if gap > FALLBACK_MAX_GAP:
            continue
        w = FALLBACK_DECAY ** gap
        rec = {"year": int(t.yearID), "team_retro": t.teamIDretro, "park": site, "gap": gap}
        rec.update({c: 1.0 + (float(row[c]) - 1.0) * w for c in cols})
        rows.append(rec)
    return pd.DataFrame(rows, columns=["year", "team_retro", "park", "gap", *cols])


def catalog(retro_parks: pd.DataFrame, lahman_parks: pd.DataFrame, mlb_codes: set | None = None) -> pd.DataFrame:
    """Ballpark catalog keyed by Retrosheet park code.

    Retrosheet's list is the authority for what a code means (name, city, state). Lahman
    adds its aliases, and its own name as an alias when it is a rename of the same park
    (AT&T Park / Oracle Park). For codes that hosted major-league games the two sources
    agree up to renames. Outside the majors Lahman numbers about twenty Negro Leagues
    grounds differently (its DET06 is Mack Park, Retrosheet's is Hamtramck Stadium), so
    there Lahman's row is used for a code only when it names the same park. Lahman rows
    that are a Retrosheet park under another code (same name and city) lend it their
    aliases; Lahman-only parks are kept as they are.
    """
    key = lambda name, city: (_norm(name), _city(city))  # noqa: E731
    rp = retro_parks.rename(columns={"site": "parkkey", "name": "parkname"})[["parkkey", "parkname", "city", "state", "first_g", "last_g"]].copy()
    rp["parkname"] = rp["parkname"].fillna("Unnamed grounds, " + rp["city"].fillna("unknown city"))
    retro_by = {key(n, c): k for k, n, c in zip(rp["parkkey"], rp["parkname"], rp["city"])}
    lahman_by = {key(n, c): k for k, n, c in zip(lahman_parks["parkkey"], lahman_parks["parkname"], lahman_parks["city"])}
    lp = lahman_parks.drop_duplicates("parkkey").set_index("parkkey")
    extra: dict[str, list[str]] = {}
    for r in lahman_parks.itertuples(index=False):
        k = retro_by.get(key(r.parkname, r.city))
        if k is not None and k != r.parkkey:  # the same park under another code: keep its names
            extra.setdefault(k, []).extend([a.strip() for a in str(r.parkalias).split(";")] if pd.notna(r.parkalias) else [])
    aliases, shifted, names = [], 0, {}
    for k, name, city in zip(rp["parkkey"], rp["parkname"], rp["city"]):
        al = list(extra.get(k, []))
        if k in lp.index:
            row = lp.loc[k]
            other_r = retro_by.get(key(row["parkname"], row["city"]))
            other_l = lahman_by.get(key(name, city))
            same_name = _norm(row["parkname"]) == _norm(name)
            trusted = same_name or (mlb_codes is not None and k in mlb_codes and _city(row["city"]) == _city(city))
            if not trusted or (other_r is not None and other_r != k) or (other_l is not None and other_l != k):
                shifted += 1
            else:
                al += [a.strip() for a in str(row["parkalias"]).split(";")] if pd.notna(row["parkalias"]) else []
                if not same_name:
                    # A major-league park renamed: Lahman (updated through 2025) has the current name.
                    al = [*(n.strip() for n in str(name).split(";")), *al]
                    names[k] = row["parkname"]
        aliases.append("; ".join(dict.fromkeys(a for a in al if a and _norm(a) != _norm(names.get(k, name)))) or None)
    rp["parkname"] = [names.get(k, n) for k, n in zip(rp["parkkey"], rp["parkname"])]
    rp["parkalias"] = aliases
    rp["country"] = [lp.loc[k, "country"] if k in lp.index else None for k in rp["parkkey"]]
    rp["source"] = "retrosheet"
    only = lahman_parks[~lahman_parks["parkkey"].isin(rp["parkkey"])]
    only = only[pd.Series([key(n, c) not in retro_by for n, c in zip(only["parkname"], only["city"])], index=only.index, dtype=bool)]
    only = only[["parkkey", "parkname", "parkalias", "city", "state", "country"]].assign(source="lahman")
    out = pd.concat([rp, only], ignore_index=True)
    out.attrs["lahman_codes_shifted"] = shifted
    return out
