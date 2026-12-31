"""League-season run environments ("contexts").

A context is the per-PA probability of each outcome in one league-season plus
the secondary rates the engine needs (steals, errors, wild pitches, bunts,
double plays, pitcher stamina). Every player card is expressed relative to the
context it was produced in, which is what makes era normalization possible.

Outcome order is shared with the engine: see OUTCOMES.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

OUTCOMES = ["K", "BB", "HBP", "1B", "2B", "3B", "HR", "OUT"]

# Fraction of fielding errors that put the batter on base (reached on error).
# Phase 0 constant; Phase 1 measures it per era from Retrosheet b_roe.
ROE_SHARE_OF_ERRORS = 0.60

# Coverage threshold above which a batting-side field is trusted for the league.
COVERAGE_MIN = 0.95
# Batter K per PA under this share of the pitchers' K per BF: batter SO is not a record (D-126).
SO_TRUST = 0.5


def _cov(series: pd.Series, weight: pd.Series) -> float:
    w = weight.sum()
    return float(weight[series.notna()].sum() / w) if w > 0 else 0.0


def batting_counts(df: pd.DataFrame) -> pd.DataFrame:
    """Add PA-model columns to a Lahman batting frame (NaN-aware)."""
    out = df.copy()
    z = lambda c: out[c].fillna(0)  # noqa: E731
    out["1B"] = z("H") - z("2B") - z("3B") - z("HR")
    out["PAr"] = z("AB") + z("BB") + z("HBP") + z("SF")  # PA used by the rate model (no SH)
    out["OUT"] = z("AB") - z("H") - z("SO") + z("SF")
    out["PA"] = out["PAr"] + z("SH")
    return out


# A league-season needs this many PA to stand as its own run environment.
MIN_CONTEXT_PA = 500
# Early independent Black baseball "leagues" in Lahman: short, loosely organized
# schedules that are pooled together when one year alone is too thin.
INDEPENDENT_FAMILY = ("EAS", "WES", "IND", "NAC", "INT")
# Leagues whose team rows count the league's own games while their players' lines, and the team's errors, cover every game on record.
LEAGUE_GAMES_ONLY = ("NNL", "ECL", "ANL", "EWL", "NSL", "NN2", "NAL", *INDEPENDENT_FAMILY)


def _pool_years(bat: pd.DataFrame, year: int, lg: str) -> tuple[list[int], tuple[str, ...]]:
    """Years (and leagues) to pool for a thin league-season: widen the window
    around it in the same league, then fall back to its league family."""
    same = bat[bat.lgID == lg]
    for k in (1, 2, 3, 5):
        yrs = list(range(year - k, year + k + 1))
        if same[same.yearID.isin(yrs)]["PAr"].sum() >= MIN_CONTEXT_PA:
            return yrs, (lg,)
    fam = INDEPENDENT_FAMILY if lg in INDEPENDENT_FAMILY else (lg,)
    for k in (3, 5, 8):
        yrs = list(range(year - k, year + k + 1))
        if bat[bat.lgID.isin(fam) & bat.yearID.isin(yrs)]["PAr"].sum() >= MIN_CONTEXT_PA:
            return yrs, fam
    return [], ()


def league_contexts(bat: pd.DataFrame, pit: pd.DataFrame, teams: pd.DataFrame, fld: pd.DataFrame) -> pd.DataFrame:
    rows = []
    bat = batting_counts(bat)
    for (year, lg), b in bat.groupby(["yearID", "lgID"]):
        p = pit[(pit.yearID == year) & (pit.lgID == lg)]
        t = teams[(teams.yearID == year) & (teams.lgID == lg)]
        f = fld[(fld.yearID == year) & (fld.lgID == lg)]
        n_teams = len(t) if len(t) else int(b.teamID.nunique())
        own_games = max(float(p["IPouts"].fillna(0).sum()) / 26.6, 1.0) / 2
        pooled = ""
        if b["PAr"].sum() < MIN_CONTEXT_PA:
            yrs, lgs = _pool_years(bat, year, lg)
            if not yrs:
                continue
            b = bat[bat.lgID.isin(lgs) & bat.yearID.isin(yrs)]
            p = pit[pit.lgID.isin(lgs) & pit.yearID.isin(yrs)]
            t = teams[teams.lgID.isin(lgs) & teams.yearID.isin(yrs)]
            f = fld[fld.lgID.isin(lgs) & fld.yearID.isin(yrs)]
            pooled = f"{'+'.join(lgs)} {min(yrs)}-{max(yrs)}"
        w = b["AB"].fillna(0)
        cov = {c: _cov(b[c], w) for c in ["SO", "HBP", "SF", "SH", "CS", "GIDP", "IBB"]}

        tot = {c: float(b[c].fillna(0).sum()) for c in ["AB", "H", "2B", "3B", "HR", "BB", "SO", "HBP", "SH", "SF", "SB", "CS", "GIDP", "R"]}
        tot["1B"] = tot["H"] - tot["2B"] - tot["3B"] - tot["HR"]

        # Pitching side totals, used where batting fields are missing.
        pz = lambda c: float(p[c].fillna(0).sum())  # noqa: E731
        p_ipouts = pz("IPouts")
        p_bfp = pz("BFP")
        p_cov_bfp = _cov(p["BFP"], p["IPouts"].fillna(0))
        p_so, p_bb, p_hbp, p_h, p_hr = pz("SO"), pz("BB"), pz("HBP"), pz("H"), pz("HR")

        pa_r = tot["AB"] + tot["BB"] + tot["HBP"] + tot["SF"]
        # Batter strikeouts that are filled in but not really recorded (D-126): the
        # Negro Leagues lines in Lahman carry SO of 0 or a few for most batters,
        # about 0.5% of PA, while the same leagues' pitchers struck out about 11%
        # of batters. Under half the pitchers' rate means the batter column is
        # not a record; treat it as missing for the league and for every card.
        # Judged on the lines that have an SO value at all, whatever the coverage.
        so_bad = False
        has_so = b["SO"].notna()
        pa_so = float(b.loc[has_so, "PAr"].sum())
        if p_so > 0 and pa_so > 0:
            bf_chk = p_bfp if p_cov_bfp > 0.95 else p_ipouts + p_h + p_bb + p_hbp
            if float(b.loc[has_so, "SO"].sum()) / pa_so < SO_TRUST * p_so / max(bf_chk, 1):
                so_bad = True
                cov["SO"] = 0.0
        k = tot["SO"]
        if cov["SO"] < COVERAGE_MIN and p_so > 0:
            # Batter strikeouts not recorded: use pitchers' K per BF.
            bf_est = p_bfp if p_cov_bfp > 0.95 else p_ipouts + p_h + p_bb + p_hbp
            k = p_so / max(bf_est, 1) * pa_r
        hbp = tot["HBP"]
        if cov["HBP"] < COVERAGE_MIN and p_hbp > 0:
            bf_est = p_bfp if p_cov_bfp > 0.95 else p_ipouts + p_h + p_bb + p_hbp
            hbp = p_hbp / max(bf_est, 1) * pa_r
            pa_r += hbp - tot["HBP"]
        out = pa_r - (tot["H"] + tot["BB"] + hbp + k)
        counts = {"K": k, "BB": tot["BB"], "HBP": hbp, "1B": tot["1B"], "2B": tot["2B"], "3B": tot["3B"], "HR": tot["HR"], "OUT": out}
        rates = {o: max(counts[o], 0.0) / pa_r for o in OUTCOMES}

        # Team-games from innings pitched (outs / 26.6 per team-game): Negro Leagues team rows
        # count league games only while player lines cover all games, so derive from player data.
        tg = max(p_ipouts / 26.6, 1.0)
        r_tot = tot["R"]
        if len(t):
            # Errors over the games they were made in (D-201): over league games alone the 1928 ECL, which folded in the spring, made 10.6 a game.
            e_tot, team_g = float(t["E"].fillna(0).sum()), tg if lg in LEAGUE_GAMES_ONLY else float(t["G"].fillna(0).sum())
        else:  # no team rows: errors from player fielding, team-games from innings
            e_tot, team_g = float(f["E"].fillna(0).sum()), tg
        # Every out has a putout: without them nobody kept the fielding (the ECL and NNL of 1925), and no errors is not a fact.
        if "PO" in f and float(f["PO"].fillna(0).sum()) < 0.5 * p_ipouts:
            e_tot = np.nan
        bip_outs = max(out, 1.0)

        # Pitcher-side rates (what pitcher cards are measured against).
        bf_side = p_bfp if p_cov_bfp > 0.95 else p_ipouts + p_h + p_bb + p_hbp
        p_sh = pz("SH")
        bf_r = max(bf_side - p_sh, 1.0)
        nonhr = max(p_h - p_hr, 0.0)
        hit_mix = np.array([tot["1B"], tot["2B"], tot["3B"]], dtype=float)
        hit_mix = hit_mix / max(hit_mix.sum(), 1.0)
        p_counts = {
            "K": p_so, "BB": p_bb, "HBP": p_hbp if p_hbp > 0 else hbp / pa_r * bf_r,
            "1B": nonhr * hit_mix[0], "2B": nonhr * hit_mix[1], "3B": nonhr * hit_mix[2], "HR": p_hr,
        }
        p_counts["OUT"] = max(bf_r - sum(p_counts.values()), 1.0)
        p_total = sum(p_counts.values())
        p_rates = {o: p_counts[o] / p_total for o in OUTCOMES}

        # Pitcher stamina: relief appearance length from pure relievers, start length by subtraction.
        rel = p[(p.GS.fillna(0) == 0) & (p.G.fillna(0) > 0)]
        relief_outs_per_app = float(rel.IPouts.fillna(0).sum() / max(rel.G.fillna(0).sum(), 1)) if len(rel) else 3.0
        gs_tot = float(p.GS.fillna(0).sum())
        relief_apps = float((p.G.fillna(0) - p.GS.fillna(0)).sum())
        start_outs = (p_ipouts - relief_apps * relief_outs_per_app) / max(gs_tot, 1)
        start_outs = float(np.clip(start_outs, 9, 27))
        cg_rate = float(p.CG.fillna(0).sum() / max(gs_tot, 1))

        wp = pz("WP") + pz("BK")
        pb = float(f[f.POS == "C"].PB.fillna(0).sum()) if "PB" in f else 0.0

        dh_games = 0.0
        rows.append(
            {
                "year": int(year),
                "lg": lg,
                "teams": n_teams,
                "games": own_games if pooled else tg / 2,
                "pooled": pooled,
                "pa": pa_r,
                "r_per_g": r_tot / tg,
                "r_per_pa": r_tot / pa_r,
                **{f"r_{o}": rates[o] for o in OUTCOMES},
                **{f"p_{o}": p_rates[o] for o in OUTCOMES},
                "sb_per_pa": tot["SB"] / pa_r,
                "cs_per_pa": tot["CS"] / pa_r if cov["CS"] >= COVERAGE_MIN else np.nan,
                "sh_per_pa": tot["SH"] / pa_r if cov["SH"] >= 0.5 else np.nan,
                "gidp_per_pa": tot["GIDP"] / pa_r if cov["GIDP"] >= COVERAGE_MIN else np.nan,
                "roe_per_bipout": ROE_SHARE_OF_ERRORS * (e_tot / max(team_g, 1.0)) * tg / bip_outs,
                "e_per_g": e_tot / max(team_g, 1.0),
                "wp_pb_bk_per_pa": (wp + pb) / pa_r,
                "start_outs": start_outs,
                "relief_outs_per_app": relief_outs_per_app,
                "cg_rate": cg_rate,
                "bf_per_out": bf_side / max(p_ipouts, 1),
                "dh_games": dh_games,
                **{f"cov_{c}": cov[c] for c in cov},
                "so_bad": so_bad,
            }
        )
    return fill_errors(pd.DataFrame(rows))


def fill_errors(ctx: pd.DataFrame) -> pd.DataFrame:
    """A season nobody kept errors for gets the mean of the same league's nearest seasons on either side (D-201)."""
    ctx = ctx.copy()
    for i, r in ctx[ctx["e_per_g"].isna()].iterrows():
        same = ctx[(ctx.lg == r.lg) & ctx["e_per_g"].notna()].sort_values("year")
        near = pd.concat([same[same.year < r.year].tail(1), same[same.year > r.year].head(1)])
        for c in ("e_per_g", "roe_per_bipout"):
            ctx.loc[i, c] = near[c].mean() if len(near) else 0.0
    return ctx


