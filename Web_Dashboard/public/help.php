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
if (!in_array($section, array('activity', 'segment', 'analysis', 'admin'), true)) {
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
    'analysis' => 'Analysis help',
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

function wd_help_figure($assetBase, $file, $alt, $marks, $items)
{
    $src = htmlspecialchars($assetBase . '/assets/help/' . $file . '?v=20261129a', ENT_QUOTES, 'UTF-8');
    $altEsc = htmlspecialchars($alt, ENT_QUOTES, 'UTF-8');
    echo '<figure class="help-shot">';
    echo '<div class="help-shot-frame">';
    echo '<img src="' . $src . '" alt="' . $altEsc . '">';
    foreach ($marks as $mark) {
        $n = (int) $mark[0];
        $left = htmlspecialchars((string) $mark[1], ENT_QUOTES, 'UTF-8');
        $top = htmlspecialchars((string) $mark[2], ENT_QUOTES, 'UTF-8');
        echo '<span class="help-mark" style="left:' . $left . '%;top:' . $top . '%">' . $n . '</span>';
    }
    echo '</div><ol class="help-shot-key">';
    foreach ($items as $text) {
        echo '<li>' . $text . '</li>';
    }
    echo '</ol></figure>';
}
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?php echo $siteTitle; ?> — <?php echo htmlspecialchars($pageTitle, ENT_QUOTES, 'UTF-8'); ?></title>
  <link rel="stylesheet" href="<?php echo $assetBase; ?>/assets/style.css?v=20261130f">
  <style>
    :root { --line: <?php echo $activityColor; ?>; }
    .help-shell { max-width: 960px; margin: 0 auto; padding: 24px 20px 48px; }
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
    .help-shot { margin: 12px 0 20px; }
    .help-shot-frame {
      position: relative;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      background: #d8d2c6;
    }
    .help-shot-frame img { display: block; width: 100%; height: auto; }
    .help-mark {
      position: absolute;
      width: 22px; height: 22px;
      margin-left: -11px; margin-top: -11px;
      border-radius: 50%;
      background: var(--line);
      color: #fff;
      font-size: 12px; font-weight: 700;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 0 0 2px #fff, 0 2px 8px rgba(28, 25, 21, 0.28);
      pointer-events: none;
    }
    .help-shot-key { margin: 10px 0 0; padding-left: 1.4em; }
    .help-shot-key li { margin: 0 0 5px; }
    @media (max-width: 640px) {
      .help-mark { width: 18px; height: 18px; margin-left: -9px; margin-top: -9px; font-size: 11px; }
    }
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
      <?php echo wd_help_link($helpBase, 'analysis', 'Analysis', $section); ?>
      <?php if ($isAdmin) echo wd_help_link($helpBase, 'admin', 'Admin', $section); ?>
    </nav>

    <article class="help-card" style="margin-top:16px">
<?php if ($denied): ?>
      <h2>Admin help</h2>
      <p class="help-denied">Admin help requires an admin key. Sign in with an admin key, then open this page again.</p>
<?php elseif ($section === 'activity'): ?>
      <h2>Activity</h2>
      <p>Browse workouts on the map, filter the list, open an activity for charts, and compare similar routes. The <strong>?</strong> in the header opens this help. Use <strong>Activity</strong>, <strong>Segment</strong>, and <strong>Analysis</strong> to switch pages.</p>
<?php
wd_help_figure($assetBase, 'activity-overview.jpg', 'Activity map with filters on the left and density tracks over Hong Kong',
    array(array(1, 91, 5), array(2, 10, 32), array(3, 58, 48), array(4, 91, 28), array(5, 10, 90)),
    array(
        'Help and the Activity / Segment / Analysis tabs sit in the header.',
        'Sidebar filters: search, date, type, distance, duration, ascent, descent, average temperature, and average heart rate.',
        'Closer in, thicker lines are stretches you repeat.',
        'Zoomed out, orange city pins mark places with activities. Click a pin to zoom in.',
        '<strong>Locations</strong>: click the map to drop a pin. Further clicks add pins. A workout must pass through every pin. <strong>Clear</strong> removes them.',
    )
);
?>
      <h3>Filters</h3>
      <ul>
        <li>Search matches the activity name and description. Every word must appear.</li>
        <li>Narrow by date, activity type, distance, duration (HH:MM), ascent, descent, average temperature, and average heart rate. Type a value or use the slider.</li>
        <li>A full temperature or heart-rate span also keeps workouts that have no reading for that metric. Narrowing either range hides workouts with no reading.</li>
        <li><strong>Reset</strong> clears the search, dates, and type selection, and restores every range.</li>
      </ul>

      <h3>Results table</h3>
      <ul>
        <li>The table appears after a search or after at least one location pin. It stays hidden until then.</li>
        <li>Columns are date, activity name, duration, distance, total ascent, average heart rate, and average speed. Click a heading to sort. Click a row to open that activity.</li>
        <li>Twenty activities are shown per page. Use <strong>Previous</strong>, the page number, and <strong>Next</strong>. The count stays on the right.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'activity-list.jpg', 'Activity list after searching for running, with pagination under the map',
    array(array(1, 10, 16), array(2, 24, 5), array(3, 32, 74), array(4, 55, 86)),
    array(
        'Search the name or description. Here, <em>running</em> matches both Running and Trail Running.',
        'The status line shows how many of the uploaded workouts pass the filters.',
        '<strong>Previous</strong>, page number, and <strong>Next</strong> page through 20 rows at a time.',
        'Click a column heading to sort, or a row to open the activity.',
    )
);
?>
      <h3>Activity detail &amp; benchmarking</h3>
      <ul>
        <li>With write access, edit the name and description on the detail view.</li>
        <li><strong>Export GPX</strong> downloads the open route as a <code>.gpx</code> file, including position, elevation, and time.</li>
        <li>Charts follow the route. Show up to two of altitude, speed, pace, heart rate, ascent speed, descent speed, and temperature, and adjust smoothing. Checking a third overlay turns the oldest one off. Scroll over the chart to zoom, or pinch with two fingers. When zoomed in, drag with the mouse or one finger to move along the route.</li>
        <li><strong>Similar activities</strong> lists workouts that share enough of the same ground, in either direction, fastest first. The default cutoff is about 90%; an admin can change it with the similarity threshold. Click one to set it as the <strong>Benchmark</strong> against the open activity (<strong>Target</strong>).</li>
        <li>In benchmarking, the chart shows ahead (+) / behind (−) distance over elapsed time. Ahead is teal, behind is rust. The target route, pin, and statistics use the activity colour; the benchmark route, pin, and statistics use blue. Smoothing averages that gap along the route, using the same window as the overlay charts. Compare pace or heart rate in the tooltip (those readings are smoothed too).</li>
        <li><strong>Clear benchmark</strong> leaves comparison mode. <strong>Back</strong> closes the activity. If you opened it from Segment, Back returns to Segment.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'activity-detail.jpg', 'Open activity with route on the map, altitude chart, overlay checkboxes, and similar activities',
    array(array(1, 58, 22), array(2, 42, 54), array(3, 80, 44), array(4, 50, 72), array(5, 90, 62)),
    array(
        'The selected track is drawn on the map.',
        '<strong>Show up to two</strong> overlay metrics. Smoothing is the rolling window along the route.',
        '<strong>Export GPX</strong> and <strong>Back</strong>.',
        'The chart follows distance along the route. Scroll or pinch to zoom.',
        '<strong>Similar activities</strong> share enough of the same ground, either direction, fastest first. Click one to benchmark it against this activity.',
    )
);
?>

