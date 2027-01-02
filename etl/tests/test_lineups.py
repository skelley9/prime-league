"""Where men batted and who managed, from a handful of made-up games (D-208)."""
import unittest

import pandas as pd

from etl.prime_etl import lineups

MEN = [f"man{i}" for i in range(1, 10)]


def _gl(games):
    """games: (visitors' nine, home nine, visitors' manager, home manager), all in 1927 between AAA and BBB. The last man pitches."""
    rows = []
    for v, h, vm, hm in games:
        r = {"year": 1927, "vis": "AAA", "home": "BBB", "v_mgr_name": vm, "h_mgr_name": hm}
        r |= {f"v_l{i}_id": p for i, p in enumerate(v, 1)} | {f"h_l{i}_id": p for i, p in enumerate(h, 1)}
        r |= {f"{x}_l{i}_pos": "1" if i == 9 else "2" for x in "vh" for i in range(1, 10)}
        rows.append(r)
    return pd.DataFrame(rows)


NONE = pd.DataFrame({"year": pd.Series(dtype=int), "team": pd.Series(dtype=str), "manager": pd.Series(dtype=str), "pitcher": pd.Series(dtype=str), **{f"l{i}": pd.Series(dtype=str) for i in range(1, 10)}})
PEOPLE = pd.DataFrame({"playerID": [f"p{i}" for i in range(1, 10)] + ["q1"], "retroID": MEN + ["swing"]})


class LineupsTest(unittest.TestCase):
    def test_a_man_bats_where_he_usually_batted(self):
        home = [f"x{i}" for i in range(9)]
        # "swing" led off five times and batted eighth four times, as often as nobody else: a leadoff man, not a cleanup hitter.
        games = [(["swing"] + MEN[1:], home, "Ann", "Bo")] * 5 + [(MEN[:7] + ["swing"] + MEN[8:], home, "Ann", "Bo")] * 4
        s = lineups.usual_spots(lineups.starters(_gl(games), NONE), PEOPLE).set_index("playerID")
        self.assertEqual((s.loc["q1", "spot"], s.loc["q1", "starts"]), (1.0, 9))
        self.assertEqual((s.loc["p3", "spot"], s.loc["p1", "starts"]), (3.0, 4))
        self.assertNotIn("x0", s.index)  # nobody we know

    def test_two_men_who_both_hit_second_dont_both_get_it(self):
        # "swing" hit second six times and seventh seven times; man2 hit eighth six times and second seven times.
        a = [MEN[0], "swing", *MEN[2:7], "man2", MEN[8]]
        b = [MEN[0], "man2", *MEN[2:6], "swing", "man8", MEN[8]]
        home = [f"x{i}" for i in range(9)]
        st = lineups.starters(_gl([(a, home, "Ann", "Bo")] * 6 + [(b, home, "Ann", "Bo")] * 7), NONE)
        o = lineups.club_orders(st[st["team"] == "AAA"]).set_index("retroID")["spot"]
        self.assertEqual(sorted(o), list(range(1, 9)))
        self.assertEqual((o["man1"], o["man2"], o["swing"]), (1, 2, 7))
        # The other way round, and the order turns with it.
        st = lineups.starters(_gl([(a, home, "Ann", "Bo")] * 9 + [(b, home, "Ann", "Bo")] * 4), NONE)
        o = lineups.club_orders(st[st["team"] == "AAA"]).set_index("retroID")["spot"]
        self.assertEqual((o["man1"], o["swing"], o["man2"]), (1, 2, 8))

    def test_fill_ins_keep_their_own_spot_and_holes_are_left_out(self):
        a, b = list(MEN), list(MEN)
        b[3], b[4] = "swing", "man4"
        hole = list(MEN)
        hole[8] = ""
        home = [f"x{i}" for i in range(9)]
        s = lineups.usual_spots(lineups.starters(_gl([(a, home, "Ann", "Bo")] * 5 + [(b, home, "Ann", "Bo")] * 2 + [(hole, hole, "Ann", "Bo")]), NONE), PEOPLE).set_index("playerID")
        self.assertEqual((s.loc["p4", "spot"], s.loc["p5", "spot"], s.loc["q1", "spot"]), (4.0, 5.0, 4.0))
        self.assertEqual((s.loc["p4", "starts"], s.loc["p1", "starts"]), (7, 7))  # the game with a hole doesn't count
        self.assertEqual(s.loc["p9", "spot"], 9.0)  # the pitcher bats ninth and takes nobody's place

    def test_a_club_with_a_dh_shares_out_nine(self):
        g = _gl([(MEN, [f"x{i}" for i in range(9)], "Ann", "Bo")] * 3)
        g["v_l9_pos"] = "10"
        o = lineups.club_orders(lineups.starters(g, NONE)).set_index(["team", "retroID"])["spot"]
        self.assertEqual((len(o["AAA"]), len(o["BBB"])), (9, 8))

    def test_the_negro_leagues_games_count_too(self):
        nel = pd.DataFrame([{"year": 1942, "team": "KCM", "manager": "Frank Duncan", "pitcher": "man9", **{f"l{i}": m for i, m in enumerate(MEN, 1)}}])
        none = _gl([]).reindex(columns=["year", "vis", "home"] + [f"{x}_l{i}_{k}" for x in "vh" for i in range(1, 10) for k in ("id", "pos")])
        s = lineups.usual_spots(lineups.starters(none, nel), PEOPLE)
        self.assertEqual(list(s.itertuples(index=False, name=None))[0], ("p1", 1942, 1, 1.0))

    def test_the_manager_is_the_man_who_ran_most_games(self):
        g = _gl([(MEN, MEN, "Ann", "Bo")] * 3 + [(MEN, MEN, "Cy", "Bo")] * 4 + [(MEN, MEN, "", "(none)")])
        m = lineups.managers(g, NONE).set_index("team_retro")
        self.assertTrue(m.loc["AAA", "manager"] == "Cy" and m.loc["AAA", "games"] == 4 and m.loc["BBB", "manager"] == "Bo")
