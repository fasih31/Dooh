-- Security record, two-step sign-in, terms acceptance and personal-data requests.
-- Follows the UAE Information Assurance logging controls and the UAE personal
-- data law (Federal Decree-Law 45 of 2021): a durable record of sign-ins and
-- account changes, and a way for each person to get or erase their own data.

CREATE TABLE IF NOT EXISTS security_events (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL,
  actor_id text,
  organization_id text,
  request_id text,
  -- A keyed hash of the address, never the address itself.
  source text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS security_events_at_idx ON security_events (at DESC);
CREATE INDEX IF NOT EXISTS security_events_actor_idx ON security_events (actor_id, at DESC);
CREATE INDEX IF NOT EXISTS security_events_org_idx ON security_events (organization_id, at DESC);

ALTER TABLE identities ADD COLUMN IF NOT EXISTS signin_code_required boolean NOT NULL DEFAULT false;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS terms_version text;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0009_security_and_privacy')
ON CONFLICT DO NOTHING;
