// Excel workbooks. Every string goes through cellText (text cell, formula-escaped, redacted).
import ExcelJS from 'exceljs';
import { join } from 'node:path';
import { cellText, evidenceRef } from './sanitize.mjs';

export const MAIN_SHEETS = ['Executed Test Cases', 'Passed Tests', 'Failed Tests', 'Skipped Tests', 'Blocked Tests', 'Execution Metrics', 'Defect Summary', 'Pass Rate Summary'];

const TEST_COLUMNS = [
  ['ID', 18, (t) => t.id],
  ['Module', 16, (t) => t.module],
  ['Feature', 22, (t) => t.feature],
  ['Title', 44, (t) => t.title],
  ['Priority', 9, (t) => t.priority],
  ['Tags', 20, (t) => t.tags.join(', ')],
  ['Roles', 16, (t) => t.roles.join(', ')],
  ['Preconditions', 30, (t) => t.preconditions],
  ['Steps', 44, (t) => (t.steps ?? []).map((s, i) => `${i + 1}. ${s}`).join('\n')],
  ['Fixture Ref', 20, (t) => t.fixtureRef],
  ['Expected', 36, (t) => t.expected],
  ['Actual', 36, (t) => t.actual],
  ['Status', 10, (t) => t.status],
  ['Reason', 44, (t) => t.reason],
  ['Attempts', 9, (t) => t.attempts],
  ['Flaky', 7, (t) => (t.flaky ? 'yes' : 'no')],
  ['First Attempt Status', 12, (t) => t.firstAttemptStatus ?? ''],
  ['Duration (ms)', 13, (t) => t.durationMs],
  ['Evidence (relative refs)', 36, (t) => (t.evidence ?? []).map(evidenceRef).join('\n')],
  ['First Attempt Evidence (relative refs)', 36, (t) => (t.firstAttemptEvidence ?? []).map(evidenceRef).join('\n')],
  ['Source File(s)', 28, (t) => (t.sourceFiles ?? []).join('\n')],
];

function value(v) {
  return typeof v === 'number' ? v : cellText(v);
}

function addTable(wb, name, columns, rows) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map(([header, width]) => ({ header: cellText(header), width }));
  for (const row of rows) ws.addRow(columns.map(([, , get]) => value(get(row))));
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  ws.eachRow((r, i) => {
    if (i > 1) r.alignment = { vertical: 'top', wrapText: true };
  });
  return ws;
}

const pct = (r) => (r.value === null ? 'N/A' : r.value);

function metricsRows(m) {
  const t = m.totals;
  const run = m.run ?? {};
  return [
    ['Suite', m.label],
    ['Status', m.status],
    ['Exit code', m.exitCode],
    ['Outcome', m.outcome ?? 'no input'],
    ['Commit', run.commit ?? ''],
    ['Ref', run.ref ?? ''],
    ['Run ID', run.runId ?? 'local'],
    ['Run attempt', run.runAttempt ?? ''],
    ['Started (UTC)', run.startedAt ?? ''],
    ['Finished (UTC)', run.finishedAt ?? ''],
    ['Input files', m.inputs.length],
    ['Shards', (run.shards ?? []).map((s) => s ?? 'unsharded').join(', ')],
    ['Total cases', t.total],
    ['Passed (incl. flaky)', t.passed],
    ['Failed', t.failed],
    ['Skipped', t.skipped],
    ['Blocked', t.blocked],
    ['Flaky (passed after retry)', t.flaky],
    ['Executed (passed + failed)', t.executed],
    ['Pass rate = passed / (passed + failed)', pct(m.rates.passRate), 'pct'],
    ['Pass rate denominator', m.rates.passRate.denominator],
    ['Critical passed', m.criticalTotals.passed],
    ['Critical failed', m.criticalTotals.failed],
    ['Critical blocked', m.criticalTotals.blocked],
    ['Critical failure rate = critical failed / (critical passed + critical failed)', pct(m.rates.criticalFailureRate), 'pct'],
    ['Critical failure rate denominator', m.rates.criticalFailureRate.denominator],
    ['Total duration (ms)', m.durationMs],
    ['Coverage (implemented features with >=1 executed case)', m.coverage ? pct(m.coverage.rate) : 'no manifest', 'pct'],
    ['Gates', m.gates.enabled ? (m.gates.passed ? 'passed' : 'BREACHED') : 'not configured'],
    ['Infrastructure problems', m.problems.join('\n') || 'none'],
    ['Warnings', m.warnings.join('\n') || 'none'],
  ];
}

function addKeyValue(wb, name, rows) {
  const ws = addTable(wb, name, [['Metric', 60, (r) => r[0]], ['Value', 70, (r) => r[1]]], rows);
  ws.eachRow((r, i) => {
    const c = r.getCell(2);
    if (i > 1 && typeof c.value === 'number' && rows[i - 2][2] === 'pct') c.numFmt = '0.00%';
  });
  return ws;
}

function addDefects(wb, m) {
  const defects = m.tests.filter((t) => t.status === 'failed');
  return addTable(
    wb,
    'Defect Summary',
    [
      ['ID', 18, (t) => t.id],
      ['Module', 16, (t) => t.module],
      ['Feature', 22, (t) => t.feature],
      ['Title', 44, (t) => t.title],
      ['Priority', 9, (t) => t.priority],
      ['Critical', 9, (t) => (t.tags.includes('critical') ? 'yes' : 'no')],
      ['Known Defect', 12, (t) => (t.tags.includes('known-defect') ? 'yes' : 'no')],
      ['Expected', 36, (t) => t.expected],
      ['Actual', 36, (t) => t.actual],
      ['Reason', 50, (t) => t.reason],
      ['Attempts', 9, (t) => t.attempts],
      ['Evidence (relative refs)', 36, (t) => [...(t.evidence ?? []), ...(t.firstAttemptEvidence ?? [])].map(evidenceRef).join('\n')],
    ],
    defects,
  );
}

