<?php

function wd_settings_defaults()
{
    return array(
        'default_lat' => 22.35,
        'default_lon' => 114.15,
        'default_zoom' => 11,
        'click_radius_m' => 75,
        'grid_m' => 40,
        'simplify_m' => 15,
        'sample_m' => 25,
        'series_max_points' => 2500,
        'rolling_window_m' => 200,
        'similarity_threshold' => 0.90,
        'min_track_points' => 10,
        'min_distance_m' => 200,
        // false = require a read key to open the dashboard; true = anyone can view.
        'public_read' => false,
        'site_eyebrow' => 'Suunto',
        'site_title' => 'Training dashboard',
        'activity_color' => '#fd7121',
    );
}

function wd_load_settings()
{
    $path = WD_STORAGE . DIRECTORY_SEPARATOR . 'settings.json';
    $data = wd_json_read($path, null);
    if (!is_array($data)) {
        $data = wd_settings_defaults();
    }
    return array_merge(wd_settings_defaults(), $data);
}

function wd_save_settings($settings)
{
    $merged = array_merge(wd_settings_defaults(), $settings);
    return wd_json_write(WD_STORAGE . DIRECTORY_SEPARATOR . 'settings.json', $merged);
}

function wd_load_meta()
{
    return wd_json_read(WD_STORAGE . DIRECTORY_SEPARATOR . 'meta.json', array(
        'format_version' => 0,
        'built_at' => null,
        'activity_count' => 0,
    ));
}

/**
 * Grid size used when the pack was built (meta.processing.grid_m).
 * Falls back to settings / default so queries stay aligned with cells.bin + invert.
 */
function wd_pack_grid_m()
{
    $meta = wd_load_meta();
    if (isset($meta['processing']) && is_array($meta['processing']) && isset($meta['processing']['grid_m'])) {
        $grid = (float)$meta['processing']['grid_m'];
        if ($grid > 0) {
            return $grid;
        }
    }
    $settings = wd_load_settings();
    if (isset($settings['grid_m']) && (float)$settings['grid_m'] > 0) {
        return (float)$settings['grid_m'];
    }
    return 40.0;
}

function wd_load_catalog()
{
    static $cache = null;
    static $mtime = null;
    $path = WD_STORAGE . DIRECTORY_SEPARATOR . 'catalog.json.gz';
    if (!is_file($path)) {
        return array();
    }
    $current = filemtime($path);
    if ($cache !== null && $mtime === $current) {
        return $cache;
    }
    $cache = wd_json_gz_read($path, array());
    if (!is_array($cache)) {
        $cache = array();
    }
    $mtime = $current;
    return $cache;
}

function wd_load_invert()
{
    static $cache = null;
    static $mtime = null;
    $path = WD_STORAGE . DIRECTORY_SEPARATOR . 'grid' . DIRECTORY_SEPARATOR . 'invert.json.gz';
    if (!is_file($path)) {
        return array();
    }
    $current = filemtime($path);
    if ($cache !== null && $mtime === $current) {
        return $cache;
    }
    $cache = wd_json_gz_read($path, array());
    if (!is_array($cache)) {
        $cache = array();
    }
    $mtime = $current;
    return $cache;
}

function wd_activity_path($activity_id, $name)
{
    // Prevent path traversal.
    if ($activity_id === '' || strpos($activity_id, '..') !== false || strpos($activity_id, '/') !== false || strpos($activity_id, '\\') !== false) {
        return null;
    }
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'act' . DIRECTORY_SEPARATOR . $activity_id . DIRECTORY_SEPARATOR . $name;
}

function wd_load_samples($activity_id)
{
    $path = wd_activity_path($activity_id, 'samples.bin');
    if ($path === null || !is_file($path)) {
        return array();
    }
    return wd_unpack_samples(file_get_contents($path));
}

function wd_load_cells($activity_id)
{
    $path = wd_activity_path($activity_id, 'cells.bin');
    if ($path === null || !is_file($path)) {
        return array();
    }
    return wd_unpack_cells(file_get_contents($path));
}

function wd_load_series($activity_id)
{
    $path = wd_activity_path($activity_id, 'series.bin');
    if ($path === null || !is_file($path)) {
        return null;
    }
    return wd_unpack_series(file_get_contents($path));
}

function wd_catalog_by_id()
{
    $map = array();
    foreach (wd_load_catalog() as $row) {
        if (isset($row['id'])) {
            $map[$row['id']] = $row;
        }
    }
    return $map;
}

