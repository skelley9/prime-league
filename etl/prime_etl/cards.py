"""Player-season cards: per-PA outcome rates, park-neutralized, with the
league baseline each card is measured against, plus speed/steal/stamina.

A card's talent for outcome o is rate_o / base_o (the engine works with that
ratio in odds space). Missing source fields are imputed at the league rate so
an unrecorded stat reads as "average", never as "zero".
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .contexts import OUTCOMES, batting_counts

HOME_SHARE = 0.5  # share of a player's PA in his home park
PRE_1898_SB_SCALE = 0.5  # pre-1898 SB credited extra bases taken; halve attempt rates


def _ctx_lookup(ctx: pd.DataFrame) -> dict:
    return {(r.year, r.lg): r for r in ctx.itertuples(index=False)}


def _pf_lookup(tpf: pd.DataFrame, teams: pd.DataFrame) -> dict:
    """(year, lahman teamID) -> {outcome: pf}."""
    m = teams[["yearID", "teamID", "teamIDretro"]].merge(
        tpf, left_on=["yearID", "teamIDretro"], right_on=["year", "team_retro"], how="left"
    )
    out = {}
    for r in m.itertuples(index=False):
        d = r._asdict()
        out[(r.yearID, r.teamID)] = {o: (d.get(f"pf_{o}") if pd.notna(d.get(f"pf_{o}")) else 1.0) for o in OUTCOMES + ["R"]}
    return out


def _impute_row(row: dict, c, side: str) -> dict:
    """Counts dict for one stint with league-imputed K/HBP when unrecorded."""
    rates = {o: getattr(c, f"{side}_{o}") for o in OUTCOMES}
    out = dict(row)
    if row.get("_k_missing"):
        k_share = rates["K"] / max(rates["K"] + rates["OUT"], 1e-9)
        nonhit_outs = row["K"] + row["OUT"]  # K is 0 here
        out["K"] = nonhit_outs * k_share
        out["OUT"] = nonhit_outs - out["K"]
    if row.get("_hbp_missing"):
        pa = sum(out[o] for o in OUTCOMES)
        out["HBP"] = rates["HBP"] * pa / max(1 - rates["HBP"], 1e-9)
    return out


def build_batter_cards(bat: pd.DataFrame, ctx: pd.DataFrame, pfl: dict, people: pd.DataFrame) -> pd.DataFrame:
    b = batting_counts(bat)
    b = b.rename(columns={"SO": "K_raw"})
    b["_k_missing"] = b["K_raw"].isna()
    b["_hbp_missing"] = b["HBP"].isna()
    b["K"] = b["K_raw"].fillna(0)
    b["HBP"] = b["HBP"].fillna(0)
    b["BB"] = b["BB"].fillna(0)
    for c in ["2B", "3B", "HR", "SB", "CS", "GIDP", "SH", "SF", "R", "RBI", "G", "IBB"]:
        b[c] = b[c].fillna(0)

    cl = _ctx_lookup(ctx)
    rows = []
    for idx, r in b.iterrows():
        c = cl.get((r.yearID, r.lgID))
        if c is None:
            continue
        # Stints without a rate-model PA (pinch running, a sacrifice bunt) still
        # count toward the season's games, runs and steals.
        row = {o: float(r[o]) for o in OUTCOMES}
        row["_k_missing"] = bool(r["_k_missing"]) or bool(getattr(c, "so_bad", False))
        row["_hbp_missing"] = bool(r["_hbp_missing"]) and c.cov_HBP < 0.95
        row = _impute_row(row, c, "r")
        pa = sum(row[o] for o in OUTCOMES)
        pf = pfl.get((r.yearID, r.teamID), {})
        neutral = {o: row[o] / (pf.get(o, 1.0) ** HOME_SHARE) for o in OUTCOMES}
        nsum = sum(neutral.values())
        neutral = {o: (neutral[o] * pa / nsum if nsum > 0 else 0.0) for o in OUTCOMES}
        rec = {
            "playerID": r.playerID, "yearID": int(r.yearID), "stint": int(r.stint), "teamID": r.teamID, "lgID": r.lgID,
            "G": float(r.G), "PA": float(r.PA), "PAr": pa, "AB": float(r.AB), "H": float(r.H), "R": float(r.R),
            "RBI": float(r.RBI), "SB": float(r.SB), "CS": float(r.CS), "CS_known": not pd.isna(bat.at[idx, "CS"]),
            "GIDP": float(r.GIDP), "SH": float(r.SH), "SF": float(r.SF), "IBB": float(r.IBB),
            "K_missing": row["_k_missing"],
        }
        for o in OUTCOMES:
            rec[f"n_{o}"] = row[o]  # actual (imputed) counts
            rec[f"x_{o}"] = neutral[o]  # park-neutral counts
            rec[f"b_{o}"] = getattr(c, f"r_{o}") * pa  # league-expected counts
        rows.append(rec)
    st = pd.DataFrame(rows)

    # Season aggregate per person.
    sum_cols = [c for c in st.columns if c.startswith(("n_", "x_", "b_"))] + [
        "G", "PA", "PAr", "AB", "H", "R", "RBI", "SB", "CS", "GIDP", "SH", "SF", "IBB"
    ]
    agg = st.groupby(["playerID", "yearID"]).agg(
        **{c: (c, "sum") for c in sum_cols},
        teams=("teamID", lambda s: "/".join(s)),
        lgs=("lgID", lambda s: "/".join(dict.fromkeys(s))),
        lgID=("lgID", "first"),
        CS_known=("CS_known", "all"),
        K_missing=("K_missing", "any"),
    ).reset_index()
    # A season needs at least one rate-model PA (AB, BB, HBP or SF) for a card.
    agg = agg[agg["PAr"] > 0].reset_index(drop=True)
    for o in OUTCOMES:
        agg[f"rate_{o}"] = agg[f"x_{o}"] / agg["PAr"]
        agg[f"base_{o}"] = agg[f"b_{o}"] / agg["PAr"]
    return agg, st[st["PAr"] > 0].reset_index(drop=True)


def speed_and_steals(cards: pd.DataFrame, ctx: pd.DataFrame) -> pd.DataFrame:
    c = cards.copy()
    cl = ctx.set_index(["year", "lg"])
    lg_cs_ratio = {}
    for (y, lg), r in cl.iterrows():
        sb = r.sb_per_pa
        cs = r.cs_per_pa
        lg_cs_ratio[(y, lg)] = cs / sb if (pd.notna(cs) and sb > 0) else np.nan
    # Era default caught-stealing per SB where CS is unrecorded.
    default_ratio = 0.55
    cs_est = []
    for r in c.itertuples(index=False):
        if r.CS_known:
            cs_est.append(r.CS)
        else:
            ratio = lg_cs_ratio.get((r.yearID, r.lgID), np.nan)
            cs_est.append(r.SB * (ratio if pd.notna(ratio) else default_ratio))
    c["CS_est"] = cs_est
    on1 = c["n_1B"] + c["n_BB"] + c["n_HBP"]
    scale = np.where(c["yearID"] < 1898, PRE_1898_SB_SCALE, 1.0)
    c["sb_att_rate"] = ((c["SB"] + c["CS_est"]) * scale / on1.clip(lower=1)).clip(upper=1.2)
    # Success rate regressed toward 0.68 with 10 attempts.
    att = c["SB"] + c["CS_est"]
    c["sb_success"] = (c["SB"] + 0.68 * 10) / (att + 10)

    # Speed score: z of steal attempt rate, triples share and runs per time on base vs league-season.
    trip = c["n_3B"] / (c["n_2B"] + c["n_3B"]).clip(lower=1)
    tob = (c["n_1B"] + c["n_2B"] + c["n_3B"] + c["n_BB"] + c["n_HBP"]).clip(lower=1)
    rpob = (c["R"] - c["n_HR"]).clip(lower=0) / tob
    comp = pd.DataFrame({"a": c["sb_att_rate"], "t": trip, "r": rpob, "y": c["yearID"], "l": c["lgID"], "pa": c["PAr"]})
    zs = []
    for col in ["a", "t", "r"]:
        q = comp[comp.pa >= 100].groupby(["y", "l"])[col].agg(["mean", "std"])
        j = comp.join(q, on=["y", "l"])
        zs.append(((j[col] - j["mean"]) / j["std"].replace(0, np.nan)).fillna(0))
    raw = 0.45 * zs[0] + 0.25 * zs[1] + 0.30 * zs[2]
    rel = c["PAr"] / (c["PAr"] + 150)  # shrink small samples toward average speed
    c["speed"] = (raw * rel).clip(-2.5, 2.5)
    return c


def build_pitcher_cards(pit: pd.DataFrame, ctx: pd.DataFrame, pfl: dict) -> pd.DataFrame:
    cl = _ctx_lookup(ctx)
    p = pit.copy()
    for col in ["SO", "BB", "HBP", "H", "HR", "IPouts", "BFP", "SH", "SF", "G", "GS", "CG", "SV", "GF", "R", "ER", "W", "L", "IBB", "WP", "BK"]:
        p[f"{col}_known"] = p[col].notna()
        p[col] = p[col].fillna(0)
    rows = []
    for r in p.itertuples(index=False):
        c = cl.get((r.yearID, r.lgID))
        if c is None or r.IPouts <= 0 and r.BFP <= 0:
            continue
        bf = r.BFP if r.BFP_known and r.BFP > 0 else r.IPouts * c.bf_per_out
        bf_r = max(bf - r.SH, 1.0)
        nonhr = max(r.H - r.HR, 0.0)
        mix = np.array([c.r_1B, c.r_2B, c.r_3B])
        mix = mix / mix.sum()
        hbp = r.HBP if r.HBP_known and c.cov_HBP >= 0.95 else c.p_HBP * bf_r
        row = {"K": r.SO, "BB": r.BB, "HBP": hbp, "1B": nonhr * mix[0], "2B": nonhr * mix[1], "3B": nonhr * mix[2], "HR": r.HR}
        row["OUT"] = max(bf_r - sum(row.values()), 0.0)
        tot = sum(row.values())
        pf = pfl.get((r.yearID, r.teamID), {})
        neutral = {o: row[o] / (pf.get(o, 1.0) ** HOME_SHARE) for o in OUTCOMES}
        ns = sum(neutral.values())
        rec = {
            "playerID": r.playerID, "yearID": int(r.yearID), "stint": int(r.stint), "teamID": r.teamID, "lgID": r.lgID,
            "G": r.G, "GS": r.GS, "CG": r.CG, "SV": r.SV, "GF": r.GF, "W": r.W, "L": r.L,
            "IPouts": r.IPouts, "BF": bf, "BFr": tot, "H": r.H, "R": r.R, "ER": r.ER, "HR": r.HR, "BB": r.BB, "SO": r.SO,
            "HBP": r.HBP, "WP": r.WP, "BK": r.BK, "pf_R": pf.get("R", 1.0),
        }
        for o in OUTCOMES:
            rec[f"n_{o}"] = row[o]
            rec[f"x_{o}"] = neutral[o] * tot / ns
            rec[f"b_{o}"] = getattr(c, f"p_{o}") * tot
        # Stamina: outs per start, removing relief outs at the league relief length.
        relief_apps = max(r.G - r.GS, 0)
        if r.GS > 0:
            so = (r.IPouts - relief_apps * c.relief_outs_per_app) / r.GS
            rec["start_outs"] = float(np.clip(so, 6, 30))
            rec["relief_outs"] = float(c.relief_outs_per_app)
        else:
            rec["start_outs"] = np.nan
            rec["relief_outs"] = float(r.IPouts / max(r.G, 1))
        rec["bf_per_out"] = bf / max(r.IPouts, 1)
        rows.append(rec)
    st = pd.DataFrame(rows)
    sum_cols = [c for c in st.columns if c.startswith(("n_", "x_", "b_"))] + [
        "G", "GS", "CG", "SV", "GF", "W", "L", "IPouts", "BF", "BFr", "H", "R", "ER", "HR", "BB", "SO", "HBP", "WP", "BK"
    ]
    st["_so_w"] = st["start_outs"].fillna(0) * st["GS"]
    st["_ro_w"] = st["relief_outs"] * (st["G"] - st["GS"]).clip(lower=0)
    st["_pfr_w"] = st["pf_R"] * st["IPouts"]
    agg = st.groupby(["playerID", "yearID"]).agg(
        **{c: (c, "sum") for c in sum_cols + ["_so_w", "_ro_w", "_pfr_w"]},
        teams=("teamID", lambda s: "/".join(s)),
        lgs=("lgID", lambda s: "/".join(dict.fromkeys(s))),
        lgID=("lgID", "first"),
    ).reset_index()
    agg["start_outs"] = np.where(agg["GS"] > 0, agg["_so_w"] / agg["GS"].clip(lower=1), np.nan)
    relief_g = (agg["G"] - agg["GS"]).clip(lower=0)
    agg["relief_outs"] = np.where(relief_g > 0, agg["_ro_w"] / relief_g.clip(lower=1), np.nan)
    agg["pf_R"] = agg["_pfr_w"] / agg["IPouts"].clip(lower=1)
    agg = agg.drop(columns=["_so_w", "_ro_w", "_pfr_w"])
    for o in OUTCOMES:
        agg[f"rate_{o}"] = agg[f"x_{o}"] / agg["BFr"].clip(lower=1)
        agg[f"base_{o}"] = agg[f"b_{o}"] / agg["BFr"].clip(lower=1)
    return agg, st
