"""The error the store raises; the server turns it into an HTTP status and a code."""


class StoreError(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
