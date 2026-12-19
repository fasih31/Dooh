-- Customer management (CRM): only the extras people add by hand. Everything
-- else on a customer's page (who they are, bookings, money, support, company
-- checks) is read from the records that already exist, so nothing is copied.
--
-- owner_organization_id is whose list the customer is on: 'org-orkiva' for
-- the ORKIVA team's list of onboarded companies, or a screen owner's own
-- organization for the brands that booked its screens. Every read and write
-- filters on it, so one company never sees another company's notes.

-- Stage and tags per customer, one row per list.
CREATE TABLE IF NOT EXISTS crm_profiles (
  owner_organization_id text NOT NULL,
  customer_id text NOT NULL,
  stage text,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_organization_id, customer_id)
);
CREATE INDEX IF NOT EXISTS crm_profiles_stage_idx ON crm_profiles(owner_organization_id, stage);

-- The notes timeline: notes people write, and a line for each stage or tag change.
CREATE TABLE IF NOT EXISTS crm_notes (
  id text PRIMARY KEY,
  owner_organization_id text NOT NULL,
  customer_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('note', 'stage', 'tags')),
  body text NOT NULL,
  author_id text NOT NULL,
  author_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_notes_customer_idx ON crm_notes(owner_organization_id, customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_notes_recent_idx ON crm_notes(owner_organization_id, created_at DESC);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0021_customer_management')
ON CONFLICT DO NOTHING;
