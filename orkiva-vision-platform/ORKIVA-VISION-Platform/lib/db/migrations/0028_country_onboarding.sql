-- Country and city onboarding. The ORKIVA Super Admin adds countries, their
-- cities and the cities' areas under Admin settings, Countries, and the
-- platform follows each country's settings: currency, VAT, tax authority,
-- tax number rule, e-invoice scheme, who reviews ads, default fees and
-- payment methods. Bookings and invoices keep the currency and VAT they were
-- made with, so a change here only reaches new quotes.
--
-- The UAE, Saudi Arabia and Qatar, with every city and area the platform
-- already knew, are written by the server the first time it starts with an
-- empty table (artifacts/api-server/src/marketplace/country-seed.ts), so the
-- seed lives in one place. Every change is written to governance_actions.

CREATE TABLE IF NOT EXISTS orkiva_countries (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name_en text NOT NULL,
  name_ar text NOT NULL,
  status text NOT NULL CHECK (status IN ('live', 'pilot', 'off')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  time_zone text NOT NULL,
  vat_rate numeric(6, 4) NOT NULL CHECK (vat_rate >= 0 AND vat_rate <= 0.5),
  -- Tax authority, tax number rule, e-invoice scheme, invoice rules, who reviews,
  -- permit documents, fees, payment methods, data location, ORKIVA's legal entity, map box.
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orkiva_cities (
  id text PRIMARY KEY,
  country_code text NOT NULL REFERENCES orkiva_countries(code),
  name_en text NOT NULL,
  name_ar text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'off')),
  latitude double precision,
  longitude double precision,
  radius_km double precision,
  other_names text[] NOT NULL DEFAULT '{}',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS orkiva_cities_name_idx ON orkiva_cities(country_code, lower(name_en));

CREATE TABLE IF NOT EXISTS orkiva_areas (
  id text PRIMARY KEY,
  city_id text NOT NULL REFERENCES orkiva_cities(id),
  name_en text NOT NULL,
  name_ar text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'off')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS orkiva_areas_name_idx ON orkiva_areas(city_id, lower(name_en));

-- Screens may now be in any onboarded country, not only the first three: a two-letter code.
ALTER TABLE governance_screens DROP CONSTRAINT IF EXISTS governance_screens_country_check;
ALTER TABLE governance_screens ADD CONSTRAINT governance_screens_country_check CHECK (country ~ '^[A-Z]{2}$');

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0028_country_onboarding')
ON CONFLICT DO NOTHING;
