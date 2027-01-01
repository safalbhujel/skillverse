<?php
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
/**
 * Skillverse Comprehensive Full-Stack Test Suite
 * Tests all API endpoints and database operations through live HTTP requests on Apache
 */

$baseUrl = getenv('SKILLVERSE_TEST_URL');
$fixturePassword = getenv('SKILLVERSE_TEST_PASSWORD');
if (!$baseUrl || !$fixturePassword) {
    fwrite(STDERR, "Set SKILLVERSE_TEST_URL and SKILLVERSE_TEST_PASSWORD for the isolated test instance.\n");
    exit(1);
}
$learnerPassword = bin2hex(random_bytes(20));
$cookieJar = tempnam(sys_get_temp_dir(), 'sk_cookie_');

function testReq($url, $method = 'GET', $data = null) {
    global $cookieJar;
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['X-Skillverse-Request: 1']);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_COOKIEJAR, $cookieJar);
    curl_setopt($ch, CURLOPT_COOKIEFILE, $cookieJar);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    
    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        if (($data['image'] ?? null) instanceof CURLFile) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $data);
        } elseif ($data !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['X-Skillverse-Request: 1', 'Content-Type: application/json', 'Accept: application/json']);
        }
    }
    
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    $json = json_decode($response, true);
    return ['code' => $httpCode, 'data' => $json, 'raw' => $response];
}

$tests = [];
function report($name, $passed, $info = '') {
    global $tests;
    $tests[] = ['name' => $name, 'passed' => $passed, 'info' => $info];
    echo ($passed ? "[PASS] " : "[FAIL] ") . $name . ($info ? " ($info)" : "") . "\n";
}

echo "========================================================\n";
echo "    RUNNING SKILLVERSE FULL-STACK END-TO-END TESTS      \n";
echo "========================================================\n\n";

// 1. Test Static Entrypoint
$r = testReq("$baseUrl/");
report("1. Web Server Root (index.html / index.php)", $r['code'] === 200 && strpos($r['raw'], 'Skillverse') !== false, "HTTP " . $r['code']);

// 2. Test Setup Assistant
$r = testReq("$baseUrl/setup.php");
report("2. Database Setup Page (setup.php)", $r['code'] === 200 && strpos($r['raw'], 'Skillverse Database Installer') !== false, "HTTP " . $r['code']);

$r = testReq("$baseUrl/api/skills.php?public=1");
$cards = $r['data']['skills'] ?? [];
$allowed = ['title', 'category', 'masteryLevel', 'description', 'image'];
report("Guest listing fields", $r['code'] === 200 && $cards && !array_filter($cards,
    fn($card) => array_diff(array_keys($card), $allowed)));
foreach (['profile', 'notifications', 'requests', 'messages', 'dashboard', 'skills'] as $endpoint) {
    $r = testReq("$baseUrl/api/$endpoint.php");
    report("Guest denied $endpoint", $r['code'] === 401);
}
foreach (['messages', 'skills'] as $endpoint) {
    $r = testReq("$baseUrl/api/$endpoint.php?public=1", 'POST', []);
    report("Guest cannot write $endpoint", $r['code'] === 401);
}

// 3. Test Demo / Normal Login
$r = testReq("$baseUrl/api/auth.php?action=login", 'POST', [
    'email' => 'student1@example.invalid',
    'password' => $fixturePassword
]);
report("3. User Login (Sample Student 1)", $r['code'] === 200 && !empty($r['data']['user']['id']), "User ID: " . ($r['data']['user']['id'] ?? 'none'));

// 4. Test Session Me Check
$r = testReq("$baseUrl/api/auth.php");
report("4. Active Session Verification (api/auth.php)", $r['code'] === 200 && ($r['data']['isLoggedIn'] ?? false) === true, "User: " . ($r['data']['user']['full_name'] ?? ''));

// 5. Test Skills Marketplace Listing
$r = testReq("$baseUrl/api/skills.php");
$skillCount = $r['data']['count'] ?? 0;
report("5. Fetch All Skills Marketplace", $r['code'] === 200 && $skillCount > 0, "Found $skillCount skills");

