-- Data-preserving production auth migration.
-- Run scripts/auth-migration-preflight.sql first against a disposable clone.
-- This migration fails on normalization duplicates instead of deleting data.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY lower(trim(email)) HAVING count(*) > 1) THEN RAISE EXCEPTION 'duplicate normalized user email'; END IF;
  IF EXISTS (SELECT 1 FROM alumni_profiles WHERE "studentId" IS NOT NULL GROUP BY "studentId" HAVING count(*) > 1) THEN RAISE EXCEPTION 'duplicate alumni studentId'; END IF;
END $$;
ALTER TABLE users ADD COLUMN "passwordHash" TEXT;
UPDATE users SET "passwordHash" = password;
ALTER TABLE users ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
UPDATE users SET "emailVerifiedAt" = "updatedAt" WHERE "isVerified" = true;
UPDATE users SET email = lower(trim(email));

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('STUDENT', 'TEACHER', 'ALUMNI', 'MODERATOR', 'ADMIN');
CREATE TABLE "user_roles" (
  "userId" TEXT NOT NULL, "role" "Role" NOT NULL, "grantedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_roles_pkey" PRIMARY KEY ("userId", "role"),
  CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "user_roles_role_idx" ON "user_roles"("role");
INSERT INTO "user_roles" ("userId", "role")
SELECT u.id, CASE
  WHEN u.role::text = 'UNIVERSITY_ADMIN' THEN 'ADMIN'::"Role"
  WHEN u.role::text = 'CLUB_ADMIN' AND sp."userId" IS NOT NULL THEN 'STUDENT'::"Role"
  WHEN u.role::text = 'CLUB_ADMIN' AND tp."userId" IS NOT NULL THEN 'TEACHER'::"Role"
  WHEN u.role::text = 'CLUB_ADMIN' THEN 'STUDENT'::"Role"
  ELSE u.role::text::"Role" END
FROM users u LEFT JOIN student_profiles sp ON sp."userId" = u.id LEFT JOIN teacher_profiles tp ON tp."userId" = u.id;

CREATE TEMP TABLE "legacy_club_admins" AS
SELECT u.id, u.email, (sp."userId" IS NOT NULL) AS has_student_profile, (tp."userId" IS NOT NULL) AS has_teacher_profile
FROM users u LEFT JOIN student_profiles sp ON sp."userId" = u.id LEFT JOIN teacher_profiles tp ON tp."userId" = u.id
WHERE u.role::text = 'CLUB_ADMIN';

ALTER TYPE "UserStatus" RENAME TO "UserStatus_old";
CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'PENDING_APPROVAL', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED', 'REJECTED');
ALTER TABLE users ALTER COLUMN status DROP DEFAULT;
ALTER TABLE users ALTER COLUMN status TYPE "UserStatus" USING (CASE WHEN status::text = 'BLOCKED' THEN 'SUSPENDED' WHEN status::text = 'ACTIVE' AND "isVerified" = false THEN 'PENDING_VERIFICATION' ELSE status::text END::"UserStatus");
ALTER TABLE users ALTER COLUMN status SET DEFAULT 'ACTIVE';
ALTER TABLE users DROP COLUMN role, DROP COLUMN "isVerified", DROP COLUMN "authProvider", DROP COLUMN "needPasswordChange", DROP COLUMN password;
DROP TYPE "Role_old"; DROP TYPE "AuthProvider"; DROP TYPE "UserStatus_old";

CREATE TYPE "SessionRevokeReason" AS ENUM ('ROTATED', 'LOGOUT', 'LOGOUT_ALL', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'ADMIN_ACTION', 'REUSE_DETECTED', 'ACCOUNT_DISABLED');
CREATE TABLE "sessions" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "refreshTokenHash" TEXT NOT NULL, "familyId" TEXT NOT NULL,
  "rememberMe" BOOLEAN NOT NULL DEFAULT false, "userAgent" TEXT, "ipAddress" TEXT, "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3), "revokeReason" "SessionRevokeReason", "replacedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastUsedAt" TIMESTAMP(3),
  CONSTRAINT "sessions_pkey" PRIMARY KEY ("id"), CONSTRAINT "sessions_refreshTokenHash_key" UNIQUE ("refreshTokenHash"),
  CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sessions_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId"); CREATE INDEX "sessions_familyId_idx" ON "sessions"("familyId"); CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");

CREATE TYPE "AuthTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET', 'INVITE');
CREATE TABLE "auth_tokens" (
  "id" TEXT NOT NULL, "userId" TEXT, "email" TEXT NOT NULL, "type" "AuthTokenType" NOT NULL, "tokenHash" TEXT NOT NULL,
  "intendedRole" "Role", "payload" JSONB, "createdById" TEXT, "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0, "consumedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id"), CONSTRAINT "auth_tokens_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "auth_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "auth_tokens_email_type_idx" ON "auth_tokens"("email", "type"); CREATE INDEX "auth_tokens_userId_idx" ON "auth_tokens"("userId"); CREATE INDEX "auth_tokens_expiresAt_idx" ON "auth_tokens"("expiresAt");

CREATE TYPE "ClubStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED'); CREATE TYPE "ClubRole" AS ENUM ('PRESIDENT', 'ADMIN', 'MEMBER');
CREATE TABLE "clubs" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "slug" TEXT NOT NULL, "description" TEXT, "status" "ClubStatus" NOT NULL DEFAULT 'PENDING',
  "advisorId" TEXT, "createdById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "clubs_pkey" PRIMARY KEY ("id"), CONSTRAINT "clubs_slug_key" UNIQUE ("slug"),
  CONSTRAINT "clubs_advisorId_fkey" FOREIGN KEY ("advisorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "clubs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "clubs_status_idx" ON "clubs"("status"); CREATE INDEX "clubs_advisorId_idx" ON "clubs"("advisorId");
CREATE TABLE "club_members" (
  "clubId" TEXT NOT NULL, "userId" TEXT NOT NULL, "role" "ClubRole" NOT NULL DEFAULT 'MEMBER', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "club_members_pkey" PRIMARY KEY ("clubId", "userId"), CONSTRAINT "club_members_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "club_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "club_members_userId_idx" ON "club_members"("userId");

CREATE TABLE "audit_logs" (
  "id" TEXT NOT NULL, "actorId" TEXT, "action" TEXT NOT NULL, "targetType" TEXT NOT NULL, "targetId" TEXT, "metadata" JSONB, "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "audit_logs_actorId_idx" ON "audit_logs"("actorId"); CREATE INDEX "audit_logs_target_idx" ON "audit_logs"("targetType", "targetId"); CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

INSERT INTO "audit_logs" ("id", "action", "targetType", "targetId", "metadata")
SELECT gen_random_uuid()::text, 'LEGACY_CLUB_ADMIN_REQUIRES_CLUB_ASSIGNMENT', 'USER', id,
       jsonb_build_object('legacyRole', 'CLUB_ADMIN', 'needsClubAssignment', true, 'hasStudentProfile', has_student_profile, 'hasTeacherProfile', has_teacher_profile)
FROM "legacy_club_admins";

-- No synthetic club is created for legacy CLUB_ADMIN users. The mapping above is
-- profile-based; the preflight output identifies those users for manual assignment.
CREATE UNIQUE INDEX "alumni_profiles_studentId_key" ON "alumni_profiles"("studentId") WHERE "studentId" IS NOT NULL;
COMMIT;
