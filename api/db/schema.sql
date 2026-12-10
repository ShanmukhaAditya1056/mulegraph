-- MuleGraph AI Initial PostgreSQL Schema

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    firebase_uid VARCHAR(128) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    role VARCHAR(50) DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    transaction_id VARCHAR(100) UNIQUE NOT NULL,
    sender_id VARCHAR(100) NOT NULL,
    receiver_id VARCHAR(100) NOT NULL,
    amount DECIMAL(15, 2) NOT NULL,
    timestamp TIMESTAMP NOT NULL,
    upi_id VARCHAR(100),
    transaction_type VARCHAR(50),
    source VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS incidents (
    id SERIAL PRIMARY KEY,
    case_id VARCHAR(50) UNIQUE NOT NULL,
    user_id VARCHAR(255), -- the suspect account the case is about (not an investigator)
    incident_type VARCHAR(100) NOT NULL,
    description TEXT,
    reported_amount DECIMAL(15, 2),
    status VARCHAR(50) DEFAULT 'Open',
    ai_risk_level VARCHAR(50) DEFAULT 'Pending',
    created_by INTEGER REFERENCES users(id), -- investigator who opened the case
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS evidence (
    id SERIAL PRIMARY KEY,
    incident_id INTEGER REFERENCES incidents(id),
    file_url TEXT NOT NULL,
    file_type VARCHAR(50),
    sha256_hash VARCHAR(64) NOT NULL,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ml_results (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100) NOT NULL,
    behavior_score DECIMAL(5, 4),
    network_score DECIMAL(5, 4),
    anomaly_score DECIMAL(5, 4),
    overall_score DECIMAL(5, 4),
    model_version VARCHAR(50),
    explanation JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS investigations (
    id SERIAL PRIMARY KEY,
    incident_id INTEGER REFERENCES incidents(id),
    investigator_id INTEGER REFERENCES users(id),
    status VARCHAR(50) DEFAULT 'Active',
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    investigation_id INTEGER REFERENCES investigations(id),
    generated_pdf_url TEXT,
    metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS alerts (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100),
    alert_type VARCHAR(100),
    severity VARCHAR(50),
    description TEXT,
    status VARCHAR(50) DEFAULT 'Unresolved',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    action VARCHAR(255),
    target VARCHAR(255),
    metadata JSONB,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX idx_transactions_sender ON transactions(sender_id);
CREATE INDEX idx_transactions_receiver ON transactions(receiver_id);
CREATE INDEX idx_incidents_user ON incidents(user_id);
CREATE INDEX idx_ml_results_account ON ml_results(account_id);
CREATE INDEX idx_investigations_incident ON investigations(incident_id);
CREATE INDEX idx_alerts_account ON alerts(account_id);
