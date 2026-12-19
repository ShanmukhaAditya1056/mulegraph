-- Phase 4 (MULEGRAPH_2.0_PLAN.md, section 9.3): Admin promotion and rollback, and the weekly drift check.
BEGIN;
-- When a version stopped being live: the newest one is what "roll back" returns to.
ALTER TABLE model_versions ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS drift_checks (
    id SERIAL PRIMARY KEY,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    model_version VARCHAR(120),
    accounts INTEGER NOT NULL,
    features JSONB NOT NULL,                     -- [{feature, psi, status}]
    shifted TEXT[] NOT NULL,                     -- features with PSI above 0.2
    labelled_flagged INTEGER NOT NULL,           -- flagged accounts labelled in the last 90 days
    labelled_flagged_mules INTEGER NOT NULL      -- of those, confirmed mules
);
COMMIT;
