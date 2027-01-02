"""Loaders for raw source files into tidy pandas frames."""
from __future__ import annotations

import io
import zipfile

import numpy as np
import pandas as pd

from .sources import CHADWICK_SHARDS, raw_path

BAT_COUNT_COLS = ["G", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "CS", "BB", "SO", "IBB", "HBP", "SH", "SF", "GIDP"]
PIT_COUNT_COLS = [
    "W", "L", "G", "GS", "CG", "SHO", "SV", "IPouts", "H", "ER", "HR", "BB", "SO",
    "IBB", "WP", "HBP", "BK", "BFP", "GF", "R", "SH", "SF", "GIDP",
]


def _csv(name: str, **kw) -> pd.DataFrame:
    # Only an empty field is missing. Lahman's league code for the National
    # Association (1871-75) is the literal "NA", which pandas would otherwise
    # read as a null and silently drop five seasons.
    return pd.read_csv(
        raw_path("lahman", name), encoding="utf-8-sig", low_memory=False,
        keep_default_na=False, na_values=[""], **kw,
    )


def people() -> pd.DataFrame:
    df = _csv("People.csv")
    return df


def batting() -> pd.DataFrame:
    df = _csv("Batting.csv")
    # Record which counting fields were actually reported before filling with 0.
    for c in BAT_COUNT_COLS:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


def pitching() -> pd.DataFrame:
    df = _csv("Pitching.csv")
    for c in PIT_COUNT_COLS:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


def home_games() -> pd.DataFrame:
    return _csv("HomeGames.csv")


def fielding() -> pd.DataFrame:
    return _csv("Fielding.csv")


def appearances() -> pd.DataFrame:
    return _csv("Appearances.csv")


def teams() -> pd.DataFrame:
    return _csv("Teams.csv")


def franchises() -> pd.DataFrame:
    return _csv("TeamsFranchises.csv")


def parks() -> pd.DataFrame:
    return _csv("Parks.csv")


def chadwick() -> pd.DataFrame:
    cols = [
        "key_person", "key_uuid", "key_mlbam", "key_retro", "key_bbref", "key_fangraphs",
        "key_wikidata", "name_last", "name_first",
    ]
    frames = []
    for shard in CHADWICK_SHARDS:
        df = pd.read_csv(raw_path("chadwick", shard), usecols=cols, dtype=str, low_memory=False)
        frames.append(df[df["key_bbref"].notna() | df["key_retro"].notna()])
    return pd.concat(frames, ignore_index=True)


# Retrosheet game log field layout (1-based field numbers from glfields.txt).
GL_TEAM_OFF = ["AB", "H", "2B", "3B", "HR", "RBI", "SH", "SF", "HBP", "BB", "IBB", "SO", "SB", "CS", "GIDP", "CI", "LOB"]
GL_TEAM_PIT = ["pitchers", "ind_ER", "team_ER", "WP", "BK"]
GL_TEAM_DEF = ["PO", "A", "E", "PB", "DP", "TP"]


def _gamelog_columns() -> list[str]:
    cols = [
        "date", "game_num", "dow", "vis", "vis_lg", "vis_gnum", "home", "home_lg", "home_gnum",
        "vis_score", "home_score", "length_outs", "daynight", "completion", "forfeit", "protest",
        "park", "attendance", "minutes", "vis_line", "home_line",
    ]
    for side in ("v", "h"):
        cols += [f"{side}_{c}" for c in GL_TEAM_OFF + GL_TEAM_PIT + GL_TEAM_DEF]
    for ump in ("hp", "1b", "2b", "3b", "lf", "rf"):
        cols += [f"ump_{ump}_id", f"ump_{ump}_name"]
    cols += ["v_mgr_id", "v_mgr_name", "h_mgr_id", "h_mgr_name"]
    cols += ["wp_id", "wp_name", "lp_id", "lp_name", "sv_id", "sv_name", "gwrbi_id", "gwrbi_name"]
    cols += ["v_sp_id", "v_sp_name", "h_sp_id", "h_sp_name"]
    for side in ("v", "h"):
        for i in range(1, 10):
            cols += [f"{side}_l{i}_id", f"{side}_l{i}_name", f"{side}_l{i}_pos"]
    cols += ["additional", "acquisition"]
    assert len(cols) == 161, len(cols)
    return cols


GAMELOG_COLUMNS = _gamelog_columns()


