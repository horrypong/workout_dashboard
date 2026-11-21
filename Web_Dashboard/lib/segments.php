<?php

function wd_segments_path()
{
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'segments.json';
}

function wd_load_segments_store()
{
    $data = wd_json_read(wd_segments_path(), null);
    if (!is_array($data)) {
        $data = array('segments' => array(), 'next_id' => 1);
    }
    if (!isset($data['segments']) || !is_array($data['segments'])) {
        $data['segments'] = array();
    }
    if (!isset($data['next_id'])) {
        $data['next_id'] = 1;
    }
    return $data;
}

function wd_save_segments_store($store)
{
    return wd_json_write(wd_segments_path(), $store);
}

function wd_list_segments()
{
    $store = wd_load_segments_store();
    $rows = $store['segments'];
    usort($rows, function ($a, $b) {
        $an = isset($a['name']) ? $a['name'] : '';
        $bn = isset($b['name']) ? $b['name'] : '';
        return strcasecmp($an, $bn);
    });
    return $rows;
}

function wd_find_segment($id)
{
    $id = (int)$id;
    foreach (wd_list_segments() as $row) {
        if ((int)$row['id'] === $id) {
            return $row;
        }
    }
    return null;
}

function wd_clean_points($points)
{
    if (!is_array($points)) {
        return null;
    }
    $clean = array();
    foreach ($points as $point) {
        if (!isset($point['lat'], $point['lon'])) {
            continue;
        }
        $lat = (float)$point['lat'];
        $lon = (float)$point['lon'];
        if ($lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) {
            continue;
        }
        $clean[] = array('lat' => $lat, 'lon' => $lon);
    }
    if (count($clean) < 2) {
        return null;
    }
    return $clean;
}

function wd_clean_filters($filters)
{
    if ($filters === null) {
        return null;
    }
    if (!is_array($filters)) {
        return null;
    }
    $out = array();
    if (isset($filters['dateFrom']) && is_string($filters['dateFrom']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $filters['dateFrom'])) {
        $out['dateFrom'] = $filters['dateFrom'];
    }
    if (isset($filters['dateTo']) && is_string($filters['dateTo']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $filters['dateTo'])) {
        $out['dateTo'] = $filters['dateTo'];
    }
    if (isset($filters['types']) && is_array($filters['types'])) {
        $types = array();
        foreach ($filters['types'] as $type) {
            if (is_string($type) && $type !== '') {
                $types[] = $type;
            }
        }
        $out['types'] = $types;
    }
    foreach (array('dist', 'dur', 'asc', 'desc', 'temp', 'hr', 'segdist') as $key) {
        if (!isset($filters[$key]) || !is_array($filters[$key])) {
            continue;
        }
        $lo = array_key_exists(0, $filters[$key]) ? $filters[$key][0] : null;
        $hi = array_key_exists(1, $filters[$key]) ? $filters[$key][1] : null;
        $out[$key] = array(
            $lo === null ? null : (float)$lo,
            $hi === null ? null : (float)$hi,
        );
    }
    return $out;
}

function wd_create_segment($name, $points, $description, $filters)
{
    $name = trim((string)$name);
    if ($name === '' || strlen($name) > 80) {
        return array('error' => 'name');
    }
    $description = trim((string)$description);
    if (strlen($description) > 500) {
        $description = substr($description, 0, 500);
    }
    $cleanPoints = wd_clean_points($points);
    if ($cleanPoints === null) {
        return array('error' => 'points');
    }
    $store = wd_load_segments_store();
    foreach ($store['segments'] as $row) {
        if (strcasecmp($row['name'], $name) === 0) {
            return array('error' => 'name');
        }
    }
    $now = date('Y-m-d H:i:s');
    $row = array(
        'id' => (int)$store['next_id'],
        'name' => $name,
        'description' => $description,
        'points' => $cleanPoints,
        'filters' => wd_clean_filters($filters),
        'created_at' => $now,
        'updated_at' => $now,
    );
    $store['next_id'] = (int)$store['next_id'] + 1;
    $store['segments'][] = $row;
    wd_save_segments_store($store);
    return $row;
}

function wd_update_segment($id, $fields)
{
    $store = wd_load_segments_store();
    $id = (int)$id;
    foreach ($store['segments'] as &$row) {
        if ((int)$row['id'] !== $id) {
            continue;
        }
        if (array_key_exists('name', $fields)) {
            $name = trim((string)$fields['name']);
            if ($name === '' || strlen($name) > 80) {
                return array('error' => 'name');
            }
            foreach ($store['segments'] as $other) {
                if ((int)$other['id'] !== $id && strcasecmp($other['name'], $name) === 0) {
                    return array('error' => 'name');
                }
            }
            $row['name'] = $name;
        }
        if (array_key_exists('description', $fields)) {
            $description = trim((string)$fields['description']);
            if (strlen($description) > 500) {
                $description = substr($description, 0, 500);
            }
            $row['description'] = $description;
        }
        if (array_key_exists('points', $fields)) {
            $cleanPoints = wd_clean_points($fields['points']);
            if ($cleanPoints === null) {
                return array('error' => 'points');
            }
            $row['points'] = $cleanPoints;
        }
        if (array_key_exists('filters', $fields)) {
            $row['filters'] = wd_clean_filters($fields['filters']);
        }
        $row['updated_at'] = date('Y-m-d H:i:s');
        wd_save_segments_store($store);
        return $row;
    }
    unset($row);
    return null;
}

function wd_delete_segment($id)
{
    $store = wd_load_segments_store();
    $id = (int)$id;
    $next = array();
    $found = false;
    foreach ($store['segments'] as $row) {
        if ((int)$row['id'] === $id) {
            $found = true;
            continue;
        }
        $next[] = $row;
    }
    if (!$found) {
        return false;
    }
    $store['segments'] = $next;
    wd_save_segments_store($store);
    return true;
}
