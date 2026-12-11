CREATE TABLE IF NOT EXISTS ai_plans (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  created_by text NOT NULL REFERENCES identities(id),
  status text NOT NULL CHECK (status IN ('draft', 'generated', 'approved', 'archived')),
  brief jsonb NOT NULL,
  plan jsonb,
  approved_by text REFERENCES identities(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_plans_org_time_idx ON ai_plans(organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS user_preferences (
  identity_id text NOT NULL REFERENCES identities(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (identity_id, organization_id)
);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0002_plans_and_preferences')
ON CONFLICT DO NOTHING;
