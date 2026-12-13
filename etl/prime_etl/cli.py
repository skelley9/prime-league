"""Command line entry point: python3 -m etl.prime_etl.cli <command>."""
from __future__ import annotations

import argparse

from . import sources


def main() -> None:
    ap = argparse.ArgumentParser(prog="prime_etl")
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="download sources and verify checksums")
    f.add_argument("--update-lock", action="store_true")
    f.add_argument("--force", action="store_true")
    b = sub.add_parser("build", help="build the versioned dataset from raw sources")
    b.add_argument("--out", default=None)
    sub.add_parser("check", help="integrity checks on the latest build")
    sub.add_parser("audit", help="completeness and accuracy audit of the latest build")
    sub.add_parser("places", help="build U.S. places with elevation and game-time weather")
    sub.add_parser("splits", help="build park splits by field and handedness from play-by-play")
    a = sub.add_parser("all", help="fetch + build + check")
    a.add_argument("--update-lock", action="store_true")
    args = ap.parse_args()

    if args.cmd in ("fetch", "all"):
        sources.fetch(update_lock=getattr(args, "update_lock", False), force=getattr(args, "force", False))
    if args.cmd in ("build", "all"):
        from .build import build

        build(out=getattr(args, "out", None))
    if args.cmd in ("places", "all"):
        from .places import build_places

        build_places()
    if args.cmd in ("splits", "all"):
        from .splits import build_splits

        build_splits()
    if args.cmd in ("check", "all"):
        from .check import check

        rc = check()
        if rc or args.cmd == "check":
            raise SystemExit(rc)
    if args.cmd in ("audit", "all"):
        from .audit import audit

        raise SystemExit(audit())


if __name__ == "__main__":
    main()
