// Persistent history on the qa-reports-data branch (a plain directory here; git is driven by the workflow).
//
// Layout of the data directory:
//   history/<suite>/<runId>-<runAttempt>.json   one summary entry per run attempt (upsert = overwrite, idempotent)
//   latest/<suite>/meta.json                    which entry is the suite's latest
//   latest/<suite>/public-results.json          sanitized model used to render that suite's latest pages
//   latest/<suite>/summary.json
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUITES } from './compute.mjs';

export const DEFAULT_CAP = 200;

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** True when candidate should replace the stored latest pointer. */
export function isNewer(candidate, stored) {
  if (!stored) return true;
  if (candidate.runId === stored.runId) return candidate.runAttempt >= stored.runAttempt;
  const c = Date.parse(candidate.createdAt);
  const s = Date.parse(stored.createdAt);
  if (c !== s) return c > s;
  return (candidate.runNumber ?? 0) > (stored.runNumber ?? 0);
}

function checkBundle(bundleDir, suite) {
  const summaryPath = join(bundleDir, 'summary.json');
  const pubPath = join(bundleDir, 'public-results.json');
  if (!existsSync(summaryPath) || !existsSync(pubPath)) throw new Error(`bundle for ${suite} lacks summary.json or public-results.json`);
  const summary = readJson(summaryPath);
  const pub = readJson(pubPath);
  if (summary.suite !== suite || pub.suite !== suite) throw new Error(`bundle suite mismatch (expected ${suite})`);
  if (!summary.totals || typeof summary.totals.total !== 'number' || !Array.isArray(pub.tests)) throw new Error('bundle summary is malformed');
  return { summary, summaryPath, pubPath };
}

/**
 * Upsert one suite's run into the data dir and move "latest" only when the run is newer.
 * @returns {{ entryPath:string, latestUpdated:boolean, pruned:number }}
 */
export function upsert({ dataDir, bundleDir, suite, runId, runAttempt, createdAt, runNumber, runUrl, cap = DEFAULT_CAP }) {
  if (!SUITES.includes(suite)) throw new Error(`unknown suite ${suite}`);
  if (!/^\d+$/.test(String(runId))) throw new Error(`runId must be numeric, got ${runId}`);
  const attempt = Number(runAttempt);
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error(`runAttempt must be a positive integer, got ${runAttempt}`);
  if (Number.isNaN(Date.parse(createdAt))) throw new Error(`createdAt is not a date: ${createdAt}`);
  const { summary, summaryPath, pubPath } = checkBundle(bundleDir, suite);

  const key = { suite, runId: String(runId), runAttempt: attempt, createdAt: new Date(createdAt).toISOString(), runNumber: runNumber ? Number(runNumber) : null };
  const entry = { ...summary, ...key, runUrl: runUrl ?? null };
  const histDir = join(dataDir, 'history', suite);
  mkdirSync(histDir, { recursive: true });
  const entryPath = join(histDir, `${key.runId}-${key.runAttempt}.json`);
  writeFileSync(entryPath, `${JSON.stringify(entry, null, 2)}\n`);

  const latestDir = join(dataDir, 'latest', suite);
  const metaPath = join(latestDir, 'meta.json');
  const stored = existsSync(metaPath) ? readJson(metaPath) : null;
  let latestUpdated = false;
  if (isNewer(key, stored)) {
    mkdirSync(latestDir, { recursive: true });
    copyFileSync(summaryPath, join(latestDir, 'summary.json'));
    copyFileSync(pubPath, join(latestDir, 'public-results.json'));
    writeFileSync(metaPath, `${JSON.stringify({ ...key, runUrl: runUrl ?? null }, null, 2)}\n`);
    latestUpdated = true;
  }

  // Cap: keep the newest `cap` entries for this suite (by createdAt, then runId/attempt).
  const entries = readdirSync(histDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ f, e: readJson(join(histDir, f)) }))
    .sort((a, b) => Date.parse(b.e.createdAt) - Date.parse(a.e.createdAt) || Number(b.e.runId) - Number(a.e.runId) || b.e.runAttempt - a.e.runAttempt);
  let pruned = 0;
  for (const { f } of entries.slice(cap)) {
    rmSync(join(histDir, f));
    pruned += 1;
  }
  return { entryPath, latestUpdated, pruned };
}

/** All history entries across suites (unsorted). */
export function readAllHistory(dataDir) {
  const root = join(dataDir, 'history');
  if (!existsSync(root)) return [];
  const out = [];
  for (const suite of readdirSync(root)) {
    if (!SUITES.includes(suite)) continue;
    for (const f of readdirSync(join(root, suite))) {
      if (!f.endsWith('.json')) continue;
      try {
        const e = readJson(join(root, suite, f));
        if (e.suite === suite) out.push(e);
      } catch {
        // A corrupt entry is skipped rather than breaking the site.
      }
    }
  }
  return out;
}