<?php elseif ($section === 'analysis'): ?>
      <h2>Analysis</h2>
      <p>Charts for the workouts that pass the sidebar filters (search, dates, type, and ranges). Anyone who can view the dashboard can open Analysis. Location pins and segment distance are not used here, and the Locations panel is hidden.</p>
      <ul>
        <li>The links at the top jump to <strong>Activity Summary</strong>, <strong>Heart Rate Analysis</strong>, <strong>Temperature Analysis</strong>, and <strong>Scatter chart</strong>.</li>
        <li>Activity Summary, the heart-rate charts, and the temperature charts keep a fixed-length axis. Scroll over a chart to zoom, or pinch with two fingers. When zoomed in, drag sideways to move along the axis. A vertical swipe scrolls the page.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'analysis-summary.jpg', 'Analysis page showing Activity Summary line chart and heart-rate zone stacked bars',
    array(array(1, 38, 12), array(2, 42, 22), array(3, 58, 42), array(4, 58, 85)),
    array(
        'Jump links for Activity Summary, Heart Rate Analysis, Temperature Analysis, and Scatter chart.',
        '<strong>Time unit</strong>, <strong>Metric</strong>, <strong>Calculation</strong>, and <strong>Chart</strong> (line or bar). Defaults: year, distance, total, line.',
        'Each activity type has its own colour. Here, yearly total distance for Running and Trail Running.',
        '<strong>Duration of activity breakdown by heart rate zone</strong> is a stacked bar for the five zones.',
    )
);
?>
      <h3>Activity Summary</h3>
      <ul>
        <li>Choose time unit (year or month), a metric (distance, duration, ascent, descent, pace, or heart rate), calculation (total or average), and a line or bar chart. The default is year, distance, total, line.</li>
        <li>Each activity type has its own colour. Bar + total is stacked. Bar + average is grouped.</li>
        <li>Pace and heart rate always use Average. A workout with no reading for the chosen metric is left out of the average. When the chart shows an average, the tooltip includes how many activities make up that point.</li>
      </ul>

      <h3>Heart Rate Analysis</h3>
      <ul>
        <li>Zone times, minimum heart rate, and maximum heart rate come from a saved file. They are not recalculated every time you change a chart.</li>
        <li>An admin sets the zones under Admin → Heart rate zones, then uses <strong>Apply</strong> and <strong>Re-calculate</strong>. Until that is done, this section asks for those settings.</li>
        <li><strong>Duration of activity breakdown by heart rate zone</strong> is a stacked bar for the five zones, by year or month. Duration mode shows whole hours on the axis. The tooltip stays in HH:MM. With % of duration selected, the title is <strong>% of activity duration breakdown by heart rate zone</strong> and the axis uses 0 to 100.</li>
        <li><strong>Minimum, average, and maximum heart rate</strong> uses the same periods. Average heart rate is the catalog average. Minimum and maximum are the average of each activity’s own minimum and maximum. The tooltip includes how many activities make up each point.</li>
        <li><strong>Distribution of activity heart rate</strong> uses the activity date on the x-axis. The line is the two-month moving average heart rate of activities, drawn on the last day of each month (legend: <strong>2-month moving avg. heart rate</strong>). If that window has fewer than 5 activities, that month has no line. Each dot is an activity on its date, at its heart rate, compared with that moving-average line at that date. A filled circle is outside the chosen percent of the moving average; a hollow triangle is within it. The slider and the percent box set that band from 5% to 50%. Click a dot to open that workout in a new Activity tab. If several dots share the spot, choose one from the list.</li>
        <li>If zone bounds change, the zone chart waits for Re-calculate. Minimum and maximum heart rate stay available.</li>
        <li>Workouts added in a later activity upload are calculated the next time an admin opens Admin or Analysis, and written into the same file.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'analysis-hr.jpg', 'Heart-rate min/avg/max lines and distribution scatter with a two-month moving average',
    array(array(1, 58, 22), array(2, 45, 46), array(3, 28, 54), array(4, 58, 72), array(5, 48, 90)),
    array(
        '<strong>Minimum, average, and maximum heart rate</strong> by year or month. Average is the catalog average; min and max are the average of each activity’s own min and max.',
        'Distribution description: the line is the two-month moving average, drawn on the last day of each month.',
        '<strong>Within</strong> % of that average (5–50). Dots outside the band are filled circles; dots inside are hollow triangles.',
        'Each dot is one activity. Click it to open that workout in a new Activity tab.',
        'Legend: <strong>2-month moving avg. heart rate</strong>, plus in-range / out of range by activity type.',
    )
);
?>

      <h3>Temperature Analysis</h3>
      <ul>
        <li><strong>Temperature and performance metric</strong> draws two lines. Each point is the two-month moving average of activities, drawn on the last day of each month. Blank months stay blank when neither month has a reading. The temperature line uses a cool-to-hot colour scale (legend: <strong>2-month moving avg. temperature</strong>). The other line is black and is the selected metric: pace, heart rate, or max. heart rate (legend: <strong>2-month moving avg.</strong> plus that metric). Pace is shown as min/km and the axis is reversed, so a slower pace sits lower. The tooltip includes how many activities make up each point.</li>
        <li><strong>Temperature analysis</strong> groups activities into temperature buckets. The charts show the average value of the selected metric within that temperature range. The bucket size box sets the width in °C, from 0.5 to 50, and starts at 4. The chart uses the coldest and warmest filtered activities to decide how many buckets are needed. Every temperature bucket is labeled on the axis. A temperature on a boundary goes into the higher bucket, and the last bucket includes its top value. Empty buckets between those ends stay blank.</li>
        <li>The tooltip includes how many activities make up that point. Breakdown by can be disabled, or split into distance or ascent buckets. The default distance buckets are under 15 km, 15–30 km, 30–45 km, and over 45 km. The default ascent buckets are under 1000 m, 1000–2500 m, 2500–4000 m, and over 4000 m. Drag the three handles to change the cuts. Bucket colours run from green (easier) through yellow and orange to red (harder). Pace uses the same reversed axis.</li>
        <li>Max. heart rate uses the saved heart-rate file. It appears after an admin runs Re-calculate.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'analysis-temp.jpg', 'Temperature trend with cool-to-hot line and black heart-rate line, plus distance-bucket chart',
    array(array(1, 58, 28), array(2, 40, 50), array(3, 52, 68), array(4, 55, 88)),
    array(
        'Temperature line on a cool-to-hot scale; the selected metric (here heart rate) is the black line.',
        'Legend: <strong>2-month moving avg. temperature</strong> (gradient swatch) and <strong>2-month moving avg. heart rate</strong>.',
        'Breakdown by distance or ascent. Default cuts: under 15 / 15–30 / 30–45 / over 45 km, or under 1000 / 1000–2500 / 2500–4000 / over 4000 m. Colours run green → yellow → orange → red as effort increases. Drag the three handles to change the cuts. Choose <strong>Disable</strong> to hide the split.',
        'Each series is the average of the selected metric in that temperature bucket.',
    )
);
?>

      <h3>Scatter chart</h3>
      <ul>
        <li>One dot per filtered activity that has both chosen values. The chart is square. The default is temperature, heart rate, and pace for the dot size.</li>
        <li>X-axis, y-axis, and dot size can each use pace, heart rate, distance, duration, ascent, descent, or temperature. Each metric can be chosen only once, so a metric already used on another control is hidden from the other lists. Dot size can also be disabled.</li>
        <li>Duration tooltips use HH:MM; the axis is labelled in hours. Temperature is shown to the nearest 0.1 °C.</li>
        <li>Each activity type uses a different colour. A single type uses one colour. The tooltip includes the activity date. Click a dot to open that workout in a new Activity tab. If several dots share the spot, choose one from the list.</li>
        <li>Scroll over the chart to zoom, or pinch with two fingers. When zoomed in, drag to move the view. A vertical swipe on a phone scrolls the page.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'analysis-scatter.jpg', 'Scatter chart of temperature versus heart rate with pace as dot size',
    array(array(1, 36, 14), array(2, 58, 52), array(3, 72, 78)),
    array(
        '<strong>X-axis</strong>, <strong>Y-axis</strong>, and <strong>Dot size</strong>. Defaults: temperature, heart rate, pace.',
        'One coloured dot per activity type. Here, Running (blue) and Trail Running (red).',
        'Larger dots mean a larger chosen size metric (pace in this default).',
    )
);
?>

