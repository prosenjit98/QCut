-- Admin sign-in is email + password only (no authenticator app): drop the stored TOTP secrets.
ALTER TABLE "AdminUser" DROP COLUMN "totpSecretEnc";
