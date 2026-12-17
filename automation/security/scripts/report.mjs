#!/usr/bin/env node
// Backend review reports from the evidence of one run:
//   --results <dir>  security.results.json (functional API suite)   [optional: missing = not run]
//   --scan <dir>     findings.json + scanner-status.json             [optional: missing = not run]
//   --perf <dir>     performance summary.json from api-baseline.yml  [optional]
//   --out <dir>
// Writes backend-inventory.md, endpoint-inventory.xlsx, dependency-report.md, security-review.md,
// executive-summary.md, remediation-guide.md, findings.xlsx, test-cases.xlsx and review.json.
// Every number is counted from the inputs; nothing is estimated.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import ExcelJS from 'exceljs';
import { staticReview } from '../lib/static-review.mjs';
import { cellText, redact } from '../../reporting/lib/sanitize.mjs';

const { values: args } = parseArgs({ options: { results: { type: 'string' }, scan: { type: 'string' }, perf: { type: 'string' }, out: { type: 'string' } } });
if (!args.out) { console.error('Usage: report.mjs --out <dir> [--results dir] [--scan dir] [--perf dir]'); process.exit(2); }
const OUT = path.resolve(args.out);
fs.mkdirSync(OUT, { recursive: true });
const readJson = (p) => (p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
const md = (s) => redact(String(s ?? '')).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : 'N/A');

// ---------- inputs ----------
const functional = args.results ? readJson(path.join(args.results, 'security.results.json')) : null;
const findingsScan = args.scan ? readJson(path.join(args.scan, 'findings.json')) : null;
const scanStatus = args.scan ? readJson(path.join(args.scan, 'scanner-status.json')) : null;
const perf = args.perf ? readJson(path.join(args.perf, 'summary.json')) : null;
const { inventory, items: review } = staticReview();
const tests = functional?.tests ?? [];
const count = (xs, k, v) => xs.filter((x) => x[k] === v).length;

// Unified findings list: static review findings, failed functional cases, scanner findings.
const SEV_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const findings = [
  ...review.filter((r) => r.verdict === 'finding').map((r) => ({
    source: 'static review', id: r.id, title: r.title, severity: r.severity, confidence: r.confidence, location: r.evidence,
    cwe: r.cwe, owasp: r.owasp, impact: r.impact ?? r.detail, remediation: r.remediation, detail: r.detail,
  })),
  ...tests.filter((t) => t.status === 'failed').map((t) => ({
    source: 'functional test', id: t.id, title: t.title, severity: t.tags.includes('critical') ? 'High' : 'Medium', confidence: 'high',
    location: t.reason?.match(/\(([^)]+\.ts[^)]*)\)/)?.[1] ?? t.file, cwe: null, owasp: null,
    impact: `Expected: ${t.expected}. Observed: ${t.actual ?? 'see evidence'}`, remediation: 'Fix the handler so the case passes; see the evidence trace for the exact request.', detail: t.reason,
  })),
  ...(findingsScan ?? []).map((f) => ({
    source: `scanner (${f.tools.join(', ')})`, id: f.id, title: f.title, severity: f.severity, confidence: f.confidence, location: f.locations.join(', '),
    cwe: f.cwe, owasp: f.owasp, impact: f.impact, remediation: f.remediation, detail: f.rule,
  })),
].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.id.localeCompare(b.id));
const sevCount = (sev) => findings.filter((f) => f.severity === sev).length;