<?php elseif ($section === 'segment'): ?>
      <h2>Segment</h2>
      <p>Define a path with ordered gates, find every effort that follows it, and save segments for reuse. The sidebar <strong>Locations</strong> pins from Activity are not used here.</p>
<?php
wd_help_figure($assetBase, 'segment.jpg', 'Segment page with saved-segment list and density map',
    array(array(1, 8, 70), array(2, 9, 78), array(3, 8, 90), array(4, 58, 42)),
    array(
        '<strong>Segment</strong> with a <strong>?</strong> reminder. <strong>Clear</strong> removes the current pins.',
        'Search saved segments by name or description. More than 20 matches split across pages.',
        '<strong>Load</strong> restores the pins and any saved filters. <strong>Edit</strong> and <strong>Delete</strong> need write or admin access, so they are hidden for read-only visitors.',
        'The map shows the same density tracks as Activity until a segment is loaded.',
    )
);
?>
      <h3>Building a segment</h3>
      <ul>
        <li>Click the map in order. The first pin is the start and the last is the finish; workouts must pass the gates in that direction.</li>
        <li>For a loop or out-and-back (for example A→B→C→B→A), drop revisited places again in order, or use <strong>Mirror</strong> after the outbound pins.</li>
        <li>Hover the <strong>?</strong> next to Segment for a short reminder. <strong>Clear</strong> removes the current pins.</li>
      </ul>

      <h3>Name, filters &amp; distance</h3>
      <ul>
        <li>With at least two pins and write access, choose <strong>Add</strong>, enter a name (and optional description), then <strong>Save</strong>.</li>
        <li>Saving a loaded segment under the same name updates it. A different name saves a new segment.</li>
        <li><strong>Save current filters</strong> stores the sidebar filters and the <strong>Segment distance</strong> range with the segment.</li>
        <li>Segment distance filters how far each effort runs on the segment, once start and finish are set.</li>
      </ul>

      <h3>Saved segments</h3>
      <ul>
        <li>Search by name or description. More than 20 matches are split across pages with <strong>Previous</strong> and <strong>Next</strong>.</li>
        <li><strong>Load</strong> restores the pins and any saved filters, including segment distance. <strong>Edit</strong> changes the name and description. <strong>Edit</strong> and <strong>Delete</strong> need write or admin access.</li>
      </ul>

      <h3>Results</h3>
      <ul>
        <li>The table lists matching efforts. When a saved segment is loaded, the heading includes its name and description.</li>
        <li>Columns include distance on the segment, date, activity name, duration, pace, ascent, descent, average heart rate, average temperature, activity distance, and activity duration.</li>
        <li>Sort by column headings. Click a row to open that activity, then use <strong>Back</strong> to return to Segment.</li>
      </ul>
