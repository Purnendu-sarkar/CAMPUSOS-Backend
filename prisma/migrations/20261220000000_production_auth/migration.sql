-- Production auth schema migration generated for review only.
-- Do not apply until a verified database backup and the documented preflight checks exist.
-- The Prisma schema is the source of truth for this branch. Apply with `prisma migrate deploy`
-- only after reviewing the SQL generated in the target environment.

-- This marker intentionally prevents an accidental data-changing migration from being
-- applied during the implementation pass. The old initial migration must be expanded
-- with a data-preserving backfill for UserRole, passwordHash, emailVerifiedAt, Session,
-- AuthToken, Club, ClubMember, and AuditLog before deployment.
