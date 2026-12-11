DO $$ BEGIN
  CREATE TYPE organization_status AS ENUM ('pending', 'active', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE campaign_status AS ENUM ('draft', 'pending_approval', 'approved', 'reserved', 'live', 'paused', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS organizations (
  id text PRIMARY KEY, name text NOT NULL, slug text NOT NULL UNIQUE, kind text NOT NULL,
  status organization_status NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS identities (
  id text PRIMARY KEY, oidc_subject text UNIQUE, email text NOT NULL UNIQUE, display_name text NOT NULL,
  status text NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS memberships (
  organization_id text NOT NULL REFERENCES organizations(id), identity_id text NOT NULL REFERENCES identities(id),
  portal text NOT NULL, role text NOT NULL, profile text NOT NULL, status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, identity_id, portal)
);
CREATE INDEX IF NOT EXISTS memberships_identity_idx ON memberships(identity_id);
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY, identity_id text NOT NULL REFERENCES identities(id), organization_id text NOT NULL REFERENCES organizations(id),
  active_portal text NOT NULL, auth_time timestamptz NOT NULL, last_seen_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS sessions_identity_idx ON sessions(identity_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS inventory_sites (
  id text PRIMARY KEY, publisher_organization_id text NOT NULL REFERENCES organizations(id), name text NOT NULL, venue text NOT NULL,
  location text NOT NULL, category text NOT NULL, image_url text, status text NOT NULL DEFAULT 'verification_pending', score integer,
  uptime numeric(5,2), footfall integer, cpm numeric(12,2), orientation text, resolution text, latitude numeric(10,7), longitude numeric(10,7),
  available_slots integer NOT NULL DEFAULT 0, next_window text, verified boolean NOT NULL DEFAULT false,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb, published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_sites_publisher_idx ON inventory_sites(publisher_organization_id);
CREATE INDEX IF NOT EXISTS inventory_sites_public_idx ON inventory_sites(verified, published_at);
CREATE TABLE IF NOT EXISTS campaigns (
  id text PRIMARY KEY, advertiser_organization_id text NOT NULL REFERENCES organizations(id), agency_organization_id text REFERENCES organizations(id),
  name text NOT NULL, objective text NOT NULL, market text NOT NULL, status campaign_status NOT NULL DEFAULT 'draft',
  budget numeric(14,2) NOT NULL, spent numeric(14,2) NOT NULL DEFAULT 0, reach integer NOT NULL DEFAULT 0, progress integer NOT NULL DEFAULT 0,
  start_at timestamptz, end_at timestamptz, evidence_status text NOT NULL DEFAULT 'pending', created_by text NOT NULL REFERENCES identities(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaigns_advertiser_idx ON campaigns(advertiser_organization_id);
CREATE INDEX IF NOT EXISTS campaigns_agency_idx ON campaigns(agency_organization_id);
CREATE TABLE IF NOT EXISTS campaign_inventory (
  campaign_id text NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, site_id text NOT NULL REFERENCES inventory_sites(id),
  allocation_percent integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(campaign_id, site_id)
);
CREATE TABLE IF NOT EXISTS approvals (
  id text PRIMARY KEY, organization_id text NOT NULL REFERENCES organizations(id), campaign_id text NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  type text NOT NULL, status text NOT NULL DEFAULT 'pending', requested_by text NOT NULL REFERENCES identities(id), decided_by text REFERENCES identities(id),
  decision_note text, created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS approvals_campaign_idx ON approvals(campaign_id, status);
CREATE TABLE IF NOT EXISTS bookings (
  id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), publisher_organization_id text NOT NULL REFERENCES organizations(id),
  status text NOT NULL DEFAULT 'reserved', amount numeric(14,2) NOT NULL, start_at timestamptz, end_at timestamptz,
  activated_by text REFERENCES identities(id), activated_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bookings_campaign_idx ON bookings(campaign_id);
CREATE INDEX IF NOT EXISTS bookings_publisher_idx ON bookings(publisher_organization_id);
CREATE TABLE IF NOT EXISTS evidence_events (
  id text PRIMARY KEY, organization_id text NOT NULL REFERENCES organizations(id), campaign_id text NOT NULL REFERENCES campaigns(id),
  booking_id text REFERENCES bookings(id), type text NOT NULL, provider text NOT NULL, status text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb, observed_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evidence_campaign_idx ON evidence_events(campaign_id, observed_at);
CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY, organization_id text NOT NULL REFERENCES organizations(id), actor_identity_id text NOT NULL REFERENCES identities(id),
  action text NOT NULL, resource_type text NOT NULL, resource_id text NOT NULL, outcome text NOT NULL, correlation_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_org_time_idx ON audit_events(organization_id, occurred_at DESC);
CREATE TABLE IF NOT EXISTS contact_requests (
  id uuid PRIMARY KEY, name text NOT NULL, email text NOT NULL, organization text NOT NULL, role text, market text,
  message text NOT NULL, status text NOT NULL DEFAULT 'new', source text NOT NULL DEFAULT 'public-site', correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_requests_status_time_idx ON contact_requests(status, created_at DESC);
CREATE TABLE IF NOT EXISTS tenant_state_snapshots (
  environment text NOT NULL, namespace text NOT NULL, organization_id text NOT NULL, version integer NOT NULL DEFAULT 1,
  state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(environment, namespace, organization_id)
);

CREATE TABLE IF NOT EXISTS orkiva_schema_migrations (
  version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orkiva_environment_registry (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  environment text NOT NULL CHECK (environment IN ('production', 'demo')),
  claimed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO orkiva_schema_migrations(version) VALUES ('0001_production_foundation') ON CONFLICT DO NOTHING;
