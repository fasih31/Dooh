-- Money-changing marketplace actions (paying or marking an invoice paid, credit notes,
-- refund requests and decisions, payouts and payout decisions, booking an ad) are kept
-- as 'idempotency' records, so a double press, a retry or a replay after a restart runs
-- the action once and answers every copy with the first result (VIS-02).
--
-- The kind check is widened by adding to the list that is there now, as 0023 does,
-- so a kind added by another migration is kept. Safe to run more than once.
DO $$
DECLARE
  current_check text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO current_check
  FROM pg_constraint
  WHERE conrelid = 'orkiva_records'::regclass AND conname = 'orkiva_records_kind_check';

  IF current_check IS NULL THEN
    RETURN;
  END IF;
  IF position('''idempotency''' IN current_check) > 0 THEN
    RETURN;
  END IF;
  IF position('ARRAY[' IN current_check) = 0 THEN
    RAISE EXCEPTION 'ORKIVA: orkiva_records_kind_check has an unexpected shape: %', current_check;
  END IF;

  EXECUTE 'ALTER TABLE orkiva_records DROP CONSTRAINT orkiva_records_kind_check';
  EXECUTE 'ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check '
    || replace(current_check, 'ARRAY[', 'ARRAY[''idempotency''::text, ');
END $$;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0026_idempotent_money_actions')
ON CONFLICT DO NOTHING;
