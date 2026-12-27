-- Supplier eTIMS invoices (OSCU purchases) and the Pochi la Biashara SMS inbox.

-- AlterTable
ALTER TABLE "Business" ADD COLUMN "etimsPchsSeq" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "etimsPurchaseLastReqDt" TEXT,
ADD COLUMN "smsInboxLastAt" TIMESTAMP(3),
ADD COLUMN "smsInboxToken" TEXT;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN "kraPin" TEXT;

-- CreateTable
CREATE TABLE "EtimsPurchase" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "spplrTin" TEXT NOT NULL,
    "spplrNm" TEXT NOT NULL,
    "spplrBhfId" TEXT NOT NULL DEFAULT '00',
    "spplrInvcNo" INTEGER NOT NULL,
    "rcptTyCd" TEXT NOT NULL DEFAULT 'S',
    "pmtTyCd" TEXT,
    "salesDt" TEXT NOT NULL,
    "cfmDt" TIMESTAMP(3),
    "totItemCnt" INTEGER NOT NULL DEFAULT 0,
    "totTaxblAmtCents" INTEGER NOT NULL DEFAULT 0,
    "totTaxAmtCents" INTEGER NOT NULL DEFAULT 0,
    "totAmtCents" INTEGER NOT NULL DEFAULT 0,
    "raw" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "invcNo" INTEGER,
    "error" TEXT,
    "supplierId" TEXT,
    "purchaseOrderId" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtimsPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EtimsPurchase_businessId_status_idx" ON "EtimsPurchase"("businessId", "status");

-- CreateIndex
CREATE INDEX "EtimsPurchase_businessId_salesDt_idx" ON "EtimsPurchase"("businessId", "salesDt");

-- CreateIndex
CREATE UNIQUE INDEX "EtimsPurchase_businessId_spplrTin_spplrBhfId_spplrInvcNo_rc_key" ON "EtimsPurchase"("businessId", "spplrTin", "spplrBhfId", "spplrInvcNo", "rcptTyCd");

-- CreateIndex
CREATE UNIQUE INDEX "Business_smsInboxToken_key" ON "Business"("smsInboxToken");

-- AddForeignKey
ALTER TABLE "EtimsPurchase" ADD CONSTRAINT "EtimsPurchase_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