function wd_query_points($points, $radius_m)
{
    if (!is_array($points) || count($points) === 0) {
        return array();
    }
    $grid = wd_pack_grid_m();
    $invert = wd_load_invert();
    $matched = null;

    foreach ($points as $point) {
        if (!isset($point['lat'], $point['lon'])) {
            continue;
        }
        $lat = (float)$point['lat'];
        $lon = (float)$point['lon'];
        $cover = wd_cells_covering($lat, $lon, $radius_m, $grid);
        $candidates = array();
        foreach ($cover as $cellKey) {
            if (!isset($invert[$cellKey])) {
                continue;
            }
            foreach ($invert[$cellKey] as $activityId) {
                $candidates[$activityId] = true;
            }
        }
        $hits = array();
        foreach (array_keys($candidates) as $activityId) {
            $samples = wd_load_samples($activityId);
            if (count($samples) === 0) {
                continue;
            }
            if (wd_distance_to_track($lat, $lon, $samples) <= $radius_m) {
                $hits[$activityId] = true;
            }
        }
        if ($matched === null) {
            $matched = $hits;
        } else {
            $matched = array_intersect_key($matched, $hits);
        }
        if (count($matched) === 0) {
            return array();
        }
    }
    if ($matched === null) {
        return array();
    }
    $ids = array_keys($matched);
    sort($ids);
    return $ids;
}

function wd_segment_efforts($points, $radius_m)
{
    if (!is_array($points) || count($points) < 2) {
        return array();
    }
    $ids = wd_query_points($points, $radius_m);
    if (count($ids) === 0) {
        return array();
    }
    $gates = array();
    foreach ($points as $point) {
        $gates[] = array((float)$point['lat'], (float)$point['lon']);
    }
    $rows = array();
    foreach ($ids as $activityId) {
        $columns = wd_load_series($activityId);
        if ($columns === null || count($columns) < 8) {
            continue;
        }
        $effort = wd_fastest_segment(
            $columns[0],
            $columns[1],
            $columns[2],
            $columns[3],
            $columns[4],
            $columns[5],
            $columns[7],
            $gates,
            $radius_m
        );
        if ($effort === null) {
            continue;
        }
        $effort['id'] = $activityId;
        $rows[] = $effort;
    }
    usort($rows, function ($a, $b) {
        if ($a['segment_duration_s'] == $b['segment_duration_s']) {
            return strcmp($a['id'], $b['id']);
        }
        return ($a['segment_duration_s'] < $b['segment_duration_s']) ? -1 : 1;
    });
    return $rows;
}

function wd_similar_activities($activity_id)
{
    $settings = wd_load_settings();
    $threshold = isset($settings['similarity_threshold']) ? (float)$settings['similarity_threshold'] : 0.90;
    $sourceCells = wd_load_cells($activity_id);
    if (count($sourceCells) === 0) {
        return array();
    }
    $dilated = wd_dilate($sourceCells, 1);
    $dilatedSet = array();
    foreach ($dilated as $key) {
        $dilatedSet[$key] = true;
    }
    $maxCells = count($dilated) / $threshold;
    $sourceSamples = wd_load_samples($activity_id);

    // Candidates that share at least one cell with the source (via invert index).
    $invert = wd_load_invert();
    $candidateIds = array();
    foreach ($sourceCells as $cellKey) {
        $bucketKey = (string)(int)$cellKey;
        if (!isset($invert[$bucketKey])) {
            continue;
        }
        foreach ($invert[$bucketKey] as $otherId) {
            if ($otherId === $activity_id) {
                continue;
            }
            $candidateIds[$otherId] = true;
        }
    }

    $matches = array();
    foreach (array_keys($candidateIds) as $otherId) {
        $otherCells = wd_load_cells($otherId);
        $otherCount = count($otherCells);
        if ($otherCount === 0 || $otherCount > $maxCells) {
            continue;
        }
        $covered = 0;
        foreach ($otherCells as $key) {
            if (isset($dilatedSet[$key])) {
                $covered++;
            }
        }
        $coverageOther = $covered / $otherCount;
        if ($coverageOther < $threshold) {
            continue;
        }
        $otherDilated = wd_dilate($otherCells, 1);
        $otherDilatedSet = array();
        foreach ($otherDilated as $key) {
            $otherDilatedSet[$key] = true;
        }
        $coveredSource = 0;
        foreach ($sourceCells as $key) {
            if (isset($otherDilatedSet[$key])) {
                $coveredSource++;
            }
        }
        $coverageSource = $coveredSource / count($sourceCells);
        $score = min($coverageSource, $coverageOther);
        if ($score < $threshold) {
            continue;
        }
        $otherSamples = wd_load_samples($otherId);
        $matches[] = array(
            'id' => $otherId,
            'similarity' => round($score, 4),
            'reversed' => wd_reversed_is_better($sourceSamples, $otherSamples),
        );
    }
    usort($matches, function ($a, $b) {
        if ($a['similarity'] == $b['similarity']) {
            return 0;
        }
        return ($a['similarity'] > $b['similarity']) ? -1 : 1;
    });
    return $matches;
}