// ---------- Excel helpers ----------
async function workbook(file, sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MuleGraph QA';
  for (const { name, columns, rows } of sheets) {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = columns.map(([header, width]) => ({ header, width }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(columns.map(([, , get]) => { const v = get(r); return typeof v === 'number' ? v : cellText(v ?? ''); }));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }
  await wb.xlsx.writeFile(path.join(OUT, file));
  return file;
}

// ---------- backend-inventory.md ----------
const endpointsTable = inventory.endpoints.map((e) => `| ${e.n} | ${e.method} | \`${e.path}\` | ${e.intendedRoles.join(', ')} | ${e.auth} | ${e.middleware.join(', ') || '-'} | ${e.handler} | \`${e.source}\` |`).join('\n');
fs.writeFileSync(path.join(OUT, 'backend-inventory.md'), `# MuleGraph AI backend inventory

Generated from the source on ${new Date().toISOString().slice(0, 10)} (automation/security/lib/inventory.mjs). Methods, paths, middleware and line numbers are parsed from \`api/src\`, not typed by hand.

## Architecture

| Part | Technology | Where |
|---|---|---|
| API | Node.js, Express 5, TypeScript | \`api/src/app.ts\`, \`api/src/index.ts\` |
| Relational store | PostgreSQL (payments, cases, users, activity log, \`account_risk\` materialized view) | \`api/db/schema.sql\`, \`api/db/migrations/\` |
| Graph store | Neo4j (Account nodes, SENT relationships) | \`api/src/db/neo4j.ts\` |
| Scoring | Python FastAPI ML service (\`/analyze-account\`, \`/score-all\`, \`/health\`) | \`ml/main.py\` |
| Identity | Firebase Authentication ID tokens, verified with firebase-admin | \`api/src/config/firebase.ts\`, \`api/src/middleware/user.ts\` |
| Live updates | Socket.IO, token-checked handshake | \`api/src/realtime.ts\` |
| Clients | React web app (\`web/\`), Flutter Android app (\`mobile/\`) | |

## Request pipeline (in order)

1. \`helmet()\` security headers
2. \`cookie-parser\`
3. \`cors\` for one origin (\`WEB_ORIGIN\`) with credentials
4. \`express.json\` with a 100 kB limit
5. \`GET /api/health\` (open)
6. \`identifyInvestigator\` + \`requireInvestigator\`: verified Firebase ID token required (${inventory.authGate})
7. \`express-rate-limit\`: 300 requests per 15 minutes per investigator (${inventory.rateLimit})
8. Route handlers; \`logActivity\` records views and searches to \`audit_logs\`

## Roles

Every route needs a verified email, and all but \`/api/me\` and \`/api/auth\` need a role given by an Admin; the Role Check column names the roles. Guests get 401; unverified accounts get 403 \`email_not_verified\`; users without a role get 403 \`role_not_assigned\`.

## Endpoints (${inventory.endpoints.length})

| # | Method | Path | Intended roles | Authentication | Route middleware | Handler | Source |
|---|---|---|---|---|---|---|---|
${endpointsTable}
`);

// ---------- endpoint-inventory.xlsx ----------
const written = [];
written.push(await workbook('endpoint-inventory.xlsx', [{
  name: 'Endpoints',
  columns: [['#', 6, (e) => e.n], ['Method', 9, (e) => e.method], ['Path', 34, (e) => e.path], ['Intended Roles', 18, (e) => e.intendedRoles.join(', ')],
    ['Authentication', 30, (e) => e.auth], ['Guest Gets', 10, (e) => e.guest], ['Unverified Gets', 22, (e) => e.unverified], ['Rate Limited', 12, (e) => (e.rateLimited ? 'yes' : 'no')],
    ['Route Middleware', 24, (e) => e.middleware.join(', ')], ['Role Check', 26, (e) => e.roleCheck], ['Handler', 26, (e) => e.handler], ['Source', 34, (e) => e.source],
    ['Functional Cases', 14, (e) => tests.filter((t) => t.steps?.some((s) => s.includes(` ${e.path}`) || s.startsWith(`${e.method} ${e.path}`))).length]],
  rows: inventory.endpoints,
}]));

// ---------- scanners / dependency-report.md ----------
const scanners = scanStatus?.scanners ?? [];
const scannerRows = scanners.length
  ? scanners.map((s) => `| ${s.tool} | \`${s.image ?? '-'}\` | ${s.version ?? '-'} | ${s.status} | ${md(s.error ?? '')} |`).join('\n')
  : '| (none) | | | not run | the scanner job produced no status file |';
const deps = (findingsScan ?? []).filter((f) => f.package);
fs.writeFileSync(path.join(OUT, 'dependency-report.md'), `# Dependency report

Scanner execution (a scanner that did not run is not evidence of zero findings):

| Tool | Image | Version | Status | Note |
|---|---|---|---|---|
${scannerRows}

## Vulnerable dependencies (${deps.length}, deduplicated across lockfiles)

${deps.length ? `| Severity | Package | Advisory | Fix | Lockfiles |
|---|---|---|---|---|
${deps.map((f) => `| ${f.severity} | ${md(f.package)} | ${md(f.rule)} | ${md(f.remediation)} | ${md(f.locations.join(', '))} |`).join('\n')}` : scanners.some((s) => s.tool === 'trivy' && s.status === 'ran') ? 'None reported by the scanners that ran.' : 'Not assessed: no dependency scanner ran.'}
`);

// ---------- test-cases.xlsx ----------
const reviewCounts = { pass: count(review, 'verdict', 'pass'), finding: count(review, 'verdict', 'finding'), info: count(review, 'verdict', 'info') };
written.push(await workbook('test-cases.xlsx', [
  { name: 'Summary', columns: [['Measure', 44, (r) => r[0]], ['Value', 18, (r) => r[1]], ['Note', 70, (r) => r[2]]], rows: [
    ['Executable functional API cases', tests.length, functional ? `run ${functional.run.runId ?? 'local'} at ${functional.run.finishedAt}` : 'functional suite did not run'],
    ['  passed', count(tests, 'status', 'passed'), ''], ['  failed', count(tests, 'status', 'failed'), 'known product defects are tagged known-defect'],
    ['  blocked', count(tests, 'status', 'blocked'), 'reason recorded per case'], ['  skipped', count(tests, 'status', 'skipped'), ''],
    ['  pass rate (passed / (passed + failed))', pct(count(tests, 'status', 'passed'), count(tests, 'status', 'passed') + count(tests, 'status', 'failed')), `denominator ${count(tests, 'status', 'passed') + count(tests, 'status', 'failed')}`],
    ['Static review items', review.length, 'computed from source; not executed tests'],
    ['  pass', reviewCounts.pass, ''], ['  finding', reviewCounts.finding, ''], ['  info', reviewCounts.info, 'observation without a verdict'],
    ['Total structured backend cases', tests.length + review.length, 'executable + static, each counted once'],
  ] },
  { name: 'Functional API Cases', columns: [['ID', 44, (t) => t.id], ['Module', 14, (t) => t.module], ['Feature', 22, (t) => t.feature], ['Title', 60, (t) => t.title],
    ['Priority', 8, (t) => t.priority], ['Tags', 26, (t) => t.tags.join(', ')], ['Roles', 14, (t) => t.roles.join(', ')], ['Preconditions', 30, (t) => t.preconditions],
    ['Steps', 60, (t) => (t.steps ?? []).join(' | ')], ['Fixture', 22, (t) => t.fixtureRef], ['Expected', 50, (t) => t.expected], ['Actual', 60, (t) => t.actual],
    ['Status', 9, (t) => t.status], ['Reason', 60, (t) => t.reason], ['Attempts', 8, (t) => t.attempts], ['Flaky', 6, (t) => (t.flaky ? 'yes' : 'no')],
    ['Duration (ms)', 12, (t) => t.durationMs], ['Evidence', 40, (t) => (t.evidence ?? []).join(', ')]], rows: tests },
  { name: 'Static Review Items', columns: [['ID', 44, (r) => r.id], ['Category', 14, (r) => r.category], ['Endpoint', 34, (r) => r.endpoint], ['Check', 60, (r) => r.title],
    ['Verdict', 9, (r) => r.verdict], ['Severity', 9, (r) => r.severity], ['Confidence', 10, (r) => r.confidence], ['CWE', 10, (r) => r.cwe], ['OWASP', 30, (r) => r.owasp],
    ['Evidence', 36, (r) => r.evidence], ['Detail', 70, (r) => r.detail]], rows: review },
]));

// ---------- findings.xlsx ----------
written.push(await workbook('findings.xlsx', [{
  name: 'Findings',
  columns: [['ID', 44, (f) => f.id], ['Source', 22, (f) => f.source], ['Severity', 9, (f) => f.severity], ['Confidence', 10, (f) => f.confidence], ['Title', 60, (f) => f.title],
    ['Location', 40, (f) => f.location], ['CWE', 12, (f) => f.cwe], ['OWASP', 30, (f) => f.owasp], ['Impact', 60, (f) => f.impact], ['Remediation', 60, (f) => f.remediation], ['Detail', 60, (f) => f.detail]],
  rows: findings,
}, {
  name: 'Scanners', columns: [['Tool', 18, (s) => s.tool], ['Image', 34, (s) => s.image], ['Version', 12, (s) => s.version], ['Status', 9, (s) => s.status], ['Note', 80, (s) => s.error]],
  rows: scanners,
}]));

// ---------- security-review.md ----------
const byCategory = Object.entries(review.reduce((m, r) => { (m[r.category] ??= { pass: 0, finding: 0, info: 0 })[r.verdict] += 1; return m; }, {}));
const fRow = (f) => `| ${f.severity} | ${md(f.id)} | ${md(f.title)} | \`${md(f.location)}\` | ${md([f.cwe, f.owasp].filter(Boolean).join('; '))} | ${f.source} |`;
fs.writeFileSync(path.join(OUT, 'security-review.md'), `# Backend security review

Defensive review of the MuleGraph API: functional tests against a disposable QA stack, static review computed from the source, and dependency/secret/source scanners.

## Functional API suite

${functional ? `${tests.length} executable cases on commit \`${String(functional.run.commit ?? '').slice(0, 12)}\` (${functional.run.runner}${functional.run.runId ? `, run ${functional.run.runId} attempt ${functional.run.runAttempt}` : ''}): **${count(tests, 'status', 'passed')} passed, ${count(tests, 'status', 'failed')} failed, ${count(tests, 'status', 'blocked')} blocked, ${count(tests, 'status', 'skipped')} skipped**, ${tests.filter((t) => t.flaky).length} flaky. Outcome: ${functional.outcome}${functional.infrastructureError ? ` (${md(functional.infrastructureError)})` : ''}.` : 'Not run in this workflow run: no security.results.json was available.'}

Coverage includes an endpoint x role matrix (every protected endpoint refuses guests and unverified accounts), token forgery, CORS, headers, body limits, session cookie attributes, Socket.IO authentication, per-user data isolation, mass assignment, injection probes, validation and error bodies.

## Static review (${review.length} items: ${reviewCounts.pass} pass, ${reviewCounts.finding} findings, ${reviewCounts.info} info)

| Category | Pass | Finding | Info |
|---|---|---|---|
${byCategory.map(([c, v]) => `| ${c} | ${v.pass} | ${v.finding} | ${v.info} |`).join('\n')}

Input handling, authorization, uploads, cryptography and sensitive data are reviewed in the CONFIG, VALIDATION, ID-TYPE, MASS-ASSIGN and AUTHN categories; see test-cases.xlsx for every item with its file:line evidence.

## Scanners

| Tool | Image | Version | Status | Note |
|---|---|---|---|---|
${scannerRows}

## Findings (${findings.length}: ${sevCount('Critical')} Critical, ${sevCount('High')} High, ${sevCount('Medium')} Medium, ${sevCount('Low')} Low)

| Severity | ID | Title | Location | CWE / OWASP | Source |
|---|---|---|---|---|---|
${findings.map(fRow).join('\n') || '| | none | | | | |'}

## Performance

${perf ? `See the api-baseline workflow: ${perf.label ?? 'performance'} ${perf.status} (run ${perf.run?.runId ?? 'local'}).` : 'Not part of this run. Load results come from the separate api-baseline workflow (artifact performance-results).'}
`);

// ---------- remediation-guide.md ----------
const grouped = Object.entries(findings.reduce((m, f) => { (m[f.remediation ?? 'Review'] ??= []).push(f); return m; }, {}))
  .sort((a, b) => Math.min(...a[1].map((f) => SEV_ORDER[f.severity])) - Math.min(...b[1].map((f) => SEV_ORDER[f.severity])));
fs.writeFileSync(path.join(OUT, 'remediation-guide.md'), `# Remediation guide

Fixes grouped by action, most severe first. Each item lists the findings it closes.

${grouped.map(([fix, fs_], i) => `## ${i + 1}. ${md(fix)}

Severity: ${[...new Set(fs_.map((f) => f.severity))].join(', ')}. Closes ${fs_.length} finding(s):

${fs_.map((f) => `- ${md(f.id)}: ${md(f.title)} (\`${md(f.location)}\`)`).join('\n')}
`).join('\n') || 'No findings.'}
`);

// ---------- executive-summary.md ----------
const scannersRan = scanners.filter((s) => s.status === 'ran').map((s) => s.tool);
const scannersNot = scanners.filter((s) => s.status !== 'ran').map((s) => `${s.tool} (${s.status})`);
fs.writeFileSync(path.join(OUT, 'executive-summary.md'), `# Backend QA and security: executive summary

- **Functional API tests:** ${functional ? `${count(tests, 'status', 'passed')} of ${tests.length} passed; ${count(tests, 'status', 'failed')} failed (product defects), ${count(tests, 'status', 'blocked')} blocked.` : 'not run in this run.'}
- **Static review:** ${review.length} items, ${reviewCounts.finding} findings.
- **Scanners:** ran ${scannersRan.join(', ') || 'none'}${scannersNot.length ? `; did not run: ${scannersNot.join(', ')}` : ''}.
- **Findings:** ${sevCount('Critical')} Critical, ${sevCount('High')} High, ${sevCount('Medium')} Medium, ${sevCount('Low')} Low.
- **Gate:** the findings gate fails only on Critical findings (${sevCount('Critical') ? 'FAILS' : 'passes'}).

Highest-severity items:

${findings.slice(0, 8).map((f) => `- ${f.severity}: ${md(f.title)} (\`${md(f.location)}\`)`).join('\n') || '- none'}

Structured backend cases: ${tests.length} executable + ${review.length} static review = ${tests.length + review.length}.
`);

fs.writeFileSync(path.join(OUT, 'review.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), functional: functional ? { total: tests.length, passed: count(tests, 'status', 'passed'), failed: count(tests, 'status', 'failed'), blocked: count(tests, 'status', 'blocked'), skipped: count(tests, 'status', 'skipped'), outcome: functional.outcome } : null,
  staticReview: { total: review.length, ...reviewCounts }, scanners, findings: { total: findings.length, Critical: sevCount('Critical'), High: sevCount('High'), Medium: sevCount('Medium'), Low: sevCount('Low') },
}, null, 2) + '\n');

console.log(`[report] ${[...written, 'backend-inventory.md', 'dependency-report.md', 'security-review.md', 'remediation-guide.md', 'executive-summary.md', 'review.json'].join(', ')} -> ${OUT}`);
console.log(`[report] functional ${tests.length}, static ${review.length}, findings ${findings.length} (Critical ${sevCount('Critical')})`);
