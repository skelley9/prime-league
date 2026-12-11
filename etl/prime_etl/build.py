"""Build the versioned dataset: data/build/<version>/.

Outputs (CSV unless noted):
  people.csv              person IDs crosswalk (Lahman, Retrosheet, BBRef key, MLBAM, Chadwick)
  league_contexts.csv     per league-season outcome rates and secondary rates
  park_factors.csv        per park-season factors by outcome (regressed)
  parks.csv               ballpark catalog (names/locations; dimensions in Phase 2)
  batting_seasons.csv     person-season batting cards + value
  pitching_seasons.csv    person-season pitching cards + value
  player_seasons.csv      combined person-season value, salary, prime flag
  prime_pool.json         engine-ready draft pool (one true-talent card per person)
  talent_spread.csv       per league-decade outcome talent variance (regularization)
  era_scale.csv           per league-decade talent-spread factor
  packs/<year>.json       validation replay packs (suite seasons)
  manifest.json           version, source checksums, row counts, attribution
  ATTRIBUTION.txt         required notices (CC BY-SA 3.0, Retrosheet, ODC-BY)
"""
from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import DATASET_SCHEMA_VERSION, cards, contexts, load, packs, parks, regularize, sources, value
from .contexts import OUTCOMES

REPO = sources.REPO_ROOT


def _log(msg: str, t0: float) -> None:
    print(f"[{time.time() - t0:6.1f}s] {msg}", file=sys.stderr)


def code_fingerprint() -> str:
    """Hash of the ETL source: a code change yields a new dataset version."""
    import hashlib

    h = hashlib.sha256()
    for f in sorted(Path(__file__).parent.glob("*.py")):
        h.update(f.name.encode())
        h.update(f.read_bytes())
    return h.hexdigest()[:8]


def dataset_version() -> str:
    return f"pl{DATASET_SCHEMA_VERSION}-lahman2025-{sources.sources_fingerprint()}-{code_fingerprint()}"


def _r6(x: float) -> float | None:
    x = float(x)
    return None if not np.isfinite(x) else float(f"{x:.6g}")


def _name(first, last) -> str:
    parts = [str(v) for v in (first, last) if isinstance(v, str) and v.strip()]
    return " ".join(parts)


def prime_pool(ps: pd.DataFrame, bval: pd.DataFrame, pval: pd.DataFrame, ppl: pd.DataFrame) -> dict:
    """Engine-ready draft pool: one true-talent card per person (the Prime season)."""
    pr = ps[ps["prime"]].merge(ppl[["playerID", "nameFirst", "nameLast", "bats", "throws"]], on="playerID", how="left")
    b = bval.drop_duplicates(["playerID", "yearID"]).set_index(["playerID", "yearID"])
    p = pval.drop_duplicates(["playerID", "yearID"]).set_index(["playerID", "yearID"])
    cards = []
    for r in pr.itertuples(index=False):
        key = (r.playerID, r.yearID)
        c = {
            "id": f"{r.playerID}-{r.yearID}", "person": r.playerID, "year": int(r.yearID),
            "name": _name(r.nameFirst, r.nameLast), "bats": r.bats if isinstance(r.bats, str) else "R",
            "throws": r.throws if isinstance(r.throws, str) else "R", "pos": r.pos, "lg": r.lgID,
            "war": _r6(r.prime_value), "salary": _r6(r.salary_m),
            "ovr": None if pd.isna(r.rt_overall) else int(r.rt_overall), "twoWay": bool(r.two_way),
        }
        if key in b.index and b.loc[key, "PAr"] > 0:
            x = b.loc[key]
            c["team"] = x["teams"]
            c["pa"] = int(x["PA"])
            c["bat"] = {
                "rates": [_r6(x[f"card_{o}"]) for o in OUTCOMES], "base": [_r6(x[f"base_{o}"]) for o in OUTCOMES],
                "speed": _r6(x["speed"]) or 0.0, "sbAtt": _r6(x["sb_att_rate"]) or 0.0, "sbSucc": _r6(x["sb_success"]) or 0.68,
                "ratings": {k: (None if pd.isna(x[f"rt_{k}"]) else int(x[f"rt_{k}"])) for k in ["contact", "power", "eye", "avoid_k", "speed"]},
            }
        if key in p.index and p.loc[key, "IPouts"] > 0:
            x = p.loc[key]
            c.setdefault("team", x["teams"])
            c["ip"] = _r6(x["IPouts"] / 3)
            c["pit"] = {
                "rates": [_r6(x[f"card_{o}"]) for o in OUTCOMES], "base": [_r6(x[f"base_{o}"]) for o in OUTCOMES],
                "startOuts": None if pd.isna(x["start_outs"]) else _r6(x["start_outs"]),
                "reliefOuts": None if pd.isna(x["relief_outs"]) else _r6(x["relief_outs"]),
                "bfPerOut": _r6(x["bf_per_out"]) if not pd.isna(x["bf_per_out"]) else 1.4,
                "ratings": {k: (None if pd.isna(x[f"rt_{k}"]) else int(x[f"rt_{k}"])) for k in ["stuff", "control", "hr_avoid", "contact_mgmt", "stamina"]},
            }
        cards.append(c)
    bad = [c["id"] for c in cards if not _finite_card(c)]
    if bad:
        print(f"prime pool: dropping {len(bad)} cards with missing rates, e.g. {bad[:3]}", file=sys.stderr)
    return {"outcomes": OUTCOMES, "cards": [_clean(c) for c in cards if c["id"] not in set(bad)]}


