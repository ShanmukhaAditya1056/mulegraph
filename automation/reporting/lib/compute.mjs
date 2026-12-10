// Load, validate, merge shards and compute metrics. Pure data: no file output here.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { validateResult } from './validate.mjs';

export const SUITES = ['selenium', 'appium', 'performance', 'security'];
export const SUITE_SURFACE = { selenium: 'web', appium: 'android', performance: 'api', security: 'api' };
export const SUITE_LABEL = { selenium: 'Web (Selenium)', appium: 'Android (Appium)', performance: 'Performance (k6)', security: 'Backend (API & security)' };

export function findResultFiles(dir) {
  if (!dir || !existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.endsWith('.results.json')) out.push(p);
    }
  };
  walk(dir);
  return out;
}

/** Parse "pass=95,critical-fail=5" into { pass: 95, criticalFail: 5 }. Throws on bad input. */
export function parseThresholds(text) {
  if (!text) return null;
  const out = {};
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(pass|critical-fail)=(\d+(?:\.\d+)?)$/.exec(part);
    if (!m) throw new Error(`Bad threshold "${part}". Use pass=<0-100>,critical-fail=<0-100>.`);
    const v = Number(m[2]);
    if (v < 0 || v > 100) throw new Error(`Threshold out of range: ${part}`);
    out[m[1] === 'pass' ? 'pass' : 'criticalFail'] = v;
  }
  return out;
}

function count(tests) {
  const c = { total: tests.length, passed: 0, failed: 0, skipped: 0, blocked: 0, flaky: 0 };
  for (const t of tests) {
    c[t.status] += 1;
    if (t.flaky) c.flaky += 1;
  }
  c.executed = c.passed + c.failed;
  return c;
}

function rate(num, den) {
  return den === 0 ? { value: null, display: 'N/A', numerator: num, denominator: den } : { value: num / den, display: `${((num / den) * 100).toFixed(2)}%`, numerator: num, denominator: den };
}

/**
 * Raw runner totals count blocked cases as skipped (runners only know pass/fail/pending),
 * and flaky cases as passed. Compare only the fields the runner reported.
 */
function reconcile(raw, c, label) {
  const expected = { total: c.total, passed: c.passed, failed: c.failed, skipped: c.skipped + c.blocked };
  const diffs = [];
  for (const k of ['total', 'passed', 'failed', 'skipped']) {
    if (typeof raw[k] === 'number' && raw[k] !== expected[k]) diffs.push(`${k}: runner ${raw[k]} vs normalized ${expected[k]}${k === 'skipped' ? ' (skipped + blocked)' : ''}`);
  }
  return { label, source: raw.source ?? null, raw, normalized: expected, ok: diffs.length === 0, diffs };
}

const META_FIELDS = ['module', 'feature', 'title', 'priority'];

function mergeTests(entries) {
  // entries: [{ test, file, order }] already sorted chronologically.
  const byId = new Map();
  for (const e of entries) {
    if (!byId.has(e.test.id)) byId.set(e.test.id, []);
    byId.get(e.test.id).push(e);
  }
  const tests = [];
  const duplicates = [];
  for (const [id, occ] of byId) {
    if (occ.length === 1) {
      tests.push({ ...occ[0].test, sourceFiles: [occ[0].file] });
      continue;
    }
    const first = occ[0].test;
    const last = occ.at(-1).test;
    const conflicts = [];
    for (const f of META_FIELDS) {
      const vals = [...new Set(occ.map((o) => o.test[f]))];
      if (vals.length > 1) conflicts.push(`${f} differs: ${vals.join(' | ')}`);
    }
    const statuses = occ.map((o) => o.test.status);
    // A retry history is failed... then a final status. Anything else (e.g. passed then skipped) is a conflict.
    const earlier = statuses.slice(0, -1);
    if (earlier.some((s) => s !== 'failed')) conflicts.push(`statuses across shards: ${statuses.join(' -> ')}`);
    const attempts = occ.reduce((n, o) => n + o.test.attempts, 0);
    const sawFailure = occ.slice(0, -1).some((o) => o.test.status === 'failed') || first.firstAttemptStatus === 'failed';
    const merged = {
      ...last,
      attempts,
      firstAttemptStatus: first.firstAttemptStatus ?? first.status,
      firstAttemptEvidence: first.firstAttemptEvidence?.length ? first.firstAttemptEvidence : first.evidence ?? [],
      flaky: last.status === 'passed' && (last.flaky || sawFailure),
      sourceFiles: occ.map((o) => o.file),
      duplicate: true,
      conflict: conflicts.length > 0,
    };
    tests.push(merged);
    duplicates.push({ id, occurrences: occ.length, files: occ.map((o) => o.file), statuses, attempts, finalStatus: last.status, conflict: conflicts.length > 0, conflicts });
  }
  tests.sort((a, b) => a.id.localeCompare(b.id));
  return { tests, duplicates };
}

