"""Distance, simplification, grid keys, and polyline encoding."""

from __future__ import annotations

import math

EARTH_M = 6_371_000.0
SEMICIRCLE = 180.0 / 2_147_483_648.0


def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_M * math.asin(min(1.0, math.sqrt(a)))


def is_real_coord(lat: float, lon: float) -> bool:
    if abs(lat) > 90 or abs(lon) > 180:
        return False
    return abs(lat) >= 0.5 or abs(lon) >= 0.5


def semicircles_to_deg(value) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if abs(number) <= 180:
        return number
    return number * SEMICIRCLE


def _project(lat: float, lon: float, lat0: float) -> tuple[float, float]:
    x = math.radians(lon) * EARTH_M * math.cos(math.radians(lat0))
    y = math.radians(lat) * EARTH_M
    return x, y


def _perp_distance(point, start, end) -> float:
    px, py = point
    ax, ay = start
    bx, by = end
    dx = bx - ax
    dy = by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def radial_simplify(points: list[tuple[float, float]], min_m: float) -> list[tuple[float, float]]:
    if len(points) < 3:
        return list(points)
    kept = [points[0]]
    for point in points[1:]:
        if haversine(kept[-1][0], kept[-1][1], point[0], point[1]) >= min_m:
            kept.append(point)
    if kept[-1] != points[-1]:
        kept.append(points[-1])
    return kept


def douglas_peucker(points: list[tuple[float, float]], epsilon_m: float) -> list[tuple[float, float]]:
    if len(points) < 3:
        return list(points)
    lat0 = points[len(points) // 2][0]
    projected = [_project(lat, lon, lat0) for lat, lon in points]
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        max_dist = -1.0
        index = None
        anchor = projected[start]
        finish = projected[end]
        for i in range(start + 1, end):
            dist = _perp_distance(projected[i], anchor, finish)
            if dist > max_dist:
                max_dist = dist
                index = i
        if index is not None and max_dist > epsilon_m:
            keep[index] = True
            stack.append((start, index))
            stack.append((index, end))
    return [points[i] for i, flag in enumerate(keep) if flag]


def path_length(points: list[tuple[float, float]]) -> float:
    total = 0.0
    for i in range(1, len(points)):
        total += haversine(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])
    return total


def sample_every(points: list[tuple[float, float]], step_m: float) -> list[tuple[float, float]]:
    if not points:
        return []
    if len(points) == 1:
        return [points[0]]
    sampled = [points[0]]
    carry = 0.0
    prev = points[0]
    for point in points[1:]:
        seg = haversine(prev[0], prev[1], point[0], point[1])
        if seg <= 0:
            prev = point
            continue
        cursor_lat, cursor_lon = prev
        remaining = seg
        guard = 0
        while carry + remaining >= step_m and guard < 100000:
            guard += 1
            need = step_m - carry
            frac = 0.0 if remaining <= 0 else min(1.0, need / remaining)
            cursor_lat = cursor_lat + (point[0] - cursor_lat) * frac
            cursor_lon = cursor_lon + (point[1] - cursor_lon) * frac
            sampled.append((cursor_lat, cursor_lon))
            remaining -= need
            carry = 0.0
        carry += remaining
        prev = point
    end = points[-1]
    if haversine(sampled[-1][0], sampled[-1][1], end[0], end[1]) > 1:
        sampled.append(end)
    return sampled


def cell_yx(lat: float, lon: float, grid_m: float) -> tuple[int, int]:
    y = math.floor(lat * 111_320.0 / grid_m)
    x = math.floor(lon * 111_320.0 * math.cos(math.radians(lat)) / grid_m)
    return int(y), int(x)


def pack_cell(y: int, x: int) -> int:
    return ((y & 0xFFFFFFFF) << 32) | (x & 0xFFFFFFFF)


def unpack_cell(key: int) -> tuple[int, int]:
    x = key & 0xFFFFFFFF
    y = (key >> 32) & 0xFFFFFFFF
    if x >= 0x80000000:
        x -= 0x100000000
    if y >= 0x80000000:
        y -= 0x100000000
    return y, x


