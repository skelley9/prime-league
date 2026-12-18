"""Prime Value v0: runs above replacement per 162 team games.

This is the analytic first pass. Phase 1 replaces the batting/pitching run
values with engine-measured marginal runs (insert the card into an average
team and measure the run differential), keeping the same structure.
Full definition: docs/VALUE_METRIC.md.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .contexts import OUTCOMES

POS_ADJ_162 = {"C": 12.5, "1B": -12.5, "2B": 2.5, "3B": 2.5, "SS": 7.5, "LF": -7.5, "CF": 2.5, "RF": -7.5, "OF": -2.5, "DH": -17.5}
REPL_RUNS_PER_600PA_MODERN = 20.0
MODERN_R_PER_PA = 0.118
MODERN_R_PER_G = 4.5
# Small-sample regression for draft cards: weight on the player's own rates is
# min(1, n / FULL)^0.5, the rest is league average. Full seasons are untouched.
# The same regressed rates are what the sim plays, so price matches performance.
BAT_FULL_PA = 500.0
PIT_FULL_BF = 650.0
# Workload caps when scaling a season to 162 team games.
CAP_PA_162 = 750.0
CAP_IPOUTS_162 = 260.0 * 3  # D-048: about a modern-era workhorse, so iron-man eras do not double up
MIN_SCHED_G = 40.0
SP_REPL_RA_MULT = 1.277  # pythag RA ratio for a .380 team
RP_REPL_RA_MULT = 1.062  # pythag RA ratio for a .470 team
# Actual RA9 (defense, sequencing, luck included) needs about this many batters
# faced to be half signal.
RA9_STABILIZE_BF = 400.0


def linear_weights(ctx: pd.DataFrame, bat_tot: pd.DataFrame) -> pd.DataFrame:
    """Per league-season custom linear weights from a calibrated BaseRuns.

    BaseRuns: R = A*B/(B+C) + D with
      A = H + BB + HBP - HR, B = m*(1.4 TB - 0.6 H - 3 HR + 0.1 (BB+HBP)),
      C = AB - H + SF, D = HR.
    m is solved so BaseRuns reproduces the league's actual runs; the weights
    are the partial derivatives of R with respect to each event.
    """
    rows = []
    for r in bat_tot.itertuples(index=False):
        H = r.H1 + r.H2 + r.H3 + r.HR
        TB = r.H1 + 2 * r.H2 + 3 * r.H3 + 4 * r.HR
        A = H + r.BB + r.HBP - r.HR
        Braw = 1.4 * TB - 0.6 * H - 3 * r.HR + 0.1 * (r.BB + r.HBP)
        C = r.OUTS
        X = r.R - r.HR
        if X <= 0 or A - X <= 0 or Braw <= 0:
            continue
        B = X * C / (A - X)
        m = B / Braw
        S = B + C
        dA = A * C / S**2  # dR/dB multiplier
        base_a = B / S
        dC = -A * B / S**2
        lw = {
            "1B": base_a + dA * 0.8 * m,
            "2B": base_a + dA * 2.2 * m,
            "3B": base_a + dA * 3.6 * m,
            "HR": 1.0 + dA * 2.0 * m,
            "BB": base_a + dA * 0.1 * m,
            "HBP": base_a + dA * 0.1 * m,
            "K": dC,
            "OUT": dC,
        }
        rows.append({"year": r.year, "lg": r.lg, "bsr_m": m, **{f"lw_{o}": lw[o] for o in OUTCOMES}})
    return pd.DataFrame(rows)


def batting_totals(cards: pd.DataFrame, ctx: pd.DataFrame) -> pd.DataFrame:
    """League totals for BaseRuns from the context (rates * PA) and actual runs."""
    t = ctx[["year", "lg", "pa", "r_per_pa"] + [f"r_{o}" for o in OUTCOMES]].copy()
    out = pd.DataFrame({
        "year": t.year, "lg": t.lg,
        "H1": t.r_1B * t.pa, "H2": t["r_2B"] * t.pa, "H3": t["r_3B"] * t.pa, "HR": t.r_HR * t.pa,
        "BB": t.r_BB * t.pa, "HBP": t.r_HBP * t.pa, "OUTS": (t.r_K + t.r_OUT) * t.pa,
        "R": t.r_per_pa * t.pa,
    })
    return out


def primary_positions(apps: pd.DataFrame) -> pd.DataFrame:
    cols = {"G_c": "C", "G_1b": "1B", "G_2b": "2B", "G_3b": "3B", "G_ss": "SS", "G_lf": "LF", "G_cf": "CF", "G_rf": "RF", "G_dh": "DH", "G_p": "P"}
    a = apps.groupby(["playerID", "yearID"])[list(cols) + ["G_of", "G_all", "G_defense"]].sum().reset_index()
    # Where LF/CF/RF split is unknown, credit generic OF.
    split = a[["G_lf", "G_cf", "G_rf"]].sum(axis=1)
    a["G_ofx"] = (a["G_of"] - split).clip(lower=0)
    a = a.rename(columns=cols)
    a = a.rename(columns={"G_ofx": "OF"})
    poscols = list(cols.values()) + ["OF"]
    a["pos"] = a[poscols].idxmax(axis=1)
    # No games in the field (pinch hitters and runners): idxmax would say "C".
    a.loc[a[poscols].max(axis=1) <= 0, "pos"] = "DH"
    return a[["playerID", "yearID", "G_all"] + poscols + ["pos"]]


def sample_weight(n: pd.Series, full: float) -> pd.Series:
    return (n / full).clip(lower=0, upper=1) ** 0.5


def scale_162(volume: pd.Series, sched_g: pd.Series, cap: float) -> pd.Series:
    """Factor taking a season's volume to a 162-game season, capped at a workload."""
    by_sched = 162 / sched_g.fillna(154).clip(lower=MIN_SCHED_G)
    by_cap = cap / volume.clip(lower=1)
    return np.minimum(by_sched, by_cap)


