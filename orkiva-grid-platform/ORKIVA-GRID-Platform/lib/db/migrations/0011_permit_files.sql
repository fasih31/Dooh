-- Each screen belongs to one country, so the right government office checks its permit.
-- Owners can attach the permit itself (PDF or photo); reviewers open it in their portal.
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT 'AE';
DO $$ BEGIN
  ALTER TABLE governance_screens ADD CONSTRAINT governance_screens_country_check CHECK (country IN ('AE','SA','QA'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS governance_permit_files (
  screen_id text PRIMARY KEY REFERENCES governance_screens(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg','image/webp')),
  sha256 text NOT NULL,
  size integer NOT NULL CHECK (size > 0 AND size <= 8388608),
  bytes bytea NOT NULL,
  uploaded_at timestamptz NOT NULL,
  uploaded_by text NOT NULL
);
CREATE INDEX IF NOT EXISTS governance_permit_files_sha256 ON governance_permit_files(sha256);

-- A UAE PASS account linked to an ORKIVA account, by the UUID UAE PASS gives (never by email alone after the first link).
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link'));
