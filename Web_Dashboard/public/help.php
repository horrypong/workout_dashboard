<?php
$wdBootstrap = null;
foreach (array(__DIR__ . '/lib/bootstrap.php', dirname(__DIR__) . '/lib/bootstrap.php') as $wdCandidate) {
    if (is_file($wdCandidate)) {
        $wdBootstrap = $wdCandidate;
        break;
    }
}
if ($wdBootstrap === null) {
    header('HTTP/1.1 500 Internal Server Error');
    header('Content-Type: text/plain; charset=utf-8');
    echo "Missing lib/bootstrap.php under this folder or its parent.\n";
    exit;
}
require_once $wdBootstrap;

$user = wd_current_user();
$publicRead = wd_public_read_enabled();
$base = WD_BASE_PATH;
$homeUrl = $base === '' ? './' : $base . '/';
$signinUrl = $homeUrl . (strpos($homeUrl, '?') === false ? '?signin=1' : '&signin=1');

// Same site-access rule as the dashboard: public view, or a signed-in key.
if ($user === null && !$publicRead) {
    header('Location: ' . $signinUrl);
    exit;
}

$section = isset($_GET['section']) ? strtolower(trim((string)$_GET['section'])) : 'activity';
if (!in_array($section, array('activity', 'segment', 'admin'), true)) {
    $section = 'activity';
}

$isAdmin = $user !== null && isset($user['role']) && $user['role'] === 'admin';
if ($section === 'admin' && !$isAdmin) {
    header('HTTP/1.1 403 Forbidden');
    $denied = true;
} else {
    $denied = false;
}

$brand = wd_settings_for_api();
$siteEyebrow = htmlspecialchars($brand['site_eyebrow'], ENT_QUOTES, 'UTF-8');
$siteTitle = htmlspecialchars($brand['site_title'], ENT_QUOTES, 'UTF-8');
$activityColor = htmlspecialchars($brand['activity_color'], ENT_QUOTES, 'UTF-8');
$assetBase = htmlspecialchars($base, ENT_QUOTES, 'UTF-8');
$helpBase = htmlspecialchars(($base === '' ? '' : $base) . '/help.php', ENT_QUOTES, 'UTF-8');

$titles = array(
    'activity' => 'Activity help',
    'segment' => 'Segment help',
    'admin' => 'Admin help',
);
$pageTitle = $titles[$section];

function wd_help_link($helpBase, $section, $label, $current)
{
    $active = $section === $current ? ' class="active"' : '';
    $href = htmlspecialchars($helpBase . '?section=' . $section, ENT_QUOTES, 'UTF-8');
    $text = htmlspecialchars($label, ENT_QUOTES, 'UTF-8');
    return '<a href="' . $href . '"' . $active . '>' . $text . '</a>';
}
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?php echo $siteTitle; ?> — <?php echo htmlspecialchars($pageTitle, ENT_QUOTES, 'UTF-8'); ?></title>
  <link rel="stylesheet" href="<?php echo $assetBase; ?>/assets/style.css">
  <style>
    :root { --line: <?php echo $activityColor; ?>; }
    .help-shell { max-width: 820px; margin: 0 auto; padding: 24px 20px 48px; }
    .help-top {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 12px; margin-bottom: 20px;
    }
    .help-top .brand h1 { font-size: 20px; }
    .help-nav { display: flex; flex-wrap: wrap; gap: 8px; }
    .help-nav a {
      border: 1px solid var(--border); border-radius: 999px; padding: 6px 12px;
      color: var(--ink); text-decoration: none; font-size: 13px; background: var(--panel);
    }
    .help-nav a.active { background: var(--ink); border-color: var(--ink); color: #f7f3ea; }
    .help-card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 16px;
      box-shadow: var(--shadow); padding: 22px 22px 8px;
    }
    .help-card h2 {
      margin: 0 0 12px; font-family: Georgia, "Iowan Old Style", Palatino, serif;
      font-weight: 500; font-size: 26px;
    }
    .help-card h3 {
      margin: 22px 0 8px; font-family: Georgia, "Iowan Old Style", Palatino, serif;
      font-weight: 500; font-size: 17px;
    }
    .help-card p, .help-card li { color: var(--ink); font-size: 14px; line-height: 1.55; }
    .help-card p { margin: 0 0 10px; }
    .help-card ul { margin: 0 0 14px; padding-left: 1.2em; }
    .help-card li { margin: 0 0 6px; }
    .help-denied { color: var(--rust); }
    .help-back { font-size: 13px; }
  </style>
</head>
<body>
  <div class="help-shell">
    <div class="help-top">
      <div class="brand">
        <span class="mark" aria-hidden="true"></span>
        <div>
          <p class="eyebrow"><?php echo $siteEyebrow; ?></p>
          <h1><?php echo $siteTitle; ?></h1>
        </div>
      </div>
      <a class="help-back text-button" href="<?php echo htmlspecialchars($homeUrl, ENT_QUOTES, 'UTF-8'); ?>">Back to dashboard</a>
    </div>

    <nav class="help-nav" aria-label="Help sections">
      <?php echo wd_help_link($helpBase, 'activity', 'Activity', $section); ?>
      <?php echo wd_help_link($helpBase, 'segment', 'Segment', $section); ?>
      <?php if ($isAdmin) echo wd_help_link($helpBase, 'admin', 'Admin', $section); ?>
    </nav>

    <article class="help-card" style="margin-top:16px">
