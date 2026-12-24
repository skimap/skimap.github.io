from __future__ import annotations


class LiveError(Exception):
    def __init__(self, status: int, code: str, retry_after: int | None = None):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.retry_after = retry_after
