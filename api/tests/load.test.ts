import fs from 'fs';
import path from 'path';
import { AddressInfo } from 'net';
import { Server } from 'http';
import autocannon from 'autocannon';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/app';
import pool from '../src/db/postgres';
import { MULE } from './setup/fixtures';

/**
 * Load test: 50 connections per endpoint, spread over 50 signed-in investigators
 * (fake tokens), for LOAD_SECONDS each (default 30). Pass marks: p97.5 latency under
 * 500 ms and under 1% errors. Results go to test-results/load_test.csv.
 */
const SECONDS = parseInt(process.env.LOAD_SECONDS || '30', 10);
const CONNECTIONS = 50;
const MAX_P97_5_MS = 500;
const MAX_ERROR_RATE = 0.01;
const OUT = path.resolve(__dirname, '../../test-results');

const ENDPOINTS: [name: string, path: string][] = [
  ['Health check', '/api/health'],
  ['Suspect ranking', '/api/accounts/search?tier=high'],
  ['Account details', `/api/accounts/${MULE}`],
  ['Case list', '/api/incidents?mine=true'],
  ['Profile summary', '/api/me/summary'],
];

type Row = Record<string, string | number>;
const rows: Row[] = [];
let server: Server;
let base: string;

beforeAll(async () => {
  // Rate limit raised so throughput, not the limiter, is measured here.
  server = createApp({ rateLimitPerWindow: 1e9 }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const cols = Object.keys(rows[0] ?? {});
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => JSON.stringify(r[c] ?? '')).join(','))].join('\n');
  fs.writeFileSync(path.join(OUT, 'load_test.csv'), csv + '\n');
  await new Promise((r) => server.close(r));
  await pool.end();
});

const run = (opts: autocannon.Options) =>
  new Promise<autocannon.Result>((resolve, reject) => autocannon(opts, (err, res) => (err ? reject(err) : resolve(res))));

describe('Load', () => {
  it.each(ENDPOINTS)('%s holds up under %s', async (name, url) => {
    let n = 0;
    const res = await run({
      url: base + url,
      connections: CONNECTIONS,
      duration: SECONDS,
      requests: [{
        setupRequest: (req: any) => {
          req.headers = { ...req.headers, Authorization: `Bearer verified:load-${n++ % CONNECTIONS}`, 'X-Client': 'load-test' };
          return req;
        },
      }],
    });
    const total = res.requests.total;
    const failed = res.errors + res.timeouts + res.non2xx;
    const errorRate = total ? failed / total : 1;
    const pass = res.latency.p97_5 <= MAX_P97_5_MS && errorRate <= MAX_ERROR_RATE;
    rows.push({
      Scenario: name, Endpoint: url, Connections: CONNECTIONS, 'Duration (s)': SECONDS,
      Requests: total, 'Requests/sec': Math.round(res.requests.average),
      'Latency avg (ms)': res.latency.average, 'p50 (ms)': res.latency.p50, 'p90 (ms)': res.latency.p90,
      'p97.5 (ms)': res.latency.p97_5, 'p99 (ms)': res.latency.p99, 'Max (ms)': res.latency.max,
      Errors: res.errors, Timeouts: res.timeouts, 'Non-2xx': res.non2xx,
      'Error rate %': +(errorRate * 100).toFixed(2), Result: pass ? 'PASS' : 'FAIL',
    });
    expect(errorRate).toBeLessThanOrEqual(MAX_ERROR_RATE);
    expect(res.latency.p97_5).toBeLessThanOrEqual(MAX_P97_5_MS);
  });

  it('blocks one investigator flooding the API (rate limit)', async () => {
    // Real limiter (300 per 15 minutes); one user sends 400 requests.
    const limited = createApp().listen(0);
    await new Promise((r) => limited.once('listening', r));
    const url = `http://127.0.0.1:${(limited.address() as AddressInfo).port}/api/me`;
    const res = await run({ url, connections: 10, amount: 400, headers: { Authorization: 'Bearer verified:flooder' } });
    await new Promise((r) => limited.close(r));
    const ok = res['2xx'];
    const blocked = res.statusCodeStats?.['429']?.count ?? 0;
    rows.push({
      Scenario: 'Flood from one investigator', Endpoint: '/api/me', Connections: 10, 'Duration (s)': '',
      Requests: res.requests.total, 'Requests/sec': Math.round(res.requests.average),
      'Latency avg (ms)': res.latency.average, 'p50 (ms)': res.latency.p50, 'p90 (ms)': res.latency.p90,
      'p97.5 (ms)': res.latency.p97_5, 'p99 (ms)': res.latency.p99, 'Max (ms)': res.latency.max,
      Errors: res.errors, Timeouts: res.timeouts, 'Non-2xx': res.non2xx,
      'Error rate %': '', Result: ok === 300 && blocked === 100 ? `PASS (300 allowed, ${blocked} blocked)` : `FAIL (${ok} allowed, ${blocked} blocked)`,
    });
    expect(ok).toBe(300);
    expect(blocked).toBe(100);
  });
});