function coverage(manifest, surface, tests) {
  if (!manifest) return null;
  const features = manifest.features.filter((f) => f.surface === surface);
  const featureIds = new Set(manifest.features.map((f) => f.id));
  const executedByFeature = new Map();
  for (const t of tests) {
    if (t.status !== 'passed' && t.status !== 'failed') continue;
    executedByFeature.set(t.feature, (executedByFeature.get(t.feature) ?? 0) + 1);
  }
  const implemented = features.filter((f) => f.status === 'implemented');
  const covered = implemented.filter((f) => executedByFeature.has(f.id));
  const byStatus = {};
  for (const f of features) byStatus[f.status] = (byStatus[f.status] ?? 0) + 1;
  const manifestIds = new Set(features.flatMap((f) => f.testIds ?? []));
  const actualIds = new Set(tests.map((t) => t.id));
  return {
    surface,
    featuresBySurfaceStatus: byStatus,
    implementedFeatures: implemented.length,
    coveredFeatures: covered.length,
    rate: rate(covered.length, implemented.length),
    uncoveredFeatures: implemented.filter((f) => !executedByFeature.has(f.id)).map((f) => ({ id: f.id, module: f.module, name: f.name })),
    notAutomatable: features.filter((f) => f.status !== 'implemented').map((f) => ({ id: f.id, status: f.status, blocker: f.blocker ?? null })),
    perFeature: features.map((f) => ({ id: f.id, module: f.module, name: f.name, status: f.status, executedTests: executedByFeature.get(f.id) ?? 0, tests: tests.filter((t) => t.feature === f.id).length })),
    unknownFeatureRefs: [...new Set(tests.filter((t) => !featureIds.has(t.feature)).map((t) => t.feature))],
    manifestIdsMissingFromRun: [...manifestIds].filter((id) => !actualIds.has(id)).sort(),
    runIdsMissingFromManifest: [...actualIds].filter((id) => !manifestIds.has(id)).sort(),
  };
}

/**
 * Build the normalized, merged result plus all metrics.
 * @returns {object} report model; model.exitCode is 0, 1 or 3.
 */
