// Deterministic synthetic QA data. One source for the Postgres seed, the Neo4j seed and
// the values suites assert against. All IDs, names and UPI handles are invented; all
// timestamps are fixed (November 2026), so every run sees identical data.

const at = (iso) => new Date(iso);
const plusMinutes = (d, m) => new Date(d.getTime() + m * 60_000);

/** Accounts known to the graph (Neo4j nodes). is_mule marks the seeded mule ring. */
export const accounts = [
  { id: 'MULE01', name: 'QA Mule One', upi: 'mule01@okaxis', isMule: true },
  { id: 'CASH01', name: 'QA Cash-out One', upi: 'cash01@okhdfc', isMule: true },
  ...Array.from({ length: 10 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { id: `V${n}`, name: `QA Victim ${n}`, upi: `v${n}@okicici`, isMule: false };
  }),
  { id: 'MED01', name: 'QA Medium One', upi: 'med01@oksbi', isMule: false },
  ...Array.from({ length: 6 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { id: `W${n}`, name: `QA Sender ${n}`, upi: `w${n}@okaxis`, isMule: false };
  }),
  { id: 'SHOP01', name: 'QA Shop One', upi: 'shop01@okhdfc', isMule: false },
  { id: 'N01', name: 'QA Normal One', upi: 'n01@okicici', isMule: false },
  { id: 'N02', name: 'QA Normal Two', upi: 'n02@okicici', isMule: false },
  { id: 'BIG01', name: 'QA Big Payer', upi: 'big01@oksbi', isMule: false },
  { id: 'BIG02', name: 'QA Big Payee', upi: 'big02@oksbi', isMule: false },
  { id: 'MID01', name: 'QA Mid Payer', upi: 'mid01@oksbi', isMule: false },
  { id: 'MID02', name: 'QA Mid Payee', upi: 'mid02@oksbi', isMule: false },
];
const upiOf = Object.fromEntries(accounts.map((a) => [a.id, a.upi]));

/** Payments. upi_id is the sender's UPI handle (that is how the API resolves a UPI ID). */
export const transactions = [];
let seq = 0;
const pay = (sender, receiver, amount, timestamp) => {
  seq += 1;
  transactions.push({
    transactionId: `TXN-QA-${String(seq).padStart(4, '0')}`,
    sender, receiver, amount, timestamp, upi: upiOf[sender],
  });
};

// Mule ring: 10 victims pay MULE01 10,000 each; MULE01 forwards 9,800 to CASH01 two minutes later.
const ringStart = at('2026-11-02T10:00:00Z');
for (let i = 0; i < 10; i++) {
  const t = plusMinutes(ringStart, i * 10);
  const v = `V${String(i + 1).padStart(2, '0')}`;
  pay(v, 'MULE01', 10000, t);
  pay('MULE01', 'CASH01', 9800, plusMinutes(t, 2));
}
// Medium: six senders pay MED01 2,000 each; MED01 pays a shop 7,000 two days later.
for (let i = 0; i < 6; i++) pay(`W${String(i + 1).padStart(2, '0')}`, 'MED01', 2000, plusMinutes(at('2026-11-03T09:00:00Z'), i * 60));
pay('MED01', 'SHOP01', 7000, at('2026-11-05T12:00:00Z'));
// Ordinary payments, including one High (>100,000) and one Medium (>50,000) amount.
pay('N01', 'N02', 500, at('2026-11-04T08:30:00Z'));
pay('BIG01', 'BIG02', 150000, at('2026-11-06T15:00:00Z'));
pay('MID01', 'MID02', 60000, at('2026-11-06T16:00:00Z'));

/** Cases (incidents). created_by is null: they predate the QA users, who are created per run. */
export const incidents = [
  { caseId: 'CASE-QA-001', suspect: 'MULE01', type: 'Money mule', description: 'QA seed: fan-in then fast cash-out', amount: 150000, status: 'Open' },
  { caseId: 'CASE-QA-002', suspect: 'MED01', type: 'UPI fraud', description: 'QA seed: medium pattern', amount: 20000, status: 'In Progress' },
  { caseId: 'CASE-QA-003', suspect: 'N01', type: 'Phishing', description: 'QA seed: closed case', amount: 500, status: 'Closed' },
];

