-- Most a cashier may discount a sale without a manager (percent). Null: no limit.
ALTER TABLE "Business" ADD COLUMN "maxCashierDiscountPct" DOUBLE PRECISION;
