"""GPX/FIT parse and activity build for the Web_Dashboard converter."""

from __future__ import annotations

import html
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import fitdecode

from .codec import pack_cells, pack_samples, pack_series
from .geo import (
    cells_for_track,
    douglas_peucker,
    encode_polyline,
    haversine,
    is_real_coord,
    path_length,
    radial_simplify,
    sample_every,
    semicircles_to_deg,
)

DEFAULT_LOCAL_TZ = "Asia/Hong_Kong"
STEM_TIME = re.compile(r"^(\d{4}-\d{2}-\d{2})_(\d{2})\.(\d{2})\.(\d{2})")
TYPE_SUFFIX = re.compile(r"\.\d+$")


class ConvertSettings:
    """Processing knobs used by build_activity."""

    def __init__(self, **kwargs):
        self.grid_m = float(kwargs.get("grid_m", 40))
        self.simplify_m = float(kwargs.get("simplify_m", 15))
        self.sample_m = float(kwargs.get("sample_m", 25))
        self.series_max_points = int(kwargs.get("series_max_points", 2500))
        self.min_track_points = int(kwargs.get("min_track_points", 10))
        self.min_distance_m = float(kwargs.get("min_distance_m", 200))
        tz_name = str(kwargs.get("local_tz", DEFAULT_LOCAL_TZ) or DEFAULT_LOCAL_TZ).strip()
        self.local_tz_name = tz_name
        try:
            self.local_tz = ZoneInfo(tz_name)
        except Exception as exc:
            raise ValueError("Invalid local_tz %r (IANA name required)" % tz_name) from exc


def build_activity(stem: str, gpx_path: Path, fit_path: Path, cfg: ConvertSettings) -> tuple[dict | None, str]:
    session = read_session(fit_path)
    fit_distance = _positive(session.get("distance"))
    fit_timer = _positive(session.get("timer"))
    fit_elapsed = _positive(session.get("elapsed"))
    if fit_distance is None and fit_timer is None and fit_elapsed is None:
        return None, "FIT session missing distance and time"

    description, points = parse_gpx(gpx_path)
    points = [point for point in points if is_real_coord(point["lat"], point["lon"])]
    points = _drop_teleports(points)
    if len(points) < cfg.min_track_points:
        return None, "no real GPS track"

    coords = [(point["lat"], point["lon"]) for point in points]
    gps_distance = path_length(coords)
    if gps_distance < cfg.min_distance_m:
        return None, "path under 200 m"

    _attach_fit(points, session["records"])
    _fill_times(points, coords)
    _fill_elevation(points, coords)
    _fill_speed(points, coords)

    distance_m = fit_distance if fit_distance is not None else gps_distance
    duration_s = fit_timer or fit_elapsed
    if not duration_s:
        duration_s = points[-1]["time_s"] if points else 0
    if not duration_s or duration_s <= 0:
        return None, "FIT session missing distance and time"

    ascent = session.get("ascent")
    descent = session.get("descent")
    if ascent is None or descent is None:
        computed_ascent, computed_descent = _elevation_gain([point.get("ele") for point in points])
        if ascent is None:
            ascent = computed_ascent
        if descent is None:
            descent = computed_descent

    heart_rates = [point["hr"] for point in points if _valid_hr(point.get("hr"))]
    avg_hr = session.get("avg_hr")
    if avg_hr is None and heart_rates:
        avg_hr = sum(heart_rates) / len(heart_rates)
    avg_speed = session.get("avg_speed")
    if avg_speed is None or avg_speed <= 0:
        avg_speed = distance_m / duration_s
    avg_temp = session.get("avg_temp")
    if avg_temp is None:
        temps = [point["temp"] for point in points if point.get("temp") is not None]
        if temps:
            avg_temp = sum(temps) / len(temps)

    start = session.get("start") or points[0].get("time") or _time_from_stem(stem, cfg.local_tz)
    if start is not None and start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if start is not None:
        local = start.astimezone(cfg.local_tz)
        date_local = local.strftime("%Y-%m-%d")
        time_local = local.strftime("%H:%M:%S")
        start_iso = start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    else:
        date_local = time_local = start_iso = None

    simplified = douglas_peucker(radial_simplify(coords, max(4.0, cfg.simplify_m / 2)), cfg.simplify_m)
    samples = sample_every(coords, cfg.sample_m)
    cells = cells_for_track(samples, cfg.grid_m)
    series_rows = _downsample(points, cfg.series_max_points)
    columns = [
        [row["dist"] for row in series_rows],
        [row["time_s"] if row["time_s"] is not None else float("nan") for row in series_rows],
        [row["lat"] for row in series_rows],
        [row["lon"] for row in series_rows],
        [row["ele"] if row["ele"] is not None else float("nan") for row in series_rows],
        [row["hr"] if row["hr"] is not None else float("nan") for row in series_rows],
        [row["speed"] if row["speed"] is not None else float("nan") for row in series_rows],
        [row["temp"] if row["temp"] is not None else float("nan") for row in series_rows],
    ]
    gpx_stat = gpx_path.stat()
    fit_stat = fit_path.stat()
    text = (session.get("description") or description or "").strip() or None
    start_lat = round(float(coords[0][0]), 6)
    start_lon = round(float(coords[0][1]), 6)
    return {
        "id": stem,
        "activity_type": _activity_type(stem),
        "description": text,
        "start_time": start_iso,
        "date_local": date_local,
        "time_local": time_local,
        "start_lat": start_lat,
        "start_lon": start_lon,
        "distance_m": round(distance_m, 1),
        "duration_s": round(float(duration_s), 1),
        "ascent_m": None if ascent is None else round(float(ascent), 1),
        "descent_m": None if descent is None else round(float(descent), 1),
        "avg_hr": None if avg_hr is None else round(float(avg_hr), 1),
        "avg_speed_mps": None if avg_speed is None else round(float(avg_speed), 3),
        "avg_temp_c": None if avg_temp is None else round(float(avg_temp), 1),
        "polyline": encode_polyline(simplified),
        "gpx_size": gpx_stat.st_size,
        "fit_size": fit_stat.st_size,
        "gpx_mtime_ms": int(gpx_stat.st_mtime * 1000),
        "fit_mtime_ms": int(fit_stat.st_mtime * 1000),
        "samples": pack_samples(samples),
        "cells": pack_cells(cells),
        "series": pack_series(columns),
    }, ""


