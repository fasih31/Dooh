-- Bookings, invoices, payouts and screen listings join the marketplace
-- records. Same table, more kinds.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0005_marketplace_commerce')
ON CONFLICT DO NOTHING;
