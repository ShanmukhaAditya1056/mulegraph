-- Real-time scoring (MULEGRAPH_2.0_PLAN.md, sections 6 and 7). Safe to run twice.
--   transactions       + ingested_at and channel; transaction_id stays the unique payment ID
--   scoring_config     weights and tier thresholds the worker blends with
--   transaction_scores one row per payment per account: the score the worker gave it
--   alerts             one open alert per account, filled by the worker

BEGIN;

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS ingested_at TIMESTAMPTZ;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS channel VARCHAR(30);
-- Only payments that came through the ingest endpoint have ingested_at; the sweep that finds
-- payments with no score yet reads this index.
CREATE INDEX IF NOT EXISTS idx_transactions_ingested ON transactions(ingested_at) WHERE ingested_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS scoring_config (
    version SERIAL PRIMARY KEY,
    rule_weight NUMERIC(4, 3) NOT NULL CHECK (rule_weight >= 0),
    ml_weight NUMERIC(4, 3) NOT NULL CHECK (ml_weight >= 0),
    high_threshold NUMERIC(5, 2) NOT NULL,      -- blended score (0-100) from which a payment is High
    medium_threshold NUMERIC(5, 2) NOT NULL,
    graph_boost_max NUMERIC(5, 2) NOT NULL DEFAULT 15, -- most points added when the account's counterparties already have alerts
    is_active BOOLEAN NOT NULL DEFAULT false,
    set_by INTEGER REFERENCES users(id),
    set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (high_threshold > medium_threshold),
    CHECK (rule_weight + ml_weight > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_scoring_config_one_active ON scoring_config(is_active) WHERE is_active;
INSERT INTO scoring_config (rule_weight, ml_weight, high_threshold, medium_threshold, is_active)
SELECT 0.4, 0.6, 70, 40, true WHERE NOT EXISTS (SELECT 1 FROM scoring_config);

-- A payment is scored once for each of its two accounts.
CREATE TABLE IF NOT EXISTS transaction_scores (
    txn_id VARCHAR(100) NOT NULL,
    account_id VARCHAR(100) NOT NULL,
    side VARCHAR(8) NOT NULL CHECK (side IN ('sender', 'receiver')),
    rule_score NUMERIC(5, 2) NOT NULL,
    ml_prob NUMERIC(5, 4),                      -- NULL when the ML service did not answer in time
    graph_boost NUMERIC(5, 2) NOT NULL DEFAULT 0,
    blended NUMERIC(5, 2) NOT NULL,
    tier VARCHAR(10) NOT NULL CHECK (tier IN ('High', 'Medium', 'Low')),
    reasons JSONB NOT NULL DEFAULT '[]',
    model_version VARCHAR(100),
    config_version INTEGER NOT NULL REFERENCES scoring_config(version),
    score_source VARCHAR(16) NOT NULL CHECK (score_source IN ('blend', 'rules_only', 'little_history')),
    latency_ms INTEGER,                         -- from the API accepting the payment to this row being saved
    scored_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (txn_id, account_id)
);
-- blend: rules and model. rules_only: the model did not answer in time. little_history: fewer
-- than 3 payments in the window, too few for the model's account-level features, so rules only.
ALTER TABLE transaction_scores ALTER COLUMN score_source TYPE VARCHAR(16);
ALTER TABLE transaction_scores DROP CONSTRAINT IF EXISTS transaction_scores_score_source_check;
ALTER TABLE transaction_scores ADD CONSTRAINT transaction_scores_score_source_check
    CHECK (score_source IN ('blend', 'rules_only', 'little_history'));
CREATE INDEX IF NOT EXISTS idx_transaction_scores_account ON transaction_scores(account_id, scored_at DESC);
CREATE INDEX IF NOT EXISTS idx_transaction_scores_scored_at ON transaction_scores(scored_at);

-- The old alerts table was never written to or read. Keep it under another name and start again.
DO $$ BEGIN
    IF to_regclass('alerts') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_name = 'alerts' AND column_name = 'org_id'
    ) THEN
        ALTER TABLE alerts RENAME TO alerts_legacy;
        ALTER INDEX IF EXISTS idx_alerts_account RENAME TO idx_alerts_legacy_account;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS alerts (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id),
    account_id VARCHAR(100) NOT NULL,
    tier VARCHAR(10) NOT NULL CHECK (tier IN ('High', 'Medium')),
    score NUMERIC(5, 2) NOT NULL,               -- highest blended score so far
    amount_at_risk NUMERIC(15, 2) NOT NULL DEFAULT 0, -- received in the last 7 days
    priority NUMERIC(8, 2) NOT NULL,            -- score x amount at risk x recency, see worker/scoring.ts
    status VARCHAR(12) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'assigned', 'snoozed', 'dismissed', 'escalated')),
    assignee INTEGER REFERENCES users(id),
    first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    hit_count INTEGER NOT NULL DEFAULT 1,
    last_txn_id VARCHAR(100),
    reasons JSONB NOT NULL DEFAULT '[]',
    sla_due_at TIMESTAMPTZ,
    dismiss_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_account ON alerts(account_id);
CREATE INDEX IF NOT EXISTS idx_alerts_queue ON alerts(org_id, status, priority DESC);
-- One alert in play per account. The worker updates it instead of adding another.
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_one_live ON alerts(account_id)
    WHERE status IN ('open', 'assigned', 'snoozed', 'escalated');

COMMIT;
