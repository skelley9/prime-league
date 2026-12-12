"""Park catalog and borrowed-factor matching rules (D-093), on synthetic tables."""
import unittest

import pandas as pd

from etl.prime_etl import parks

RETRO = pd.DataFrame([
    # site, name, city, first, last
    ("DET06", "Hamtramck Stadium", "Detroit", "19300827", "19370816"),
    ("DET07", "Mack Park", "Detroit", "19210507", "19280729"),
    ("SFO03", "Oracle Park", "San Francisco", "20000411", "20260927"),
    ("PIT06", "Forbes Field", "Pittsburgh", "19090630", "19700628"),
    ("BAL07", "Oriole Park III", "Baltimore", "18910415", "18991015"),
    ("KAN02", "Association Park", "Kansas City", "19200801", "19210725"),
    ("COL04", "Neil Park II", "Columbus", "19330501", "19350901"),
    ("NSH01", "Tom Wilson Park", "Nashville", "19300501", "19340901"),
], columns=["site", "name", "city", "first_g", "last_g"]).assign(state="")

LAHMAN = pd.DataFrame([
    # Lahman numbers the Detroit grounds differently from Retrosheet.
    ("DET06", "Mack Park", None, "Detroit", "MI", "US"),
    ("SFO03", "AT&T Park", "Pacific Bell Park", "San Francisco", "CA", "US"),
    ("BAL07", "Oriole Park III", "Union Park", "Baltimore", "MD", "US"),
], columns=["parkkey", "parkname", "parkalias", "city", "state", "country"])


def pf_rows(*rows):
    cols = {f"pf_{o}": 1.0 for o in parks.PF_OUTCOMES}
    return pd.DataFrame([{**cols, "park": p, "year": y, "pf_R": r, "pf_HR": hr} for p, y, r, hr in rows])


def team(year, code, name, park):
    return {"yearID": year, "teamIDretro": code, "name": name, "park": park, "lgID": "NNL"}


class CatalogTest(unittest.TestCase):
    def test_retrosheet_owns_codes_and_renames_become_aliases(self):
        c = parks.catalog(RETRO, LAHMAN, mlb_codes={"SFO03", "PIT06"}).set_index("parkkey")
        self.assertEqual(c.loc["DET06", "parkname"], "Hamtramck Stadium")
        self.assertTrue(pd.isna(c.loc["DET06", "parkalias"]))  # Lahman's "Mack Park" is DET07, not an alias
        self.assertIn("Oracle Park", c.loc["SFO03", "parkalias"])
        self.assertFalse(c.index.duplicated().any())


class BorrowTest(unittest.TestCase):
    def setUp(self):
        self.pf = pf_rows(("BAL07", 1895, 1.05, 0.5), ("PIT06", 1930, 1.03, 0.85), ("KAN02", 1921, 1.04, 1.2),
                          ("COL04", 1935, 0.97, 1.0), ("DET07", 1925, 1.02, 0.9))

    def run_fb(self, teams, home=None):
        return parks.fallback_team_factors(pd.DataFrame(teams), set(), self.pf, RETRO, LAHMAN, home)

    def test_alias_in_another_city_is_refused(self):
        self.assertEqual(len(self.run_fb([team(1898, "CHU", "Chicago Unions", "Union Park")])), 0)

    def test_suburb_counts_as_its_city(self):
        fb = self.run_fb([team(1929, "HOM", "Homestead Grays", "Forbes Field")])
        self.assertEqual(fb["park"].tolist(), ["PIT06"])
        self.assertAlmostEqual(fb["pf_R"].iloc[0], 1 + 0.03 * 0.85, places=6)

    def test_roman_numeral_and_gap_cap(self):
        fb = self.run_fb([team(1922, "KCM", "Kansas City Monarchs", "Association Park II"),
                          team(1940, "KCM", "Kansas City Monarchs", "Association Park II")])
        self.assertEqual(fb["year"].tolist(), [1922])  # 1940 is 19 years from the nearest factor: neutral

    def test_moved_franchise_does_not_borrow_new_city(self):
        home = pd.DataFrame([{"year": 1935, "team_retro": "NEG", "park": "COL04", "n": 20, "share": 1.0}])
        fb = self.run_fb([team(1934, "NEG", "Nashville Elite Giants", "Elite Giants Park")], home)
        self.assertEqual(len(fb), 0)

    def test_retrosheet_code_meaning_wins(self):
        fb = self.run_fb([team(1926, "DS", "Detroit Stars", "Mack Park")])
        self.assertEqual(fb["park"].tolist(), ["DET07"])


if __name__ == "__main__":
    unittest.main()
