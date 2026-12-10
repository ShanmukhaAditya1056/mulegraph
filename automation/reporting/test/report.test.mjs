import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { MAIN_SHEETS } from '../lib/xlsx.mjs';
import { upsert, isNewer } from '../lib/history.mjs';
import { buildSite } from '../lib/site.mjs';
import { cellText } from '../lib/sanitize.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'bin', 'report.mjs');
const FIXTURES = join(ROOT, 'fixtures');
const MANIFEST = join(ROOT, '..', 'coverage-manifest.json');
const scratch = mkdtempSync(join(tmpdir(), 'qa-reporting-test-'));
let n = 0;

const fixture = (name) => JSON.parse(readFileSync(join(FIXTURES, `${name}.results.json`), 'utf8'));

/** Write result docs into a fresh input dir; returns its path. */
function inputDir(docs) {
  const dir = join(scratch, `in-${++n}`);
  mkdirSync(dir, { recursive: true });
  docs.forEach((d, i) => writeFileSync(join(dir, `selenium-${i + 1}.results.json`), typeof d === 'string' ? d : JSON.stringify(d)));
  return dir;
}

function run(args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env } });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function buildFrom(docs, extra = [], suite = 'selenium') {
  const inDir = inputDir(docs);
  const out = join(scratch, `out-${n}`);
  const r = run(['build', '--suite', suite, '--in', inDir, '--out', out, '--manifest', MANIFEST, ...extra]);
  const json = existsSync(join(out, 'execution-results.json')) ? JSON.parse(readFileSync(join(out, 'execution-results.json'), 'utf8')) : null;
  return { ...r, out, json };
}

async function book(path) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  return wb;
}
const dataRows = (ws) => ws.rowCount - 1;
function metric(ws, label) {
  let v;
  ws.eachRow((row) => {
    if (row.getCell(1).value === label) v = row.getCell(2).value;
  });
  return v;
}
const htmlTile = (html, label) => Number(new RegExp(`data-metric="${label}"><b>(\\d+)</b>`).exec(html)?.[1]);

const EXPECTED = {
  passed: { code: 0, totals: { total: 1, passed: 1, failed: 0, skipped: 0, blocked: 0, flaky: 0 } },
  failed: { code: 1, totals: { total: 1, passed: 0, failed: 1, skipped: 0, blocked: 0, flaky: 0 } },
  flaky: { code: 0, totals: { total: 1, passed: 1, failed: 0, skipped: 0, blocked: 0, flaky: 1 } },
  skipped: { code: 0, totals: { total: 1, passed: 0, failed: 0, skipped: 1, blocked: 0, flaky: 0 } },
  blocked: { code: 0, totals: { total: 1, passed: 0, failed: 0, skipped: 0, blocked: 1, flaky: 0 } },
  'infra-failure': { code: 3, totals: { total: 0, passed: 0, failed: 0, skipped: 0, blocked: 0, flaky: 0 } },
  mixed: { code: 1, totals: { total: 6, passed: 3, failed: 1, skipped: 1, blocked: 1, flaky: 1 } },
};

