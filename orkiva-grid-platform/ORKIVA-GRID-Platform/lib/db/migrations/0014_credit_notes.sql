-- Credit notes: the tax document ORKIVA issues when it gives back money on a
-- paid invoice. Each one is kept as its own record and takes the next number in
-- the country's e-invoice chain, like an invoice.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link', 'credit_note'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0014_credit_notes')
ON CONFLICT DO NOTHING;
