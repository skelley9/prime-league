"""Fielding: runs saved and 20-80 defense grades by position (D-090).

Lahman's fielding table has putouts, assists, errors and double plays for every
season (Negro Leagues included), innings for most of them, and catchers'
stolen bases, caught stealing and passed balls for 1871-1909 and 1960 on.
There is no play-by-play zone data before the 2000s, so this is a
range-factor method with context and regression, in the spirit of Total Zone
and Defensive Regression Analysis, not a substitute for either:

  exposure   defensive outs at the position (InnOuts; where missing, games x
             the position's typical outs per game in that decade).
  range      plays made (PO + A; assists only at 1B, since a first baseman's
             putouts are mostly catching throws) minus what an average fielder
             at the position in that league-season makes over the same
             exposure, scaled by the team's balls-in-play rate (a strikeout
             staff leaves fewer plays to make). Not rated for catchers.
  hands      errors saved: chances x league error rate - errors.
  arm        outfield assists above league; for catchers, runners caught
             above league caught-stealing rate on the same attempts, plus
             passed balls saved.
  double     double plays turned above league (2B, SS, 3B, 1B).

Runs per event: range 0.30, errors 0.50, outfield assists 0.45, caught
stealing 0.60, passed balls 0.27, double plays 0.35. A hit turned into an out
is worth about 0.75 runs, but range factor credits plays a neighbor could
have made and positioning; 0.30 sets the spread of range runs among regulars
at shortstop and center field to about 9 runs per 150 games, the spread that
zone-based systems find.

True talent: each component's rate is regressed like the hitting cards,
toward the player's own seasons at the position within three years
(weight 0.7^gap) and then toward league average with a constant k in
exposure units, so a hot month at shortstop is not a Gold Glove.
Grades: runs per 4,050 outs (150 games), on the 20-80 scale among
qualified fielders at that position (2,000+ outs in the season) from the
same decade and the decades either side (D-137), 50 = average, 10 points =
one standard deviation.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

POSITIONS = ["C", "1B", "2B", "3B", "SS", "OF"]
RUNS = {"range": 0.30, "hands": 0.50, "of_arm": 0.45, "cs": 0.60, "pb": 0.27, "dp": 0.35}
# Regression constants (exposure units: defensive outs; catcher arm: steal attempts; hands: chances).
K_RANGE, K_HANDS, K_ARM, K_CS, K_DP = 4000.0, 900.0, 5000.0, 250.0, 5000.0
PER = 4050.0  # outs in 150 games
QUALIFY_OUTS = 2000.0


def _exposure(f: pd.DataFrame) -> pd.Series:
    """Defensive outs: InnOuts, or games x the decade's typical outs per game at the position."""
    f = f.copy()
    f["dec"] = (f["yearID"] // 10) * 10
    have = f[f["InnOuts"].notna() & (f["G"] > 0)]
    per_g = (have.groupby(["dec", "POS"])["InnOuts"].sum() / have.groupby(["dec", "POS"])["G"].sum()).rename("opg")
    overall = (have.groupby("POS")["InnOuts"].sum() / have.groupby("POS")["G"].sum()).rename("opg_all")
    f = f.join(per_g, on=["dec", "POS"]).join(overall, on="POS")
    est = f["G"] * f["opg"].fillna(f["opg_all"])
    return f["InnOuts"].where(f["InnOuts"].notna() & (f["InnOuts"] > 0), est).fillna(0.0)


def fielding_runs(fld: pd.DataFrame, teams: pd.DataFrame) -> pd.DataFrame:
    """Per player-season-position: exposure, raw component events above average, and their runs."""
    f = fld[fld["POS"].isin(POSITIONS)].copy()
    for c in ["G", "PO", "A", "E", "DP", "PB", "SB", "CS"]:
        f[c] = pd.to_numeric(f[c], errors="coerce")
    f[["G", "PO", "A", "E", "DP"]] = f[["G", "PO", "A", "E", "DP"]].fillna(0)
    f["outs"] = _exposure(f)
    f = f[f["outs"] > 0]
    f["plays"] = np.where(f["POS"].eq("1B"), f["A"], f["PO"] + f["A"])
    f["chances"] = f["PO"] + f["A"] + f["E"]

    # Team balls-in-play context: share of the team's outs that are not strikeouts, vs its league.
    t = teams[["yearID", "lgID", "teamID", "IPouts", "SOA"]].copy()
    t["bip"] = (t["IPouts"] - t["SOA"].fillna(0)) / t["IPouts"].clip(lower=1)
    lgb = t.groupby(["yearID", "lgID"])["bip"].mean().rename("lg_bip")
    t = t.join(lgb, on=["yearID", "lgID"])
    t["bip_ctx"] = (t["bip"] / t["lg_bip"]).where(t["SOA"].notna(), 1.0).fillna(1.0)
    f = f.merge(t[["yearID", "teamID", "bip_ctx"]], on=["yearID", "teamID"], how="left")
    f["bip_ctx"] = f["bip_ctx"].fillna(1.0)

    # League-season-position rates.
    key = ["yearID", "lgID", "POS"]
    lg = f.groupby(key)[["outs", "plays", "chances", "E", "A", "DP", "PB"]].sum()
    lg_rates = pd.DataFrame({
        "lg_plays": lg["plays"] / lg["outs"],
        "lg_err": lg["E"] / lg["chances"].clip(lower=1),
        "lg_a": lg["A"] / lg["outs"],
        "lg_dp": lg["DP"] / lg["outs"],
        "lg_pb": lg["PB"] / lg["outs"],
    })
    cs = f[f["POS"].eq("C") & f["SB"].notna() & f["CS"].notna()]
    lg_cs = (cs.groupby(["yearID", "lgID"])["CS"].sum() / (cs.groupby(["yearID", "lgID"])["SB"].sum() + cs.groupby(["yearID", "lgID"])["CS"].sum()).clip(lower=1)).rename("lg_cs")
    f = f.join(lg_rates, on=key).join(lg_cs, on=["yearID", "lgID"])

    is_c, is_of = f["POS"].eq("C"), f["POS"].eq("OF")
    f["range_ev"] = np.where(is_c, 0.0, f["plays"] - f["outs"] * f["lg_plays"] * f["bip_ctx"])
    f["hands_ev"] = f["chances"] * f["lg_err"] - f["E"]
    f["arm_ev"] = np.where(is_of, f["A"] - f["outs"] * f["lg_a"], 0.0)
    att = (f["SB"] + f["CS"]).where(is_c & f["SB"].notna() & f["CS"].notna(), 0.0).fillna(0.0)
    f["cs_att"] = att
    f["cs_ev"] = np.where(att > 0, f["CS"].fillna(0) - att * f["lg_cs"].fillna(0), 0.0)
    f["pb_ev"] = np.where(is_c & f["PB"].notna(), f["outs"] * f["lg_pb"].fillna(0) - f["PB"].fillna(0), 0.0)
    f["dp_ev"] = np.where(is_c | is_of, 0.0, f["DP"] - f["outs"] * f["lg_dp"])

    # Collapse stints to player-season-position.
    cols = ["G", "outs", "chances", "cs_att", "range_ev", "hands_ev", "arm_ev", "cs_ev", "pb_ev", "dp_ev"]
    ps = f.groupby(["playerID", "yearID", "POS"])[cols].sum().reset_index()
    ps["lgID"] = f.groupby(["playerID", "yearID", "POS"])["lgID"].first().values
    return ps


def _regress(ps: pd.DataFrame, ev: str, expo: str, k: float) -> pd.Series:
    """True-talent rate per unit exposure: neighbors within 3 years (0.7^gap), then shrunk to 0 with k."""
    base = ps[["playerID", "POS", "yearID"]].reset_index()
    nb = ps[["playerID", "POS", "yearID", ev, expo]].rename(columns={"yearID": "y2"})
    m = base.merge(nb, on=["playerID", "POS"])
    gap = (m["yearID"] - m["y2"]).abs()
    m = m[gap <= 3]
    w = 0.7 ** (m["yearID"] - m["y2"]).abs()
    num = (w * m[ev]).groupby(m["index"]).sum()
    den = (w * m[expo]).groupby(m["index"]).sum() + k
    return (num / den).reindex(ps.index).fillna(0.0)


def defense_table(fld: pd.DataFrame, teams: pd.DataFrame) -> pd.DataFrame:
    """Per player-season-position: true-talent runs per 1,350 outs by component, season runs, and 20-80 grades."""
    ps = fielding_runs(fld, teams).sort_values(["playerID", "POS", "yearID"]).reset_index(drop=True)
    r_range = _regress(ps, "range_ev", "outs", K_RANGE)
    r_hands = _regress(ps, "hands_ev", "chances", K_HANDS)
    r_ofarm = _regress(ps, "arm_ev", "outs", K_ARM)
    r_cs = _regress(ps, "cs_ev", "cs_att", K_CS)
    r_pb = _regress(ps, "pb_ev", "outs", K_ARM)
    r_dp = _regress(ps, "dp_ev", "outs", K_DP)
    # Chances and steal attempts per out at the position (league typical) turn per-chance rates into per-out runs.
    cpo = (ps.groupby("POS")["chances"].sum() / ps.groupby("POS")["outs"].sum())
    att = ps[ps["cs_att"] > 0]
    apo = float(att["cs_att"].sum() / att["outs"].sum()) if len(att) else 0.0
    ps["range_r"] = r_range * PER * RUNS["range"]
    ps["hands_r"] = r_hands * ps["POS"].map(cpo) * PER * RUNS["hands"]
    ps["arm_r"] = r_ofarm * PER * RUNS["of_arm"] + r_cs * apo * PER * RUNS["cs"] * ps["POS"].eq("C") + r_pb * PER * RUNS["pb"]
    ps["dp_r"] = r_dp * PER * RUNS["dp"]
    ps["def_r150"] = ps[["range_r", "hands_r", "arm_r", "dp_r"]].sum(axis=1)
    ps["def_runs"] = ps["def_r150"] * ps["outs"] / PER  # season runs at the true-talent rate

    q = ps["outs"] >= QUALIFY_OUTS
    dec = (ps["yearID"] // 10) * 10
    for col, name in [("def_r150", "defense"), ("range_r", "range"), ("hands_r", "hands"), ("arm_r", "arm")]:
        grade = pd.Series(np.nan, index=ps.index)
        for pos, g in ps.groupby("POS"):
            if pos == "C" and name == "range":
                continue
            if pos in ("C", "1B", "2B", "3B", "SS") and name == "arm" and pos != "C":
                continue
            gq = g[q.loc[g.index]]
            for d0 in sorted(dec.loc[g.index].unique()):
                rows = g.index[dec.loc[g.index] == d0]
                # Peers: qualified fielders at the position within a decade either side (D-137), widened
                # until there are enough of them. Range and errors were far more spread out in the
                # 1880s than now; one all-era scale put every modern glove near the middle.
                for w in (10, 20, 30, 200):
                    ref = gq.loc[(dec.loc[gq.index] - d0).abs() <= w, col]
                    if len(ref) >= 60:
                        break
                sd = float(ref.std()) if len(ref) > 30 else 0.0
                if sd <= 1e-9:
                    continue
                grade.loc[rows] = 50 + 10 * (g.loc[rows, col] - float(ref.mean())) / sd
        ps[f"rt_{name}"] = grade.clip(20, 80).round().astype("Int64")
    return ps


def fielding_lines(fld: pd.DataFrame) -> pd.DataFrame:
    """The real fielding line per player-season and position, summed over stints:
    [G, PO, A, E, DP], plus [PB, SB, CS] for catchers when the season kept them."""
    f = fld.copy()
    for c in ["G", "PO", "A", "E", "DP", "PB", "SB", "CS"]:
        f[c] = pd.to_numeric(f.get(c), errors="coerce")
    g = f.groupby(["playerID", "yearID", "POS"])
    s = g[["G", "PO", "A", "E", "DP"]].sum(min_count=1)
    c = g[["PB", "SB", "CS"]].sum(min_count=1)
    rows = {}
    for (pid, yr, pos), r in s.iterrows():
        line = [None if pd.isna(v) else int(v) for v in r.tolist()]
        if pos == "C":
            cr = c.loc[(pid, yr, pos)]
            if cr.notna().any():
                line += [None if pd.isna(v) else int(v) for v in cr.tolist()]
        rows.setdefault((pid, int(yr)), {})[pos] = line
    return pd.DataFrame([{"playerID": k[0], "yearID": k[1], "fld_lines": v} for k, v in rows.items()])


def _peer_scale(vals: pd.Series, dec: pd.Series, qual: pd.Series, d0: int) -> tuple[float, float] | None:
    """Mean and spread of qualified peers within a decade either side of d0, widened until there are 60 (D-137)."""
    for w in (10, 20, 30, 200):
        ref = vals[qual & ((dec - d0).abs() <= w)]
        if len(ref) >= 60:
            break
    if len(ref) <= 30:
        return None
    sd = float(ref.std())
    return (float(ref.mean()), sd) if sd > 1e-9 else None


def outfield_spots(d: pd.DataFrame, apps: pd.DataFrame) -> dict:
    """Outfield grades by spot (D-146). Lahman pools LF, CF and RF into one OF line, so the pooled
    grade compares a left fielder with center fielders, and the best gloves are sent to center:
    an average regular center fielder graded about 60 and an average left fielder about 45. Each
    spot is now graded against the regulars who played mostly there: the same pooled runs, less the
    typical runs of that spot's regulars, on that spot's own spread. An average center fielder is
    50 in center, and a center fielder playing a corner grades well above 50 there, as he should.
    Seasons with no LF/CF/RF split (the earliest) use the pooled grade. Returns
    {(playerID, yearID): {spot: [defense, range, hands, arm]}}."""
    of = d[d["POS"].eq("OF")].copy()
    if of.empty:
        return {}
    a = apps.groupby(["playerID", "yearID"])[["G_lf", "G_cf", "G_rf"]].sum()
    of = of.join(a, on=["playerID", "yearID"])
    g = of[["G_lf", "G_cf", "G_rf"]].fillna(0)
    known = g.sum(axis=1) > 0
    of["prim"] = np.where(known, np.array(["LF", "CF", "RF"])[np.argmax(g.to_numpy(), axis=1)], "")
    # A regular at a spot: qualified in the outfield and at least 60% of his outfield games there.
    share = g.max(axis=1) / g.sum(axis=1).clip(lower=1)
    of["reg"] = (of["outs"] >= QUALIFY_OUTS) & known & (share >= 0.6)
    dec = (of["yearID"] // 10) * 10
    comps = [("def_r150", 0), ("range_r", 1), ("arm_r", 3)]
    out: dict = {}
    scale: dict = {}
    for spot in ("LF", "CF", "RF"):
        regs = of["reg"] & of["prim"].eq(spot)
        for col, _ in comps:
            for d0 in sorted(dec.unique()):
                scale[(spot, col, d0)] = _peer_scale(of[col], dec, regs, d0)
    for r in of.itertuples():
        spots = [s for s, c in (("LF", r.G_lf), ("CF", r.G_cf), ("RF", r.G_rf)) if c == c and c > 0]
        if not spots:
            continue
        d0 = (r.yearID // 10) * 10
        base = [r.rt_defense, r.rt_range, r.rt_hands, r.rt_arm]
        base = [None if pd.isna(v) else int(v) for v in base]
        grades = {}
        for s in spots:
            vals = list(base)
            for col, i in comps:
                sc = scale.get((s, col, d0))
                if sc is not None:
                    vals[i] = int(round(min(80, max(20, 50 + 10 * (getattr(r, col) - sc[0]) / sc[1]))))
            grades[s] = vals
        out[(r.playerID, int(r.yearID))] = grades
    return out


def season_summary(d: pd.DataFrame, apps: pd.DataFrame, fld: pd.DataFrame | None = None) -> pd.DataFrame:
    """Per player-season: total fielding runs, grades at each position (each outfield spot on its
    own scale, D-146), and, given the raw Fielding table, the real fielding lines."""
    tot = d.groupby(["playerID", "yearID"])["def_runs"].sum().rename("fld_runs").reset_index()
    spots = outfield_spots(d, apps)
    rows = []
    for (pid, yr), g in d.groupby(["playerID", "yearID"]):
        grades = {}
        for r in g.itertuples(index=False):
            vals = [r.rt_defense, r.rt_range, r.rt_hands, r.rt_arm]
            vals = [None if pd.isna(v) else int(v) for v in vals]
            if r.POS == "OF":
                by = spots.get((pid, int(yr)))
                if by:
                    grades.update(by)
                else:
                    for p in ("LF", "CF", "RF"):
                        grades[p] = vals
            else:
                grades[r.POS] = vals
        rows.append({"playerID": pid, "yearID": yr, "def_grades": grades})
    out = tot.merge(pd.DataFrame(rows), on=["playerID", "yearID"], how="left")
    if fld is not None:
        # Outer: a pitcher who played nowhere else has no rated position but still has a real line at P.
        out = out.merge(fielding_lines(fld), on=["playerID", "yearID"], how="outer")
    return out
