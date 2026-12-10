// Vitest reporter that writes <QA_RESULTS_DIR>/security.results.json in the QA result
// contract (automation/reporting/schema/result.schema.json v1.0) and validates it.
//
// Status mapping: passed/failed as reported; skipped with a note starting "BLOCKED:" is
// blocked (ctx.skip(note) in lib/qa.mjs); any other skip is skipped. attempts, flaky and
// duration come from TestCase.diagnostic() (retryCount, flaky, duration).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const SCHEMA = path.join(ROOT, 'automation', 'reporting', 'schema', 'result.schema.json');
const strip = (s) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '');
const firstLine = (s, n = 600) => strip(s).split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, n);

export function validateResult(doc) {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(fs.readFileSync(SCHEMA, 'utf8')));
  return validate(doc) ? [] : validate.errors.map((e) => `${e.instancePath} ${e.message}`);
}

export default class ContractReporter {
  onInit(vitest) {
    this.vitest = vitest;
    this.startedAt = new Date();
  }

  onTestRunEnd(testModules, unhandledErrors) {
    const resultsDir = process.env.QA_RESULTS_DIR || path.join(ROOT, 'qa-results', 'security');
    fs.mkdirSync(resultsDir, { recursive: true });
    const tests = [];
    const raw = { source: 'vitest 5.1.2', total: 0, passed: 0, failed: 0, skipped: 0 };
    const moduleErrors = [];

    for (const mod of testModules) {
      for (const e of mod.errors()) moduleErrors.push(`${path.basename(mod.moduleId)}: ${firstLine(e.message)}`);
      for (const tc of mod.children.allTests()) {
        const r = tc.result();
        const d = tc.diagnostic();
        const meta = tc.meta();
        const qa = meta.qa;
        raw.total += 1;
        raw[r.state === 'pending' ? 'skipped' : r.state] += 1;
        if (!qa) { moduleErrors.push(`test without case metadata: ${tc.fullName}`); continue; }

        let status = r.state === 'pending' ? 'skipped' : r.state;
        let reason = null;
        if (status === 'skipped') {
          const note = r.note || 'skipped';
          if (note.startsWith('BLOCKED:')) status = 'blocked';
          reason = note.replace(/^BLOCKED:\s*/, '');
        }
        const errText = r.state === 'failed' ? firstLine(r.errors?.map((e) => e.message).join(' | ')) : '';
        if (status === 'failed') {
          reason = qa.defect ? `Known defect (${qa.defect.where}): ${qa.defect.summary}. Assertion: ${errText}` : `Assertion failed: ${errText}`;
        }
        const attempts = (d?.retryCount ?? 0) + 1;
        const flaky = Boolean(d?.flaky);
        const ev = meta.evidence ?? [];
        const lastAttempt = ev.filter((f) => f.endsWith(`.attempt${attempts}.json`));
        tests.push({
          id: qa.id, module: qa.module, feature: qa.feature, title: qa.title, priority: qa.priority,
          tags: qa.tags, roles: qa.roles, preconditions: qa.preconditions ?? null, steps: qa.steps ?? [],
          fixtureRef: qa.fixtureRef ?? null, expected: qa.expected,
          actual: meta.actual ?? (errText || null),
          status, reason, attempts, flaky,
          firstAttemptStatus: flaky || (status === 'failed' && attempts > 1) ? 'failed' : status,
          firstAttemptEvidence: attempts > 1 ? ev.filter((f) => f.endsWith('.attempt1.json')) : [],
          durationMs: Math.max(0, Math.round(d?.duration ?? 0)),
          file: path.relative(ROOT, tc.module.moduleId).split(path.sep).join('/'),
          evidence: lastAttempt.length ? lastAttempt : ev,
        });
      }
    }
    for (const e of unhandledErrors) moduleErrors.push(`unhandled: ${firstLine(e.message)}`);

    const ids = tests.map((t) => t.id);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dupes.length) moduleErrors.push(`duplicate case ids: ${[...new Set(dupes)].join(', ')}`);

    const logDir = process.env.QA_LOG_DIR;
    const artifacts = logDir && fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => `logs/${f}`) : [];
    const sha = process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() || null;
    const infra = moduleErrors.length > 0 || tests.length === 0;
    const doc = {
      schemaVersion: '1.0', suite: 'security', surface: 'api', shard: null,
      run: {
        startedAt: this.startedAt.toISOString(), finishedAt: new Date().toISOString(),
        commit: sha, ref: process.env.GITHUB_REF || null,
        runner: process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local',
        runId: process.env.GITHUB_RUN_ID || null,
        runAttempt: process.env.GITHUB_RUN_ATTEMPT ? parseInt(process.env.GITHUB_RUN_ATTEMPT, 10) : null,
        workflow: process.env.GITHUB_WORKFLOW || null,
        githubRunUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
        command: process.env.QA_SUITE_COMMAND || 'npx vitest run (automation/security)',
        retriesAllowed: this.vitest?.config?.retry ?? 1,
      },
      outcome: infra ? 'infrastructure_error' : 'completed',
      infrastructureError: infra ? (moduleErrors.join('; ') || 'no tests were collected') : null,
      environment: {
        os: `${os.platform()} ${os.release()}`, node: process.version,
        services: JSON.parse(process.env.QA_SERVICES || '{}'),
        browser: null, device: null, appVersion: null,
        apiUrl: process.env.QA_API_URL || null, firebaseProject: process.env.QA_FIREBASE_PROJECT || null,
      },
      rawTotals: raw,
      tests, metrics: [], artifacts,
    };
    const errors = validateResult(doc);
    const file = path.join(resultsDir, 'security.results.json');
    fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
    const count = (s) => tests.filter((t) => t.status === s).length;
    console.log(`\n[contract] ${file}: ${tests.length} cases, ${count('passed')} passed, ${count('failed')} failed, ${count('blocked')} blocked, ${count('skipped')} skipped, ${tests.filter((t) => t.flaky).length} flaky; outcome ${doc.outcome}`);
    if (errors.length) {
      console.error(`[contract] result file does NOT match the schema:\n  ${errors.join('\n  ')}`);
      process.exitCode = 2;
    }
  }
}
