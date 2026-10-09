-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'AUTH_SIGN_IN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'AUTH_SIGN_IN_PAUSED';
ALTER TYPE "AuditAction" ADD VALUE 'AUTH_PASSWORD_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'SESSIONS_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'DATA_EXPORT_REQUESTED';

