-- AlterTable
ALTER TABLE "Outreach" ADD COLUMN     "companyId" TEXT;

-- CreateIndex
CREATE INDEX "Outreach_userId_companyId_status_idx" ON "Outreach"("userId", "companyId", "status");

-- AddForeignKey
ALTER TABLE "Outreach" ADD CONSTRAINT "Outreach_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
