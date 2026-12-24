-- The security record (sign-ins, wrong codes, account and permission changes) can be added to, and
-- rows past the shortest keeping period can be removed by the clean-up job, but no row can be changed,
-- and a recent row can't be deleted, not even by the API's own database account. Someone who breaks in
-- through the website can't wipe out the trace of what they did. The API keeps rows for
-- ORKIVA_SECURITY_LOG_DAYS (one year unless set, never less than 30 days), so the clean-up still works.
CREATE OR REPLACE FUNCTION orkiva_security_record_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.at < now() - interval '30 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ORKIVA: the security record can only be added to; rows are removed only after 30 days'
    USING ERRCODE = 'insufficient_privilege';
END $$;

DROP TRIGGER IF EXISTS security_events_protected ON security_events;
CREATE TRIGGER security_events_protected BEFORE UPDATE OR DELETE ON security_events
  FOR EACH ROW EXECUTE FUNCTION orkiva_security_record_guard();
DROP TRIGGER IF EXISTS security_events_no_truncate ON security_events;
CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON security_events
  FOR EACH STATEMENT EXECUTE FUNCTION orkiva_refuse_change();

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0029_security_record_protected')
ON CONFLICT DO NOTHING;
