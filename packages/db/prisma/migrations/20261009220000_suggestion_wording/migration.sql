-- CreateTable
CREATE TABLE "SuggestionWording" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "factsHash" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,

    CONSTRAINT "SuggestionWording_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SuggestionWording_userId_key_factsHash_key" ON "SuggestionWording"("userId", "key", "factsHash");

-- AddForeignKey
ALTER TABLE "SuggestionWording" ADD CONSTRAINT "SuggestionWording_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