def gamelogs(years: list[int] | None = None) -> pd.DataFrame:
    """Regular-season game logs; one row per game."""
    zpath = raw_path("retrosheet", "gl1871_2025.zip")
    frames = []
    with zipfile.ZipFile(zpath) as z:
        for info in z.infolist():
            name = info.filename.lower()
            if not (name.startswith("gl") and name[2:6].isdigit()):
                continue
            year = int(name[2:6])
            if years is not None and year not in years:
                continue
            with z.open(info) as fh:
                df = pd.read_csv(
                    io.TextIOWrapper(fh, encoding="latin-1"),
                    header=None,
                    names=GAMELOG_COLUMNS,
                    dtype=str,
                    keep_default_na=False,
                )
            df["year"] = year
            frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    num = ["vis_score", "home_score", "length_outs", "game_num"]
    for side in ("v", "h"):
        num += [f"{side}_{c}" for c in GL_TEAM_OFF + GL_TEAM_PIT + GL_TEAM_DEF]
    for c in num:
        df[c] = pd.to_numeric(df[c], errors="coerce")
        # Retrosheet encodes "not recorded" as -1.
        if c not in ("game_num",):
            df.loc[df[c] < 0, c] = np.nan
    return df


# Retrosheet's Negro Leagues team box totals, mapped onto game-log column names.
NEL_TEAM_COLS = {"b_ab": "AB", "b_h": "H", "b_d": "2B", "b_t": "3B", "b_hr": "HR", "b_sf": "SF", "b_hbp": "HBP", "b_w": "BB", "b_k": "SO", "b_sh": "SH"}


def nel_games(gametypes: tuple[str, ...] = ("regular",)) -> pd.DataFrame:
    """Negro Leagues games in game-log shape (year, park, vis, home, scores, v_/h_ box totals).

    Only league games by default: exhibitions were often against semi-pro clubs at
    barnstorming stops. Where Retrosheet gives a value and lower/upper bounds, the
    value line is used; a stat Retrosheet could not determine stays missing.
    """
    with zipfile.ZipFile(raw_path("retrosheet", "negroleagues.zip")) as z:
        gi = pd.read_csv(z.open("gameinfo.csv"), low_memory=False, dtype={"site": str})
        ts = pd.read_csv(z.open("teamstats.csv"), low_memory=False, usecols=["gid", "team", "stattype", "vishome", *NEL_TEAM_COLS])
    gi = gi[gi["gametype"].isin(gametypes) & gi["site"].notna()]
    ts = ts[ts["stattype"] == "value"].drop_duplicates(["gid", "vishome"])
    out = pd.DataFrame({
        "gid": gi["gid"], "year": gi["season"].astype(int), "park": gi["site"], "vis": gi["visteam"], "home": gi["hometeam"],
        "vis_lg": "NEL", "home_lg": "NEL",
        "vis_score": pd.to_numeric(gi["vruns"], errors="coerce"), "home_score": pd.to_numeric(gi["hruns"], errors="coerce"),
    })
    for side, flag in (("v", "v"), ("h", "h")):
        part = ts[ts["vishome"] == flag].set_index("gid")[list(NEL_TEAM_COLS)].rename(columns={k: f"{side}_{v}" for k, v in NEL_TEAM_COLS.items()})
        out = out.join(part, on="gid")
    for c in [c for c in out.columns if c[:2] in ("v_", "h_")] + ["vis_score", "home_score"]:
        out[c] = pd.to_numeric(out[c], errors="coerce")
        out.loc[out[c] < 0, c] = np.nan
    return out.reset_index(drop=True)


def nel_lineups() -> pd.DataFrame:
    """The Negro Leagues' league games as their managers filled out the card: year, team, manager, l1 to l9 and the pitcher (player codes)."""
    spots = [f"start_l{i}" for i in range(1, 10)]
    with zipfile.ZipFile(raw_path("retrosheet", "negroleagues.zip")) as z:
        ts = pd.read_csv(z.open("teamstats.csv"), low_memory=False, dtype=str, usecols=["gid", "team", "stattype", "vishome", "date", "gametype", "mgr", "start_f1", *spots])
        who = pd.read_csv(z.open("allplayers.csv"), dtype=str, usecols=["id", "first", "last"]).drop_duplicates("id").set_index("id")
    ts = ts[(ts["stattype"] == "value") & (ts["gametype"] == "regular")].drop_duplicates(["gid", "vishome"])
    out = ts[["team", "start_f1", *spots]].rename(columns={"start_f1": "pitcher", **{f"start_l{i}": f"l{i}" for i in range(1, 10)}})
    out["year"] = ts["date"].str[:4].astype(int)
    out["manager"] = ts["mgr"].map((who["first"].fillna("") + " " + who["last"].fillna("")).str.strip())
    return out.reset_index(drop=True)


def retro_ballparks() -> pd.DataFrame:
    """Retrosheet's ballpark list: site code, name, city, state, first and last game."""
    with zipfile.ZipFile(raw_path("retrosheet", "biodata.zip")) as z:
        return pd.read_csv(z.open("ballparks0.csv"), encoding="latin-1", dtype=str)
