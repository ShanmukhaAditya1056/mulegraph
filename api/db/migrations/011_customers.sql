-- Customer module, phases C1 and C2 (MULEGRAPH_2.0_PLAN.md section 17). Adds tables only; nothing is dropped.
-- Safe to run twice. Customers are a separate population from `users` (staff): a Firebase uid is in one or the other.
BEGIN;

CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    firebase_uid VARCHAR(128) UNIQUE NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(20),                       -- E.164-like digits, set once verified
    phone_verified_at TIMESTAMPTZ,
    display_name VARCHAR(100) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    session_epoch INTEGER NOT NULL DEFAULT 0, -- tokens issued before the last "sign out everywhere" are refused
    session_epoch_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_email ON customers (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone) WHERE phone IS NOT NULL;

-- The person's own phone check (simulated SMS). Not the bank's ownership code; that one lives in bank-sim.
CREATE TABLE IF NOT EXISTS phone_challenges (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    phone VARCHAR(20) NOT NULL,
    otp_hash CHAR(64) NOT NULL,               -- never stored or returned in clear
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_customer ON phone_challenges(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS customer_bank_links (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    bank_org_id INTEGER NOT NULL REFERENCES organizations(id),
    account_ref VARCHAR(50) NOT NULL,         -- the bank-sim account, and the account_id MuleGraph sees in payments
    upi_id VARCHAR(100),
    status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'expired', 'revoked')),
    phone_at_link VARCHAR(20) NOT NULL,
    verified_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_reason VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_links_customer ON customer_bank_links(customer_id);
-- One account, one live owner: a second pending or active link to the same account is refused by the database.
CREATE UNIQUE INDEX IF NOT EXISTS idx_links_one_owner ON customer_bank_links(bank_org_id, account_ref) WHERE status IN ('pending', 'active');

CREATE TABLE IF NOT EXISTS link_challenges (
    id SERIAL PRIMARY KEY,
    link_id INTEGER NOT NULL REFERENCES customer_bank_links(id),
    bank_challenge_id VARCHAR(64) NOT NULL,   -- bank-sim holds the code (hashed) and counts the attempts
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_link_challenges_link ON link_challenges(link_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_intents (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    link_id INTEGER NOT NULL REFERENCES customer_bank_links(id),
    recipient_upi VARCHAR(100) NOT NULL,
    recipient_account VARCHAR(50),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    advisory VARCHAR(20) NOT NULL,            -- coarse only: NO_KNOWN_RISK, CAUTION, HIGH_RISK, INSUFFICIENT_DATA
    idempotency_key VARCHAR(100),
    status VARCHAR(10) NOT NULL DEFAULT 'quoted' CHECK (status IN ('quoted', 'confirmed', 'failed', 'expired')),
    bank_ref VARCHAR(100),                    -- the bank-sim transaction reference
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_intents_customer ON payment_intents(customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_intents_idem ON payment_intents(customer_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

COMMIT;
