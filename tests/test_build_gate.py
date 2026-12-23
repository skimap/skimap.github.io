import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from tools import build_gate
from tools.build_gate import decide

NOW = datetime(2026, 12, 23, 9, 0, tzinfo=timezone.utc)  # a Wednesday
SUNDAY = datetime(2026, 12, 27, 2, 0, tzinfo=timezone.utc)
WORKFLOW = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "tiles.yml"


def built(hours, **extra):
    return {"built": (NOW - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ"), **extra}


@pytest.mark.parametrize("event, nightly, manifest, go, eu", [
    ("schedule", False, built(11), False, True),
    ("schedule", False, built(13), True, True),
    ("push", False, built(1), True, False),
    ("workflow_dispatch", False, built(1), True, False),
    ("workflow_dispatch", True, built(1), True, True),
    ("schedule", False, built(30, paused="2026-12-22T10:00:00Z"), False, True),
    ("push", False, built(30, paused="2026-12-22T10:00:00Z"), False, False),
    ("workflow_dispatch", True, built(30, paused="2026-12-22T10:00:00Z"), False, True),
    ("workflow_dispatch", False, built(30, paused="2026-12-22T10:00:00Z"), True, False),
    ("schedule", False, None, True, True),
    ("push", False, None, True, False),
    ("schedule", False, {"built": "yesterday"}, True, True),
    ("schedule", False, {"built": 5}, True, True),
    ("schedule", False, {}, True, True),
    ("schedule", False, [], True, True),
])
def test_decide(event, nightly, manifest, go, eu):
    got_go, got_eu, reason = decide(event, nightly, manifest, NOW)
    assert (got_go, got_eu) == (go, eu)
    assert reason and "\n" not in reason


@pytest.mark.parametrize("nightly", [False, True])
def test_a_run_with_accept_changes_is_the_owners_own(tmp_path, monkeypatch, nightly):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_EVENT_NAME", "workflow_dispatch")
    monkeypatch.setenv("NIGHTLY", str(nightly).lower())
    monkeypatch.setenv("ACCEPT_CHANGES", "old days binned")
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    build_gate.main(fetch=lambda url: b'{"paused": "2026-12-22T10:00:00Z"}', now=SUNDAY)
    assert out.read_text() == f"go=true\neu={str(nightly).lower()}\nautomatic=false\ncompare=false\n"


@pytest.mark.parametrize("day, event, nightly, compare", [
    (26, "workflow_dispatch", True, False),  # Saturday
    (27, "workflow_dispatch", True, True),  # Sunday, the day server's nightly
    (27, "schedule", False, True),
    (27, "push", False, True),
    (27, "workflow_dispatch", False, False),  # the owner's own start
    (28, "schedule", False, False),  # Monday
])
def test_automatic_builds_on_a_sunday_compare_the_cache(tmp_path, monkeypatch, day, event, nightly, compare):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_EVENT_NAME", event)
    monkeypatch.setenv("NIGHTLY", str(nightly).lower())
    monkeypatch.delenv("ACCEPT_CHANGES", raising=False)
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    build_gate.main(fetch=lambda url: b"{}", now=datetime(2026, 12, day, 23, 30, tzinfo=timezone.utc))
    assert f"compare={str(compare).lower()}\n" in out.read_text()


def test_main_writes_the_outputs(tmp_path, monkeypatch, capsys):
    out = tmp_path / "out"
    out.write_text("other=1\n")
    monkeypatch.setenv("GITHUB_EVENT_NAME", "workflow_dispatch")
    monkeypatch.setenv("NIGHTLY", "true")
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    asked = []

    def fetch(url):
        asked.append(url)
        return json.dumps({"built": "2026-01-01T00:00:00Z"}).encode()

    build_gate.main(fetch=fetch, now=NOW)
    assert asked == ["https://tiles.siterkep.hu/latest.json"]
    assert out.read_text() == "other=1\ngo=true\neu=true\nautomatic=true\ncompare=false\n"
    assert capsys.readouterr().out.strip()


def test_main_builds_when_the_manifest_cannot_be_read(tmp_path, monkeypatch):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_EVENT_NAME", "push")
    monkeypatch.delenv("NIGHTLY", raising=False)
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))

    def fetch(url):
        raise OSError("down")

    build_gate.main(fetch=fetch, now=NOW)
    assert out.read_text() == "go=true\neu=false\nautomatic=true\ncompare=false\n"


