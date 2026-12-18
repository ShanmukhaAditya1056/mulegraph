-- Phase 4 (MULEGRAPH_2.0_PLAN.md, section 9): every trained model, the data it saw and how it scored.
-- ml/register.py fills it. is_active marks the model the ML service is serving; the service reads its
-- model from models/mule_model.joblib, so a row only says which one that is.
BEGIN;
CREATE TABLE IF NOT EXISTS model_versions (
    id SERIAL PRIMARY KEY,
    version VARCHAR(120) UNIQUE NOT NULL,        -- "Random Forest@2026-12-10T13:59:40"
    algorithm VARCHAR(40) NOT NULL,
    trained_at TIMESTAMPTZ NOT NULL,
    data_window TEXT NOT NULL,                   -- what it was trained on, in words
    metrics JSONB NOT NULL,                      -- held-out results; the time-based ones are the ones to quote
    artifact_path TEXT,
    is_active BOOLEAN NOT NULL DEFAULT false,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_model_versions_one_active ON model_versions(is_active) WHERE is_active;
COMMIT;
