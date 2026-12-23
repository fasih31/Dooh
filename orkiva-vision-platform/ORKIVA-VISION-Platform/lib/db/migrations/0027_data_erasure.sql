-- Running deletion requests. A request (deletion_requested_at, migration 0009) is carried out by the
-- erasure job (api-server/src/privacy/erasure.ts) once an ORKIVA Super Admin approves it, or by itself
-- when it falls due (ORKIVA_ERASURE_AFTER_DAYS after the request, 25 unless set otherwise).
--   deletion_approved_at / _by   when and by whom it was approved to run straight away
--   deletion_completed_at        when the person's data was removed; the identity row stays, under a
--                                pseudonym, so invoices and approval records that point to it keep working
ALTER TABLE identities ADD COLUMN IF NOT EXISTS deletion_approved_at timestamptz;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS deletion_approved_by text;
ALTER TABLE identities ADD COLUMN IF NOT EXISTS deletion_completed_at timestamptz;
CREATE INDEX IF NOT EXISTS identities_deletion_open_idx ON identities (deletion_requested_at)
  WHERE deletion_requested_at IS NOT NULL AND deletion_completed_at IS NULL;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0027_data_erasure')
ON CONFLICT DO NOTHING;
