-- orkiva:no-transaction
-- Indexes for the reads that grow with the marketplace: plays on a screen in a period (results, and the check that a
-- play isn't counted twice), one brand's own approvals, and one owner's own bookings.
--
-- They are built CONCURRENTLY, so screens can go on reporting plays and brands can go on booking meanwhile. That
-- can't be done inside a transaction: the API runs each statement of this file on its own (the line "-- next" ends
-- one), and psql -f does so by default. Safe to run more than once.

-- A build that was cut short leaves an unusable index behind. It goes first, so it is made again.
DO $$
DECLARE broken text;
BEGIN
  FOR broken IN
    SELECT c.relname FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid
    WHERE NOT x.indisvalid AND c.relname IN ('governance_ledger_screen_time_idx', 'governance_approvals_creative_idx', 'orkiva_records_lines_idx')
  LOOP
    EXECUTE format('DROP INDEX %I', broken);
  END LOOP;
END $$;
-- next
CREATE INDEX CONCURRENTLY IF NOT EXISTS governance_ledger_screen_time_idx ON governance_ledger (screen_id, played_at);
-- next
CREATE INDEX CONCURRENTLY IF NOT EXISTS governance_approvals_creative_idx ON governance_approvals ((claims->>'creativeId'));
-- next
CREATE INDEX CONCURRENTLY IF NOT EXISTS orkiva_records_lines_idx ON orkiva_records USING gin ((data->'lines') jsonb_path_ops) WHERE kind IN ('booking', 'invoice');
-- next
-- Screens accepted since 0015 without their last accepted day: a renewal sent in must not stop what the permit still covers.
UPDATE governance_screens SET accepted_until = permit_expires_on WHERE permit_review = 'accepted' AND accepted_until IS NULL;
-- next
INSERT INTO orkiva_schema_migrations(version)
VALUES ('0030_faster_reads')
ON CONFLICT DO NOTHING;
