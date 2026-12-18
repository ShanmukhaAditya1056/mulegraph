-- The customer module no longer links bank accounts or pays (bank-sim was removed). These tables were only
-- ever filled by that feature, and the SimBank organisations existed only for it. IRREVERSIBLE: the rows are lost. Safe to run twice.
BEGIN;
DROP TABLE IF EXISTS payment_intents;
DROP TABLE IF EXISTS link_challenges;
DROP TABLE IF EXISTS customer_bank_links;
-- The three simulated banks (bank-sim) were seeded by an earlier 011. Nothing may reference them any more.
DELETE FROM organizations o WHERE o.name IN ('SimBank Alpha', 'SimBank Beta', 'SimBank Gamma')
  AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.org_id = o.id)
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id)
  AND NOT EXISTS (SELECT 1 FROM complaints c WHERE c.org_id = o.id)
  AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.org_id = o.id);
COMMIT;
