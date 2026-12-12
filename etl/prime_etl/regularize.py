"""True-talent cards: real season stats, regularized over years and eras.

A draft card starts from the player's real, park-neutral season rates and makes
two adjustments, both estimated from the data itself (no hand-tuned weights):

1. Sample-size regularization (over years). Each outcome is shrunk with its own
   reliability n / (n + k_o), where k_o comes from that era's true-talent spread:
   strikeouts stabilize in about a hundred PA, singles on balls in play need
   well over a thousand. The prior is NOT league average: it is the player's own
   neighboring seasons (within 3 years, weight 0.7^|gap|), themselves shrunk.
   So a 280-PA Negro Leagues season by a great hitter shrinks toward his own
   great level, while a one-year fluke shrinks toward average.

2. Era talent-spread normalization (over eras). Early leagues had a wider spread
   of talent (thin competition), so being 3x league average in 1884 is not the
   same feat as in 2004. Every outcome's relative deviation from league average is scaled by
   one factor per league and decade, (sd_ref / sd_era)^lambda, where sd is the
   true-talent spread of run value per PA relative to league runs per PA
   (observed variance minus multinomial noise) and the reference is the AL/NL
   1990-2025. The card keeps its shape; only the size of its edge is rescaled.

The engine's own era blend (D-031) then decides how a card's league-relative
talent plays in the league's chosen environment. Full write-up and constants:
docs/REGULARIZATION.md.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .contexts import OUTCOMES

TALENT = [o for o in OUTCOMES if o != "OUT"]  # OUT is the remainder
MIN_N_SPREAD = 100       # PA/BF for a season to inform the spread estimate
GROUP_PRIOR_N = 200      # pseudo-count pulling a league-decade spread toward its decade
NEIGHBOR_YEARS = 3
NEIGHBOR_DECAY = 0.7
ERA_SPREAD_LAMBDA = 0.5  # 0 = keep raw era spread, 1 = equalize to the reference era
SPREAD_SCALE_CLIP = (0.55, 1.05)
REF_YEARS = (1990, 2025)
REF_LEAGUES = ("AL", "NL")


def _decade(y: pd.Series) -> pd.Series:
    return (y // 10 * 10).astype(int)


PER_PA = ("K", "BB", "HBP")
PER_BIP = ("1B", "2B", "3B")


def conditional(df: pd.DataFrame, n_col: str, prefix: str = "rate") -> dict[str, tuple[pd.Series, pd.Series]]:
    """Rates in the chain the talent actually lives in: K, BB, HBP per PA; HR per
    contact (PA minus K, BB, HBP); 1B, 2B, 3B per ball in play (contact minus HR).
    Returns {outcome: (rate, trials)}. Shrinking per-PA hit rates directly would
    hand a high-strikeout pitcher too many hits on the balls that are put in play."""
    n = df[n_col].clip(lower=0)
    contact = (1 - df[f"{prefix}_K"] - df[f"{prefix}_BB"] - df[f"{prefix}_HBP"]).clip(lower=0.05)
    bip = (contact - df[f"{prefix}_HR"]).clip(lower=0.04)
    out = {o: (df[f"{prefix}_{o}"], n) for o in PER_PA}
    out["HR"] = (df[f"{prefix}_HR"] / contact, n * contact)
    for o in PER_BIP:
        out[o] = (df[f"{prefix}_{o}"] / bip, n * bip)
    return out


def talent_spread(df: pd.DataFrame, n_col: str, k_missing_col: str | None = None) -> pd.DataFrame:
    """True-talent variance of relative deviation (rate/base - 1) per (lgID, decade, outcome),
    on the conditional chain (see `conditional`).

    Method of moments: var_true = mean(d^2) - mean((1 - p) / (p n)), blended toward
    the decade, then all-time, with pseudo-counts so thin groups stay stable."""
    d = df[df[n_col] >= MIN_N_SPREAD].copy()
    d["dec"] = _decade(d["yearID"])
    obs, lg = conditional(d, n_col, "rate"), conditional(d, n_col, "base")
    rows = []
    for o in TALENT:
        p = lg[o][0].clip(lower=1e-5)
        r, trials = obs[o]
        dev = r / p - 1
        noise = (1 - p) / (p * trials.clip(lower=1))
        ok = p > 1e-4
        if o == "K" and k_missing_col and k_missing_col in d:
            ok &= ~d[k_missing_col].astype(bool)
        t = pd.DataFrame({"lgID": d["lgID"], "dec": d["dec"], "sq": dev**2, "noise": noise})[ok]
        if t.empty:
            continue
        v_all = max(float(t.sq.mean() - t.noise.mean()), 1e-4)
        g_dec = t.groupby("dec").agg(sq=("sq", "mean"), noise=("noise", "mean"), N=("sq", "size"))
        g_dec["v"] = ((g_dec.sq - g_dec.noise).clip(lower=1e-4) * g_dec.N + v_all * GROUP_PRIOR_N) / (g_dec.N + GROUP_PRIOR_N)
        g = t.groupby(["lgID", "dec"]).agg(sq=("sq", "mean"), noise=("noise", "mean"), N=("sq", "size")).reset_index()
        g = g.merge(g_dec[["v"]].rename(columns={"v": "v_dec"}), left_on="dec", right_index=True, how="left")
        g["v"] = ((g.sq - g.noise).clip(lower=1e-4) * g.N + g.v_dec * GROUP_PRIOR_N) / (g.N + GROUP_PRIOR_N)
        g["outcome"] = o
        rows.append(g[["lgID", "dec", "outcome", "v", "N"]])
    return pd.concat(rows, ignore_index=True)


def era_scale(df: pd.DataFrame, n_col: str, lw: pd.DataFrame, ctx: pd.DataFrame) -> pd.DataFrame:
    """One talent-spread factor per (lgID, decade): how much wider the true spread of
    run value is than in the reference era.

    Run value per PA relative to the league's runs per PA (a wRC+-style measure) is
    computed for every season with n >= MIN_N_SPREAD; its true variance is observed
    variance minus multinomial noise. scale = (sd_ref / sd_group)^lambda, applied to
    every outcome's relative deviation alike, so a card keeps its shape (Ruth is still the
    home-run hitter) while the size of its edge is put on a common footing."""
    d = df[df[n_col] >= MIN_N_SPREAD].merge(lw, left_on=["yearID", "lgID"], right_on=["year", "lg"], how="left")
    d = d.merge(ctx[["year", "lg", "r_per_pa"]], on=["year", "lg"], how="left")
    d = d[d["r_per_pa"].notna() & d["lw_HR"].notna()].copy()
    rv = sum(d[f"lw_{o}"] * (d[f"rate_{o}"] - d[f"base_{o}"]) for o in OUTCOMES)
    mean_lw = sum(d[f"lw_{o}"] * d[f"base_{o}"] for o in OUTCOMES)
    var1 = sum(d[f"lw_{o}"] ** 2 * d[f"base_{o}"] for o in OUTCOMES) - mean_lw**2
    d["sq"] = (rv / d["r_per_pa"]) ** 2
    d["noise"] = var1 / d[n_col] / d["r_per_pa"] ** 2
    d["dec"] = _decade(d["yearID"])
    v_all = max(float(d.sq.mean() - d.noise.mean()), 1e-5)
    g_dec = d.groupby("dec").agg(sq=("sq", "mean"), noise=("noise", "mean"), N=("sq", "size"))
    g_dec["v"] = ((g_dec.sq - g_dec.noise).clip(lower=1e-5) * g_dec.N + v_all * GROUP_PRIOR_N) / (g_dec.N + GROUP_PRIOR_N)
    g = d.groupby(["lgID", "dec"]).agg(sq=("sq", "mean"), noise=("noise", "mean"), N=("sq", "size")).reset_index()
    g = g.merge(g_dec[["v"]].rename(columns={"v": "v_dec"}), left_on="dec", right_index=True, how="left")
    g["v"] = ((g.sq - g.noise).clip(lower=1e-5) * g.N + g.v_dec * GROUP_PRIOR_N) / (g.N + GROUP_PRIOR_N)
    ref = g[g.lgID.isin(REF_LEAGUES) & g.dec.between(REF_YEARS[0] // 10 * 10, REF_YEARS[1])]
    v_ref = float(np.average(ref.v, weights=ref.N))
    g["sd"] = np.sqrt(g.v)
    g["sd_ref"] = np.sqrt(v_ref)
    g["scale"] = ((g.sd_ref / g.sd) ** ERA_SPREAD_LAMBDA).clip(*SPREAD_SCALE_CLIP)
    return g[["lgID", "dec", "N", "sd", "sd_ref", "scale"]]


def _lookup(df: pd.DataFrame, spread: pd.DataFrame, o: str, col: str, default: float) -> pd.Series:
    s = spread[spread.outcome == o].set_index(["lgID", "dec"])[col]
    key = pd.MultiIndex.from_arrays([df["lgID"], _decade(df["yearID"])])
    vals = s.reindex(key).to_numpy()
    if np.isnan(vals).any():  # unseen league-decade: decade average, then all-time
        dec_avg = spread[spread.outcome == o].groupby("dec")[col].mean()
        fill = _decade(df["yearID"]).map(dec_avg).to_numpy()
        vals = np.where(np.isnan(vals), fill, vals)
        vals = np.where(np.isnan(vals), default, vals)
    return pd.Series(vals, index=df.index)


def _neighbor_prior(df: pd.DataFrame, n_col: str, dev_cols: list[str]) -> pd.DataFrame:
    """Weighted sums over a player's other seasons within NEIGHBOR_YEARS."""
    base = df[["playerID", "yearID", n_col] + dev_cols].copy()
    acc = None
    for gap in range(-NEIGHBOR_YEARS, NEIGHBOR_YEARS + 1):
        if gap == 0:
            continue
        nb = base.copy()
        nb["yearID"] = nb["yearID"] - gap  # season y+gap contributes to season y
        w = NEIGHBOR_DECAY ** abs(gap)
        nb["M"] = nb[n_col] * w
        for c in dev_cols:
            nb[f"S_{c}"] = nb[c] * nb["M"]
        nb = nb[["playerID", "yearID", "M"] + [f"S_{c}" for c in dev_cols]]
        acc = nb if acc is None else pd.concat([acc, nb])
    agg = acc.groupby(["playerID", "yearID"]).sum()
    return df[["playerID", "yearID"]].merge(agg, left_on=["playerID", "yearID"], right_index=True, how="left").fillna(0)