def _clean(v):
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_clean(x) for x in v]
    if isinstance(v, float) and not np.isfinite(v):
        return None
    return v


def _finite_card(c: dict) -> bool:
    for side in ("bat", "pit"):
        if side in c and any(v is None for v in c[side]["rates"] + c[side]["base"]):
            return False
    return c["war"] is not None and c["salary"] is not None


def build(out: str | None = None, pack_years: list[int] | None = None) -> Path:
    t0 = time.time()
    ver = dataset_version()
    out_dir = Path(out) if out else REPO / "data" / "build" / ver
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "packs").mkdir(exist_ok=True)

    people = load.people()
    bat = load.batting()
    pit = load.pitching()
    fld = load.fielding()
    apps = load.appearances()
    teams = load.teams()
    lparks = load.parks()
    chad = load.chadwick()
    _log("loaded lahman + chadwick", t0)

    gl = load.gamelogs()
    _log(f"loaded {len(gl)} game logs", t0)

    ctx = contexts.league_contexts(bat, pit, teams, fld)
    ctx = contexts.add_dh_usage(ctx, apps)
    pbat = contexts.pitcher_batting_baseline(bat, apps)
    _log(f"contexts: {len(ctx)} league-seasons", t0)

    pf = parks.park_factors(gl)
    tpf = parks.team_park_factors(gl, pf)
    pfl = cards._pf_lookup(tpf, teams)
    _log(f"park factors: {len(pf)} park-seasons", t0)

    bcards, bstints = cards.build_batter_cards(bat, ctx, pfl, people)
    bcards = cards.speed_and_steals(bcards, ctx)
    pcards, pstints = cards.build_pitcher_cards(pit, ctx, pfl)
    _log(f"cards: {len(bcards)} batting, {len(pcards)} pitching person-seasons", t0)

    # True-talent cards: real rates regularized over years (per-outcome shrinkage
    # toward the player's neighboring seasons) and eras (talent-spread scaling).
    lw = value.linear_weights(ctx, value.batting_totals(bcards, ctx))
    spread_b = regularize.talent_spread(bcards, "PAr", "K_missing")
    spread_p = regularize.talent_spread(pcards, "BFr")
    scale_b = regularize.era_scale(bcards, "PAr", lw, ctx)
    scale_p = regularize.era_scale(pcards, "BFr", lw, ctx)
    bcards = regularize.true_talent_cards(bcards, "PAr", spread_b, scale_b, "K_missing")
    pcards = regularize.true_talent_cards(pcards, "BFr", spread_p, scale_p)
    spread = pd.concat([spread_b.assign(side="bat"), spread_p.assign(side="pit")], ignore_index=True)
    era = pd.concat([scale_b.assign(side="bat"), scale_p.assign(side="pit")], ignore_index=True)
    _log("true-talent cards", t0)

    # Value.
    # Schedule length per league-season from innings pitched (outs / 26.6 per team-game);
    # Negro Leagues team rows count league games only, player lines cover all games.
    tg = pit.groupby(["yearID", "lgID", "teamID"])["IPouts"].sum() / 26.6
    sched = tg.groupby(["yearID", "lgID"]).median().rename("sched_g").reset_index()
    pos = value.primary_positions(apps)
    bval = value.batter_value(bcards, ctx, lw, pos, sched)
    pval = value.pitcher_value(pcards, ctx, sched, pit, lw)
    bval = value.batter_ratings(bval)
    pval = value.pitcher_ratings(pval)
    _log("value computed", t0)

    # Person-season combined value and salary.
    bv = bval[["playerID", "yearID", "bat_rar", "bat_rar162", "PAr", "pos"]].copy()
    pv = pval[["playerID", "yearID", "pit_rar", "pit_rar162", "IPouts", "GS", "G"]].copy()
    ps = bv.merge(pv, on=["playerID", "yearID"], how="outer")
    pos_map = pos.set_index(["playerID", "yearID"])["pos"]
    ps["pos"] = [pos_map.get((a, b), p) for a, b, p in zip(ps.playerID, ps.yearID, ps.pos)]
    is_pitcher = ps["pos"].eq("P")
    # Pitchers' hitting only counts above replacement-level pitcher hitting: treat as 0 in v0.
    ps["bat_component"] = np.where(is_pitcher, 0.0, ps["bat_rar162"].fillna(0))
    ps["pit_component"] = ps["pit_rar162"].fillna(0)
    two_way = (ps["PAr"].fillna(0) >= 300) & (ps["IPouts"].fillna(0) >= 150)
    ps["bat_component"] = np.where(two_way, ps["bat_rar162"].fillna(0), ps["bat_component"])
    ps["rar162"] = ps["bat_component"] + ps["pit_component"]
    # Express in wins so value is comparable across run environments.
    ps = ps.merge(bval[["playerID", "yearID", "lgID"]].drop_duplicates(["playerID", "yearID"]), on=["playerID", "yearID"], how="left")
    ps = ps.merge(pval[["playerID", "yearID", "lgID"]].drop_duplicates(["playerID", "yearID"]).rename(columns={"lgID": "lgP"}), on=["playerID", "yearID"], how="left")
    ps["lgID"] = ps["lgID"].fillna(ps["lgP"])
    ps = ps.drop(columns=["lgP"]).merge(ctx[["year", "lg", "r_per_g"]], left_on=["yearID", "lgID"], right_on=["year", "lg"], how="left").drop(columns=["year", "lg"])
    ps["runs_per_win"] = value.runs_per_win(ps["r_per_g"].fillna(4.5))
    ps["prime_value"] = (ps["rar162"] / ps["runs_per_win"]).round(3)
    ps["salary_m"] = value.salary_from_value(ps["prime_value"])
    ps["value_per_m"] = (ps["prime_value"] / ps["salary_m"]).round(3)
    ps = ps.sort_values(["playerID", "prime_value"], ascending=[True, False])
    ps["prime"] = ~ps.duplicated("playerID")
    ps["two_way"] = two_way
    ps["rt_overall"] = value.overall_rating(ps["prime_value"], ps["prime"])
    _log(f"player seasons: {len(ps)} (prime cards: {int(ps.prime.sum())})", t0)

    # People crosswalk via Chadwick.
    ch = chad.drop_duplicates("key_bbref").set_index("key_bbref")
    ppl = people[["playerID", "retroID", "bbrefID", "nameFirst", "nameLast", "nameGiven", "bats", "throws",
                  "birthYear", "birthCountry", "deathYear", "debut", "finalGame"]].copy()
    ppl["mlbam_id"] = ppl["bbrefID"].map(ch["key_mlbam"])
    ppl["chadwick_person"] = ppl["bbrefID"].map(ch["key_person"])
    ppl["chadwick_uuid"] = ppl["bbrefID"].map(ch["key_uuid"])
    ppl["wikidata"] = ppl["bbrefID"].map(ch["key_wikidata"])

    # Ballpark catalog (Lahman Parks keyed by Retrosheet park code) + games hosted.
    pcount = gl.groupby("park").agg(first_year=("year", "min"), last_year=("year", "max"), games=("year", "size")).reset_index()
    catalog = lparks.merge(pcount, left_on="parkkey", right_on="park", how="left").drop(columns=["park"])
    for dim in ["lf_ft", "lcf_ft", "cf_ft", "rcf_ft", "rf_ft", "fence_lf_ft", "fence_cf_ft", "fence_rf_ft", "altitude_ft", "foul_territory"]:
        catalog[dim] = np.nan

    # Write tables.
    def w(df: pd.DataFrame, name: str) -> None:
        df.to_csv(out_dir / name, index=False, float_format="%.6g")

    w(ppl, "people.csv")
    w(ctx, "league_contexts.csv")
    w(pf, "park_factors.csv")
    w(catalog, "parks.csv")
    w(lw, "linear_weights.csv")
    w(spread, "talent_spread.csv")
    w(era, "era_scale.csv")
    bat_cols = ["playerID", "yearID", "teams", "lgs", "lgID", "G", "PA", "PAr", "AB", "H", "R", "RBI", "SB", "CS", "CS_est",
                "GIDP", "SH", "SF", "IBB"] + [f"n_{o}" for o in OUTCOMES] + [f"rate_{o}" for o in OUTCOMES] + \
               [f"base_{o}" for o in OUTCOMES] + [f"card_{o}" for o in OUTCOMES] + [f"rel_{o}" for o in regularize.TALENT] + ["era_scale"] + ["card_weight", "scale162", "speed",
                "sb_att_rate", "sb_success", "bat_raa", "card_raa", "br_runs", "pos_runs", "repl_runs", "bat_rar", "bat_rar162", "pos", "rt_contact", "rt_power", "rt_eye", "rt_avoid_k", "rt_speed"]
    w(bval[bat_cols], "batting_seasons.csv")
    pit_cols = ["playerID", "yearID", "teams", "lgs", "lgID", "G", "GS", "CG", "SV", "GF", "W", "L", "IPouts", "BF", "H", "R",
                "ER", "HR", "BB", "SO", "HBP"] + [f"rate_{o}" for o in OUTCOMES] + [f"base_{o}" for o in OUTCOMES] + \
               [f"card_{o}" for o in OUTCOMES] + [f"rel_{o}" for o in regularize.TALENT] + ["era_scale"] + ["card_weight", "scale162", "start_outs", "relief_outs", "ra9_neutral", "fip", "ra9_card",
                "pit_rar", "pit_rar162", "rt_stuff", "rt_control", "rt_hr_avoid", "rt_contact_mgmt", "rt_stamina"]
    w(pval[pit_cols], "pitching_seasons.csv")
    w(ps, "player_seasons.csv")
    pool = prime_pool(ps, bval, pval, ppl)
    (out_dir / "prime_pool.json").write_text(json.dumps(pool, separators=(",", ":"), allow_nan=False))
    _log("tables written", t0)

    suites = json.loads((REPO / "validation" / "suites.json").read_text())
    years = pack_years or sorted(set(suites["quick"]) | set(suites["full"]))
    for y in years:
        pk = packs.build_pack(y, gl, teams, ctx, pf, bval, bstints, pval, pstints, people, pos, pbat, ver)
        (out_dir / "packs" / f"{y}.json").write_text(json.dumps(pk, separators=(",", ":")))
        _log(f"pack {y}: {len(pk['games'])} games, {len(pk['players'])} players, unmapped ids {len(pk['notes']['unmappedRetroIds'])}", t0)

    shutil.copy(REPO / "DATA_LICENSE.md", out_dir / "ATTRIBUTION.txt")
    manifest = {
        "version": ver,
        "schema": DATASET_SCHEMA_VERSION,
        "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "sources": sources.load_lock()["files"],
        "rows": {
            "people": len(ppl), "talent_spread": len(spread), "era_scale": len(era), "league_contexts": len(ctx), "park_factors": len(pf), "batting_seasons": len(bval),
            "pitching_seasons": len(pval), "player_seasons": len(ps),
        },
        "packs": years,
        "license": "Derived database: CC BY-SA 3.0 (share-alike of the Lahman Database). See ATTRIBUTION.txt.",
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))
    latest = REPO / "data" / "build" / "LATEST"
    latest.write_text(ver + "\n")
    _log(f"done -> {out_dir}", t0)
    return out_dir
