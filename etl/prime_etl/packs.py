"""Season replay packs for the validation harness.

One JSON file per season with everything needed to replay it game by game:
league contexts, park factors, team info, player cards, and the real schedule
with real starting lineups and starting pitchers from Retrosheet game logs.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from .contexts import OUTCOMES

PITCHER_BAT_REGRESS_PA = 100.0


def _r(x: float, nd: int = 6) -> float:
    return float(round(float(x), nd))


def _ctx_json(c: pd.Series) -> dict:
    def nz(v, default):
        return default if (v is None or (isinstance(v, float) and math.isnan(v))) else float(v)

    return {
        "year": int(c["year"]), "lg": c["lg"],
        "rates": [_r(c[f"r_{o}"]) for o in OUTCOMES],
        "pitRates": [_r(c[f"p_{o}"]) for o in OUTCOMES],
        "rPerG": _r(c["r_per_g"], 4),
        "sbPerPA": _r(c["sb_per_pa"]),
        "csPerPA": nz(c["cs_per_pa"], None) if not pd.isna(c["cs_per_pa"]) else None,
        "shPerPA": None if pd.isna(c["sh_per_pa"]) else _r(c["sh_per_pa"]),
        "gidpPerPA": None if pd.isna(c["gidp_per_pa"]) else _r(c["gidp_per_pa"]),
        "roePerBipOut": _r(c["roe_per_bipout"]),
        "wpPbBkPerPA": _r(c["wp_pb_bk_per_pa"]),
        "startOuts": _r(c["start_outs"], 3),
        "reliefOutsPerApp": _r(c["relief_outs_per_app"], 3),
        "cgRate": _r(c["cg_rate"], 4),
        "bfPerOut": _r(c["bf_per_out"], 4),
        "dh": bool(c["dh"]),
    }


def build_pack(
    year: int,
    gl: pd.DataFrame,
    teams: pd.DataFrame,
    ctx: pd.DataFrame,
    pf: pd.DataFrame,
    bcards: pd.DataFrame,
    bstints: pd.DataFrame,
    pcards: pd.DataFrame,
    pstints: pd.DataFrame,
    people: pd.DataFrame,
    pos: pd.DataFrame,
    pbat: pd.DataFrame,
    dataset_version: str,
) -> dict:
    g = gl[gl["year"] == year]
    t = teams[teams.yearID == year]
    # Only leagues covered by Retrosheet game logs that season (MLB); Negro Leagues use synthetic replays.
    gl_teams = set(g["home"]) | set(g["vis"])
    t = t[t.teamIDretro.isin(gl_teams)]
    lgs = sorted(t.lgID.unique())
    cy = ctx[ctx.year == year].set_index("lg")
    retro2lahman = dict(zip(people.retroID.dropna(), people.loc[people.retroID.notna(), "playerID"]))
    team_retro = dict(zip(t.teamIDretro, t.teamID))

    leagues = {}
    for lg in lgs:
        if lg in cy.index:
            row = cy.loc[lg].copy()
            row["lg"] = lg
            leagues[lg] = _ctx_json(row)
    # Pitcher batting baseline per league (with K imputed when unrecorded).
    for lg in leagues:
        row = pbat[(pbat.year == year) & (pbat.lg == lg)]
        c = cy.loc[lg]
        if len(row):
            rr = row.iloc[0]
            rates = {o: float(rr[f"pb_{o}"]) for o in OUTCOMES}
            if c["cov_SO"] < 0.95:
                k_share = c["r_K"] / (c["r_K"] + c["r_OUT"])
                tot = rates["K"] + rates["OUT"]
                rates["K"], rates["OUT"] = tot * k_share, tot * (1 - k_share)
            s = sum(rates.values())
            leagues[lg]["pitcherBatRates"] = [_r(rates[o] / s) for o in OUTCOMES]
        else:
            leagues[lg]["pitcherBatRates"] = leagues[lg]["rates"]

    # Parks used this season.
    py = pf[pf.year == year].set_index("park")
    parks = {}
    for park in sorted(g["park"].unique()):
        if park in py.index:
            r = py.loc[park]
            parks[park] = {"pf": [_r(r[f"pf_{o}"], 4) for o in OUTCOMES], "pfR": _r(r["pf_R"], 4), "games": int(r["games"])}
        else:
            parks[park] = {"pf": [1.0] * len(OUTCOMES), "pfR": 1.0, "games": 0}

    # Teams.
    teams_out = {}
    lg_e = t.groupby("lgID").apply(lambda d: d.E.sum() / d.G.sum(), include_groups=False).to_dict()
    bst_y = bstints[bstints.yearID == year]
    for r in t.itertuples(index=False):
        tb = bst_y[bst_y.teamID == r.teamID]
        pa = float(tb["PAr"].sum() + tb["SH"].sum())
        teams_out[r.teamIDretro] = {
            "lahmanId": r.teamID, "lg": r.lgID, "name": r.name, "G": int(r.G), "W": int(r.W), "L": int(r.L),
            "R": int(r.R), "RA": int(r.RA),
            "errFactor": _r((r.E / r.G) / lg_e.get(r.lgID, r.E / r.G), 4) if r.G else 1.0,
            "shPerPA": _r(tb["SH"].sum() / pa) if pa > 0 else 0.0,
            "park": None,
        }
    hp = g.groupby(["home", "park"]).size().rename("n").reset_index().sort_values("n", ascending=False).drop_duplicates("home")
    for r in hp.itertuples(index=False):
        if r.home in teams_out:
            teams_out[r.home]["park"] = r.park

    # Players appearing for this season's teams.
    lg_set = set(lgs)
    bcy = bcards[(bcards.yearID == year)]
    pcy = pcards[(pcards.yearID == year)]
    ppl = people.set_index("playerID")
    posy = pos[pos.yearID == year].set_index("playerID")
    pst_y = pstints[pstints.yearID == year]

    players = {}
    for r in bcy.itertuples(index=False):
        d = r._asdict()
        pr = ppl.loc[r.playerID] if r.playerID in ppl.index else None
        if r.lgID not in leagues:
            continue
        is_p = r.playerID in posy.index and posy.loc[r.playerID, "pos"] == "P"
        rates = np.array([d[f"rate_{o}"] for o in OUTCOMES])
        base = np.array([d[f"base_{o}"] for o in OUTCOMES])
        if is_p:
            lg = r.lgID
            pbr = np.array(leagues.get(lg, {}).get("pitcherBatRates", leagues[lgs[0]]["rates"]))
            lgr = np.array(leagues.get(lg, leagues[lgs[0]])["rates"])
            # Express pitcher hitting vs the league, regressed toward typical pitcher hitting.
            w = r.PAr / (r.PAr + PITCHER_BAT_REGRESS_PA)
            rates = w * rates + (1 - w) * pbr * (base / np.where(lgr > 0, lgr, 1))
            rates = rates / rates.sum()
        gidp_rate = None
        cl = cy.loc[r.lgID] if r.lgID in cy.index else None
        if cl is not None and not pd.isna(cl["gidp_per_pa"]) and cl["gidp_per_pa"] > 0 and r.PAr > 0:
            raw = (r.GIDP / r.PAr) / cl["gidp_per_pa"]
            rel = r.PAr / (r.PAr + 300)
            gidp_rate = _r(1 + (raw - 1) * rel, 3)
        players[r.playerID] = {
            "name": f"{pr['nameFirst']} {pr['nameLast']}" if pr is not None else r.playerID,
            "bats": (pr["bats"] if pr is not None and isinstance(pr["bats"], str) else "R"),
            "throws": (pr["throws"] if pr is not None and isinstance(pr["throws"], str) else "R"),
            "pos": posy.loc[r.playerID, "pos"] if r.playerID in posy.index else None,
            "bat": {
                "rates": [_r(x) for x in rates], "base": [_r(x) for x in base], "pa": _r(r.PAr, 1),
                "speed": _r(r.speed, 3), "sbAtt": _r(r.sb_att_rate, 4), "sbSucc": _r(r.sb_success, 4),
                "gidp": gidp_rate,
            },
            "actualBat": {
                "PA": _r(r.PA, 0), "AB": _r(r.AB, 0), "H": _r(r.H, 0), "2B": _r(r.n_2B, 0), "3B": _r(r.n_3B, 0),
                "HR": _r(r.n_HR, 0), "BB": _r(r.n_BB, 0), "HBP": _r(r.n_HBP, 1), "SO": None if r.K_missing else _r(r.n_K, 0),
                "SF": _r(r.SF, 0), "SH": _r(r.SH, 0), "SB": _r(r.SB, 0), "CS": _r(r.CS, 0), "R": _r(r.R, 0),
            },
        }
    for r in pcy.itertuples(index=False):
        if r.lgID not in leagues:
            continue
        d = r._asdict()
        pl = players.setdefault(r.playerID, {
            "name": r.playerID, "bats": "R", "throws": "R", "pos": "P", "bat": None, "actualBat": None,
        })
        pr = ppl.loc[r.playerID] if r.playerID in ppl.index else None
        if pr is not None:
            pl["name"] = f"{pr['nameFirst']} {pr['nameLast']}"
            pl["throws"] = pr["throws"] if isinstance(pr["throws"], str) else "R"
            pl["bats"] = pr["bats"] if isinstance(pr["bats"], str) else "R"
        pl["pit"] = {
            "rates": [_r(d[f"rate_{o}"]) for o in OUTCOMES], "base": [_r(d[f"base_{o}"]) for o in OUTCOMES],
            "bf": _r(r.BF, 1), "g": int(r.G), "gs": int(r.GS), "sv": int(r.SV), "gf": int(r.GF),
            "startOuts": None if pd.isna(r.start_outs) else _r(r.start_outs, 2),
            "reliefOuts": None if pd.isna(r.relief_outs) else _r(r.relief_outs, 2),
            "bfPerOut": _r(r.BF / max(r.IPouts, 1), 4),
        }
        pl["actualPit"] = {
            "IPouts": int(r.IPouts), "BF": _r(r.BF, 0), "H": int(r.H), "R": int(r.R), "ER": int(r.ER), "HR": int(r.HR),
            "BB": int(r.BB), "SO": int(r.SO), "HBP": int(r.HBP), "G": int(r.G), "GS": int(r.GS), "W": int(r.W), "L": int(r.L), "SV": int(r.SV),
        }

    # Rosters with team-specific usage (for bullpen targeting and bench).
    rosters = {}
    lahman2retro = {v: k for k, v in team_retro.items()}
    for tid, grp in bst_y.groupby("teamID"):
        rt = lahman2retro.get(tid)
        if rt is None:
            continue
        rosters.setdefault(rt, {"batters": [], "pitchers": []})
        rosters[rt]["batters"] = [[p, _r(pa, 0)] for p, pa in zip(grp.playerID, grp.PAr)]
    for tid, grp in pst_y.groupby("teamID"):
        rt = lahman2retro.get(tid)
        if rt is None:
            continue
        rosters.setdefault(rt, {"batters": [], "pitchers": []})
        rosters[rt]["pitchers"] = [
            {"id": p, "g": int(gg), "gs": int(gs), "outs": int(o), "sv": int(sv), "gf": int(gf)}
            for p, gg, gs, o, sv, gf in zip(grp.playerID, grp.G, grp.GS, grp.IPouts, grp.SV, grp.GF)
        ]

    # Games.
    games = []
    missing_ids: set[str] = set()

    def pid(x: str) -> str | None:
        if not x:
            return None
        p = retro2lahman.get(x)
        if p is None:
            missing_ids.add(x)
        return p

    for r in g.itertuples(index=False):
        d = r._asdict()
        vl = [[pid(d[f"v_l{i}_id"]), d[f"v_l{i}_pos"]] for i in range(1, 10)]
        hl = [[pid(d[f"h_l{i}_id"]), d[f"h_l{i}_pos"]] for i in range(1, 10)]
        lineups_ok = all(p and pos_ for p, pos_ in vl + hl)
        outs = int(d["length_outs"]) if not pd.isna(d["length_outs"]) else None
        game = {
            "date": d["date"], "num": int(d["game_num"]) if not pd.isna(d["game_num"]) else 0,
            "v": r.vis, "h": r.home, "park": r.park,
            "vs": int(r.vis_score), "hs": int(r.home_score), "outs": outs,
            "vsp": pid(d["v_sp_id"]), "hsp": pid(d["h_sp_id"]),
            "dh": any(pos_ == "10" for _, pos_ in vl + hl),
        }
        if lineups_ok:
            game["vl"] = [[p, int(pos_)] for p, pos_ in vl]
            game["hl"] = [[p, int(pos_)] for p, pos_ in hl]
        games.append(game)

    return {
        "schema": 1,
        "dataset": dataset_version,
        "year": year,
        "outcomes": OUTCOMES,
        "leagues": leagues,
        "parks": parks,
        "teams": teams_out,
        "players": players,
        "rosters": rosters,
        "games": games,
        "notes": {"unmappedRetroIds": sorted(missing_ids)},
        "attribution": ATTRIBUTION_SHORT,
    }


ATTRIBUTION_SHORT = (
    "Derived from the Lahman Baseball Database (SABR, CC BY-SA 3.0) and Retrosheet game logs. "
    "The information used here was obtained free of charge from and is copyrighted by Retrosheet. "
    "Interested parties may contact Retrosheet at www.retrosheet.org."
)
