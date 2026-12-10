#!/usr/bin/env node
// MuleGraph QA reporting CLI. See ../README.md.
//   build          validate + merge *.results.json and write reports (exit 0 ok, 1 failures/gate breach, 3 infrastructure failure)
//   history-upsert add one suite's public bundle to the history data dir (used by deploy-reports.yml)
//   site           render the GitHub Pages site from the history data dir
// Usage errors exit 2.
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { build } from '../lib/build.mjs';
import { SUITES, parseThresholds } from '../lib/compute.mjs';
import { DEFAULT_CAP, upsert } from '../lib/history.mjs';
import { buildSite } from '../lib/site.mjs';

const USAGE = `Usage:
  report.mjs build --suite <${SUITES.join('|')}> --in <dir> --out <dir>
                   [--manifest automation/coverage-manifest.json] [--raw <runner totals json>]
                   [--thresholds pass=95,critical-fail=5] [--history <history json>] [--public] [--require-executed]
  report.mjs history-upsert --data <dir> --bundle <suite bundle dir> --suite <suite>
                   --run-id <id> --run-attempt <n> --created-at <iso> [--run-number <n>] [--run-url <url>] [--cap ${DEFAULT_CAP}]
  report.mjs site --data <dir> --out <dir>`;

function fail(msg) {
  process.stderr.write(`${msg}\n\n${USAGE}\n`);
  process.exit(2);
}

const [command, ...rest] = process.argv.slice(2);
let args;
try {
  ({ values: args } = parseArgs({
    args: rest,
    options: {
      suite: { type: 'string' },
      in: { type: 'string' },
      out: { type: 'string' },
      manifest: { type: 'string' },
      raw: { type: 'string' },
      thresholds: { type: 'string' },
      history: { type: 'string' },
      public: { type: 'boolean', default: false },
      'require-executed': { type: 'boolean', default: false },
      data: { type: 'string' },
      bundle: { type: 'string' },
      'run-id': { type: 'string' },
      'run-attempt': { type: 'string' },
      'run-number': { type: 'string' },
      'run-url': { type: 'string' },
      'created-at': { type: 'string' },
      cap: { type: 'string' },
    },
    strict: true,
  }));
} catch (err) {
  fail(err.message);
}

if (command === 'build') {
  if (!SUITES.includes(args.suite)) fail(`--suite must be one of ${SUITES.join(', ')}`);
  if (!args.in || !args.out) fail('--in and --out are required');
  let thresholds;
  try {
    thresholds = parseThresholds(args.thresholds);
  } catch (err) {
    fail(err.message);
  }
  const { exitCode } = await build({
    suite: args.suite,
    inDir: resolve(args.in),
    outDir: resolve(args.out),
    manifestPath: args.manifest && resolve(args.manifest),
    rawPath: args.raw && resolve(args.raw),
    historyPath: args.history && resolve(args.history),
    thresholds,
    isPublic: args.public,
    requireExecuted: args['require-executed'],
  });
  process.exitCode = exitCode;
} else if (command === 'history-upsert') {
  for (const k of ['data', 'bundle', 'suite', 'run-id', 'run-attempt', 'created-at']) if (!args[k]) fail(`--${k} is required`);
  try {
    const r = upsert({
      dataDir: resolve(args.data),
      bundleDir: resolve(args.bundle),
      suite: args.suite,
      runId: args['run-id'],
      runAttempt: args['run-attempt'],
      createdAt: args['created-at'],
      runNumber: args['run-number'],
      runUrl: args['run-url'],
      cap: args.cap ? Number(args.cap) : DEFAULT_CAP,
    });
    process.stdout.write(`history: ${args.suite} run ${args['run-id']}#${args['run-attempt']} stored; latest ${r.latestUpdated ? 'updated' : 'kept (stored latest is newer)'}; pruned ${r.pruned}\n`);
  } catch (err) {
    process.stderr.write(`history-upsert failed: ${err.message}\n`);
    process.exitCode = 3;
  }
} else if (command === 'site') {
  if (!args.data || !args.out) fail('--data and --out are required');
  const written = buildSite({ dataDir: resolve(args.data), outDir: resolve(args.out) });
  process.stdout.write(`site: wrote ${written.length} pages to ${resolve(args.out)}\n`);
} else {
  fail(command ? `Unknown command ${command}` : 'No command given');
}