def run_blocks(text):
    """The shell text of every `run:` step."""
    lines = text.splitlines()
    blocks = []
    for i, line in enumerate(lines):
        m = re.match(r"(\s*(?:- )?)run:\s*(.*)$", line)
        if not m:
            continue
        indent, block = len(m.group(1)), [m.group(2)]
        for later in lines[i + 1:]:
            if later.strip() and len(later) - len(later.lstrip()) <= indent:
                break
            block.append(later)
        blocks.append("\n".join(block))
    return blocks


def job(text, name):
    m = re.search(rf"^  {name}:\n((?:    .*\n|\s*\n)*)", text, re.M)
    return m.group(1)


def test_workflow_keeps_inputs_out_of_the_shell():
    blocks = run_blocks(WORKFLOW.read_text())
    assert any("tools.build_gate" in b for b in blocks)
    for b in blocks:
        assert "${{ inputs." not in b
        assert "${{ github.event.inputs" not in b


def test_workflow_tiles_job_waits_for_the_gate():
    tiles = job(WORKFLOW.read_text(), "tiles")
    assert "    needs: gate\n" in tiles
    assert "    if: needs.gate.outputs.go == 'true'\n" in tiles


def test_workflow_queues_only_runs_that_build():
    text = WORKFLOW.read_text()
    assert not re.search(r"^concurrency:", text, re.M)
    assert "    concurrency:\n      group: tiles\n      cancel-in-progress: false\n" in job(text, "tiles")


def steps(name):
    """The steps of a job, each as its text."""
    text = job(WORKFLOW.read_text(), name)
    return re.split(r"^      - ", text.split("    steps:\n", 1)[1], flags=re.M)[1:]


def test_workflow_asks_the_gate_again_once_the_tiles_job_has_its_turn():
    checkout, recheck, *later = steps("tiles")
    assert "actions/checkout" in checkout
    assert "id: gate\n" in recheck and "run: python3 -m tools.build_gate\n" in recheck
    assert "NIGHTLY: ${{ inputs.nightly }}" in recheck
    assert "ACCEPT_CHANGES: ${{ inputs.accept_changes }}" in recheck
    for step in later:
        if "Remove the plaintext day export" in step:  # harmless cleanup, runs whatever happened
            continue
        assert re.search(r"^        if: .*steps\.gate\.outputs\.go == 'true'", step, re.M), step


@pytest.mark.parametrize("eu, budget", [("true", []), ("false", ["--eu-minutes", "0"]),
                                        ("", ["--eu-minutes", "0"])])
def test_workflow_build_step_budgets_european_sun(tmp_path, eu, budget):
    step, = [s for s in steps("tiles") if s.startswith("name: Build and publish\n")]
    assert "EU: ${{ steps.gate.outputs.eu }}" in step
    stub = tmp_path / "python"
    stub.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    stub.chmod(0o755)
    script, = run_blocks(step)
    env = {"PATH": f"{tmp_path}:{os.environ['PATH']}", "EU": eu, "AUTOMATIC": "false"}
    out = subprocess.run(["bash", "-euo", "pipefail", "-c", script.lstrip("|")], env=env,
                         capture_output=True, text=True, check=True).stdout.split()
    assert out == ["-m", "tools.build_tiles", "--input", "build/gpx", "--cache", "build/cache",
                   "--decisions", "build/day/decisions.json", "--removed", "build/day/removed.json", *budget]


@pytest.mark.parametrize("event, nightly, automatic", [
    ("push", False, True), ("schedule", False, True),
    ("workflow_dispatch", True, True), ("workflow_dispatch", False, False),
])
def test_only_an_owners_manual_start_is_not_automatic(tmp_path, monkeypatch, event, nightly, automatic):
    assert build_gate.is_automatic(event, nightly) is automatic
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_EVENT_NAME", event)
    monkeypatch.setenv("NIGHTLY", str(nightly).lower())
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    build_gate.main(fetch=lambda url: b"{}")
    assert f"automatic={str(automatic).lower()}\n" in out.read_text()


@pytest.mark.parametrize("automatic, flag", [("true", ["--automatic"]), ("false", []), ("", ["--automatic"])])
def test_workflow_tells_the_build_whether_it_is_automatic(tmp_path, automatic, flag):
    step, = [s for s in steps("tiles") if s.startswith("name: Build and publish\n")]
    assert "AUTOMATIC: ${{ steps.gate.outputs.automatic }}" in step
    stub = tmp_path / "python"
    stub.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    stub.chmod(0o755)
    script, = run_blocks(step)
    env = {"PATH": f"{tmp_path}:{os.environ['PATH']}", "EU": "true", "AUTOMATIC": automatic}
    out = subprocess.run(["bash", "-euo", "pipefail", "-c", script.lstrip("|")], env=env,
                         capture_output=True, text=True, check=True).stdout.split()
    assert [a for a in out if a == "--automatic"] == flag


