-- Email and password accounts for brands, agencies, screen owners, invited
-- government reviewers and the ORKIVA team, plus an outbox for the emails
-- the platform sends.
ALTER TABLE identities ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS identities_email_lower_idx ON identities (lower(email));

-- One-time links. Only a SHA-256 of each token is kept. A sign-up waits here
-- (with its details in payload) until its email is confirmed; only then is
-- the account created.
CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash text PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('signup', 'reset', 'invite')),
  email text NOT NULL,
  identity_id text REFERENCES identities(id) ON DELETE CASCADE,
  payload jsonb,
  failed_attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tokens_email_idx ON auth_tokens(lower(email), purpose);
CREATE INDEX IF NOT EXISTS auth_tokens_identity_idx ON auth_tokens(identity_id, purpose);

CREATE TABLE IF NOT EXISTS email_outbox (
  id uuid PRIMARY KEY,
  to_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  body_html text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS email_outbox_queue_idx ON email_outbox(status, next_attempt_at);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0006_password_accounts_and_email')
ON CONFLICT DO NOTHING;
