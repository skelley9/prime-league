"""Integrity checks on a built dataset. Fails loudly (exit 1) on any violation.

Run after every build and in CI: python3 -m etl.prime_etl.cli check
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from .contexts import INDEPENDENT_FAMILY, OUTCOMES
from .sources import REPO_ROOT


def _read(path) -> pd.DataFrame:
    """Build CSVs: only an empty field is missing ("NA" is a league code)."""
    return pd.read_csv(path, keep_default_na=False, na_values=[""], low_memory=False)


def latest_build() -> Path:
    ver = (REPO_ROOT / "data" / "build" / "LATEST").read_text().strip()
    return REPO_ROOT / "data" / "build" / ver


def check(build: Path | None = None) -> int:
    d = build or latest_build()
    errors: list[str] = []

    def expect(cond: bool, msg: str) -> None:
        if not cond:
            errors.append(msg)

    ctx = _read(d / "league_contexts.csv")
    s = ctx[[f"r_{o}" for o in OUTCOMES]].sum(axis=1)
    expect(np.allclose(s, 1, atol=1e-6), "league context rates do not sum to 1")
    s = ctx[[f"p_{o}" for o in OUTCOMES]].sum(axis=1)
    expect(np.allclose(s, 1, atol=1e-6), "league pitching rates do not sum to 1")
    expect((ctx[[f"r_{o}" for o in OUTCOMES]] >= 0).all().all(), "negative league rate")
    mlb = ctx[ctx.lg.isin(["AL", "NL"]) & (ctx.year >= 1901)]
    expect(mlb.r_per_g.between(2.8, 6.5).all(), "AL/NL R/G outside 2.8..6.5")
    # Errors a game went from 8.1 (1874, before gloves) down to 0.5 today, no season far from the one before it (D-201: a wrong count of games gave 10.6).
    big = ctx[~ctx.lg.isin(INDEPENDENT_FAMILY)].sort_values(["lg", "year"])
    expect(big.e_per_g.between(0.4, 8.5).all(), "errors a game outside 0.4..8.5")
    jump = (big.e_per_g / big.groupby("lg").e_per_g.shift()).dropna()
    expect(jump.between(0.6, 1.6).all(), "errors a game jump from one season to the next: " + ", ".join(f"{big.year[i]} {big.lg[i]}" for i in jump.index[~jump.between(0.6, 1.6)]))

    pf = _read(d / "park_factors.csv")
    # HR and 3B factors legitimately reach ~0.35 (Braves Field, Griffith Stadium) and ~2.6 (Polo Grounds).
    for o in OUTCOMES + ["R"]:
        lo, hi = (0.25, 3.0) if o in ("HR", "3B") else (0.6, 1.6)
        col = pf[f"pf_{o}"]
        expect(col.between(lo, hi).all(), f"park factor {o} outside {lo}..{hi}")
    coors = pf[(pf.park == "DEN02") & (pf.year == 2019)]
    expect(len(coors) == 1 and coors.pf_R.iloc[0] > 1.08, "Coors Field 2019 run factor should be > 1.08")

    bat = _read(d / "batting_seasons.csv")
    for prefix in ("rate", "base", "card"):
        s = bat[[f"{prefix}_{o}" for o in OUTCOMES]].sum(axis=1)
        expect(np.allclose(s, 1, atol=1e-5), f"batting {prefix} rates do not sum to 1")
    pit = _read(d / "pitching_seasons.csv")
    s = pit[[f"rate_{o}" for o in OUTCOMES]].sum(axis=1)
    expect(np.allclose(s, 1, atol=1e-5), "pitching rates do not sum to 1")

    ps = _read(d / "player_seasons.csv")
    expect(ps.groupby("playerID").prime.sum().eq(1).all(), "each person must have exactly one prime season")
    expect((ps.salary_m >= 0.5).all(), "salary below floor")
    known = {"bondsba01": 2001, "ruthba01": (1919, 1920, 1921, 1923, 1927)}
    pr = ps[ps.prime].set_index("playerID")
    for pid, years in known.items():
        y = pr.loc[pid, "yearID"] if pid in pr.index else None
        ok = y in years if isinstance(years, tuple) else y == years
        expect(ok, f"prime season sanity: {pid} -> {y}")
    # Regularization keeps legends real and modern stars competitive (D-047, D-049).
    pv = pr["prime_value"]
    for pid, floor in {"bondsba01": 10, "ruthba01": 9.5, "willite01": 8.5, "judgeaa01": 9, "maddugr01": 7.5}.items():
        expect(pid in pv.index and pv[pid] >= floor, f"true-talent sanity: {pid} prime value {pv.get(pid)} < {floor}")
    top = pr.sort_values("prime_value", ascending=False).head(25)
    expect((top.yearID >= 1990).sum() >= 3, "fewer than 3 post-1990 seasons among the top 25 Prime cards")
    es = _read(d / "era_scale.csv")
    expect(es.scale.between(0.5, 1.1).all(), "era scale outside 0.5..1.1")

    # Where men batted and who ran the club (D-208): the order everybody knows, hardly a regular without a spot, no big-league club without a manager.
    spots = _read(d / "batting_spots.csv").set_index(["playerID", "yearID"]).spot
    expect(spots.between(1, 9).all(), "a batting spot outside 1..9")
    for year, men in ((1927, ["combsea01", "koenima01", "ruthba01", "gehrilo01", "meusebo01", "lazzeto01", "duganjo01", "collipa01"]), (1975, ["rosepe01", "griffke01", "morgajo02", "benchjo01", "perezto01", "fostege01"])):
        for i, pid in enumerate(men, 1):
            expect(spots.get((pid, year)) == i, f"{year}: {pid} should bat {i}, has {spots.get((pid, year))}")
    reg = bat[bat.lgID.isin(["AL", "NL", "FL"]) & (bat.yearID >= 1900) & (bat.PA >= 250)]
    known = pd.MultiIndex.from_frame(reg[["playerID", "yearID"]]).isin(spots.index).mean()
    expect(known > 0.995, f"only {known:.1%} of big-league regulars since 1900 have a batting spot")
    clubs = pd.DataFrame(json.loads((d / "teams.json").read_text())["teams"])
    nobody = clubs[clubs.lg.isin(["NA", "NL", "AA", "UA", "PL", "AL", "FL"]) & clubs.mgr.isna()]
    expect(nobody.empty, f"{len(nobody)} big-league clubs without a manager, e.g. {nobody.name.head(3).tolist()}")

    for f in sorted((d / "packs").glob("*.json")):
        pk = json.loads(f.read_text())
        expect(not pk["notes"]["unmappedRetroIds"], f"{f.name}: unmapped Retrosheet IDs {pk['notes']['unmappedRetroIds'][:5]}")
        with_lineups = sum(1 for g in pk["games"] if "vl" in g)
        if pk["year"] >= 1901:  # 19th-century game logs mostly lack lineups; the harness synthesizes them
            expect(with_lineups / max(1, len(pk["games"])) > 0.9, f"{f.name}: fewer than 90% of games have real lineups")
        for pid, p in pk["players"].items():
            for side in ("bat", "pit"):
                c = p.get(side)
                if c and abs(sum(c["rates"]) - 1) > 1e-4:
                    errors.append(f"{f.name}: {pid} {side} rates sum {sum(c['rates'])}")
                    break
        expect("Retrosheet" in pk["attribution"], f"{f.name}: missing Retrosheet notice")

    expect((d / "ATTRIBUTION.txt").exists(), "ATTRIBUTION.txt missing from build")
    if errors:
        print("DATASET CHECK FAILED:", file=sys.stderr)
        for e in errors[:50]:
            print("  -", e, file=sys.stderr)
        return 1
    print(f"dataset check passed: {d.name}", file=sys.stderr)
    return 0
