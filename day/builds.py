"""Start and watch the map build (the `tiles.yml` GitHub Actions workflow).

Standard library only. Nothing is kept between calls, so a failed call leaves nothing stuck:
the next one simply asks GitHub again. The token is never put into an error or a log line.
"""
from __future__ import annotations

import http.client
import json
import urllib.error
import urllib.request
from datetime import datetime

TIMEOUT = 5  # seconds per GitHub call: starting a build makes two, and the client waits 8 s


class BuildError(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status = status
        self.code = code


class Builds:
    def __init__(self, token: str, repo: str = "skimap/skimap.github.io",
                 workflow: str = "tiles.yml", ref: str = "main", opener=urllib.request.urlopen):
        self.token, self.repo, self.workflow, self.ref, self.opener = token, repo, workflow, ref, opener

    def _call(self, method: str, path: str, body: dict | None = None) -> bytes:
        if not self.token:
            raise BuildError(503, "no_token")
        url = f"https://api.github.com/repos/{self.repo}/actions/workflows/{self.workflow}/{path}"
        headers = {"Authorization": "Bearer " + self.token,
                   "Accept": "application/vnd.github+json",
                   "X-GitHub-Api-Version": "2022-11-28"}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with self.opener(req, timeout=TIMEOUT) as r:
                return r.read()
        except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
            # HTTPError is a URLError; timeouts are OSError; a cut-off reply is an HTTPException
            raise BuildError(502, "github_failed") from None

    def _runs(self) -> list:
        """The ten newest runs, newest first."""
        raw = self._call("GET", "runs?per_page=10")
        try:
            return list(json.loads(raw)["workflow_runs"])
        except (ValueError, KeyError, TypeError):
            raise BuildError(502, "github_failed") from None

    def health(self, since: float) -> str | None:
        """"failed" when a run failed or timed out after `since` (epoch seconds, when the live map was
        published), else "ok"; None when there are no runs. A success proves nothing: the gate may
        have skipped the build, so only a newer map clears a failure."""
        runs = self._runs()
        if not runs:
            return None
        try:
            failed = any(datetime.fromisoformat(r["updated_at"].replace("Z", "+00:00")).timestamp() > since
                         for r in runs if r.get("conclusion") in ("failure", "timed_out"))
        except (KeyError, TypeError, ValueError, AttributeError):
            raise BuildError(502, "github_failed") from None
        return "failed" if failed else "ok"

    def latest(self) -> dict:
        """The unfinished run if there is one (a running one first), else the newest. A run the gate
        skips finishes within a minute, so the newest one can hide an older one still building."""
        runs = self._runs()
        try:
            if not runs:
                return {"state": "none", "started": None, "finished": None}
            unfinished = [r for r in runs if r["status"] != "completed"]
            run = next((r for r in unfinished if r["status"] == "in_progress"),
                       unfinished[0] if unfinished else runs[0])
            finished = None
            if run["status"] == "completed":
                state = "done" if run.get("conclusion") == "success" else "failed"
                finished = run.get("updated_at")
            else:
                # queued, waiting, pending, or a status GitHub adds for a run waiting its turn
                state = "running" if run["status"] == "in_progress" else "queued"
            return {"state": state, "started": run.get("run_started_at"), "finished": finished}
        except (KeyError, TypeError, AttributeError):
            raise BuildError(502, "github_failed") from None

    def start(self, nightly: bool = False) -> None:
        """Start a build; `nightly` also asks the workflow for new European sun."""
        if self.latest()["state"] in ("queued", "running"):
            raise BuildError(409, "already_running")
        body = {"ref": self.ref}
        if nightly:
            body["inputs"] = {"nightly": "true"}
        self._call("POST", "dispatches", body)
