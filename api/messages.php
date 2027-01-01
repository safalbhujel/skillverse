<?php
/**
 * Skillverse Peer Messaging API
 * Handles Fetching Chat Threads and Sending Real-time Messages
 */

require_once __DIR__ . '/../config/db.php';

$pdo = getDBConnection();
$method = $_SERVER['REQUEST_METHOD'];

$userId = requireAuth();

if ($method === 'GET') {
    if (isset($_GET['users'])) {
        // Include students before their first listing or conversation.
        $stmt = $pdo->prepare("
            SELECT u.id, u.full_name, u.avatar, u.university, u.tagline, COALESCE(m.unread, 0) AS unread
            FROM users u
            LEFT JOIN (
                SELECT sender_id, COUNT(*) AS unread FROM messages
                WHERE receiver_id = ? AND is_read = 0 GROUP BY sender_id
            ) m ON u.id = m.sender_id
            WHERE u.id <> ? ORDER BY unread DESC, u.full_name, u.id
        ");
        $stmt->execute([$userId, $userId]);
        jsonResponse(['success' => true, 'users' => $stmt->fetchAll()]);
    }
    $sinceId = max(0, (int)($_GET['since_id'] ?? 0));
    $partnerId = resolveStudent($pdo, $_GET['partner_id'] ?? $_GET['receiver_id'] ?? 0, $_GET['partner_name'] ?? '');
    if ($partnerId === $userId) jsonError('Choose another student.');
    // Get partner info
    $pInfoStmt = $pdo->prepare("SELECT id, full_name, avatar, tagline FROM users WHERE id = ?");
    $pInfoStmt->execute([$partnerId]);
    $partnerInfo = $pInfoStmt->fetch();

    // Fetch conversation messages
    $msgStmt = $pdo->prepare("
        SELECT 
            id,
            sender_id,
            receiver_id,
            message,
            is_read,
            created_at,
            (CASE WHEN sender_id = ? THEN 'sent' ELSE 'received' END) AS direction
        FROM messages
        WHERE id > ? AND ((sender_id = ? AND receiver_id = ?)
           OR (sender_id = ? AND receiver_id = ?))
        ORDER BY id ASC
    ");
    $msgStmt->execute([$userId, $sinceId, $userId, $partnerId, $partnerId, $userId]);
    $messages = $msgStmt->fetchAll();

    if ($messages) {
        $lastId = end($messages)['id'];
        $pdo->prepare("UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0 AND id <= ?")
            ->execute([$partnerId, $userId, $lastId]);
    }

    jsonResponse([
        'success'  => true,
        'partner'  => $partnerInfo,
        'messages' => $messages
    ]);
}

if ($method === 'POST') {
    $data = getRequestData();

    $receiverId = isset($data['receiver_id']) ? (int)$data['receiver_id'] : 0;
    $partnerName = isset($data['partner_name']) ? trim($data['partner_name']) : '';
    $text = isset($data['message']) ? trim($data['message']) : (isset($data['text']) ? trim($data['text']) : '');

    if ($text === '') {
        jsonError('Message text cannot be empty.');
    }

    if (mb_strlen($text) > 4000) jsonError('Keep your message under 4,000 characters.');
    $receiverId = resolveStudent($pdo, $receiverId, $partnerName);
    if ($receiverId === $userId) jsonError('Choose another student.');
    $pdo->beginTransaction();
    $insert = $pdo->prepare("INSERT INTO messages (sender_id, receiver_id, message, is_read) VALUES (?, ?, ?, 0)");
    $insert->execute([$userId, $receiverId, $text]);
    $msgId = (int)$pdo->lastInsertId();

    $preview = mb_strimwidth($text, 0, 80, '…', 'UTF-8');
    $notify = $pdo->prepare("INSERT INTO notifications (user_id, title, message, icon, is_read)
        SELECT ?, 'New Message', CONCAT(full_name, ': ', ?), '', 0 FROM users WHERE id = ?");
    $notify->execute([$receiverId, $preview, $userId]);
    $pdo->commit();

    $newMsg = [
        'id'          => $msgId,
        'sender_id'   => $userId,
        'receiver_id' => $receiverId,
        'message'     => $text,
        'direction'   => 'sent',
        'created_at'  => date('Y-m-d H:i:s')
    ];

    jsonResponse([
        'success' => true,
        'message' => $newMsg
    ], 201);
}

jsonError('Invalid request method.', 405);
