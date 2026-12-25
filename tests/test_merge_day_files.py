import json
import sys
from concurrent.futures import Future

import pytest

import merge


class SerialPool:
    submitted = []
    answer = ("Kaprun", (47.2, 12.7), False)

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def submit(self, fn, name):
        SerialPool.submitted.append(name)
        f = Future()
        f.set_result((name, None, *SerialPool.answer))
        return f


def index(tmp_path, monkeypatch):
    for n in ("a.gpx", "day-x_1-0.gpx", "b.gpx", "notes.txt"):
        (tmp_path / n).write_text("x")
    SerialPool.submitted = []
    monkeypatch.setattr(merge, "MERGE_DIRECTORY", str(tmp_path))
    monkeypatch.setattr(merge, "ProcessPoolExecutor", SerialPool)
    monkeypatch.setattr(merge, "as_completed", lambda fs: list(fs))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, "argv", ["merge.py", "--html-only"])
    merge.main()


def test_visitor_days_are_left_out_of_the_resort_list(tmp_path, monkeypatch):
    index(tmp_path, monkeypatch)
    assert sorted(SerialPool.submitted) == ["a.gpx", "b.gpx"]
    assert json.loads((tmp_path / "frontend/public/map_data.json").read_text()) == {"ski_areas": {"Kaprun": [47.2, 12.7]}}


@pytest.mark.parametrize("answer", [("Unknown", None, True), ("Unknown", None, False), ("Kaprun", (47.2, 12.7), True)])
def test_a_broken_resort_list_stops_the_run(tmp_path, monkeypatch, answer):
    monkeypatch.setattr(SerialPool, "answer", answer)
    with pytest.raises(SystemExit, match="no usable resort list"):
        index(tmp_path, monkeypatch)
    assert not (tmp_path / "frontend/public/map_data.json").exists()


def test_the_gpx_folder_can_be_overridden_by_the_environment():
    import subprocess
    out = subprocess.run([sys.executable, "-c", "import merge; print(merge.MERGE_DIRECTORY)"],
                         env={"SKIMAP_GPX_DIR": "build/gpx", "PATH": "/usr/bin:/bin"}, capture_output=True, text=True,
                         cwd=str(__import__("pathlib").Path(merge.__file__).parent))
    assert out.stdout.strip().endswith("build/gpx")
