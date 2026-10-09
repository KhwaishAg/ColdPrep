-- CreateTable
CREATE TABLE "AuthFailure" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthFailure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuthFailure_email_createdAt_idx" ON "AuthFailure"("email", "createdAt");

-- CreateIndex
CREATE INDEX "AuthFailure_createdAt_idx" ON "AuthFailure"("createdAt");

