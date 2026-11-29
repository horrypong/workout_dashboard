# Setup and Installation

This guide walks you through converting your workouts on your computer, then publishing the dashboard on a web host. It is written for first-time users.

For technical details (every setting, every command flag), see **[README.md](README.md)**.

---

## What you need

1. **Your workout files** from Suunto: for each activity, a matching **`.gpx`** and **`.fit`** pair that share the same file name (for example `2020-01-01_12.00.00-running.gpx` and `2020-01-01_12.00.00-running.fit`).
2. **Python 3.9 or newer** on your computer ([python.org](https://www.python.org/downloads/)).
3. A **web host** that supports **PHP** (7.0.33 or newer) and **Apache** with `.htaccess` / `mod_rewrite` enabled. Many shared hosts work.
4. A way to **upload files** to the host (sFTP, File Manager, or similar).

You do **not** need a database.

---

## Step 1 — Put your workouts in a folder

1. Create a folder for workouts (the project already suggests `workouts/` next to `Converter/` and `Web_Dashboard/`).
2. Copy your `.gpx` / `.fit` pairs into that folder.

Details: [README → Layout](README.md#layout), [README → Converter usage](README.md#usage).

---

## Step 2 — Install the converter (once)

On your computer, open a terminal (Command Prompt or PowerShell on Windows) and run:

```bat
cd Converter
pip install -r requirements.txt
copy config.ini.example config.ini
```

That installs the small library the converter needs and creates your local `config.ini`. Edit `workouts_dir` if your files are not in `workouts/`, and `local_tz` if you are not in `Asia/Hong_Kong`. Do not put passwords or API keys in `config.ini`.

Details: [README → Converter setup](README.md#setup).

---

## Step 3 — Convert workouts into dashboard data

Still in the `Converter` folder, convert the whole workouts folder:

```bat
python convert.py --input "..\workouts"
```

- `--input "..\workouts"` points at your workout files. Omit `--input` (or double-click `Converter/Run.bat`) to use `workouts_dir` from `config.ini`.
- The first convert creates starter dashboard settings if `settings.json` is missing. Pass `--settings-from` only when you mean to reset live settings (map, site access, branding) to those starter values.

Wait until the tool prints a line like **`Done. … catalog=N`**. Do not stop it early.

When it finishes, data is written under **`Web_Dashboard/storage/`**. That folder is what the website will use.

### Adding more workouts later

1. Add new GPX+FIT pairs to the same workouts folder.
2. Run again (you can omit `--settings-from` so you do not overwrite live settings you already changed on the server):

```bat
python convert.py --input "..\workouts"
```

### Common tips

| Situation | What to do |
|-----------|------------|
| Only one new activity | You can convert a single file; see [README → Usage](README.md#usage) |
| Convert says nothing changed | Use `--force` after changing processing settings; see [README → When to re-convert](README.md#when-to-re-convert) |
| Want to tune grid / simplify / sample sizes | Edit `Converter/config.ini`, then re-convert; see [README → Config](README.md#config) |

Details: [README → Output pack](README.md#output-pack-web_dashboardstorage), [README → Directory vs single-file](README.md#directory-vs-single-file).

---

## Step 4 — Upload the dashboard to your host

This is the usual “flat folder” setup: the site lives in a subfolder of your web space, for example:

`https://example.com/dashboard/`

### 4a. Create a folder on the host

In your hosting file manager or sFTP client, create a folder such as `dashboard` under your public web directory (often named `public_html` or `www`).

### 4b. Upload these three things into that folder

Upload the **contents** so that inside `dashboard/` you have:

| From your computer | Goes on the host as |
|--------------------|---------------------|
| Everything inside `Web_Dashboard/public/` | Files and folders at the top of `dashboard/` (`index.php`, `dashboard.html`, `help.php`, `api/`, `assets/` including help screenshots, `.htaccess`, and so on) |
| The whole `Web_Dashboard/lib/` folder | `dashboard/lib/` |
| The whole `Web_Dashboard/storage/` folder | `dashboard/storage/` |

After upload, a visitor URL might look like: `https://example.com/dashboard/`

### 4c. Set RewriteBase

Open the uploaded `.htaccess` file (it came from `Web_Dashboard/public/.htaccess`).

Find the line `RewriteBase …` and set it to your folder path, with a trailing slash. Examples:

- Site at `https://example.com/dashboard/` → `RewriteBase /dashboard/`
- Site at the domain root → `RewriteBase /`

Save and re-upload `.htaccess` if you edited it locally.

Details: [README → Apache deploy](README.md#apache-deploy), [README → Flat subdirectory](README.md#flat-subdirectory-eg-httpsexamplecomdashboard).

### 4d. First visit — save your admin key

1. Open the site in a browser.
2. On first run, if no key exists yet, the site writes an **admin key** to `storage/BOOTSTRAP_KEY.txt`. The page does not show the key.
3. Open that file with sFTP or the host file manager (not in the browser). **Copy and store the key somewhere safe.**
4. Sign in with that key. The file is removed after a successful sign-in.

Sign in with that key. You can create more keys later under **Admin**.

Details: [README → Access roles](README.md#access-roles).

---

## Step 5 — Check that it works

1. Sign in with your admin key.
2. You should see activities on the **Activity** map. Search or drop a location pin to open the list. **Segment**, **Analysis**, and **Help** are in the header; **Admin** is only visible when you are signed in as admin.
3. Open **Admin** to set map centre, site title, site access (public or key required), activity colour, heart-rate zones, and activity type names. Use **Re-calculate** after setting zones so Analysis heart-rate charts can fill in.
4. Optional: from your computer, run the smoke test described in [README → Smoke check](README.md#smoke-check).

If the page is blank or links break, double-check **RewriteBase** and that `lib/` and `storage/` are next to `index.php` (not still nested only under a `Web_Dashboard` name on the host unless you intended that layout).

---

## Updating the live site with new workouts

After you convert again on your computer:

1. Wait for `Done. … catalog=N`.
2. Upload **all** of these together (not only `act/`):

   - `storage/catalog.json.gz`
   - `storage/grid/invert.json.gz`
   - `storage/meta.json`
   - new or changed folders under `storage/act/`

3. **Do not overwrite** on the server unless you mean to replace them: `keys.json`, `segments.json`, `settings.json`, `activity_labels.json`, `hr_metrics.json`, `secret.bin`, `login_attempts.json`.

Details: [README → Updating activities on the host](README.md#updating-activities-on-the-host).

---

## If something goes wrong

| Problem | Likely fix |
|---------|------------|
| “No module named …” when converting | Run `pip install -r requirements.txt` again in `Converter/` |
| Convert finishes but the website shows no new activities | You probably uploaded only `act/`. Also upload `catalog.json.gz`, `grid/invert.json.gz`, and `meta.json` |
| Analysis heart-rate charts are empty | In Admin, set maximum heart rate and zones, **Apply**, then **Re-calculate**. Do not overwrite `hr_metrics.json` when uploading new workouts |
| Site shows a blank page or odd URLs | Fix `RewriteBase` in `.htaccess` to match your folder name |
| Cannot sign in / lost admin key | Use a backup of `keys.json`, or restore from your config export if you made one in Admin |
| `/storage/...` opens in the browser | It should be blocked. Confirm `.htaccess` was uploaded and the host allows overrides |

---

## Where to read more

- Full reference: **[README.md](README.md)**
- In-app help (screenshots): `help.php` on the live site, or the **?** in the header
- Converter commands and config: [Converter](README.md#converter)
- Hosting layouts and renaming the folder: [Apache deploy](README.md#apache-deploy)
- Who can view or edit: [Access roles](README.md#access-roles)
- Pages: [Dashboard pages](README.md#dashboard-pages)