function addPassRate(wb, m) {
  const groups = new Map();
  for (const t of m.tests) {
    const g = groups.get(t.module) ?? { passed: 0, failed: 0, skipped: 0, blocked: 0, flaky: 0 };
    g[t.status] += 1;
    if (t.flaky) g.flaky += 1;
    groups.set(t.module, g);
  }
  const row = (scope, c) => {
    const den = c.passed + c.failed;
    return { scope, passed: c.passed, failed: c.failed, den, rate: den ? c.passed / den : 'N/A', skipped: c.skipped, blocked: c.blocked, flaky: c.flaky };
  };
  const rows = [row('ALL', m.totals), row('Critical (tag: critical)', m.criticalTotals), ...[...groups].sort().map(([k, c]) => row(`Module: ${k}`, c))];
  for (const g of m.gates.checks) rows.push({ scope: `Gate: ${g.name} ${g.rule}`, passed: '', failed: '', den: '', rate: g.actual, skipped: '', blocked: '', flaky: g.ok ? 'gate ok' : 'GATE BREACHED' });
  const ws = addTable(
    wb,
    'Pass Rate Summary',
    [
      ['Scope', 40, (r) => r.scope],
      ['Passed', 10, (r) => r.passed],
      ['Failed', 10, (r) => r.failed],
      ['Denominator (passed + failed)', 16, (r) => r.den],
      ['Pass Rate', 12, (r) => r.rate],
      ['Skipped', 10, (r) => r.skipped],
      ['Blocked', 10, (r) => r.blocked],
      ['Flaky / Gate', 16, (r) => r.flaky],
    ],
    rows,
  );
  ws.getColumn(5).numFmt = '0.00%';
  return ws;
}

function addCoverage(wb, m) {
  const cov = m.coverage;
  const rows = cov ? cov.perFeature : [];
  const ws = addTable(
    wb,
    'Coverage',
    [
      ['Feature', 24, (f) => f.id],
      ['Module', 16, (f) => f.module],
      ['Name', 44, (f) => f.name],
      ['Manifest Status', 18, (f) => f.status],
      ['Cases In Run', 12, (f) => f.tests],
      ['Executed Cases', 12, (f) => f.executedTests],
      ['Covered', 10, (f) => (f.status !== 'implemented' ? 'n/a' : f.executedTests > 0 ? 'yes' : 'NO')],
    ],
    rows,
  );
  return ws;
}

function addPerfMetrics(wb, m) {
  return addTable(
    wb,
    'Performance Metrics',
    [
      ['Test ID', 18, (x) => x.testId ?? ''],
      ['Scope', 24, (x) => x.scope ?? ''],
      ['Metric', 28, (x) => x.name],
      ['Value', 14, (x) => (x.value === null ? 'N/A' : x.value)],
      ['Unit', 10, (x) => x.unit],
      ['Threshold', 20, (x) => x.threshold ?? ''],
      ['Provisional', 11, (x) => (x.provisional ? 'yes' : 'no')],
    ],
    m.metrics,
  );
}

function newBook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MuleGraph QA reporting';
  wb.created = new Date(0); // deterministic metadata
  return wb;
}

export async function writeWorkbooks(m, outDir) {
  const written = [];
  const byStatus = (s) => m.tests.filter((t) => t.status === s);
  const executed = m.tests.filter((t) => t.status === 'passed' || t.status === 'failed');
  const uiSuite = m.suite === 'selenium' || m.suite === 'appium';

  const main = newBook();
  addTable(main, 'Executed Test Cases', TEST_COLUMNS, executed);
  addTable(main, 'Passed Tests', TEST_COLUMNS, byStatus('passed'));
  addTable(main, 'Failed Tests', TEST_COLUMNS, byStatus('failed'));
  addTable(main, 'Skipped Tests', TEST_COLUMNS, byStatus('skipped'));
  addTable(main, 'Blocked Tests', TEST_COLUMNS, byStatus('blocked'));
  addKeyValue(main, 'Execution Metrics', metricsRows(m));
  addDefects(main, m);
  addPassRate(main, m);
  if (m.coverage) addCoverage(main, m);
  if (m.metrics.length) addPerfMetrics(main, m);
  await main.xlsx.writeFile(join(outDir, 'Automation_Test_Report.xlsx'));
  written.push('Automation_Test_Report.xlsx');

  if (uiSuite) {
    const p = newBook();
    addTable(p, 'Passed Tests', TEST_COLUMNS, byStatus('passed'));
    await p.xlsx.writeFile(join(outDir, 'Passed_Test_Cases.xlsx'));
    const f = newBook();
    addTable(f, 'Failed Tests', TEST_COLUMNS, byStatus('failed'));
    await f.xlsx.writeFile(join(outDir, 'Failed_Test_Cases.xlsx'));
    written.push('Passed_Test_Cases.xlsx', 'Failed_Test_Cases.xlsx');
  }

  const s = newBook();
  addKeyValue(s, 'Execution Metrics', metricsRows(m));
  addPassRate(s, m);
  addDefects(s, m);
  if (m.coverage) addCoverage(s, m);
  if (m.metrics.length) addPerfMetrics(s, m);
  await s.xlsx.writeFile(join(outDir, 'Execution_Summary.xlsx'));
  written.push('Execution_Summary.xlsx');
  return written;
}
