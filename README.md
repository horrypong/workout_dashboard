# Training dashboard

PHP activity dashboard with a local Python converter. No database server required.

**New to this project?** Start with the step-by-step guide: **[Setup and Installation.md](Setup%20and%20Installation.md)** (convert workouts, then publish the dashboard).

## Interface 
![Search activities by dropping a pin](https://lh3.googleusercontent.com/pw/AP1GczNj8zuEKfAgVJcfFF7ITuZi_LDT2ukDaM3SRsmWqGfwQzoUBbPlk4Kvcrs-R5ULk-jCiJRlqKopcJfQIE2R6elEeaRlm9qJyNOcSG4orIVUebM-v6xHnZ91fuZdKmkrxFVSg4hIwO4eg4JGTp9bt4WJ6A=w947-h953-s-no-gm?authuser=2)
![View activity](https://lh3.googleusercontent.com/pw/AP1GczMzBdKc3KQ-BTkIerhSqb_fbjmCBgSu2SqP_PoArUs1E3iFIuwObH833AfqcTgvf0UufAvLcviSMqeCdmDZqgG_m2BFFghuyA5WEaq_1-FxhvBjopDF-FdNpXREIKbDBGqfGqKyi8aueStvdbMLn_83Lw=w939-h952-s-no-gm?authuser=2)
![Benchmark with similar activities](https://lh3.googleusercontent.com/pw/AP1GczMzBdKc3KQ-BTkIerhSqb_fbjmCBgSu2SqP_PoArUs1E3iFIuwObH833AfqcTgvf0UufAvLcviSMqeCdmDZqgG_m2BFFghuyA5WEaq_1-FxhvBjopDF-FdNpXREIKbDBGqfGqKyi8aueStvdbMLn_83Lw=w939-h952-s-no-gm?authuser=2)
![Identify similar segments](https://lh3.googleusercontent.com/pw/AP1GczMdQeU7J83oWCC_-MauB9lEWntq6UgwRK7UluqaIdmklooLesPpg89sTHILKizXrRIqc0ag6IRO3x4b3EgY8VHGUUEtElQDhPyYXwuLEyW_Z_j_WjyYQ5Bf_uUjRM4JmdURejyIFDDwH2hvUFSkzbensg=w955-h953-s-no-gm?authuser=2)

## Layout

| Path | Role |
|------|------|
| `Converter/` | Convert Suunto GPX+FIT pairs into the storage pack |
| `Web_Dashboard/public/` | Web document root (`index.php`, `dashboard.html`, `api/`, `assets/`, `help.php`) |
| `Web_Dashboard/lib/` | PHP helpers (auth, geo, pack IO, settings) |
| `Web_Dashboard/storage/` | Activity pack plus live settings, keys, segments, labels, and heart-rate metrics |
| `workouts/` | Optional default GPX/FIT input folder for the converter (`config.ini` `workouts_dir`) |

## Dashboard pages

Anyone who can view the site can open **Activity**, **Segment**, **Analysis**, and **Help**. **Admin** needs an admin key. Pretty URLs: `/` (Activity), `/segment`, `/analysis`, `/admin`, plus `help.php`.

| Page | What it does |
|------|----------------|
| **Activity** | Map density / city pins, filters, location pins, activity list after search or a pin, overlay charts, similar routes, GPX export, benchmarking |
| **Segment** | Ordered gates, saved segments, segment-distance filter, matching efforts |
| **Analysis** | Summary, heart-rate, temperature, and scatter charts for the sidebar filters (location pins and segment distance are not used) |
| **Admin** | Live settings, heart-rate zones, activity type mapping, access keys, config export/import |
| **Help** | Same pages, with screenshots. Admin help requires an admin key. Help follows the same public / key-required rule as the dashboard |

---

## Converter

Convert Suunto **GPX + FIT** pairs into the file pack used by the dashboard.

Plain-English walkthrough: [Setup and Installation → convert](Setup%20and%20Installation.md#step-3--convert-workouts-into-dashboard-data).

### Setup

```bat
cd Converter
pip install -r requirements.txt
copy config.ini.example config.ini
```

Requires Python 3.9+ (`zoneinfo`). Dependency: `fitdecode` (see `requirements.txt`).

### Config

Copy `Converter/config.ini.example` to `config.ini` (the real `config.ini` is local-only and not published). Relative paths resolve from **`Web_Dashboard/`** (sibling of `Converter/`).

Do not store passwords or API keys in `config.ini`. Put secret values in OS user environment variables; `config.ini` may store only the variable names if needed.

#### `[paths]`

| Key | Default | Meaning |
|-----|---------|---------|
| `workouts_dir` | `../workouts` | Default workouts folder (overridable with `--input`) |
| `output_dir` | `storage` | Pack destination → `Web_Dashboard/storage/`. Override with `--out` if needed |

#### `[processing]` (build-time)

These values are used during conversion. After changing them, re-convert (use `--force` if files would otherwise be skipped).

| Key | Default | Meaning / impact |
|-----|---------|------------------|
| `grid_m` | `40` | Spatial index cell size (metres) for `cells.bin` and `grid/invert.json.gz`. Smaller = finer index, larger files, tighter pin-search candidates |
| `simplify_m` | `15` | Douglas–Peucker tolerance (metres) for catalog map polylines |
| `sample_m` | `25` | Along-track sample spacing (metres) for pin-matching `samples.bin` |
| `series_max_points` | `2500` | Max points in `series.bin` (charts / segments) |
| `min_track_points` | `10` | Reject activities with fewer GPS points after cleaning |
| `min_distance_m` | `200` | Reject tracks whose GPS path length is shorter than this (metres) |
| `local_tz` | `Asia/Hong_Kong` | IANA timezone for local date/time and stem timestamps when FIT has no start time |

Live dashboard settings are **not** in `config.ini`. Change them in Admin: map centre/zoom, click radius, rolling window, similarity threshold, site access, branding, activity colour, heart-rate zones, and activity type mapping. The first convert creates `settings.json` with starter map/window values; other live keys (site access, branding, zones) take PHP defaults until you set them in Admin. `--settings-from` replaces `settings.json`, including any live values you already changed. `meta.json` records the processing knobs from the convert that just ran.

### Usage

`Converter/Run.bat` runs `python convert.py` with no flags (uses `workouts_dir` and `output_dir` from `config.ini`, and does not reset live settings).

```bat
cd Converter

REM Same as Run.bat when workouts_dir in config.ini is already set
python convert.py

REM Full workouts folder (syncs catalog: removes activities no longer in the folder)
python convert.py --input "..\workouts"

REM Seed / overwrite settings.json (processing from config.ini + fixed live defaults)
python convert.py --input "..\workouts" --settings-from

REM Single activity (stem, .gpx, or .fit). Does not prune other catalog rows.
python convert.py --input "..\workouts\2020-01-01_12.00.00-running.gpx"

REM Force rebuild even when file signatures match
python convert.py --input "..\workouts" --force

REM Custom output or config
python convert.py --input "..\workouts" --out "D:\path\to\storage"
python convert.py --input "..\workouts" --config config.ini
```

`--input` may be a folder, a `.gpx`/`.fit` file, or a stem path without extension. Omit it to use `workouts_dir` from `config.ini`. Both `.gpx` and `.fit` with the same stem are required. The activity id is that stem (e.g. `2020-01-01_12.00.00-running`).

Filename timestamps (`YYYY-MM-DD_HH.MM.SS`) use `local_tz` from `config.ini` when FIT has no start time.

### Directory vs single-file

| Mode | Catalog behaviour |
|------|-------------------|
| **Folder** `--input workouts` | Convert/update all pairs; **prune** catalog entries and `act/{id}/` folders whose id is not in that folder |
| **Single** stem/file | Add or update that activity only; leave the rest of the catalog alone |

Rejected pairs (too short, no GPS, etc.) are reported and skipped; they are not removed from an existing catalog entry unless you delete the source files and run a **folder** convert.

### Output pack (`Web_Dashboard/storage/`)

| Path | Role |
|------|------|
| `catalog.json.gz` | Activity list + polylines |
| `grid/invert.json.gz` | Cell → activity ids (uses `grid_m`) |
| `act/{id}/samples.bin` | Pin-matching track samples |
| `act/{id}/cells.bin` | Grid cells for this track |
| `act/{id}/series.bin` | Time series for charts / segments |
| `act/{id}/sig.json` | GPX/FIT size + mtime for skip-if-unchanged |
| `meta.json` | Build time, count, processing knobs used |
| `settings.json` | Live dashboard settings (created if missing; then edited in Admin) |
| `segments.json` | Saved segments (created empty if missing) |
| `keys.json` | Access keys (created on first visit) |
| `activity_labels.json` | Custom activity names and descriptions (write/admin) |
| `hr_metrics.json` | Heart-rate zones scan (Admin **Re-calculate**; also filled when Admin or Analysis opens and metrics are missing) |
| `secret.bin` | Cookie signing secret |
| `login_attempts.json` | Failed sign-in lockout |

The default output is `Web_Dashboard/storage/`.

### When to re-convert

Each activity signature includes the processing knobs, so the next convert rebuilds an activity when `grid_m`, `simplify_m`, `sample_m`, or the other `[processing]` values change. `--force` rebuilds even when the files and knobs match. `meta.json` stores the knobs from that run. Pin search uses `grid_m` from `meta.json`.

---

## Web dashboard

### Updating activities on the host

The site **lists workouts from `catalog.json.gz`**, not from the `act/` folders alone. After converting new activities, wait until convert prints `Done. … catalog=N`, then upload **all** of these together:

| Must upload | Why |
|-------------|-----|
| `storage/catalog.json.gz` | Activity list shown in the dashboard |
| `storage/grid/invert.json.gz` | Pin / density spatial index |
| `storage/meta.json` | Build time, activity count, pack processing knobs |
| `storage/act/{id}/` for new or changed ids | Charts, pin match, segment math |

Uploading only `act/` leaves new workouts invisible. If convert was interrupted, you can get `act/{id}/` folders that are missing from the catalog — re-run convert to completion before uploading.

**Do not overwrite** on the host unless you intend to replace them: `keys.json`, `segments.json`, `settings.json`, `activity_labels.json`, `hr_metrics.json`, `secret.bin`, `login_attempts.json`.

The first catalog API response is a summary (faster first paint). Map tracks load in a second request (`/api/catalog?polylines=1` or `/api/polylines`). The file `catalog.json.gz` on disk still includes polylines.

### Live vs build-time settings

| Live (Admin UI only) | Build-time (Converter `config.ini`, then re-convert) |
|----------------------|------------------------------------------------------|
| Map centre / zoom, `click_radius_m` | `grid_m`, `simplify_m`, `sample_m` |
| `rolling_window_m`, `similarity_threshold` | `series_max_points`, `min_track_points`, `min_distance_m`, `local_tz` |
| Site access, branding, activity colour | |
| Heart-rate zones, activity type mapping | |

Converter `config.ini` does not include the live knobs. Pin search uses `grid_m` from `meta.json` (the pack).

### Apache deploy

Plain-English walkthrough: [Setup and Installation → upload](Setup%20and%20Installation.md#step-4--upload-the-dashboard-to-your-host).

#### Flat subdirectory (e.g. `https://example.com/dashboard/`)

Upload **into** the web folder for that path (for example `public_html/dashboard/`):

- everything from `Web_Dashboard/public/` (`index.php`, `dashboard.html`, `.htaccess`, `api/`, `assets/` including `assets/help/`, `help.php`)
- `Web_Dashboard/lib/`
- `Web_Dashboard/storage/`

`index.php` and `api/index.php` auto-find `lib/bootstrap.php`.  
Set `RewriteBase` in `.htaccess` to that folder (e.g. `/dashboard/`).  
Pretty URLs `/segment`, `/analysis`, and `/admin` rewrite to `index.php`.  
URL base (`WD_BASE_PATH`) is auto-detected; override only if needed with `lib/config.local.php` (copy from `lib/config.local.php.example`).

`storage/` and `lib/` are blocked by rewrite rules and `.htaccess` deny files when they sit under the web tree.

#### Renaming the publish folder

If you move the site from e.g. `/dashboard/` to `/training/`:

1. Upload the same flat layout into the new folder.
2. Edit `.htaccess`: set `RewriteBase /training/` (must match the new URL path).
3. Remove `lib/config.local.php` if present so the app auto-detects the new base — or set `WD_BASE_PATH` to `/training` in a new `config.local.php`.
4. Re-upload the updated `.htaccess` (and optional `config.local.php`).

The auth cookie path matches this site folder. After renaming the folder, sign in again. On a shared host name (for example `people.ust.hk`), every page on that host is the same origin, so publish the dashboard on its own hostname.

#### Nested layout (dedicated vhost)

Point the document root at `Web_Dashboard/public`. Keep `lib/` and `storage/` as siblings of `public/`. Set `RewriteBase /` in `public/.htaccess`.

Ensure `mod_rewrite` and `.htaccess` are enabled. PHP 7.0.33+ with zlib (`compress.zlib://`) is required.

On first visit, if no key exists yet, an admin key is written to `storage/BOOTSTRAP_KEY.txt`. The page does not show the key. Read the file with sFTP or the host file manager, save the key, and sign in. The file is removed after a successful sign-in.

### Access roles

- `readonly` — view Activity, Segment, Analysis, and Help; run map queries
- `write` — also create/update/delete saved segments, and edit activity names and descriptions
- `admin` — settings, heart-rate zones (Apply / Re-calculate), activity type mapping, keys, config export/import, data status

Config export includes settings (with heart-rate zones and type mapping), keys, saved segments, and activity labels. It does not include workout files or `hr_metrics.json`.

By default a read key is required to open the site. Admins can switch **Site access** to **Public** so anyone can view; write and admin actions still need a key. Help pages follow the same site-access rule; Admin help requires an admin key.

The signed HttpOnly cookie remembers the key on the device until the key is rotated or deleted.

After 6 failed sign-in attempts from the same IP, further logins are blocked for 5 minutes (`storage/login_attempts.json`).

### Smoke check

From `Web_Dashboard/`:

```bat
python smoke_test.py
```

Validates the storage pack and required app files (expects Converter at `../Converter/`). It also runs `Converter/test_geo_parity.py`: Python and PHP grid/segment math are compared when `php` is on PATH; if PHP is missing, Python cell keys are still checked.
