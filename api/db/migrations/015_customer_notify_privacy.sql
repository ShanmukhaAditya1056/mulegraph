-- Customer module C6 and C7: notifications, messages to the bank about a report, consent and deletion requests.
-- Safe to run twice.
BEGIN;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email_updates BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS customer_notifications (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  ref VARCHAR(32),
  title VARCHAR(120) NOT NULL,
  body VARCHAR(500) NOT NULL,
  dedupe_key VARCHAR(80) NOT NULL,
  email_status VARCHAR(10) NOT NULL DEFAULT 'none' CHECK (email_status IN ('none', 'pending', 'sent', 'failed')),
  email_attempts INTEGER NOT NULL DEFAULT 0,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, dedupe_key)
);

CREATE TABLE IF NOT EXISTS report_messages (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  staff_user_id INTEGER REFERENCES users(id),  -- NULL: written by the customer
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_messages_complaint ON report_messages (complaint_id, id);

CREATE TABLE IF NOT EXISTS customer_consents (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind VARCHAR(30) NOT NULL,
  granted BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deletion_requests (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'refused')),
  note VARCHAR(500),
  decided_by INTEGER REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS deletion_requests_one_pending ON deletion_requests (customer_id) WHERE status = 'pending';
COMMIT;
