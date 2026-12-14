-- Workflows: each company's own sign-off steps and alerts, the log of each time
-- one ran, and the sign-offs waiting for a person. All kept as marketplace records.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link', 'credit_note', 'company_check', 'screen_block', 'refund_request', 'screen_media', 'workflow', 'workflow_run', 'workflow_step'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0019_workflows')
ON CONFLICT DO NOTHING;
