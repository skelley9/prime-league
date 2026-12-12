"""Unit tests for the U.S. places build helpers (D-099)."""
import unittest

from etl.prime_etl.places import Grid, clean_name, km, rel_humidity, west


class PlacesHelpers(unittest.TestCase):
    def test_clean_name(self):
        self.assertEqual(clean_name("Abbeville city"), "Abbeville")
        self.assertEqual(clean_name("Abanda CDP"), "Abanda")
        self.assertEqual(clean_name("Boise City city"), "Boise City")
        self.assertEqual(clean_name("Nashville-Davidson metropolitan government (balance)"), "Nashville-Davidson")
        self.assertEqual(clean_name("Brookline town"), "Brookline")

    def test_humidity(self):
        self.assertAlmostEqual(rel_humidity(70, 70), 100, places=3)
        self.assertTrue(40 < rel_humidity(80, 55) < 45)

    def test_aleutians_and_distance(self):
        self.assertEqual(west(172.9), 172.9 - 360)
        self.assertEqual(west(-120), -120)
        self.assertTrue(1100 < km(41.88, -87.63, 40.71, -74.01) < 1160)  # Chicago to New York

    def test_grid_nearest(self):
        pts = [(40.0, -100.0), (41.0, -100.0), (45.0, -90.0), (52.0, west(178.0))]
        g = Grid(pts, 0.5)
        self.assertEqual(g.nearest(40.2, -100.1, 1)[0][1], 0)
        self.assertEqual([i for _, i in g.nearest(40.6, -100.0, 2)], [1, 0])
        self.assertEqual(g.nearest(52.1, west(179.0), 1)[0][1], 3)


if __name__ == "__main__":
    unittest.main()
