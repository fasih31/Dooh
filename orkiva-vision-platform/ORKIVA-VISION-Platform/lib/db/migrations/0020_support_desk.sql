-- The support desk: the ORKIVA team can mark a message from the website's contact
-- form as handled, leave a note for the rest of the team, and move it into the
-- support inbox as a ticket. Tickets themselves are marketplace records ('support'),
-- whose status, priority and assignee live in the record, so they need no change here.
ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS handled_at timestamptz;
ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS handled_by text;
ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS ticket_id text;
CREATE INDEX IF NOT EXISTS contact_requests_time_idx ON contact_requests(created_at DESC);

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0020_support_desk')
ON CONFLICT DO NOTHING;
