import unittest

from etl.prime_etl.splits import _classify, _hr_field


class ClassifyTest(unittest.TestCase):
    def test_results(self):
        cases = {
            "S7": "1B", "S/G": "1B", "D8/L": "2B", "DGR/9": "2B", "T9/F": "3B",
            "HR/F7D": "HR", "H/9": "HR", "HR": "HR", "HR8/IPHR": "HR", "HP": "HBP",
            "W": "BB", "IW": "BB", "I": "BB", "W+WP.1-2": "BB", "K": "K", "K+SB2": "K",
            "63": "OUT", "8/F": "OUT", "FC5/G.1X2": "OUT", "E6/G": "OUT",
        }
        for ev, want in cases.items():
            self.assertEqual(_classify(ev), want, ev)

    def test_not_plate_appearances(self):
        for ev in ("NP", "SB2", "CS2(26)", "WP.1-2", "PB.2-3", "BK.1-2", "DI.1-2", "PO1(13)", "FLE7", "OA.1-2", "C/E2"):
            self.assertIsNone(_classify(ev), ev)

    def test_home_run_fields(self):
        self.assertEqual(_hr_field("HR/F7D"), (1.0, 0.0, 0.0))
        self.assertEqual(_hr_field("HR/F89XD+"), (0.0, 0.5, 0.5))
        self.assertEqual(_hr_field("HR/L78XD"), (0.5, 0.5, 0.0))
        self.assertEqual(_hr_field("HR8/IPHR"), (0.0, 1.0, 0.0))
        self.assertEqual(_hr_field("HR/9.1-H"), (0.0, 0.0, 1.0))
        self.assertIsNone(_hr_field("HR"))
        self.assertIsNone(_hr_field("HR/IPHR"))


if __name__ == "__main__":
    unittest.main()
