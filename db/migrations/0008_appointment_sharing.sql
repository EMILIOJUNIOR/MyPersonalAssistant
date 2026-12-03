ALTER TABLE tenant_preferences ADD COLUMN telegram_username TEXT;
ALTER TABLE tenant_preferences ADD COLUMN telegram_first_name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_preferences_username
  ON tenant_preferences (lower(telegram_username))
  WHERE telegram_username IS NOT NULL;

CREATE TABLE IF NOT EXISTS appointment_shares (
  id                     TEXT PRIMARY KEY,
  appointment_id         TEXT NOT NULL,
  from_tenant_id         TEXT NOT NULL,
  to_tenant_id           TEXT NOT NULL,
  from_name              TEXT NOT NULL,
  to_name                TEXT NOT NULL,
  title                  TEXT NOT NULL,
  start_at               TEXT NOT NULL,
  end_at                 TEXT NOT NULL,
  location               TEXT,
  notes                  TEXT,
  status                 TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_appointment_id TEXT,
  created_at             TEXT NOT NULL,
  responded_at           TEXT,
  updated_at             TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_appointment_shares_to
  ON appointment_shares (to_tenant_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_appointment_shares_from
  ON appointment_shares (from_tenant_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointment_shares_pending
  ON appointment_shares (appointment_id, to_tenant_id)
  WHERE status = 'pending';
