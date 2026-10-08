-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'REPLY_SUGGESTION_RESOLVED';
ALTER TYPE "AuditAction" ADD VALUE 'EMAIL_DATA_DELETED';

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "applicationId" TEXT,
ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "matchedBy" TEXT;

-- AlterTable
ALTER TABLE "ReplySuggestion" ADD COLUMN     "ambiguous" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "evidence" TEXT;

-- CreateIndex
CREATE INDEX "EmailMessage_userId_applicationId_sentAt_idx" ON "EmailMessage"("userId", "applicationId", "sentAt");

-- CreateIndex
CREATE INDEX "EmailMessage_userId_direction_sentAt_idx" ON "EmailMessage"("userId", "direction", "sentAt");

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