/** Stored alerts (the alerts table; /api/dashboard/alerts computes its own from payments). */
export const alerts = [
  { accountId: 'MULE01', type: 'fast_cash_out', severity: 'High', description: 'QA seed alert', status: 'Unresolved' },
  { accountId: 'MED01', type: 'pass_through', severity: 'Medium', description: 'QA seed alert', status: 'Unresolved' },
];

/** Values suites can assert, derived from the data above (never hand-typed). */
export const expected = (() => {
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const inflow = (id) => sum(transactions.filter((t) => t.receiver === id).map((t) => t.amount));
  const outflow = (id) => sum(transactions.filter((t) => t.sender === id).map((t) => t.amount));
  const ids = new Set(transactions.flatMap((t) => [t.sender, t.receiver]));
  return {
    totalTransactions: transactions.length,
    totalVolume: sum(transactions.map((t) => t.amount)),
    totalAccounts: ids.size,
    muleAccounts: accounts.filter((a) => a.isMule).length,
    mule: { id: 'MULE01', upi: 'mule01@okaxis', inflow: inflow('MULE01'), outflow: outflow('MULE01'), senders: 10, receivers: 1, payments: 20 },
    medium: { id: 'MED01', inflow: inflow('MED01'), outflow: outflow('MED01'), senders: 6 },
    highAmountTransaction: transactions.find((t) => t.amount > 100000).transactionId,
    mediumAmountTransaction: transactions.find((t) => t.amount > 50000 && t.amount <= 100000).transactionId,
    cases: incidents.length,
    alertsStored: alerts.length,
  };
})();

const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

/** SQL that loads the seed into a freshly migrated database. */
export function postgresSeedSql() {
  const tx = transactions
    .map((t) => `(${q(t.transactionId)}, ${q(t.sender)}, ${q(t.receiver)}, ${t.amount}, ${q(t.timestamp.toISOString())}, ${q(t.upi)}, 'qa-seed')`)
    .join(',\n  ');
  const cases = incidents
    .map((c) => `(${q(c.caseId)}, ${q(c.suspect)}, ${q(c.type)}, ${q(c.description)}, ${c.amount}, ${q(c.status)})`)
    .join(',\n  ');
  const al = alerts
    .map((a) => `(${q(a.accountId)}, ${q(a.type)}, ${q(a.severity)}, ${q(a.description)}, ${q(a.status)})`)
    .join(',\n  ');
  return `
INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, source) VALUES
  ${tx};
INSERT INTO incidents (case_id, user_id, incident_type, description, reported_amount, status) VALUES
  ${cases};
INSERT INTO alerts (account_id, alert_type, severity, description, status) VALUES
  ${al};
INSERT INTO investigations (incident_id, status, notes)
  SELECT id, 'Active', 'QA seed investigation' FROM incidents WHERE case_id = 'CASE-QA-001';
`;
}

/** Cypher statements (with parameters) that load the graph. */
export function neo4jSeedStatements() {
  return [
    { cypher: 'MATCH (n) DETACH DELETE n', params: {} },
    {
      cypher: 'UNWIND $accounts AS a MERGE (n:Account {id: a.id}) SET n.name = a.name, n.upi_id = a.upi, n.is_mule = a.isMule',
      params: { accounts },
    },
    {
      cypher: `UNWIND $tx AS t MATCH (s:Account {id: t.sender}), (r:Account {id: t.receiver})
               CREATE (s)-[:SENT {amount: t.amount, timestamp: t.timestamp, transaction_id: t.transactionId}]->(r)`,
      params: { tx: transactions.map((t) => ({ ...t, timestamp: t.timestamp.toISOString() })) },
    },
  ];
}