describe('every fixture', () => {
  for (const [name, exp] of Object.entries(EXPECTED)) {
    test(`${name}: exit ${exp.code}, xlsx/JSON/HTML totals agree`, async () => {
      const r = buildFrom([fixture(name)]);
      assert.equal(r.code, exp.code, r.stdout + r.stderr);
      for (const [k, v] of Object.entries(exp.totals)) assert.equal(r.json.totals[k], v, `json ${k}`);

      const wb = await book(join(r.out, 'Automation_Test_Report.xlsx'));
      assert.deepEqual(wb.worksheets.map((w) => w.name), [...MAIN_SHEETS, 'Coverage']);
      const t = r.json.totals;
      assert.equal(dataRows(wb.getWorksheet('Executed Test Cases')), t.executed);
      assert.equal(dataRows(wb.getWorksheet('Passed Tests')), t.passed);
      assert.equal(dataRows(wb.getWorksheet('Failed Tests')), t.failed);
      assert.equal(dataRows(wb.getWorksheet('Skipped Tests')), t.skipped);
      assert.equal(dataRows(wb.getWorksheet('Blocked Tests')), t.blocked);
      assert.equal(dataRows(wb.getWorksheet('Defect Summary')), t.failed);
      const em = wb.getWorksheet('Execution Metrics');
      assert.equal(metric(em, 'Total cases'), t.total);
      assert.equal(metric(em, 'Passed (incl. flaky)'), t.passed);
      assert.equal(metric(em, 'Failed'), t.failed);
      assert.equal(metric(em, 'Skipped'), t.skipped);
      assert.equal(metric(em, 'Blocked'), t.blocked);
      assert.equal(metric(em, 'Flaky (passed after retry)'), t.flaky);
      assert.equal(metric(em, 'Executed (passed + failed)'), t.executed);
      for (const ws of wb.worksheets) {
        assert.equal(ws.views[0].state, 'frozen', `${ws.name} frozen header`);
        assert.ok(ws.autoFilter, `${ws.name} autofilter`);
        assert.ok(ws.getRow(1).getCell(1).value, `${ws.name} keeps headers`);
      }

      const html = readFileSync(join(r.out, 'execution-report.html'), 'utf8');
      for (const [label, key] of [['Total', 'total'], ['Passed', 'passed'], ['Failed', 'failed'], ['Skipped', 'skipped'], ['Blocked', 'blocked'], ['Flaky', 'flaky'], ['Executed', 'executed']]) assert.equal(htmlTile(html, label), t[key], `html ${label}`);
      const dash = readFileSync(join(r.out, 'dashboard.html'), 'utf8');
      assert.equal(htmlTile(dash, 'Total'), t.total);

      for (const f of ['Passed_Test_Cases.xlsx', 'Failed_Test_Cases.xlsx', 'Execution_Summary.xlsx', 'trends.html', 'summary.md', 'summary.json']) assert.ok(existsSync(join(r.out, f)), f);
      const passedBook = await book(join(r.out, 'Passed_Test_Cases.xlsx'));
      assert.equal(dataRows(passedBook.worksheets[0]), t.passed);
      const failedBook = await book(join(r.out, 'Failed_Test_Cases.xlsx'));
      assert.equal(dataRows(failedBook.worksheets[0]), t.failed);
      assert.match(readFileSync(join(r.out, 'trends.html'), 'utf8'), /No history yet/);
    });
  }
});

