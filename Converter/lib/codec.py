"""Compact float blobs stored in the cache."""

from __future__ import annotations

import math
import struct
from array import array


def _nan() -> float:
    return float("nan")


def pack_samples(samples: list[tuple[float, float]]) -> bytes:
    buf = array("f")
    for lat, lon in samples:
        buf.append(float(lat))
        buf.append(float(lon))
    return struct.pack("<I", len(samples)) + buf.tobytes()


def unpack_samples(blob: bytes) -> array:
    count = struct.unpack_from("<I", blob)[0]
    buf = array("f")
    buf.frombytes(blob[4 : 4 + count * 8])
    return buf


def pack_cells(keys: list[int]) -> bytes:
    buf = array("Q")
    for key in keys:
        buf.append(int(key) & 0xFFFFFFFFFFFFFFFF)
    return struct.pack("<I", len(keys)) + buf.tobytes()


def unpack_cells(blob: bytes) -> set[int]:
    count = struct.unpack_from("<I", blob)[0]
    buf = array("Q")
    buf.frombytes(blob[4 : 4 + count * 8])
    return set(int(key) for key in buf)


def pack_series(columns: list[list[float]]) -> bytes:
    count = len(columns[0]) if columns else 0
    width = len(columns)
    buf = array("f")
    for column in columns:
        if len(column) != count:
            raise ValueError("Series columns differ in length")
        for value in column:
            if value is None or (isinstance(value, float) and math.isnan(value)):
                buf.append(_nan())
            else:
                buf.append(float(value))
    return struct.pack("<IH", count, width) + buf.tobytes()


def unpack_series(blob: bytes) -> list[list[float | None]]:
    count, width = struct.unpack_from("<IH", blob)
    buf = array("f")
    buf.frombytes(blob[6 : 6 + count * width * 4])
    columns: list[list[float | None]] = []
    for index in range(width):
        start = index * count
        column: list[float | None] = []
        for value in buf[start : start + count]:
            column.append(None if math.isnan(value) else float(value))
        columns.append(column)
    return columns
