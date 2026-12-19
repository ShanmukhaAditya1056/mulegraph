import dotenv from 'dotenv';
dotenv.config();

import { createServer } from 'http';
import { createApp, WEB_ORIGIN } from './app';
import { attachRealtime } from './realtime';
import { testConnection, query } from './db/postgres';
import { testNeo4jConnection } from './db/neo4j';
import { startRelay } from './services/relay';
import { notifyOverdueAppeals } from './routes/appeals';
import { sendPendingEmails } from './lib/customerNotify';
import { weeklyDriftCheck } from './lib/drift';

const port = process.env.PORT || 5000;
const server = createServer(createApp());
attachRealtime(server, WEB_ORIGIN);

const startServer = async () => {
  // Test Database Connections
  await testConnection();
  await testNeo4jConnection();

  server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });

  // Push the worker's results (scored payments, alerts) to connected browsers and phones.
  startRelay();

  // The 5-minute refresh below is the reconciliation pass; live scores come from the worker.
  // Keep the suspect scores (db/migrations/004_account_risk_ml.sql) up to date.
  const refreshRisk = async () => {
    try {
      await query('REFRESH MATERIALIZED VIEW CONCURRENTLY account_risk');
    } catch (error) {
      console.error('Suspect score refresh failed:', error);
    }
  };
  refreshRisk();
  setInterval(refreshRisk, 5 * 60 * 1000);
  setInterval(() => notifyOverdueAppeals().catch((e) => console.error('Appeal deadline check failed:', e.message)), 5 * 60 * 1000);
  setInterval(() => sendPendingEmails().catch((e) => console.error('Email retry failed:', e.message)), 60 * 1000);
  // Looks every hour; runs when the last drift check is a week old.
  setInterval(() => weeklyDriftCheck().catch((e) => console.error('Drift check failed:', e.message)), 60 * 60 * 1000);
};

startServer();