def read_session(path: Path) -> dict:
    sessions = []
    records = []
    with fitdecode.FitReader(str(path)) as reader:
        for frame in reader:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            if frame.name == "session":
                sessions.append(_session_from_frame(frame))
            elif frame.name == "record":
                record = _record_from_frame(frame)
                if record is not None:
                    records.append(record)
    records.sort(key=lambda item: item["time"])
    if not sessions:
        return {"records": records}
    sessions.sort(key=lambda item: (item.get("distance") or 0, item.get("timer") or 0))
    chosen = sessions[-1]
    chosen["records"] = records
    return chosen


def parse_gpx(path: Path) -> tuple[str | None, list[dict]]:
    data = path.read_bytes()
    description = None
    desc_at = data.find(b"<desc>")
    if 0 <= desc_at < 12000:
        desc_end = data.find(b"</desc>", desc_at)
        if desc_end != -1:
            raw = data[desc_at + 6 : desc_end].decode("utf-8", "replace").strip()
            if raw.startswith("<![CDATA["):
                raw = raw[9:]
                if raw.endswith("]]>"):
                    raw = raw[:-3]
            raw = html.unescape(raw).strip()
            description = raw or None

    points = []
    index = 0
    length = len(data)
    while index < length:
        start = data.find(b"<trkpt", index)
        if start < 0:
            break
        tag_end = data.find(b">", start)
        if tag_end < 0:
            break
        if data[tag_end - 1 : tag_end] == b"/":
            chunk = data[start:tag_end]
            body = b""
            index = tag_end + 1
        else:
            close = data.find(b"</trkpt>", tag_end)
            if close < 0:
                break
            chunk = data[start:tag_end]
            body = data[tag_end + 1 : close]
            index = close + 8
        lat = _attr(chunk, b"lat")
        lon = _attr(chunk, b"lon")
        if lat is None or lon is None:
            continue
        ele = _float_tag(body, b"ele")
        moment = _parse_time(_tag_text(body, b"time"))
        hr = _float_tag(body, b"hr")
        points.append(
            {
                "lat": lat,
                "lon": lon,
                "ele": ele,
                "time": moment,
                "hr": hr if _valid_hr(hr) else None,
                "speed": None,
                "temp": None,
                "time_s": None,
                "dist": 0.0,
            }
        )
    return description, points


def _session_from_frame(frame) -> dict:
    start = _field(frame, "start_time")
    if isinstance(start, datetime) and start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    return {
        "start": start if isinstance(start, datetime) else None,
        "distance": _clean_number(_field(frame, "total_distance"), minimum=0),
        "timer": _clean_number(_field(frame, "total_timer_time"), minimum=0),
        "elapsed": _clean_number(_field(frame, "total_elapsed_time"), minimum=0),
        "ascent": _clean_number(_field(frame, "total_ascent"), minimum=0),
        "descent": _clean_number(_field(frame, "total_descent"), minimum=0),
        "avg_hr": _clean_hr(_field(frame, "avg_heart_rate")),
        "avg_speed": _clean_number(_field(frame, "enhanced_avg_speed", "avg_speed"), minimum=0, maximum=30),
        "avg_temp": _clean_temp(_field(frame, "avg_temperature")),
        "description": _text(_field(frame, "description")),
    }


