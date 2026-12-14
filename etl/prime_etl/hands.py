"""Batting and throwing hands for players whose hands were never recorded (D-136).

Lahman leaves `bats` blank for 2,847 people and `throws` for 2,140, nearly all
before 1950 or in the Negro Leagues. Retrosheet's biofile knows about 20 of
them, too few to justify an unpinned download (biodata.zip is rewritten on
every bio edit), so the rest are estimated:

  throws  from the share of left-handed throwers among recorded players of the
          same fielding group (P, C, 1B, middle infield and third, outfield) who
          debuted in the same decade (falling back to the group across all
          decades when a decade has fewer than 50 recorded players). Catchers
          and infielders other than first base threw right almost always, so
          they come out right-handed in practice.
  bats    from the recorded mix of L, R and switch among players with the same
          throwing hand and debut decade.

Each player gets a fixed draw from a hash of his playerID, so the estimate is
reproducible and the pool's shares match the recorded players'. The
`hand_est` column says which hands were estimated ("b", "t" or "bt"); cards
show those with "~".
"""
from __future__ import annotations

import hashlib

import numpy as np
import pandas as pd

GROUPS = {"P": "P", "C": "C", "1B": "1B", "2B": "IF", "SS": "IF", "3B": "IF", "OF": "OF", "LF": "OF", "CF": "OF", "RF": "OF"}
MIN_N = 50


def _u(pid: str, salt: str) -> float:
    h = hashlib.sha256(f"{salt}|{pid}".encode()).digest()
    return int.from_bytes(h[:8], "big") / 2**64


def primary_group(fld: pd.DataFrame) -> pd.Series:
    """Each person's fielding group by career games."""
    f = fld[["playerID", "POS", "G"]].copy()
    f["grp"] = f["POS"].map(GROUPS)
    f = f.dropna(subset=["grp"])
    g = f.groupby(["playerID", "grp"])["G"].sum().reset_index().sort_values(["playerID", "G"], ascending=[True, False])
    return g.drop_duplicates("playerID").set_index("playerID")["grp"]


def fill_hands(ppl: pd.DataFrame, fld: pd.DataFrame) -> pd.DataFrame:
    p = ppl.copy()
    p["grp"] = p["playerID"].map(primary_group(fld)).fillna("OF")
    p["dec"] = (pd.to_numeric(p["debut"].astype(str).str[:4], errors="coerce") // 10 * 10).fillna(1900).astype(int)
    known_t = p[p["throws"].isin(["L", "R"])]
    est = pd.Series("", index=p.index)

    # Throws.
    by = known_t.groupby(["grp", "dec"])["throws"].agg(n="size", l=lambda s: (s == "L").mean())
    by_g = known_t.groupby("grp")["throws"].agg(lambda s: (s == "L").mean())
    miss = ~p["throws"].isin(["L", "R"])
    for i in p.index[miss]:
        r = p.loc[i]
        k = (r.grp, r.dec)
        pl = by.loc[k, "l"] if k in by.index and by.loc[k, "n"] >= MIN_N else by_g.get(r.grp, 0.15)
        p.at[i, "throws"] = "L" if _u(r.playerID, "throws") < pl else "R"
        est.at[i] += "t"

    # Bats, given the (recorded or estimated) throwing hand.
    known_b = p[p["bats"].isin(["L", "R", "B"]) & ~miss]
    mix = known_b.groupby(["throws", "dec"])["bats"].value_counts(normalize=True).unstack(fill_value=0.0)
    cnt = known_b.groupby(["throws", "dec"]).size()
    mix_t = known_b.groupby("throws")["bats"].value_counts(normalize=True).unstack(fill_value=0.0)
    for c in ("L", "R", "B"):
        for m in (mix, mix_t):
            if c not in m.columns:
                m[c] = 0.0
    missb = ~p["bats"].isin(["L", "R", "B"])
    for i in p.index[missb]:
        r = p.loc[i]
        k = (r.throws, r.dec)
        row = mix.loc[k] if k in mix.index and cnt.get(k, 0) >= MIN_N else mix_t.loc[r.throws]
        u = _u(r.playerID, "bats")
        cum = np.cumsum([row["L"], row["B"], row["R"]])
        p.at[i, "bats"] = "L" if u < cum[0] else "B" if u < cum[1] else "R"
        est.at[i] = "b" + est.at[i]
    p["hand_est"] = est
    return p.drop(columns=["grp", "dec"])
