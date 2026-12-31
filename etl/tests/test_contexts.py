"""League contexts: batter strikeouts that are filled in but not recorded (D-126), and errors over the games they were made in (D-201)."""
import unittest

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


class TestContexts(unittest.TestCase):
    def test_batter_so_far_below_pitchers_is_not_a_record(self):
        ctx = league_contexts(*_frames(batter_so=4))
        row = ctx.iloc[0]
        assert bool(row["so_bad"])
        # The league's K rate comes from the pitchers (200 K per 1,835 batters faced, 10.9%), not from 4 per ~985 PA.
        assert 0.08 < row["r_K"] < 0.14

    def test_recorded_batter_so_is_kept(self):
        ctx = league_contexts(*_frames(batter_so=100))
        row = ctx.iloc[0]
        assert not bool(row["so_bad"])
        assert 0.08 < row["r_K"] < 0.12

    def test_errors_are_over_the_games_they_were_made_in(self):
        # 360 errors in 6,000 outs of games on record (226 team-games). The club rows count league games alone, 4 or 60 each: it makes no difference.
        for games in (4, 60):
            bat, pit, teams, fld = _frames(batter_so=100)
            row = league_contexts(bat, pit, teams.assign(G=games), fld).iloc[0]
            assert abs(row["e_per_g"] - 360 / (6000 / 26.6)) < 1e-9
        # A big-league club's row has its games.
        big = [f.assign(lgID="NL") for f in _frames(batter_so=100)]
        assert abs(league_contexts(*big).iloc[0]["e_per_g"] - 1.5) < 1e-9

    def test_a_season_nobody_kept_errors_for_gets_the_ones_either_side(self):
        seasons = []
        for year, errors, putouts in ((1924, 90, 1500), (1925, 0, 5), (1926, 60, 1500)):
            bat, pit, teams, fld = _frames(batter_so=100)
            seasons.append([bat.assign(yearID=year), pit.assign(yearID=year), teams.assign(yearID=year, E=errors), fld.assign(yearID=year, E=errors, PO=putouts)])
        ctx = league_contexts(*[pd.concat(x, ignore_index=True) for x in zip(*seasons)]).set_index("year")
        assert ctx.e_per_g[1925] == (ctx.e_per_g[1924] + ctx.e_per_g[1926]) / 2 > 0
        assert ctx.roe_per_bipout[1925] == (ctx.roe_per_bipout[1924] + ctx.roe_per_bipout[1926]) / 2 > 0


if __name__ == "__main__":
    unittest.main()
