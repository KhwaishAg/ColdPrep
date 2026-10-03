-- AlterTable
ALTER TABLE "Resume" ADD COLUMN     "textContent" TEXT;

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "aiSuggestPlans" BOOLEAN NOT NULL DEFAULT true;
