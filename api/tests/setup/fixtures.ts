/**
 * A small, fully known payments world:
 * - MULE01 receives Rs 10,000 from each of 10 senders within one hour and forwards
 *   Rs 9,800 to CASH01 a few minutes after each one (classic mule: many in, quick out).
 *   The ML model gives it 0.9, so it is High risk.
 * - MED01 receives from 6 senders and pays some of it out slowly; the ML model gives
 *   it 0.8, so it is Medium risk.
 * - N01 pays N02 once: Low risk.
 */
export const MULE = 'MULE01';
export const MULE_UPI = 'mule01@okaxis';
export const MULE_RECEIVED = 10 * 10000;
export const MULE_SENT = 10 * 9800;

export const seedSql = () => {
  const rows: string[] = [];
  let n = 0;
  const tx = (sender: string, receiver: string, amount: number, minutes: number, upi: string) => {
    n += 1;
    const time = new Date(Date.UTC(2026, 10, 30, 10, 0) + minutes * 60000).toISOString();
    rows.push(`('TX${String(n).padStart(4, '0')}', '${sender}', '${receiver}', ${amount}, '${time}', '${upi}', 'P2P', 'fixture')`);
  };
  for (let i = 1; i <= 10; i++) {
    const sender = `S${String(i).padStart(2, '0')}`;
    tx(sender, MULE, 10000, i * 5, `${sender.toLowerCase()}@upi`);
    tx(MULE, 'CASH01', 9800, i * 5 + 2, MULE_UPI);
  }
  for (let i = 1; i <= 6; i++) {
    const sender = `P${String(i).padStart(2, '0')}`;
    tx(sender, 'MED01', 2000, 24 * 60 * i, `${sender.toLowerCase()}@upi`);
  }
  tx('MED01', 'SHOP01', 7000, 24 * 60 * 8, 'med01@upi');
  tx('N01', 'N02', 500, 24 * 60 * 3, 'n01@upi');
  return `
    INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
    VALUES ${rows.join(',\n')};
    INSERT INTO model_results (account_id, fusion_score, is_anomaly) VALUES ('${MULE}', 0.9, true), ('MED01', 0.8, true);
  `;
};