def dcol_name(o: str) -> str:
    return f"_d_{o}"


def _lookup_scale(df: pd.DataFrame, scale: pd.DataFrame) -> pd.Series:
    s = scale.set_index(["lgID", "dec"])["scale"]
    key = pd.MultiIndex.from_arrays([df["lgID"], _decade(df["yearID"])])
    vals = s.reindex(key).to_numpy()
    dec_avg = scale.groupby("dec")["scale"].mean()
    vals = np.where(np.isnan(vals), _decade(df["yearID"]).map(dec_avg).to_numpy(), vals)
    return pd.Series(np.where(np.isnan(vals), 1.0, vals), index=df.index)


def true_talent_cards(df: pd.DataFrame, n_col: str, spread: pd.DataFrame, scale_tab: pd.DataFrame, k_missing_col: str | None = None) -> pd.DataFrame:
    """Adds card_<o> (regularized, era-normalized rates), rel_<o> (reliability),
    k_<o> (stabilization PA/BF) and era_scale."""
    c = df.copy()
    obs, lg = conditional(c, n_col, "rate"), conditional(c, n_col, "base")
    devs = []
    for o in TALENT:
        dcol = f"_d_{o}"
        c[dcol] = obs[o][0] / lg[o][0].clip(lower=1e-5) - 1
        if o == "K" and k_missing_col and k_missing_col in c:
            # Imputed strikeouts carry no player information.
            c.loc[c[k_missing_col].astype(bool), dcol] = 0.0
        devs.append(dcol)
    nbr = _neighbor_prior(c, n_col, devs)
    scale = _lookup_scale(c, scale_tab)
    c["era_scale"] = scale
    M = nbr["M"].to_numpy()
    cond = {}
    for o in TALENT:
        p = lg[o][0].clip(lower=1e-5)
        trials = obs[o][1]
        v = _lookup(c, spread, o, "v", 0.05)
        k = (1 - p) / (p * v.clip(lower=1e-4))
        d_other = np.where(M > 0, nbr[f"S__d_{o}"].to_numpy() / np.maximum(M, 1e-9), 0.0)
        # Neighbor seasons carry M PA; convert to this outcome's trials by the same share.
        share = (trials / c[n_col].clip(lower=1)).to_numpy()
        Mo = M * share
        prior = d_other * Mo / (Mo + k)
        shrunk = (trials * c[dcol_name(o)] + k * prior) / (trials + k)
        c[f"k_{o}"] = k
        c[f"rel_{o}"] = trials / (trials + k)
        cond[o] = p * (1 + scale * shrunk).clip(lower=0.05)
    # Rebuild per-PA rates from the chain.
    for o in PER_PA:
        c[f"card_{o}"] = cond[o]
    contact = (1 - cond["K"] - cond["BB"] - cond["HBP"]).clip(lower=0.3)
    c["card_HR"] = contact * cond["HR"].clip(upper=0.35)
    bip = contact - c["card_HR"]
    hits = cond["1B"] + cond["2B"] + cond["3B"]
    squeeze = np.minimum(1.0, 0.6 / hits.clip(lower=1e-6))
    for o in PER_BIP:
        c[f"card_{o}"] = bip * cond[o] * squeeze
    c["card_OUT"] = bip * (1 - hits * squeeze)
    tot = sum(c[f"card_{o}"] for o in OUTCOMES)
    for o in OUTCOMES:
        c[f"card_{o}"] = c[f"card_{o}"] / tot
    c["card_weight"] = sum(c[f"rel_{o}"] for o in TALENT) / len(TALENT)
    return c.drop(columns=devs)
