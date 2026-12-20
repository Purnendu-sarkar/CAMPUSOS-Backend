# CampusOS Authentication

This document describes the production-auth foundation in this branch. The API remains under `/api/v1`; the Next.js app proxies browser requests through the same origin.

## Roles and permissions

Global roles are `STUDENT`, `TEACHER`, `ALUMNI`, `MODERATOR`, and `ADMIN`. A user may have multiple rows in `UserRole`. Club authority is separate: `ClubMember.role` is `PRESIDENT`, `ADMIN`, or `MEMBER` for a specific club. Moderators receive moderation permissions only; only Admins manage users, roles, invitations, and account status.

## Status lifecycle

`PENDING_VERIFICATION -> ACTIVE` is used for official-domain Students after OTP; non-official Students and all verified Alumni applications become `PENDING_APPROVAL`. Admin approval moves pending accounts to `ACTIVE`; rejection moves them to `REJECTED`. Active accounts may become `SUSPENDED` or `DEACTIVATED`; disabled/rejected accounts cannot use protected APIs. Session revocation is required for administrative disabling and password security events.

## Token and cookie policy

Access JWTs are 15-minute httpOnly cookies and contain only `sub`, `sid`, and `jti`. Refresh tokens are opaque random values, stored as SHA-256 hashes in `Session`, rotated on every use, and revoked on logout, password changes/resets, account disabling, and reuse detection. Token values are never returned in JSON. `AUTH_TOKEN_PEPPER` is used for HMAC-SHA256 OTP/invite hashes. Cookies use `SameSite=Lax`; production sets `Secure`.

## Local setup

1. Copy `.env.example` to `.env` and provide values without committing `.env`.
2. Add a real `AUTH_TOKEN_PEPPER` of at least 32 characters and configure `OFFICIAL_EMAIL_DOMAINS` when official-domain auto-activation is desired.
3. Ensure PostgreSQL and SMTP are available.
4. Review the migration and take a backup before running any migration command.
5. Run `npm run db:generate`, then review/apply the migration in a controlled environment.
6. Run `npm run db:seed` explicitly. The server no longer mutates the admin account at startup.

## Future module authorization

```ts
router.patch("/clubs/:clubId/members/:userId", requirePermission(PERMISSIONS.manageClubs), requireClubRole("PRESIDENT", "ADMIN"), controller);
// In the service, additionally assert the resource belongs to req.user's club and
// assertOwnership(resource.ownerId, req) for user-owned resources.
```

Every mutating cookie-authenticated request must include a matching allowed Origin/Referer. Never trust role or permission claims from a token; load them from the database through `requireAuth`.

## Migration and rollback

The migration is not applied by this branch. Before applying it, run read-only preflight checks for case-insensitive email duplicates, duplicate alumni student IDs, current roles/statuses, unverified users, and legacy club-admin rows. Take a database backup, test the migration on a copy, keep the legacy columns until the backfill is verified, and document rollback through restore or a tested reverse migration. Existing bcrypt hashes must be copied to `passwordHash` unchanged.
