<?php
// Dev router for `php -S localhost:8766 router.php` (from public/).
$uri = urldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
if (strpos($uri, '/api') === 0) {
    require __DIR__ . '/api/index.php';
    return true;
}
$file = __DIR__ . $uri;
if ($uri !== '/' && is_file($file)) {
    return false;
}
require __DIR__ . '/index.php';
return true;
