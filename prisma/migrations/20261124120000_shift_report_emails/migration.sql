-- Who gets the shift report by email when a till is closed (comma-separated). Null: no email.
ALTER TABLE "Business" ADD COLUMN "shiftReportEmails" TEXT;
