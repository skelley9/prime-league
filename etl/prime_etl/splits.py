"""Park splits from Retrosheet play-by-play (D-120): home runs by field, and
how each park plays for left- and right-handed batters and pitchers.

The game logs (parks.py) give each park's overall factors. They can't say
where the home runs went or who benefits, so this reads the event files:
every plate appearance with its park, the batter's and pitcher's hands
(from the rosters; a switch hitter bats opposite the pitcher) and, for home
runs, the field (7 left, 8 center, 9 right; 78 and 89 split half and half).

Method, per park and decade (the same grouping as the park catalog):

- Home and road. Both clubs' plate appearances in games at the park, against
  both clubs' plate appearances in the road games of the clubs that call it
  home that season (the usual home/road ratio; the road side averages out
  over the league's other parks).
- Home runs by field. The share of located home runs that go to left, center
  and right at the park, over the same share on the road. Multiplied by the
  park's overall HR factor from the game logs, these give left, center and
  right HR factors that average back to the overall one.
- Handedness. For left- and right-handed batters, and for left- and
  right-handed pitchers: weighted on-base average (wOBA weights) per plate
  appearance at the park over the road, and home runs per plate appearance.
  Each is taken relative to the park's all-batter ratio and multiplied by the
  park's overall factor, so a park that helps everyone shows that in both
  columns, and the gap between them is the handedness effect.
- Regression toward 1 (the ratio, before multiplying) by n / (n + k), with
  k from split-half reliability (even against odd seasons), written to the
  manifest.

Output: data/build/splits/<version>/park_splits.json (one row per park and
decade), manifest.json, LATEST.
"""
from __future__ import annotations

import hashlib
import json
import re
import zipfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .sources import EVENT_DECADES, RAW_DIR, REPO_ROOT, sha256_file

OUT_ROOT = REPO_ROOT / "data" / "build" / "splits"
SPLITS_CODE = 1  # bump when the method changes, so the version changes

# wOBA weights (a modern linear-weights set; the ratio, not the level, is what's used).
W = {"BB": 0.69, "HBP": 0.72, "1B": 0.89, "2B": 1.27, "3B": 1.62, "HR": 2.10}
# Groups: everyone, left- and right-handed batters, left- and right-handed pitchers.
GROUPS = ("all", "LHB", "RHB", "LHP", "RHP")
# Per group: PA, wOBA numerator, HR, located HR, LF, CF, RF.
NV = 7

_LOC = re.compile(r"^(?:BG|BP|BL|[GLFP])?([1-9]{1,2})")


def _classify(ev: str) -> str | None:
    """The plate appearance's result, or None when the play doesn't end one."""
    e = ev.split(".", 1)[0]
    if not e:
        return None
    if e.startswith("HP"):
        return "HBP"
    c0 = e[0]
    if c0 == "H":
        return "HR" if (len(e) == 1 or e[1] in "R/0123456789") else None
    if c0 == "K":
        return "K"
    if c0 == "W":
        return None if e.startswith("WP") else "BB"
    if c0 == "I":
        return "BB"
    if e.startswith("DGR"):
        return "2B"
    if c0 in "SDT" and (len(e) == 1 or e[1] in "/0123456789?"):
        return {"S": "1B", "D": "2B", "T": "3B"}[c0]
    if c0.isdigit() or e.startswith("FC"):
        return "OUT"
    if c0 == "E" and len(e) > 1 and e[1].isdigit():
        return "OUT"  # reached on an error: a plate appearance with no hit value
    return None


def _hr_field(ev: str) -> tuple[float, float, float] | None:
    """(LF, CF, RF) shares of a home run from its location, or None if unrecorded."""
    e = ev.split(".", 1)[0]
    parts = e.split("/")
    head = parts[0]
    cands = []
    m = re.match(r"^HR?([1-9]{1,2})", head)
    if m:
        cands.append(m.group(1))
    for t in parts[1:]:
        m = _LOC.match(t)
        if m:
            cands.append(m.group(1))
    for c in cands:
        if c == "7":
            return (1.0, 0.0, 0.0)
        if c == "8":
            return (0.0, 1.0, 0.0)
        if c == "9":
            return (0.0, 0.0, 1.0)
        if c == "78":
            return (0.5, 0.5, 0.0)
        if c == "89":
            return (0.0, 0.5, 0.5)
    return None


