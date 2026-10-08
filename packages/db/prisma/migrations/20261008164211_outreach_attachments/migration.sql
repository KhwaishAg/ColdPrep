-- CreateTable
CREATE TABLE "OutreachAttachment" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "ownsFile" BOOLEAN NOT NULL DEFAULT false,
    "scanStatus" TEXT NOT NULL DEFAULT 'not-scanned',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "outreachId" TEXT NOT NULL,

    CONSTRAINT "OutreachAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutreachAttachment_outreachId_idx" ON "OutreachAttachment"("outreachId");

-- CreateIndex
CREATE INDEX "OutreachAttachment_userId_idx" ON "OutreachAttachment"("userId");

-- AddForeignKey
ALTER TABLE "OutreachAttachment" ADD CONSTRAINT "OutreachAttachment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachAttachment" ADD CONSTRAINT "OutreachAttachment_outreachId_fkey" FOREIGN KEY ("outreachId") REFERENCES "Outreach"("id") ON DELETE CASCADE ON UPDATE CASCADE;
