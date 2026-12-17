import type { Driver } from 'neo4j-driver';
import { PaymentEvent } from '../lib/streams';

/**
 * Writes payments to Neo4j as (:Account)-[:PAID {txn_id, amount, ts}]->(:Account). Matching on
 * txn_id makes it safe to run twice. If Neo4j is down this throws and the stream keeps the
 * payments until it is back; scoring does not wait for it.
 */
export const writePayments = async (driver: Driver, events: PaymentEvent[]) => {
  const session = driver.session();
  try {
    await session.run(
      `UNWIND $batch AS p
       MERGE (s:Account {id: p.s}) ON CREATE SET s.upi_id = p.upi
       MERGE (r:Account {id: p.r})
       MERGE (s)-[x:PAID {txn_id: p.id}]->(r) ON CREATE SET x.amount = p.amount, x.ts = p.ts`,
      { batch: events.map((e) => ({ id: e.txn_id, s: e.sender_id, r: e.receiver_id, upi: e.upi_id ?? null, amount: e.amount, ts: new Date(e.ts).toISOString() })) }
    );
  } finally {
    await session.close();
  }
};

/** Indexes for the graph; each is skipped, with a warning, if Neo4j refuses (for example an older constraint exists). */
export const ensureGraphIndexes = async (driver: Driver) => {
  const session = driver.session();
  try {
    for (const q of [
      'CREATE CONSTRAINT account_id IF NOT EXISTS FOR (a:Account) REQUIRE a.id IS UNIQUE',
      'CREATE INDEX paid_txn IF NOT EXISTS FOR ()-[x:PAID]-() ON (x.txn_id)',
      'CREATE INDEX paid_ts IF NOT EXISTS FOR ()-[x:PAID]-() ON (x.ts)',
    ]) {
      try { await session.run(q); } catch (e) { console.warn('[graph] index skipped:', (e as Error).message); }
    }
  } finally {
    await session.close();
  }
};
