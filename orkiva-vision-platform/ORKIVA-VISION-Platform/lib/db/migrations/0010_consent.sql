-- Consent the person gave: news and offers by email (off unless they ticked it), with when they last changed it.
alter table identities add column if not exists marketing_emails boolean not null default false;
alter table identities add column if not exists marketing_emails_at timestamptz;
