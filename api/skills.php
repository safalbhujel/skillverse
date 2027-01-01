<?php
/**
 * Skillverse Skills Marketplace & Student Directory API
 * Handles Dynamically Fetching Real Skills, Real Users, Avatars, and Tags directly from MySQL
 */

require_once __DIR__ . '/../config/db.php';

$public = $_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['public'] ?? '') === '1';
$userId = $public ? null : requireAuth();
$pdo = getDBConnection();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $category = isset($_GET['category']) ? trim($_GET['category']) : 'All';
    $search = isset($_GET['q']) ? trim($_GET['q']) : '';

    $fields = 's.title, s.category, s.mastery_level AS masteryLevel, s.description, s.image';
    if (!$public) $fields .= ', s.id, s.user_id, u.full_name AS instructor, u.avatar';
    $sql = "SELECT $fields FROM skills s";
    if (!$public) $sql .= ' JOIN users u ON s.user_id = u.id';
    $sql .= ' WHERE 1=1';
    $args = [];
    if (strcasecmp($category, 'All') !== 0) {
        $sql .= ' AND s.category = ?';
        $args[] = $category;
    }
    if ($search !== '') {
        $extra = $public ? '' : ', u.full_name, u.university';
        $sql .= " AND LOCATE(?, CONCAT_WS(' ', s.title, s.category, s.description$extra)) > 0";
        $args[] = $search;
    }
    $stmt = $pdo->prepare($sql . ' ORDER BY s.id DESC');
    $stmt->execute($args);
    $filtered = $stmt->fetchAll();

    jsonResponse([
        'success' => true,
        'count'   => count($filtered),
        'skills'  => $filtered
    ]);
}

