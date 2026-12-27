"""live/deploy/weather.sh with stand-ins for docker, systemctl and curl: what it tells the live server, and what it refuses."""
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "live" / "deploy" / "weather.sh"
ANSWER = '{"hourly":{"time":["2026-01-15T00:00"]}}'


@pytest.fixture
def vm(tmp_path):
    class Vm:
        dropin = tmp_path / "units" / "skimap-live.service.d" / "weather.conf"

        def stand_in(self, name, text):
            f = tmp_path / "bin" / name
            f.write_text(f"#!/bin/bash\n{text}\n")
            f.chmod(0o755)

        def weather(self, answers):
            """Our own copy answers or not; the live server says so too, once it is told to use it."""
            own = f"echo '{ANSWER}'" if answers else "exit 7"
            self.stand_in("curl", f'case "$*" in *8787/health*) [ -e {self.dropin} ] && echo "ok 1a2b3c4 weather ok" || echo "ok 1a2b3c4";; *) {own};; esac')

        def run(self, *args):
            env = {**os.environ, "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "SKIMAP_SRC": str(tmp_path / "src"),
                   "SKIMAP_APP": str(tmp_path / "app"), "SKIMAP_UNITS": str(tmp_path / "units")}
            return subprocess.run(["bash", str(SCRIPT), *args], env=env, capture_output=True, text=True, timeout=60)

        def log(self):
            return (tmp_path / "log").read_text() if (tmp_path / "log").exists() else ""

    for name in ("bin", "units", "app/live", "src/live"):
        (tmp_path / name).mkdir(parents=True)
    (tmp_path / "app" / "live" / "server.py").write_text("WEATHER_URL")
    (tmp_path / "src" / "live" / "weather_check.py").write_text("")
    machine = Vm()
    for name in ("systemctl", "docker"):
        machine.stand_in(name, f'echo "{name} $*" >> {tmp_path}/log')
    machine.stand_in("sleep", "")
    machine.weather(True)
    return machine


def test_on_alone_and_off(vm):
    assert vm.run("on").returncode == 0
    assert vm.dropin.read_text() == "[Service]\nEnvironment=WEATHER_URL=http://127.0.0.1:8789\n"
    assert vm.run("alone").returncode == 0
    assert vm.dropin.read_text().endswith("Environment=WEATHER_FREE=off\n")
    off = vm.run("off")
    assert off.returncode == 0 and not vm.dropin.exists() and "ok 1a2b3c4" in off.stdout
    assert vm.log().count("systemctl restart skimap-live") == 3


def test_nothing_changes_while_our_copy_does_not_answer(vm):
    vm.weather(False)
    r = vm.run("on")
    assert r.returncode == 1 and "install" in r.stderr and not vm.dropin.exists() and vm.log() == ""


def test_an_old_server_is_updated_first(vm, tmp_path):
    (tmp_path / "app" / "live" / "server.py").write_text("old")
    assert "Update the servers first" in vm.run("on").stderr and not vm.dropin.exists()


def test_install_is_reachable_from_this_machine_only_and_limited(vm):
    r = vm.run("install")
    assert r.returncode == 0 and "Next:" in r.stdout, r.stderr
    run = next(line for line in vm.log().splitlines() if line.startswith("docker run"))
    assert "-p 127.0.0.1:8789:8080" in run and "--cpus 1 " in run and "--memory 1g " in run
    assert "@sha256:" in run and not vm.dropin.exists()


def test_remove_deletes_only_its_own(vm):
    assert vm.run("remove").returncode == 0
    lines = [line for line in vm.log().splitlines() if line.startswith("docker")]
    assert lines[:2] == ["docker rm -f skimap-weather", "docker volume rm skimap-weather"] and len(lines) == 3
