-- Customer scam reports (MULEGRAPH_2.0_PLAN.md section 17). A customer files a report and leaves; the bank's desk
-- verifies it. A customer report is a complaint at trust level L0 until a person verifies it. Safe to run twice.
BEGIN;

-- Reports from customers have no staff reporter.
ALTER TABLE complaints ALTER COLUMN reported_by DROP NOT NULL;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'customer'));
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id);
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS claim JSONB;                       -- what the customer typed, as typed
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS match_status VARCHAR(12) NOT NULL DEFAULT 'not_checked'
    CHECK (match_status IN ('matched', 'partial', 'unmatched', 'not_checked'));    -- a hint for the reviewer, never trust
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS review_status VARCHAR(10) NOT NULL DEFAULT 'verified'
    CHECK (review_status IN ('submitted', 'verified', 'rejected'));
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id);
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS review_note TEXT;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS ip_hash CHAR(64);
ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaints_reporter_present;
ALTER TABLE complaints ADD CONSTRAINT complaints_reporter_present CHECK (reported_by IS NOT NULL OR customer_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_complaints_customer_idem ON complaints(customer_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_complaints_customer ON complaints(customer_id, reported_at DESC);

-- Too many rejected reports pause a customer until a supervisor clears them.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS reports_rejected INTEGER NOT NULL DEFAULT 0;

-- Screenshots and PDFs. Stored encrypted (AES-256-GCM); the key is never in the database.
CREATE TABLE IF NOT EXISTS report_evidence (
    id SERIAL PRIMARY KEY,
    complaint_id INTEGER NOT NULL REFERENCES complaints(id),
    file_name VARCHAR(120) NOT NULL,
    mime VARCHAR(30) NOT NULL,                -- decided from the file's bytes, not from what the browser said
    size INTEGER NOT NULL,
    sha256 CHAR(64) NOT NULL,                 -- of the original file
    iv BYTEA NOT NULL,
    auth_tag BYTEA NOT NULL,
    data BYTEA NOT NULL,                      -- ciphertext
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_evidence_complaint ON report_evidence(complaint_id);

-- Who opened which file, when. Rows can be added, never changed.
CREATE TABLE IF NOT EXISTS report_evidence_views (
    id BIGSERIAL PRIMARY KEY,
    evidence_id INTEGER NOT NULL REFERENCES report_evidence(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_report_evidence_views_append_only ON report_evidence_views;
CREATE TRIGGER trg_report_evidence_views_append_only BEFORE UPDATE OR DELETE ON report_evidence_views
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

COMMIT;
