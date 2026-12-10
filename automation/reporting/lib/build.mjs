// Orchestrates `report build`: model -> every output we can write.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel } from './compute.mjs';
import { dashboard, executionReport, trends } from './html.mjs';
import { stripSensitive } from './sanitize.mjs';
import { summaryJson, summaryMarkdown } from './summary.mjs';

const PUBLIC_TEST_FIELDS = ['id', 'module', 'feature', 'title', 'priority', 'tags', 'roles', 'status', 'reason', 'attempts', 'flaky', 'durationMs', 'conflict'];

/** Reduced model for the public Pages bundle: no steps, fixtures, actual values, evidence, logs, environment or input paths. */
export function publicModel(m) {
  const tests = m.tests.map((t) => Object.fromEntries(PUBLIC_TEST_FIELDS.filter((k) => k in t).map((k) => [k, t[k]])));
  return stripSensitive({
    reportVersion: m.reportVersion,
    suite: m.suite,
    surface: m.surface,
    label: m.label,
    status: m.status,
    exitCode: m.exitCode,
    outcome: m.outcome,
    problems: m.problems,
    warnings: m.warnings,
    run: m.run && { ...m.run },
    environment: null,
    totals: m.totals,
    criticalTotals: m.criticalTotals,
    rates: m.rates,
    durationMs: m.durationMs,
    gates: m.gates,
    reconciliation: m.reconciliation,
    duplicates: m.duplicates.map((d) => ({ ...d, files: [] })),
    coverage: m.coverage,
    tests,
    metrics: m.metrics,
    generatedAt: m.generatedAt,
  });
}

function readHistory(path, warnings) {
  if (!path) return [];
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(data) ? data : Array.isArray(data.entries) ? data.entries : [];
  } catch (err) {
    warnings.push(`History unreadable (${err.message}); trends show no history.`);
    return [];
  }
}

/**
 * @param {object} opts { suite, inDir, outDir, manifestPath, rawPath, thresholds, historyPath, isPublic, log }
 * @returns {Promise<{ exitCode:number, model:object, written:string[] }>}
 */
export async function build(opts) {
  const log = opts.log ?? ((s) => process.stdout.write(`${s}\n`));
  const model = buildModel(opts);
  mkdirSync(opts.outDir, { recursive: true });
  const written = [];
  const tryWrite = async (name, fn) => {
    try {
      await fn();
      written.push(name);
    } catch (err) {
      model.problems.push(`Could not write ${name}: ${err.message}`);
    }
  };
  const history = readHistory(opts.historyPath, model.warnings);

  if (opts.isPublic) {
    const pub = publicModel(model);
    await tryWrite('public-results.json', () => writeFileSync(join(opts.outDir, 'public-results.json'), `${JSON.stringify(pub, null, 2)}\n`));
    await tryWrite('execution-report.html', () => writeFileSync(join(opts.outDir, 'execution-report.html'), executionReport(pub, { isPublic: true })));
    await tryWrite('dashboard.html', () => writeFileSync(join(opts.outDir, 'dashboard.html'), dashboard(pub)));
  } else {
    await tryWrite('xlsx', async () => {
      const { writeWorkbooks } = await import('./xlsx.mjs');
      written.push(...(await writeWorkbooks(model, opts.outDir)));
    });
    await tryWrite('execution-report.html', () => writeFileSync(join(opts.outDir, 'execution-report.html'), executionReport(model)));
    await tryWrite('dashboard.html', () => writeFileSync(join(opts.outDir, 'dashboard.html'), dashboard(model)));
    await tryWrite('trends.html', () => writeFileSync(join(opts.outDir, 'trends.html'), trends(model.label, history, model.suite)));
  }

  // Exit code may change if a writer failed: recompute before the JSON/Markdown outputs.
  if (model.problems.length && model.exitCode !== 3) {
    model.exitCode = 3;
    model.status = 'infrastructure_failure';
  }
  await tryWrite('summary.json', () => writeFileSync(join(opts.outDir, 'summary.json'), `${JSON.stringify(summaryJson(model), null, 2)}\n`));
  if (!opts.isPublic) {
    await tryWrite('execution-results.json', () => writeFileSync(join(opts.outDir, 'execution-results.json'), `${JSON.stringify(stripSensitive(model), null, 2)}\n`));
    const md = summaryMarkdown(model);
    await tryWrite('summary.md', () => writeFileSync(join(opts.outDir, 'summary.md'), md));
    if (process.env.GITHUB_STEP_SUMMARY) {
      try {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
      } catch (err) {
        log(`warning: could not append to GITHUB_STEP_SUMMARY: ${err.message}`);
      }
    }
  }

  const t = model.totals;
  log(`${model.label}: ${model.status} (exit ${model.exitCode})`);
  log(`  total ${t.total} | passed ${t.passed} | failed ${t.failed} | skipped ${t.skipped} | blocked ${t.blocked} | flaky ${t.flaky} | executed ${t.executed}`);
  log(`  pass rate ${model.rates.passRate.display} (${model.rates.passRate.numerator}/${model.rates.passRate.denominator}) | critical failure rate ${model.rates.criticalFailureRate.display} (${model.rates.criticalFailureRate.numerator}/${model.rates.criticalFailureRate.denominator})`);
  if (model.coverage) log(`  coverage ${model.coverage.rate.display} (${model.coverage.coveredFeatures}/${model.coverage.implementedFeatures} implemented ${model.coverage.surface} features)`);
  if (model.gates.enabled) log(`  gates ${model.gates.passed ? 'passed' : 'BREACHED'}: ${model.gates.checks.map((g) => `${g.name} ${g.actual} ${g.ok ? 'ok' : 'FAIL'}`).join('; ')}`);
  for (const p of model.problems) log(`  infrastructure: ${p}`);
  for (const w of model.warnings) log(`  warning: ${w}`);
  log(`  wrote ${written.filter((w) => w !== 'xlsx').join(', ')} -> ${opts.outDir}`);
  return { exitCode: model.exitCode, model, written };
}
