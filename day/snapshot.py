"""Nightly snapshot of the day server's data, for the homeserver to pull (pull-based backups).

    python3 -m day.snapshot [--data /var/lib/skimap-day] [--out /var/lib/skimap-day-backup]

Writes into OUT: day.db (a consistent copy made with SQLite's online backup, so uploads arriving
meanwhile are safe), originals/ (the uploaded GPX files and the archive's, new ones copied, deleted ones
removed), deleted.txt (what people deleted, so that restoring an older copy does not bring it back) and
SNAPSHOT.json (time and counts, which the pull script checks). Files are 0640 so the backup
account, in the snapshot's group, can read them over a read-only rsync login; the live data
stays 0700. Runs as the day server's user. See docs/setup-backups.md.
"""
import argparse
import json
import os
import shutil
import sqlite3
import time
from pathlib import Path

MODE = 0o640


def _copy_db(src: Path, dst: Path) -> dict:
    if not src.exists():
        raise FileNotFoundError(src)
    tmp = dst.with_name(dst.name + ".tmp")
    tmp.unlink(missing_ok=True)
    with sqlite3.connect(src) as live, sqlite3.connect(tmp) as out:
        live.backup(out)
        if out.execute("pragma integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("snapshot failed SQLite's integrity check")
        tables = {r[0] for r in out.execute("select name from sqlite_master where type='table'")}
        counts = {t: out.execute(f"select count(*) from {t}").fetchone()[0]
                  for t in ("uploads", "parts", "tracks") if t in tables or t != "tracks"}
    out.close()
    live.close()
    os.chmod(tmp, MODE)
    os.replace(tmp, dst)
    return counts


def _sync_originals(src: Path, dst: Path) -> int:
    dst.mkdir(exist_ok=True)
    os.chmod(dst, 0o750)
    have = {p.name: p for p in src.iterdir() if p.is_file() and not p.name.endswith(".tmp")} if src.exists() else {}
    for p in dst.iterdir():
        if p.name not in have:
            p.unlink()
    for name, p in have.items():
        target = dst / name
        st = p.stat()
        if target.exists() and target.stat().st_size == st.st_size and int(target.stat().st_mtime) == int(st.st_mtime):
            continue  # originals never change once written
        tmp = dst / (name + ".tmp")
        shutil.copy2(p, tmp)
        os.chmod(tmp, MODE)
        os.replace(tmp, target)
    return len(have)


def snapshot(data: Path, out: Path) -> dict:
    """Refresh the snapshot in `out` from the live data in `data`; returns what SNAPSHOT.json holds."""
    data, out = Path(data), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    counts = _copy_db(data / "day.db", out / "day.db")  # first: a missing database changes nothing
    info = {"time": time.time(), **counts, "originals": _sync_originals(data / "originals", out / "originals")}
    if (data / "deleted.txt").exists():
        shutil.copyfile(data / "deleted.txt", out / "deleted.txt.tmp")
        os.chmod(out / "deleted.txt.tmp", MODE)
        os.replace(out / "deleted.txt.tmp", out / "deleted.txt")
    tmp = out / "SNAPSHOT.json.tmp"
    tmp.write_text(json.dumps(info))
    os.chmod(tmp, MODE)
    os.replace(tmp, out / "SNAPSHOT.json")
    return info


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.environ.get("DAY_DATA", "/var/lib/skimap-day"))
    ap.add_argument("--out", default="/var/lib/skimap-day-backup")
    args = ap.parse_args(argv)
    info = snapshot(Path(args.data), Path(args.out))
    print(f"snapshot: {info['uploads']} uploads, {info['parts']} parts, {info['originals']} originals -> {args.out}")


if __name__ == "__main__":
    main()
