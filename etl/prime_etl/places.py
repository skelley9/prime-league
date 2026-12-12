"""U.S. places with ballpark weather: every city, town, township and ZIP code (D-099).

Inputs (all public domain, U.S. Government works; pinned in etl/sources.lock.json):

  census/2024_Gaz_place_national.zip    Census Gazetteer 2024: incorporated places and CDPs
  census/2024_Gaz_cousubs_national.zip  county subdivisions (New England towns, townships)
  census/2024_Gaz_zcta_national.zip     ZIP code tabulation areas
  census/sub-est2024.csv                Vintage 2024 population estimates (search ranking)
  noaa/hourly_by_station.tar.gz         NOAA U.S. Climate Normals 1991-2020, hourly, by station
  noaa/ghcnd-stations.txt               GHCN-Daily station list (elevations; floating upstream)

What each place gets:

  elev    Feet above sea level: inverse-distance mean of the nearest GHCN-Daily stations
          with an elevation (78,000 U.S. stations; the nearest is usually inside town).
  temp    Game-time temperature, F: the 1991-2020 hourly normal at 6, 7, 8 and 9 pm
          local standard time, April through September, from the three nearest hourly
          normals stations, each moved to the place's elevation at 3.6 F per 1,000 ft
          and weighted by inverse distance squared.
  hum     Relative humidity, %, from the same hours' normal dew point (dew point moved
          at 1.1 F per 1,000 ft) and temperature (Magnus formula).
  wind    The prevailing wind of the nearest station: the resultant (vector mean) speed in
          mph over the same hours, the steady push a park feels night after night, and the
          compass bearing it blows from. `avg` is the plain mean wind speed for display.
  day     Afternoon (1-3 pm) temperature for day games.

Output: data/build/places/<version>/places.json plus manifest.json; LATEST names the
version. The web app loads it only when someone opens the town picker.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
import tarfile
import zipfile
from collections import defaultdict
from pathlib import Path

from .sources import RAW_DIR, REPO_ROOT, sha256_file

OUT_ROOT = REPO_ROOT / "data" / "build" / "places"
INPUTS = {
    "place": RAW_DIR / "census" / "2024_Gaz_place_national.zip",
    "cousub": RAW_DIR / "census" / "2024_Gaz_cousubs_national.zip",
    "zcta": RAW_DIR / "census" / "2024_Gaz_zcta_national.zip",
    "pop": RAW_DIR / "census" / "sub-est2024.csv",
    "hourly": RAW_DIR / "noaa" / "hourly_by_station.tar.gz",
    "stations": RAW_DIR / "noaa" / "ghcnd-stations.txt",
}
STATES = set(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY "
    "NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
)
# Puerto Rico is left out until a climate source covers it: the nearest hourly-normals station is in Florida.
PLACES_CODE = 1  # bump when the method changes, so the version changes
EVENING = (18, 19, 20, 21)
AFTERNOON = (13, 14, 15)
SEASON = range(4, 10)
LAPSE_T = 3.6 / 1000  # F per ft
LAPSE_TD = 1.1 / 1000
FT_PER_M = 3.28084

# Census legal/statistical area words at the end of a NAME ("Abbeville city", "Abanda CDP").
SUFFIX = re.compile(
    r"\s+(city and borough|consolidated government \(balance\)|metropolitan government \(balance\)|"
    r"unified government \(balance\)|city \(balance\)|\(balance\)|municipality|metro government|"
    r"urban county|consolidated government|city|town|village|borough|township|CDP|comunidad|zona urbana|"
    r"urbana|plantation|corporation|charter township|government|county|County)$"
)


def clean_name(name: str) -> str:
    name = name.strip()
    for _ in range(2):
        name = SUFFIX.sub("", name)
    return name.strip()


def _gaz_rows(path: Path):
    with zipfile.ZipFile(path) as z:
        member = z.namelist()[0]
        with z.open(member) as f:
            text = io.TextIOWrapper(f, encoding="utf-8")
            reader = csv.reader(text, delimiter="\t")
            header = [h.strip() for h in next(reader)]
            for row in reader:
                yield {h: (v.strip() if v else "") for h, v in zip(header, row)}


def _population(path: Path) -> dict[str, int]:
    """GEOID (state+place, or state+county+cousub) -> 2024 population estimate."""
    pop: dict[str, int] = {}
    with path.open(encoding="latin-1", newline="") as f:
        for r in csv.DictReader(f):
            try:
                n = int(r["POPESTIMATE2024"])
            except (KeyError, ValueError):
                continue
            if r["SUMLEV"] == "162":
                pop[r["STATE"] + r["PLACE"]] = n
            elif r["SUMLEV"] == "061":
                pop[r["STATE"] + r["COUNTY"] + r["COUSUB"]] = n
    return pop


class Grid:
    """Nearest-neighbour lookup on a lat/lon bucket grid (distances in km)."""

    def __init__(self, pts: list[tuple[float, float]], cell: float = 0.5):
        self.cell = cell
        self.pts = pts
        self.buckets: dict[tuple[int, int], list[int]] = defaultdict(list)
        for i, (la, lo) in enumerate(pts):
            self.buckets[(int(math.floor(la / cell)), int(math.floor(lo / cell)))].append(i)

    def nearest(self, la: float, lo: float, k: int, max_rings: int = 60) -> list[tuple[float, int]]:
        ci, cj = int(math.floor(la / self.cell)), int(math.floor(lo / self.cell))
        found: list[tuple[float, int]] = []
        for ring in range(max_rings):
            for di in range(-ring, ring + 1):
                for dj in range(-ring, ring + 1):
                    if max(abs(di), abs(dj)) != ring:
                        continue
                    for i in self.buckets.get((ci + di, cj + dj), ()):
                        found.append((km(la, lo, *self.pts[i]), i))
            # Once we hold k points and a full extra ring, the k nearest are certain.
            if len(found) >= k and ring >= 1:
                found.sort()
                if found[k - 1][0] <= (ring - 0.5) * self.cell * 111 * math.cos(math.radians(min(abs(la) + ring * self.cell, 89))):
                    return found[:k]
        if not found:  # beyond the rings: scan everything
            found = [(km(la, lo, *p), i) for i, p in enumerate(self.pts)]
        found.sort()
        return found[:k]


def west(lo: float) -> float:
    """Aleutian points past 180 (e.g. Attu, 172 E) as degrees west, so the grid sees them next to Adak."""
    return lo - 360 if lo > 100 else lo


def km(la1: float, lo1: float, la2: float, lo2: float) -> float:
    p1, p2 = math.radians(la1), math.radians(la2)
    dp, dl = p2 - p1, math.radians(lo2 - lo1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371 * 2 * math.asin(min(1.0, math.sqrt(a)))


def rel_humidity(t_f: float, td_f: float) -> float:
    t, td = (t_f - 32) / 1.8, (td_f - 32) / 1.8
    a, b = 17.625, 243.04
    return max(1.0, min(100.0, 100 * math.exp(a * td / (b + td) - a * t / (b + t))))


def _num(v: str) -> float | None:
    try:
        x = float(v)
    except ValueError:
        return None
    return None if x <= -777 else x


def load_climate(path: Path) -> list[dict]:
    """One summary per U.S. hourly-normals station (50 states, DC, Puerto Rico)."""
    out = []
    with tarfile.open(path) as t:
        for m in t:
            if not m.isfile() or not m.name.endswith(".csv"):
                continue
            sid = Path(m.name).stem
            if not (sid.startswith("US") or sid.startswith("RQ")):
                continue
            f = t.extractfile(m)
            if f is None:
                continue
            reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8"))
            ts, tds, avg, day, u, v, n_w = [], [], [], [], 0.0, 0.0, 0
            meta = None
            for r in reader:
                if meta is None:
                    meta = r
                mo, hr = int(r["month"]), int(r["hour"])
                if mo not in SEASON:
                    continue
                if hr in AFTERNOON:
                    x = _num(r["HLY-TEMP-NORMAL"])
                    if x is not None:
                        day.append(x)
                if hr not in EVENING:
                    continue
                t_ = _num(r["HLY-TEMP-NORMAL"])
                td = _num(r["HLY-DEWP-NORMAL"])
                if t_ is not None:
                    ts.append(t_)
                if td is not None:
                    tds.append(td)
                a = _num(r["HLY-WIND-AVGSPD"])
                if a is not None:
                    avg.append(a)
                d, s = _num(r["HLY-WIND-VCTDIR"]), _num(r["HLY-WIND-VCTSPD"])
                if d is not None and s is not None:
                    # Direction is where the wind comes FROM; accumulate the vector it blows toward.
                    u -= s * math.sin(math.radians(d))
                    v -= s * math.cos(math.radians(d))
                    n_w += 1
            if meta is None or not ts:
                continue
            name = meta["NAME"].strip()
            st = name.rsplit(",", 1)[-1].strip().split(" ")[0] if "," in name else ""
            lat, lon, elev = float(meta["LATITUDE"]), west(float(meta["LONGITUDE"])), float(meta["ELEVATION"])
            temp = sum(ts) / len(ts)
            dew = sum(tds) / len(tds) if tds else None
            res_u, res_v = (u / n_w, v / n_w) if n_w else (0.0, 0.0)
            res = math.hypot(res_u, res_v)
            frm = (math.degrees(math.atan2(-res_u, -res_v)) + 360) % 360 if res > 0 else 0.0
            out.append(
                {
                    "id": sid,
                    "name": name.rsplit(",", 1)[0].title() if "," in name else name.title(),
                    "st": st,
                    "lat": lat,
                    "lon": lon,
                    "elev": elev * FT_PER_M,
                    "temp": temp,
                    "dew": dew,
                    "day": sum(day) / len(day) if day else temp,
                    "avg": sum(avg) / len(avg) if avg else None,
                    "res": res,
                    "from": frm,
                }
            )
    out.sort(key=lambda s: s["id"])
    return out


def load_elevations(path: Path) -> list[tuple[float, float, float]]:
    pts = []
    with path.open(encoding="latin-1") as f:
        for line in f:
            if not (line.startswith("US") or line.startswith("RQ")):
                continue
            try:
                lat, lon, el = float(line[12:20]), west(float(line[21:30])), float(line[31:37])
            except ValueError:
                continue
            if el <= -998:
                continue
            pts.append((lat, lon, el * FT_PER_M))
    return pts


def build_places() -> Path:
    for k, p in INPUTS.items():
        if not p.exists():
            raise SystemExit(f"missing input {k}: {p} (run: python3 -m etl.prime_etl.cli fetch)")
    pop = _population(INPUTS["pop"])
    climate = [s for s in load_climate(INPUTS["hourly"]) if s["dew"] is not None and s["avg"] is not None]
    elev_pts = load_elevations(INPUTS["stations"])
    egrid = Grid([(a, b) for a, b, _ in elev_pts], 0.25)
    cgrid = Grid([(s["lat"], s["lon"]) for s in climate], 1.0)

    def elevation(la: float, lo: float) -> float:
        near = egrid.nearest(la, lo, 3)
        if near and near[0][0] < 0.5:
            return elev_pts[near[0][1]][2]
        w = [(1 / max(d, 0.5) ** 2, elev_pts[i][2]) for d, i in near]
        return sum(a * b for a, b in w) / sum(a for a, _ in w)

    def weather(la: float, lo: float, el: float) -> dict:
        near = cgrid.nearest(la, lo, 3)
        tw = tdw = ws = dw = 0.0
        for d, i in near:
            s = climate[i]
            w = 1 / max(d, 2.0) ** 2
            dz = el - s["elev"]
            tw += w * (s["temp"] - LAPSE_T * dz)
            tdw += w * (s["dew"] - LAPSE_TD * dz)
            dw += w * (s["day"] - LAPSE_T * dz)
            ws += w
        t_, td, day = tw / ws, tdw / ws, dw / ws
        td = min(td, t_)
        s0 = climate[near[0][1]]
        return {
            "temp": round(t_),
            "hum": round(rel_humidity(t_, td)),
            "day": round(day),
            "wind": round(s0["res"], 1),
            "from": round(s0["from"] / 5) * 5 % 360,
            "avg": round(s0["avg"]),
            "station": near[0][1],
            "km": round(near[0][0]),
        }

    rows: list[list] = []
    seen: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)

    def add(kind: str, name: str, st: str, la: float, lo: float, people: int) -> None:
        el = elevation(la, lo)
        w = weather(la, lo, el)
        rows.append([kind, name, st, round(la, 4), round(lo, 4), round(el), people, w["temp"], w["hum"], w["day"],
                     w["wind"], w["from"], w["avg"], w["station"], w["km"]])

    for r in _gaz_rows(INPUTS["place"]):
        st = r["USPS"]
        if st not in STATES:
            continue
        name = clean_name(r["NAME"])
        la, lo = float(r["INTPTLAT"]), west(float(r["INTPTLONG"]))
        seen[(name.lower(), st)].append((la, lo))
        add("p", name, st, la, lo, pop.get(r["GEOID"], 0))

    keep_cousub = re.compile(r" (town|township|plantation|village|city|borough|charter township)$")
    for r in _gaz_rows(INPUTS["cousub"]):
        st = r["USPS"]
        if st not in STATES or not keep_cousub.search(r["NAME"]):
            continue
        name = clean_name(r["NAME"])
        la, lo = float(r["INTPTLAT"]), west(float(r["INTPTLONG"]))
        # A city, village or borough is usually also a Census place: keep one.
        if any(km(la, lo, a, b) < 8 for a, b in seen.get((name.lower(), st), ())):
            continue
        seen[(name.lower(), st)].append((la, lo))
        add("t", name, st, la, lo, pop.get(r["GEOID"], 0))

    # ZIP codes: labelled with the nearest named place.
    named = [(r[3], r[4]) for r in rows]
    ngrid = Grid(named, 0.25)
    zips = []
    for r in _gaz_rows(INPUTS["zcta"]):
        z = r["GEOID"]
        la, lo = float(r["INTPTLAT"]), west(float(r["INTPTLONG"]))
        near = ngrid.nearest(la, lo, 1)
        if not near:
            continue
        host = rows[near[0][1]]
        # 006-009 are Puerto Rico and the Virgin Islands (left out with Puerto Rico above);
        # 96799 and 969xx are American Samoa, Guam and the Northern Marianas.
        if z[:3] in ("006", "007", "008", "009", "969") or z == "96799" or host[2] not in STATES or near[0][0] > 150:
            continue
        el = elevation(la, lo)
        w = weather(la, lo, el)
        zips.append(["z", z, host[2], round(la, 4), round(lo, 4), round(el), 0, w["temp"], w["hum"], w["day"],
                     w["wind"], w["from"], w["avg"], w["station"], w["km"], host[1]])

    rows.sort(key=lambda r: (-r[6], r[1], r[2]))
    zips.sort(key=lambda r: r[1])
    stations = [[s["id"], s["name"], s["st"], round(s["lat"], 3), round(s["lon"], 3), round(s["elev"])] for s in climate]

    hashes = {k: sha256_file(p) for k, p in INPUTS.items()}
    hashes["code"] = str(PLACES_CODE)
    version = "pl1-places-" + hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()[:10]
    out = OUT_ROOT / version
    out.mkdir(parents=True, exist_ok=True)
    doc = {
        "version": version,
        "columns": ["kind", "name", "state", "lat", "lon", "elevFt", "pop2024", "tempF", "humidity", "dayTempF",
                    "windMph", "windFrom", "windAvgMph", "station", "stationKm", "near"],
        "notes": "kind p = Census place, t = town/township (county subdivision), z = ZIP code (name is the ZIP, near the closest place). "
                 "Weather is game time (6-9 pm LST, Apr-Sep) from NOAA 1991-2020 hourly normals; windMph is the resultant (prevailing) speed.",
        "stations": stations,
        "places": rows + zips,
    }
    (out / "places.json").write_text(json.dumps(doc, separators=(",", ":")))
    manifest = {"version": version, "inputs": hashes, "counts": {"places": sum(r[0] == "p" for r in rows),
                "towns": sum(r[0] == "t" for r in rows), "zips": len(zips), "stations": len(stations)}}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    (OUT_ROOT / "LATEST").write_text(version + "\n")
    print(f"places {version}: {manifest['counts']}")
    return out
