-- AlterTable
ALTER TABLE "AssessmentRecord" ADD COLUMN     "calendarEventId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentRecord_calendarEventId_key" ON "AssessmentRecord"("calendarEventId");

-- AddForeignKey
ALTER TABLE "AssessmentRecord" ADD CONSTRAINT "AssessmentRecord_calendarEventId_fkey" FOREIGN KEY ("calendarEventId") REFERENCES "CalendarEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

