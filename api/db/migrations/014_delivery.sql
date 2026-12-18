-- Phase 5 and the stretch work (MULEGRAPH_2.0_PLAN.md, sections 5 and 15.5 to 15.7): case report PDFs,
-- push devices, account tags, appeals against holds, the payee check log and the shared mule indicator list.
-- Safe to run twice.
BEGIN;

-- The PDF of a case, encrypted like customer files. Its SHA-256 is also registered as evidence.
CREATE TABLE IF NOT EXISTS case_reports (
    id SERIAL PRIMARY KEY,
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    evidence_id INTEGER REFERENCES evidence(id),
    sha256 CHAR(64) NOT NULL,
    data BYTEA NOT NULL,
    iv BYTEA NOT NULL,
    auth_tag BYTEA NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phones that get push messages. A token belongs to whoever signed in on that phone last.
CREATE TABLE IF NOT EXISTS device_tokens (
    token VARCHAR(512) PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS account_tags (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100) NOT NULL,
    tag VARCHAR(20) NOT NULL CHECK (tag IN ('merchant', 'legit_collection', 'whitelisted')),
    reason TEXT NOT NULL,
    set_by INTEGER NOT NULL REFERENCES users(id),
    set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    UNIQUE (account_id, tag)
);

-- An account holder's objection to a hold, recorded by their bank's desk.
CREATE TABLE IF NOT EXISTS appeals (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(20) UNIQUE NOT NULL,
    action_id INTEGER NOT NULL REFERENCES action_requests(id),
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    account_id VARCHAR(100) NOT NULL,
    bank_org_id INTEGER NOT NULL REFERENCES organizations(id),
    reason TEXT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'released')),
    deadline TIMESTAMPTZ NOT NULL,
    filed_by INTEGER NOT NULL REFERENCES users(id),
    filed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by INTEGER REFERENCES users(id),
    decision_note TEXT,
    decided_at TIMESTAMPTZ,
    release_action_id INTEGER REFERENCES action_requests(id),
    overdue_notified_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_appeal_open ON appeals(action_id) WHERE status = 'open';

-- What the holder gave their bank to support the appeal, encrypted like other uploads.
CREATE TABLE IF NOT EXISTS appeal_files (
    id SERIAL PRIMARY KEY,
    appeal_id INTEGER NOT NULL REFERENCES appeals(id) ON DELETE CASCADE,
    file_name VARCHAR(100) NOT NULL,
    mime VARCHAR(40) NOT NULL,
    size INTEGER NOT NULL,
    sha256 CHAR(64) NOT NULL,
    iv BYTEA NOT NULL,
    auth_tag BYTEA NOT NULL,
    data BYTEA NOT NULL,
    uploaded_by INTEGER NOT NULL REFERENCES users(id),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE labels DROP CONSTRAINT IF EXISTS labels_source_check;
ALTER TABLE labels ADD CONSTRAINT labels_source_check CHECK (source IN ('case', 'dismiss', 'appeal'));

-- What a bank app asked and was told. The UPI ID itself is not kept.
CREATE TABLE IF NOT EXISTS payee_checks (
    id BIGSERIAL PRIMARY KEY,
    upi_hash CHAR(64) NOT NULL,
    result VARCHAR(10) NOT NULL,
    source VARCHAR(10) NOT NULL,      -- partner, customer
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- UPI IDs of accounts an investigation confirmed as mules, as salted hashes, shared between organisations.
CREATE TABLE IF NOT EXISTS mule_indicators (
    hash CHAR(64) NOT NULL,
    org_id INTEGER NOT NULL REFERENCES organizations(id),
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (hash, case_id)
);

COMMIT;