<?php if ($denied): ?>
      <h2>Admin help</h2>
      <p class="help-denied">Admin help requires an admin key. Sign in with an admin key, then open this page again.</p>
<?php elseif ($section === 'activity'): ?>
      <h2>Activity</h2>
      <p>Browse workouts on the map, filter the list, open an activity for charts, and compare similar routes.</p>

      <h3>Map</h3>
      <ul>
        <li>At country zoom, city pins mark places with activities. Click a pin to zoom in.</li>
        <li>Closer in, thicker density lines show stretches you repeat often.</li>
        <li>Click the map to drop location pins. A workout must pass through every pin to stay in the results. Use <strong>Clear</strong> under Locations to remove them.</li>
      </ul>

      <h3>Filters</h3>
      <ul>
        <li>Search by name, description, type, or date.</li>
        <li>Narrow by date range, activity type, distance, duration, ascent, descent, temperature, and heart rate.</li>
        <li>A full temperature or heart-rate span also keeps workouts that have no reading for that metric.</li>
        <li><strong>Reset</strong> restores default filter ranges.</li>
      </ul>

      <h3>Results table</h3>
      <ul>
        <li>Click a column heading to sort. Click a row to open that activity.</li>
        <li>Activity name and description can be edited on the detail view when you have write access.</li>
      </ul>

      <h3>Activity detail &amp; benchmarking</h3>
      <ul>
        <li>Charts show metrics along the route (altitude, speed, pace, heart rate, and more). Pick up to two overlays, and adjust smoothing.</li>
        <li><strong>Similar activities</strong> lists workouts that cover about the same ground (either direction). Click one to set it as the <strong>Benchmark</strong> against the open activity (<strong>Target</strong>).</li>
        <li>In benchmarking, the chart shows ahead (+) / behind (−) distance over elapsed time. Pace or heart rate can be compared in the tooltip.</li>
        <li>Use <strong>Clear benchmark</strong> to leave comparison mode, or <strong>Back</strong> to return to the list.</li>
      </ul>

<?php elseif ($section === 'segment'): ?>
      <h2>Segment</h2>
      <p>Define a path with ordered gates, find every effort that follows it, and save segments for reuse.</p>

      <h3>Building a segment</h3>
      <ul>
        <li>Click the map in order. The first pin is the start and the last is the finish; workouts must pass the gates in that direction.</li>
        <li>For a loop or out-and-back (for example A→B→C→B→A), drop revisited places again in order, or use <strong>Mirror</strong> after the outbound pins.</li>
        <li>Hover the <strong>?</strong> next to Segment for a short reminder. <strong>Clear</strong> removes the current pins.</li>
      </ul>

      <h3>Name, filters &amp; distance</h3>
      <ul>
        <li>With at least two pins, choose <strong>Add</strong>, enter a name (and optional description), then <strong>Save</strong>.</li>
        <li><strong>Save current filters</strong> stores the sidebar filters and the <strong>Segment distance</strong> range with the segment.</li>
        <li>Segment distance filters how far each effort runs on the segment, once start and finish are set.</li>
      </ul>

      <h3>Saved segments</h3>
      <ul>
        <li>Search, load, rename, or delete saved segments (write/admin as allowed by your key).</li>
        <li>Loading a segment restores its pins and any saved filters, including segment distance.</li>
      </ul>

      <h3>Results</h3>
      <ul>
        <li>The table lists matching efforts. Sort by column headings. Click a row to open that activity (then use Back to return to Segment).</li>
      </ul>

<?php else: ?>
      <h2>Admin</h2>
      <p>Manage activity data, live settings, access keys, and configuration export/import. Admin is only available with an admin key.</p>

      <h3>Activity data</h3>
      <ul>
        <li>Convert workouts with the local Python converter, then upload the pack into <code>storage/</code> (for example via sFTP): <code>catalog.json.gz</code>, <code>grid/</code>, <code>act/</code>, <code>meta.json</code>.</li>
        <li>Settings, keys, and segments are managed here and are not overwritten by activity uploads.</li>
      </ul>

      <h3>Settings</h3>
      <ul>
        <li>Map centre, zoom, click radius, rolling window, similarity threshold, site access, header branding, and activity colour.</li>
        <li><strong>Site access</strong>: public anyone can view, or key required to open the site. Write and admin actions always need a key. Help pages follow the same rule.</li>
        <li><strong>Activity colour</strong>: palette, colour picker, or `#hex` / <code>rgb(r,g,b)</code> for map tracks and related accents.</li>
        <li>Use the <strong>?</strong> next to each field for details. Pack processing values are read-only and come from the last converter run.</li>
      </ul>

      <h3>Access keys</h3>
      <ul>
        <li>Create keys with roles: read-only, read + write, or admin. Rotate or delete keys as needed.</li>
        <li>Export/import settings, keys, and saved segments (not activity data).</li>
      </ul>
<?php endif; ?>
    </article>
  </div>
</body>
</html>
