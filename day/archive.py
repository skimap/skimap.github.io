"""One-off import of the GPX archive (the tracks/ folder the repository had until December 2026) into the day server.

    python3 -m day.archive TRACKS_DIR [--data DIR]

Every file under TRACKS_DIR becomes an archive track: the files directly in raw/all go on the map, the
rest wait in the studio's unsorted list. Originals are stored gzipped, byte for byte; the nightly export
carries them from then on. Run it by hand on the VM, once; running it again adds nothing new. Reads the
tracks folder only; the day server need not be stopped.
"""
import argparse
import os
import sys
from pathlib import Path

from .resorts import load_resorts
from .store import DayStore
from .tracks import unique_name  # noqa: F401  (the archive's naming rule lives with the track model)


def walk_archive(root: Path) -> list[tuple[Path, bool]]:
    """[(file, on_map)]: the .gpx files directly in root/raw/all first (sorted, True), then every other .gpx
    under root in posix path order (False). Symlinks are skipped."""
    root = Path(root)
    all_dir = root / "raw" / "all"
    first, rest = [], []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not (Path(dirpath) / d).is_symlink()]
        for name in filenames:
            p = Path(dirpath) / name
            if not name.lower().endswith(".gpx") or p.is_symlink() or not p.is_file():
                continue
            (first if p.parent == all_dir else rest).append(p)
    key = lambda p: p.relative_to(root).as_posix()
    return [(p, True) for p in sorted(first, key=key)] + [(p, False) for p in sorted(rest, key=key)]


def import_archive(store, root: Path) -> dict:
    root = Path(root)
    summary = {"added_map": 0, "added_unsorted": 0, "duplicates": 0, "unreadable": 0, "by_resort": {}}
    for p, on_map in walk_archive(root):
        got = store.add_archive_track(p.read_bytes(), p.relative_to(root).as_posix(), on_map)
        if got["status"] == "duplicate":
            summary["duplicates"] += 1
            continue
        summary["added_map" if on_map else "added_unsorted"] += 1
        if not got["readable"]:
            summary["unreadable"] += 1
        name = got.get("resort") or "Unknown"
        summary["by_resort"][name] = summary["by_resort"].get(name, 0) + 1
    with store._lock, store._db:
        store._db.execute("insert or replace into meta(key, value) values('archive_imported', '1')")
    store.log_note("import", "import", "archive", "", after=summary, role="owner")
    return summary


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tracks_dir", metavar="TRACKS_DIR")
    ap.add_argument("--data", default=os.environ.get("DAY_DATA", "/var/lib/skimap-day"))
    args = ap.parse_args(argv)
    root = Path(args.tracks_dir)
    if not (root / "raw" / "all").is_dir():
        ap.error(f"no raw/all folder under {args.tracks_dir}")  # exits 2
    store = DayStore(args.data, b"", (), prune_push=False, resorts=load_resorts())
    s = import_archive(store, root)
    print(f"archive import: {s['added_map']} on the map, {s['added_unsorted']} unsorted, "
          f"{s['duplicates']} duplicates, {s['unreadable']} without readable points")
    for name, n in sorted(s["by_resort"].items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"  {name}: {n}")


if __name__ == "__main__":
    main()
