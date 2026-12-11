-- Local venue screens, the easy AED buy flow, and proof/trust records.
-- Money is stored in fils (1 AED = 100 fils) as bigint so fee arithmetic is exact.

CREATE TABLE IF NOT EXISTS venues (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  name_ar text,
  venue_type text NOT NULL CHECK (venue_type IN ('gym', 'cafe', 'clinic', 'coworking', 'salon', 'restaurant', 'retail', 'hotel', 'other')),
  area text NOT NULL,
  address text NOT NULL,
  contact_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text,
  preferred_language text NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'ar')),
  weekly_visitors integer NOT NULL DEFAULT 0 CHECK (weekly_visitors >= 0),
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
  review_note text,
  created_by text NOT NULL REFERENCES identities(id),
  reviewed_by text REFERENCES identities(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS venues_org_idx ON venues(organization_id);
CREATE INDEX IF NOT EXISTS venues_status_idx ON venues(status, created_at DESC);

CREATE TABLE IF NOT EXISTS venue_screens (
  id text PRIMARY KEY,
  venue_id text NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  placement text NOT NULL,
  orientation text NOT NULL CHECK (orientation IN ('landscape', 'portrait')),
  resolution text NOT NULL,
  size_inches integer NOT NULL CHECK (size_inches BETWEEN 10 AND 400),
  daily_impressions integer NOT NULL CHECK (daily_impressions >= 0),
  operating_hours text NOT NULL,
  audience_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  has_audio boolean NOT NULL DEFAULT false,
  latitude numeric(10,7),
  longitude numeric(10,7),
  photo_url text,
  weekly_price_fils bigint NOT NULL CHECK (weekly_price_fils >= 0),
  passport jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'listed', 'paused')),
  player_token_hash text UNIQUE,
  listed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS venue_screens_venue_idx ON venue_screens(venue_id);
CREATE INDEX IF NOT EXISTS venue_screens_listed_idx ON venue_screens(status, listed_at DESC);

CREATE TABLE IF NOT EXISTS screen_availability (
  screen_id text NOT NULL REFERENCES venue_screens(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  status text NOT NULL CHECK (status IN ('available', 'blocked', 'booked')),
  order_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (screen_id, week_start)
);

CREATE TABLE IF NOT EXISTS buy_orders (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  created_by text NOT NULL REFERENCES identities(id),
  source text NOT NULL DEFAULT 'self_serve' CHECK (source IN ('self_serve', 'ai_proposal')),
  package_id text NOT NULL,
  screen_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  start_week date NOT NULL,
  weeks integer NOT NULL CHECK (weeks BETWEEN 1 AND 52),
  creative jsonb NOT NULL,
  fees jsonb NOT NULL,
  total_fils bigint NOT NULL CHECK (total_fils >= 0),
  currency text NOT NULL DEFAULT 'AED' CHECK (currency = 'AED'),
  status text NOT NULL DEFAULT 'quoted' CHECK (status IN ('quoted', 'awaiting_approval', 'approved', 'declined', 'confirmed', 'cancelled')),
  approved_by_label text,
  approved_via text,
  approved_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS buy_orders_org_idx ON buy_orders(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS approval_links (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES buy_orders(id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES organizations(id),
  token_hash text NOT NULL UNIQUE,
  channel text NOT NULL DEFAULT 'whatsapp',
  recipient_masked text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('en', 'ar')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'expired', 'superseded')),
  expires_at timestamptz NOT NULL,
  decided_at timestamptz,
  decided_by_label text,
  created_by text NOT NULL REFERENCES identities(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS approval_links_order_idx ON approval_links(order_id, created_at DESC);

-- Messages are recorded here and handed to a pluggable provider. The default
-- provider only records them (status 'recorded'); nothing is sent.
CREATE TABLE IF NOT EXISTS message_outbox (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  channel text NOT NULL,
  provider text NOT NULL,
  recipient_masked text NOT NULL,
  locale text NOT NULL,
  body text NOT NULL,
  related_type text NOT NULL,
  related_id text NOT NULL,
  status text NOT NULL,
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_outbox_related_idx ON message_outbox(related_type, related_id);

CREATE TABLE IF NOT EXISTS play_receipts (
  id text PRIMARY KEY,
  screen_id text NOT NULL REFERENCES venue_screens(id),
  order_id text NOT NULL REFERENCES buy_orders(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  publisher_organization_id text NOT NULL REFERENCES organizations(id),
  creative_id text NOT NULL,
  player_id text NOT NULL,
  played_at timestamptz NOT NULL,
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 1000 AND 600000),
  nonce text NOT NULL,
  previous_signature text,
  key_id text NOT NULL,
  algorithm text NOT NULL DEFAULT 'HMAC-SHA256',
  signature text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (screen_id, nonce)
);
CREATE INDEX IF NOT EXISTS play_receipts_order_idx ON play_receipts(order_id, played_at);
CREATE INDEX IF NOT EXISTS play_receipts_screen_idx ON play_receipts(screen_id, received_at DESC);

CREATE TABLE IF NOT EXISTS ai_purchase_proposals (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organizations(id),
  requested_by text NOT NULL, -- label of the person who asked
  recommender text NOT NULL,
  brief jsonb NOT NULL,
  recommendation jsonb NOT NULL,
  total_fils bigint NOT NULL CHECK (total_fils >= 0),
  status text NOT NULL DEFAULT 'awaiting_human_approval' CHECK (status IN ('awaiting_human_approval', 'approved', 'rejected', 'executed')),
  decided_by text, -- label of the person who approved or rejected
  decided_at timestamptz,
  decision_note text,
  executed_order_id text REFERENCES buy_orders(id),
  executed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_purchase_proposals_org_idx ON ai_purchase_proposals(organization_id, created_at DESC);

-- Append-only, hash-chained audit trail. Each row's hash covers its content and
-- the previous row's hash, so any edit or deletion breaks verification.
CREATE TABLE IF NOT EXISTS trust_audit_log (
  seq bigint PRIMARY KEY,
  id text NOT NULL UNIQUE,
  organization_id text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('human', 'ai', 'device', 'approval_link', 'system')),
  actor_id text NOT NULL,
  actor_label text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL,
  previous_hash text NOT NULL,
  hash text NOT NULL
);
CREATE INDEX IF NOT EXISTS trust_audit_log_org_idx ON trust_audit_log(organization_id, seq DESC);
CREATE INDEX IF NOT EXISTS trust_audit_log_resource_idx ON trust_audit_log(resource_type, resource_id, seq);

CREATE OR REPLACE FUNCTION trust_audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'trust_audit_log is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trust_audit_log_no_update ON trust_audit_log;
CREATE TRIGGER trust_audit_log_no_update BEFORE UPDATE OR DELETE ON trust_audit_log
  FOR EACH ROW EXECUTE FUNCTION trust_audit_log_append_only();

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0003_local_venues_buy_trust')
ON CONFLICT DO NOTHING;
