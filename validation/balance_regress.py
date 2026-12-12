# Regress club records from a style tournament (pnpm balance:styles -- --json out.json) on value by role and on 20-80 grades.
# Usage: python3 validation/balance_regress.py out.json
import json, sys
import numpy as np
d = json.load(open(sys.argv[1]))
rows = d["clubs"]
games = np.array([r["w"] + r["l"] for r in rows], float)
y = np.array([r["w"] for r in rows]) / games
# Win% centered; per 162 games: wins above .500 = (pct-.5)*162
y162 = (y - 0.5) * 162
def X(keys):
    return np.column_stack([np.ones(len(rows))] + [np.array([r[k] for r in rows], float) for k in keys])
def fit(keys, target=y162, label=""):
    A = X(keys); beta, *_ = np.linalg.lstsq(A, target, rcond=None)
    pred = A @ beta; r2 = 1 - ((target - pred) ** 2).sum() / ((target - target.mean()) ** 2).sum()
    print(label or "y", "~", " + ".join(f"{b:.3f}*{k}" for b, k in zip(beta[1:], keys)), f"(const {beta[0]:.2f}, R2 {r2:.2f}, n {len(rows)})")
    return beta
for r in rows:
    r["total"] = r["hitWins"] + r["rotWins"] + r["penWins"] + 0.25 * r["benchWins"]
    for g in ["contact", "power", "eye", "avoid_k", "speed"]: r["g_" + g] = r["grades"][g]
    r["pre1920"] = sum(n for k, n in r["decades"].items() if int(k[:4]) < 1920)
    r["rd162"] = (r["rs"] - r["ra"]) / (r["w"] + r["l"]) * 162
fit(["total"], label="wins162")
fit(["hitWins", "rotWins", "penWins", "benchWins"], label="wins162")
fit(["hitWins", "rotWins", "penWins", "g_speed", "g_power", "g_eye", "g_contact", "g_avoid_k", "rotK9", "rotBB9"], label="wins162")
fit(["hitWins", "rotWins", "penWins", "pre1920"], label="wins162")
rs = np.array([r["rs"] / (r["w"] + r["l"]) * 162 for r in rows]); ra = np.array([r["ra"] / (r["w"] + r["l"]) * 162 for r in rows])
fit(["hitWins", "g_speed", "g_power", "g_eye", "g_contact"], target=rs - rs.mean(), label="RS162")
fit(["rotWins", "penWins", "rotK9", "rotBB9"], target=ra - ra.mean(), label="RA162")
