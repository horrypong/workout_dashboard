<?php

define('WD_EARTH_M', 6371000.0);

function wd_haversine($lat1, $lon1, $lat2, $lon2)
{
    $phi1 = deg2rad($lat1);
    $phi2 = deg2rad($lat2);
    $dphi = deg2rad($lat2 - $lat1);
    $dlmb = deg2rad($lon2 - $lon1);
    $a = sin($dphi / 2) * sin($dphi / 2)
        + cos($phi1) * cos($phi2) * sin($dlmb / 2) * sin($dlmb / 2);
    return 2 * WD_EARTH_M * asin(min(1.0, sqrt($a)));
}

function wd_project($lat, $lon, $lat0)
{
    $x = deg2rad($lon) * WD_EARTH_M * cos(deg2rad($lat0));
    $y = deg2rad($lat) * WD_EARTH_M;
    return array($x, $y);
}

function wd_perp_distance($point, $start, $end)
{
    $px = $point[0];
    $py = $point[1];
    $ax = $start[0];
    $ay = $start[1];
    $bx = $end[0];
    $by = $end[1];
    $dx = $bx - $ax;
    $dy = $by - $ay;
    if ($dx == 0.0 && $dy == 0.0) {
        return hypot($px - $ax, $py - $ay);
    }
    $t = (($px - $ax) * $dx + ($py - $ay) * $dy) / ($dx * $dx + $dy * $dy);
    if ($t < 0.0) {
        $t = 0.0;
    } elseif ($t > 1.0) {
        $t = 1.0;
    }
    return hypot($px - ($ax + $t * $dx), $py - ($ay + $t * $dy));
}

function wd_cell_yx($lat, $lon, $grid_m)
{
    $y = (int)floor($lat * 111320.0 / $grid_m);
    $x = (int)floor($lon * 111320.0 * cos(deg2rad($lat)) / $grid_m);
    return array($y, $x);
}

function wd_pack_cell($y, $x)
{
    return (($y & 0xFFFFFFFF) << 32) | ($x & 0xFFFFFFFF);
}

function wd_unpack_cell($key)
{
    $x = $key & 0xFFFFFFFF;
    $y = ($key >> 32) & 0xFFFFFFFF;
    if ($x >= 0x80000000) {
        $x -= 0x100000000;
    }
    if ($y >= 0x80000000) {
        $y -= 0x100000000;
    }
    return array((int)$y, (int)$x);
}

function wd_cells_covering($lat, $lon, $radius_m, $grid_m)
{
    $yx = wd_cell_yx($lat, $lon, $grid_m);
    $y = $yx[0];
    $x = $yx[1];
    $span = (int)ceil($radius_m / $grid_m) + 1;
    $keys = array();
    for ($dy = -$span; $dy <= $span; $dy++) {
        for ($dx = -$span; $dx <= $span; $dx++) {
            $keys[] = (string)wd_pack_cell($y + $dy, $x + $dx);
        }
    }
    return $keys;
}

function wd_dilate($keys, $radius = 1)
{
    $out = array();
    foreach ($keys as $key) {
        $yx = wd_unpack_cell((int)$key);
        $y = $yx[0];
        $x = $yx[1];
        for ($dy = -$radius; $dy <= $radius; $dy++) {
            for ($dx = -$radius; $dx <= $radius; $dx++) {
                $out[wd_pack_cell($y + $dy, $x + $dx)] = true;
            }
        }
    }
    return array_keys($out);
}

function wd_distance_to_track($lat, $lon, $samples)
{
    $n = count($samples);
    if ($n === 0) {
        return INF;
    }
    if ($n === 1) {
        return wd_haversine($lat, $lon, $samples[0][0], $samples[0][1]);
    }
    $p = wd_project($lat, $lon, $lat);
    $best = INF;
    $prev = $samples[0];
    $a = wd_project($prev[0], $prev[1], $lat);
    for ($i = 1; $i < $n; $i++) {
        $point = $samples[$i];
        $b = wd_project($point[0], $point[1], $lat);
        $dist = wd_perp_distance($p, $a, $b);
        if ($dist < $best) {
            $best = $dist;
        }
        $a = $b;
    }
    return $best;
}

function wd_foot_on_segment($lat, $lon, $lat1, $lon1, $lat2, $lon2)
{
    $p = wd_project($lat, $lon, $lat);
    $a = wd_project($lat1, $lon1, $lat);
    $b = wd_project($lat2, $lon2, $lat);
    $dx = $b[0] - $a[0];
    $dy = $b[1] - $a[1];
    if ($dx == 0.0 && $dy == 0.0) {
        return array(hypot($p[0] - $a[0], $p[1] - $a[1]), 0.0);
    }
    $fraction = (($p[0] - $a[0]) * $dx + ($p[1] - $a[1]) * $dy) / ($dx * $dx + $dy * $dy);
    if ($fraction < 0.0) {
        $fraction = 0.0;
    } elseif ($fraction > 1.0) {
        $fraction = 1.0;
    }
    $dist = hypot($p[0] - ($a[0] + $fraction * $dx), $p[1] - ($a[1] + $fraction * $dy));
    return array($dist, $fraction);
}

