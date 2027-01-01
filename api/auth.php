<?php
/**
 * Skillverse Authentication API Endpoint
 * Handles Login, Registration, Session Verification, and Logout
 */

require_once __DIR__ . '/../config/db.php';

$method = $_SERVER['REQUEST_METHOD'];
$action = isset($_GET['action']) ? trim($_GET['action']) : '';

if ($method === 'GET') {
    // Check current session state
    $userId = getCurrentUserId();
    if (!$userId) {
        // If not logged in, return default initial check
        jsonResponse([
            'isLoggedIn' => false,
            'user'       => null
        ]);
    }

    $user = getUserFullProfile($userId);
    if (!$user) {
        unset($_SESSION['user_id']);
        jsonResponse([
            'isLoggedIn' => false,
            'user'       => null
        ]);
    }

    jsonResponse([
        'isLoggedIn' => true,
        'user'       => $user
    ]);
}

if ($method === 'POST') {
    $data = getRequestData();
    if ($action !== 'logout') $pdo = getDBConnection();

    // 1. LOG IN
    if ($action === 'login' || (!empty($data['email']) && empty($data['action']) && $action !== 'signup' && $action !== 'demo_login' && $action !== 'logout')) {
        $email = isset($data['email']) ? trim($data['email']) : '';
        $password = isset($data['password']) ? (string)$data['password'] : '';

        if (empty($email) || empty($password)) {
            jsonError('Please provide both email and password.');
        }

        $stmt = $pdo->prepare("SELECT * FROM users WHERE email = ?");
        $stmt->execute([$email]);
        $userRow = $stmt->fetch();

        if (!$userRow) {
            jsonError('Invalid email or password. Please try again.');
        }

        // Verify password
        if (!password_verify($password, $userRow['password_hash'])) {
            jsonError('Invalid email or password. Please try again.');
        }

        // Establish PHP session
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userRow['id'];
        $userProfile = getUserFullProfile($userRow['id'], $pdo);

        jsonResponse([
            'success' => true,
            'message' => 'Logged in successfully.',
            'user'    => $userProfile
        ]);
    }

    // 2. SIGN UP / REGISTRATION
    if ($action === 'signup' || (isset($data['action']) && $data['action'] === 'signup')) {
        $fullName = isset($data['full_name']) ? trim($data['full_name']) : (isset($data['name']) ? trim($data['name']) : '');
        $email = isset($data['email']) ? trim($data['email']) : '';
        $password = isset($data['password']) ? (string)$data['password'] : '';
        $university = isset($data['university']) ? trim($data['university']) : 'University Student';

        if (empty($fullName) || empty($email) || empty($password)) {
            jsonError('Full name, campus email, and password are required.');
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 150 || mb_strlen($fullName) > 100 || mb_strlen($university) > 150) {
            jsonError('Check your email, name and university.');
        }
        if (mb_strlen($password) < 8 || strlen($password) > 72) {
            jsonError('Use at least 8 characters and at most 72 bytes for your password.');
        }
        // Check if email already exists
        $checkStmt = $pdo->prepare("SELECT id FROM users WHERE email = ?");
        $checkStmt->execute([$email]);
        if ($checkStmt->fetch()) {
            jsonError('An account with this email address already exists. Please log in.');
        }

        $passwordHash = password_hash($password, PASSWORD_BCRYPT);
        $avatar = null; // Show initials until the student uploads a photo.

        $pdo->beginTransaction();
        $insertStmt = $pdo->prepare("
            INSERT INTO users (full_name, email, password_hash, university, tagline, bio, avatar, rating, hours_taught, hours_learned, exchanges_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, 5.0, 0, 0, 0)
        ");
        $tagline = $university . " • Student";
        $bio = "Hello! I just joined Skillverse to learn new skills and share what I know.";
        $insertStmt->execute([$fullName, $email, $passwordHash, $university, $tagline, $bio, $avatar]);
        $newUserId = (int)$pdo->lastInsertId();

        // Create welcome notification
        $notifStmt = $pdo->prepare("INSERT INTO notifications (user_id, title, message, icon, is_read) VALUES (?, ?, ?, '', 0)");
        $notifStmt->execute([$newUserId, 'Welcome to Skillverse!', 'Your student profile is active. Browse skills or share what you can teach to start exchanging knowledge.']);

        $pdo->commit();
        // Set session
        session_regenerate_id(true);
        $_SESSION['user_id'] = $newUserId;
        $userProfile = getUserFullProfile($newUserId, $pdo);

        jsonResponse([
            'success' => true,
            'message' => 'Account created successfully! Welcome to Skillverse.',
            'user'    => $userProfile
        ], 201);
    }

    // 3. LOG OUT
    if ($action === 'logout') {
        $_SESSION = [];
        if (ini_get("session.use_cookies")) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000,
                $params["path"], $params["domain"],
                $params["secure"], $params["httponly"]
            );
        }
        session_destroy();

        jsonResponse([
            'success' => true,
            'message' => 'Logged out successfully.'
        ]);
    }
}

jsonError('Invalid action or request method.', 405);
