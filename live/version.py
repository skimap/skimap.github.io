"""Which commit runs here: day/deploy/update.sh writes it into VERSION beside the packages."""
from pathlib import Path


def version() -> str:
    try:
        return (Path(__file__).resolve().parent.parent / "VERSION").read_text(encoding="ascii").strip()[:40]
    except (OSError, ValueError):
        return ""
