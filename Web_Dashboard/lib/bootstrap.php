<?php
/**
 * Shared bootstrap for the Web_Dashboard PHP app (PHP 7.0+).
 *
 * Supports:
 * - Nested layout: Web_Dashboard/{public,lib,storage} with docroot=public
 * - Flat layout:   {index.php,api,assets,lib,storage} under /run/ (people.ust.hk)
 */

if (!defined('WD_LIB')) {
    define('WD_LIB', dirname(__FILE__));
}
if (!defined('WD_ROOT')) {
    // lib/ lives directly under the app root in both layouts.
    define('WD_ROOT', dirname(WD_LIB));
}
if (!defined('WD_STORAGE')) {
    define('WD_STORAGE', WD_ROOT . DIRECTORY_SEPARATOR . 'storage');
}

require_once WD_LIB . '/config.php';
require_once WD_LIB . '/json_util.php';
require_once WD_LIB . '/codec.php';
require_once WD_LIB . '/geo.php';
require_once WD_LIB . '/pack.php';
require_once WD_LIB . '/auth.php';
require_once WD_LIB . '/settings.php';
require_once WD_LIB . '/segments.php';
require_once WD_LIB . '/activity_labels.php';
require_once WD_LIB . '/keys.php';