<?php
wd_help_figure($assetBase, 'segment-loaded.jpg', 'Loaded segment with numbered gates on the map and matching efforts in a table',
    array(array(1, 58, 32), array(2, 10, 78), array(3, 8, 92), array(4, 58, 85)),
    array(
        'Numbered gates on the map. Workouts must pass them in order, first to last.',
        '<strong>Segment distance</strong> filters how far each effort runs on the segment. <strong>Mirror</strong> reverses an outbound set of pins for an out-and-back.',
        'The current gates are listed under Segment. <strong>Remove</strong> deletes one pin.',
        'Matching efforts. Click a row to open that activity; <strong>Back</strong> returns here.',
    )
);
?>

<?php else: ?>
      <h2>Admin</h2>
      <p>Manage activity data, live settings, access keys, and configuration export/import. Admin is only available with an admin key.</p>

      <h3>Activity data</h3>
      <ul>
        <li>Convert workouts with the local Python converter, then upload the pack into <code>storage/</code> (for example via sFTP): <code>catalog.json.gz</code>, <code>grid/</code>, <code>act/</code>, <code>meta.json</code>.</li>
        <li>Settings, keys, segments, and heart-rate metrics (<code>hr_metrics.json</code>) are managed here and are not overwritten by activity uploads.</li>
      </ul>

      <h3>Heart rate zones</h3>
      <ul>
        <li>Enter a maximum heart rate as an integer from 100 to 230. The five zones start from 50%, 60%, 70%, 80%, and 90% of that maximum. Zone 5 has no upper bound.</li>
        <li>Changing the maximum heart rate puts the handles back on those percentages. Drag a handle to move the shared edge between two zones. Handles snap to whole bpm and cannot cross, so each zone stays at least 1 bpm wide.</li>
        <li><strong>Reset to default</strong> restores the percentages for the current maximum. It does not save until <strong>Apply</strong>.</li>
        <li><strong>Apply</strong> checks the bounds and saves them with the other settings. Export config includes them. Import keeps them.</li>
        <li><strong>Re-calculate</strong> reads every activity and saves minimum heart rate, maximum heart rate, and seconds in each zone. A progress bar shows how far the scan has got. Stay on the page until it finishes. Closing the tab or leaving Admin asks for confirmation, because the scan is still running.</li>
        <li>Apply zone edits before Re-calculate. If new workouts are uploaded and do not yet have these metrics, opening Admin or Analysis calculates the missing ones and writes them into <code>hr_metrics.json</code>.</li>
      </ul>

      <h3>Activity type mapping</h3>
      <ul>
        <li>Each row is an activity type stored in the uploaded data. The second column is the name used in this dashboard. Leave it the same as the raw name when that type should stay separate.</li>
        <li>To combine types, give them the same dashboard name. Running and Track And Field both set to Running appear as one Running type in the activity dropdown and in the charts.</li>
        <li>The activity pack is not rewritten. Uploading activities again keeps the mapping. Export config includes it.</li>
      </ul>

      <h3>Settings</h3>
      <ul>
        <li>Map latitude, longitude, and zoom, click radius, rolling window, similarity threshold, site access, header label, header title, and activity colour. <strong>Save settings</strong> applies the live knobs immediately.</li>
        <li><strong>Site access</strong>: Public — anyone can view, or key required to view. Write and admin actions always need a key. Help pages follow the same rule.</li>
        <li><strong>Activity colour</strong>: palette, colour picker, or <code>#hex</code> / <code>rgb(r,g,b)</code> for map tracks and related accents.</li>
        <li>Use the <strong>?</strong> next to each field for details. Pack processing values are read-only and come from the last converter run.</li>
      </ul>

      <h3>Access keys</h3>
      <ul>
        <li>Create keys with roles: read-only, read + write, or admin. A custom secret, if you supply one, must be at least 12 characters. <strong>Rotate</strong> issues a new secret for that key. <strong>Delete</strong> removes it. The last admin key cannot be removed.</li>
      </ul>

      <h3>Export / import</h3>
      <ul>
        <li><strong>Export config</strong> downloads settings (including heart-rate zones), keys, and saved segments. It does not include activity data or the calculated heart-rate file.</li>
        <li><strong>Import config JSON</strong> replaces those same items from an exported file. An import that would leave no admin key is refused.</li>
      </ul>
<?php endif; ?>
    </article>
  </div>
</body>
</html>
