<?php

function wd_unpack_u32($bin, $offset)
{
    $parts = unpack('V', substr($bin, $offset, 4));
    return $parts[1];
}

function wd_unpack_samples($blob)
{
    if ($blob === '' || $blob === false || strlen($blob) < 4) {
        return array();
    }
    $count = wd_unpack_u32($blob, 0);
    $need = 4 + $count * 8;
    if (strlen($blob) < $need) {
        return array();
    }
    $samples = array();
    $offset = 4;
    for ($i = 0; $i < $count; $i++) {
        $pair = unpack('flat/flon', substr($blob, $offset, 8));
        $samples[] = array($pair['lat'], $pair['lon']);
        $offset += 8;
    }
    return $samples;
}

function wd_unpack_cells($blob)
{
    if ($blob === '' || $blob === false || strlen($blob) < 4) {
        return array();
    }
    $count = wd_unpack_u32($blob, 0);
    $need = 4 + $count * 8;
    if (strlen($blob) < $need) {
        return array();
    }
    $keys = array();
    $offset = 4;
    for ($i = 0; $i < $count; $i++) {
        // Little-endian uint64 as two uint32
        $lo = unpack('V', substr($blob, $offset, 4));
        $hi = unpack('V', substr($blob, $offset + 4, 4));
        $keys[] = ($hi[1] << 32) | $lo[1];
        $offset += 8;
    }
    return $keys;
}

function wd_unpack_series($blob)
{
    if ($blob === '' || $blob === false || strlen($blob) < 6) {
        return null;
    }
    $count = wd_unpack_u32($blob, 0);
    $widthParts = unpack('v', substr($blob, 4, 2));
    $width = $widthParts[1];
    $need = 6 + $count * $width * 4;
    if (strlen($blob) < $need) {
        return null;
    }
    $columns = array();
    $offset = 6;
    for ($c = 0; $c < $width; $c++) {
        $column = array();
        for ($i = 0; $i < $count; $i++) {
            $val = unpack('f', substr($blob, $offset, 4));
            $number = $val[1];
            if (is_nan($number)) {
                $column[] = null;
            } else {
                $column[] = $number;
            }
            $offset += 4;
        }
        $columns[] = $column;
    }
    return $columns;
}

function wd_round_series_for_api($columns)
{
    if ($columns === null || count($columns) < 8) {
        return null;
    }
    $out = array(
        'dist_m' => array(),
        'time_s' => array(),
        'lat' => array(),
        'lon' => array(),
        'ele' => array(),
        'hr' => array(),
        'speed_mps' => array(),
        'temp' => array(),
    );
    $names = array_keys($out);
    $count = count($columns[0]);
    for ($i = 0; $i < $count; $i++) {
        for ($c = 0; $c < 8; $c++) {
            $value = $columns[$c][$i];
            if ($value === null) {
                $out[$names[$c]][] = null;
                continue;
            }
            if ($c === 2 || $c === 3) {
                $out[$names[$c]][] = round($value, 6);
            } elseif ($c === 5 || $c === 7 || $c === 4) {
                $out[$names[$c]][] = round($value, 1);
            } elseif ($c === 6) {
                $out[$names[$c]][] = round($value, 3);
            } elseif ($c === 1) {
                $out[$names[$c]][] = round($value, 1);
            } else {
                $out[$names[$c]][] = round($value, 1);
            }
        }
    }
    return $out;
}
