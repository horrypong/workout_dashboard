#!/usr/bin/env python3
"""Validate the storage pack and PHP source for PHP 7.0-ish compatibility."""

from __future__ import annotations

import gzip
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STORAGE = ROOT / "storage"
PUBLIC = ROOT / "public"
LIB = ROOT / "lib"
CONVERTER = ROOT.parent / "Converter"


def fail(message: str) -> None:
    print("FAIL:", message)
    sys.exit(1)


def ok(message: str) -> None:
    print("OK:", message)


def main() -> int:
    meta_path = STORAGE / "meta.json"
    if not meta_path.exists():
        fail("storage/meta.json missing — run converter first")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    if int(meta.get("activity_count") or 0) < 1:
        fail("activity_count < 1")
    ok("meta activity_count=%s built_at=%s" % (meta.get("activity_count"), meta.get("built_at")))

    catalog_path = STORAGE / "catalog.json.gz"
    with gzip.open(catalog_path, "rb") as handle:
        catalog = json.loads(handle.read().decode("utf-8"))
    if len(catalog) < 1:
        fail("empty catalog")
    ok("catalog rows=%d" % len(catalog))

    invert_path = STORAGE / "grid" / "invert.json.gz"
    with gzip.open(invert_path, "rb") as handle:
        invert = json.loads(handle.read().decode("utf-8"))
    if len(invert) < 1:
        fail("empty invert index")
    ok("invert cells=%d" % len(invert))

    sample = catalog[0]
    act = STORAGE / "act" / sample["id"]
    for name in ("samples.bin", "cells.bin", "series.bin"):
        path = act / name
        if not path.exists() or path.stat().st_size < 8:
            fail("missing/short %s" % path)
        if name == "series.bin":
            blob = path.read_bytes()
            count, width = struct.unpack_from("<IH", blob)
            if count < 2 or width != 8:
                fail("bad series header count=%s width=%s" % (count, width))
            ok("series %s points=%d" % (sample["id"], count))

    for path in (STORAGE / ".htaccess", PUBLIC / ".htaccess"):
        if not path.exists():
            fail("missing %s" % path)
    ok(".htaccess present for public and storage")

    # Rough PHP 7.0 banlist (not a full parser).
    banned = [
        re.compile(r"\?\w+\s+\$"),  # nullable types
        re.compile(r"\bvoid\b"),
        re.compile(r"\?\?=|spaceship"),
        re.compile(r"JSON_THROW_ON_ERROR"),
        re.compile(r"\bfn\s*\("),
        re.compile(r"\bmatch\s*\("),
    ]
    php_files = list(LIB.glob("*.php")) + list(PUBLIC.rglob("*.php"))
    for path in php_files:
        text = path.read_text(encoding="utf-8")
        for pattern in banned:
            if pattern.search(text):
                # allow 'void' only in comments — already matched; check carefully
                if pattern.pattern == r"\bvoid\b":
                    if re.search(r"(?<![:\w])void(?![\w])", text) and "function" in text:
                        # still too noisy; skip void check for comments by stripping
                        stripped = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
                        stripped = re.sub(r"//.*?$", "", stripped, flags=re.M)
                        if re.search(r":\s*void\b", stripped):
                            fail("%s uses void return type" % path)
                    continue
                fail("%s matches banned pattern %s" % (path, pattern.pattern))
    ok("scanned %d PHP files for common PHP 7.1+ syntax" % len(php_files))

    required = [
        PUBLIC / "index.php",
        PUBLIC / "api" / "index.php",
        PUBLIC / "dashboard.html",
        PUBLIC / "assets" / "app.js",
        CONVERTER / "convert.py",
        CONVERTER / "lib" / "ingest_core.py",
        CONVERTER / "config.ini",
        CONVERTER / "README.md",
    ]
    for path in required:
        if not path.exists():
            fail("missing %s" % path)
    ok("required app files present")

    # Storage must not be under public/
    if (PUBLIC / "storage").exists():
        fail("storage must not live under public/")
    ok("storage is outside public docroot")

    if (LIB / "config.local.php").exists():
        print("NOTE: lib/config.local.php forces WD_BASE_PATH; remove it when renaming the publish folder unless you update it.")
    ok("deploy tip: RewriteBase in public/.htaccess must match the URL folder")

    print("SMOKE PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
