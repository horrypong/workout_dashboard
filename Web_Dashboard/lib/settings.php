<?php

function wd_settings_for_api()
{
    $s = wd_load_settings();
    $grid = wd_pack_grid_m();
    $meta = wd_load_meta();
    $processing = (isset($meta['processing']) && is_array($meta['processing'])) ? $meta['processing'] : array();
    return array(
        'center' => array((float)$s['default_lat'], (float)$s['default_lon']),
        'zoom' => (int)$s['default_zoom'],
        'click_radius_m' => (float)$s['click_radius_m'],
        'rolling_window_m' => (float)$s['rolling_window_m'],
        'similarity_threshold' => (float)$s['similarity_threshold'],
        'default_lat' => (float)$s['default_lat'],
        'default_lon' => (float)$s['default_lon'],
        'default_zoom' => (int)$s['default_zoom'],
        'public_read' => !empty($s['public_read']),
        'site_eyebrow' => isset($s['site_eyebrow']) ? (string)$s['site_eyebrow'] : 'Suunto',
        'site_title' => isset($s['site_title']) ? (string)$s['site_title'] : 'Training dashboard',
        'activity_color' => wd_normalize_color(isset($s['activity_color']) ? $s['activity_color'] : null) ?: '#fd7121',
        // Pack / build-time values (read-only for Admin; from meta when available).
        'grid_m' => $grid,
        'simplify_m' => isset($processing['simplify_m']) ? (float)$processing['simplify_m'] : (float)$s['simplify_m'],
        'sample_m' => isset($processing['sample_m']) ? (float)$processing['sample_m'] : (float)$s['sample_m'],
        'series_max_points' => isset($processing['series_max_points']) ? (int)$processing['series_max_points'] : (int)$s['series_max_points'],
        'min_track_points' => isset($processing['min_track_points']) ? (int)$processing['min_track_points'] : (int)$s['min_track_points'],
        'min_distance_m' => isset($processing['min_distance_m']) ? (float)$processing['min_distance_m'] : (float)$s['min_distance_m'],
        'local_tz' => isset($processing['local_tz']) ? (string)$processing['local_tz'] : (isset($s['local_tz']) ? (string)$s['local_tz'] : 'Asia/Hong_Kong'),
    );
}

function wd_public_read_enabled()
{
    $s = wd_load_settings();
    return !empty($s['public_read']);
}

function wd_sanitize_settings_input($body)
{
    $defaults = wd_settings_defaults();
    $out = wd_load_settings();
    // Only live knobs are writable from Admin / import. Build-time keys in $body are ignored.
    $floatKeys = array(
        'default_lat', 'default_lon', 'click_radius_m', 'rolling_window_m', 'similarity_threshold',
    );
    $intKeys = array('default_zoom');
    foreach ($floatKeys as $key) {
        if (array_key_exists($key, $body) && is_numeric($body[$key])) {
            $out[$key] = (float)$body[$key];
        }
    }
    foreach ($intKeys as $key) {
        if (array_key_exists($key, $body) && is_numeric($body[$key])) {
            $out[$key] = (int)$body[$key];
        }
    }
    if (array_key_exists('public_read', $body)) {
        $value = $body['public_read'];
        if (is_bool($value)) {
            $out['public_read'] = $value;
        } elseif (is_string($value)) {
            $out['public_read'] = in_array(strtolower($value), array('1', 'true', 'yes', 'on'), true);
        } else {
            $out['public_read'] = ((int)$value) === 1;
        }
    }
    if (array_key_exists('site_eyebrow', $body)) {
        $text = trim((string)$body['site_eyebrow']);
        if ($text === '') {
            $out['site_eyebrow'] = $defaults['site_eyebrow'];
        } else {
            $out['site_eyebrow'] = function_exists('mb_substr') ? mb_substr($text, 0, 40) : substr($text, 0, 40);
        }
    }
    if (array_key_exists('site_title', $body)) {
        $text = trim((string)$body['site_title']);
        if ($text === '') {
            $out['site_title'] = $defaults['site_title'];
        } else {
            $out['site_title'] = function_exists('mb_substr') ? mb_substr($text, 0, 80) : substr($text, 0, 80);
        }
    }
    if (array_key_exists('activity_color', $body)) {
        $normalized = wd_normalize_color($body['activity_color']);
        $out['activity_color'] = $normalized !== null ? $normalized : $defaults['activity_color'];
    }
    if ($out['click_radius_m'] <= 0 || $out['click_radius_m'] > 5000) {
        $out['click_radius_m'] = $defaults['click_radius_m'];
    }
    if ($out['similarity_threshold'] <= 0 || $out['similarity_threshold'] > 1) {
        $out['similarity_threshold'] = $defaults['similarity_threshold'];
    }
    return $out;
}

/** Accept #RGB, #RRGGBB, rgb(r,g,b), or r,g,b — returns lowercase #rrggbb or null. */
function wd_normalize_color($value)
{
    if ($value === null) {
        return null;
    }
    $text = trim((string)$value);
    if ($text === '') {
        return null;
    }
    if ($text[0] === '#') {
        $hex = substr($text, 1);
        if (preg_match('/^[0-9a-fA-F]{3}$/', $hex)) {
            return '#' . strtolower($hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2]);
        }
        if (preg_match('/^[0-9a-fA-F]{6}$/', $hex)) {
            return '#' . strtolower($hex);
        }
        return null;
    }
    if (preg_match('/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i', $text, $m)
        || preg_match('/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/', $text, $m)
    ) {
        $r = (int)$m[1];
        $g = (int)$m[2];
        $b = (int)$m[3];
        if ($r > 255 || $g > 255 || $b > 255) {
            return null;
        }
        return sprintf('#%02x%02x%02x', $r, $g, $b);
    }
    return null;
}
