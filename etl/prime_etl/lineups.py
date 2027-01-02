"""Where each man batted, and who ran each club (D-208).

Retrosheet's game logs list the nine who started every big-league game since 1898
(and in 1871, 1872 and 1874) in batting order, and its Negro Leagues file does the
same for more than half of those games. Both name the managers. Nothing new is
downloaded: the park factors come from the same two files.

A club's most-used bats share out its order between them, the way that fits the most
of their starts. Going man by man isn't enough: Ken Griffey and Dave Concepcion both
batted second most often for the 1975 Reds, and only one of them can. Everybody else
has the spot where he usually batted: the middle of his busiest stretch of the order
(his most common spot and the two beside it). The average of a whole season would put
a man who led off until July and batted eighth after that at cleanup.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

SPOTS = list(range(1, 10))


def starters(gl: pd.DataFrame, nel: pd.DataFrame) -> pd.DataFrame:
    """One row per man in a starting nine: retroID, yearID, team, spot, and `arm` when he pitched. A game with a hole in its nine is left out."""
    parts = []
    for df, team, cols, arm in (
        (gl, "vis", [f"v_l{i}_id" for i in SPOTS], lambda d, i: d[f"v_l{i}_pos"].eq("1")),
        (gl, "home", [f"h_l{i}_id" for i in SPOTS], lambda d, i: d[f"h_l{i}_pos"].eq("1")),
        (nel, "team", [f"l{i}" for i in SPOTS], lambda d, i: d[f"l{i}"].eq(d["pitcher"])),
    ):
        nine = df[cols].fillna("")
        full = df[nine.ne("").all(axis=1)]
        for i, c in zip(SPOTS, cols):
            parts.append(pd.DataFrame({"retroID": full[c], "yearID": full["year"].astype(int), "team": full[team], "spot": i, "arm": arm(full, i)}))
    return pd.concat(parts, ignore_index=True)


def _share_out(w: np.ndarray) -> np.ndarray:
    """w[club, man, spot] is how well a man fits a spot: each man's spot (from 0) in the order that fits best in all, club by club."""
    clubs, n, _ = w.shape
    best, last = np.full((1 << n, clubs), -1.0), np.zeros((1 << n, clubs), dtype=np.int64)
    best[0] = 0
    for men in range(1, 1 << n):  # these men fill the first spots between them
        i = bin(men).count("1") - 1
        for j in range(n):  # and this one bats last of them
            if men >> j & 1:
                v = best[men ^ (1 << j)] + w[:, j, i]
                up = v > best[men]
                best[men][up], last[men][up] = v[up], j
    out, men, at = np.zeros((clubs, n), dtype=int), np.full(clubs, (1 << n) - 1), np.arange(clubs)
    for i in range(n - 1, -1, -1):
        j = last[men, at]
        out[at, j] = i
        men = men ^ (1 << j)
    return out


def club_orders(starts: pd.DataFrame) -> pd.DataFrame:
    """retroID, yearID, team, n, spot: each club's eight or nine most-used bats, sharing out the order."""
    by = ["team", "yearID", "retroID"]
    n = starts.groupby([*by, "spot"]).size().unstack(fill_value=0).reindex(columns=SPOTS, fill_value=0)
    d = pd.DataFrame({"n": n.sum(axis=1), "arm": starts.groupby(by)["arm"].mean().reindex(n.index)})
    # Pitchers bat ninth and aren't shared out. A club with a DH has nine bats, any other eight.
    bats = starts[~starts["arm"]].groupby(["team", "yearID"]).size() / starts[starts["spot"] == 1].groupby(["team", "yearID"]).size()
    d = d[d["arm"] < 0.5].reset_index().sort_values(["team", "yearID", "n", "retroID"], ascending=[True, True, False, True])
    d["size"] = pd.MultiIndex.from_frame(d[["team", "yearID"]]).map(bats.round().clip(1, 9)).astype(int)
    d = d[d.groupby(["team", "yearID"]).cumcount() < d["size"]].reset_index(drop=True)
    d["men"] = d.groupby(["team", "yearID"])["retroID"].transform("size")
    out = []
    for men, g in d.groupby("men"):
        c = n.loc[pd.MultiIndex.from_frame(g[by])].to_numpy(dtype=float)
        pad = np.pad(c, ((0, 0), (1, 1)))
        fit = (c + 0.5 * (pad[:, :-2] + pad[:, 2:]))[:, :men].reshape(-1, men, men)
        out.append(g.assign(spot=_share_out(fit).reshape(-1) + 1))
    return pd.concat(out)[["retroID", "yearID", "team", "n", "spot"]]


def usual_spots(starts: pd.DataFrame, people: pd.DataFrame) -> pd.DataFrame:
    """playerID, yearID, starts, spot: a whole number for a man in his club's order, one decimal for anybody else."""
    n = starts.groupby(["retroID", "yearID", "spot"]).size().unstack(fill_value=0).reindex(columns=SPOTS, fill_value=0)
    c = n.to_numpy(dtype=float)
    pad = np.pad(c, ((0, 0), (1, 1)))
    mid = np.argmax(c + 0.5 * (pad[:, :-2] + pad[:, 2:]), axis=1)[:, None]
    near = c * (np.abs(np.arange(9)[None, :] - mid) <= 1)
    spot = (near * np.arange(1, 10)).sum(axis=1) / near.sum(axis=1)
    out = pd.DataFrame({"starts": c.sum(axis=1).astype(int), "spot": spot.round(1)}, index=n.index)
    # With two clubs in a season, the one he started more for.
    shared = club_orders(starts).sort_values(["n", "team"], ascending=[False, True]).drop_duplicates(["retroID", "yearID"]).set_index(["retroID", "yearID"])["spot"]
    out.loc[shared.index, "spot"] = shared.astype(float)
    out = out.reset_index()
    ids = people.loc[people["retroID"].notna()].drop_duplicates("retroID").set_index("retroID")["playerID"]
    out["playerID"] = out["retroID"].map(ids)
    return out.dropna(subset=["playerID"]).drop_duplicates(["playerID", "yearID"])[["playerID", "yearID", "starts", "spot"]].sort_values(["playerID", "yearID"])


def managers(gl: pd.DataFrame, nel: pd.DataFrame) -> pd.DataFrame:
    """year, team_retro, manager, games: the man who ran each club for most of its games."""
    parts = [gl[["year", t, f"{s}_mgr_name"]].set_axis(["year", "team_retro", "manager"], axis=1) for t, s in (("vis", "v"), ("home", "h"))]
    parts.append(nel[["year", "team", "manager"]].set_axis(["year", "team_retro", "manager"], axis=1))
    d = pd.concat(parts, ignore_index=True)
    d = d[d["manager"].fillna("").str.strip().ne("") & ~d["manager"].fillna("").str.startswith("(")]
    n = d.groupby(["year", "team_retro", "manager"]).size().rename("games").reset_index()
    return n.sort_values(["year", "team_retro", "games", "manager"], ascending=[True, True, False, True]).drop_duplicates(["year", "team_retro"]).reset_index(drop=True)
