-- The play record, the regulator's actions, the audit trail and the proof-of-play
-- evidence can only be added to. Nobody can change or delete a row, not even
-- the API's own database account, so a break-in through the website cannot
-- rewrite history. A database administrator would have to remove this trigger
-- on purpose first, and that shows up in the database's own logs.
CREATE OR REPLACE FUNCTION orkiva_refuse_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ORKIVA: rows in % can only be added, never changed or deleted', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['governance_ledger', 'governance_actions', 'audit_events', 'evidence_events'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION orkiva_refuse_change()', t || '_append_only', t);
  END LOOP;
END $$;

