#!/usr/bin/env python3
"""Convert Suunto GPX+FIT pairs into the Web_Dashboard storage pack."""

from __future__ import annotations

import argparse
import configparser
import gzip
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

from lib.codec import unpack_cells
from lib.ingest_core import ConvertSettings, build_activity

ROOT = Path(__file__).resolve().parent
# Relative paths in config.ini resolve from Web_Dashboard/ (sibling of Converter/).
WEB_ROOT = ROOT.parent / "Web_Dashboard"
FORMAT_VERSION = 1


def _path(root: Path, value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = root / path
    return path.resolve()


def load_settings(ini_path: Path) -> tuple[ConvertSettings, dict, Path, Path]:
    parser = configparser.ConfigParser()
    if not parser.read(ini_path, encoding="utf-8"):
        raise FileNotFoundError("Missing config: %s" % ini_path)
    paths = parser["paths"]
    proc = parser["processing"]
    settings = ConvertSettings(
        grid_m=proc.getfloat("grid_m", 40),
        simplify_m=proc.getfloat("simplify_m", 15),
        sample_m=proc.getfloat("sample_m", 25),
        series_max_points=proc.getint("series_max_points", 2500),
        min_track_points=proc.getint("min_track_points", 10),
        min_distance_m=proc.getfloat("min_distance_m", 200),
        local_tz=proc.get("local_tz", "Asia/Hong_Kong"),
    )
    # Live dashboard knobs (map, click radius, rolling window, similarity) are Admin-only.
    # Seed fixed defaults into settings.json on first create / --settings-from.
    dashboard = {
        "default_lat": 22.35,
        "default_lon": 114.15,
        "default_zoom": 11,
        "click_radius_m": 75,
        "grid_m": settings.grid_m,
        "simplify_m": settings.simplify_m,
        "sample_m": settings.sample_m,
        "series_max_points": settings.series_max_points,
        "rolling_window_m": 200,
        "similarity_threshold": 0.90,
        "min_track_points": settings.min_track_points,
        "min_distance_m": settings.min_distance_m,
        "local_tz": settings.local_tz_name,
    }
    workouts = _path(WEB_ROOT, paths.get("workouts_dir", "../workouts"))
    output = _path(WEB_ROOT, paths.get("output_dir", "storage"))
    return settings, dashboard, workouts, output


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_json_gz(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(path, "wb", compresslevel=6) as handle:
        handle.write(raw)


def read_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def read_json_gz(path: Path, default):
    if not path.exists():
        return default
    with gzip.open(path, "rb") as handle:
        return json.loads(handle.read().decode("utf-8"))


def catalog_row(record: dict) -> dict:
    return {
        "id": record["id"],
        "type": record["activity_type"],
        "description": record.get("description"),
        "date": record.get("date_local"),
        "time": record.get("time_local"),
        "start_lat": record.get("start_lat"),
        "start_lon": record.get("start_lon"),
        "distance_m": record["distance_m"],
        "duration_s": record["duration_s"],
        "ascent_m": record.get("ascent_m"),
        "descent_m": record.get("descent_m"),
        "avg_hr": record.get("avg_hr"),
        "avg_speed_mps": record.get("avg_speed_mps"),
        "avg_temp_c": record.get("avg_temp_c"),
        "polyline": record["polyline"],
    }


def act_dir(out: Path, activity_id: str) -> Path:
    return out / "act" / activity_id


def write_activity_files(out: Path, record: dict) -> None:
    folder = act_dir(out, record["id"])
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "samples.bin").write_bytes(record["samples"])
    (folder / "cells.bin").write_bytes(record["cells"])
    (folder / "series.bin").write_bytes(record["series"])


def list_pairs(folder: Path) -> list[tuple[str, Path, Path]]:
    gpx_files = {}
    fit_files = {}
    if not folder.exists():
        return []
    for path in folder.iterdir():
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        if ext == ".gpx":
            gpx_files[path.stem] = path
        elif ext == ".fit":
            fit_files[path.stem] = path
    pairs = []
    for stem in sorted(set(gpx_files) & set(fit_files)):
        pairs.append((stem, gpx_files[stem], fit_files[stem]))
    return pairs


def resolve_inputs(input_path: Path) -> list[tuple[str, Path, Path]]:
    input_path = input_path.resolve()
    if input_path.is_dir():
        return list_pairs(input_path)
    if input_path.suffix.lower() in (".gpx", ".fit"):
        stem = input_path.stem
        folder = input_path.parent
        gpx = folder / (stem + ".gpx")
        fit = folder / (stem + ".fit")
        if not gpx.exists() or not fit.exists():
            raise SystemExit("Need both %s and %s" % (gpx.name, fit.name))
        return [(stem, gpx, fit)]
    gpx = Path(str(input_path) + ".gpx")
    fit = Path(str(input_path) + ".fit")
    stem = input_path.name
    if not gpx.exists() or not fit.exists():
        raise SystemExit("Need both GPX and FIT for %s" % stem)
    return [(stem, gpx, fit)]


def build_invert(out: Path, catalog: list) -> dict:
    invert = {}
    for row in catalog:
        cells_path = act_dir(out, row["id"]) / "cells.bin"
        if not cells_path.exists():
            continue
        for key in unpack_cells(cells_path.read_bytes()):
            bucket = invert.setdefault(str(int(key)), [])
            bucket.append(row["id"])
    return invert


def prune_catalog_to_stems(out: Path, catalog_by_id: dict, keep_ids: set[str]) -> int:
    """Drop catalog rows (and act folders) not in keep_ids. Directory sync only."""
    removed = 0
    for activity_id in list(catalog_by_id):
        if activity_id in keep_ids:
            continue
        del catalog_by_id[activity_id]
        removed += 1
        folder = act_dir(out, activity_id)
        if folder.exists():
            shutil.rmtree(folder)
    act_root = out / "act"
    if act_root.is_dir():
        for folder in act_root.iterdir():
            if folder.is_dir() and folder.name not in catalog_by_id:
                shutil.rmtree(folder)
                removed += 1
    return removed


def ensure_defaults(out: Path, dashboard: dict) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "act").mkdir(parents=True, exist_ok=True)
    (out / "grid").mkdir(parents=True, exist_ok=True)
    if not (out / "settings.json").exists():
        write_json(out / "settings.json", dashboard)
    if not (out / "segments.json").exists():
        write_json(out / "segments.json", {"segments": [], "next_id": 1})
    deny = out / ".htaccess"
    if not deny.exists():
        deny.write_text("Require all denied\n", encoding="utf-8")


