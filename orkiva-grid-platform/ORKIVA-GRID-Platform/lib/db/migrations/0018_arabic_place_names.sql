-- Arabic names for screens: the owner's own Arabic for the screen's name, its
-- area and its venue or address, shown on Arabic pages. All optional; empty
-- means the English is shown (or, for areas, ORKIVA's built-in Arabic).
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS area_ar text;
ALTER TABLE governance_screens ADD COLUMN IF NOT EXISTS venue_ar text;

INSERT INTO orkiva_schema_migrations(version)
VALUES ('0018_arabic_place_names')
ON CONFLICT DO NOTHING;