describe('exit codes and flags', () => {
  test('flaky case is flagged in JSON, xlsx and HTML', async () => {
    const r = buildFrom([fixture('flaky')]);
    assert.equal(r.code, 0);
    assert.equal(r.json.tests[0].flaky, true);
    const ws = (await book(join(r.out, 'Automation_Test_Report.xlsx'))).getWorksheet('Passed Tests');
    const header = ws.getRow(1).values;
    assert.equal(ws.getRow(2).getCell(header.indexOf('Flaky')).value, 'yes');
    assert.equal(ws.getRow(2).getCell(header.indexOf('First Attempt Evidence (relative refs)')).value, 'screenshots/WEB-CASES-003-attempt1.png');
  });

  test('blocked critical case: 0 without gate, 1 with gate', () => {
    const doc = fixture('blocked');
    doc.tests[0].tags.push('critical');
    assert.equal(buildFrom([doc]).code, 0);
    const gated = buildFrom([doc], ['--thresholds', 'pass=95,critical-fail=5']);
    assert.equal(gated.code, 1);
    assert.equal(gated.json.gates.passed, false);
    assert.ok(gated.json.gates.checks.find((c) => c.name === 'no blocked critical cases' && !c.ok));
  });

  test('blocked non-critical with critical-fail gate only stays 0', () => {
    assert.equal(buildFrom([fixture('blocked')], ['--thresholds', 'critical-fail=5']).code, 0);
  });

  test('pass-rate gate: 75% breaches 95, 100% passes, N/A breaches', () => {
    assert.equal(buildFrom([fixture('mixed')], ['--thresholds', 'pass=95']).code, 1);
    assert.equal(buildFrom([fixture('passed')], ['--thresholds', 'pass=95,critical-fail=5']).code, 0);
    const na = buildFrom([fixture('skipped')], ['--thresholds', 'pass=95']);
    assert.equal(na.code, 1);
    assert.match(na.json.gates.checks[0].note, /denominator 0/);
  });

  test('empty input directory is an infrastructure failure', () => {
    const out = join(scratch, 'empty-out');
    const dir = join(scratch, 'empty-in');
    mkdirSync(dir, { recursive: true });
    const r = run(['build', '--suite', 'selenium', '--in', dir, '--out', out]);
    assert.equal(r.code, 3);
    assert.match(readFileSync(join(out, 'summary.md'), 'utf8'), /empty run/);
    assert.ok(existsSync(join(out, 'Automation_Test_Report.xlsx')), 'reports still written');
  });

  test('completed run with zero tests is an infrastructure failure', () => {
    const doc = fixture('passed');
    doc.tests = [];
    assert.equal(buildFrom([doc]).code, 3);
  });

  test('schema-invalid file is an infrastructure failure with errors in the summary', () => {
    const doc = fixture('passed');
    doc.tests[0].status = 'exploded';
    delete doc.run.commit;
    const r = buildFrom([doc]);
    assert.equal(r.code, 3);
    const md = readFileSync(join(r.out, 'summary.md'), 'utf8');
    assert.match(md, /schema validation failed/);
    assert.match(md, /commit/);
    assert.ok(r.json.inputs[0].errors.length >= 2);
  });

  test('non-JSON file is an infrastructure failure', () => {
    assert.equal(buildFrom(['{not json']).code, 3);
  });

  test('suite mismatch is an infrastructure failure', () => {
    assert.equal(buildFrom([fixture('passed')], [], 'appium').code, 3);
  });

  test('bad CLI usage exits 2', () => {
    assert.equal(run(['build', '--suite', 'nope', '--in', 'x', '--out', 'y']).code, 2);
    assert.equal(run(['build', '--suite', 'selenium', '--in', 'x', '--out', 'y', '--thresholds', 'pass=abc']).code, 2);
  });
});

describe('rates', () => {
  test('N/A rates when denominators are 0, in JSON, xlsx and HTML', async () => {
    const r = buildFrom([fixture('skipped')]);
    assert.equal(r.json.rates.passRate.value, null);
    assert.equal(r.json.rates.passRate.display, 'N/A');
    assert.equal(r.json.rates.passRate.denominator, 0);
    assert.equal(r.json.rates.criticalFailureRate.display, 'N/A');
    const em = (await book(join(r.out, 'Automation_Test_Report.xlsx'))).getWorksheet('Execution Metrics');
    assert.equal(metric(em, 'Pass rate = passed / (passed + failed)'), 'N/A');
    assert.equal(metric(em, 'Pass rate denominator'), 0);
    assert.match(readFileSync(join(r.out, 'execution-report.html'), 'utf8'), /id="pass-rate">N\/A \(denominator 0\)/);
  });

  test('mixed: pass rate 3/4, critical failure 0/1, coverage counts executed cases only', () => {
    const r = buildFrom([fixture('mixed')]);
    assert.equal(r.json.rates.passRate.numerator, 3);
    assert.equal(r.json.rates.passRate.denominator, 4);
    assert.equal(r.json.rates.criticalFailureRate.denominator, 1);
    assert.equal(r.json.coverage.coveredFeatures, 2); // WEB-AUTH-SIGNIN, WEB-CASES; WEB-NETWORKS only blocked
    assert.ok(r.json.coverage.uncoveredFeatures.some((f) => f.id === 'WEB-NETWORKS'));
    assert.ok(r.json.coverage.runIdsMissingFromManifest.includes('WEB-CASES-007'));
    assert.equal(r.json.reconciliation[0].ok, true);
  });
});