if ($method === 'POST') {
    $data = getRequestData();
    $action = isset($_GET['action']) ? trim($_GET['action']) : (isset($data['action']) ? trim($data['action']) : '');

    if ($action !== 'delete') {
        if (mb_strlen(trim($data['title'] ?? '')) > 98 || empty(trim($data['description'] ?? ''))) {
            jsonError('Use a title of up to 98 characters and add a description.');
        }
        if (!in_array($data['category'] ?? 'Development', ['Development','Design','Photography','Business','Language','Music & Audio','Other'], true)
            || !in_array($data['masteryLevel'] ?? $data['mastery_level'] ?? 'Intermediate', ['Beginner','Intermediate','Advanced','Expert'], true)) {
            jsonError('Choose a valid category and mastery level.');
        }
    }
    // 1. UPDATE EXISTING SKILL
    if ($action === 'update') {
        $skillId = isset($data['id']) ? (int)$data['id'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);
        $title = isset($data['title']) ? trim($data['title']) : '';
        $category = isset($data['category']) ? trim($data['category']) : 'Development';
        $mastery = isset($data['masteryLevel']) ? trim($data['masteryLevel']) : (isset($data['mastery_level']) ? trim($data['mastery_level']) : 'Intermediate');
        $description = isset($data['description']) ? trim($data['description']) : '';

        if (!$skillId) {
            jsonError('Skill ID is required for editing.');
        }

        if (empty($title)) {
            jsonError('Skill title is required.');
        }

        // Verify ownership
        $checkStmt = $pdo->prepare("SELECT title FROM skills WHERE id = ? AND user_id = ?");
        $checkStmt->execute([$skillId, $userId]);
        $oldRow = $checkStmt->fetch();

        if (!$oldRow) {
            jsonError('Skill listing not found or permission denied.', 403);
        }

        $oldTitle = $oldRow['title'];

        $upStmt = $pdo->prepare("
            UPDATE skills 
            SET title = ?, category = ?, mastery_level = ?, description = ?
            WHERE id = ? AND user_id = ?
        ");
        $upStmt->execute([$title, $category, $mastery, $description, $skillId, $userId]);

        // Sync old tag in user_skill_tags if changed
        $oldTag = $oldTitle . ' ✓';
        $newTag = $title . ' ✓';
        $pdo->prepare("UPDATE user_skill_tags SET skill_name = ? WHERE user_id = ? AND tag_type = 'teach' AND (skill_name = ? OR skill_name = ?)")
            ->execute([$newTag, $userId, $oldTag, $oldTitle]);

        $updatedProfile = getUserFullProfile($userId, $pdo);

        jsonResponse([
            'success' => true,
            'message' => "Skill '{$title}' updated successfully!",
            'profile' => $updatedProfile
        ]);
    }

    if ($action === 'delete') {
        deleteListing($pdo, $userId, $data + $_GET);
    }

    // 3. CREATE NEW SKILL
    $title = isset($data['title']) ? trim($data['title']) : '';
    $category = isset($data['category']) ? trim($data['category']) : 'Development';
    $mastery = isset($data['masteryLevel']) ? trim($data['masteryLevel']) : (isset($data['mastery_level']) ? trim($data['mastery_level']) : 'Intermediate');
    $description = isset($data['description']) ? trim($data['description']) : '';

    // Validation: Skill title is required
    if (empty($title)) {
        jsonError('Skill title is required.');
    }

    // Validation: Description is required
    if (empty($description)) {
        jsonError('Skill description is required.');
    }

    $image = saveSkillCover();

    try {
        $pdo->beginTransaction();
        // Insert skill
        $insertStmt = $pdo->prepare("
            INSERT INTO skills (user_id, title, category, mastery_level, description, image, is_featured)
            VALUES (?, ?, ?, ?, ?, ?, 0)
        ");
        $insertStmt->execute([$userId, $title, $category, $mastery, $description, $image]);
        $newSkillId = (int)$pdo->lastInsertId();

        // Add to user_skill_tags if not already there
        $tagCheck = $pdo->prepare("SELECT id FROM user_skill_tags WHERE user_id = ? AND skill_name = ? AND tag_type = 'teach'");
        $tagCheck->execute([$userId, $title . ' ✓']);
        if (!$tagCheck->fetch()) {
            $tagAdd = $pdo->prepare("INSERT INTO user_skill_tags (user_id, skill_name, tag_type) VALUES (?, ?, 'teach')");
            $tagAdd->execute([$userId, $title . ' ✓']);
        }

        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        @unlink(__DIR__ . '/../' . $image);
        throw $error;
    }
    // Fetch the newly created skill with instructor details
    $fetchStmt = $pdo->prepare("
        SELECT 
            s.id, s.user_id, s.title, s.category, s.mastery_level AS masteryLevel,
            s.description, s.image, s.is_featured AS isFeatured, s.created_at,
            u.full_name AS instructor, u.avatar AS avatar
        FROM skills s
        JOIN users u ON s.user_id = u.id
        WHERE s.id = ?
    ");
    $fetchStmt->execute([$newSkillId]);
    $newSkill = $fetchStmt->fetch();
    $newSkill['isFeatured'] = (bool)$newSkill['isFeatured'];

    $updatedProfile = getUserFullProfile($userId, $pdo);

    jsonResponse([
        'success' => true,
        'message' => 'Skill published successfully to marketplace.',
        'skill'   => $newSkill,
        'profile' => $updatedProfile
    ], 201);
}

if ($method === 'DELETE') {
    deleteListing($pdo, $userId, $_GET);
}

function deleteListing($pdo, $userId, $params) {
    $skillId = isset($params['id']) ? (int)$params['id'] : 0;
    $title = isset($params['title']) ? trim($params['title']) : '';

    if (!$skillId && empty($title)) {
        jsonError('Skill ID or title required.');
    }

    if ($skillId) {
        $checkStmt = $pdo->prepare("SELECT title FROM skills WHERE id = ? AND user_id = ?");
        $checkStmt->execute([$skillId, $userId]);
        $row = $checkStmt->fetch();
        if (!$row) jsonError('Listing not found.', 404);
        $title = $row['title'];
        $pdo->prepare("DELETE FROM skills WHERE id = ? AND user_id = ?")->execute([$skillId, $userId]);
    }

    if (!empty($title)) {
        $clean = rtrim($title, ' ✓');
        $pdo->prepare("DELETE FROM user_skill_tags WHERE user_id = ? AND tag_type = 'teach' AND (skill_name = ? OR skill_name = ?)")
            ->execute([$userId, $clean, $clean . ' ✓']);
    }

    $updatedProfile = getUserFullProfile($userId, $pdo);

    jsonResponse([
        'success' => true,
        'message' => 'Skill deleted successfully.',
        'profile' => $updatedProfile
    ]);
}

jsonError('Invalid request method.', 405);

function saveSkillCover() {
    $file = $_FILES['image'] ?? null;
    if (!$file || $file['error'] === UPLOAD_ERR_NO_FILE) {
        jsonError('Add an image showing the skill you teach.');
    }
    if ($file['error'] !== UPLOAD_ERR_OK || $file['size'] > 5 * 1024 * 1024) {
        jsonError('Upload a valid image up to 5 MB.');
    }
    $tmp = $file['tmp_name'];
    $info = @getimagesize($tmp);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!$info || !isset($extensions[$info['mime']]) || mime_content_type($tmp) !== $info['mime']) {
        jsonError('Choose a valid JPG, PNG or WebP image.');
    }
    $dir = __DIR__ . '/../uploads';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        jsonError('Image storage unavailable.', 500);
    }
    $name = 'skill_' . bin2hex(random_bytes(16)) . '.' . $extensions[$info['mime']];
    if (!move_uploaded_file($tmp, $dir . '/' . $name)) {
        jsonError('Could not save the image.', 500);
    }
    return 'uploads/' . $name;
}
