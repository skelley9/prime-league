"""Synthetic checks for true-talent cards (run: python3 -m unittest discover etl/tests)."""
import unittest

import numpy as np
import pandas as pd

from etl.prime_etl import regularize
from etl.prime_etl.contexts import OUTCOMES

BASE = {"K": 0.18, "BB": 0.08, "HBP": 0.01, "1B": 0.15, "2B": 0.045, "3B": 0.005, "HR": 0.03}


def synth_league(n_players=600, years=(2001, 2002, 2003), true_sd=0.25, seed=1):
    rng = np.random.default_rng(seed)
    talent = {o: rng.normal(0, true_sd, n_players) for o in BASE}
    rows = []
    for y in years:
        for i in range(n_players):
            pa = int(rng.integers(120, 700))
            rates = {o: max(BASE[o] * (1 + talent[o][i]), 1e-4) for o in BASE}
            rates["OUT"] = 1 - sum(rates.values())
            counts = rng.multinomial(pa, [rates[o] for o in OUTCOMES])
            r = {"playerID": f"p{i}", "yearID": y, "lgID": "AL", "PAr": pa, "K_missing": False}
            for o, c in zip(OUTCOMES, counts):
                r[f"rate_{o}"] = c / pa
                r[f"base_{o}"] = BASE.get(o, 1 - sum(BASE.values()))
            rows.append(r)
    return pd.DataFrame(rows), talent


class TalentSpread(unittest.TestCase):
    def test_recovers_true_variance(self):
        df, _ = synth_league(true_sd=0.25)
        sp = regularize.talent_spread(df, "PAr", "K_missing")
        for o in ["K", "BB", "HR", "1B"]:
            v = float(sp[sp.outcome == o].v.iloc[0])
            self.assertAlmostEqual(v ** 0.5, 0.25, delta=0.05, msg=o)

    def test_shrinkage_beats_raw(self):
        df, talent = synth_league(true_sd=0.25, seed=3)
        sp = regularize.talent_spread(df, "PAr", "K_missing")
        scale = pd.DataFrame({"lgID": ["AL"], "dec": [2000], "scale": [1.0]})
        cards = regularize.true_talent_cards(df, "PAr", sp, scale, "K_missing")
        idx = cards.playerID.str[1:].astype(int)
        for o in ["HR", "1B", "BB"]:
            truth = talent[o][idx]
            raw = cards[f"rate_{o}"] / BASE[o] - 1
            reg = cards[f"card_{o}"] / BASE[o] - 1
            self.assertLess(float(np.mean((reg - truth) ** 2)), float(np.mean((raw - truth) ** 2)), o)

    def test_cards_are_distributions(self):
        df, _ = synth_league(n_players=100)
        sp = regularize.talent_spread(df, "PAr", "K_missing")
        scale = pd.DataFrame({"lgID": ["AL"], "dec": [2000], "scale": [0.8]})
        cards = regularize.true_talent_cards(df, "PAr", sp, scale, "K_missing")
        tot = sum(cards[f"card_{o}"] for o in OUTCOMES)
        self.assertTrue(np.allclose(tot, 1.0))
        self.assertTrue((cards[[f"card_{o}" for o in OUTCOMES]] > 0).all().all())

    def test_era_scale_compresses_edges(self):
        df, _ = synth_league(n_players=100)
        sp = regularize.talent_spread(df, "PAr", "K_missing")
        one = regularize.true_talent_cards(df, "PAr", sp, pd.DataFrame({"lgID": ["AL"], "dec": [2000], "scale": [1.0]}), "K_missing")
        half = regularize.true_talent_cards(df, "PAr", sp, pd.DataFrame({"lgID": ["AL"], "dec": [2000], "scale": [0.5]}), "K_missing")
        e1 = (one["card_HR"] / BASE["HR"] - 1).abs().mean()
        e2 = (half["card_HR"] / BASE["HR"] - 1).abs().mean()
        self.assertLess(e2, e1 * 0.6)


if __name__ == "__main__":
    unittest.main()