def batter_value(cards: pd.DataFrame, ctx: pd.DataFrame, lw: pd.DataFrame, pos: pd.DataFrame, sched: pd.DataFrame) -> pd.DataFrame:
    c = cards.merge(lw, left_on=["yearID", "lgID"], right_on=["year", "lg"], how="left")
    c = c.merge(ctx[["year", "lg", "r_per_pa", "r_per_g"]], on=["year", "lg"], how="left")
    c = c.merge(pos, on=["playerID", "yearID"], how="left")
    c = c.merge(sched, on=["yearID", "lgID"], how="left")
    # card_<o> comes from regularize.true_talent_cards (real rates, regularized
    # over years and eras); bat_raa is the raw season, card_raa what the sim plays.
    w = c["card_weight"]
    raa_raw = np.zeros(len(c))
    raa_card = np.zeros(len(c))
    for o in OUTCOMES:
        lw_o = c[f"lw_{o}"].fillna(0)
        raa_raw += lw_o * (c[f"x_{o}"] - c[f"b_{o}"])
        raa_card += lw_o * (c[f"card_{o}"] - c[f"base_{o}"]) * c["PAr"]
    c["bat_raa"] = raa_raw
    c["card_raa"] = raa_card
    env = (c["r_per_pa"] / MODERN_R_PER_PA).fillna(1.0)
    c["br_runs"] = (0.2 * c["SB"] - 0.4 * c["CS_est"]) * env
    # Positional adjustment by share of games at each position, per 650 PA.
    poscols = [p for p in POS_ADJ_162 if p in c]
    g_tot = c[poscols].fillna(0).sum(axis=1).replace(0, np.nan)
    adj = sum(POS_ADJ_162[p] * c[p].fillna(0) for p in poscols) / g_tot
    c["pos_runs"] = adj.fillna(0) * c["PAr"] / 650 * (c["r_per_g"].fillna(MODERN_R_PER_G) / MODERN_R_PER_G)
    c["repl_runs"] = REPL_RUNS_PER_600PA_MODERN * c["PAr"] / 600 * env
    c["bat_rar"] = c["bat_raa"] + c["br_runs"] + c["pos_runs"] + c["repl_runs"]
    card_rar = c["card_raa"] + c["br_runs"] * w + c["pos_runs"] + c["repl_runs"]
    c["scale162"] = scale_162(c["PAr"], c["sched_g"], CAP_PA_162)
    c["bat_rar162"] = card_rar * c["scale162"]
    return c


