-- Custom deal requests from the public pricing page (runs after 0022, which rewrites the kind list), kept as marketplace records
-- of kind 'deal_request'. The pricing page itself is a 'setting' record, so it
-- needs no change here.
--
-- The kind check is widened by adding to the list that is there now, rather
-- than writing the whole list again, so a kind added by another migration is
-- kept whichever of the two runs first. Safe to run more than once.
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
  IF position('''deal_request''' IN current_check) > 0 THEN
    RETURN;
  END IF;
  IF position('ARRAY[' IN current_check) = 0 THEN
    RAISE EXCEPTION 'ORKIVA: orkiva_records_kind_check has an unexpected shape: %', current_check;
  END IF;

  EXECUTE 'ALTER TABLE orkiva_records DROP CONSTRAINT orkiva_records_kind_check';
  EXECUTE 'ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check '
    || replace(current_check, 'ARRAY[', 'ARRAY[''deal_request''::text, ');
END $$;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0023_custom_deal_requests')
ON CONFLICT DO NOTHING;
