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


def park_factors(gl: pd.DataFrame, iterations: int = 6) -> pd.DataFrame:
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
    return _smooth_and_regress(raw)


def _smooth_and_regress(raw: pd.DataFrame) -> pd.DataFrame:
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

    # Runs first, toward 1.0.
    r = sm["n_R"] / (sm["n_R"] + REGRESS_K["R"])
    sm["pf_R"] = 1.0 + (sm["sm_R"] - 1.0) * r
    # How each outcome moves with runs across parks with full box data: (pf_o - 1) = beta_o (pf_R - 1).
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
        ro = sm[f"n_{o}"] / (sm[f"n_{o}"] + REGRESS_K[o])
        sm[f"pf_{o}"] = target + (sm[f"sm_{o}"] - target) * ro
    sm["pf_source"] = np.where(sm[[f"n_{o}" for o in ("1B", "HR", "OUT")]].min(axis=1) > 0, "box", "runs")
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