def pitcher_value(pc: pd.DataFrame, ctx: pd.DataFrame, sched: pd.DataFrame, pit_raw: pd.DataFrame, lw: pd.DataFrame) -> pd.DataFrame:
    c = pc.merge(ctx[["year", "lg", "r_per_g", "p_K", "p_BB", "p_HBP", "p_HR", "bf_per_out"]], left_on=["yearID", "lgID"], right_on=["year", "lg"], how="left")
    c = c.merge(sched, on=["yearID", "lgID"], how="left")
    c = c.merge(lw.rename(columns={"year": "yearID", "lg": "lgID"}), on=["yearID", "lgID"], how="left")
    # League RA9 and FIP constant per league-season from raw pitching.
    lg = pit_raw.groupby(["yearID", "lgID"]).agg(R=("R", "sum"), IPouts=("IPouts", "sum"), HR=("HR", "sum"), BB=("BB", "sum"), HBP=("HBP", "sum"), SO=("SO", "sum")).reset_index()
    lg["lgRA9"] = lg["R"] / lg["IPouts"].clip(lower=1) * 27
    lg["fip_raw"] = (13 * lg["HR"] + 3 * (lg["BB"] + lg["HBP"].fillna(0)) - 2 * lg["SO"]) / (lg["IPouts"].clip(lower=1) / 3)
    lg["fip_c"] = lg["lgRA9"] - lg["fip_raw"]
    c = c.merge(lg[["yearID", "lgID", "lgRA9", "fip_c"]], on=["yearID", "lgID"], how="left")
    ip = (c["IPouts"] / 3).clip(lower=1 / 3)
    ra9 = c["R"] / c["pf_R"].clip(lower=0.5) ** 0.5 / ip * 9
    fip = (13 * c["x_HR"] + 3 * (c["x_BB"] + c["x_HBP"]) - 2 * c["x_K"]) / ip + c["fip_c"]
    c["ra9_neutral"] = ra9
    c["fip"] = fip
    est = 0.5 * ra9 + 0.5 * fip
    # Regularized estimate: half from the true-talent card's component runs
    # (what the sim plays), half from actual RA9 shrunk by its own reliability
    # and scaled by the era's talent spread.
    comp = sum(c[f"lw_{o}"].fillna(0) * (c[f"card_{o}"] - c[f"base_{o}"]) for o in OUTCOMES)
    ra9_comp = c["lgRA9"] + comp * c["BFr"] / ip * 9
    era_s = c["era_scale"]
    ra9_reg = c["lgRA9"] + (ra9 - c["lgRA9"]) * c["BF"] / (c["BF"] + RA9_STABILIZE_BF) * era_s
    est_reg = 0.5 * ra9_comp + 0.5 * ra9_reg
    c["ra9_card"] = est_reg
    sp_share = (c["GS"] / c["G"].clip(lower=1)).clip(0, 1)
    repl = c["lgRA9"] * (sp_share * SP_REPL_RA_MULT + (1 - sp_share) * RP_REPL_RA_MULT)
    c["pit_rar"] = (repl - est) * ip / 9
    c["pit_rar_reg"] = (repl - est_reg) * ip / 9
    c["scale162"] = scale_162(c["IPouts"], c["sched_g"], CAP_IPOUTS_162)
    c["pit_rar162"] = c["pit_rar_reg"] * c["scale162"]
    return c


def runs_per_win(r_per_g: pd.Series) -> pd.Series:
    """Tango's rule of thumb: RPW = 0.75 * (runs per game, both teams) + 3."""
    return 0.75 * (2 * r_per_g) + 3


def salary_from_value(war162: pd.Series) -> pd.Series:
    """$M from Prime WAR per 162. Convex so stars carry a premium; floor $0.5M.
    v0 curve; recalibrated in Phase 2 against an auto-draft optimizer so that
    no cap strategy dominates (see docs/VALUE_METRIC.md)."""
    x = war162.clip(lower=0)
    return (0.5 + 3.0 * x + 0.30 * x**2).round(2)