def _record_from_frame(frame) -> dict | None:
    moment = _field(frame, "timestamp")
    if not isinstance(moment, datetime):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    lat = semicircles_to_deg(_field(frame, "position_lat"))
    lon = semicircles_to_deg(_field(frame, "position_long"))
    return {
        "time": moment,
        "lat": lat,
        "lon": lon,
        "ele": _clean_number(_field(frame, "enhanced_altitude", "altitude"), minimum=-500, maximum=9000),
        "hr": _clean_hr(_field(frame, "heart_rate")),
        "speed": _clean_number(_field(frame, "enhanced_speed", "speed"), minimum=0, maximum=40),
        "temp": _clean_temp(_field(frame, "temperature")),
    }


def _attach_fit(points: list[dict], records: list[dict]) -> None:
    if not records:
        return
    times = [record["time"] for record in records]

    def nearest(moment: datetime, slack: float) -> dict | None:
        lo = 0
        hi = len(times)
        while lo < hi:
            mid = (lo + hi) // 2
            if times[mid] < moment:
                lo = mid + 1
            else:
                hi = mid
        best = None
        best_dt = slack + 1
        for index in (lo - 1, lo):
            if 0 <= index < len(times):
                delta = abs((times[index] - moment).total_seconds())
                if delta < best_dt:
                    best_dt = delta
                    best = records[index]
        if best is not None and best_dt <= slack:
            return best
        return None

    for point in points:
        moment = point.get("time")
        if moment is None:
            continue
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
            point["time"] = moment
        sample = nearest(moment, 5)
        if sample is not None:
            if point.get("hr") is None and sample.get("hr") is not None:
                point["hr"] = sample["hr"]
            if point.get("ele") is None and sample.get("ele") is not None:
                point["ele"] = sample["ele"]
            if sample.get("speed") is not None:
                point["speed"] = sample["speed"]
        weather = nearest(moment, 15)
        if weather is not None and weather.get("temp") is not None:
            point["temp"] = weather["temp"]


def _drop_teleports(points: list[dict]) -> list[dict]:
    if not points:
        return []
    kept = [points[0]]
    for point in points[1:]:
        prev = kept[-1]
        dist = haversine(prev["lat"], prev["lon"], point["lat"], point["lon"])
        prev_time = prev.get("time")
        moment = point.get("time")
        if prev_time is not None and moment is not None:
            dt = (moment - prev_time).total_seconds()
            if dt > 0 and dist / dt > 40:
                continue
        elif dist > 800:
            continue
        kept.append(point)
    return kept


def _fill_times(points: list[dict], coords: list[tuple[float, float]]) -> None:
    dists = [0.0]
    for index in range(1, len(coords)):
        dists.append(dists[-1] + haversine(coords[index - 1][0], coords[index - 1][1], coords[index][0], coords[index][1]))
    for point, dist in zip(points, dists):
        point["dist"] = dist
    known = [(index, point["time"]) for index, point in enumerate(points) if point.get("time") is not None]
    if not known:
        speed = 2.5
        for point in points:
            point["time_s"] = point["dist"] / speed
        return
    origin = known[0][1]
    for index, moment in known:
        points[index]["time_s"] = (moment - origin).total_seconds()
    for pos, (index, moment) in enumerate(known):
        if pos == 0:
            for earlier in range(index):
                points[earlier]["time_s"] = 0.0
            continue
        prev_index, prev_moment = known[pos - 1]
        span_d = points[index]["dist"] - points[prev_index]["dist"]
        span_t = (moment - prev_moment).total_seconds()
        for cursor in range(prev_index + 1, index):
            if span_d > 0:
                frac = (points[cursor]["dist"] - points[prev_index]["dist"]) / span_d
            else:
                frac = (cursor - prev_index) / (index - prev_index)
            points[cursor]["time_s"] = points[prev_index]["time_s"] + span_t * frac
    last_index, _last_moment = known[-1]
    for cursor in range(last_index + 1, len(points)):
        points[cursor]["time_s"] = points[last_index]["time_s"]


