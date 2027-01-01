<?php
/**
 * Skillverse Database Connection & Global Backend Utilities
 * Database and session helpers for XAMPP and InfinityFree.
 */

ini_set('display_errors', '0');
set_exception_handler(function (Throwable $error) {
    error_log('Skillverse: ' . get_class($error) . ' in ' . basename($error->getFile()) . ':' . $error->getLine());
    jsonError('Unable to complete this request.', 500);
});
header('X-Content-Type-Options: nosniff');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET' || basename($_SERVER['SCRIPT_NAME'] ?? '') === 'messages.php') {
    if (($_SERVER['HTTP_X_SKILLVERSE_REQUEST'] ?? '') !== '1' ||
        !in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin', ['same-origin', 'none'], true)) {
        jsonError('Please reload Skillverse and try again.', 403);
    }
}

// Start session if not active
if (session_status() === PHP_SESSION_NONE) {
    session_name('SKILLVERSE_SESSION');
    session_start(['cookie_secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
                   'use_only_cookies' => true, 'cookie_httponly' => true, 'cookie_samesite' => 'Lax', 'use_strict_mode' => true]);
}
header('Cache-Control: private, no-store');

// Database Configuration Constants
require_once __DIR__ . '/database.php';

/**
 * Returns a singleton PDO connection instance.
 */
function getDBConnection() {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $passwordsToTry = DB_PASSWORDS;

    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4"
    ];

    foreach ($passwordsToTry as $pass) {
        try {
            $dsn = "mysql:host=" . DB_HOST . ";port=" . DB_PORT . ";dbname=" . DB_NAME . ";charset=utf8mb4";
            $pdo = new PDO($dsn, DB_USER, $pass, $options);

            return $pdo;
        } catch (PDOException $e) {
            // If the database itself doesn't exist (error 1049), report setup needed
            if (!DB_HOSTED && ($e->errorInfo[1] ?? 0) == 1049) {
                jsonError("Run setup.php to initialize the local database.", 500, ['setup_required' => true]);
            }
        }
    }

    jsonError("Could not connect to MySQL. Check the database configuration.", 503);
}

/**
 * Send standard JSON Response
 */
function jsonResponse($data, $statusCode = 200) {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Send standard JSON Error Response
 */
function jsonError($message, $statusCode = 400, $extra = []) {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array_merge([
        'success' => false,
        'error'   => $message
    ], $extra), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Read request payload from JSON body or POST form data
 */
function getRequestData() {
    $contentType = isset($_SERVER["CONTENT_TYPE"]) ? trim($_SERVER["CONTENT_TYPE"]) : '';
    if (strpos($contentType, 'application/json') !== false) {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true);
        return is_array($data) ? $data : [];
    }
    return $_POST;
}

/**
 * Get current logged in user ID from Session
 */
function getCurrentUserId() {
    return isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : null;
}

/**
 * Require user to be logged in
 */
function requireAuth() {
    $userId = getCurrentUserId();
    if (!$userId) {
        jsonError("Authentication required. Please log in.", 401);
    }
    if (isset($_SERVER['HTTP_X_SKILLVERSE_USER']) && (int)$_SERVER['HTTP_X_SKILLVERSE_USER'] !== $userId) {
        jsonError('Your account changed in another tab. Refresh to continue.', 401);
    }
    return $userId;
}

/**
 * Fetch full profile of current user with teach/learn skill tags
 */
function getUserFullProfile($userId, $pdo = null) {
    if (!$pdo) $pdo = getDBConnection();
    
    $stmt = $pdo->prepare("
        SELECT id, full_name, email, university, tagline, bio, avatar, phone, phone_number, messenger_username, instagram_username, facebook_url, rating, hours_taught, hours_learned, exchanges_count, created_at 
        FROM users 
        WHERE id = ?
    ");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    if (!$user) return null;

    // Fetch Teach & Learn Tags
    $tagStmt = $pdo->prepare("SELECT skill_name, tag_type FROM user_skill_tags WHERE user_id = ? ORDER BY id ASC");
    $tagStmt->execute([$userId]);
    $tags = $tagStmt->fetchAll();

    $user['skillsTeach'] = [];
    $user['skillsLearn'] = [];

    foreach ($tags as $t) {
        if ($t['tag_type'] === 'teach') {
            $user['skillsTeach'][] = $t['skill_name'];
        } else {
            $user['skillsLearn'][] = $t['skill_name'];
        }
    }

    // Fetch marketplace skills for this user
    $skillsStmt = $pdo->prepare("SELECT id, title, category, mastery_level AS masteryLevel, description, image FROM skills WHERE user_id = ? ORDER BY id DESC");
    $skillsStmt->execute([$userId]);
    $user['marketplaceSkills'] = $skillsStmt->fetchAll();

    return $user;
}

/**
 * Format relative time (e.g. "2h ago", "1d ago")
 */
function timeElapsedString($datetime) {
    $now = new DateTime();
    $ago = new DateTime($datetime);
    $diff = $now->diff($ago);

    if ($diff->days > 0) {
        return $diff->days . 'd ago';
    }
    if ($diff->h > 0) {
        return $diff->h . 'h ago';
    }
    if ($diff->i > 0) {
        return $diff->i . 'm ago';
    }
    return 'Just now';
}

// Older clients send only a name. Reject ambiguous matches instead of guessing.
function resolveStudent($pdo, $id, $name) {
    if ((int)$id > 0) {
        $query = $pdo->prepare("SELECT id FROM users WHERE id = ?");
        $query->execute([(int)$id]);
    } else {
        $query = $pdo->prepare("SELECT id FROM users WHERE full_name = ? OR email = ? LIMIT 2");
        $query->execute([$name, $name]);
    }
    $matches = $query->fetchAll(PDO::FETCH_COLUMN);
    if (count($matches) !== 1) jsonError('Please select a student from the list.');
    return (int)$matches[0];
}
