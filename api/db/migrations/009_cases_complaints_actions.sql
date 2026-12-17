-- Phase 3 (MULEGRAPH_2.0_PLAN.md, sections 3, 7, 8 and 15): alert triage, the case lifecycle,
-- complaints with trust levels, bank action requests with maker-checker, evidence custody and labels.
-- Safe to run twice.
BEGIN;

-- ---------------------------------------------------------------- cases
-- status becomes the state machine of section 8: new, triage, investigating, escalated,
-- action_pending, action_taken, closed. Old values ('Open', 'In Progress', 'Closed') are mapped.
ALTER TABLE incidents ALTER COLUMN status SET DEFAULT 'new';
UPDATE incidents SET status = CASE LOWER(status)
    WHEN 'open' THEN 'new' WHEN 'in progress' THEN 'investigating' WHEN 'closed' THEN 'closed' ELSE LOWER(status) END
 WHERE status NOT IN ('new', 'triage', 'investigating', 'escalated', 'action_pending', 'action_taken', 'closed');
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_status_check;
ALTER TABLE incidents ADD CONSTRAINT incidents_status_check
    CHECK (status IN ('new', 'triage', 'investigating', 'escalated', 'action_pending', 'action_taken', 'closed'));
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS owner INTEGER REFERENCES users(id);
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS priority VARCHAR(10) NOT NULL DEFAULT 'Medium'
    CHECK (priority IN ('Low', 'Medium', 'High'));
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS sla_due_at TIMESTAMPTZ;       -- first action due
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS first_action_at TIMESTAMPTZ;  -- set when the case leaves "new"
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS disposition VARCHAR(30);
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS closed_by INTEGER REFERENCES users(id);
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_disposition_check;
ALTER TABLE incidents ADD CONSTRAINT incidents_disposition_check CHECK (disposition IN
    ('confirmed_mule', 'unwitting_mule', 'victim_account', 'false_positive', 'insufficient_evidence', 'commercial_dispute'));
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_closed_needs_disposition;
ALTER TABLE incidents ADD CONSTRAINT incidents_closed_needs_disposition CHECK (status <> 'closed' OR disposition IS NOT NULL) NOT VALID;
UPDATE incidents SET owner = created_by WHERE owner IS NULL;
CREATE INDEX IF NOT EXISTS idx_incidents_owner ON incidents(owner);