def _parse_decade(path: str) -> tuple[dict, dict]:
    """Home counts by (park, year, home club) and road counts by (year, club)."""
    home: dict = defaultdict(lambda: [[0.0] * NV for _ in GROUPS])
    road: dict = defaultdict(lambda: [[0.0] * NV for _ in GROUPS])
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        hands: dict = {}
        for nm in names:
            if nm.upper().endswith(".ROS"):
                yr = nm[-8:-4] if len(nm) >= 8 else ""
                for ln in z.read(nm).decode("latin-1").splitlines():
                    f = ln.split(",")
                    if len(f) >= 5:
                        hands[(yr, f[0])] = (f[3].strip(), f[4].strip())
                        hands.setdefault(("", f[0]), (f[3].strip(), f[4].strip()))
        for nm in names:
            if not nm.upper().endswith((".EVN", ".EVA")):
                continue
            park = vis = hom = yr = None
            pitcher = ["", ""]
            badj: dict = {}
            padj: dict = {}
            for ln in z.read(nm).decode("latin-1").splitlines():
                if ln.startswith("play,"):
                    f = ln.split(",", 6)
                    if len(f) < 7 or not park:
                        continue
                    res = _classify(f[6])
                    if res is None:
                        continue
                    half = f[2]
                    batter = f[3]
                    pid = pitcher[1 if half == "0" else 0]
                    bh = badj.pop(batter, None) or hands.get((yr, batter), hands.get(("", batter), ("?", "?")))[0]
                    ph = padj.pop(pid, None) or hands.get((yr, pid), hands.get(("", pid), ("?", "?")))[1]
                    if bh == "B":
                        bh = "L" if ph == "R" else "R" if ph == "L" else "?"
                    groups = [0]
                    if bh in ("L", "R"):
                        groups.append(1 if bh == "L" else 2)
                    if ph in ("L", "R"):
                        groups.append(3 if ph == "L" else 4)
                    w = W.get(res, 0.0)
                    loc = _hr_field(f[6]) if res == "HR" else None
                    # The game counts at the park, and as a road game for the visitors.
                    for target in (home[(park, yr, hom)], road[(yr, vis)]):
                        for gi in groups:
                            v = target[gi]
                            v[0] += 1
                            v[1] += w
                            if res == "HR":
                                v[2] += 1
                                if loc:
                                    v[3] += 1
                                    v[4] += loc[0]
                                    v[5] += loc[1]
                                    v[6] += loc[2]
                elif ln.startswith(("start,", "sub,")):
                    f = ln.split(",")
                    if len(f) >= 6 and f[5].strip() == "1":
                        pitcher[int(f[3])] = f[1]
                elif ln.startswith("badj,"):
                    f = ln.split(",")
                    if len(f) >= 3:
                        badj[f[1]] = f[2].strip()
                elif ln.startswith("padj,"):
                    f = ln.split(",")
                    if len(f) >= 3:
                        padj[f[1]] = f[2].strip()
                elif ln.startswith("id,"):
                    park = vis = hom = None
                    yr = ln[6:10]
                    pitcher = ["", ""]
                    badj, padj = {}, {}
                elif ln.startswith("info,"):
                    f = ln.split(",", 2)
                    if len(f) == 3:
                        if f[1] == "site":
                            park = f[2].strip()
                        elif f[1] == "visteam":
                            vis = f[2].strip()
                        elif f[1] == "hometeam":
                            hom = f[2].strip()
    return dict(home), dict(road)


def _parse_all() -> tuple[dict, dict]:
    paths = [str(RAW_DIR / "retrosheet" / "events" / f"{d}seve.zip") for d in EVENT_DECADES]
    for p in paths:
        if not Path(p).exists():
            raise SystemExit(f"missing {p} (run: python3 -m etl.prime_etl.cli fetch)")
    home: dict = {}
    road: dict = {}
    with ProcessPoolExecutor() as ex:
        for h, r in ex.map(_parse_decade, paths):
            home.update(h)
            road.update(r)
    return home, road


def _add(a: list, b: list) -> None:
    for gi in range(len(GROUPS)):
        for k in range(NV):
            a[gi][k] += b[gi][k]


def _zero() -> list:
    return [[0.0] * NV for _ in GROUPS]


def _stats(h: list, r: list) -> dict:
    """Raw ratios and their sample sizes for one park window."""
    out: dict = {}
    def ratio(num_h, den_h, num_r, den_r):
        return (num_h / den_h) / (num_r / den_r) if den_h > 0 and den_r > 0 and num_r > 0 else None
    a_h, a_r = h[0], r[0]
    woba_all = ratio(a_h[1], a_h[0], a_r[1], a_r[0])
    hr_all = ratio(a_h[2], a_h[0], a_r[2], a_r[0])
    for i, fld in enumerate(("LF", "CF", "RF")):
        s = ratio(a_h[4 + i], a_h[3], a_r[4 + i], a_r[3])
        out[f"dir_{fld}"] = (s, a_h[3])
    for gi, g in enumerate(GROUPS[1:], start=1):
        x, y = h[gi], r[gi]
        wv = ratio(x[1], x[0], y[1], y[0])
        hv = ratio(x[2], x[0], y[2], y[0])
        out[f"woba_{g}"] = (wv / woba_all if wv and woba_all else None, x[0])
        out[f"hr_{g}"] = (hv / hr_all if hv and hr_all else None, x[2])
    out["woba_all"] = (woba_all, a_h[0])
    return out


