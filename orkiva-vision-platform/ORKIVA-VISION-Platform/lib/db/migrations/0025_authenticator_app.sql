-- Sign-in with an authenticator app (TOTP, RFC 6238), in place of the emailed code.
--   totp_secret          the app's key, sealed with AES-256-GCM (ORKIVA_TOTP_KEY); never stored in plain form
--   totp_enabled_at      when the person turned the app on; null when it is off
--   totp_last_step       the newest 30-second step a code was accepted for, so a code works once
--   totp_recovery_hashes SHA-256 of each unused one-time recovery code; the codes themselves are shown once
--   totp_pending_*       a new key waiting for its first code during setup (sealed too)

ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_secret text;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_last_step bigint;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_recovery_hashes text[] NOT NULL DEFAULT '{}';
ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_pending_secret text;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS totp_pending_at timestamptz;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0025_authenticator_app')
ON CONFLICT DO NOTHING;
