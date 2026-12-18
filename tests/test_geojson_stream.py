import io
import json

import pytest

from tools.geojson_stream import iter_features


class Trickle(io.RawIOBase):
    """Hands out at most n bytes per read, so features and UTF-8 characters split across reads."""
    def __init__(self, data: bytes, n: int):
        self.data, self.n, self.pos = data, n, 0

    def read(self, size=-1):
        chunk = self.data[self.pos:self.pos + min(self.n, size if size > 0 else self.n)]
        self.pos += len(chunk)
        return chunk


FEATS = [{"geometry": {"type": "LineString", "coordinates": [[9.1, 47.2, 1300], [9.2, 47.3, 1200]]},
          "properties": {"id": "a", "name": "Fléche ö"}, "type": "Feature"},
         {"type": "Feature", "properties": {"id": "b"}, "geometry": {"type": "Point", "coordinates": [1, 2]}}]


@pytest.mark.parametrize("text", [
    json.dumps({"type": "FeatureCollection", "features": FEATS}, ensure_ascii=False),            # one line
    '{"type": "FeatureCollection", "features":[\n' + ",\n".join(json.dumps(f) for f in FEATS) + "\n]}",
    json.dumps({"type": "FeatureCollection", "features": FEATS}, indent=2, ensure_ascii=False),  # pretty
])
@pytest.mark.parametrize("n", [1, 7, 65536])
def test_reads_every_layout_in_any_chunk_size(text, n):
    got = list(iter_features(Trickle(text.encode("utf-8"), n), chunk_size=n))
    assert got == FEATS


def test_a_stream_cut_off_inside_the_features_raises():
    text = json.dumps({"type": "FeatureCollection", "features": FEATS})
    with pytest.raises(ValueError, match="ended"):
        list(iter_features(io.BytesIO(text[:-40].encode()), chunk_size=16))


def test_a_stream_cut_off_between_features_raises():
    text = '{"type":"FeatureCollection","features":[' + json.dumps(FEATS[0]) + ","
    with pytest.raises(ValueError, match="ended"):
        list(iter_features(io.BytesIO(text.encode()), chunk_size=16))


def test_no_features_array_raises():
    with pytest.raises(ValueError, match="features"):
        list(iter_features(io.BytesIO(b'{"type":"FeatureCollection"}')))


def test_empty_features_array_yields_nothing():
    assert list(iter_features(io.BytesIO(b'{"type":"FeatureCollection","features":[]}'))) == []
