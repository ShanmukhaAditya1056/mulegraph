// Suite configuration, read from the variables qa-env.mjs exports (QA_*). Nothing here is
// secret except QA_PG_PASSWORD, which is only handed to the pg client and never logged.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qaUsers } from '../../env/lib/auth.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SUITE_DIR = path.resolve(HERE, '..');
export const ROOT = path.resolve(SUITE_DIR, '..', '..');

const env = process.env;
const webPort = env.QA_WEB_PORT || '5230';

export const cfg = {
  ci: env.GITHUB_ACTIONS === 'true',
  headed: env.SELENIUM_HEADED === '1',
  webPort: parseInt(webPort, 10),
  // The API's CORS origin is exactly http://localhost:<QA_WEB_PORT>; the browser must use it.
  baseUrl: env.QA_WEB_ORIGIN || `http://localhost:${webPort}`,
  apiUrl: env.QA_API_URL || 'http://127.0.0.1:5130',
  authHost: env.QA_AUTH_EMULATOR_HOST || '127.0.0.1:9129',
  firebaseProject: env.QA_FIREBASE_PROJECT || 'demo-mulegraph',
  resultsDir: path.resolve(env.QA_RESULTS_DIR || path.join(ROOT, 'qa-results', 'selenium')),
  services: env.QA_SERVICES ? JSON.parse(env.QA_SERVICES) : {},
  users: qaUsers(),
  pg: {
    host: env.QA_PG_HOST, port: parseInt(env.QA_PG_PORT || '5432', 10),
    user: env.QA_PG_USER, password: env.QA_PG_PASSWORD, database: env.QA_PG_DATABASE,
  },
  timeouts: { test: 120_000, wait: 15_000, short: 5_000, pageLoad: 30_000 },
  retries: 1,
};

export const resultsPath = (...p) => path.join(cfg.resultsDir, ...p);
