# CampusOS Authentication and Authorization

The API is served under `/api/v1`; the Next.js application proxies browser requests through the same origin. This document describes the implemented production-auth contract in this branch.

## Roles, permissions, and status

Global roles are `STUDENT`, `TEACHER`, `ALUMNI`, `MODERATOR`, and `ADMIN`. Club authority is separate: `ClubMember.role` is `PRESIDENT`, `ADMIN`, or `MEMBER` for one club. Admin-only user management is permission guarded; club mutations additionally require the caller's club role and resource scope.

The normal lifecycle is `PENDING_VERIFICATION -> ACTIVE` for eligible official-domain students. Non-official students and verified alumni applications use `PENDING_APPROVAL`; admin approval activates them and rejection moves them to `REJECTED`. Active users may be `SUSPENDED` or `DEACTIVATED`. Disabled and rejected users cannot use protected APIs.

## Implemented endpoints

- Authentication: register, verify/resend OTP, login, Google login, logout/logout-all, refresh rotation, password reset/change, `/auth/me`, invitation preview (`POST /auth/invite/preview`), and invitation acceptance.
- Admin: `/admin/users`, `/admin/users/:userId`, status actions, role grant/revoke, student-to-alumni conversion, `/admin/invites`, invite resend, and `/admin/audit-logs`.
- Clubs: `/clubs`, `/clubs/my`, `/clubs/:clubId`, member add/remove/role change, advisor assignment, and admin approval/rejection/suspension under `/admin/clubs`.

Invitation links carry the one-time token in the URL fragment (`/accept-invite#token=...&email=...`), which the browser removes immediately before the token is submitted in the POST body. Preview also accepts the token only in a validated POST body; it is never returned in JSON. Invitation acceptance requires the invited email, token, name, and password. The frontend never displays or stores a temporary password.

## Security contract

Access JWTs are short-lived httpOnly cookies and contain only `sub`, `sid`, and `jti`. Refresh tokens are opaque random values, stored as SHA-256 hashes, rotated on every use, and revoked on logout, password events, account disabling, and reuse detection. Token values are never returned in JSON. OTP and invite hashes use `AUTH_TOKEN_PEPPER` with HMAC-SHA256.

Passwords use bcrypt and are rehashed to the configured production cost when an older cost is encountered. Login, OTP, password-reset, and invite-resend flows have route-specific per-IP/per-target limits. Every mutating `/api/v1` request must include a configured Origin or Referer; missing and mismatched sources are rejected with 403, while GET/HEAD/OPTIONS remain unaffected. `FRONTEND_URL` accepts a comma-separated validated origin list. SMTP and Cloudinary variables are optional in development but required at production startup. Uploads enforce size, MIME, and image-signature checks before storage.

## Local setup and verification

1. Copy `.env.example` to `.env`; never commit `.env`.
2. Set a random `AUTH_TOKEN_PEPPER` of at least 32 characters and configure official domains, PostgreSQL, and SMTP.
   SMTP and Cloudinary values may remain empty for local startup; the server logs a warning when SMTP is unavailable and continues running.
3. Run `npm run db:generate`, then review and apply migrations in a controlled environment.
4. Run `npm run db:seed` explicitly; startup does not mutate admin accounts.
5. Run `npm test`, `npx tsc --noEmit`, `npm run lint:check`, and `npm run build`.
6. For migration rehearsal, run `powershell -ExecutionPolicy Bypass -File scripts/auth-migration-rehearsal.ps1`. It uses a disposable PostgreSQL container, applies the legacy and production migrations, validates data-preserving assertions, checks seed idempotence/password preservation, and runs the disposable API integration suite.

The final rehearsal also verifies backend startup and the frontend `/api/v1` rewrite with seeded-admin login, `/auth/me`, approval of a pending API-created user, and logout. The current verification run passed 14 unit tests and 11 disposable HTTP integration tests. Frontend typecheck/build passed; full frontend Biome checking still reports unrelated repository-wide diagnostics.

The migration preflight is read-only and is available at `scripts/auth-migration-preflight.sql`. Take a backup and rehearse against a copy before applying the production migration. Existing bcrypt hashes are preserved unchanged; legacy club-admin rows are recorded for explicit club assignment rather than silently granting global authority.

## Authorization rules

Do not trust role or permission claims supplied by a client or token. `requireAuth` loads the current user state, then permission and club-role middleware/service checks enforce access. Every mutating endpoint must perform a resource-scope check and record security-sensitive administrative actions in the audit log.
