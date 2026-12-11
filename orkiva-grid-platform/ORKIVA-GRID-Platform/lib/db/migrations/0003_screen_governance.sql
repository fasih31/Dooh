-- Screen governance: national screen registry, signed approvals, the
-- proof-of-play chain and the regulator's action log.

CREATE TABLE IF NOT EXISTS governance_screens (
  id text PRIMARY KEY,
  name text NOT NULL,
  area text NOT NULL,
  venue text NOT NULL,
  owner_organization_id text NOT NULL,
  owner_organization_name text NOT NULL,
  permit_ref text,
  permit_expires_on date,
  device_secret_hash text NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  registered_by text NOT NULL,
  last_seen_at timestamptz,
  last_report jsonb
);

CREATE TABLE IF NOT EXISTS governance_creatives (
  id text PRIMARY KEY,
  title text NOT NULL,
  mime text NOT NULL,
  sha256 text NOT NULL,
  bytes bytea NOT NULL,
  organization_id text NOT NULL,
  uploaded_by text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS governance_approvals (
  tid text PRIMARY KEY,
  token text NOT NULL,
  claims jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'pulled')),
  issued_by text NOT NULL,
  issued_at timestamptz NOT NULL,
  pulled_by text,
  pulled_at timestamptz,
  pull_reason text
);
CREATE INDEX IF NOT EXISTS governance_approvals_status_idx ON governance_approvals(status, issued_at DESC);
-- Each screen looks up the approvals that name it every 30 seconds.
CREATE INDEX IF NOT EXISTS governance_approvals_screens_idx ON governance_approvals USING gin ((claims->'screens'));

-- Times are stored as the exact ISO text that was hashed, so the chain can be re-checked byte for byte.
CREATE TABLE IF NOT EXISTS governance_ledger (
  seq bigint PRIMARY KEY,
  screen_id text NOT NULL,
  tid text,
  creative_sha256 text NOT NULL,
  played_at text NOT NULL,
  duration_ms integer NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('played', 'violation')),
  reason text,
  recorded_at text NOT NULL,
  prev_hash text NOT NULL,
  hash text NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS governance_ledger_screen_idx ON governance_ledger(screen_id, seq DESC);
CREATE INDEX IF NOT EXISTS governance_ledger_tid_idx ON governance_ledger(tid, seq DESC);

-- The record is append-only: block updates and deletes at the database level.
CREATE OR REPLACE FUNCTION governance_ledger_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'governance_ledger is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS governance_ledger_no_change ON governance_ledger;
CREATE TRIGGER governance_ledger_no_change BEFORE UPDATE OR DELETE ON governance_ledger
  FOR EACH ROW EXECUTE FUNCTION governance_ledger_append_only();

CREATE TABLE IF NOT EXISTS governance_actions (
  id text PRIMARY KEY,
  actor_id text NOT NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  subject text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS governance_actions_time_idx ON governance_actions(at DESC);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0003_screen_governance')
ON CONFLICT DO NOTHING;
