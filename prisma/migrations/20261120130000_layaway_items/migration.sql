-- Layaway keeps what was laid away (at the agreed price), a due date, a note, and who opened it.
ALTER TABLE "Layaway" ADD COLUMN "items" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "dueDate" TIMESTAMP(3),
ADD COLUMN "note" TEXT,
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "createdById" TEXT;
