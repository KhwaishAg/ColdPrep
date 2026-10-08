-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'STOP_CONTACT_CLEARED';

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "rfcMessageId" TEXT;

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "followUpOutreachId" TEXT;

-- AlterTable
ALTER TABLE "Outreach" ADD COLUMN     "followUpOfId" TEXT;

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "followUpDelayDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "followUpsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE UNIQUE INDEX "FollowUp_followUpOutreachId_key" ON "FollowUp"("followUpOutreachId");

-- AddForeignKey
ALTER TABLE "Outreach" ADD CONSTRAINT "Outreach_followUpOfId_fkey" FOREIGN KEY ("followUpOfId") REFERENCES "Outreach"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_followUpOutreachId_fkey" FOREIGN KEY ("followUpOutreachId") REFERENCES "Outreach"("id") ON DELETE SET NULL ON UPDATE CASCADE;

