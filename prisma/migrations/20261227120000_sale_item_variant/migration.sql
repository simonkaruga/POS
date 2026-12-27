-- The variant (size, colour) a sale line was for, so its stock and reports go by variant.
ALTER TABLE "SaleItem" ADD COLUMN "variantId" TEXT;
CREATE INDEX "SaleItem_variantId_idx" ON "SaleItem"("variantId");
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ItemVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Per-variant stock is read by variant and store.
CREATE INDEX IF NOT EXISTS "InventoryMovement_variantId_storeId_idx" ON "InventoryMovement"("variantId", "storeId");
