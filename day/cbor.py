"""A small, strict CBOR decoder for WebAuthn data.

Definite-length items of major types 0-5 and the simple values false, true
and null only. Tags, floats, indefinite lengths, duplicate map keys and
trailing bytes are refused. Input is untrusted: depth and item counts are
bounded and lengths are checked against the bytes that are really there.
"""


class CborError(ValueError):
    pass


def loads(data, max_depth=8, max_items=1024):
    value, end = loads_prefix(data, max_depth, max_items)
    if end != len(data):
        raise CborError("trailing bytes")
    return value


def loads_prefix(data, max_depth=8, max_items=1024):
    """Decode one item from the start of data; return (value, end offset)."""
    if not isinstance(data, (bytes, bytearray)):
        raise CborError("not bytes")
    state = {"items": 0}
    return _item(bytes(data), 0, max_depth, max_items, state)


def _item(buf, pos, depth, max_items, state):
    if depth < 0:
        raise CborError("too deep")
    state["items"] += 1
    if state["items"] > max_items:
        raise CborError("too many items")
    if pos >= len(buf):
        raise CborError("truncated")
    ib = buf[pos]
    major, info = ib >> 5, ib & 31
    pos += 1
    if major == 7:
        if info == 20:
            return False, pos
        if info == 21:
            return True, pos
        if info == 22:
            return None, pos
        raise CborError("unsupported simple value")
    if major == 6:
        raise CborError("tags are not allowed")
    if info < 24:
        arg = info
    elif info in (24, 25, 26, 27):
        size = 1 << (info - 24)
        if pos + size > len(buf):
            raise CborError("truncated")
        arg = int.from_bytes(buf[pos:pos + size], "big")
        pos += size
    else:
        raise CborError("indefinite or reserved length")
    if major == 0:
        return arg, pos
    if major == 1:
        return -1 - arg, pos
    if major in (2, 3):
        if arg > len(buf) - pos:
            raise CborError("truncated")
        raw = buf[pos:pos + arg]
        pos += arg
        if major == 2:
            return raw, pos
        try:
            return raw.decode("utf-8"), pos
        except UnicodeDecodeError:
            raise CborError("bad utf-8") from None
    if major == 4:
        if arg > max_items or arg > len(buf) - pos:
            raise CborError("too many items")
        out = []
        for _ in range(arg):
            v, pos = _item(buf, pos, depth - 1, max_items, state)
            out.append(v)
        return out, pos
    # major 5
    if arg > max_items or arg * 2 > len(buf) - pos:
        raise CborError("too many items")
    out = {}
    for _ in range(arg):
        k, pos = _item(buf, pos, depth - 1, max_items, state)
        if not isinstance(k, (int, str, bytes)) or isinstance(k, bool):
            raise CborError("bad map key")
        if k in out:
            raise CborError("duplicate key")
        v, pos = _item(buf, pos, depth - 1, max_items, state)
        out[k] = v
    return out, pos
