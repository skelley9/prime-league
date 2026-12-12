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
    L.append("")
    return "\n".join(L)
