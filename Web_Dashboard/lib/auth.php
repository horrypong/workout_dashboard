<?php

define('WD_COOKIE_NAME', 'wd_auth');
define('WD_COOKIE_DAYS', 365);
define('WD_LOGIN_MAX_FAILS', 6);
define('WD_LOGIN_LOCK_SECONDS', 300);

function wd_secret_path()
{
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'secret.bin';
}

function wd_ensure_secret()
{
    $path = wd_secret_path();
    if (is_file($path) && filesize($path) >= 32) {
        return;
    }
    if (!is_dir(WD_STORAGE)) {
        mkdir(WD_STORAGE, 0755, true);
    }
    $bytes = null;
    if (function_exists('random_bytes')) {
        $bytes = random_bytes(32);
    } else {
        $bytes = openssl_random_pseudo_bytes(32);
    }
    file_put_contents($path, $bytes);
}

function wd_secret()
{
    wd_ensure_secret();
    return file_get_contents(wd_secret_path());
}

function wd_b64url_encode($raw)
{
    return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
}

function wd_b64url_decode($text)
{
    $remainder = strlen($text) % 4;
    if ($remainder) {
        $text .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($text, '-_', '+/'));
}

function wd_sign($payload)
{
    return wd_b64url_encode(hash_hmac('sha256', $payload, wd_secret(), true));
}

function wd_issue_cookie($keyRow)
{
    $issued = time();
    $exp = $issued + (WD_COOKIE_DAYS * 86400);
    $updated = isset($keyRow['updated_at']) ? $keyRow['updated_at'] : '';
    $payload = $keyRow['id'] . '|' . $issued . '|' . $exp . '|' . $updated;
    $token = wd_b64url_encode($payload) . '.' . wd_sign($payload);
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    // PHP 7.0 setcookie: name, value, expire, path, domain, secure, httponly
    setcookie(WD_COOKIE_NAME, $token, $exp, '/', '', $secure, true);
}

function wd_clear_cookie()
{
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    setcookie(WD_COOKIE_NAME, '', time() - 3600, '/', '', $secure, true);
}

function wd_parse_cookie()
{
    if (empty($_COOKIE[WD_COOKIE_NAME])) {
        return null;
    }
    $parts = explode('.', $_COOKIE[WD_COOKIE_NAME], 2);
    if (count($parts) !== 2) {
        return null;
    }
    $payload = wd_b64url_decode($parts[0]);
    if ($payload === false || $payload === '') {
        return null;
    }
    if (!hash_equals(wd_sign($payload), $parts[1])) {
        return null;
    }
    $bits = explode('|', $payload);
    if (count($bits) !== 4) {
        return null;
    }
    $exp = (int)$bits[2];
    if ($exp < time()) {
        return null;
    }
    return array(
        'id' => $bits[0],
        'issued' => (int)$bits[1],
        'exp' => $exp,
        'updated_at' => $bits[3],
    );
}

function wd_role_rank($role)
{
    if ($role === 'admin') {
        return 3;
    }
    if ($role === 'write') {
        return 2;
    }
    if ($role === 'readonly') {
        return 1;
    }
    return 0;
}

function wd_current_user()
{
    static $user = false;
    if ($user !== false) {
        return $user;
    }
    $token = wd_parse_cookie();
    if ($token === null) {
        $user = null;
        return null;
    }
    $key = wd_find_key($token['id']);
    if ($key === null) {
        $user = null;
        return null;
    }
    $updated = isset($key['updated_at']) ? $key['updated_at'] : '';
    if ($updated !== $token['updated_at']) {
        $user = null;
        return null;
    }
    $user = array(
        'id' => $key['id'],
        'label' => isset($key['label']) ? $key['label'] : '',
        'role' => $key['role'],
    );
    return $user;
}

function wd_guest_user()
{
    return array(
        'id' => 'public',
        'label' => 'Public',
        'role' => 'readonly',
    );
}

function wd_require_auth($minRole = 'readonly')
{
    $user = wd_current_user();
    if ($user === null && $minRole === 'readonly' && wd_public_read_enabled()) {
        return wd_guest_user();
    }
    if ($user === null) {
        wd_respond_json(array('detail' => 'Authentication required'), 401);
    }
    if (wd_role_rank($user['role']) < wd_role_rank($minRole)) {
        wd_respond_json(array('detail' => 'Insufficient permission'), 403);
    }
    return $user;
}

function wd_client_ip()
{
    if (!empty($_SERVER['REMOTE_ADDR'])) {
        return (string)$_SERVER['REMOTE_ADDR'];
    }
    return 'unknown';
}

function wd_login_attempts_path()
{
    return WD_STORAGE . DIRECTORY_SEPARATOR . 'login_attempts.json';
}

function wd_format_retry_wait($seconds)
{
    $seconds = max(1, (int)$seconds);
    $mins = (int)ceil($seconds / 60);
    if ($mins <= 1) {
        return '1 minute';
    }
    return $mins . ' minutes';
}

function wd_login_lock_message($retryAfter)
{
    return 'Too many failed sign-in attempts. Try again in ' . wd_format_retry_wait($retryAfter) . '.';
}

function wd_load_login_attempts()
{
    $data = wd_json_read(wd_login_attempts_path(), array());
    if (!is_array($data)) {
        $data = array();
    }
    if (!isset($data['entries']) || !is_array($data['entries'])) {
        $data['entries'] = array();
    }
    return $data;
}

