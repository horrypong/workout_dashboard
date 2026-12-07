<?php

function wd_activity_labels_path()
{
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'activity_labels.json';
}

function wd_load_activity_labels()
{
    static $cache = null;
    static $mtime = null;
    $path = wd_activity_labels_path();
    if (!is_file($path)) {
        return array();
    }
    $current = filemtime($path);
    if ($cache !== null && $mtime === $current) {
        return $cache;
    }
    $data = wd_json_read($path, array());
    if (!is_array($data)) {
        $data = array();
    }
    if (isset($data['by_id']) && is_array($data['by_id'])) {
        $cache = $data['by_id'];
    } else {
        // Accept a bare id => label map.
        $cache = $data;
    }
    $mtime = $current;
    return $cache;
}

function wd_save_activity_labels($byId)
{
    if (!is_array($byId)) {
        $byId = array();
    }
    return wd_json_write(wd_activity_labels_path(), array('by_id' => $byId));
}

function wd_activity_label_for($activityId)
{
    $labels = wd_load_activity_labels();
    if (!isset($labels[$activityId]) || !is_array($labels[$activityId])) {
        return array();
    }
    return $labels[$activityId];
}

function wd_clip_label_text($text, $max)
{
    $text = trim((string)$text);
    if ($text === '') {
        return '';
    }
    if (function_exists('mb_substr')) {
        return mb_substr($text, 0, $max);
    }
    return substr($text, 0, $max);
}

/**
 * Merge user name/description onto catalog rows for the API.
 * Default keeps polylines (safe if an older api/index.php calls this with no args).
 * The catalog route passes false for the lite payload; use wd_polylines_for_api for geometry.
 */
function wd_activities_for_api($includePolylines = true)
{
    $activities = wd_load_catalog();
    $labels = wd_load_activity_labels();
    $out = array();
    foreach ($activities as $row) {
        if (!is_array($row) || !isset($row['id'])) {
            continue;
        }
        $id = $row['id'];
        if (isset($labels[$id]) && is_array($labels[$id])) {
            if (isset($labels[$id]['name']) && $labels[$id]['name'] !== '') {
                $row['name'] = $labels[$id]['name'];
            }
            if (array_key_exists('description', $labels[$id])) {
                $row['user_description'] = $labels[$id]['description'];
            }
        }
        if (!isset($row['user_description'])) {
            $row['user_description'] = '';
        }
        if (!$includePolylines) {
            unset($row['polyline']);
        }
        $out[] = $row;
    }
    return $out;
}

/**
 * Encoded catalog polylines keyed by activity id (for deferred map load).
 */
function wd_polylines_for_api()
{
    $activities = wd_load_catalog();
    $out = array();
    foreach ($activities as $row) {
        if (!is_array($row) || !isset($row['id'])) {
            continue;
        }
        if (!isset($row['polyline']) || $row['polyline'] === '') {
            continue;
        }
        $out[$row['id']] = $row['polyline'];
    }
    return $out;
}

function wd_set_activity_label($activityId, $fields)
{
    $byId = wd_catalog_by_id();
    if (!isset($byId[$activityId])) {
        return array('error' => 'not_found');
    }
    $labels = wd_load_activity_labels();
    $row = isset($labels[$activityId]) && is_array($labels[$activityId]) ? $labels[$activityId] : array();

    if (array_key_exists('name', $fields)) {
        $name = wd_clip_label_text($fields['name'], 120);
        if ($name === '') {
            unset($row['name']);
        } else {
            $row['name'] = $name;
        }
    }
    if (array_key_exists('description', $fields)) {
        $description = wd_clip_label_text($fields['description'], 1000);
        if ($description === '') {
            unset($row['description']);
        } else {
            $row['description'] = $description;
        }
    }

    if (empty($row)) {
        unset($labels[$activityId]);
    } else {
        $labels[$activityId] = $row;
    }
    wd_save_activity_labels($labels);

    $activity = $byId[$activityId];
    if (isset($row['name'])) {
        $activity['name'] = $row['name'];
    }
    $activity['user_description'] = isset($row['description']) ? $row['description'] : '';
    return $activity;
}
