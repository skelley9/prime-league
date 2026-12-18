"""Catalog audit: is every player and every season present, and do the numbers
add up?

Four kinds of evidence, written to <build>/audit.json and docs/DATA_AUDIT.md:

1. Coverage. Every person in the source with a stat line, and every
   person-season with a plate appearance or an out recorded, has a card.
   Anything left out is listed with the reason.
2. Exactness. Each built season equals the sum of its source stints, stat by
   stat (a player traded mid-season is one season with several stints).
3. Reconciliation. Player lines summed by club equal the club's own totals in
   Teams.csv. This tests the source's internal consistency, so a published
   correction that reached one table but not the other shows up here.
4. Benchmarks. Famous single seasons and career totals, checked against the
   figures in the published record.
5. Ballparks. Every park that hosted a game in the Retrosheet logs has park
   factors for every season it was used, and our run factors agree with
   Lahman's independently computed ones (BPF/PPF) era by era. Negro Leagues
   club-seasons are covered by their own games or a borrowed factor, and the
   share of Negro Leagues plate appearances left neutral is reported and gated.
6. Fielding. Every player-season-position in Lahman's fielding table has a
   fielding line whose games and chances equal the source, and grades put
   famous defenders where the record does.
7. Ratings. Every 20-80 rating agrees with the real line it summarizes (rank
   correlation gates), sits near 50 in every era, puts famous seasons where
   any scout would, and every card has a hand and every fielder a line.

Run: python3 -m etl.prime_etl.cli audit   (exit 1 if coverage, exactness or a
benchmark fails; reconciliation is reported, not gated.)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import load
from .check import _read, latest_build
from .sources import REPO_ROOT

# Leagues Lahman treats as major. The rest are the Negro Leagues and the
# independent Black clubs that preceded them.
MLB_LEAGUES = ("NA", "NL", "AA", "UA", "PL", "AL", "FL")

# Published single-season and career figures: (table b/p, playerID, year or
# None for career, stat, value, label). Stats use Lahman column names.
BENCHMARKS: list[tuple[str, str, int | None, str, float, str]] = [
    ("b", "ruthba01", 1927, "HR", 60, "Babe Ruth 1927 home runs"),
    ("b", "ruthba01", 1921, "R", 177, "Babe Ruth 1921 runs"),
    ("b", "marisro01", 1961, "HR", 61, "Roger Maris 1961 home runs"),
    ("b", "mcgwima01", 1998, "HR", 70, "Mark McGwire 1998 home runs"),
    ("b", "bondsba01", 2001, "HR", 73, "Barry Bonds 2001 home runs"),
    ("b", "bondsba01", 2004, "BB", 232, "Barry Bonds 2004 walks"),
    ("b", "bondsba01", 2004, "IBB", 120, "Barry Bonds 2004 intentional walks"),
    ("b", "judgeaa01", 2022, "HR", 62, "Aaron Judge 2022 home runs"),
    ("b", "suzukic01", 2004, "H", 262, "Ichiro Suzuki 2004 hits"),
    ("b", "suzukic01", 2004, "AB", 704, "Ichiro Suzuki 2004 at-bats"),
    ("b", "willite01", 1941, "H", 185, "Ted Williams 1941 hits"),
    ("b", "willite01", 1941, "AB", 456, "Ted Williams 1941 at-bats"),
    ("b", "hornsro01", 1924, "H", 227, "Rogers Hornsby 1924 hits"),
    ("b", "hornsro01", 1924, "AB", 536, "Rogers Hornsby 1924 at-bats"),
    ("b", "duffyhu01", 1894, "H", 237, "Hugh Duffy 1894 hits"),
    ("b", "wilsoha01", 1930, "RBI", 191, "Hack Wilson 1930 RBI"),
    ("b", "wilsoha01", 1930, "HR", 56, "Hack Wilson 1930 home runs"),
    ("b", "webbea01", 1931, "2B", 67, "Earl Webb 1931 doubles"),
    ("b", "wilsoch01", 1912, "3B", 36, "Chief Wilson 1912 triples"),
    ("b", "henderi01", 1982, "SB", 130, "Rickey Henderson 1982 steals"),
    ("b", "brocklo01", 1974, "SB", 118, "Lou Brock 1974 steals"),
    ("p", "gibsobo01", 1968, "ER", 38, "Bob Gibson 1968 earned runs"),
    ("p", "gibsobo01", 1968, "IPouts", 914, "Bob Gibson 1968 outs (304.2 IP)"),
    ("p", "gibsobo01", 1968, "SO", 268, "Bob Gibson 1968 strikeouts"),
    ("p", "ryanno01", 1973, "SO", 383, "Nolan Ryan 1973 strikeouts"),
    ("p", "koufasa01", 1965, "SO", 382, "Sandy Koufax 1965 strikeouts"),
    ("p", "johnsra05", 2001, "SO", 372, "Randy Johnson 2001 strikeouts"),
    ("p", "chesbja01", 1904, "W", 41, "Jack Chesbro 1904 wins"),
    ("b", "rosepe01", None, "H", 4256, "Pete Rose career hits"),
    ("b", "rosepe01", None, "G", 3562, "Pete Rose career games"),
    ("b", "aaronha01", None, "HR", 755, "Hank Aaron career home runs"),
    ("b", "bondsba01", None, "HR", 762, "Barry Bonds career home runs"),
    ("b", "ruthba01", None, "HR", 714, "Babe Ruth career home runs"),
    ("b", "henderi01", None, "SB", 1406, "Rickey Henderson career steals"),
    ("b", "ripkeca01", None, "G", 3001, "Cal Ripken Jr. career games"),
    ("p", "youngcy01", None, "W", 511, "Cy Young career wins"),
    ("p", "ryanno01", None, "SO", 5714, "Nolan Ryan career strikeouts"),
    ("p", "johnswa01", None, "SHO", 110, "Walter Johnson career shutouts"),
    ("p", "riverma01", None, "SV", 652, "Mariano Rivera career saves"),
]

BAT_STATS = ["G", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "CS", "BB", "SO", "IBB", "HBP", "SH", "SF", "GIDP"]
PIT_STATS = ["W", "L", "G", "GS", "CG", "SHO", "SV", "IPouts", "H", "ER", "HR", "BB", "SO", "HBP", "R"]
# Built column -> source column, for the exactness check.
BAT_BUILT = {"G": "G", "AB": "AB", "H": "H", "R": "R", "RBI": "RBI", "SB": "SB", "n_2B": "2B", "n_3B": "3B", "n_HR": "HR", "n_BB": "BB"}
PIT_BUILT = {"G": "G", "GS": "GS", "W": "W", "L": "L", "SV": "SV", "IPouts": "IPouts", "H": "H", "ER": "ER", "HR": "HR", "BB": "BB", "SO": "SO"}
TEAM_BAT = {"AB": "AB", "H": "H", "2B": "2B", "3B": "3B", "HR": "HR", "BB": "BB", "SO": "SO", "SB": "SB", "R": "R"}
TEAM_PIT = {"IPouts": "IPouts", "H": "HA", "HR": "HRA", "BB": "BBA", "SO": "SOA", "ER": "ER"}


def _family(lg: str) -> str:
    return "mlb" if lg in MLB_LEAGUES else "negro"


def coverage(bat_src, pit_src, apps, fld, people, bseas, pseas, pl) -> dict:
    src_people = set(people.playerID)
    with_line = set(bat_src.playerID) | set(pit_src.playerID) | set(apps.playerID) | set(fld.playerID)
    carded = set(pl.playerID)

    # Person-seasons with a PA or an out recorded must have a card.
    # "Playable" means the rate model has something to read: an AB, BB, HBP or
    # SF (sacrifice bunts are not PAs in the model), or an out or a batter faced.
    b = bat_src.assign(PA=bat_src[["AB", "BB", "HBP", "SF"]].fillna(0).sum(axis=1))
    b = b.groupby(["playerID", "yearID"], as_index=False).agg(PA=("PA", "sum"), G=("G", "sum"), lgID=("lgID", "first"))
    p = pit_src.groupby(["playerID", "yearID"], as_index=False).agg(
        IPouts=("IPouts", "sum"), BFP=("BFP", "sum"), Gp=("G", "sum"), lgID_p=("lgID", "first"))
    src = b.merge(p, on=["playerID", "yearID"], how="outer")
    src["lgID"] = src["lgID"].fillna(src["lgID_p"])
    playable = (src.PA.fillna(0) > 0) | (src.IPouts.fillna(0) > 0) | (src.BFP.fillna(0) > 0)
    built = set(zip(pl.playerID, pl.yearID))
    key = list(zip(src.playerID, src.yearID))
    src["built"] = [k in built for k in key]
    missing = src[playable & ~src.built]
    no_play = src[~playable]
    extra = built - set(key)

    by_lg = src.groupby("lgID").agg(person_seasons=("built", "size"), carded=("built", "sum")).reset_index()
    return {
        "people_in_source": len(src_people),
        "people_with_any_line": len(with_line),
        "people_with_no_line": sorted(src_people - with_line)[:50],
        "people_with_no_line_count": len(src_people - with_line),
        "people_with_card": len(carded),
        "people_line_but_no_card": len(with_line - carded),
        "person_seasons_in_source": len(src),
        "person_seasons_playable": int(playable.sum()),
        "person_seasons_carded": int(src.built.sum()),
        "playable_without_card": missing[["playerID", "yearID", "lgID", "PA", "IPouts"]].head(50).to_dict("records"),
        "playable_without_card_count": len(missing),
        "no_pa_no_out_seasons": len(no_play),
        "no_pa_no_out_examples": no_play[["playerID", "yearID", "lgID", "G"]].head(10).to_dict("records"),
        "cards_without_source": len(extra),
        "by_league": by_lg.to_dict("records"),
        "first_year": int(pl.yearID.min()),
        "last_year": int(pl.yearID.max()),
    }


def exactness(bat_src, pit_src, bseas, pseas) -> dict:
    out = {}
    for name, src, built, cols in (("batting", bat_src, bseas, BAT_BUILT), ("pitching", pit_src, pseas, PIT_BUILT)):
        s = src.groupby(["playerID", "yearID"], as_index=False)[list(set(cols.values()))].sum(min_count=1)
        m = built[["playerID", "yearID", *cols.keys()]].merge(s, on=["playerID", "yearID"], how="left", suffixes=("", "_src"))
        res = {}
        for bc, sc in cols.items():
            scol = sc + "_src" if sc in cols.keys() else sc
            a = m[bc].fillna(0).astype(float)
            b = m[scol].fillna(0).astype(float)
            bad = m[(a - b).abs() > 0.01]
            res[bc] = {"checked": len(m), "mismatches": len(bad),
                       "examples": bad[["playerID", "yearID"]].head(5).to_dict("records")}
        out[name] = res
    return out


def reconcile(bat_src, pit_src, teams) -> dict:
    out = {}
    bt = bat_src.groupby(["yearID", "teamID"], as_index=False)[list(TEAM_BAT)].sum(min_count=1)
    pt = pit_src.groupby(["yearID", "teamID"], as_index=False)[list(TEAM_PIT)].sum(min_count=1)
    t = teams.copy()
    for side, agg, cols in (("batting", bt, TEAM_BAT), ("pitching", pt, TEAM_PIT)):
        m = t[["yearID", "teamID", "lgID", "name", *cols.values()]].merge(agg, on=["yearID", "teamID"], how="inner", suffixes=("_team", ""))
        m["family"] = m.lgID.map(_family)
        res = {}
        for fam, g in m.groupby("family"):
            fr = {}
            for pc, tc in cols.items():
                tcol = tc + "_team" if tc == pc else tc
                both = g[g[tcol].notna() & g[pc].notna()]
                if not len(both):
                    continue
                diff = (both[pc] - both[tcol]).abs()
                rel = diff / both[tcol].abs().clip(lower=1)
                worst = both.assign(diff=both[pc] - both[tcol]).loc[diff.sort_values(ascending=False).index[:3]]
                fr[pc] = {
                    "teams": len(both),
                    "exact": int((diff < 0.5).sum()),
                    "within_1pct": int((rel <= 0.01).sum()),
                    "worst": [
                        {"year": int(r["yearID"]), "team": r["teamID"], "name": r["name"], "players": float(r[pc]), "team_total": float(r[tcol])}
                        for _, r in worst.iterrows()
                        if abs(r["diff"]) >= 0.5
                    ],
                }
            res[fam] = fr
        out[side] = res
    return out


def benchmarks(bat_src, pit_src) -> list[dict]:
    rows = []
    for table, pid, year, stat, want, label in BENCHMARKS:
        g = (bat_src if table == "b" else pit_src)
        g = g[g.playerID == pid]
        if year is not None:
            g = g[g.yearID == year]
        got = float(g[stat].sum()) if len(g) else float("nan")
        rows.append({"label": label, "player": pid, "year": year, "stat": stat, "expected": want, "got": got, "ok": got == want})
    return rows


def field_coverage(bseas: pd.DataFrame, bat_src: pd.DataFrame, people: pd.DataFrame) -> dict:
    b = bat_src.copy()
    b["dec"] = b.yearID // 10 * 10
    b["fam"] = b.lgID.map(_family)
    w = b.AB.fillna(0)
    cov = {}
    for (fam, dec), g in b.groupby(["fam", "dec"]):
        ww = g.AB.fillna(0)
        tot = ww.sum()
        if tot <= 0:
            continue
        cov[f"{fam} {dec}s"] = {c: round(float(ww[g[c].notna()].sum() / tot), 3) for c in ["SO", "HBP", "SF", "SH", "CS", "GIDP", "IBB"]}
    ppl = people[people.playerID.isin(set(bseas.playerID))]
    return {
        "share_of_AB_with_field_recorded": cov,
        "people_missing_bats": int(ppl.bats.isna().sum()),
        "people_missing_throws": int(ppl.throws.isna().sum()),
        "people_missing_birth_year": int(ppl.birthYear.isna().sum()),
        "people_missing_name": int((ppl.nameLast.isna() | (ppl.nameLast.astype(str).str.strip() == "")).sum()),
    }


def depth(pl: pd.DataFrame, apps: pd.DataFrame, bseas: pd.DataFrame, pseas: pd.DataFrame) -> dict:
    """How many people and seasons survive each candidate minimum."""
    carded = set(pl.playerID)
    g = apps[apps.playerID.isin(carded)].groupby("playerID").G_all.sum()
    g = g.reindex(sorted(carded)).fillna(0)
    out = {"people": len(g), "career_games": {}}
    for n in (1, 10, 25, 50, 100, 162, 250, 500, 1000):
        out["career_games"][str(n)] = int((g >= n).sum())
    s = pl[["playerID", "yearID", "PAr", "IPouts"]].fillna(0)
    out["seasons"] = {
        "all": len(s),
        "PA>=50 or IP>=20": int(((s.PAr >= 50) | (s.IPouts >= 60)).sum()),
        "PA>=100 or IP>=30": int(((s.PAr >= 100) | (s.IPouts >= 90)).sum()),
        "PA>=300 or IP>=100": int(((s.PAr >= 300) | (s.IPouts >= 300)).sum()),
    }
    return out


# Park-seasons where Lahman's HomeGames and Retrosheet's logs use different park codes for the same games.
KNOWN_CODE_DIFFERENCES = {
    **{(y, "WAS06"): "Lahman files Washington 1904-10 under Boundary Field (WAS06); Retrosheet codes American League Park II, on the same site, WAS08, which has factors" for y in range(1904, 1911)},
    (1884, "BAL01"): "One Baltimore (UA) game Lahman places at Madison Avenue Grounds; Retrosheet's logs place it elsewhere",
}


MLB_LEAGUES = {"NL", "AL", "AA", "UA", "PL", "FL", "NA"}


def nel_parks(d: Path, teams: pd.DataFrame, bat: pd.DataFrame) -> dict:
    """Negro Leagues park coverage, weighted by the plate appearances that a factor neutralizes."""
    pf, tpf = _read(d / "park_factors.csv"), _read(d / "team_park_factors.csv")
    t = teams[~teams["lgID"].isin(MLB_LEAGUES)].copy()
    t["team_retro"] = t["teamIDretro"].fillna("L:" + t["teamID"].astype(str))
    b = bat.copy()
    b["PA"] = pd.to_numeric(b["AB"], errors="coerce").fillna(0) + pd.to_numeric(b["BB"], errors="coerce").fillna(0) + pd.to_numeric(b["HBP"], errors="coerce").fillna(0)
    pa = b.groupby(["yearID", "teamID"])["PA"].sum()
    t["PA"] = [float(pa.get((y, tm), 0.0)) for y, tm in zip(t["yearID"], t["teamID"])]
    how = tpf.drop_duplicates(["year", "team_retro"]).set_index(["year", "team_retro"])["pf_how"]
    t["how"] = [how.get((y, r), "neutral") for y, r in zip(t["yearID"], t["team_retro"])]
    by = t.groupby("how").agg(team_seasons=("PA", "size"), pa=("PA", "sum"))
    total = float(t["PA"].sum()) or 1.0
    shares = {k: {"team_seasons": int(v.team_seasons), "pa_share": round(float(v.pa) / total, 3)} for k, v in by.iterrows()}
    borrowed_mlb = tpf[(tpf["pf_how"] == "borrowed")].merge(teams.assign(team_retro=teams["teamIDretro"]), left_on=["year", "team_retro"], right_on=["yearID", "team_retro"])
    # Every borrowed park is in the club's city when the club's name carries a city.
    cat = _read(d / "parks.csv").drop_duplicates("parkkey").set_index("parkkey")
    from . import parks as _parks
    cities = {_parks._city(c) for c in cat["city"].dropna()} | _parks._BOROUGHS
    bor = tpf[tpf["pf_how"] == "borrowed"].merge(t[["yearID", "team_retro", "name"]], left_on=["year", "team_retro"], right_on=["yearID", "team_retro"])
    mismatch = []
    for r in bor.itertuples(index=False):
        n_ = " " + _parks._norm(r.name) + " "
        hits = [c for c in cities if len(c) > 3 and f" {c} " in n_]
        if hits and _parks._city(max(hits, key=len)) != _parks._city(cat["city"].get(r.park, "")):
            mismatch.append(f"{r.year} {r.name} -> {r.park}")
    n = pf[pf["league"] == "nel"]
    # Within-league normalization: the games-weighted mean factor per season is about 1
    # (only seasons with 10+ parks: a season with one or two logged parks cannot be normalized).
    big = n.groupby("year")["park"].transform("size") >= 10
    means = n[big].assign(w=n["games"]).groupby("year").apply(lambda g: float((g["pf_R"] * g["w"]).sum() / g["w"].sum()), include_groups=False)
    gr = n[(n["park"] == "WAS09") & n["year"].between(1938, 1948)]
    anchors = [{"label": "Griffith Stadium 1938-48 (Homestead Grays) HR factor", "expected": "< 0.8",
                "got": round(float(gr["pf_HR"].mean()), 3) if len(gr) else None, "ok": bool(len(gr) and gr["pf_HR"].mean() < 0.8)}]
    return {
        "park_seasons": int(len(n)), "parks": int(n["park"].nunique()), "games_source": "Retrosheet Negro Leagues game data",
        "source": {k: int(v) for k, v in n["pf_source"].value_counts().to_dict().items()},
        "coverage": shares, "neutral_pa_share": shares.get("neutral", {}).get("pa_share", 0.0),
        "borrowed_in_mlb_leagues": int(borrowed_mlb["lgID"].isin(MLB_LEAGUES).sum()),
        "borrowed_city_mismatches": mismatch[:10], "borrowed_city_mismatch_count": len(mismatch),
        "season_mean_R_range": [round(float(means.min()), 3), round(float(means.max()), 3)] if len(means) else None,
        "anchors": anchors,
    }


def ballparks(d: Path, teams: pd.DataFrame) -> dict:
    pf, cat = _read(d / "park_factors.csv"), _read(d / "parks.csv")
    pf_all = pf
    pf = pf[pf["league"] == "mlb"] if "league" in pf else pf
    hosted = cat[cat["games"].fillna(0) > 0]
    without = sorted(set(hosted["parkkey"]) - set(pf_all["park"]))
    hg = load.home_games()
    hg = hg.rename(columns={"yearkey": "year", "teamkey": "teamID", "parkkey": "park"})
    used = hg[hg["games"] > 0][["year", "park"]].drop_duplicates()
    have = pf[["year", "park"]].drop_duplicates().assign(ok=1)
    um = used.merge(have, on=["year", "park"], how="left")
    gaps = um[um["ok"].isna()]
    explained = gaps[[(int(y), p) in KNOWN_CODE_DIFFERENCES for y, p in zip(gaps["year"], gaps["park"])]]
    gaps = gaps[[(int(y), p) not in KNOWN_CODE_DIFFERENCES for y, p in zip(gaps["year"], gaps["park"])]]
    # Lahman's league park pairs a park-season with the team's home games; compare games-weighted run factors.
    m = hg.merge(pf[["year", "park", "pf_R"]], on=["year", "park"], how="inner")
    m["w"] = m["pf_R"] * m["games"]
    tf = m.groupby(["year", "teamID"]).agg(w=("w", "sum"), g=("games", "sum")).reset_index()
    tf["ours"] = tf["w"] / tf["g"]
    t = teams[["yearID", "teamID", "BPF", "PPF"]].rename(columns={"yearID": "year"})
    x = tf.merge(t, on=["year", "teamID"])
    x["lahman"] = (x["BPF"] + x["PPF"]) / 200
    eras = {}
    for lo, hi in [(1871, 1889), (1890, 1919), (1920, 1959), (1960, 2025)]:
        y = x[x["year"].between(lo, hi)]
        eras[f"{lo}-{hi}"] = {"team_seasons": int(len(y)), "corr": round(float(np.corrcoef(y["ours"], y["lahman"])[0, 1]), 3) if len(y) > 10 else None}
    src = pf["pf_source"].value_counts().to_dict() if "pf_source" in pf else {}
    return {
        "parks_in_catalog": int(len(cat)), "parks_hosting_logged_games": int(len(hosted)),
        "parks_with_factors": int(pf_all["park"].nunique()), "park_seasons": int(len(pf)), "nel_park_seasons": int(len(pf_all) - len(pf)),
        "hosting_parks_without_factors": without[:20], "hosting_parks_without_factors_count": len(without),
        "park_seasons_used_without_factors": int(len(gaps)), "park_seasons_used_without_factors_examples": gaps.head(10).to_dict("records"),
        "code_differences": [{"year": int(y), "park": p, "why": KNOWN_CODE_DIFFERENCES[(int(y), p)]} for y, p in zip(explained["year"], explained["park"])],
        "factor_source": {k: int(v) for k, v in src.items()},
        "never_logged": sorted(set(cat["parkkey"]) - set(hosted["parkkey"]))[:20],
        "never_logged_count": int(len(set(cat["parkkey"]) - set(hosted["parkkey"]))),
        "lahman_agreement": eras,
    }


DEF_ANCHORS = [
    # (label, playerID, year, position, column, op, threshold)
    ("Andruw Jones 1999 OF defense", "jonesan01", 1999, "OF", "rt_defense", ">=", 70),
    ("Willie Mays 1954 OF defense", "mayswi01", 1954, "OF", "rt_defense", ">=", 65),
    ("Keith Hernandez 1984 1B defense", "hernake01", 1984, "1B", "rt_defense", ">=", 65),
    ("Ozzie Smith 1980 SS defense", "smithoz01", 1980, "SS", "rt_defense", ">=", 65),
    ("Bill Mazeroski 1966 2B defense", "mazerbi01", 1966, "2B", "rt_defense", ">=", 65),
    ("Ivan Rodriguez 1999 C arm", "rodriiv01", 1999, "C", "rt_arm", ">=", 70),
    ("Johnny Bench 1972 C arm", "benchjo01", 1972, "C", "rt_arm", ">=", 70),
    ("Roberto Clemente 1967 OF arm", "clemero01", 1967, "OF", "rt_arm", ">=", 60),
    ("Derek Jeter 2005 SS defense", "jeterde01", 2005, "SS", "rt_defense", "<=", 45),
    ("Nolan Arenado 2015 3B defense", "arenano01", 2015, "3B", "rt_defense", ">=", 70),
    ("Andrelton Simmons 2017 SS defense", "simmoan01", 2017, "SS", "rt_defense", ">=", 65),
    ("Yadier Molina 2013 C arm", "molinya01", 2013, "C", "rt_arm", ">=", 65),
    ("Kevin Kiermaier 2015 OF defense", "kiermke01", 2015, "OF", "rt_defense", ">=", 70),
    ("Mike Piazza 1997 C defense", "piazzmi01", 1997, "C", "rt_defense", "<=", 45),
]


# Outfield spot grades on the cards (D-146): each spot graded against its own regulars.
SPOT_ANCHORS = [
    # (label, card id, spot, grade index 0 defense / 3 arm, op, threshold)
    ("Andruw Jones 1998 CF defense", "jonesan01-1998", "CF", 0, ">=", 70),
    ("Kevin Kiermaier 2015 CF defense", "kiermke01-2015", "CF", 0, ">=", 70),
    ("Willie Mays 1954 CF defense", "mayswi01-1954", "CF", 0, ">=", 62),
    ("Roberto Clemente 1967 RF arm", "clemero01-1967", "RF", 3, ">=", 60),
    ("Manny Ramirez 2004 LF defense", "ramirma02-2004", "LF", 0, "<=", 40),
    ("Adam Dunn 2009 LF defense", "dunnad01-2009", "LF", 0, "<=", 40),
    ("Bernie Williams 2005 CF defense", "willibe02-2005", "CF", 0, "<=", 40),
]


# Ratings anchors: famous seasons whose 20-80 ratings must land where any scout would put them.
RATING_ANCHORS = [
    # (label, card id, side, rating, op, threshold)
    ("Ichiro Suzuki 2004 contact", "suzukic01-2004", "bat", "contact", ">=", 75),
    ("Tony Gwynn 1994 contact", "gwynnto01-1994", "bat", "contact", ">=", 75),
    ("Tony Gwynn 1994 avoid K", "gwynnto01-1994", "bat", "avoid_k", ">=", 75),
    ("Babe Ruth 1927 power", "ruthba01-1927", "bat", "power", ">=", 75),
    ("Barry Bonds 2004 eye", "bondsba01-2004", "bat", "eye", ">=", 75),
    ("Rickey Henderson 1982 speed", "henderi01-1982", "bat", "speed", ">=", 75),
    ("Vince Coleman 1985 speed", "colemvi01-1985", "bat", "speed", ">=", 75),
    ("Dave Kingman 1979 contact", "kingmda01-1979", "bat", "contact", "<=", 45),
    ("Adam Dunn 2012 avoid K", "dunnad01-2012", "bat", "avoid_k", "<=", 35),
    ("Pedro Martinez 2000 stuff", "martipe02-2000", "pit", "stuff", ">=", 75),
    ("Nolan Ryan 1973 stuff", "ryanno01-1973", "pit", "stuff", ">=", 75),
    ("Nolan Ryan 1973 control", "ryanno01-1973", "pit", "control", "<=", 40),
    ("Greg Maddux 1995 control", "maddugr01-1995", "pit", "control", ">=", 75),
    ("Greg Maddux 1995 HR avoidance", "maddugr01-1995", "pit", "hr_avoid", ">=", 70),
]
# Rank correlation of each rating with the real season's rate against the same league baseline the
# card uses (log of rate / league rate), among regulars. Ratings come from regressed true-talent
# rates, so they agree with the raw line less than perfectly by design; the gate is the floor.
RATING_GATES = {
    "contact": 0.65, "power": 0.75, "eye": 0.85, "avoid_k": 0.85, "speed": 0.6,
    "stuff": 0.85, "control": 0.85, "hr_avoid": 0.55, "contact_mgmt": 0.55,
}


# Seasons where Lahman's Appearances and Fielding tables disagree about a position played 5+ games
# (e.g. Breton 1913: 2B x7 in Appearances, SS x7 in Fielding). Nothing real to show; listed, not gated.
SOURCE_POSITION_DISAGREEMENTS = {"bragabo01-1943", "bresnro01-1909", "bretoji01-1913", "turnete01-1912"}


def _rho(a: pd.Series, b: pd.Series) -> float:
    ok = a.notna() & b.notna() & np.isfinite(b)
    return round(float(a[ok].rank().corr(b[ok].rank())), 3)


def ratings_audit(d: Path) -> dict:
    """Each 20-80 rating against the real line it summarizes, its spread by era, famous anchors,
    and how many cards carry estimated handedness or no fielding line."""
    cards = json.loads((d / "season_pool.json").read_text())["cards"]
    lr = lambda x, b: np.log(max(x, 1e-6) / max(b, 1e-6))  # noqa: E731
    era = lambda y: next(lab for lo, lab in ((1993, "1993-"), (1969, "1969-92"), (1947, "1947-68"), (1920, "1920-46"), (1900, "1900-19"), (0, "-1899")) if y >= lo)  # noqa: E731
    br, pr = [], []
    for c in cards:
        l, b = c.get("line"), c.get("bat")
        if l and b and c.get("pa", 0) >= 300 and l.get("so") is not None:
            pa, g, base = c["pa"], (lambda k: l.get(k) or 0), b["base"]
            bip = max(g("ab") - g("so") - g("hr"), 1)
            con = max(pa - g("so") - g("bb") - g("hbp"), 1)
            bb = lambda r: r[1] + r[2]  # noqa: E731
            hb = lambda r: (r[3] + r[4] + r[5]) / max(r[3] + r[4] + r[5] + r[7], 1e-9)  # noqa: E731
            xb = lambda r: (r[4] + 2 * r[5] + 3 * r[6]) / max(1 - r[0] - r[1] - r[2], 1e-9)  # noqa: E731
            br.append({"era": era(c["year"]), **{f"r_{k}": v for k, v in b["ratings"].items()},
                       "contact": lr((g("h") - g("hr")) / bip, hb(base)), "power": lr((g("2b") + 2 * g("3b") + 3 * g("hr")) / con, xb(base)),
                       "eye": lr((g("bb") + g("hbp")) / pa, bb(base)), "avoid_k": -lr(g("so") / pa, base[0]),
                       "speed": (g("sb") + g("cs")) / pa})
        l, p = c.get("pline"), c.get("pit")
        if l and p and (l.get("bf") or 0) >= 400 and l.get("so") is not None:
            bf, g, base = l["bf"], (lambda k: l.get(k) or 0), p["base"]
            bip = max(bf - g("so") - g("bb") - g("hbp") - g("hr"), 1)
            pr.append({"era": era(c["year"]), **{f"r_{k}": v for k, v in p["ratings"].items()},
                       "stuff": lr(g("so") / bf, base[0]), "control": -lr((g("bb") + g("hbp")) / bf, base[1] + base[2]),
                       "hr_avoid": -lr(g("hr") / bf, base[6]),
                       "contact_mgmt": -lr((g("h") - g("hr")) / bip, (base[3] + base[4] + base[5]) / max(base[3] + base[4] + base[5] + base[7], 1e-9))})
    B, P = pd.DataFrame(br), pd.DataFrame(pr)
    corr = {}
    for k in ["contact", "power", "eye", "avoid_k", "speed"]:
        corr[k] = {"side": "batting", "n": int(len(B)), "rho": _rho(B[f"r_{k}"], B[k]), "gate": RATING_GATES[k]}
    for k in ["stuff", "control", "hr_avoid", "contact_mgmt"]:
        corr[k] = {"side": "pitching", "n": int(len(P)), "rho": _rho(P[f"r_{k}"], P[k]), "gate": RATING_GATES[k]}
    spread = {}
    for side, df, ks in (("batting", B, ["contact", "power", "eye", "avoid_k", "speed"]), ("pitching", P, ["stuff", "control", "hr_avoid", "contact_mgmt", "stamina"])):
        for k in ks:
            g = df.groupby("era")[f"r_{k}"]
            spread[k] = {"side": side, "mean": {e: round(float(v), 1) for e, v in g.mean().items()},
                         "sd": {e: round(float(v), 1) for e, v in g.std().items()}}
    idx = {c["id"]: c for c in cards}
    anchors = []
    for label, cid, side, k, op, thr in RATING_ANCHORS:
        c = idx.get(cid)
        got = ((c or {}).get(side) or {}).get("ratings", {}).get(k)
        ok = got is not None and (got >= thr if op == ">=" else got <= thr)
        anchors.append({"label": label, "expected": f"{op} {thr}", "got": got, "ok": ok})
    # Fielders: 5+ games at a position other than P or DH. A pitcher's one game in right field often has
    # no row in Lahman's fielding table at all; those are counted, not gated.
    fielders = [c for c in cards if sum(g for p, g in (c.get("posG") or {}).items() if p not in ("P", "DH")) >= 5]
    cameos = [c for c in cards if c not in fielders and any(p not in ("P", "DH") for p in (c.get("posG") or {}))]
    pitchers = [c for c in cards if (c.get("posG") or {}).get("P")]
    of = {"LF": "OF", "CF": "OF", "RF": "OF"}
    # A position he played with no line for it in the real record (outfield spots share Lahman's "OF" line).
    # Gated at 5+ games there; a game or two at a second spot often has no row in the source at all.
    gap = lambda c, n=5: any(g >= n and of.get(p, p) not in (c.get("fld") or {}) for p, g in (c.get("posG") or {}).items() if p != "DH")  # noqa: E731
    hands = {
        "cards": len(cards),
        "no_bats": sum(1 for c in cards if c.get("bats") not in ("L", "R", "B")),
        "no_throws": sum(1 for c in cards if c.get("throws") not in ("L", "R")),
        "estimated": sum(1 for c in cards if c.get("handEst")),
        "fielders": len(fielders),
        "fielders_without_line": sum(1 for c in fielders if gap(c) and c["id"] not in SOURCE_POSITION_DISAGREEMENTS),
        "source_disagreements": sorted(c["id"] for c in fielders if gap(c) and c["id"] in SOURCE_POSITION_DISAGREEMENTS),
        "fielders_without_grade": sum(1 for c in fielders if not c.get("def")),
        "cameos": len(cameos),
        "cameos_without_line": sum(1 for c in cards if gap(c, 1) and not gap(c)),
        "pitchers": len(pitchers),
        "pitchers_with_line": sum(1 for c in pitchers if (c.get("fld") or {}).get("P")),
    }
    return {"correlations": corr, "spread": spread, "anchors": anchors, "hands": hands}


def fielding_audit(d: Path, fld: pd.DataFrame) -> dict:
    fs = _read(d / "fielding_seasons.csv")
    src = fld[fld["POS"].isin(["C", "1B", "2B", "3B", "SS", "OF"])].copy()
    for c in ["G", "PO", "A", "E"]:
        src[c] = pd.to_numeric(src[c], errors="coerce").fillna(0)
    src["chances"] = src["PO"] + src["A"] + src["E"]
    sg = src.groupby(["playerID", "yearID", "POS"])[["G", "chances"]].sum()
    bg = fs.set_index(["playerID", "yearID", "POS"])[["G", "chances"]]
    # Rows with no defensive exposure at all (0 games) cannot be rated; everything else must be present and exact.
    need = sg[sg["G"] > 0]
    missing = need.index.difference(bg.index)
    j = need.join(bg, rsuffix="_b", how="inner")
    mism = {c: int((j[c] - j[f"{c}_b"]).abs().gt(1e-6).sum()) for c in ["G", "chances"]}
    anchors = []
    for label, pid, yr, pos, col, op, thr in DEF_ANCHORS:
        r = fs[(fs.playerID == pid) & (fs.yearID == yr) & (fs.POS == pos)]
        got = None if r.empty or pd.isna(r[col].iloc[0]) else int(r[col].iloc[0])
        ok = got is not None and (got >= thr if op == ">=" else got <= thr)
        anchors.append({"label": label, "expected": f"{op} {thr}", "got": got, "ok": ok})
    q = fs[fs["outs"] >= 2000]
    spread = q.groupby("POS")["def_r150"].std().round(1).to_dict()
    # Outfield spots on the cards (D-146): anchors, and the mean grade of regulars at each spot, which must sit near 50.
    pool = d / "season_pool.json"
    spot_anchors, spot_means = [], {}
    if pool.exists():
        cards = {c["id"]: c for c in json.loads(pool.read_text())["cards"]}
        for label, cid, spot, i, op, thr in SPOT_ANCHORS:
            g = ((cards.get(cid) or {}).get("def") or {}).get(spot)
            got = g[i] if g and len(g) > i else None
            ok = got is not None and (got >= thr if op == ">=" else got <= thr)
            spot_anchors.append({"label": label, "expected": f"{op} {thr}", "got": got, "ok": ok})
        for spot in ("LF", "CF", "RF", "C", "1B", "2B", "3B", "SS"):
            v = [c["def"][spot][0] for c in cards.values() if c.get("pos") == spot and (c.get("pa") or 0) >= 400
                 and (c.get("def") or {}).get(spot) and c["def"][spot][0] is not None]
            spot_means[spot] = {"n": len(v), "mean": round(float(np.mean(v)), 1) if v else None}
    return {
        "player_season_positions": int(len(fs)), "source_rows_with_games": int(len(need)),
        "missing": [list(map(str, k)) for k in missing[:10]], "missing_count": int(len(missing)),
        "mismatches": mism, "anchors": anchors, "runs_sd_per_150_by_pos": spread,
        "spot_anchors": spot_anchors, "regular_grade_by_pos": spot_means,
    }


def audit(build: Path | None = None) -> int:
    d = build or latest_build()
    bat_src, pit_src, apps, fld = load.batting(), load.pitching(), load.appearances(), load.fielding()
    people_src, teams = load.people(), load.teams()
    bseas, pseas, pl = _read(d / "batting_seasons.csv"), _read(d / "pitching_seasons.csv"), _read(d / "player_seasons.csv")
    people_b = _read(d / "people.csv")

    pools = {}
    for name in ("prime_pool", "season_pool"):
        f = d / f"{name}.json"
        if f.exists():
            pools[name] = {c["id"] for c in json.loads(f.read_text())["cards"]}
    want_season = {f"{a}-{b}" for a, b in zip(pl.playerID, pl.yearID)}
    want_prime = {f"{a}-{b}" for a, b, pr in zip(pl.playerID, pl.yearID, pl.prime) if str(pr) == "True"}
    pool_cov = {
        "prime_pool_cards": len(pools.get("prime_pool", ())),
        "prime_missing": sorted(want_prime - pools.get("prime_pool", set()))[:20],
        "prime_missing_count": len(want_prime - pools.get("prime_pool", set())),
        "season_pool_cards": len(pools.get("season_pool", ())),
        "season_missing": sorted(want_season - pools.get("season_pool", set()))[:20],
        "season_missing_count": len(want_season - pools.get("season_pool", set())),
    }
    rep = {
        "dataset": d.name,
        "pools": pool_cov,
        "coverage": coverage(bat_src, pit_src, apps, fld, people_src, bseas, pseas, pl),
        "exactness": exactness(bat_src, pit_src, bseas, pseas),
        "reconciliation": reconcile(bat_src, pit_src, teams),
        "benchmarks": benchmarks(bat_src, pit_src),
        "fields": field_coverage(bseas, bat_src, people_b),
        "depth": depth(pl, apps, bseas, pseas),
        "ballparks": ballparks(d, teams),
        "nel_parks": nel_parks(d, teams, bat_src),
        "fielding": fielding_audit(d, fld),
        "ratings": ratings_audit(d),
    }
    (d / "audit.json").write_text(json.dumps(rep, indent=1, default=lambda o: None if isinstance(o, float) and np.isnan(o) else str(o)))
    md = render(rep)
    (REPO_ROOT / "docs" / "DATA_AUDIT.md").write_text(md)

    fails = []
    c = rep["coverage"]
    if c["playable_without_card_count"]:
        fails.append(f"{c['playable_without_card_count']} person-seasons with a PA or an out have no card")
    if pool_cov["prime_missing_count"]:
        fails.append(f"{pool_cov['prime_missing_count']} people have no card in the Prime pool, e.g. {pool_cov['prime_missing'][:3]}")
    if pool_cov["season_missing_count"]:
        fails.append(f"{pool_cov['season_missing_count']} seasons are missing from the season pool, e.g. {pool_cov['season_missing'][:3]}")
    if c["cards_without_source"]:
        fails.append(f"{c['cards_without_source']} cards have no source season")
    for side, res in rep["exactness"].items():
        for col, r in res.items():
            if r["mismatches"]:
                fails.append(f"{side} {col}: {r['mismatches']} seasons differ from the source stints")
    for b in rep["benchmarks"]:
        if not b["ok"]:
            fails.append(f"benchmark {b['label']}: expected {b['expected']}, got {b['got']}")
    bp = rep["ballparks"]
    if bp["hosting_parks_without_factors_count"]:
        fails.append(f"{bp['hosting_parks_without_factors_count']} parks that hosted logged games have no factors")
    if bp["park_seasons_used_without_factors"]:
        fails.append(f"{bp['park_seasons_used_without_factors']} park-seasons in Lahman HomeGames have no factors")
    for era, v in bp["lahman_agreement"].items():
        if v["corr"] is not None and v["corr"] < 0.6:
            fails.append(f"park factors {era}: correlation with Lahman {v['corr']} < 0.6")
    nl = rep["nel_parks"]
    # Regression gate. The neutral share is 24.7% on dataset d4e254bf: mostly 1905-1932 clubs whose
    # parks have no game data anywhere, for which neutral is the honest value.
    if nl["neutral_pa_share"] > 0.30:
        fails.append(f"Negro Leagues: {nl['neutral_pa_share']:.0%} of plate appearances have no park factor (gate 30%)")
    if nl["borrowed_in_mlb_leagues"]:
        fails.append(f"{nl['borrowed_in_mlb_leagues']} major-league team-seasons borrowed a park factor (all should have logged games)")
    if nl["borrowed_city_mismatch_count"]:
        fails.append(f"{nl['borrowed_city_mismatch_count']} borrowed park factors come from another city, e.g. {nl['borrowed_city_mismatches'][:3]}")
    rng = nl["season_mean_R_range"]
    if rng and (rng[0] < 0.97 or rng[1] > 1.03):
        fails.append(f"Negro Leagues park factors are not normalized within the league: season means {rng}")
    for a in nl["anchors"]:
        if not a["ok"]:
            fails.append(f"Negro Leagues park anchor {a['label']}: expected {a['expected']}, got {a['got']}")
    fa = rep["fielding"]
    if fa["missing_count"]:
        fails.append(f"{fa['missing_count']} fielding player-season-positions missing, e.g. {fa['missing'][:3]}")
    for col, n in fa["mismatches"].items():
        if n:
            fails.append(f"fielding {col}: {n} player-season-positions differ from the source")
    for a in fa["anchors"]:
        if not a["ok"]:
            fails.append(f"fielding anchor {a['label']}: expected {a['expected']}, got {a['got']}")
    for a in fa.get("spot_anchors", []):
        if not a["ok"]:
            fails.append(f"fielding spot anchor {a['label']}: expected {a['expected']}, got {a['got']}")
    for spot, v in fa.get("regular_grade_by_pos", {}).items():
        # Regulars (400+ PA) at a position grade about 50 there; part-time gloves pull the regulars a little above.
        if v["mean"] is not None and not 46 <= v["mean"] <= 56:
            fails.append(f"fielding: regulars at {spot} average {v['mean']}, not near 50")
    ra = rep["ratings"]
    for k, v in ra["correlations"].items():
        if v["rho"] < v["gate"]:
            fails.append(f"rating {k}: rank correlation with the real line {v['rho']} < {v['gate']}")
    for k, v in ra["spread"].items():
        if k == "stamina":
            continue
        for e, m in v["mean"].items():
            if abs(m - 50) > 3:
                fails.append(f"rating {k}: era {e} mean {m} is more than 3 from 50")
    for a in ra["anchors"]:
        if not a["ok"]:
            fails.append(f"rating anchor {a['label']}: expected {a['expected']}, got {a['got']}")
    h = ra["hands"]
    if h["no_bats"] or h["no_throws"]:
        fails.append(f"cards without handedness: {h['no_bats']} bats, {h['no_throws']} throws")
    if h["fielders_without_line"]:
        fails.append(f"{h['fielders_without_line']} cards miss a fielding line at a position they played 5+ games")
    for f in fails:
        print("AUDIT FAIL:", f)
    print(f"audit {'failed' if fails else 'passed'}: {d.name} (report: docs/DATA_AUDIT.md)")
    return 1 if fails else 0


def _pct(a: int, b: int) -> str:
    return f"{100 * a / b:.2f}%" if b else "n/a"


def render(rep: dict) -> str:
    c, x, r, f, dp = rep["coverage"], rep["exactness"], rep["reconciliation"], rep["fields"], rep["depth"]
    L = [
        "# Data audit",
        "",
        f"Generated by `python3 -m etl.prime_etl.cli audit` for dataset `{rep['dataset']}`.",
        "Do not edit by hand; rerun the audit after every build.",
        "",
        "## Coverage",
        "",
        "| | Count |",
        "|---|---:|",
        f"| People in the source | {c['people_in_source']:,} |",
        f"| People with at least one stat line | {c['people_with_any_line']:,} |",
        f"| People with a card | {c['people_with_card']:,} |",
        f"| People with a line but no card (never batted or recorded an out) | {c['people_line_but_no_card']:,} |",
        f"| Person-seasons in the source | {c['person_seasons_in_source']:,} |",
        f"| ...with a plate appearance or an out recorded | {c['person_seasons_playable']:,} |",
        f"| ...of those, with a card | {c['person_seasons_carded']:,} |",
        f"| Playable person-seasons without a card | **{c['playable_without_card_count']}** |",
        f"| Seasons with games but no PA and no outs (pinch runners, defensive subs, sacrifice-only) | {c['no_pa_no_out_seasons']:,} |",
        f"| Cards with no source season | {c['cards_without_source']} |",
        f"| Seasons covered | {c['first_year']}-{c['last_year']} |",
        f"| Prime pool cards (one per person) | {rep['pools']['prime_pool_cards']:,} (missing: {rep['pools']['prime_missing_count']}) |",
        f"| Season pool cards (every carded season) | {rep['pools']['season_pool_cards']:,} (missing: {rep['pools']['season_missing_count']}) |",
        "",
        "By league (Lahman codes; NA is the National Association, 1871-75; EAS, WES, IND, NAC and INT are",
        "independent Black clubs before 1920; NNL, ECL, ANL, EWL, NSL, NN2 and NAL are the Negro Leagues):",
        "",
        "| League | Person-seasons | With a card |",
        "|---|---:|---:|",
    ]
    for row in sorted(c["by_league"], key=lambda z: -z["person_seasons"]):
        L.append(f"| {row['lgID']} | {row['person_seasons']:,} | {int(row['carded']):,} |")
    L += [
        "",
        f"{c['people_with_no_line_count']} people in the source have no stat line at all (People.csv entries",
        "for managers, umpires and executives who never played).",
        "",
        "## Exactness: built seasons vs the sum of source stints",
        "",
        "| Table | Stat | Seasons checked | Mismatches |",
        "|---|---|---:|---:|",
    ]
    for side, res in x.items():
        for col, v in res.items():
            L.append(f"| {side} | {col} | {v['checked']:,} | {v['mismatches']} |")
    L += [
        "",
        "## Reconciliation: player lines vs club totals (Teams.csv)",
        "",
        "Checks the source against itself. Small differences are known inconsistencies between",
        "Lahman's club and player tables (corrections that reached one table and not the other);",
        "every one is within a few percent, and the built cards use the player lines.",
        "",
        "| Side | Leagues | Stat | Clubs | Exact | Within 1% |",
        "|---|---|---|---:|---:|---:|",
    ]
    worst = []
    for side, fams in r.items():
        for fam, cols in fams.items():
            for col, v in cols.items():
                L.append(f"| {side} | {'MLB' if fam == 'mlb' else 'Negro Leagues'} | {col} | {v['teams']:,} | {_pct(v['exact'], v['teams'])} | {_pct(v['within_1pct'], v['teams'])} |")
                if fam == "mlb":
                    for w in v["worst"][:1]:
                        worst.append((side, col, w))
    if worst:
        L += ["", "Largest MLB differences:", "", "| Side | Stat | Club | Players | Club total |", "|---|---|---|---:|---:|"]
        for side, col, w in worst:
            L.append(f"| {side} | {col} | {w['year']} {w['name']} | {w['players']:.0f} | {w['team_total']:.0f} |")
    L += ["", "## Benchmarks", "", "| Record | Expected | Built | |", "|---|---:|---:|---|"]
    for b in rep["benchmarks"]:
        L.append(f"| {b['label']} | {b['expected']:g} | {b['got']:g} | {'ok' if b['ok'] else '**FAIL**'} |")
    L += [
        "",
        "## Field coverage",
        "",
        "Share of at-bats whose line records the field. Where a field was never kept, cards impute it",
        "at the league rate (an unrecorded stat reads as average, never as zero).",
        "",
        "| Era | SO | HBP | SF | SH | CS | GIDP | IBB |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for era, v in f["share_of_AB_with_field_recorded"].items():
        L.append(f"| {era} | " + " | ".join(f"{v[k]:.0%}" for k in ["SO", "HBP", "SF", "SH", "CS", "GIDP", "IBB"]) + " |")
    L += [
        "",
        f"Carded people missing bats: {f['people_missing_bats']}, throws: {f['people_missing_throws']},",
        f"birth year: {f['people_missing_birth_year']}, last name: {f['people_missing_name']}.",
        "Unknown handedness is concentrated in the 1870s-1890s and the Negro Leagues; Retrosheet's",
        "biographical file has the same gaps, so the record itself is silent. The game shows these",
        "as \"?\" and the engine applies no platoon split to them.",
        "",
        "## Depth at candidate minimums",
        "",
        "Career games are all games played (Appearances), for people with a card.",
        "",
        "| Career games at least | People |",
        "|---:|---:|",
    ]
    for n, v in dp["career_games"].items():
        L.append(f"| {n} | {v:,} |")
    L += ["", "| Season filter | Seasons |", "|---|---:|"]
    for n, v in dp["seasons"].items():
        L.append(f"| {n} | {v:,} |")
    bp, fa = rep["ballparks"], rep["fielding"]
    L += [
        "## Ballparks",
        "",
        f"Catalog: {bp['parks_in_catalog']} parks. {bp['parks_hosting_logged_games']} hosted games in the Retrosheet logs and",
        f"{bp['parks_with_factors']} have park factors ({bp['park_seasons']:,} park-seasons; hosting parks without factors:",
        f"{bp['hosting_parks_without_factors_count']}; park-seasons in Lahman's home-games table without factors:",
        f"{bp['park_seasons_used_without_factors']}; explained code differences between the sources: {len(bp['code_differences'])}).",
        "",
        *[f"- {c['year']} {c['park']}: {c['why']}." for c in bp["code_differences"][:1] + bp["code_differences"][-1:]],
        "",
        "Factor source: " + ", ".join(f"{k} {v:,}" for k, v in bp["factor_source"].items()) + " park-seasons. \"runs\" means the",
        "logs have only final scores (all of the 1880s, most of the 1870s and 1890s): the run factor comes",
        "from scores and the outcome factors from how outcomes move with runs at parks with full box data.",
        "",
        f"{bp['never_logged_count']} catalog parks never appear in any Retrosheet game data.",
        "",
        "Agreement with Lahman's own park factors ((BPF + PPF) / 200), by team-season:",
        "",
        "| Era | Team-seasons | Correlation |",
        "|---|---:|---:|",
    ]
    for era, v in bp["lahman_agreement"].items():
        L.append(f"| {era} | {v['team_seasons']:,} | {v['corr']} |")
    nl = rep["nel_parks"]
    L += [
        "",
        "### Negro Leagues parks",
        "",
        f"{nl['park_seasons']:,} park-seasons across {nl['parks']} parks from Retrosheet's Negro Leagues game data, normalized",
        "within the Negro Leagues (games-weighted mean run factor in seasons with 10+ parks: " + (f"{nl['season_mean_R_range'][0]}-{nl['season_mean_R_range'][1]}" if nl["season_mean_R_range"] else "n/a") + "). Source: "
        + ", ".join(f"{k} {v:,}" for k, v in nl["source"].items()) + " (\"shared\" = regressed toward the MLB factor of a park both used).",
        "",
        "| Club-seasons covered by | Club-seasons | Share of Negro Leagues PA |",
        "|---|---:|---:|",
        *[f"| {k} | {v['team_seasons']:,} | {v['pa_share']:.1%} |" for k, v in nl["coverage"].items()],
        "",
        "\"borrowed\": no logged home games that season, so the club's home park (matched by name) lends its factor",
        "from the nearest season, regressed toward 1.0 by 0.85 per year. \"neutral\": no park could be matched.",
        "",
        *[f"- {a['label']}: expected {a['expected']}, got {a['got']} ({'ok' if a['ok'] else 'FAIL'})" for a in nl["anchors"]],
    ]
    L += [
        "",
        "## Fielding",
        "",
        f"{fa['player_season_positions']:,} player-season-positions rated; source rows with games: {fa['source_rows_with_games']:,};",
        f"missing: {fa['missing_count']}; games mismatches: {fa['mismatches']['G']}; chances mismatches: {fa['mismatches']['chances']}.",
        "",
        "| Anchor | Expected | Grade | |",
        "|---|---:|---:|---|",
    ]
    for a in fa["anchors"]:
        L.append(f"| {a['label']} | {a['expected']} | {a['got']} | {'ok' if a['ok'] else 'FAIL'} |")
    L += ["", "Spread of fielding runs per 150 games among regulars (SD): " + ", ".join(f"{k} {v}" for k, v in fa["runs_sd_per_150_by_pos"].items()) + ".",
          "Grades compare a fielder with qualified fielders at his position in his decade and the decades either side (D-137).", ""]
    ra = rep["ratings"]
    h = ra["hands"]
    L += [
        "## Ratings",
        "",
        "Each 20-80 rating against the real season it summarizes: the rank correlation, among regulars (300+ PA,",
        "400+ batters faced), between the rating and the real line's rate over the same league baseline the card",
        "uses. Ratings are built from regressed true-talent rates, so a short or fluky season agrees less; the gate",
        "is a floor, not a target. Speed is compared with steal attempts per PA (it also covers taking extra bases).",
        "",
        "| Rating | Side | Regulars | Rank corr. | Gate | |",
        "|---|---|---:|---:|---:|---|",
    ]
    for k, v in ra["correlations"].items():
        L.append(f"| {k} | {v['side']} | {v['n']:,} | {v['rho']} | {v['gate']} | {'ok' if v['rho'] >= v['gate'] else 'FAIL'} |")
    eras = list(next(iter(ra["spread"].values()))["mean"].keys())
    L += ["", "Mean (SD) of each rating among regulars by era. Every rating but stamina is relative to its own league,",
          "so each era should sit near 50 (gate: within 3). Stamina is absolute (outs per outing), so it falls as",
          "workloads fell.", "", "| Rating | " + " | ".join(eras) + " |", "|---|" + "---:|" * len(eras)]
    for k, v in ra["spread"].items():
        L.append(f"| {k} | " + " | ".join(f"{v['mean'][e]} ({v['sd'][e]})" for e in eras) + " |")
    L += ["", "| Anchor | Expected | Rating | |", "|---|---:|---:|---|"]
    for a in ra["anchors"]:
        L.append(f"| {a['label']} | {a['expected']} | {a['got']} | {'ok' if a['ok'] else 'FAIL'} |")
    L += [
        "",
        f"Handedness: {h['cards']:,} cards; {h['no_bats']} without bats, {h['no_throws']} without throws. "
        f"{h['estimated']:,} cards carry a hand the record never had, estimated from position and era and marked \"~\" (D-136).",
        f"Fielding: {h['fielders']:,} cards played 5+ games in the field; {h['fielders_without_line']} miss a line at a position they played 5+ games and "
        f"{h['fielders_without_grade']} have no grade. {h['cameos']:,} more played fewer than 5 games in the field. "
        f"{h['cameos_without_line']} cards have a game or a few at some position that the source's fielding table never recorded. {h['pitchers_with_line']:,} of "
        f"{h['pitchers']:,} pitcher cards show their real fielding line at P.",
        f"Known disagreements between the source's Appearances and Fielding tables (listed, not gated): {', '.join(h['source_disagreements']) or 'none'}.",
        "",
    ]
    return "\n".join(L)