// 6. Test Category Filter
$r = testReq("$baseUrl/api/skills.php?category=Design");
report("6. Filter Skills by Category (Design)", $r['code'] === 200 && ($r['data']['count'] ?? 0) >= 1, "Found " . ($r['data']['count'] ?? 0) . " Design skills");

// 7. Test Search Query
$r = testReq("$baseUrl/api/skills.php?q=React");
report("7. Search Skills by Keyword (React)", $r['code'] === 200 && ($r['data']['count'] ?? 0) >= 1, "Found " . ($r['data']['count'] ?? 0) . " matches");

// 8. Only listings with a valid cover can be published.
$draft = ['title' => 'Lab session', 'description' => 'Practice exercises'];
$r = testReq("$baseUrl/api/skills.php", 'POST', $draft);
report("Missing cover rejected", $r['code'] === 400);
$draft['image'] = new CURLFile(__DIR__ . '/../styles.css', 'image/png', 'invalid.png');
$r = testReq("$baseUrl/api/skills.php", 'POST', $draft);
report("Invalid image contents rejected", $r['code'] === 400);
$cover = new CURLFile(__DIR__ . '/../assets/campus-exchange.webp', 'image/webp');
$r = testReq("$baseUrl/api/skills.php", 'POST', [
    'image' => $cover,
    'title' => 'Fullstack Next.js Architecture',
    'category' => 'Development',
    'masteryLevel' => 'Expert',
    'description' => 'Hands-on live architectural mentorship for modern SSR web applications.'
]);
$newSkillId = $r['data']['skill']['id'] ?? 0;
report("8. Publish New Skill to MySQL", $r['code'] === 201 && $newSkillId > 0, "Created Skill ID #$newSkillId");

// 9. Test Exchange Requests Listing
$r = testReq("$baseUrl/api/requests.php");
$reqCount = count($r['data']['requests'] ?? []);
report("9. Fetch Incoming Exchange Requests", $r['code'] === 200, "Received $reqCount incoming requests");

// 10. Test Proposing a New Exchange Request
$r = testReq("$baseUrl/api/requests.php", 'POST', [
    'target_skill' => 'Web Design with Figma',
    'instructor' => 'Sample Student 2',
    'offered_skill' => 'Python Programming',
    'message' => 'Hi there! I would love to trade Python for your web design tutoring.'
]);
$newReqId = $r['data']['request_id'] ?? 0;
report("10. Propose New Exchange Request", $r['code'] === 201 && $newReqId > 0, "Created Request #$newReqId");

// 11. Accept the request created by this run as its recipient.
testReq("$baseUrl/api/auth.php?action=login", 'POST', ['email' => 'student2@example.invalid', 'password' => $fixturePassword]);
$r = testReq("$baseUrl/api/requests.php?action=update_status", 'POST', [
    'id' => $newReqId,
    'status' => 'accepted',
    'scheduled_date' => date('Y-m-d 14:00:00', strtotime('+1 day')),
    'scheduled_platform' => 'Google Meet',
    'scheduled_notes' => 'Discuss Python loops homework'
]);
report("11. Accept & Schedule Exchange Session", $r['code'] === 200 && ($r['data']['success'] ?? false) === true, "Session Confirmed");

$r = testReq("$baseUrl/api/requests.php?action=update_status", 'POST', ['id' => $newReqId, 'status' => 'accepted']);
report("11b. Repeated acceptance cannot double count exchanges", $r['code'] === 409);
testReq("$baseUrl/api/auth.php?action=login", 'POST', ['email' => 'student1@example.invalid', 'password' => $fixturePassword]);

// 12. Test Sending a Live Chat Message
$r = testReq("$baseUrl/api/messages.php", 'POST', [
    'partner_name' => 'Sample Student 2',
    'message' => 'Hey there! Looking forward to our scheduled session on Friday!'
]);
$msgId = $r['data']['message']['id'] ?? 0;
report("12. Send Real-Time Peer Message", $r['code'] === 201 && $msgId > 0, "Message ID #$msgId");

