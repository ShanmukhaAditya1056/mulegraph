-- Suspect score, version 2: blends the explainable rule score (see 003) with the
-- trained ML model's probability (ml/train.py; written to model_results by the
-- ML service every 5 minutes).
--
--   score = 0.5 * rule score + 50 * ML probability   (rule score alone if the model
--                                                     has not scored the account yet)
-- Tiers: High >= 70, Medium 40-69, Low < 40.
-- Reasons start with "ML model: N% likely a mule" when the model gives 50% or more.

-- The ML service (ml/main.py) writes here. Created here too so a fresh database
-- can build the view before the ML service has ever run.
CREATE TABLE IF NOT EXISTS model_results (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(100) NOT NULL,
    behavior_score NUMERIC,
    network_score NUMERIC,
    fusion_score NUMERIC,
    is_anomaly BOOLEAN,
    evaluated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_model_results_account ON model_results(account_id);

DROP MATERIALIZED VIEW IF EXISTS account_risk;

CREATE MATERIALIZED VIEW account_risk AS
WITH accounts AS (
  SELECT sender_id AS account_id FROM transactions
  UNION
  SELECT receiver_id FROM transactions
), inbound AS (
  SELECT receiver_id AS account_id, COUNT(DISTINCT sender_id) AS senders,
         COUNT(*) AS payments_in, SUM(amount) AS received
  FROM transactions GROUP BY receiver_id
), outbound AS (
  SELECT sender_id AS account_id, COUNT(*) AS payments_out, SUM(amount) AS sent
  FROM transactions GROUP BY sender_id
), upi AS (
  SELECT DISTINCT ON (sender_id) sender_id AS account_id, upi_id
  FROM transactions WHERE upi_id IS NOT NULL
  GROUP BY sender_id, upi_id
  ORDER BY sender_id, COUNT(*) DESC
), hops AS (
  SELECT i.receiver_id AS account_id,
    (SELECT MIN(o.timestamp) FROM transactions o
     WHERE o.sender_id = i.receiver_id
       AND o.timestamp >= i.timestamp AND o.timestamp <= i.timestamp + interval '60 minutes') - i.timestamp AS hold
  FROM transactions i
), quick AS (
  SELECT account_id, COUNT(*) AS quick_cashouts,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM hold) / 60) AS median_hold_minutes
  FROM hops WHERE hold IS NOT NULL GROUP BY account_id
), hourly AS (
  SELECT account_id, MAX(n) AS peak_hour_payments FROM (
    SELECT account_id, date_trunc('hour', timestamp) AS h, COUNT(*) AS n FROM (
      SELECT sender_id AS account_id, timestamp FROM transactions
      UNION ALL
      SELECT receiver_id, timestamp FROM transactions
    ) x GROUP BY account_id, h
  ) y GROUP BY account_id
), seen AS (
  SELECT account_id, MIN(timestamp) AS first_seen, MAX(timestamp) AS last_seen FROM (
    SELECT sender_id AS account_id, timestamp FROM transactions
    UNION ALL
    SELECT receiver_id, timestamp FROM transactions
  ) x GROUP BY account_id
), base AS (
  SELECT a.account_id, u.upi_id,
    COALESCE(i.senders, 0) AS senders, COALESCE(i.payments_in, 0) AS payments_in,
    COALESCE(i.received, 0) AS received,
    COALESCE(o.payments_out, 0) AS payments_out, COALESCE(o.sent, 0) AS sent,
    CASE WHEN COALESCE(i.received, 0) > 0 THEN ROUND(100 * COALESCE(o.sent, 0) / i.received) ELSE 0 END AS paid_out_pct,
    COALESCE(q.quick_cashouts, 0) AS quick_cashouts, q.median_hold_minutes,
    COALESCE(h.peak_hour_payments, 0) AS peak_hour_payments,
    s.first_seen, s.last_seen
  FROM accounts a
  LEFT JOIN inbound i USING (account_id)
  LEFT JOIN outbound o USING (account_id)
  LEFT JOIN upi u USING (account_id)
  LEFT JOIN quick q USING (account_id)
  LEFT JOIN hourly h USING (account_id)
  LEFT JOIN seen s USING (account_id)
), ruled AS (
  SELECT b.*, ROUND(
      35.0 * LEAST(senders, 20) / 20
    + CASE WHEN senders >= 2 THEN 25.0 * GREATEST(LEAST(paid_out_pct, 100) - 50, 0) / 50 ELSE 0 END
    + 25.0 * LEAST(quick_cashouts, 10) / 10
    + CASE WHEN peak_hour_payments >= 5 THEN 15.0 * LEAST(peak_hour_payments, 20) / 20 ELSE 0 END
  )::int AS rule_score
  FROM base b
), scored AS (
  SELECT r.*, m.fusion_score::float AS ml_probability,
    CASE WHEN m.fusion_score IS NULL THEN rule_score
         ELSE ROUND(0.5 * rule_score + 50 * m.fusion_score)::int END AS score
  FROM ruled r
  LEFT JOIN (SELECT DISTINCT ON (account_id) account_id, fusion_score
             FROM model_results ORDER BY account_id, evaluated_at DESC) m USING (account_id)
)
SELECT s.*,
  CASE WHEN score >= 70 THEN 'high' WHEN score >= 40 THEN 'medium' ELSE 'low' END AS tier,
  array_remove(ARRAY[
    CASE WHEN ml_probability >= 0.5 THEN 'ML model: ' || ROUND(100 * ml_probability) || '% likely a mule' END,
    CASE WHEN senders >= 5 THEN senders || ' senders' END,
    CASE WHEN senders >= 2 AND paid_out_pct > 100 THEN 'Pays out more than it receives'
         WHEN senders >= 2 AND paid_out_pct >= 80 THEN 'Pays out ' || paid_out_pct || '% of what it gets' END,
    CASE WHEN quick_cashouts >= 3 THEN 'Sends money on within '
      || CASE WHEN median_hold_minutes < 1 THEN 'a minute' ELSE ROUND(median_hold_minutes) || ' min' END
      || ' (' || quick_cashouts || ' times)' END,
    CASE WHEN peak_hour_payments >= 5 THEN peak_hour_payments || ' payments in one hour' END
  ], NULL) AS reasons
FROM scored s;

CREATE UNIQUE INDEX idx_account_risk_id ON account_risk(account_id);
CREATE INDEX idx_account_risk_score ON account_risk(score DESC, last_seen DESC);
