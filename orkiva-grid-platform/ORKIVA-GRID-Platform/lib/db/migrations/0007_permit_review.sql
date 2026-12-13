-- A government reviewer checks each screen's permit before ads can be booked on it.
-- Screens a reviewer registered themselves count as checked.
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS permit_review text NOT NULL DEFAULT 'pending';
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS permit_reviewed_at timestamptz;
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS permit_reviewed_by text;
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS permit_review_note text;
DO $$ BEGIN
  ALTER TABLE governance_screens ADD CONSTRAINT governance_screens_permit_review_check CHECK (permit_review IN ('pending','accepted','refused'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Staff sign-in codes: after the password, the ORKIVA team and government reviewers
-- enter a 6-digit code sent to their email. The code is kept as a one-time token.
ALTER TABLE auth_tokens DROP CONSTRAINT IF EXISTS auth_tokens_purpose_check;
ALTER TABLE auth_tokens ADD CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('signup', 'reset', 'invite', 'signin'));
