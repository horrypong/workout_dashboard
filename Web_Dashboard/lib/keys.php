<?php

function wd_keys_path()
{
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'keys.json';
}

function wd_load_keys()
{
    $data = wd_json_read(wd_keys_path(), null);
    if (!is_array($data) || !isset($data['keys']) || !is_array($data['keys'])) {
        return array();
    }
    return $data['keys'];
}

function wd_save_keys($keys)
{
    return wd_json_write(wd_keys_path(), array('keys' => array_values($keys)));
}

function wd_find_key($id)
{
    foreach (wd_load_keys() as $key) {
        if (isset($key['id']) && $key['id'] === $id) {
            return $key;
        }
    }
    return null;
}

function wd_new_key_id()
{
    if (function_exists('random_bytes')) {
        return bin2hex(random_bytes(8));
    }
    return bin2hex(openssl_random_pseudo_bytes(8));
}

function wd_generate_plain_key()
{
    if (function_exists('random_bytes')) {
        return rtrim(strtr(base64_encode(random_bytes(24)), '+/', 'AB'), '=');
    }
    return rtrim(strtr(base64_encode(openssl_random_pseudo_bytes(24)), '+/', 'AB'), '=');
}

function wd_now_iso()
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

/**
 * Ensure at least one admin key exists. Returns bootstrap plain key once, or null.
 */
function wd_bootstrap_keys_if_needed()
{
    $path = wd_keys_path();
    if (is_file($path)) {
        $keys = wd_load_keys();
        if (count($keys) > 0) {
            return null;
        }
    }
    if (!is_dir(WD_STORAGE)) {
        mkdir(WD_STORAGE, 0755, true);
    }
    wd_ensure_secret();
    $plain = wd_generate_plain_key();
    $row = array(
        'id' => wd_new_key_id(),
        'label' => 'Bootstrap admin',
        'role' => 'admin',
        'hash' => password_hash($plain, PASSWORD_DEFAULT),
        'created_at' => wd_now_iso(),
        'updated_at' => wd_now_iso(),
    );
    wd_save_keys(array($row));
    $note = WD_STORAGE . DIRECTORY_SEPARATOR . 'BOOTSTRAP_KEY.txt';
    file_put_contents(
        $note,
        "Bootstrap admin access key (shown once). Delete this file after saving the key.\r\n\r\n"
        . $plain . "\r\n"
    );
    return $plain;
}

function wd_create_key($label, $role, $plain = null)
{
    $role = strtolower(trim((string)$role));
    if (!in_array($role, array('readonly', 'write', 'admin'), true)) {
        return array('error' => 'Invalid role');
    }
    $label = trim((string)$label);
    if ($label === '') {
        $label = 'Key';
    }
    if (strlen($label) > 80) {
        $label = substr($label, 0, 80);
    }
    if ($plain === null || $plain === '') {
        $plain = wd_generate_plain_key();
    }
    $row = array(
        'id' => wd_new_key_id(),
        'label' => $label,
        'role' => $role,
        'hash' => password_hash($plain, PASSWORD_DEFAULT),
        'created_at' => wd_now_iso(),
        'updated_at' => wd_now_iso(),
    );
    $keys = wd_load_keys();
    $keys[] = $row;
    wd_save_keys($keys);
    $safe = $row;
    unset($safe['hash']);
    $safe['plain'] = $plain;
    return $safe;
}

function wd_update_key($id, $fields)
{
    $keys = wd_load_keys();
    $found = false;
    foreach ($keys as &$key) {
        if ($key['id'] !== $id) {
            continue;
        }
        $found = true;
        if (isset($fields['label'])) {
            $label = trim((string)$fields['label']);
            if ($label !== '') {
                $key['label'] = substr($label, 0, 80);
            }
        }
        if (isset($fields['role'])) {
            $role = strtolower(trim((string)$fields['role']));
            if (in_array($role, array('readonly', 'write', 'admin'), true)) {
                $wasAdmin = isset($key['role']) && $key['role'] === 'admin';
                if ($wasAdmin && $role !== 'admin') {
                    $adminLeft = 0;
                    foreach ($keys as $other) {
                        if ($other['id'] === $id) {
                            continue;
                        }
                        if (isset($other['role']) && $other['role'] === 'admin') {
                            $adminLeft++;
                        }
                    }
                    if ($adminLeft < 1) {
                        return array('error' => 'last_admin');
                    }
                }
                $key['role'] = $role;
            }
        }
        $plain = null;
        if (!empty($fields['rotate'])) {
            $plain = wd_generate_plain_key();
            $key['hash'] = password_hash($plain, PASSWORD_DEFAULT);
        }
        $key['updated_at'] = wd_now_iso();
        $out = $key;
        unset($out['hash']);
        if ($plain !== null) {
            $out['plain'] = $plain;
        }
        wd_save_keys($keys);
        return $out;
    }
    unset($key);
    if (!$found) {
        return null;
    }
    return null;
}

function wd_delete_key($id)
{
    $keys = wd_load_keys();
    $next = array();
    $removed = false;
    $adminLeft = 0;
    foreach ($keys as $key) {
        if ($key['id'] === $id) {
            $removed = true;
            continue;
        }
        $next[] = $key;
        if (isset($key['role']) && $key['role'] === 'admin') {
            $adminLeft++;
        }
    }
    if (!$removed) {
        return array('error' => 'not_found');
    }
    // Prevent deleting the last admin.
    $deletingAdmin = false;
    foreach ($keys as $key) {
        if ($key['id'] === $id && $key['role'] === 'admin') {
            $deletingAdmin = true;
        }
    }
    if ($deletingAdmin && $adminLeft < 1) {
        return array('error' => 'last_admin');
    }
    wd_save_keys($next);
    return array('deleted' => true);
}

function wd_public_keys()
{
    $out = array();
    foreach (wd_load_keys() as $key) {
        $out[] = array(
            'id' => $key['id'],
            'label' => isset($key['label']) ? $key['label'] : '',
            'role' => $key['role'],
            'created_at' => isset($key['created_at']) ? $key['created_at'] : null,
            'updated_at' => isset($key['updated_at']) ? $key['updated_at'] : null,
        );
    }
    return $out;
}
