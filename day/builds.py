"""Start and watch the map build (the `tiles.yml` GitHub Actions workflow).

Standard library only. Nothing is kept between calls, so a failed call leaves nothing stuck:
the next one simply asks GitHub again. The token is never put into an error or a log line.
"""
from __future__ import annotations

import http.client
import json
import urllib.error
import urllib.request

QUEUED = {"queued", "waiting", "requested", "pending"}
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

    def latest(self) -> dict:
        raw = self._call("GET", "runs?per_page=1")
        try:
            runs = json.loads(raw)["workflow_runs"]
            if not runs:
                return {"state": "none", "started": None, "finished": None}
            run = runs[0]
            status = run.get("status")
            if status in QUEUED:
                state = "queued"
            elif status == "in_progress":
                state = "running"
            elif status == "completed":
                state = "done" if run.get("conclusion") == "success" else "failed"
            else:
                raise ValueError(status)
            finished = run.get("updated_at") if status == "completed" else None
            return {"state": state, "started": run.get("run_started_at"), "finished": finished}
        except (ValueError, KeyError, TypeError, AttributeError):
            raise BuildError(502, "github_failed") from None

    def start(self, nightly: bool = False) -> None:
        """Start a build; `nightly` also asks the workflow for new European sun."""
        if self.latest()["state"] in ("queued", "running"):
            raise BuildError(409, "already_running")
        body = {"ref": self.ref}
        if nightly:
            body["inputs"] = {"nightly": "true"}
        self._call("POST", "dispatches", body)
