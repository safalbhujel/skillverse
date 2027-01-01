-- ==============================================================================
-- Skillverse schema and sample data. Import only into an empty, selected database.
-- ==============================================================================

SET NAMES utf8mb4;

-- ==============================================================================
-- 1. USERS TABLE
-- ==============================================================================
CREATE TABLE `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `full_name` VARCHAR(100) NOT NULL,
  `email` VARCHAR(150) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `university` VARCHAR(150) NOT NULL DEFAULT 'University of Technology',
  `tagline` VARCHAR(255) DEFAULT 'Student & Lifelong Learner',
  `bio` TEXT,
  `avatar` VARCHAR(255) DEFAULT NULL,
  `phone` VARCHAR(50) DEFAULT NULL,
  `phone_number` VARCHAR(20) DEFAULT NULL,
  `messenger_username` VARCHAR(100) DEFAULT NULL,
  `instagram_username` VARCHAR(100) DEFAULT NULL,
  `facebook_url` VARCHAR(255) DEFAULT NULL,
  `rating` DECIMAL(3,1) NOT NULL DEFAULT 5.0,
  `hours_taught` INT NOT NULL DEFAULT 0,
  `hours_learned` INT NOT NULL DEFAULT 0,
  `exchanges_count` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 2. SKILLS TABLE (Marketplace listings)
-- ==============================================================================
CREATE TABLE `skills` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `title` VARCHAR(150) NOT NULL,
  `category` ENUM('Development', 'Design', 'Photography', 'Business', 'Language', 'Music & Audio', 'Other') NOT NULL DEFAULT 'Development',
  `mastery_level` ENUM('Beginner', 'Intermediate', 'Advanced', 'Expert') NOT NULL DEFAULT 'Intermediate',
  `description` TEXT NOT NULL,
  `image` VARCHAR(255) NOT NULL,
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_skill_category` (`category`),
  INDEX `idx_skill_user` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 3. USER SKILL TAGS TABLE (Profile tags: Teach / Learn)
-- ==============================================================================
CREATE TABLE `user_skill_tags` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `skill_name` VARCHAR(100) NOT NULL,
  `tag_type` ENUM('teach', 'learn') NOT NULL DEFAULT 'teach',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_tag_user` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 4. EXCHANGE REQUESTS TABLE
-- ==============================================================================
CREATE TABLE `exchange_requests` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `sender_id` INT NOT NULL,
  `receiver_id` INT NOT NULL,
  `target_skill_title` VARCHAR(150) NOT NULL,
  `offered_skill_title` VARCHAR(150) NOT NULL,
  `message` TEXT NOT NULL,
  `status` ENUM('pending', 'accepted', 'declined', 'completed') NOT NULL DEFAULT 'pending',
  `scheduled_date` DATETIME NULL,
  `scheduled_platform` VARCHAR(100) NULL,
  `scheduled_notes` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_req_receiver` (`receiver_id`),
  INDEX `idx_req_sender` (`sender_id`),
  FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`receiver_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 5. MESSAGES TABLE (Live peer chat)
-- ==============================================================================
CREATE TABLE `messages` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `sender_id` INT NOT NULL,
  `receiver_id` INT NOT NULL,
  `message` TEXT NOT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_msg_users` (`sender_id`, `receiver_id`),
  FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`receiver_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 6. NOTIFICATIONS TABLE
-- ==============================================================================
CREATE TABLE `notifications` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `message` TEXT NOT NULL,
  `icon` VARCHAR(20) NOT NULL DEFAULT '',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_notif_user` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- 7. EXCHANGES HISTORY TABLE
-- ==============================================================================
CREATE TABLE `exchanges_history` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `partner_id` INT NOT NULL,
  `topic` VARCHAR(150) NOT NULL,
  `type` ENUM('taught', 'learned') NOT NULL DEFAULT 'taught',
  `date_completed` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_exchange_user` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`partner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- INITIAL SEED DATA
-- Fictional profiles. The empty hash disables password login for sample rows.
-- ==============================================================================

INSERT INTO users (id, full_name, email, password_hash, university, tagline, bio, avatar) VALUES
(1, 'Sample Student 1', 'student1@example.invalid', '', 'BCA & IT Community', 'Python Programming · Data Structures in C', 'Bring a programming exercise and we can trace it together, from the first loop to the last test case.', NULL),
(2, 'Sample Student 2', 'student2@example.invalid', '', 'BCA & IT Community', 'Web Design with Figma · Responsive HTML and CSS', 'I design student projects in Figma and turn the layouts into responsive web pages.', NULL),
(3, 'Sample Student 3', 'student3@example.invalid', '', 'BCA & IT Community', 'SQL and Database Design · Data Analysis with Excel', 'I use SQL and spreadsheets to answer questions about real datasets. Bring a messy table to our session.', NULL),
(4, 'Sample Student 4', 'student4@example.invalid', '', 'BCA & IT Community', 'React for Beginners · PHP and MySQL', 'I build web apps from the interface to the database and can help you connect both parts of your project.', NULL),
(5, 'Sample Student 5', 'student5@example.invalid', '', 'BCA & IT Community', 'Java and OOP · Git and GitHub', 'I can help you structure a Java project, track your changes and collaborate with classmates.', NULL);

