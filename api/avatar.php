<?php
require_once __DIR__ . '/../config/db.php';
requireAuth();
$file = $_GET['file'] ?? '';
if (!preg_match('/^user_[0-9]+_[a-f0-9]+\.(jpg|png|gif|webp)$/D', $file, $match)) {
    jsonError('Avatar not found.', 404);
}
$path = __DIR__ . '/../uploads/avatars/' . $file;
if (!is_file($path)) jsonError('Avatar not found.', 404);
session_write_close();
header('Content-Type: image/' . ($match[1] === 'jpg' ? 'jpeg' : $match[1]));
readfile($path);
