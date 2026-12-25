"""day/deploy/update.sh with a stand-in for systemctl and curl: it updates, goes back by itself, and goes back when told."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "day" / "deploy" / "update.sh"
pytestmark = pytest.mark.skipif(not shutil.which("rsync") or not shutil.which("git"), reason="needs rsync and git")


@pytest.fixture
def vm(tmp_path):
    def git(*args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=tmp_path / "origin",
                       check=True, capture_output=True)

    class Vm:
        app = tmp_path / "app"

        def push(self, text):
            for name in ("live", "day"):
                (tmp_path / "origin" / name / "server.py").write_text(text)
            git("add", "-A")
            git("commit", "-m", text)

        def run(self, *args):
            env = {**os.environ, "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "SKIMAP_SRC": str(tmp_path / "src"),
                   "SKIMAP_APP": str(self.app), "SKIMAP_UNITS": str(tmp_path / "units")}
            return subprocess.run(["bash", str(SCRIPT), *args], env=env, capture_output=True, text=True, timeout=60)

        def runs(self):
            return [(self.app / n / "server.py").read_text() for n in ("live", "day")]

    for name in ("origin/live/deploy", "origin/day/deploy", "bin", "units", "app"):
        (tmp_path / name).mkdir(parents=True)
    git("init", "-b", "main")
    for name in ("live", "day"):
        unit = tmp_path / "origin" / name / "deploy" / f"skimap-{name}.service"
        unit.write_text("unit")
        shutil.copy(unit, tmp_path / "units")
    # a server answers unless its code says "broken"
    (tmp_path / "bin" / "curl").write_text(f'#!/bin/bash\ngrep -q broken {tmp_path}/app/day/server.py && exit 7\necho "ok $(cat {tmp_path}/app/VERSION)"\n')
    (tmp_path / "bin" / "systemctl").write_text("#!/bin/bash\n")
    (tmp_path / "bin" / "sleep").write_text("#!/bin/bash\n")
    for f in (tmp_path / "bin").iterdir():
        f.chmod(0o755)
    machine = Vm()
    machine.push("one")
    subprocess.run(["git", "clone", "-q", f"file://{tmp_path / 'origin'}", str(tmp_path / "src")], check=True)
    return machine


def test_update_twice_then_back(vm):
    first = vm.run()
    assert first.returncode == 0 and vm.runs() == ["one", "one"] and "Updated to" in first.stdout and "Note" not in first.stdout
    vm.push("two")
    assert vm.run().returncode == 0 and vm.runs() == ["two", "two"]
    assert vm.run().returncode == 0                      # again, with nothing new: "back" still means the first
    back = vm.run("back")
    assert back.returncode == 0 and vm.runs() == ["one", "one"], back.stderr


def test_a_version_that_does_not_answer_is_taken_back(vm):
    vm.run()
    vm.push("broken")
    r = vm.run()
    assert r.returncode == 1 and "going back" in r.stderr and vm.runs() == ["one", "one"]


def test_there_is_nothing_to_go_back_to_at_first(vm):
    r = vm.run("back")
    assert r.returncode == 1 and "no earlier version" in r.stderr


def test_a_unit_file_that_differs_is_told(vm):
    (vm.app.parent / "units" / "skimap-day.service").write_text("mine")
    out = vm.run().stdout
    assert "skimap-day.service is not the one" in out and "skimap-live.service is not" not in out
