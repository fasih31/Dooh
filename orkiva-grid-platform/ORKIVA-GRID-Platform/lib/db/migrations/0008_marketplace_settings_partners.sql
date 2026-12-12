-- Commission settings, programmatic partners, footfall studies and audience
-- counts join the marketplace records, with one index row per partner order
-- so a retried order is never booked twice. Same table, more kinds.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0008_marketplace_settings_partners')
ON CONFLICT DO NOTHING;
