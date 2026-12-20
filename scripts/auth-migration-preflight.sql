-- Read-only checks. Run against a backup clone/disposable rehearsal database.
SELECT lower(trim(email)) AS normalized_email, count(*) AS duplicate_count FROM users GROUP BY lower(trim(email)) HAVING count(*) > 1;
SELECT "studentId", count(*) AS duplicate_count FROM alumni_profiles WHERE "studentId" IS NOT NULL GROUP BY "studentId" HAVING count(*) > 1;
SELECT role::text AS legacy_role, status::text AS legacy_status, count(*) FROM users GROUP BY role, status ORDER BY legacy_role, legacy_status;
SELECT count(*) AS unverified_users FROM users WHERE "isVerified" = false;
SELECT u.id, u.email, u.role::text, (sp."userId" IS NOT NULL) AS has_student_profile, (tp."userId" IS NOT NULL) AS has_teacher_profile
FROM users u LEFT JOIN student_profiles sp ON sp."userId" = u.id LEFT JOIN teacher_profiles tp ON tp."userId" = u.id WHERE u.role::text = 'CLUB_ADMIN';
