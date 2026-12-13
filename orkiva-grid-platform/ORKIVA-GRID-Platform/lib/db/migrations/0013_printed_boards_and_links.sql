-- Printed billboards and tracked links.
--
-- * install: one printed board in one booking, from print to poster up to poster down.
-- * link: a short link and QR code for one ad on one screen.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link'));

-- Photos that prove a printed poster went up or came down. A photo is kept as
-- it was sent; the same photo can't prove two jobs.
CREATE TABLE IF NOT EXISTS orkiva_proof_photos (
  id text PRIMARY KEY,
  install_id text NOT NULL,
  step text NOT NULL CHECK (step IN ('up', 'down')),
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp')),
  sha256 text NOT NULL UNIQUE,
  size integer NOT NULL CHECK (size > 0 AND size <= 8388608),
  bytes bytea NOT NULL,
  uploaded_at timestamptz NOT NULL,
  uploaded_by text NOT NULL
);
CREATE INDEX IF NOT EXISTS orkiva_proof_photos_install ON orkiva_proof_photos(install_id);

-- One row per counted scan or tap of a short link. No address is kept: the
-- visitor value is a one-way hash that changes every day, used only to count
-- the same phone once.
CREATE TABLE IF NOT EXISTS orkiva_link_scans (
  id bigserial PRIMARY KEY,
  code text NOT NULL,
  submission_id text NOT NULL,
  screen_id text NOT NULL,
  visitor text NOT NULL,
  scanned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orkiva_link_scans_code ON orkiva_link_scans(code, scanned_at);
CREATE INDEX IF NOT EXISTS orkiva_link_scans_submission ON orkiva_link_scans(submission_id, scanned_at);

-- Both are records of what happened, so like the play record they can only be added to.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orkiva_proof_photos', 'orkiva_link_scans'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION orkiva_refuse_change()', t || '_append_only', t);
  END LOOP;
END $$;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0013_printed_boards_and_links')
ON CONFLICT DO NOTHING;
