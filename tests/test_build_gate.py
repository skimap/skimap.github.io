import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from tools import build_gate
from tools.build_gate import decide

NOW = datetime(2026, 12, 23, 9, 0, tzinfo=timezone.utc)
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
    build_gate.main(fetch=lambda url: b'{"paused": "2026-12-22T10:00:00Z"}')
    assert out.read_text() == f"go=true\neu={str(nightly).lower()}\nautomatic=false\n"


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

    build_gate.main(fetch=fetch)
    assert asked == ["https://tiles.siterkep.hu/latest.json"]
    assert out.read_text() == "other=1\ngo=true\neu=true\nautomatic=true\n"
    assert capsys.readouterr().out.strip()


def test_main_builds_when_the_manifest_cannot_be_read(tmp_path, monkeypatch):
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_EVENT_NAME", "push")
    monkeypatch.delenv("NIGHTLY", raising=False)
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))

    def fetch(url):
        raise OSError("down")

    build_gate.main(fetch=fetch)
    assert out.read_text() == "go=true\neu=false\nautomatic=true\n"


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
    assert out == ["-m", "tools.build_tiles", "--input", "build/gpx",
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
