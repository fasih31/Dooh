-- AI guardrails: the product, company and user layers (one record each) and the
-- log of blocked or warned AI requests, which holds what kind of thing was found
-- and never the text itself. Kept as marketplace records.
ALTER TABLE orkiva_records DROP CONSTRAINT IF EXISTS orkiva_records_kind_check;
ALTER TABLE orkiva_records ADD CONSTRAINT orkiva_records_kind_check
  CHECK (kind IN ('submission', 'alert', 'support', 'listing', 'booking', 'invoice', 'payout', 'setting', 'partner', 'study', 'audience', 'partner-order', 'identity-link', 'install', 'link', 'credit_note', 'company_check', 'screen_block', 'refund_request', 'screen_media', 'workflow', 'workflow_run', 'workflow_step', 'guardrail', 'guardrail_log'));

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0020_ai_guardrails')
ON CONFLICT DO NOTHING;