// 13. Test Fetching Chat Messages Thread
$r = testReq("$baseUrl/api/messages.php?partner_name=" . urlencode('Sample Student 2'));
$msgCount = count($r['data']['messages'] ?? []);
report("13. Fetch Chat Conversation Thread", $r['code'] === 200 && $msgCount >= 1, "Thread has $msgCount messages");

// 14. Test Profile Retrieval
$r = testReq("$baseUrl/api/profile.php");
report("14. Fetch User Profile & Impact Stats", $r['code'] === 200 && !empty($r['data']['profile']['skillsTeach']), "Rating: " . ($r['data']['profile']['rating'] ?? '') . " | Exchanges: " . ($r['data']['profile']['exchanges_count'] ?? ''));

// 15. Test Adding a Skill Tag
$r = testReq("$baseUrl/api/profile.php?action=add_tag", 'POST', [
    'skill_name' => 'GraphQL & REST',
    'type' => 'teach'
]);
report("15. Add Skill Tag to Profile (MySQL)", $r['code'] === 200 && in_array('GraphQL & REST ✓', $r['data']['profile']['skillsTeach'] ?? []), "Added 'GraphQL & REST ✓'");

// 16. Test Updating Profile Bio, Tagline, Phone & Facebook Link
$r = testReq("$baseUrl/api/profile.php?action=update", 'POST', [
    'name' => 'Sample Student 1',
    'tagline' => 'Computer Science Senior • Fullstack Developer',
    'bio' => 'Passionate about distributed systems, peer education, and algorithms.',
    'phone' => '+1 (555) 234-5678',
    'facebook_url' => 'https://facebook.com/test.student'
]);
$prof = $r['data']['profile'] ?? [];
report("16. Update Profile Contact Info (Phone & Facebook)", $r['code'] === 200 && ($prof['phone'] ?? '') === '+1 (555) 234-5678' && ($prof['facebook_url'] ?? '') === 'https://facebook.com/test.student', "Phone: " . ($prof['phone'] ?? 'none') . " | FB: " . ($prof['facebook_url'] ?? 'none'));

// 16b. Test Fetching Another User's Profile (e.g. User 2 Sample Student 2)
$r = testReq("$baseUrl/api/profile.php?user_id=2");
report("16b. Fetch Peer User Profile by ID (Sample Student 2)", $r['code'] === 200 && ($r['data']['profile']['full_name'] ?? '') === 'Sample Student 2', "Fetched: " . ($r['data']['profile']['full_name'] ?? ''));

// Test a tag created above, independent of personal data in the developer database.
$r = testReq("$baseUrl/api/skills.php?q=GraphQL");
report("16c. A tag alone does not publish a listing", $r['code'] === 200 &&
    !in_array('GraphQL & REST', array_column($r['data']['skills'] ?? [], 'title'), true));

// 17. Test Notifications API
$r = testReq("$baseUrl/api/notifications.php");
$notifCount = count($r['data']['notifications'] ?? []);
report("17. Retrieve Live Notifications", $r['code'] === 200, "Found $notifCount notifications");

// 18. Test Mark Notifications Read
$r = testReq("$baseUrl/api/notifications.php?action=mark_read", 'POST', ['all' => true]);
report("18. Mark All Notifications Read", $r['code'] === 200, "Read receipts synced");

// 19. Test Dashboard Aggregated Summary
$r = testReq("$baseUrl/api/dashboard.php");
report("19. Fetch Dashboard Metrics & Trending", $r['code'] === 200 && count($r['data']['trending'] ?? []) >= 1, "Dashboard loaded with " . count($r['data']['trending'] ?? []) . " trending skills");

