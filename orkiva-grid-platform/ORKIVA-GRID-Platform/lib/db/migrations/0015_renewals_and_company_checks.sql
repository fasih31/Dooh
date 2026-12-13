-- Permit renewals and company checks.
--
-- accepted_until is the last day of the most recently accepted permit. When an
-- owner sends a renewed permit, the new one waits for the reviewer, and the
-- screen stays bookable until the old accepted permit ends.
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS accepted_until date;
UPDATE governance_screens SET accepted_until = permit_expires_on
  WHERE permit_review = 'accepted' AND accepted_until IS NULL;

-- A company check is a brand's or screen owner's trade licence or commercial
-- registration, which the ORKIVA team checks before the first ad or payout.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link', 'credit_note', 'company_check'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0015_renewals_and_company_checks')
ON CONFLICT DO NOTHING;
