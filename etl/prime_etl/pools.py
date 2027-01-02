"""Draft pools and the team-season index.

- prime_pool.json: one true-talent card per person (the Prime season).
- season_pool.json: every carded person-season ("Any season" mode, team filters).
- teams.json: every club-season, with record, finish and search aliases, so a
  query like "1986 red sox" resolves to a real roster.

Every card carries what drafting needs: the card the sim uses (rates against a
baseline), the real line (for display), team stints, games by position, and
`g162`, games played scaled to a 162-game schedule. Minimums are expressed in
g162 so short schedules (the National Association, the Negro Leagues) are not
cut by a raw games count.
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd

from .contexts import OUTCOMES

POSITIONS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH", "P"]
APP_POS = {"C": "G_c", "1B": "G_1b", "2B": "G_2b", "3B": "G_3b", "SS": "G_ss", "LF": "G_lf", "CF": "G_cf", "RF": "G_rf", "DH": "G_dh", "P": "G_p"}


def _r(x, sig: int = 6):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if not np.isfinite(x) else float(f"{x:.{sig}g}")


def _i(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if not np.isfinite(x) else int(round(x))


def _name(first, last) -> str:
    return " ".join(str(v) for v in (first, last) if isinstance(v, str) and v.strip())


def _clean(v):
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        return [_clean(x) for x in v]
    if isinstance(v, float) and not np.isfinite(v):
        return None
    return v


def season_context(apps: pd.DataFrame, sched: pd.DataFrame) -> pd.DataFrame:
    """Per person-season: g162, stints [(team, lg, G)] and games by position."""
    a = apps.merge(sched.rename(columns={"yearID": "yearID", "lgID": "lgID"}), on=["yearID", "lgID"], how="left")
    a["sched_g"] = a["sched_g"].fillna(a.groupby(["yearID", "lgID"]).G_all.transform("max")).clip(lower=1)
    a["g162"] = a["G_all"].fillna(0) / a["sched_g"] * 162
    for p, c in APP_POS.items():
        a[c] = pd.to_numeric(a[c], errors="coerce").fillna(0)
    rows = {}
    for (pid, yr), g in a.groupby(["playerID", "yearID"], sort=False):
        pos = {p: int(g[c].sum()) for p, c in APP_POS.items()}
        rows[(pid, yr)] = {
            "g162": min(float(g["g162"].sum()), 162.0),
            "stints": [[t, l, int(n)] for t, l, n in zip(g.teamID, g.lgID, g.G_all.fillna(0))],
            "posG": {p: n for p, n in pos.items() if n > 0},
        }
    return rows


_FIELD = ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH")


def _pos(pos, posG: dict, batted: bool) -> str:
    """Primary position, always one of C 1B 2B 3B SS LF CF RF DH P. Generic "OF"
    (no LF/CF/RF split recorded) becomes the most-played outfield spot; a
    missing Appearances row falls back to games by position, then DH or P."""
    if isinstance(pos, str) and pos in _FIELD + ("P",):
        return pos
    if pos == "OF":
        of = {k: posG.get(k, 0) for k in ("LF", "CF", "RF")}
        return max(of, key=of.get) if any(of.values()) else "LF"
    if posG:
        return max(posG, key=posG.get)
    return "DH" if batted else "P"


BAT_EXTRA = ["G", "CS", "HBP", "SH", "SF", "IBB", "GIDP"]
PIT_EXTRA = ["CG", "SHO", "GF", "R", "ER", "WP", "HBP", "BK", "BFP", "IBB"]


def _sum_or_none(g: pd.Series):
    v = pd.to_numeric(g, errors="coerce")
    return None if v.isna().all() else float(v.sum())


def raw_extras(bat_raw: pd.DataFrame | None, pit_raw: pd.DataFrame | None) -> tuple[dict, dict, dict, dict]:
    """Counting stats the sim cards don't need but a GM wants (CS, HBP, SF, GIDP;
    CG, SHO, WP, BF ...), summed over a season's stints, plus league baselines
    for OPS+, ERA+ and FIP. A column a league never recorded stays missing."""
    bx, px, lb, lp = {}, {}, {}, {}
    if bat_raw is not None:
        b = bat_raw.copy()
        for c in BAT_EXTRA + ["AB", "H", "2B", "3B", "HR", "BB"]:
            b[c] = pd.to_numeric(b[c], errors="coerce")
        agg = b.groupby(["playerID", "yearID"])[BAT_EXTRA].agg(lambda g: _sum_or_none(g))
        bx = agg.to_dict("index")
        t = b.fillna({"HBP": 0, "SF": 0}).groupby(["yearID", "lgID"])[["AB", "H", "2B", "3B", "HR", "BB", "HBP", "SF"]].sum()
        for (yr, lg), r in t.iterrows():
            tb = r.H + r["2B"] + 2 * r["3B"] + 3 * r.HR
            den = r.AB + r.BB + r.HBP + r.SF
            if r.AB > 0 and den > 0:
                lb[(int(yr), lg)] = ((r.H + r.BB + r.HBP) / den, tb / r.AB)
    if pit_raw is not None:
        q = pit_raw.copy()
        for c in PIT_EXTRA + ["IPouts", "HR", "BB", "SO"]:
            q[c] = pd.to_numeric(q[c], errors="coerce")
        agg = q.groupby(["playerID", "yearID"])[PIT_EXTRA].agg(lambda g: _sum_or_none(g))
        px = agg.to_dict("index")
        t = q.fillna({"HBP": 0}).groupby(["yearID", "lgID"])[["ER", "IPouts", "HR", "BB", "HBP", "SO"]].sum()
        for (yr, lg), r in t.iterrows():
            ip = r.IPouts / 3
            if ip > 0:
                era = 9 * r.ER / ip
                lp[(int(yr), lg)] = (era, era - (13 * r.HR + 3 * (r.BB + r.HBP) - 2 * r.SO) / ip)
    return bx, px, lb, lp


def _bio(r) -> dict:
    """Birthplace ("Baltimore, MD" or "Havana, Cuba"), height in inches, weight in pounds, debut year."""
    out = {}
    city, state, country = (getattr(r, k, None) for k in ("birthCity", "birthState", "birthCountry"))
    ok = lambda v: isinstance(v, str) and v.strip()
    if ok(city) or ok(country):
        where = city if ok(city) else ""
        tail = state if ok(country) and country == "USA" and ok(state) else (country if ok(country) else "")
        out["born"] = ", ".join(x for x in (where, tail) if x)
    for k, key in (("height", "ht"), ("weight", "wt")):
        v = _i(getattr(r, k, None))
        if v:
            out[key] = v
    d = getattr(r, "debut", None)
    if ok(d) and d[:4].isdigit():
        out["debut"] = int(d[:4])
    return out


def card(r, b: dict, p: dict, extra: dict, sig: int, raw=None) -> dict:
    key = (r.playerID, r.yearID)
    ex = extra.get(key, {})
    birth = r.birthYear if isinstance(r.birthYear, (int, float)) and np.isfinite(r.birthYear) else None
    c = {
        "id": f"{r.playerID}-{r.yearID}", "person": r.playerID, "year": int(r.yearID),
        "name": _name(r.nameFirst, r.nameLast),
        # Hands never recorded are estimated from position and era (D-136, `hands.py`)
        # and flagged in "handEst"; "?" only if even that is missing.
        "bats": r.bats if isinstance(r.bats, str) else "?",
        "throws": r.throws if isinstance(r.throws, str) else "?",
        "pos": _pos(r.pos, ex.get("posG", {}), key in b), "lg": r.lgID,
        "age": int(r.yearID - birth) if birth else None,
        "war": _r(r.prime_value, 4), "salary": _r(r.salary_m, 4),
        # The two sides of "war", so a hitter's few mound innings don't make him a closer.
        "batWar": _r(r.bat_component / r.runs_per_win, 4), "pitWar": _r(r.pit_component / r.runs_per_win, 4),
        "ovr": None if pd.isna(r.rt_overall) else int(r.rt_overall), "twoWay": bool(r.two_way),
        "g162": _r(ex.get("g162"), 4), "stints": ex.get("stints", []), "posG": ex.get("posG", {}),
    }
    if ex.get("spot"):
        # Where he batted when he started (D-208, `lineups.py`): 3 for a regular who hit third, 4.4 for a fill-in between fourth and fifth.
        c["spot"] = ex["spot"]
    bio = _bio(r)
    if bio:
        c["bio"] = bio
    he = getattr(r, "hand_est", "")
    if isinstance(he, str) and he:
        c["handEst"] = he
    if ex.get("fld"):
        # The real fielding line by position: [G, PO, A, E, DP] (+ [PB, SB, CS] for catchers where kept), D-136.
        c["fld"] = ex["fld"]
    if ex.get("def"):
        # Fielding grades by position: [defense, range, hands, arm] on the 20-80 scale (null = not rated there), D-090.
        c["def"] = ex["def"]
        c["fldRuns"] = _r(ex.get("fldRuns"), 3)
    x = b.get(key)
    if x is not None and x["PAr"] > 0:
        c["team"] = x["teams"]
        c["pa"] = _i(x["PA"])
        ab, h = float(x["AB"]), float(x["H"])
        on = h + float(x["n_BB"]) + float(x["n_HBP"])
        tb = float(x["n_1B"]) + 2 * float(x["n_2B"]) + 3 * float(x["n_3B"]) + 4 * float(x["n_HR"])
        c["line"] = {
            "ab": _i(ab), "h": _i(h), "2b": _i(x["n_2B"]), "3b": _i(x["n_3B"]), "hr": _i(x["n_HR"]), "r": _i(x["R"]),
            "rbi": _i(x["RBI"]), "bb": _i(x["n_BB"]), "so": None if bool(x.get("K_missing", False)) else _i(x["n_K"]),
            "sb": _i(x["SB"]), "avg": _r(h / ab, 3) if ab else None,
            "obp": _r(on / max(float(x["PAr"]), 1), 3), "slg": _r(tb / ab, 3) if ab else None,
        }
        if raw:
            bx, lb = raw[0].get(key, {}), raw[2].get((int(r.yearID), r.lgID))
            for k in BAT_EXTRA:
                if bx.get(k) is not None:
                    c["line"][k.lower()] = _i(bx[k])
            ln = c["line"]
            if lb and ln.get("obp") is not None and ln.get("slg") is not None:
                # League-adjusted (not park-adjusted) OPS+: 100 is league average.
                ln["opsPlus"] = _i(100 * (ln["obp"] / lb[0] + ln["slg"] / lb[1] - 1))
        c["bat"] = {
            "rates": [_r(x[f"card_{o}"], sig) for o in OUTCOMES], "base": [_r(x[f"base_{o}"], sig) for o in OUTCOMES],
            "speed": _r(x["speed"], 4) or 0.0, "sbAtt": _r(x["sb_att_rate"], 4) or 0.0, "sbSucc": _r(x["sb_success"], 4) or 0.68,
            "ratings": {k: (None if pd.isna(x[f"rt_{k}"]) else int(x[f"rt_{k}"])) for k in ["contact", "power", "eye", "avoid_k", "speed"]},
        }
    x = p.get(key)
    # Pitchers who faced batters without retiring one (an infinite ERA) still get a card.
    if x is not None and (x["IPouts"] > 0 or x["BF"] > 0):
        c.setdefault("team", x["teams"])
        c["ip"] = _r(x["IPouts"] / 3, 4)
        ip = float(x["IPouts"]) / 3
        c["pline"] = {
            "g": _i(x["G"]), "gs": _i(x["GS"]), "w": _i(x["W"]), "l": _i(x["L"]), "sv": _i(x["SV"]),
            "so": _i(x["SO"]), "bb": _i(x["BB"]), "hr": _i(x["HR"]), "h": _i(x["H"]),
            "era": _r(float(x["ER"]) * 9 / ip, 3) if ip else None,
        }
        if raw:
            px, lp = raw[1].get(key, {}), raw[3].get((int(r.yearID), r.lgID))
            pl = c["pline"]
            for k in PIT_EXTRA:
                if px.get(k) is not None:
                    pl["bf" if k == "BFP" else k.lower()] = _i(px[k])
            if lp and ip > 0:
                hbp = pl.get("hbp") or 0
                fip = (13 * float(x["HR"]) + 3 * (float(x["BB"]) + hbp) - 2 * float(x["SO"])) / ip + lp[1]
                pl["fip"] = _r(fip, 3)
                if pl.get("era"):
                    # League-adjusted (not park-adjusted) ERA+.
                    pl["eraPlus"] = _i(100 * lp[0] / pl["era"])
        c["pit"] = {
            "rates": [_r(x[f"card_{o}"], sig) for o in OUTCOMES], "base": [_r(x[f"base_{o}"], sig) for o in OUTCOMES],
            "startOuts": None if pd.isna(x["start_outs"]) else _r(x["start_outs"], 4),
            "reliefOuts": None if pd.isna(x["relief_outs"]) else _r(x["relief_outs"], 4),
            "bfPerOut": _r(x["bf_per_out"], 4) if not pd.isna(x["bf_per_out"]) else 1.4,
            "ratings": {k: (None if pd.isna(x[f"rt_{k}"]) else int(x[f"rt_{k}"])) for k in ["stuff", "control", "hr_avoid", "contact_mgmt", "stamina"]},
        }
    return c


def _finite(c: dict) -> bool:
    for side in ("bat", "pit"):
        if side in c and any(v is None for v in c[side]["rates"] + c[side]["base"]):
            return False
    return c["war"] is not None and c["salary"] is not None and ("bat" in c or "pit" in c)


def build_pools(ps, bval, pval, ppl, apps, sched, defense=None, bat_raw=None, pit_raw=None, spots=None) -> tuple[dict, dict]:
    """(prime_pool, season_pool) as JSON-ready dicts. `defense`: fielding.season_summary rows. `spots`: lineups.usual_spots.
    `bat_raw`/`pit_raw`: Lahman Batting/Pitching for the full display lines and OPS+/ERA+/FIP."""
    extra = season_context(apps, sched)
    raw = raw_extras(bat_raw, pit_raw) if bat_raw is not None or pit_raw is not None else None
    if defense is not None:
        for r in defense.itertuples(index=False):
            ex = extra.setdefault((r.playerID, r.yearID), {})
            if isinstance(r.def_grades, dict):
                ex["def"] = r.def_grades
            if pd.notna(r.fld_runs):
                ex["fldRuns"] = float(r.fld_runs)
            if isinstance(getattr(r, "fld_lines", None), dict) and r.fld_lines:
                ex["fld"] = r.fld_lines
    if spots is not None:
        for r in spots.itertuples(index=False):
            extra.setdefault((r.playerID, r.yearID), {})["spot"] = float(r.spot)
    bio_cols = [c for c in ("birthCity", "birthState", "birthCountry", "height", "weight", "debut", "hand_est") if c in ppl.columns]
    ps = ps.merge(ppl[["playerID", "nameFirst", "nameLast", "bats", "throws", "birthYear"] + bio_cols], on="playerID", how="left")
    ps["birthYear"] = pd.to_numeric(ps["birthYear"], errors="coerce")
    b = bval.drop_duplicates(["playerID", "yearID"]).set_index(["playerID", "yearID"]).to_dict("index")
    p = pval.drop_duplicates(["playerID", "yearID"]).set_index(["playerID", "yearID"]).to_dict("index")
    career, clubs, first = {}, {}, {}
    for k, v in extra.items():
        if "stints" not in v:
            continue
        career[k[0]] = career.get(k[0], 0.0) + v["g162"]
        first[k[0]] = min(first.get(k[0], 9999), int(k[1]))
        for team, _lg, _g in v["stints"]:
            clubs.setdefault(k[0], []).append([int(k[1]), team])

    def make(rows, sig, with_clubs):
        out, bad = [], []
        for r in rows.itertuples(index=False):
            c = card(r, b, p, extra, sig, raw)
            c["careerG162"] = _r(career.get(r.playerID, 0.0), 4)
            # Lahman's debut is the first major-league game; a Negro Leagues or
            # pre-1920 Black-baseball career can start earlier in our data.
            if r.playerID in first:
                bio = c.setdefault("bio", {})
                bio["debut"] = min(bio.get("debut", 9999), first[r.playerID])
            if with_clubs:
                # Every club-season of the career, so "1986 red sox" finds a
                # Prime card whose best season came elsewhere.
                c["clubs"] = sorted(clubs.get(r.playerID) or [[int(r.yearID), t] for t, _l, _g in c["stints"]])
            (out if _finite(c) else bad).append(c)
        return [_clean(c) for c in out], bad

    prime, bad_p = make(ps[ps["prime"]], 6, True)
    season, bad_s = make(ps, 5, False)
    for name, bad in (("prime", bad_p), ("season", bad_s)):
        if bad:
            print(f"{name} pool: dropping {len(bad)} cards with missing rates, e.g. {[c['id'] for c in bad[:3]]}", file=sys.stderr)
    return {"outcomes": OUTCOMES, "cards": prime}, {"outcomes": OUTCOMES, "cards": season}


def teams_index(teams: pd.DataFrame, franchises: pd.DataFrame, ctx: pd.DataFrame, season_cards: list[dict], bosses: pd.DataFrame | None = None) -> dict:
    """Every club-season with its record and finish, how many carded players
    appeared for it, and who managed it for most of the season (D-208)."""
    boss = {} if bosses is None else {(int(y), t): m for y, t, m in zip(bosses["year"], bosses["team_retro"], bosses["manager"])}
    fr = franchises.set_index("franchID")["franchName"].to_dict()
    roster = {}
    for c in season_cards:
        for team, lg, _g in c.get("stints", []):
            roster.setdefault((c["year"], team), 0)
            roster[(c["year"], team)] += 1
    rows = []
    for r in teams.itertuples(index=False):
        rows.append(_clean({
            "year": int(r.yearID), "id": r.teamID, "lg": r.lgID, "div": r.divID if isinstance(r.divID, str) else None,
            "name": r.name, "franch": r.franchID, "franchName": fr.get(r.franchID),
            "w": _i(r.W), "l": _i(r.L), "rank": _i(r.Rank),
            "won": {
                "div": r.DivWin == "Y", "wc": r.WCWin == "Y", "pennant": r.LgWin == "Y", "ws": r.WSWin == "Y",
            },
            "park": r.park if isinstance(r.park, str) else None,
            "br": r.teamIDBR if isinstance(r.teamIDBR, str) else None,
            "retro": r.teamIDretro if isinstance(r.teamIDretro, str) else None,
            "mgr": boss.get((int(r.yearID), r.teamIDretro)),
            "players": roster.get((int(r.yearID), r.teamID), 0),
        }))
    return {"teams": rows}