// 20. Test account sign-in (Switch to Sample Student 2)
$r = testReq("$baseUrl/api/auth.php?action=login", 'POST', ['email' => 'student2@example.invalid', 'password' => $fixturePassword]);
report("20. Password login (Sample Student 2)", $r['code'] === 200 && ($r['data']['user']['full_name'] ?? '') === 'Sample Student 2', "Switched to: " . ($r['data']['user']['full_name'] ?? ''));

// 21. Test User Registration (New Student Signup)
$testEmail = 'teststudent.' . time() . '@university.edu';
$r = testReq("$baseUrl/api/auth.php?action=signup", 'POST', [
    'full_name' => 'Test Learner',
    'email' => $testEmail,
    'password' => $learnerPassword,
    'university' => 'Test College'
]);
report("21. New Student Registration", $r['code'] === 201 && ($r['data']['user']['email'] ?? '') === $testEmail, "Registered: " . ($r['data']['user']['email'] ?? ''));

$newUser = $r['data']['user']['id'] ?? 0;
testReq("$baseUrl/api/auth.php?action=logout", 'POST');
$r = testReq("$baseUrl/api/auth.php?action=login", 'POST', ['email' => $testEmail, 'password' => bin2hex(random_bytes(20))]);
report("22. Incorrect password rejected on regular account", $r['code'] === 400);
$r = testReq("$baseUrl/api/auth.php?action=demo_login", 'POST', ['user_id' => $newUser]);
report("23. Passwordless account switching is disabled", $newUser && $r['code'] === 405);

// Two independent sessions, both initially without listings.
testReq("$baseUrl/api/auth.php?action=login", 'POST', ['email' => $testEmail, 'password' => $learnerPassword]);
$learnerCookie = $cookieJar;
$cookieJar = tempnam(sys_get_temp_dir(), 'sk_teacher_');
$r = testReq("$baseUrl/api/auth.php?action=signup", 'POST', [
    'full_name' => 'Test Instructor', 'email' => 'peer.' . $testEmail,
    'password' => bin2hex(random_bytes(20)), 'university' => 'Test College'
]);
$teacher = $r['data']['user']['id'] ?? 0;
$directory = testReq("$baseUrl/api/messages.php?users=1");
$peers = array_column($directory['data']['users'] ?? [], 'id');
report("24. New accounts appear before publishing, excluding self", $teacher && in_array($newUser, $peers) && !in_array($teacher, $peers));
$first = testReq("$baseUrl/api/messages.php", 'POST', ['receiver_id' => $newUser, 'message' => 'Can we study together?']);
$listing = testReq("$baseUrl/api/skills.php", 'POST', ['image' => $cover, 'title' => 'SQL Lab', 'description' => 'Joins and grouping']);
$owner = $listing['data']['skill']['user_id'] ?? 0;
$teacherCookie = $cookieJar;
$cookieJar = $learnerCookie;
$thread = testReq("$baseUrl/api/messages.php?receiver_id=$teacher");
report("25. New account receives a direct message", $first['code'] === 201 && ($thread['data']['messages'][0]['message'] ?? '') === 'Can we study together?');
$reply = testReq("$baseUrl/api/messages.php", 'POST', ['receiver_id' => $owner, 'message' => 'Yes, SQL please.']);
$cookieJar = $teacherCookie;
$since = $first['data']['message']['id'] ?? 0;
$thread = testReq("$baseUrl/api/messages.php?receiver_id=$newUser&since_id=$since");
report("26. Skill uploader receives the reply once", $owner && $owner == $teacher && $reply['code'] === 201 &&
    array_column($thread['data']['messages'] ?? [], 'message') === ['Yes, SQL please.']);
@unlink($learnerCookie);

// Clean up cookie
@unlink($cookieJar);

echo "\n========================================================\n";
echo "                     TEST SUMMARY                       \n";
echo "========================================================\n";
$passCount = count(array_filter($tests, fn($t) => $t['passed']));
$totalCount = count($tests);
echo "Total Tests: $totalCount | Passed: $passCount | Failed: " . ($totalCount - $passCount) . "\n";
exit($passCount === $totalCount ? 0 : 1);
