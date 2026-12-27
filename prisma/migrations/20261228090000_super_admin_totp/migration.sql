-- Authenticator-app (TOTP) codes for super-admin sign-in.
ALTER TABLE "SuperAdmin" ADD COLUMN "totpSecret" TEXT;
ALTER TABLE "SuperAdmin" ADD COLUMN "totpEnabled" BOOLEAN NOT NULL DEFAULT false;
