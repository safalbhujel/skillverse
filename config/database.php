<?php
$hostingFile = __DIR__ . '/hosting.php';
define('DB_HOSTED', is_file($hostingFile));
if (DB_HOSTED) {
    $settings = require $hostingFile;
    $host = trim($settings['host'] ?? '');
    $name = trim($settings['database'] ?? '');
    $password = $settings['password'] ?? '';
    // InfinityFree names databases <account>_<suffix>, e.g. if0_12345678_my_app.
    if (!preg_match('/^[a-z0-9.-]+$/iD', $host) ||
        !preg_match('/^([a-z0-9]+_[0-9]+)_[a-z0-9_]+$/iD', $name, $account) ||
        $password === '') {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        exit('{"success":false,"error":"Check the three database settings in config/hosting.php."}');
    }
    define('DB_HOST', $host);
    define('DB_NAME', $name);
    define('DB_USER', $account[1]);
    define('DB_PASSWORDS', [$password]);
    define('DB_PORT', 3306);
    return;
}

define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'skillverse_db');
define('DB_USER', getenv('SKILLVERSE_DB_USER') ?: 'root');
// XAMPP stores its configured port in the [client] section, next to PHP.
$ini = dirname(php_ini_loaded_file() ?: __FILE__, 2) . '/mysql/bin/my.ini';
$port = getenv('SKILLVERSE_DB_PORT');
if (!$port && is_file($ini)) {
    preg_match('/^\s*port\s*=\s*(\d+)/mi', file_get_contents($ini), $matches);
    $port = $matches[1] ?? null;
}
define('DB_PORT', (int)($port ?: 3306));
define('DB_PASSWORDS', getenv('SKILLVERSE_DB_PASSWORD') === false ? ['', 'root'] : [getenv('SKILLVERSE_DB_PASSWORD')]);