export function buildModel({ suite, inDir, manifestPath, rawPath, thresholds, requireExecuted }) {
  const problems = []; // infrastructure-level problems -> exit 3
  const warnings = [];
  const inputs = [];
  const files = findResultFiles(inDir);
  if (!inDir || !existsSync(inDir)) problems.push(`Input directory not found: ${inDir}`);
  else if (files.length === 0) problems.push(`No *.results.json files in ${inDir} (empty run).`);

  const docs = [];
  for (const path of files) {
    const rel = relative(inDir, path).replace(/\\/g, '/');
    let data;
    try {
      data = JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
      problems.push(`${rel}: not valid JSON (${err.message})`);
      inputs.push({ file: rel, valid: false, errors: [`invalid JSON: ${err.message}`] });
      continue;
    }
    const errors = validateResult(data);
    if (errors.length) {
      problems.push(`${rel}: schema validation failed: ${errors.join('; ')}`);
      inputs.push({ file: rel, valid: false, errors });
      continue;
    }
    if (data.suite !== suite) {
      problems.push(`${rel}: suite is "${data.suite}" but --suite ${suite} was requested`);
      inputs.push({ file: rel, valid: false, errors: [`suite mismatch: ${data.suite}`] });
      continue;
    }
    if (data.surface !== SUITE_SURFACE[suite]) warnings.push(`${rel}: surface "${data.surface}" is unusual for suite ${suite}`);
    if (data.outcome === 'infrastructure_error') problems.push(`${rel}: runner reported infrastructure_error: ${data.infrastructureError}`);
    inputs.push({ file: rel, valid: true, shard: data.shard ?? null, outcome: data.outcome, tests: data.tests.length, runId: data.run.runId, runAttempt: data.run.runAttempt, finishedAt: data.run.finishedAt });
    docs.push({ file: rel, data });
  }

  docs.sort((a, b) => a.data.run.finishedAt.localeCompare(b.data.run.finishedAt) || a.file.localeCompare(b.file));

  // Reconciliation, per input file (runner totals describe that file's run).
  const reconciliation = [];
  for (const d of docs) {
    if (d.data.rawTotals) reconciliation.push(reconcile(d.data.rawTotals, count(d.data.tests), d.file));
  }

  const entries = docs.flatMap((d, order) => d.data.tests.map((test) => ({ test, file: d.file, order })));
  const { tests, duplicates } = mergeTests(entries);
  const totals = count(tests);

  if (rawPath) {
    try {
      const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
      reconciliation.push(reconcile(raw.rawTotals ?? raw, totals, `--raw ${rawPath.replace(/\\/g, '/').split('/').at(-1)} (merged run)`));
    } catch (err) {
      problems.push(`--raw file unreadable: ${err.message}`);
    }
  }
  for (const r of reconciliation.filter((x) => !x.ok)) problems.push(`Totals do not reconcile with runner (${r.label}): ${r.diffs.join('; ')}`);
  for (const d of duplicates.filter((x) => x.conflict)) warnings.push(`Conflicting duplicate ${d.id} across ${d.files.join(', ')}: ${d.conflicts.join('; ')}`);

  const anyCompleted = docs.some((d) => d.data.outcome === 'completed');
  if (docs.length > 0 && anyCompleted && tests.length === 0) problems.push('Completed run contains zero tests (empty run).');
  else if (requireExecuted && anyCompleted && totals.executed === 0) problems.push('No required test cases were executed.');

  const commits = [...new Set(docs.map((d) => d.data.run.commit).filter(Boolean))];
  if (commits.length > 1) warnings.push(`Shards report different commits: ${commits.join(', ')}`);

  const critical = tests.filter((t) => t.tags.includes('critical'));
  const criticalTotals = count(critical);
  const rates = {
    passRate: rate(totals.passed, totals.executed),
    criticalFailureRate: rate(criticalTotals.failed, criticalTotals.executed),
  };

  let manifest = null;
  if (manifestPath) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      warnings.push(`Coverage manifest unreadable: ${err.message}`);
    }
  }
  const cov = coverage(manifest, SUITE_SURFACE[suite], tests);

  const gates = { enabled: Boolean(thresholds), thresholds: thresholds ?? null, checks: [], passed: true };
  if (thresholds) {
    if (thresholds.pass !== undefined) {
      const r = rates.passRate;
      const ok = r.value !== null && r.value * 100 >= thresholds.pass;
      gates.checks.push({ name: 'pass rate', rule: `>= ${thresholds.pass}%`, actual: r.display, ok, note: r.value === null ? 'no executed tests (denominator 0)' : null });
    }
    if (thresholds.criticalFail !== undefined) {
      const r = rates.criticalFailureRate;
      const ok = r.value === null || r.value * 100 <= thresholds.criticalFail;
      gates.checks.push({ name: 'critical failure rate', rule: `<= ${thresholds.criticalFail}%`, actual: r.display, ok, note: r.value === null ? 'no executed critical tests' : null });
    }
    const blockedCritical = critical.filter((t) => t.status === 'blocked').map((t) => t.id);
    gates.checks.push({ name: 'no blocked critical cases', rule: '0 blocked critical', actual: blockedCritical.length ? blockedCritical.join(', ') : '0', ok: blockedCritical.length === 0, note: null });
    gates.passed = gates.checks.every((c) => c.ok);
  }

  const runs = docs.map((d) => d.data.run);
  const firstRun = runs[0] ?? {};
  const run = docs.length
    ? {
        startedAt: runs.map((r) => r.startedAt).sort()[0],
        finishedAt: runs.map((r) => r.finishedAt).sort().at(-1),
        commit: commits[0] ?? null,
        ref: firstRun.ref ?? null,
        runner: firstRun.runner,
        runId: firstRun.runId ?? null,
        runAttempt: firstRun.runAttempt ?? null,
        workflow: firstRun.workflow ?? null,
        githubRunUrl: firstRun.githubRunUrl ?? null,
        shards: docs.map((d) => d.data.shard ?? null),
      }
    : null;

  const infra = problems.length > 0;
  const exitCode = infra ? 3 : totals.failed > 0 || !gates.passed ? 1 : 0;
  const status = infra ? 'infrastructure_failure' : exitCode === 1 ? 'failed' : 'passed';
  const durationMs = tests.reduce((n, t) => n + t.durationMs, 0);

  return {
    reportVersion: '1.0',
    contractVersion: '1.0',
    generatedAt: new Date().toISOString(),
    suite,
    surface: SUITE_SURFACE[suite],
    label: SUITE_LABEL[suite],
    status,
    exitCode,
    outcome: docs.some((d) => d.data.outcome === 'infrastructure_error') ? 'infrastructure_error' : docs.length ? 'completed' : null,
    infrastructureErrors: docs.filter((d) => d.data.infrastructureError).map((d) => ({ file: d.file, error: d.data.infrastructureError })),
    problems,
    warnings,
    run,
    environment: docs[0]?.data.environment ?? null,
    inputs,
    totals,
    criticalTotals,
    rates,
    durationMs,
    gates,
    reconciliation,
    duplicates,
    coverage: cov,
    tests,
    metrics: docs.flatMap((d) => d.data.metrics ?? []),
    artifacts: docs.flatMap((d) => d.data.artifacts ?? []),
  };
}
