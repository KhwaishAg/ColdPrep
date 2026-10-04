-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "calendarAccountId" TEXT,
ADD COLUMN     "calendarAutoSync" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "defaultReminderOffsets" INTEGER[] DEFAULT ARRAY[60, 1440]::INTEGER[],
ADD COLUMN     "remindersEnabled" BOOLEAN NOT NULL DEFAULT true;
