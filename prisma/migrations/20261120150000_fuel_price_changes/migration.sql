-- Scheduled pump price changes (EPRA's monthly prices) and the price history of each fuel grade.
CREATE TABLE "FuelPriceChange" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "gradeId" TEXT NOT NULL,
    "oldPriceCents" INTEGER,
    "newPriceCents" INTEGER NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "note" TEXT,
    "createdById" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FuelPriceChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FuelPriceChange_businessId_status_effectiveAt_idx" ON "FuelPriceChange"("businessId", "status", "effectiveAt");
CREATE INDEX "FuelPriceChange_gradeId_effectiveAt_idx" ON "FuelPriceChange"("gradeId", "effectiveAt");