function wd_track_passages($lat, $lon, $points, $radius_m)
{
    if (count($points) === 0) {
        return array();
    }
    $visits = array();
    $inside = false;
    $best_gap = INF;
    $best_along = 0.0;

    $enter = function ($gap, $along) use (&$inside, &$best_gap, &$best_along) {
        if (!$inside) {
            $inside = true;
            $best_gap = INF;
        }
        if ($gap < $best_gap) {
            $best_gap = $gap;
            $best_along = $along;
        }
    };
    $leave = function () use (&$inside, &$visits, &$best_along) {
        if ($inside) {
            $visits[] = $best_along;
            $inside = false;
        }
    };

    $first = $points[0];
    $gap = wd_haversine($lat, $lon, $first[0], $first[1]);
    if ($gap <= $radius_m) {
        $enter($gap, $first[2]);
    }
    $n = count($points);
    for ($index = 1; $index < $n; $index++) {
        $prev = $points[$index - 1];
        $next = $points[$index];
        $foot = wd_foot_on_segment($lat, $lon, $prev[0], $prev[1], $next[0], $next[1]);
        if ($foot[0] <= $radius_m) {
            $enter($foot[0], $prev[2] + ($next[2] - $prev[2]) * $foot[1]);
        } else {
            $leave();
        }
    }
    $leave();
    return $visits;
}

function wd_value_at($distance, $values, $along)
{
    $n = count($distance);
    if ($n === 0) {
        return null;
    }
    if ($along <= $distance[0]) {
        return $values[0];
    }
    if ($along >= $distance[$n - 1]) {
        return $values[$n - 1];
    }
    $lo = 0;
    $hi = $n - 1;
    while ($lo < $hi) {
        $mid = (int)(($lo + $hi + 1) / 2);
        if ($distance[$mid] <= $along) {
            $lo = $mid;
        } else {
            $hi = $mid - 1;
        }
    }
    if ($lo >= $n - 1) {
        return $values[$n - 1];
    }
    $span = $distance[$lo + 1] - $distance[$lo];
    $left = $values[$lo];
    $right = $values[$lo + 1];
    if ($span <= 0) {
        return $left !== null ? $left : $right;
    }
    if ($left === null || $right === null) {
        return $left !== null ? $left : $right;
    }
    return $left + ($right - $left) * (($along - $distance[$lo]) / $span);
}

function wd_mean_between($distance, $values, $start, $end)
{
    $chosen = array();
    $n = count($distance);
    for ($i = 0; $i < $n; $i++) {
        $value = $values[$i];
        if ($value !== null && $distance[$i] >= $start - 1e-3 && $distance[$i] <= $end + 1e-3) {
            $chosen[] = $value;
        }
    }
    if (count($chosen) === 0) {
        $left = wd_value_at($distance, $values, $start);
        $right = wd_value_at($distance, $values, $end);
        if ($left !== null) {
            $chosen[] = $left;
        }
        if ($right !== null) {
            $chosen[] = $right;
        }
    }
    if (count($chosen) === 0) {
        return null;
    }
    return array_sum($chosen) / count($chosen);
}

function wd_elevation_gain($elevations)
{
    $ascent = 0.0;
    $descent = 0.0;
    $reference = null;
    foreach ($elevations as $elevation) {
        if ($elevation === null) {
            continue;
        }
        if ($reference === null) {
            $reference = $elevation;
            continue;
        }
        $delta = $elevation - $reference;
        if ($delta >= 3) {
            $ascent += $delta;
            $reference = $elevation;
        } elseif ($delta <= -3) {
            $descent -= $delta;
            $reference = $elevation;
        }
    }
    return array($ascent, $descent);
}

function wd_round_mean($value, $digits)
{
    if ($value === null) {
        return null;
    }
    return round($value, $digits);
}