def _reliability_k(pairs: list[tuple[float, float, float]]) -> float:
    """k for n/(n+k) from split halves: pairs of (ratio_even, ratio_odd, n_half)."""
    import math

    xs = [math.log(a) for a, b, n in pairs]
    ys = [math.log(b) for a, b, n in pairs]
    if len(xs) < 20:
        return float("nan")
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / len(xs)
    vx = sum((x - mx) ** 2 for x in xs) / len(xs)
    vy = sum((y - my) ** 2 for y in ys) / len(ys)
    r = cov / math.sqrt(vx * vy) if vx > 0 and vy > 0 else 0.0
    nbar = sorted(n for _, _, n in pairs)[len(pairs) // 2]
    # A half's reliability r = n/(n+k)  =>  k = n (1 - r) / r.
    return nbar * (1 - r) / r if r > 0.02 else float("inf")


def build_splits() -> Path:
    home, road = _parse_all()
    # Windows: park and decade (as the catalog groups them), with even and odd seasons apart for reliability.
    win: dict = defaultdict(lambda: {"h": _zero(), "r": _zero(), "he": _zero(), "re": _zero(), "ho": _zero(), "ro": _zero(), "years": set()})
    for (park, yr, club), h in home.items():
        r = road.get((yr, club))
        if r is None or not yr.isdigit():
            continue
        y = int(yr)
        w = win[(park, y // 10)]
        _add(w["h"], h)
        _add(w["r"], r)
        _add(w["he" if y % 2 == 0 else "ho"], h)
        _add(w["re" if y % 2 == 0 else "ro"], r)
        w["years"].add(y)
    # Split-half reliability by statistic.
    ks: dict = {}
    keys = [f"dir_{f}" for f in ("LF", "CF", "RF")] + [f"{s}_{g}" for s in ("woba", "hr") for g in GROUPS[1:]]
    for key in keys:
        pairs = []
        for w in win.values():
            a = _stats(w["he"], w["re"]).get(key)
            b = _stats(w["ho"], w["ro"]).get(key)
            if a and b and a[0] and b[0] and a[1] > 0 and b[1] > 0:
                pairs.append((a[0], b[0], (a[1] + b[1]) / 2))
        ks[key] = _reliability_k(pairs)
    # Pool k across the three fields and across hands, so one noisy estimate doesn't set a column.
    def pooled(names):
        vals = [ks[n] for n in names if ks[n] == ks[n] and ks[n] != float("inf")]
        return sorted(vals)[len(vals) // 2] if vals else 1e9
    k_dir = pooled([f"dir_{f}" for f in ("LF", "CF", "RF")])
    k_woba = pooled([f"woba_{g}" for g in GROUPS[1:]])
    k_hr = pooled([f"hr_{g}" for g in GROUPS[1:]])

    rows = []
    for (park, dec), w in sorted(win.items()):
        st = _stats(w["h"], w["r"])
        pa = w["h"][0][0]
        if pa < 2000:
            continue
        def reg(key, k):
            v, n = st[key]
            if not v:
                return 1.0
            return 1 + (v - 1) * n / (n + k)
        row = {
            "park": park, "decade": dec * 10, "years": [min(w["years"]), max(w["years"])], "pa": int(pa),
            "hrLocated": int(w["h"][0][3]), "hr": int(w["h"][0][2]),
            "dir": {f: round(reg(f"dir_{f}", k_dir), 4) for f in ("LF", "CF", "RF")},
            "woba": {g: round(reg(f"woba_{g}", k_woba), 4) for g in GROUPS[1:]},
            "hrHand": {g: round(reg(f"hr_{g}", k_hr), 4) for g in GROUPS[1:]},
            "wobaAll": round(st["woba_all"][0] or 1.0, 4),
        }
        rows.append(row)

    hashes = {f"events/{d}": sha256_file(RAW_DIR / "retrosheet" / "events" / f"{d}seve.zip") for d in EVENT_DECADES}
    hashes["code"] = str(SPLITS_CODE)
    version = "pl1-splits-" + hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()[:10]
    out = OUT_ROOT / version
    out.mkdir(parents=True, exist_ok=True)
    doc = {
        "version": version,
        "notes": "dir: LF/CF/RF home-run shares at the park over the road (multiply by the park's HR factor). "
                 "woba/hrHand: LHB, RHB, LHP, RHP ratios relative to the park's all-batter ratio (multiply by its "
                 "overall factor). Regressed by n/(n+k); k in the manifest.",
        "k": {"dir": k_dir, "woba": k_woba, "hr": k_hr},
        "rows": rows,
    }
    (out / "park_splits.json").write_text(json.dumps(doc, separators=(",", ":")))
    total_pa = sum(v[0][0] for v in home.values())
    manifest = {"version": version, "inputs": hashes, "k_raw": ks, "k": doc["k"], "windows": len(rows),
                "pa": int(total_pa), "hr": int(sum(v[0][2] for v in home.values())),
                "hrLocated": int(sum(v[0][3] for v in home.values()))}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    (OUT_ROOT / "LATEST").write_text(version + "\n")
    print(f"splits {version}: {len(rows)} park-decades, {manifest['pa']:,} PA, k {doc['k']}")
    return out