def add_dh_usage(ctx: pd.DataFrame, apps: pd.DataFrame) -> pd.DataFrame:
    g = apps.groupby(["yearID", "lgID"]).agg(G_dh=("G_dh", "sum"), G_all=("G_all", "sum")).reset_index()
    g = g.rename(columns={"yearID": "year", "lgID": "lg"})
    ctx = ctx.drop(columns=["dh_games"]).merge(g[["year", "lg", "G_dh"]], on=["year", "lg"], how="left")
    ctx["dh_games"] = ctx["G_dh"].fillna(0)
    ctx = ctx.drop(columns=["G_dh"])
    # DH is "on" for a league-season when DH appearances cover most team-games.
    ctx["dh"] = ctx["dh_games"] > ctx["games"] * 2 * 0.5
    return ctx


def pitcher_batting_baseline(bat: pd.DataFrame, apps: pd.DataFrame) -> pd.DataFrame:
    """Per league-season batting rates of pitchers (for regressing pitcher hitting)."""
    a = apps[["yearID", "teamID", "playerID", "G_all", "G_p"]].copy()
    a["is_p"] = a["G_p"].fillna(0) >= 0.5 * a["G_all"].fillna(0).clip(lower=1)
    b = batting_counts(bat).merge(a[["yearID", "teamID", "playerID", "is_p"]], on=["yearID", "teamID", "playerID"], how="left")
    b = b[b["is_p"].fillna(False).astype(bool)]
    rows = []
    for (year, lg), g in b.groupby(["yearID", "lgID"]):
        pa = g["PAr"].sum()
        if pa < 50:
            continue
        rec = {"year": int(year), "lg": lg, "pa": float(pa)}
        for o in OUTCOMES:
            col = {"K": "SO"}.get(o, o)
            rec[f"pb_{o}"] = float(g[col].fillna(0).sum() / pa)
        rows.append(rec)
    return pd.DataFrame(rows)