def _fill_elevation(points: list[dict], coords: list[tuple[float, float]]) -> None:
    known = [(point["dist"], point["ele"]) for point in points if point.get("ele") is not None]
    if len(known) < 2:
        return
    for point in points:
        if point.get("ele") is not None:
            continue
        dist = point["dist"]
        if dist <= known[0][0]:
            point["ele"] = known[0][1]
            continue
        if dist >= known[-1][0]:
            point["ele"] = known[-1][1]
            continue
        for index in range(1, len(known)):
            left_d, left_e = known[index - 1]
            right_d, right_e = known[index]
            if left_d <= dist <= right_d:
                span = right_d - left_d
                frac = 0 if span <= 0 else (dist - left_d) / span
                point["ele"] = left_e + (right_e - left_e) * frac
                break
    del coords


def _fill_speed(points: list[dict], coords: list[tuple[float, float]]) -> None:
    for index in range(1, len(points)):
        if points[index].get("speed") is not None:
            continue
        dt = None
        if points[index].get("time_s") is not None and points[index - 1].get("time_s") is not None:
            dt = points[index]["time_s"] - points[index - 1]["time_s"]
        dist = haversine(coords[index - 1][0], coords[index - 1][1], coords[index][0], coords[index][1])
        if dt is None or dt <= 0:
            continue
        if dt > 20 and dist < 8:
            points[index]["speed"] = 0.0
            continue
        speed = dist / dt
        if speed <= 40:
            points[index]["speed"] = speed
    if points and points[0].get("speed") is None and len(points) > 1:
        points[0]["speed"] = points[1].get("speed")
    del coords


def _elevation_gain(elevations: list[float | None]) -> tuple[float, float]:
    ascent = 0.0
    descent = 0.0
    reference = None
    for ele in elevations:
        if ele is None or (isinstance(ele, float) and math.isnan(ele)):
            continue
        if reference is None:
            reference = ele
            continue
        delta = ele - reference
        if delta >= 3:
            ascent += delta
            reference = ele
        elif delta <= -3:
            descent -= delta
            reference = ele
    return ascent, descent


def _downsample(points: list[dict], max_points: int) -> list[dict]:
    if len(points) <= max_points:
        return points
    total = points[-1]["dist"]
    if total <= 0:
        step = len(points) / max_points
        return [points[min(len(points) - 1, int(index * step))] for index in range(max_points)]
    stride = total / (max_points - 1)
    chosen = [points[0]]
    target = stride
    for point in points[1:]:
        if point["dist"] >= target:
            chosen.append(point)
            while target <= point["dist"]:
                target += stride
    if chosen[-1] is not points[-1]:
        chosen.append(points[-1])
    return chosen
def _activity_type(stem: str) -> str:
    parts = stem.split("-", 3)
    raw = parts[3] if len(parts) >= 4 else "activity"
    return TYPE_SUFFIX.sub("", raw) or "activity"


def _time_from_stem(stem: str, local_tz: ZoneInfo) -> datetime | None:
    """Filename timestamp is local wall time in local_tz (not UTC)."""
    match = STEM_TIME.match(stem)
    if not match:
        return None
    text = f"{match.group(1)}T{match.group(2)}:{match.group(3)}:{match.group(4)}"
    return datetime.fromisoformat(text).replace(tzinfo=local_tz)


def _attr(tag: bytes, name: bytes) -> float | None:
    token = name + b'="'
    start = tag.find(token)
    quote = b'"'
    if start < 0:
        token = name + b"='"
        start = tag.find(token)
        quote = b"'"
    if start < 0:
        return None
    start += len(token)
    end = tag.find(quote, start)
    if end < 0:
        return None
    try:
        return float(tag[start:end])
    except ValueError:
        return None


def _tag_text(body: bytes, local: bytes) -> str | None:
    for token in (b":" + local + b">", b"<" + local + b">"):
        start = body.find(token)
        if start < 0:
            continue
        start += len(token)
        end = body.find(b"<", start)
        if end < 0:
            return None
        return body[start:end].decode("utf-8", "replace").strip()
    return None


def _float_tag(body: bytes, local: bytes) -> float | None:
    text = _tag_text(body, local)
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment


def _field(frame, *names):
    for name in names:
        try:
            if frame.has_field(name):
                value = frame.get_value(name)
                if value is not None:
                    return value
        except KeyError:
            continue
    return None


def _text(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        value = value.decode("utf-8", "replace")
    text = str(value).strip()
    return text or None


def _clean_number(value, minimum=None, maximum=None):
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number):
        return None
    if minimum is not None and number < minimum:
        return None
    if maximum is not None and number > maximum:
        return None
    return number


def _clean_hr(value):
    number = _clean_number(value, minimum=30, maximum=230)
    return None if number is None else number


def _clean_temp(value):
    return _clean_number(value, minimum=-40, maximum=60)


def _valid_hr(value) -> bool:
    return value is not None and 30 <= value <= 230


def _positive(value):
    if value is None or value <= 0:
        return None
    return value
