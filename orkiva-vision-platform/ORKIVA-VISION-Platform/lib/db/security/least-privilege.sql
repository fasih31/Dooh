-- ORKIVA VISION: database lock-down
--
-- Run once as the database owner (the account that ran the migrations), with psql:
--   psql "$OWNER_DATABASE_URL" -v app_password="'a-long-random-password'" -f least-privilege.sql
-- Then set the API's DATABASE_URL to the orkiva_app account, with sslmode=require,
-- and set ORKIVA_DB_STRICT=true so the API refuses to start with a more powerful account.
--
-- What it does:
--   * makes orkiva_app, an account that can only read and write rows the API uses;
--   * stops everyone else (PUBLIC) from connecting or creating anything;
--   * keeps the play record, regulator actions, audit trail and evidence add-only
--     (migration 0012 also enforces this with triggers);
--   * the migration owner stays separate and is used only for upgrades, never by the website.
-- The database itself must also be closed to the internet: allow connections only
-- from the API server's address in the hosting company's firewall.

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orkiva_app') THEN
    CREATE ROLE orkiva_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 40;
  END IF;
END $$;
ALTER ROLE orkiva_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :app_password;
-- Long-running or runaway queries are stopped.
ALTER ROLE orkiva_app SET statement_timeout = '30s';
ALTER ROLE orkiva_app SET idle_in_transaction_session_timeout = '60s';

-- Nobody connects or creates objects unless granted.
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO orkiva_app', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO orkiva_app;

-- Rows only: no CREATE, DROP, ALTER, TRUNCATE or triggers.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO orkiva_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO orkiva_app;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM orkiva_app;

-- Add-only tables: no changes or deletions.
REVOKE UPDATE, DELETE ON governance_ledger, governance_actions, audit_events, evidence_events, orkiva_proof_photos, orkiva_link_scans FROM orkiva_app;
-- Upgrade bookkeeping is read-only to the website.
REVOKE INSERT, UPDATE, DELETE ON orkiva_schema_migrations FROM orkiva_app;

-- Tables made by later migrations get the same rights.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO orkiva_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO orkiva_app;

-- Check: this should list orkiva_app with every column false.
SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'orkiva_app';
