<?php
// PHP's development server does not process Apache .htaccess files.
if (PHP_SAPI !== 'cli-server') { http_response_code(404); exit; }
header('X-Frame-Options: DENY');
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (stripos($path, '/uploads/avatars/') === 0) {
    $_GET['file'] = basename($path);
    require __DIR__ . '/api/avatar.php';
    exit;
}
if (preg_match('~^/(?:index\.(?:html|php)|app\.js|styles\.css|setup\.php|api/[a-z_]+\.php|(?:assets|uploads)/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_.-]+\.(?:jpg|jpeg|gif|png|webp|woff2|svg))?$~D', $path)) {
    return false;
}
http_response_code(404);
