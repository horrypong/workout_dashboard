<?php
// Flat (/run/lib via ../lib) or nested (../../lib from public/api).
$wdBootstrap = null;
foreach (array(dirname(__DIR__) . '/lib/bootstrap.php', dirname(dirname(__DIR__)) . '/lib/bootstrap.php') as $wdCandidate) {
    if (is_file($wdCandidate)) {
        $wdBootstrap = $wdCandidate;
        break;
    }
}
if ($wdBootstrap === null) {
    header('HTTP/1.1 500 Internal Server Error');
    header('Content-Type: application/json; charset=utf-8');
    echo '{"detail":"Missing lib/bootstrap.php"}';
    exit;
}
require_once $wdBootstrap;

wd_bootstrap_keys_if_needed();

$method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
$uri = isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/';
$path = parse_url($uri, PHP_URL_PATH);
// Strip to /api/...
$pos = strpos($path, '/api');
if ($pos !== false) {
    $path = substr($path, $pos);
}
$path = rtrim($path, '/');
if ($path === '') {
    $path = '/api';
}

function wd_radius_from_body($body)
{
    $settings = wd_load_settings();
    $radius = isset($body['radius_m']) ? (float)$body['radius_m'] : (float)$settings['click_radius_m'];
    if ($radius <= 0 || $radius > 5000) {
        wd_respond_json(array('detail' => 'radius_m must be in (0, 5000]'), 400);
    }
    return $radius;
}

// Public routes
if ($path === '/api/login' && $method === 'POST') {
    $body = wd_read_json_body();
    $key = isset($body['key']) ? $body['key'] : '';
    $result = wd_try_login($key);
    if (empty($result['ok'])) {
        $status = (isset($result['error']) && $result['error'] === 'locked') ? 429 : 401;
        $payload = array('detail' => isset($result['detail']) ? $result['detail'] : 'Invalid key');
        if (isset($result['retry_after'])) {
            $payload['retry_after'] = (int)$result['retry_after'];
            header('Retry-After: ' . (int)$result['retry_after']);
        }
        wd_respond_json($payload, $status);
    }
    wd_respond_json(array('user' => $result['user']));
}

if ($path === '/api/logout' && $method === 'POST') {
    wd_clear_cookie();
    wd_respond_json(array('ok' => true));
}

if ($path === '/api/me' && $method === 'GET') {
    $user = wd_current_user();
    $publicRead = wd_public_read_enabled();
    if ($user === null) {
        if ($publicRead) {
            wd_respond_json(array(
                'authenticated' => false,
                'public_read' => true,
                'user' => wd_guest_user(),
            ));
        }
        wd_respond_json(array('authenticated' => false, 'public_read' => false), 401);
    }
    wd_respond_json(array(
        'authenticated' => true,
        'public_read' => $publicRead,
        'user' => $user,
    ));
}

// Authenticated catalog (summary by default; geometry via ?polylines=1 or /api/polylines)
if ($path === '/api/polylines' && $method === 'GET') {
    wd_require_auth('readonly');
    wd_respond_json(array('polylines' => wd_polylines_for_api()));
}

if ($path === '/api/catalog/polylines' && $method === 'GET') {
    // Alias kept for compatibility; prefer /api/polylines or ?polylines=1.
    wd_require_auth('readonly');
    wd_respond_json(array('polylines' => wd_polylines_for_api()));
}

if ($path === '/api/catalog' && $method === 'GET') {
    wd_require_auth('readonly');
    $includePolylines = isset($_GET['polylines']) && ($_GET['polylines'] === '1' || $_GET['polylines'] === 'true');
    $activities = wd_activities_for_api($includePolylines);
    $meta = wd_load_meta();
    wd_respond_json(array(
        'settings' => wd_settings_for_api(),
        'activities' => $activities,
        'indexing' => false,
        'meta' => $meta,
    ));
}

if ($path === '/api/query' && $method === 'POST') {
    wd_require_auth('readonly');
    $body = wd_read_json_body();
    $points = isset($body['points']) ? $body['points'] : array();
    $radius = wd_radius_from_body($body);
    wd_respond_json(array('ids' => wd_query_points($points, $radius)));
}

if ($path === '/api/segment' && $method === 'POST') {
    wd_require_auth('readonly');
    $body = wd_read_json_body();
    $points = isset($body['points']) ? $body['points'] : array();
    if (!is_array($points) || count($points) < 2) {
        wd_respond_json(array('detail' => 'At least 2 points required'), 400);
    }
    $radius = wd_radius_from_body($body);
    wd_respond_json(array('efforts' => wd_segment_efforts($points, $radius)));
}

if ($path === '/api/segments' && $method === 'GET') {
    wd_require_auth('readonly');
    wd_respond_json(array('segments' => wd_list_segments()));
}

