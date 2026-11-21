<?php
/**
 * App URL base path (no trailing slash).
 * Example: '' at domain root, '/run' for https://host/run/
 *
 * Optional override: create lib/config.local.php with:
 *   <?php define('WD_BASE_PATH', '/run');
 */

function wd_detect_base_path()
{
    if (defined('WD_BASE_PATH')) {
        return WD_BASE_PATH;
    }
    $local = dirname(__FILE__) . DIRECTORY_SEPARATOR . 'config.local.php';
    if (is_file($local)) {
        require_once $local;
        if (defined('WD_BASE_PATH')) {
            return WD_BASE_PATH;
        }
    }

    $script = '';
    if (!empty($_SERVER['SCRIPT_NAME'])) {
        $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME']);
    } elseif (!empty($_SERVER['PHP_SELF'])) {
        $script = str_replace('\\', '/', $_SERVER['PHP_SELF']);
    }

    if ($script !== '') {
        if (preg_match('#^(.*)/api/index\\.php$#', $script, $match)) {
            $base = $match[1];
            return ($base === '' || $base === '/') ? '' : rtrim($base, '/');
        }
        if (preg_match('#^(.*)/index\\.php$#', $script, $match)) {
            $base = $match[1];
            return ($base === '' || $base === '/') ? '' : rtrim($base, '/');
        }
        if (preg_match('#^(.*)/help\\.php$#', $script, $match)) {
            $base = $match[1];
            return ($base === '' || $base === '/') ? '' : rtrim($base, '/');
        }
        // DirectoryIndex may expose /run/ without index.php
        if (substr($script, -1) === '/') {
            return rtrim($script, '/');
        }
    }

    // Fallback from request URI when rewrite sent /run/api/...
    if (!empty($_SERVER['REQUEST_URI'])) {
        $uriPath = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
        if (is_string($uriPath) && preg_match('#^(.*?)/api(?:/|$)#', $uriPath, $match)) {
            $base = $match[1];
            return ($base === '' || $base === '/') ? '' : rtrim($base, '/');
        }
    }

    return '';
}

if (!defined('WD_BASE_PATH')) {
    define('WD_BASE_PATH', wd_detect_base_path());
}

function wd_url($path)
{
    $path = (string)$path;
    if ($path === '') {
        return WD_BASE_PATH === '' ? '/' : WD_BASE_PATH . '/';
    }
    if ($path[0] !== '/') {
        $path = '/' . $path;
    }
    return WD_BASE_PATH . $path;
}