# ---------------------------------------------------------------------------
# Ratings: 20-80 scouting scale (50 = league average, 10 points = 1 SD among
# regulars across all eras). Computed from the same regressed card rates the
# sim plays, relative to the player's own league, so a rating means "how much
# better than his league", and the sim's era blend governs how that carries
# into another era. Full definitions: docs/RATINGS.md.
# ---------------------------------------------------------------------------

def _scale(x: pd.Series, qualified: pd.Series) -> pd.Series:
    sd = float(x[qualified].std())
    mu = float(x[qualified].mean())
    return (50 + 10 * (x - mu) / (sd if sd > 0 else 1)).clip(20, 80).round().astype("Int64")


def _lr(num: pd.Series, den: pd.Series) -> pd.Series:
    return np.log(num.clip(lower=1e-6) / den.clip(lower=1e-6))


def batter_ratings(c: pd.DataFrame) -> pd.DataFrame:
    q = c["PAr"] >= 300
    card = {o: c[f"card_{o}"] for o in OUTCOMES}
    base = {o: c[f"base_{o}"] for o in OUTCOMES}
    hits_bip = lambda r: (r["1B"] + r["2B"] + r["3B"]) / (r["1B"] + r["2B"] + r["3B"] + r["OUT"])  # noqa: E731
    contact_pa = lambda r: 1 - r["K"] - r["BB"] - r["HBP"]  # noqa: E731
    xb = lambda r: (r["2B"] + 2 * r["3B"] + 3 * r["HR"]) / contact_pa(r)  # noqa: E731
    c["rt_contact"] = _scale(_lr(hits_bip(card), hits_bip(base)), q)
    c["rt_power"] = _scale(_lr(xb(card), xb(base)), q)
    c["rt_eye"] = _scale(_lr(card["BB"] + card["HBP"], base["BB"] + base["HBP"]), q)
    c["rt_avoid_k"] = _scale(-_lr(card["K"], base["K"]), q)
    c["rt_speed"] = _scale(c["speed"], q)
    return c


def pitcher_ratings(c: pd.DataFrame) -> pd.DataFrame:
    q = c["BF"] >= 400
    card = {o: c[f"card_{o}"] for o in OUTCOMES}
    base = {o: c[f"base_{o}"] for o in OUTCOMES}
    hits_bip = lambda r: (r["1B"] + r["2B"] + r["3B"]) / (r["1B"] + r["2B"] + r["3B"] + r["OUT"])  # noqa: E731
    c["rt_stuff"] = _scale(_lr(card["K"], base["K"]), q)
    c["rt_control"] = _scale(-_lr(card["BB"] + card["HBP"], base["BB"] + base["HBP"]), q)
    c["rt_hr_avoid"] = _scale(-_lr(card["HR"], base["HR"]), q)
    c["rt_contact_mgmt"] = _scale(-_lr(hits_bip(card), hits_bip(base)), q)
    # Stamina is absolute (workload is what the sim enforces): 20 = 1 inning, 80 = 9 innings per outing.
    outs = c["start_outs"].fillna(c["relief_outs"]).fillna(3)
    c["rt_stamina"] = (20 + 60 * (outs - 3) / 24).clip(20, 80).round().astype("Int64")
    return c


def overall_rating(war162: pd.Series, prime: pd.Series) -> pd.Series:
    """Overall on the 20-80 scale the way scouts read it (D-147): 5 points a win.
    40 = a bench player (0 WAR per 162), 45 = a platoon or utility man (1),
    50 = an average regular (2), 55 = above average (3), 60 = an all-star (4),
    70 = an MVP candidate (6); above 6 wins it climbs half as fast, so 80 is
    a 10-win season. (The old scale was linear to the top 0.1% of cards, 3
    points a win, which crowded nearly every regular into 44-64.) `prime` is
    kept for the call signature."""
    w = war162.astype(float)
    g = np.where(w <= 6, 50 + 5 * (w - 2), 70 + 2.5 * (w - 6))
    return pd.Series(g, index=war162.index).clip(20, 80).round().astype("Int64")