function wd_save_login_attempts($data)
{
    $now = time();
    foreach ($data['entries'] as $key => $row) {
        if (!is_array($row)) {
            unset($data['entries'][$key]);
            continue;
        }
        $lockedUntil = isset($row['locked_until']) ? (int)$row['locked_until'] : 0;
        $lastFail = isset($row['last_fail']) ? (int)$row['last_fail'] : 0;
        if ($lockedUntil <= $now && ($lastFail + (WD_LOGIN_LOCK_SECONDS * 2)) < $now) {
            unset($data['entries'][$key]);
        }
    }
    if (!is_dir(WD_STORAGE)) {
        mkdir(WD_STORAGE, 0755, true);
    }
    return wd_json_write(wd_login_attempts_path(), $data);
}

/**
 * @return array|null {locked:true, retry_after:int, detail:string} when blocked
 */
function wd_login_lock_status()
{
    $ip = wd_client_ip();
    $data = wd_load_login_attempts();
    if (!isset($data['entries'][$ip]) || !is_array($data['entries'][$ip])) {
        return null;
    }
    $row = $data['entries'][$ip];
    $lockedUntil = isset($row['locked_until']) ? (int)$row['locked_until'] : 0;
    $now = time();
    if ($lockedUntil <= $now) {
        return null;
    }
    $retryAfter = $lockedUntil - $now;
    return array(
        'locked' => true,
        'retry_after' => $retryAfter,
        'detail' => wd_login_lock_message($retryAfter),
    );
}

/**
 * @return array|null lock status when this failure triggered or extended a lock
 */
function wd_login_record_failure()
{
    $ip = wd_client_ip();
    $data = wd_load_login_attempts();
    $now = time();
    $row = isset($data['entries'][$ip]) && is_array($data['entries'][$ip])
        ? $data['entries'][$ip]
        : array('fails' => 0, 'locked_until' => 0, 'last_fail' => 0);

    $lockedUntil = isset($row['locked_until']) ? (int)$row['locked_until'] : 0;
    if ($lockedUntil > $now) {
        // Already locked: keep lock, do not extend on each hit.
        $retryAfter = $lockedUntil - $now;
        return array(
            'locked' => true,
            'retry_after' => $retryAfter,
            'detail' => wd_login_lock_message($retryAfter),
        );
    }

    $fails = isset($row['fails']) ? (int)$row['fails'] : 0;
    $lastFail = isset($row['last_fail']) ? (int)$row['last_fail'] : 0;
    // Stale failures outside the lock window do not accumulate.
    if ($lastFail > 0 && ($lastFail + WD_LOGIN_LOCK_SECONDS) < $now) {
        $fails = 0;
    }

    $fails += 1;
    $row['fails'] = $fails;
    $row['last_fail'] = $now;
    $row['locked_until'] = 0;
    if ($fails >= WD_LOGIN_MAX_FAILS) {
        $row['locked_until'] = $now + WD_LOGIN_LOCK_SECONDS;
        $row['fails'] = 0;
    }
    $data['entries'][$ip] = $row;
    wd_save_login_attempts($data);

    if (!empty($row['locked_until']) && $row['locked_until'] > $now) {
        $retryAfter = $row['locked_until'] - $now;
        return array(
            'locked' => true,
            'retry_after' => $retryAfter,
            'detail' => wd_login_lock_message($retryAfter),
        );
    }
    return null;
}

function wd_login_clear_failures()
{
    $ip = wd_client_ip();
    $data = wd_load_login_attempts();
    if (isset($data['entries'][$ip])) {
        unset($data['entries'][$ip]);
        wd_save_login_attempts($data);
    }
}

/**
 * Attempt login with lockout protection.
 * @return array {ok:true, user:...} | {ok:false, error:'locked'|'invalid', detail:..., retry_after?:int}
 */
function wd_try_login($plain)
{
    $lock = wd_login_lock_status();
    if ($lock !== null) {
        return array(
            'ok' => false,
            'error' => 'locked',
            'detail' => $lock['detail'],
            'retry_after' => $lock['retry_after'],
        );
    }

    $plain = trim((string)$plain);
    if ($plain === '') {
        $lock = wd_login_record_failure();
        if ($lock !== null) {
            return array(
                'ok' => false,
                'error' => 'locked',
                'detail' => $lock['detail'],
                'retry_after' => $lock['retry_after'],
            );
        }
        return array('ok' => false, 'error' => 'invalid', 'detail' => 'That key is not valid.');
    }

    foreach (wd_load_keys() as $key) {
        if (!isset($key['hash'])) {
            continue;
        }
        if (password_verify($plain, $key['hash'])) {
            wd_issue_cookie($key);
            wd_login_clear_failures();
            return array(
                'ok' => true,
                'user' => array(
                    'id' => $key['id'],
                    'label' => isset($key['label']) ? $key['label'] : '',
                    'role' => $key['role'],
                ),
            );
        }
    }

    $lock = wd_login_record_failure();
    if ($lock !== null) {
        return array(
            'ok' => false,
            'error' => 'locked',
            'detail' => $lock['detail'],
            'retry_after' => $lock['retry_after'],
        );
    }
    return array('ok' => false, 'error' => 'invalid', 'detail' => 'That key is not valid.');
}

function wd_login_with_key($plain)
{
    $result = wd_try_login($plain);
    if (!empty($result['ok'])) {
        return $result['user'];
    }
    return null;
}
