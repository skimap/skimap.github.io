"""Read the features of a GeoJSON FeatureCollection from a byte stream, one at a time.

OpenSkiData's files are hundreds of megabytes and their layout changes (one feature per line, or not,
and keys in any order), so nothing here depends on whitespace or key order. A stream that ends
before the features array closes raises: a cut-off download must not pass for a short file.
"""
import codecs
import json
import re

_START = re.compile(r'"features"\s*:\s*\[')


def iter_features(stream, chunk_size=65536):
    """Yield each Feature dict of a FeatureCollection read from `stream` (anything with read(n) -> bytes)."""
    utf8 = codecs.getincrementaldecoder("utf-8")()
    decoder = json.JSONDecoder()
    buf = ""
    in_features = False

    while True:
        raw = stream.read(chunk_size)
        buf += utf8.decode(raw, final=not raw)

        if not in_features:
            m = _START.search(buf)
            if m:
                buf = buf[m.end():]
                in_features = True
            elif len(buf) > 1024:
                buf = buf[-64:]  # keep enough to find the key if it straddles two reads

        if in_features:
            while True:
                buf = buf.lstrip(" \t\r\n,")
                if not buf:
                    break
                if buf[0] == "]":
                    return
                try:
                    feat, idx = decoder.raw_decode(buf)
                except json.JSONDecodeError:
                    break  # the feature continues in the next read
                buf = buf[idx:]
                yield feat

        if not raw:
            if not in_features:
                raise ValueError("GeoJSON stream has no 'features' array")
            raise ValueError("GeoJSON stream ended before its features array closed (download cut off?)")