@pytest.mark.parametrize("reason", ["", "the old days were binned; $(rm -rf x) `x`"])
def test_workflow_passes_the_reason_to_the_build(tmp_path, reason):
    step, = [s for s in steps("tiles") if s.startswith("name: Build and publish\n")]
    assert "ACCEPT_CHANGES: ${{ inputs.accept_changes }}" in step
    stub = tmp_path / "python"
    stub.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    stub.chmod(0o755)
    script, = run_blocks(step)
    env = {"PATH": f"{tmp_path}:{os.environ['PATH']}", "EU": "true", "AUTOMATIC": "false", "ACCEPT_CHANGES": reason}
    out = subprocess.run(["bash", "-euo", "pipefail", "-c", script.lstrip("|")], env=env,
                         capture_output=True, text=True, check=True).stdout.splitlines()
    assert out[out.index("build/day/removed.json") + 1:] == (["--accept-changes", reason] if reason else [])


@pytest.mark.parametrize("compare, flag", [("true", ["--compare-cache"]), ("false", []), ("", [])])
def test_workflow_build_step_compares_the_cache_when_the_gate_says(tmp_path, compare, flag):
    step = step_named("Build and publish")
    assert "COMPARE: ${{ steps.gate.outputs.compare }}" in step
    stub = tmp_path / "python"
    stub.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    stub.chmod(0o755)
    script, = run_blocks(step)
    env = {"PATH": f"{tmp_path}:{os.environ['PATH']}", "EU": "true", "AUTOMATIC": "false", "COMPARE": compare}
    out = subprocess.run(["bash", "-euo", "pipefail", "-c", script.lstrip("|")], env=env,
                         capture_output=True, text=True, check=True).stdout.split()
    assert [a for a in out if a == "--compare-cache"] == flag


def step_named(name):
    step, = [s for s in steps("tiles") if s.startswith(f"name: {name}\n")]
    return step


def position(name):
    return steps("tiles").index(step_named(name))


def test_workflow_keeps_the_build_cache_between_runs():
    restore, save = step_named("Restore the build cache"), step_named("Save the build cache")
    assert "uses: actions/cache/restore@v4" in restore and "uses: actions/cache/save@v4" in save
    for step in (restore, save):  # the same paths, or the saved entry is never found
        assert "path: |\n            build/cache\n            build/osm\n" in step
        # a run started again saves its own entry: a key that exists cannot be written
        assert "key: build-${{ github.run_id }}-${{ github.run_attempt }}\n" in step
        assert "continue-on-error: true\n" in step
    assert "restore-keys: build-\n" in restore
    assert "if: always() && steps.gate.outputs.go == 'true'\n" in save
    assert position("Restore the build cache") < position("Runs from OpenSkiData")
    assert position("Build and publish") < position("Save the build cache")
    for name in ("Runs from OpenSkiData", "Lifts from OpenSkiData", "Build and publish"):
        assert "SKIMAP_OSM_DIR: build/osm\n" in step_named(name)


def test_workflow_tests_a_commit_once():
    look, tests = step_named("Tests passed before"), step_named("Tests")
    save = step_named("Remember that the tests passed")
    for step in (look, save):
        assert "path: build/tests-passed\n" in step and "key: tests-passed-${{ github.sha }}\n" in step
        assert "continue-on-error: true\n" in step
    assert "lookup-only: true\n" in look and "id: tests-passed\n" in look
    assert ("if: steps.gate.outputs.go == 'true' && (steps.tests-passed.outputs.cache-hit != 'true'"
            " || steps.gate.outputs.compare == 'true')\n") in tests
    assert ": > build/tests-passed" in tests
    assert "if: steps.gate.outputs.go == 'true' && steps.tests-passed.outputs.cache-hit != 'true'\n" in save
    assert position("Tests passed before") < position("Tests") < position("Remember that the tests passed")


def test_workflow_makes_numpy_compute_alike_on_every_runner():
    tiles = job(WORKFLOW.read_text(), "tiles")
    env = tiles.split("    steps:\n")[0]
    assert '      NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR"\n' in env
    assert "      OPENBLAS_CORETYPE: Haswell\n" in env
