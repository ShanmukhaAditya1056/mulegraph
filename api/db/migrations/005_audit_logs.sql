-- Who did what: every account view, search, case and shared report, per investigator.
-- Append-only: the API has no route to change or delete entries.
DROP TABLE IF EXISTS audit_logs;

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    action VARCHAR(50) NOT NULL,       -- view_account, search, check_upi, search_payments, open_case, view_case, sign_in, share_report
    target VARCHAR(255),               -- account ID, search text, case ID
    metadata JSONB,
    ip VARCHAR(64),
    client VARCHAR(20),                -- android, web
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_logs_user_time ON audit_logs(user_id, created_at DESC);