INSERT INTO skills (id, user_id, title, category, mastery_level, description, image, is_featured) VALUES
(1, 1, 'Python Programming', 'Development', 'Beginner', 'Build a grade calculator using loops, lists and functions, then test it with sample marks.', 'assets/skills/python.svg', 1),
(2, 2, 'Web Design with Figma', 'Design', 'Beginner', 'Design a student portal in Figma. Turn a wireframe into reusable components and a clickable prototype.', 'assets/skills/figma.svg', 1),
(3, 3, 'SQL and Database Design', 'Development', 'Intermediate', 'Model a college library using keys and relationships. Write SQL joins to find overdue books.', 'assets/skills/sql.svg', 1),
(4, 4, 'React for Beginners', 'Development', 'Beginner', 'Build a small task tracker with components, props and state. Add filters and save tasks between visits.', 'assets/skills/react.svg', 1),
(5, 5, 'Java and OOP', 'Development', 'Intermediate', 'Use classes, interfaces and exceptions to build a Java course registration system.', 'assets/skills/java.svg', 0),
(6, 1, 'Data Structures in C', 'Development', 'Intermediate', 'Trace pointers and implement stacks, queues and linked lists with small C programs.', 'assets/skills/c.svg', 0),
(7, 2, 'Responsive HTML and CSS', 'Development', 'Beginner', 'Turn a Figma layout into an accessible portfolio using semantic HTML, Flexbox and CSS Grid.', 'assets/skills/responsive.svg', 0),
(8, 3, 'Data Analysis with Excel', 'Business', 'Intermediate', 'Clean a marksheet and use formulas, pivot tables and charts to compare semester results.', 'assets/skills/excel.svg', 0),
(9, 4, 'PHP and MySQL', 'Development', 'Intermediate', 'Create a student records app in XAMPP. Use PHP and PDO to add, find, edit and delete records.', 'assets/skills/php.svg', 0),
(10, 5, 'Git and GitHub', 'Development', 'Beginner', 'Practice branches, commits, pull requests and merge conflict resolution on a group assignment.', 'assets/skills/git.svg', 0);

INSERT INTO user_skill_tags (user_id, skill_name, tag_type) VALUES
(1, 'Python Programming', 'teach'),
(2, 'Web Design with Figma', 'teach'),
(3, 'SQL and Database Design', 'teach'),
(4, 'React for Beginners', 'teach'),
(5, 'Java and OOP', 'teach'),
(1, 'Data Structures in C', 'teach'),
(2, 'Responsive HTML and CSS', 'teach'),
(3, 'Data Analysis with Excel', 'teach'),
(4, 'PHP and MySQL', 'teach'),
(5, 'Git and GitHub', 'teach'),
(1, 'Web Design with Figma', 'learn'),
(2, 'Python Programming', 'learn'),
(3, 'Git and GitHub', 'learn'),
(4, 'SQL and Database Design', 'learn'),
(5, 'PHP and MySQL', 'learn');

INSERT INTO exchange_requests (sender_id, receiver_id, target_skill_title, offered_skill_title, message, status) VALUES
(5, 1, 'Data Structures in C', 'Git and GitHub', 'Could we trace a linked list together? I can show you how to resolve a merge conflict.', 'pending'),
(2, 1, 'Python Programming', 'Web Design with Figma', 'Can you help me turn a marksheet into a Python program? I can help with the interface.', 'pending'),
(3, 1, 'Python Programming', 'SQL and Database Design', 'I want to practice Python loops before our lab. Would you like to work through a SQL join?', 'pending');

INSERT INTO notifications (user_id, title, message, icon, is_read) VALUES
(1, 'Exchange request', 'Sample Student 5 requested a session on Data Structures in C.', '', 0),
(1, 'Exchange request', 'Sample Student 2 requested a session on Python Programming.', '', 0),
(1, 'Exchange request', 'Sample Student 3 requested a session on Python Programming.', '', 0),
(1, 'Welcome to Skillverse', 'Find a student in Messages or start a chat from a skill listing.', '', 1);

INSERT INTO messages (sender_id, receiver_id, message, is_read) VALUES
(2, 1, 'Hi Student 1! Can we go over Python functions this week?', 1),
(1, 2, 'Sure, Student 2. Bring a sample input and we can test it together.', 1);

INSERT INTO exchanges_history (user_id, partner_id, topic, type) VALUES
(1, 2, 'Python Programming', 'taught'),
(1, 3, 'SQL and Database Design', 'learned'),
(1, 4, 'Data Structures in C', 'taught');

UPDATE users SET hours_taught = 2, hours_learned = 1, exchanges_count = 3 WHERE id = 1;