-- Everything that happens to a case, oldest first. Rows can be added, never changed or removed.
CREATE TABLE IF NOT EXISTS case_events (
    id BIGSERIAL PRIMARY KEY,
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    actor INTEGER REFERENCES users(id),
    type VARCHAR(30) NOT NULL,        -- created, status, comment, link, assign, priority, action, evidence
    payload JSONB NOT NULL DEFAULT '{}',
    at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events(case_id, id);
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_case_events_append_only ON case_events;
CREATE TRIGGER trg_case_events_append_only BEFORE UPDATE OR DELETE ON case_events
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS case_links (
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    kind VARCHAR(12) NOT NULL CHECK (kind IN ('alert', 'account', 'complaint', 'evidence')),
    ref_id VARCHAR(100) NOT NULL,     -- alert id, account id, complaint ref or evidence id
    linked_by INTEGER REFERENCES users(id),
    linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (case_id, kind, ref_id)
);

-- ---------------------------------------------------------------- labels
-- What investigators decided, for the next training run. Only closed cases and dismissals write here;
-- raw complaints never do (section 15.4).
CREATE TABLE IF NOT EXISTS labels (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100) NOT NULL,
    label VARCHAR(10) NOT NULL CHECK (label IN ('mule', 'victim', 'legit')),
    source VARCHAR(10) NOT NULL CHECK (source IN ('case', 'dismiss')),
    case_id INTEGER REFERENCES incidents(id),
    alert_id INTEGER REFERENCES alerts(id),
    labelled_by INTEGER REFERENCES users(id),
    labelled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_labels_account ON labels(account_id, labelled_at DESC);

-- ---------------------------------------------------------------- alerts
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ;   -- the worker leaves a dismissed account alone for 24 hours

-- Who is behind an account, where known (filled by the generator and by banks that send it). Reporters who
-- share a device or an IP block are not independent victims (section 15.2).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS device_id VARCHAR(100);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ip_block VARCHAR(50);

-- ---------------------------------------------------------------- complaints
CREATE TABLE IF NOT EXISTS complaints (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(30) UNIQUE NOT NULL,                 -- MG-C-2026-7F3K9Q
    org_id INTEGER NOT NULL REFERENCES organizations(id),
    victim_account VARCHAR(100) NOT NULL,
    payee_account VARCHAR(100),                      -- the account that received the most reported money
    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,        -- verified money only
    scam_type VARCHAR(30) NOT NULL CHECK (scam_type IN
        ('task_scam', 'investment', 'customer_care', 'loan_app', 'purchase_dispute', 'other')),
    channel VARCHAR(10) NOT NULL CHECK (channel IN ('1930', 'NCRP', 'branch', 'app')),
    ncrp_ack_no VARCHAR(40),
    description TEXT,
    trust_level VARCHAR(2) NOT NULL CHECK (trust_level IN ('L0', 'L1', 'L2')),
    trust_note TEXT,                                 -- why this level (automatic reason, or an investigator's)
    trust_set_by INTEGER REFERENCES users(id),       -- NULL while the level is automatic
    is_late BOOLEAN NOT NULL DEFAULT false,
    case_id INTEGER REFERENCES incidents(id),
    active BOOLEAN NOT NULL DEFAULT true,            -- false once withdrawn
    withdrawn_at TIMESTAMPTZ,
    reported_by INTEGER NOT NULL REFERENCES users(id),
    reported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_complaints_org ON complaints(org_id, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_payee ON complaints(payee_account);

CREATE TABLE IF NOT EXISTS complaint_transactions (
    complaint_id INTEGER NOT NULL REFERENCES complaints(id),
    txn_id VARCHAR(100) NOT NULL,
    verified BOOLEAN NOT NULL,                       -- the payment exists and the victim account sent it
    active BOOLEAN NOT NULL DEFAULT true,            -- mirrors complaints.active
    PRIMARY KEY (complaint_id, txn_id)
);
-- One open complaint per verified payment (an unverified tip must not block the real victim): a second report of the same payment links to the first.
CREATE UNIQUE INDEX IF NOT EXISTS idx_complaint_txn_open ON complaint_transactions(txn_id) WHERE active AND verified;

-- Complaints a day per victim account; the fourth is refused (section 15.3, bots and spam).
CREATE TABLE IF NOT EXISTS report_limits (
    subject VARCHAR(100) NOT NULL,
    day DATE NOT NULL DEFAULT CURRENT_DATE,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (subject, day)
);

-- ---------------------------------------------------------------- bank action requests
CREATE TABLE IF NOT EXISTS action_requests (
    id SERIAL PRIMARY KEY,
    case_id INTEGER NOT NULL REFERENCES incidents(id),
    account_id VARCHAR(100) NOT NULL,
    bank_org_id INTEGER NOT NULL REFERENCES organizations(id),   -- the bank that holds the account
    type VARCHAR(12) NOT NULL CHECK (type IN ('hold', 'debit_freeze', 'monitor', 'release')),
    amount NUMERIC(15, 2),                                       -- a hold names an amount, not the whole account
    legal_basis_kind VARCHAR(14) NOT NULL CHECK (legal_basis_kind IN ('ncrp_ack', 'police_notice', 'court_order', 'complaint', 'none')),
    legal_basis_ref VARCHAR(100),                                -- notice number, or the complaint ref
    releases_action_id INTEGER REFERENCES action_requests(id),
    maker INTEGER NOT NULL REFERENCES users(id),
    checker INTEGER REFERENCES users(id),
    checked_at TIMESTAMPTZ,
    bank_decision VARCHAR(10) CHECK (bank_decision IN ('accepted', 'rejected')),
    bank_actor INTEGER REFERENCES users(id),
    bank_note TEXT,
    bank_decided_at TIMESTAMPTZ,
    status VARCHAR(12) NOT NULL DEFAULT 'requested'
        CHECK (status IN ('requested', 'approved', 'rejected', 'accepted', 'declined', 'released')),
    review_by DATE,                                              -- every hold has a review date
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT action_checker_not_maker CHECK (checker IS NULL OR checker <> maker),
    CONSTRAINT action_hold_needs_amount CHECK (type NOT IN ('hold') OR amount > 0),
    CONSTRAINT action_needs_basis CHECK (type IN ('monitor', 'release') OR legal_basis_kind <> 'none')
);
CREATE INDEX IF NOT EXISTS idx_actions_case ON action_requests(case_id);
CREATE INDEX IF NOT EXISTS idx_actions_bank ON action_requests(bank_org_id, status);

-- ---------------------------------------------------------------- evidence custody
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS registered_by INTEGER REFERENCES users(id);
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS verified_by INTEGER REFERENCES users(id);
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'verified', 'disputed'));

COMMIT;
