/**
 * One-off: gives every payment edge in Neo4j the one relationship type the live pipeline writes,
 *   (:Account)-[:PAID {txn_id, amount, ts}]->(:Account)
 * by copying TRANSFERRED_TO (data generator) and SENT (old simulator) edges, then deleting the old ones.
 * Run it once after upgrading:  npm run unify-graph
 * Payments that already have a PAID edge with the same txn_id are not copied twice.
 */
import driver from '../src/db/neo4j';

const run = async () => {
  const session = driver.session();
  try {
    for (const [type, idProp, tsProp] of [['TRANSFERRED_TO', 'tx_id', 'timestamp'], ['SENT', 'transaction_id', 'timestamp']]) {
      const copied = await session.run(
        `MATCH (s:Account)-[o:${type}]->(r:Account)
         MERGE (s)-[p:PAID {txn_id: o.${idProp}}]->(r)
           ON CREATE SET p.amount = o.amount, p.ts = o.${tsProp}
         RETURN count(o) AS n`
      );
      const removed = await session.run(`MATCH ()-[o:${type}]->() DELETE o RETURN count(o) AS n`);
      console.log(`${type}: ${copied.records[0].get('n')} copied to PAID, ${removed.records[0].get('n')} removed`);
    }
    await session.run('CREATE INDEX paid_txn IF NOT EXISTS FOR ()-[x:PAID]-() ON (x.txn_id)');
    await session.run('CREATE INDEX paid_ts IF NOT EXISTS FOR ()-[x:PAID]-() ON (x.ts)');
  } finally {
    await session.close();
    await driver.close();
  }
};

run().catch((e) => {
  console.error('Failed:', e);
  process.exitCode = 1;
});
