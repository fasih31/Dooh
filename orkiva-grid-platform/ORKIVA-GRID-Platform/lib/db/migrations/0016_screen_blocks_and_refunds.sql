-- Closed days on a screen's availability calendar, and brands' refund requests.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link', 'credit_note', 'company_check', 'screen_block', 'refund_request'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0016_screen_blocks_and_refunds')
ON CONFLICT DO NOTHING;