if ($path === '/api/segments' && $method === 'POST') {
    wd_require_auth('write');
    $body = wd_read_json_body();
    $row = wd_create_segment(
        isset($body['name']) ? $body['name'] : '',
        isset($body['points']) ? $body['points'] : array(),
        isset($body['description']) ? $body['description'] : '',
        isset($body['filters']) ? $body['filters'] : null
    );
    if (isset($row['error'])) {
        wd_respond_json(array('detail' => $row['error'] === 'name' ? 'Name invalid or already used' : 'Invalid points'), 409);
    }
    wd_respond_json($row, 201);
}

if (preg_match('#^/api/segments/(\d+)$#', $path, $m)) {
    $segmentId = (int)$m[1];
    if ($method === 'PATCH') {
        wd_require_auth('write');
        $body = wd_read_json_body();
        $row = wd_update_segment($segmentId, $body);
        if ($row === null) {
            wd_respond_json(array('detail' => 'Not found'), 404);
        }
        if (isset($row['error'])) {
            $detail = $row['error'] === 'name' ? 'Name invalid or already used' : 'Invalid points';
            wd_respond_json(array('detail' => $detail), 409);
        }
        wd_respond_json($row);
    }
    if ($method === 'DELETE') {
        wd_require_auth('write');
        if (!wd_delete_segment($segmentId)) {
            wd_respond_json(array('detail' => 'Not found'), 404);
        }
        wd_respond_json(array('deleted' => true));
    }
}

if (preg_match('#^/api/activities/(.+)/similar$#', $path, $m) && $method === 'GET') {
    wd_require_auth('readonly');
    $activityId = rawurldecode($m[1]);
    $byId = wd_catalog_by_id();
    if (!isset($byId[$activityId])) {
        wd_respond_json(array('detail' => 'Not found'), 404);
    }
    $settings = wd_load_settings();
    wd_respond_json(array(
        'threshold' => (float)$settings['similarity_threshold'],
        'matches' => wd_similar_activities($activityId),
    ));
}

if (preg_match('#^/api/activities/(.+)/meta$#', $path, $m) && ($method === 'PATCH' || $method === 'PUT' || $method === 'POST')) {
    wd_require_auth('write');
    $activityId = rawurldecode($m[1]);
    $body = wd_read_json_body();
    $row = wd_set_activity_label($activityId, $body);
    if (isset($row['error'])) {
        wd_respond_json(array('detail' => 'Not found'), 404);
    }
    wd_respond_json(array(
        'id' => $row['id'],
        'name' => isset($row['name']) ? $row['name'] : null,
        'user_description' => isset($row['user_description']) ? $row['user_description'] : '',
    ));
}

if (preg_match('#^/api/activities/(.+)$#', $path, $m) && $method === 'GET') {
    wd_require_auth('readonly');
    $activityId = rawurldecode($m[1]);
    $byId = wd_catalog_by_id();
    if (!isset($byId[$activityId])) {
        wd_respond_json(array('detail' => 'Not found'), 404);
    }
    $row = $byId[$activityId];
    $label = wd_activity_label_for($activityId);
    $columns = wd_load_series($activityId);
    $series = wd_round_series_for_api($columns);
    wd_respond_json(array(
        'id' => $row['id'],
        'type' => $row['type'],
        'description' => isset($row['description']) ? $row['description'] : null,
        'name' => isset($label['name']) ? $label['name'] : null,
        'user_description' => isset($label['description']) ? $label['description'] : '',
        'date' => isset($row['date']) ? $row['date'] : null,
        'time' => isset($row['time']) ? $row['time'] : null,
        'distance_m' => $row['distance_m'],
        'duration_s' => $row['duration_s'],
        'ascent_m' => isset($row['ascent_m']) ? $row['ascent_m'] : null,
        'descent_m' => isset($row['descent_m']) ? $row['descent_m'] : null,
        'avg_hr' => isset($row['avg_hr']) ? $row['avg_hr'] : null,
        'avg_speed_mps' => isset($row['avg_speed_mps']) ? $row['avg_speed_mps'] : null,
        'avg_temp_c' => isset($row['avg_temp_c']) ? $row['avg_temp_c'] : null,
        'polyline' => isset($row['polyline']) ? $row['polyline'] : '',
        'series' => $series,
    ));
}

// Admin
if ($path === '/api/admin/settings' && $method === 'GET') {
    wd_require_auth('admin');
    wd_respond_json(array('settings' => wd_settings_for_api()));
}

if ($path === '/api/admin/settings' && ($method === 'PUT' || $method === 'POST')) {
    wd_require_auth('admin');
    $body = wd_read_json_body();
    $settings = wd_sanitize_settings_input($body);
    wd_save_settings($settings);
    wd_respond_json(array('settings' => wd_settings_for_api()));
}

if ($path === '/api/admin/keys' && $method === 'GET') {
    wd_require_auth('admin');
    wd_respond_json(array('keys' => wd_public_keys()));
}

