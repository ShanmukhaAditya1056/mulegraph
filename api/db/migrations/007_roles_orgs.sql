-- Roles and organisations (MULEGRAPH_2.0_PLAN.md, section 2). Adds tables and columns only;
-- nothing is dropped. Safe to run twice.
--
--   Role          Sees                     May do
--   investigator  own organisation         open cases, register evidence
--   supervisor    own organisation         the same
--   bank_analyst  own organisation         read accounts and payments; no cases
--   admin         everything, UPI masked   manage users, roles and organisations
--   auditor       everything, UPI masked   read only
--   NULL          nothing                  wait for an Admin to give a role
BEGIN;

CREATE TABLE IF NOT EXISTS organizations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) UNIQUE NOT NULL,
    type VARCHAR(20) NOT NULL DEFAULT 'bank' CHECK (type IN ('bank', 'agency')),
    upi_handles TEXT[] NOT NULL DEFAULT '{}',   -- lower case, without the @: {okaxis,axl}
    is_default BOOLEAN NOT NULL DEFAULT false,  -- holds every account no other organisation's handle matches
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_one_default ON organizations(is_default) WHERE is_default;
INSERT INTO organizations (name, is_default)
SELECT 'Default organisation', true WHERE NOT EXISTS (SELECT 1 FROM organizations WHERE is_default);

-- Which organisation holds each account in the payments.
CREATE TABLE IF NOT EXISTS accounts (
    account_id VARCHAR(100) PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id)
);
CREATE INDEX IF NOT EXISTS idx_accounts_org ON accounts(org_id);
INSERT INTO accounts (account_id, org_id)
SELECT a.account_id, o.id
FROM (SELECT sender_id AS account_id FROM transactions UNION SELECT receiver_id FROM transactions) a,
     organizations o
WHERE o.is_default
ON CONFLICT DO NOTHING;

-- Every new payment registers its two accounts. A payment carries only the sender's UPI ID, so an
-- account first seen as a receiver starts in the default organisation and moves once it sends.
CREATE OR REPLACE FUNCTION register_payment_accounts() RETURNS trigger AS $$
DECLARE
    default_org INTEGER := (SELECT id FROM organizations WHERE is_default);
    sender_org INTEGER := (SELECT id FROM organizations
                           WHERE LOWER(SPLIT_PART(NEW.upi_id, '@', 2)) = ANY(upi_handles) ORDER BY id LIMIT 1);
BEGIN
    INSERT INTO accounts AS a (account_id, org_id) VALUES (NEW.sender_id, COALESCE(sender_org, default_org))
    ON CONFLICT (account_id) DO UPDATE SET org_id = EXCLUDED.org_id
        WHERE a.org_id = default_org AND EXCLUDED.org_id <> default_org;
    INSERT INTO accounts (account_id, org_id) VALUES (NEW.receiver_id, default_org) ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_register_payment_accounts ON transactions;
CREATE TRIGGER trg_register_payment_accounts AFTER INSERT ON transactions
    FOR EACH ROW EXECUTE FUNCTION register_payment_accounts();

ALTER TABLE users ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organizations(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_by INTEGER REFERENCES users(id); -- the Admin who first gave a role
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
UPDATE users SET role = NULL WHERE role NOT IN ('investigator', 'supervisor', 'bank_analyst', 'admin', 'auditor');
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('investigator', 'supervisor', 'bank_analyst', 'admin', 'auditor'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_needs_org;
ALTER TABLE users ADD CONSTRAINT users_role_needs_org CHECK (role IS NULL OR role IN ('admin', 'auditor') OR org_id IS NOT NULL);

-- A case belongs to the organisation of the person who opened it.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organizations(id);
UPDATE incidents SET org_id = (SELECT id FROM organizations WHERE is_default) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_incidents_org ON incidents(org_id);

COMMIT;