describe('security', () => {
  test('=HYPERLINK value is a text cell with a leading apostrophe, never a formula', async () => {
    const r = buildFrom([fixture('mixed')]);
    const ws = (await book(join(r.out, 'Automation_Test_Report.xlsx'))).getWorksheet('Passed Tests');
    const header = ws.getRow(1).values;
    let cell;
    ws.eachRow((row, i) => {
      if (i > 1 && row.getCell(1).value === 'WEB-CASES-007') cell = row.getCell(header.indexOf('Actual'));
    });
    assert.equal(cell.value, `'=HYPERLINK("http://x","y")`);
    assert.equal(cell.type, ExcelJS.ValueType.String);
    assert.equal(cell.formula, undefined);
    const html = readFileSync(join(r.out, 'execution-report.html'), 'utf8');
    assert.match(html, /=HYPERLINK\(&quot;http:\/\/x&quot;,&quot;y&quot;\)/);
  });

  test('cellText escapes every dangerous leading character', () => {
    for (const s of ['=1', '+1', '-1', '@x', '\tx', '\rx']) assert.equal(cellText(s)[0], "'");
    assert.equal(cellText('plain'), 'plain');
  });

  test('HTML is escaped, has a strict CSP and no script', () => {
    const doc = fixture('failed');
    doc.tests[0].title = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    doc.tests[0].reason = 'Bearer abc.def.ghi leaked; password=hunter2';
    doc.environment.apiToken = 'tok-123';
    const r = buildFrom([doc]);
    for (const f of ['execution-report.html', 'dashboard.html', 'trends.html']) {
      const html = readFileSync(join(r.out, f), 'utf8');
      assert.doesNotMatch(html, /<script/i, f);
      assert.doesNotMatch(html, /<img/i, f);
      assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-[^']+'; img-src 'none'; base-uri 'none'; form-action 'none'"/);
    }
    const all = readdirSync(r.out).filter((f) => /\.(json|md|html)$/.test(f)).map((f) => readFileSync(join(r.out, f), 'utf8')).join('\n');
    assert.doesNotMatch(all, /hunter2|tok-123|abc\.def\.ghi/);
    assert.doesNotMatch(all, /apiToken/);
  });

  test('public bundle omits steps, fixtures, actual values and evidence', () => {
    const doc = fixture('failed');
    const inDir = inputDir([doc]);
    const out = join(scratch, 'public-out');
    const r = run(['build', '--suite', 'selenium', '--in', inDir, '--out', out, '--public']);
    assert.equal(r.code, 1);
    assert.deepEqual(readdirSync(out).sort(), ['dashboard.html', 'execution-report.html', 'public-results.json', 'summary.json']);
    const all = readdirSync(out).map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
    assert.doesNotMatch(all, /seed:CASE-QA-001|HTTP 500 shown|screenshots\/|Open \/cases|Signed in as analyst A|neo4j/);
  });
});

describe('shards and reconciliation', () => {
  test('duplicate id across shards keeps the final attempt, sums attempts, keeps first evidence, marks flaky', async () => {
    const a = fixture('failed');
    a.shard = '1/2';
    a.run.finishedAt = '2026-12-10T10:05:00.000Z';
    a.tests[0].attempts = 1;
    a.tests[0].firstAttemptEvidence = ['screenshots/first.png'];
    const b = fixture('failed');
    b.shard = '2/2';
    b.run.finishedAt = '2026-12-10T10:09:00.000Z';
    Object.assign(b.tests[0], { status: 'passed', reason: null, attempts: 1, firstAttemptStatus: 'passed', firstAttemptEvidence: [], evidence: [] });
    const extra = fixture('passed');
    extra.shard = '2/2';
    const r = buildFrom([b, a, extra]); // file order must not matter
    assert.equal(r.code, 0, r.stdout);
    const t = r.json.tests.find((x) => x.id === 'WEB-CASES-002');
    assert.equal(t.status, 'passed');
    assert.equal(t.attempts, 2);
    assert.equal(t.flaky, true);
    assert.equal(t.firstAttemptStatus, 'failed');
    assert.deepEqual(t.firstAttemptEvidence, ['screenshots/first.png']);
    assert.equal(r.json.totals.total, 2);
    assert.equal(r.json.duplicates[0].conflict, false);
  });

  test('conflicting duplicates are flagged', () => {
    const a = fixture('passed');
    const b = fixture('passed');
    b.tests[0].title = 'a different case';
    b.run.finishedAt = '2026-12-10T10:06:00.000Z';
    const r = buildFrom([a, b]);
    assert.equal(r.json.duplicates[0].conflict, true);
    assert.ok(r.json.warnings.some((w) => /Conflicting duplicate WEB-CASES-001/.test(w)));
    assert.ok(r.json.tests[0].conflict);
  });

  test('rawTotals mismatch is an infrastructure failure with explanation', () => {
    const doc = fixture('mixed');
    doc.rawTotals.passed = 4;
    doc.rawTotals.total = 7;
    const r = buildFrom([doc]);
    assert.equal(r.code, 3);
    assert.match(r.json.problems.join(' '), /passed: runner 4 vs normalized 3/);
  });

  test('--raw totals are reconciled against the merged run', () => {
    const raw = join(scratch, 'raw.json');
    writeFileSync(raw, JSON.stringify({ source: 'wdio', total: 6, passed: 3, failed: 1, skipped: 2 }));
    assert.equal(buildFrom([fixture('mixed')], ['--raw', raw]).code, 1);
    writeFileSync(raw, JSON.stringify({ source: 'wdio', total: 5 }));
    const r = buildFrom([fixture('mixed')], ['--raw', raw]);
    assert.equal(r.code, 3);
    assert.match(r.json.problems.join(' '), /total: runner 5 vs normalized 6/);
  });

  test('infrastructure_error shard makes the whole run an infrastructure failure', () => {
    assert.equal(buildFrom([fixture('passed'), fixture('infra-failure')]).code, 3);
  });
});

describe('performance suite subset', () => {
  test('performance results write the main workbook with metrics, no per-status workbooks', async () => {
    const doc = fixture('passed');
    doc.suite = 'performance';
    doc.surface = 'api';
    doc.tests[0] = { ...doc.tests[0], id: 'PERF-HEALTH-001', feature: 'API-PERF' };
    doc.metrics = [{ testId: 'PERF-HEALTH-001', scope: 'GET /api/health', name: 'http_req_duration p95', value: 42.5, unit: 'ms', threshold: 'p(95)<500', provisional: true }];
    const r = buildFrom([doc], [], 'performance');
    assert.equal(r.code, 0, r.stdout);
    assert.ok(!existsSync(join(r.out, 'Passed_Test_Cases.xlsx')));
    const wb = await book(join(r.out, 'Automation_Test_Report.xlsx'));
    assert.equal(wb.getWorksheet('Performance Metrics').getRow(2).getCell(4).value, 42.5);
  });
});

describe('history and site', () => {
  function bundle(suite, runId, totalsPassed = 1) {
    const doc = fixture('passed');
    doc.suite = suite;
    doc.surface = { selenium: 'web', appium: 'android', performance: 'api', security: 'api' }[suite];
    doc.tests[0].id = { selenium: 'WEB-CASES-001', appium: 'AND-CASES-001', performance: 'PERF-API-001', security: 'API-CASES-001' }[suite];
    doc.run.runId = String(runId);
    const inDir = join(scratch, `hb-in-${++n}`);
    mkdirSync(inDir, { recursive: true });
    writeFileSync(join(inDir, `${suite}.results.json`), JSON.stringify(doc));
    const out = join(scratch, `hb-out-${n}`);
    const r = run(['build', '--suite', suite, '--in', inDir, '--out', out, '--public']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    return out;
  }

  test('upsert is idempotent, older runs never replace latest, suites are independent, cap prunes', () => {
    const data = join(scratch, 'data');
    const b1 = bundle('selenium', 100);
    const args = { dataDir: data, bundleDir: b1, suite: 'selenium', runId: '100', runAttempt: '1', createdAt: '2026-12-10T10:00:00Z', runNumber: '10' };
    assert.equal(upsert(args).latestUpdated, true);
    assert.equal(upsert(args).latestUpdated, true); // same key again: still one entry
    assert.equal(readdirSync(join(data, 'history', 'selenium')).length, 1);

    const older = bundle('selenium', 90);
    assert.equal(upsert({ ...args, bundleDir: older, runId: '90', createdAt: '2026-12-09T10:00:00Z', runNumber: '9' }).latestUpdated, false);
    assert.equal(JSON.parse(readFileSync(join(data, 'latest', 'selenium', 'meta.json'), 'utf8')).runId, '100');
    assert.equal(upsert({ ...args, runAttempt: '2' }).latestUpdated, true);

    const app = bundle('appium', 200);
    upsert({ dataDir: data, bundleDir: app, suite: 'appium', runId: '200', runAttempt: '1', createdAt: '2026-12-08T00:00:00Z' });
    assert.equal(JSON.parse(readFileSync(join(data, 'latest', 'selenium', 'meta.json'), 'utf8')).runId, '100');
    assert.throws(() => upsert({ ...args, suite: 'appium' }), /suite mismatch/);

    const r = upsert({ ...args, runId: '101', createdAt: '2026-12-11T00:00:00Z', cap: 2 });
    assert.equal(r.pruned, 2);
    assert.deepEqual(readdirSync(join(data, 'history', 'selenium')).sort(), ['100-2.json', '101-1.json']);
  });

  test('isNewer ordering', () => {
    assert.equal(isNewer({ runId: '2', runAttempt: 1, createdAt: '2026-01-02' }, { runId: '1', runAttempt: 3, createdAt: '2026-01-01' }), true);
    assert.equal(isNewer({ runId: '1', runAttempt: 1, createdAt: '2026-01-01' }, { runId: '1', runAttempt: 2, createdAt: '2026-01-01' }), false);
    assert.equal(isNewer({ runId: '3', runAttempt: 1, createdAt: '2026-01-01', runNumber: 5 }, { runId: '2', runAttempt: 1, createdAt: '2026-01-01', runNumber: 4 }), true);
  });

  test('site has an index with all four sections and "no report yet" for missing suites', () => {
    const data = join(scratch, 'site-data');
    upsert({ dataDir: data, bundleDir: bundle('selenium', 300), suite: 'selenium', runId: '300', runAttempt: '1', createdAt: '2026-12-10T10:00:00Z' });
    const out = join(scratch, 'site');
    buildSite({ dataDir: data, outDir: out });
    const index = readFileSync(join(out, 'reports', 'latest', 'execution-report.html'), 'utf8');
    for (const s of ['Web', 'Android', 'Performance', 'Backend']) assert.match(index, new RegExp(`<h2>${s}</h2>`));
    assert.match(index, /href="\.\.\/selenium\/execution-report\.html"/);
    assert.equal(index.match(/No report yet/g).length, 3);
    assert.ok(existsSync(join(out, 'reports', 'selenium', 'execution-report.html')));
    assert.ok(existsSync(join(out, 'reports', 'trends.html')));
    assert.doesNotMatch(readFileSync(join(out, 'reports', 'selenium', 'trends.html'), 'utf8'), /No history yet/);
    assert.match(readFileSync(join(out, 'reports', 'appium', 'trends.html'), 'utf8'), /No history yet/);
  });
});

test('cleanup marker', () => {
  cpSync; // scratch lives in the OS temp dir and is left for inspection on failure
  assert.ok(existsSync(scratch));
});