if ($path === '/api/admin/keys' && $method === 'POST') {
    wd_require_auth('admin');
    $body = wd_read_json_body();
    $row = wd_create_key(
        isset($body['label']) ? $body['label'] : 'Key',
        isset($body['role']) ? $body['role'] : 'readonly',
        isset($body['plain']) ? $body['plain'] : null
    );
    if (isset($row['error'])) {
        wd_respond_json(array('detail' => $row['error']), 400);
    }
    wd_respond_json($row, 201);
}

if (preg_match('#^/api/admin/keys/([^/]+)$#', $path, $m)) {
    $keyId = rawurldecode($m[1]);
    if ($method === 'PATCH') {
        wd_require_auth('admin');
        $body = wd_read_json_body();
        $row = wd_update_key($keyId, $body);
        if ($row === null) {
            wd_respond_json(array('detail' => 'Not found'), 404);
        }
        if (isset($row['error'])) {
            wd_respond_json(array('detail' => $row['error']), 400);
        }
        wd_respond_json($row);
    }
    if ($method === 'DELETE') {
        wd_require_auth('admin');
        $result = wd_delete_key($keyId);
        if (isset($result['error'])) {
            $code = $result['error'] === 'not_found' ? 404 : 400;
            wd_respond_json(array('detail' => $result['error']), $code);
        }
        wd_respond_json($result);
    }
}

if ($path === '/api/admin/status' && $method === 'GET') {
    wd_require_auth('admin');
    $meta = wd_load_meta();
    wd_respond_json(array(
        'meta' => $meta,
        'storage_path' => 'storage/',
        'instructions' => 'Upload converter output into the storage/ folder via sFTP (catalog.json.gz, grid/, act/, meta.json). Settings, keys, segments, and activity labels are kept separately.',
    ));
}

if ($path === '/api/admin/export' && $method === 'POST') {
    wd_require_auth('admin');
    $contentType = isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '';
    if (isset($_SERVER['HTTP_CONTENT_TYPE'])) {
        $contentType = $_SERVER['HTTP_CONTENT_TYPE'];
    }
    if (stripos($contentType, 'application/json') === false) {
        wd_respond_json(array('detail' => 'Content-Type application/json required'), 415);
    }
    // Consume body (may be empty JSON object).
    wd_read_json_body();
    $bundle = array(
        'format' => 'web_dashboard_config_v1',
        'exported_at' => gmdate('Y-m-d\TH:i:s\Z'),
        'settings' => wd_load_settings(),
        'keys' => wd_load_keys(),
        'segments' => wd_load_segments_store(),
        'activity_labels' => array('by_id' => wd_load_activity_labels()),
    );
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="dashboard_config_' . gmdate('Ymd_His') . '.json"');
    echo json_encode($bundle);
    exit;
}

if ($path === '/api/admin/import' && $method === 'POST') {
    wd_require_auth('admin');
    $body = wd_read_json_body();
    if (!isset($body['format']) || $body['format'] !== 'web_dashboard_config_v1') {
        // Also accept raw uploaded JSON without wrapper check if settings/keys/segments present
        if (!isset($body['settings']) && !isset($body['keys']) && !isset($body['segments'])) {
            wd_respond_json(array('detail' => 'Invalid import file'), 400);
        }
    }
    if (isset($body['settings']) && is_array($body['settings'])) {
        wd_save_settings(wd_sanitize_settings_input($body['settings']));
    }
    if (isset($body['keys']) && is_array($body['keys'])) {
        // Accept either {keys:[...]} or bare list
        $keys = isset($body['keys']['keys']) ? $body['keys']['keys'] : $body['keys'];
        if (is_array($keys)) {
            wd_save_keys($keys);
        }
    }
    if (isset($body['segments']) && is_array($body['segments'])) {
        if (isset($body['segments']['segments'])) {
            $store = $body['segments'];
            if (!isset($store['next_id'])) {
                $maxId = 0;
                foreach ($store['segments'] as $row) {
                    if (isset($row['id']) && (int)$row['id'] > $maxId) {
                        $maxId = (int)$row['id'];
                    }
                }
                $store['next_id'] = $maxId + 1;
            }
            wd_save_segments_store($store);
        } else {
            $maxId = 0;
            foreach ($body['segments'] as $row) {
                if (isset($row['id']) && (int)$row['id'] > $maxId) {
                    $maxId = (int)$row['id'];
                }
            }
            wd_save_segments_store(array('segments' => $body['segments'], 'next_id' => $maxId + 1));
        }
    }
    if (isset($body['activity_labels']) && is_array($body['activity_labels'])) {
        $labels = isset($body['activity_labels']['by_id']) && is_array($body['activity_labels']['by_id'])
            ? $body['activity_labels']['by_id']
            : $body['activity_labels'];
        if (is_array($labels)) {
            wd_save_activity_labels($labels);
        }
    }
    wd_respond_json(array('ok' => true));
}

wd_respond_json(array('detail' => 'Not found'), 404);
