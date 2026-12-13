"""Source registry, downloads, and checksum lock.

Every upstream file is listed here with its license. `fetch` downloads into
data/raw/<source>/ and verifies against etl/sources.lock.json. If an upstream
file changes, the build fails until someone runs `fetch --update-lock` and
commits the new lock, so every dataset version is traceable to exact inputs.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "data" / "raw"
LOCK_PATH = REPO_ROOT / "etl" / "sources.lock.json"

LAHMAN_SHARE = "y1prhc795jk8zvmelfd3jq7tl389y6cd"
LAHMAN_FILES = {
    # Lahman 2025 release (stats through the 2025 season), SABR official Box share.
    "People.csv": "f_2084263017537",
    "Batting.csv": "f_2084272468053",
    "Pitching.csv": "f_2084261668691",
    "Fielding.csv": "f_2084272585201",
    "Appearances.csv": "f_2084267195632",
    "Teams.csv": "f_2084266946255",
    "TeamsFranchises.csv": "f_2084266696141",
    "Parks.csv": "f_2084275487842",
    "HomeGames.csv": "f_2084264259926",
    "readme2025.txt": "f_2084259918153",
}

CHADWICK_SHARDS = [f"people-{c}.csv" for c in "0123456789abcdef"]
EVENT_DECADES = list(range(1900, 2030, 10))


@dataclass(frozen=True)
class SourceFile:
    source: str  # lahman | retrosheet | chadwick | census | noaa
    name: str  # file name under data/raw/<source>/
    url: str
    license: str
    # Floating sources track a moving upstream (no pinnable URL). A changed hash is
    # a warning, not an error; the actual hash is recorded in the build manifest.
    floating: bool = False
    # Pin one file inside an archive instead of the whole archive: Retrosheet's
    # biodata.zip is rewritten whenever a player bio changes, but the ETL reads only
    # ballparks0.csv from it (D-110).
    member: str | None = None


def all_sources() -> list[SourceFile]:
    files: list[SourceFile] = []
    for name, fid in LAHMAN_FILES.items():
        files.append(
            SourceFile(
                "lahman",
                name,
                "https://sabr.box.com/index.php?rm=box_download_shared_file"
                f"&shared_name={LAHMAN_SHARE}&file_id={fid}",
                "CC BY-SA 3.0",
            )
        )
    files.append(
        SourceFile(
            "retrosheet",
            "gl1871_2025.zip",
            "https://www.retrosheet.org/gamelogs/gl1871_2025.zip",
            "Retrosheet notice",
        )
    )
    # Negro Leagues game-level data (game info and team box totals, 1903-1962) and the
    # ballpark list (names and cities for every Retrosheet park code, Negro Leagues included).
    files.append(SourceFile("retrosheet", "negroleagues.zip", "https://www.retrosheet.org/downloads/negroleagues.zip",
                            "Retrosheet notice"))
    files.append(SourceFile("retrosheet", "biodata.zip", "https://www.retrosheet.org/downloads/biodata.zip",
                            "Retrosheet notice", member="ballparks0.csv"))
    # Play-by-play event files by decade (D-120): park splits by field and by handedness.
    for decade in EVENT_DECADES:
        files.append(SourceFile("retrosheet", f"events/{decade}seve.zip", f"https://www.retrosheet.org/events/{decade}seve.zip",
                                "Retrosheet notice"))
    for shard in CHADWICK_SHARDS:
        files.append(
            SourceFile(
                "chadwick",
                shard,
                f"https://raw.githubusercontent.com/chadwickbureau/register/master/data/{shard}",
                "ODC-BY 1.0",
                floating=True,
            )
        )
    # U.S. places and ballpark weather (D-099): public domain, U.S. Government works.
    gaz = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer"
    for kind in ("place", "cousubs", "zcta"):
        files.append(SourceFile("census", f"2024_Gaz_{kind}_national.zip", f"{gaz}/2024_Gaz_{kind}_national.zip", PUBLIC_DOMAIN))
    files.append(SourceFile("census", "sub-est2024.csv",
                            "https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/cities/totals/sub-est2024.csv",
                            PUBLIC_DOMAIN))
    files.append(SourceFile("noaa", "hourly_by_station.tar.gz",
                            "https://www.ncei.noaa.gov/data/normals-hourly/1991-2020/archive/"
                            "us-climate-normals_1991-2020_v1.0.0_hourly_multivariate_by-station_c20210423.tar.gz",
                            PUBLIC_DOMAIN))
    # The station list is rewritten upstream as stations open and close; only elevations are used.
    files.append(SourceFile("noaa", "ghcnd-stations.txt", "https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt",
                            PUBLIC_DOMAIN, floating=True))
    return files


PUBLIC_DOMAIN = "Public domain (U.S. Government work)"
# Sources of the separate places build; they don't change the player dataset's version.
PLACES_SOURCES = ("census/", "noaa/", "retrosheet/events/")  # and of the park splits build (D-120)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_member(path: Path, member: str) -> tuple[str, int]:
    """Hash of one file inside a zip archive, and its size."""
    import zipfile

    h = hashlib.sha256()
    size = 0
    with zipfile.ZipFile(path) as z, z.open(member) as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def load_lock() -> dict:
    if LOCK_PATH.exists():
        return json.loads(LOCK_PATH.read_text())
    return {"files": {}}


def _download(url: str, dest: Path, attempts: int = 4) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    delay = 2.0
    for i in range(attempts):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "prime-league-etl/0.1"})
            with urllib.request.urlopen(req, timeout=120) as r, tmp.open("wb") as f:
                shutil.copyfileobj(r, f)
            tmp.replace(dest)
            return
        except Exception as e:  # noqa: BLE001
            if i == attempts - 1:
                raise RuntimeError(f"download failed: {url}: {e}") from e
            time.sleep(delay)
            delay *= 2


def fetch(update_lock: bool = False, force: bool = False) -> None:
    lock = load_lock()
    locked = lock.setdefault("files", {})
    changed: list[str] = []
    actual: dict[str, dict] = {}
    for sf in all_sources():
        key = f"{sf.source}/{sf.name}"
        dest = RAW_DIR / sf.source / sf.name
        if force or not dest.exists():
            print(f"fetch {key}", file=sys.stderr)
            _download(sf.url, dest)
        if sf.member:
            digest, size = sha256_member(dest, sf.member)
            entry = {"sha256": digest, "bytes": size, "member": sf.member, "url": sf.url, "license": sf.license}
        else:
            digest = sha256_file(dest)
            entry = {"sha256": digest, "bytes": dest.stat().st_size, "url": sf.url, "license": sf.license}
        prev = locked.get(key)
        if prev is None or prev["sha256"] != digest:
            if sf.floating and prev is not None and not update_lock:
                print(f"warning: floating source {key} changed upstream (ID crosswalk only)", file=sys.stderr)
                actual[key] = entry
                continue
            if update_lock:
                locked[key] = entry
                changed.append(key)
            else:
                raise SystemExit(
                    f"checksum mismatch for {key}: lock={prev and prev['sha256']} got={digest}.\n"
                    "Upstream changed. Review, then run: python3 -m etl.prime_etl.cli fetch --update-lock"
                )
    if actual:
        (RAW_DIR / "floating.json").write_text(json.dumps(actual, indent=2))
    if update_lock:
        lock["updated"] = time.strftime("%Y-%m-%d")
        LOCK_PATH.write_text(json.dumps(lock, indent=2, sort_keys=True) + "\n")
        print(f"lock updated ({len(changed)} changed)", file=sys.stderr)


def raw_path(source: str, name: str) -> Path:
    p = RAW_DIR / source / name
    if not p.exists():
        raise SystemExit(f"missing raw file {p}; run fetch first")
    return p


def sources_fingerprint() -> str:
    """Short hash of the lock: identifies the exact inputs of a build."""
    lock = load_lock()
    files = {k: v for k, v in lock.get("files", {}).items() if not k.startswith(PLACES_SOURCES)}
    blob = json.dumps(files, sort_keys=True).encode()
    return hashlib.sha256(blob).hexdigest()[:12]


if __name__ == "__main__":  # pragma: no cover
    fetch(update_lock="--update-lock" in sys.argv, force="--force" in os.environ.get("FORCE", ""))
