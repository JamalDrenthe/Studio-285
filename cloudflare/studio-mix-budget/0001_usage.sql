CREATE TABLE IF NOT EXISTS studio_mix_month (
  month TEXT PRIMARY KEY NOT NULL,
  reserved_cents INTEGER NOT NULL CHECK (reserved_cents >= 0)
);
