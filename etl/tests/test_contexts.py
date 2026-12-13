"""League contexts: batter strikeouts that are filled in but not recorded (D-126)."""
import pandas as pd

from etl.prime_etl.contexts import league_contexts


def _frames(batter_so: float):
    bat = pd.DataFrame([
        {"yearID": 1937, "lgID": "NN2", "teamID": f"T{i}", "playerID": f"p{i}", "stint": 1, "G": 60,
         "AB": 900, "H": 250, "2B": 40, "3B": 10, "HR": 15, "BB": 80, "SO": batter_so, "HBP": 5,
         "SH": 10, "SF": 0, "SB": 20, "CS": 5, "GIDP": 0, "R": 140, "RBI": 130, "IBB": 0}
        for i in range(4)
    ])
    pit = pd.DataFrame([
        {"yearID": 1937, "lgID": "NN2", "teamID": f"T{i}", "G": 20, "GS": 15, "CG": 10, "SV": 1, "GF": 4, "IPouts": 1500, "BFP": None, "SO": 200,
         "BB": 80, "HBP": 5, "H": 250, "HR": 15, "BK": 0, "SH": 10, "WP": 5, "ER": 110, "R": 140}
        for i in range(4)
    ])
    teams = pd.DataFrame([
        {"yearID": 1937, "lgID": "NN2", "teamID": f"T{i}", "G": 60, "E": 90, "SB": 20, "CS": 5,
         "SH": 10, "GIDP": 0}
        for i in range(4)
    ])
    fld = pd.DataFrame([{"yearID": 1937, "lgID": "NN2", "teamID": f"T{i}", "E": 90} for i in range(4)])
    return bat, pit, teams, fld


def test_batter_so_far_below_pitchers_is_not_a_record():
    ctx = league_contexts(*_frames(batter_so=4))
    row = ctx.iloc[0]
    assert bool(row["so_bad"])
    # The league's K rate comes from the pitchers (200 K per 1,835 batters faced, 10.9%), not from 4 per ~985 PA.
    assert 0.08 < row["r_K"] < 0.14


def test_recorded_batter_so_is_kept():
    ctx = league_contexts(*_frames(batter_so=100))
    row = ctx.iloc[0]
    assert not bool(row["so_bad"])
    assert 0.08 < row["r_K"] < 0.12