def cells_for_track(samples: list[tuple[float, float]], grid_m: float) -> list[int]:
    keys: set[int] = set()
    if not samples:
        return []
    step = max(grid_m * 0.5, 1.0)
    for index, (lat, lon) in enumerate(samples):
        y, x = cell_yx(lat, lon, grid_m)
        keys.add(pack_cell(y, x))
        if index == 0:
            continue
        prev_lat, prev_lon = samples[index - 1]
        dist = haversine(prev_lat, prev_lon, lat, lon)
        pieces = max(1, int(dist // step))
        for piece in range(pieces):
            frac = piece / pieces
            mid_lat = prev_lat + (lat - prev_lat) * frac
            mid_lon = prev_lon + (lon - prev_lon) * frac
            cy, cx = cell_yx(mid_lat, mid_lon, grid_m)
            keys.add(pack_cell(cy, cx))
    return sorted(keys)


def dilate(keys, radius: int = 1) -> set[int]:
    out: set[int] = set()
    for key in keys:
        y, x = unpack_cell(int(key))
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                out.add(pack_cell(y + dy, x + dx))
    return out


def cells_covering(lat: float, lon: float, radius_m: float, grid_m: float) -> list[int]:
    y, x = cell_yx(lat, lon, grid_m)
    span = int(math.ceil(radius_m / grid_m)) + 1
    keys = []
    for dy in range(-span, span + 1):
        for dx in range(-span, span + 1):
            keys.append(pack_cell(y + dy, x + dx))
    return keys


def foot_on_segment(lat: float, lon: float, lat1: float, lon1: float, lat2: float, lon2: float) -> tuple[float, float]:
    """Closest point on a segment: distance in metres and fraction from the start."""
    px, py = _project(lat, lon, lat)
    ax, ay = _project(lat1, lon1, lat)
    bx, by = _project(lat2, lon2, lat)
    dx = bx - ax
    dy = by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay), 0.0
    fraction = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    fraction = max(0.0, min(1.0, fraction))
    return math.hypot(px - (ax + fraction * dx), py - (ay + fraction * dy)), fraction


def track_passages(
    lat: float,
    lon: float,
    points: list[tuple[float, float, float]],
    radius_m: float,
) -> list[float]:
    """Along-track distance of the closest point each time the track enters the radius."""
    if not points:
        return []
    visits: list[float] = []
    inside = False
    best_gap = float("inf")
    best_along = 0.0

    def enter(gap: float, along: float) -> None:
        nonlocal inside, best_gap, best_along
        if not inside:
            inside = True
            best_gap = float("inf")
        if gap < best_gap:
            best_gap = gap
            best_along = along

    def leave() -> None:
        nonlocal inside
        if inside:
            visits.append(best_along)
            inside = False

    first_lat, first_lon, first_along = points[0]
    gap = haversine(lat, lon, first_lat, first_lon)
    if gap <= radius_m:
        enter(gap, first_along)
    for index in range(1, len(points)):
        prev_lat, prev_lon, prev_along = points[index - 1]
        next_lat, next_lon, next_along = points[index]
        gap, fraction = foot_on_segment(lat, lon, prev_lat, prev_lon, next_lat, next_lon)
        if gap <= radius_m:
            enter(gap, prev_along + (next_along - prev_along) * fraction)
        else:
            leave()
    leave()
    return visits


def _value_at(distance: list[float], values: list[float | None], along: float) -> float | None:
    if not distance:
        return None
    if along <= distance[0]:
        return values[0]
    if along >= distance[-1]:
        return values[-1]
    lo = 0
    hi = len(distance) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if distance[mid] <= along:
            lo = mid
        else:
            hi = mid - 1
    if lo >= len(distance) - 1:
        return values[-1]
    span = distance[lo + 1] - distance[lo]
    left = values[lo]
    right = values[lo + 1]
    if span <= 0:
        return left if left is not None else right
    if left is None or right is None:
        return left if left is not None else right
    return left + (right - left) * ((along - distance[lo]) / span)


def _mean_between(distance: list[float], values: list[float | None], start: float, end: float) -> float | None:
    chosen = [
        value
        for dist, value in zip(distance, values)
        if value is not None and start - 1e-3 <= dist <= end + 1e-3
    ]
    if not chosen:
        left = _value_at(distance, values, start)
        right = _value_at(distance, values, end)
        chosen = [value for value in (left, right) if value is not None]
    if not chosen:
        return None
    return sum(chosen) / len(chosen)


def _elevation_gain(elevations: list[float | None]) -> tuple[float, float]:
    ascent = 0.0
    descent = 0.0
    reference = None
    for elevation in elevations:
        if elevation is None:
            continue
        if reference is None:
            reference = elevation
            continue
        delta = elevation - reference
        if delta >= 3:
            ascent += delta
            reference = elevation
        elif delta <= -3:
            descent -= delta
            reference = elevation
    return ascent, descent


def fastest_segment(
    distance: list[float | None],
    time_s: list[float | None],
    lat: list[float | None],
    lon: list[float | None],
    elevation: list[float | None],
    heart: list[float | None],
    temperature: list[float | None],
    gates: list[tuple[float, float]],
    radius_m: float,
) -> dict | None:
    """Fastest one-way crossing of ordered gates. Reverse order does not count."""
    if len(gates) < 2:
        return None
    points: list[tuple[float, float, float]] = []
    dist: list[float] = []
    times: list[float | None] = []
    ele: list[float | None] = []
    hr: list[float | None] = []
    temp: list[float | None] = []
    last = -1.0
    count = min(len(distance), len(time_s), len(lat), len(lon), len(elevation), len(heart), len(temperature))
    for index in range(count):
        if lat[index] is None or lon[index] is None or distance[index] is None:
            continue
        along = float(distance[index])
        if along < last:
            continue
        last = along
        points.append((float(lat[index]), float(lon[index]), along))
        dist.append(along)
        times.append(None if time_s[index] is None else float(time_s[index]))
        ele.append(None if elevation[index] is None else float(elevation[index]))
        hr.append(None if heart[index] is None else float(heart[index]))
        temp.append(None if temperature[index] is None else float(temperature[index]))
    if len(points) < 2:
        return None
    passages = [track_passages(gate_lat, gate_lon, points, radius_m) for gate_lat, gate_lon in gates]
    if any(not visits for visits in passages):
        return None

    def moment(along: float) -> float | None:
        return _value_at(dist, times, along)

    layer: list[tuple[float, float, float]] = []
    for along in passages[0]:
        started = moment(along)
        if started is None:
            continue
        layer.append((along, started, along))
    for visits in passages[1:]:
        nxt: list[tuple[float, float, float]] = []
        for along in visits:
            arrived = moment(along)
            if arrived is None:
                continue
            start_time = None
            start_along = None
            for prev_along, prev_start, prev_start_along in layer:
                if prev_along >= along:
                    continue
                if start_time is None or prev_start > start_time:
                    start_time = prev_start
                    start_along = prev_start_along
            if start_time is None or start_along is None or arrived < start_time:
                continue
            nxt.append((along, start_time, start_along))
        layer = nxt
        if not layer:
            return None
    best = None
    for along, start_time, start_along in layer:
        arrived = moment(along)
        if arrived is None:
            continue
        duration = arrived - start_time
        length = along - start_along
        if duration < 0 or length < 1:
            continue
        if best is None or duration < best[0]:
            best = (duration, length, start_along, along)
    if best is None:
        return None
    duration, length, start_along, end_along = best
    elevations = []
    start_ele = _value_at(dist, ele, start_along)
    end_ele = _value_at(dist, ele, end_along)
    if start_ele is not None:
        elevations.append(start_ele)
    elevations.extend(
        value
        for sample, value in zip(dist, ele)
        if value is not None and start_along < sample < end_along
    )
    if end_ele is not None:
        elevations.append(end_ele)
    ascent, descent = _elevation_gain(elevations)
    pace = None if length < 1 else (duration / 60) / (length / 1000)
    return {
        "segment_distance_m": round(length, 1),
        "segment_duration_s": round(duration, 1),
        "segment_pace_min_km": None if pace is None else round(pace, 3),
        "segment_ascent_m": round(ascent, 1),
        "segment_descent_m": round(descent, 1),
        "segment_avg_hr": _round_mean(_mean_between(dist, hr, start_along, end_along), 1),
        "segment_avg_temp_c": _round_mean(_mean_between(dist, temp, start_along, end_along), 1),
    }


def _round_mean(value: float | None, digits: int) -> float | None:
    if value is None:
        return None
    return round(value, digits)


def distance_to_track(lat: float, lon: float, samples: list[tuple[float, float]]) -> float:
    if not samples:
        return float("inf")
    if len(samples) == 1:
        return haversine(lat, lon, samples[0][0], samples[0][1])
    px, py = _project(lat, lon, lat)
    best = float("inf")
    prev = samples[0]
    ax, ay = _project(prev[0], prev[1], lat)
    for point in samples[1:]:
        bx, by = _project(point[0], point[1], lat)
        dist = _perp_distance((px, py), (ax, ay), (bx, by))
        if dist < best:
            best = dist
        ax, ay = bx, by
    return best


def encode_polyline(points: list[tuple[float, float]], precision: int = 5) -> str:
    factor = 10 ** precision
    output: list[str] = []
    prev_lat = 0
    prev_lon = 0
    for lat, lon in points:
        ilat = int(round(lat * factor))
        ilon = int(round(lon * factor))
        output.append(_encode_signed(ilat - prev_lat))
        output.append(_encode_signed(ilon - prev_lon))
        prev_lat, prev_lon = ilat, ilon
    return "".join(output)


def _encode_signed(value: int) -> str:
    value = ~(value << 1) if value < 0 else (value << 1)
    chars = []
    while value >= 0x20:
        chars.append(chr((0x20 | (value & 0x1F)) + 63))
        value >>= 5
    chars.append(chr(value + 63))
    return "".join(chars)


def mean_match_distance(left: list[tuple[float, float]], right: list[tuple[float, float]]) -> float:
    count = min(len(left), len(right), 180)
    if count < 2:
        return float("inf")
    a = _resample(left, count)
    b = _resample(right, count)
    forward = sum(haversine(p[0], p[1], q[0], q[1]) for p, q in zip(a, b)) / count
    backward = sum(haversine(p[0], p[1], q[0], q[1]) for p, q in zip(a, reversed(b))) / count
    return forward if forward <= backward else -backward


def reversed_is_better(left: list[tuple[float, float]], right: list[tuple[float, float]]) -> bool:
    score = mean_match_distance(left, right)
    return score < 0


def _resample(points: list[tuple[float, float]], count: int) -> list[tuple[float, float]]:
    if len(points) == 1:
        return [points[0]] * count
    out = []
    last = len(points) - 1
    for index in range(count):
        pos = 0 if count == 1 else index / (count - 1) * last
        i0 = int(pos)
        i1 = min(i0 + 1, last)
        frac = pos - i0
        lat = points[i0][0] * (1 - frac) + points[i1][0] * frac
        lon = points[i0][1] * (1 - frac) + points[i1][1] * frac
        out.append((lat, lon))
    return out