def write_meta(out: Path, count: int, dashboard: dict) -> None:
    write_json(
        out / "meta.json",
        {
            "format_version": FORMAT_VERSION,
            "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "activity_count": count,
            "processing": {
                "grid_m": dashboard.get("grid_m"),
                "simplify_m": dashboard.get("simplify_m"),
                "sample_m": dashboard.get("sample_m"),
                "series_max_points": dashboard.get("series_max_points"),
                "similarity_threshold": dashboard.get("similarity_threshold"),
                "min_track_points": dashboard.get("min_track_points"),
                "min_distance_m": dashboard.get("min_distance_m"),
                "local_tz": dashboard.get("local_tz", "Asia/Hong_Kong"),
            },
        },
    )


def convert_one(
    stem: str,
    gpx: Path,
    fit: Path,
    settings: ConvertSettings,
    out: Path,
    catalog_by_id: dict,
    force: bool,
) -> str:
    folder = act_dir(out, stem)
    series_path = folder / "series.bin"
    existed = series_path.exists() and stem in catalog_by_id
    if existed and not force:
        sig_path = folder / "sig.json"
        if sig_path.exists():
            sig = read_json(sig_path, {})
            gpx_stat = gpx.stat()
            fit_stat = fit.stat()
            if (
                sig.get("gpx_size") == gpx_stat.st_size
                and sig.get("fit_size") == fit_stat.st_size
                and sig.get("gpx_mtime_ms") == int(gpx_stat.st_mtime * 1000)
                and sig.get("fit_mtime_ms") == int(fit_stat.st_mtime * 1000)
            ):
                return "unchanged"
    record, reason = build_activity(stem, gpx, fit, settings)
    if record is None:
        print("  REJECT %s: %s" % (stem, reason))
        return "rejected"
    write_activity_files(out, record)
    write_json(
        folder / "sig.json",
        {
            "gpx_size": record["gpx_size"],
            "fit_size": record["fit_size"],
            "gpx_mtime_ms": record["gpx_mtime_ms"],
            "fit_mtime_ms": record["fit_mtime_ms"],
        },
    )
    catalog_by_id[stem] = catalog_row(record)
    return "updated" if existed else "added"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Convert Suunto GPX+FIT into Web_Dashboard storage pack")
    parser.add_argument("--input", required=True, help="Workouts folder, stem path, or .gpx/.fit file")
    parser.add_argument("--out", help="Output storage directory (default: config output_dir)")
    parser.add_argument("--config", default=str(ROOT / "config.ini"))
    parser.add_argument("--force", action="store_true", help="Reconvert even if unchanged")
    parser.add_argument("--settings-from", action="store_true", help="Overwrite settings.json from config.ini")
    args = parser.parse_args(argv)

    settings, dashboard, default_workouts, default_out = load_settings(Path(args.config))
    out = Path(args.out).resolve() if args.out else default_out

    raw_input = Path(args.input)
    if raw_input.exists():
        input_path = raw_input.resolve()
    elif (Path.cwd() / raw_input).exists():
        input_path = (Path.cwd() / raw_input).resolve()
    elif (default_workouts / raw_input).exists():
        input_path = (default_workouts / raw_input).resolve()
    else:
        input_path = raw_input.resolve()

    ensure_defaults(out, dashboard)
    if args.settings_from:
        write_json(out / "settings.json", dashboard)

    pairs = resolve_inputs(input_path)
    print("Output: %s" % out)
    print("Activities to process: %d" % len(pairs))

    catalog = read_json_gz(out / "catalog.json.gz", [])
    catalog_by_id = {row["id"]: row for row in catalog}
    counts = {"added": 0, "updated": 0, "unchanged": 0, "rejected": 0}

    for index, (stem, gpx, fit) in enumerate(pairs, start=1):
        if index == 1 or index % 25 == 0 or index == len(pairs):
            print("[%d/%d] %s" % (index, len(pairs), stem), flush=True)
        result = convert_one(stem, gpx, fit, settings, out, catalog_by_id, args.force)
        counts[result] = counts.get(result, 0) + 1

    pruned = 0
    if input_path.is_dir():
        keep_ids = {stem for stem, _gpx, _fit in pairs}
        pruned = prune_catalog_to_stems(out, catalog_by_id, keep_ids)
        if pruned:
            print("Pruned %d catalog entries not in input folder" % pruned, flush=True)

    new_catalog = sorted(
        catalog_by_id.values(),
        key=lambda row: (row.get("date") or "", row.get("time") or ""),
        reverse=True,
    )
    write_json_gz(out / "catalog.json.gz", new_catalog)
    print("Building inverted grid index…", flush=True)
    invert = build_invert(out, new_catalog)
    write_json_gz(out / "grid" / "invert.json.gz", invert)
    write_meta(out, len(new_catalog), read_json(out / "settings.json", dashboard))
    print(
        "Done. added=%d updated=%d unchanged=%d rejected=%d pruned=%d catalog=%d"
        % (
            counts.get("added", 0),
            counts.get("updated", 0),
            counts.get("unchanged", 0),
            counts.get("rejected", 0),
            pruned,
            len(new_catalog),
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