function wd_fastest_segment($distance, $time_s, $lat, $lon, $elevation, $heart, $temperature, $gates, $radius_m)
{
    if (count($gates) < 2) {
        return null;
    }
    $points = array();
    $dist = array();
    $times = array();
    $ele = array();
    $hr = array();
    $temp = array();
    $last = -1.0;
    $count = min(
        count($distance),
        count($time_s),
        count($lat),
        count($lon),
        count($elevation),
        count($heart),
        count($temperature)
    );
    for ($index = 0; $index < $count; $index++) {
        if ($lat[$index] === null || $lon[$index] === null || $distance[$index] === null) {
            continue;
        }
        $along = (float)$distance[$index];
        if ($along < $last) {
            continue;
        }
        $last = $along;
        $points[] = array((float)$lat[$index], (float)$lon[$index], $along);
        $dist[] = $along;
        $times[] = $time_s[$index] === null ? null : (float)$time_s[$index];
        $ele[] = $elevation[$index] === null ? null : (float)$elevation[$index];
        $hr[] = $heart[$index] === null ? null : (float)$heart[$index];
        $temp[] = $temperature[$index] === null ? null : (float)$temperature[$index];
    }
    if (count($points) < 2) {
        return null;
    }
    $passages = array();
    foreach ($gates as $gate) {
        $passages[] = wd_track_passages($gate[0], $gate[1], $points, $radius_m);
    }
    foreach ($passages as $visits) {
        if (count($visits) === 0) {
            return null;
        }
    }

    $layer = array();
    foreach ($passages[0] as $along) {
        $started = wd_value_at($dist, $times, $along);
        if ($started === null) {
            continue;
        }
        $layer[] = array($along, $started, $along);
    }
    $gateCount = count($passages);
    for ($g = 1; $g < $gateCount; $g++) {
        $nxt = array();
        foreach ($passages[$g] as $along) {
            $arrived = wd_value_at($dist, $times, $along);
            if ($arrived === null) {
                continue;
            }
            $start_time = null;
            $start_along = null;
            foreach ($layer as $prev) {
                if ($prev[0] >= $along) {
                    continue;
                }
                if ($start_time === null || $prev[1] > $start_time) {
                    $start_time = $prev[1];
                    $start_along = $prev[2];
                }
            }
            if ($start_time === null || $start_along === null || $arrived < $start_time) {
                continue;
            }
            $nxt[] = array($along, $start_time, $start_along);
        }
        $layer = $nxt;
        if (count($layer) === 0) {
            return null;
        }
    }

    $best = null;
    foreach ($layer as $item) {
        $along = $item[0];
        $start_time = $item[1];
        $start_along = $item[2];
        $arrived = wd_value_at($dist, $times, $along);
        if ($arrived === null) {
            continue;
        }
        $duration = $arrived - $start_time;
        $length = $along - $start_along;
        if ($duration < 0 || $length < 1) {
            continue;
        }
        if ($best === null || $duration < $best[0]) {
            $best = array($duration, $length, $start_along, $along);
        }
    }
    if ($best === null) {
        return null;
    }
    $duration = $best[0];
    $length = $best[1];
    $start_along = $best[2];
    $end_along = $best[3];
    $elevations = array();
    $start_ele = wd_value_at($dist, $ele, $start_along);
    $end_ele = wd_value_at($dist, $ele, $end_along);
    if ($start_ele !== null) {
        $elevations[] = $start_ele;
    }
    $dn = count($dist);
    for ($i = 0; $i < $dn; $i++) {
        if ($ele[$i] !== null && $dist[$i] > $start_along && $dist[$i] < $end_along) {
            $elevations[] = $ele[$i];
        }
    }
    if ($end_ele !== null) {
        $elevations[] = $end_ele;
    }
    $gain = wd_elevation_gain($elevations);
    $pace = $length < 1 ? null : ($duration / 60.0) / ($length / 1000.0);
    return array(
        'segment_distance_m' => round($length, 1),
        'segment_duration_s' => round($duration, 1),
        'segment_pace_min_km' => $pace === null ? null : round($pace, 3),
        'segment_ascent_m' => round($gain[0], 1),
        'segment_descent_m' => round($gain[1], 1),
        'segment_avg_hr' => wd_round_mean(wd_mean_between($dist, $hr, $start_along, $end_along), 1),
        'segment_avg_temp_c' => wd_round_mean(wd_mean_between($dist, $temp, $start_along, $end_along), 1),
    );
}

function wd_resample_points($points, $count)
{
    $n = count($points);
    if ($n === 0) {
        return array();
    }
    if ($n === 1) {
        $out = array();
        for ($i = 0; $i < $count; $i++) {
            $out[] = $points[0];
        }
        return $out;
    }
    $out = array();
    $last = $n - 1;
    for ($index = 0; $index < $count; $index++) {
        $pos = $count === 1 ? 0 : $index / ($count - 1) * $last;
        $i0 = (int)$pos;
        $i1 = min($i0 + 1, $last);
        $frac = $pos - $i0;
        $out[] = array(
            $points[$i0][0] * (1 - $frac) + $points[$i1][0] * $frac,
            $points[$i0][1] * (1 - $frac) + $points[$i1][1] * $frac,
        );
    }
    return $out;
}

function wd_mean_match_distance($left, $right)
{
    $count = min(count($left), count($right), 180);
    if ($count < 2) {
        return INF;
    }
    $a = wd_resample_points($left, $count);
    $b = wd_resample_points($right, $count);
    $forward = 0.0;
    $backward = 0.0;
    for ($i = 0; $i < $count; $i++) {
        $forward += wd_haversine($a[$i][0], $a[$i][1], $b[$i][0], $b[$i][1]);
        $j = $count - 1 - $i;
        $backward += wd_haversine($a[$i][0], $a[$i][1], $b[$j][0], $b[$j][1]);
    }
    $forward /= $count;
    $backward /= $count;
    return $forward <= $backward ? $forward : -$backward;
}

function wd_reversed_is_better($left, $right)
{
    return wd_mean_match_distance($left, $right) < 0;
}
