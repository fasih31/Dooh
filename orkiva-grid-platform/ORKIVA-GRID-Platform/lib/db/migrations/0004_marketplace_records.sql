-- Small records for the simple marketplace: ad submissions waiting for the
-- regulator, emergency messages, support questions. Each record is one JSON
-- document with the few fields that lists filter on pulled out as columns.
CREATE TABLE IF NOT EXISTS orkiva_records (
  kind text NOT NULL CHECK (kind IN ('submission', 'alert', 'support')),
  id text NOT NULL,
  organization_id text NOT NULL,
  status text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS orkiva_records_list_idx ON orkiva_records(kind, status, created_at DESC);
CREATE INDEX IF NOT EXISTS orkiva_records_org_idx ON orkiva_records(kind, organization_id, created_at DESC);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0004_marketplace_records')
ON CONFLICT DO NOTHING;
