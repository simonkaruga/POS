-- Bring the database in line with schema.prisma where they had drifted apart. Nothing here changes how the app
-- behaves: the schema was also corrected to match the database where the database was the intended behaviour
-- (BLOCK as the default oversell policy, fuel readings removed with their shift, the AgentVisit businessId index).

-- A duplicate of the unique index on LoyaltyProgram.businessId.
DROP INDEX IF EXISTS "LoyaltyProgram_businessId_idx";

-- Backfill defaults left by the column add; Prisma always sends a value.
ALTER TABLE "AgentVisit" ALTER COLUMN "businessId" DROP DEFAULT;

-- Receipt formats are required by the schema: fill any empty ones with their defaults first.
UPDATE "Business" SET "receiptFormatSale" = 'THERMAL' WHERE "receiptFormatSale" IS NULL;
UPDATE "Business" SET "receiptFormatInvoice" = 'A4' WHERE "receiptFormatInvoice" IS NULL;
UPDATE "Business" SET "receiptFormatDelivery" = 'A4' WHERE "receiptFormatDelivery" IS NULL;
UPDATE "Business" SET "receiptFormatEmail" = 'A4' WHERE "receiptFormatEmail" IS NULL;
ALTER TABLE "Business"
  ALTER COLUMN "receiptFormatSale" SET NOT NULL,
  ALTER COLUMN "receiptFormatInvoice" SET NOT NULL,
  ALTER COLUMN "receiptFormatDelivery" SET NOT NULL,
  ALTER COLUMN "receiptFormatEmail" SET NOT NULL;

-- updatedAt is set by Prisma (@updatedAt) on every write; the column defaults were left over from table creation.
ALTER TABLE "CyberPackage" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "CyberRate" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "CyberStation" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "DeliveryRun" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "DrugCatalogue" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FieldOrder" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FleetAccount" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FormularyEntry" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FuelGrade" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FuelPump" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "FuelTank" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "SalesRoute" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "SupplierCatalogueItem" ALTER COLUMN "updatedAt" DROP DEFAULT;
