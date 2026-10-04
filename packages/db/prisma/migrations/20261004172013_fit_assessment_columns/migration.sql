-- AlterTable
ALTER TABLE "FitAssessment" ADD COLUMN     "band" "FitBand",
ADD COLUMN     "notes" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "scoredCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "summaryIsAi" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "score" DROP NOT NULL;
