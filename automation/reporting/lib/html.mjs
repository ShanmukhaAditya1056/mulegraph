// Static HTML pages. No scripts at all; the only style block is whitelisted by hash in a strict CSP.
import { createHash } from 'node:crypto';
import { escapeHtml as h, evidenceRef, stripSensitive } from './sanitize.mjs';

const CSS = `
:root{--ok:#1a7f37;--bad:#cf222e;--skip:#6e7781;--blk:#9a6700;--ink:#1f2328;--mute:#59636e;--line:#d1d9e0;--bg:#f6f8fa}
*{box-sizing:border-box}body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);margin:0;background:#fff}
header{background:var(--bg);border-bottom:1px solid var(--line);padding:16px 24px}header h1{margin:0;font-size:20px}
nav a{margin-right:16px}main{padding:16px 24px;max-width:1400px}h2{font-size:16px;margin:24px 0 8px}
.badge{display:inline-block;padding:2px 8px;border-radius:12px;font-weight:600;font-size:12px;border:1px solid currentColor}
.passed{color:var(--ok)}.failed,.infrastructure_failure{color:var(--bad)}.skipped{color:var(--skip)}.blocked{color:var(--blk)}
.tiles{display:flex;flex-wrap:wrap;gap:12px}.tile{border:1px solid var(--line);border-radius:6px;padding:10px 14px;min-width:130px}
.tile b{display:block;font-size:22px}.tile span{color:var(--mute);font-size:12px}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}
th{background:var(--bg);position:sticky;top:0}td.num{text-align:right;font-variant-numeric:tabular-nums}
code{font-size:12px;word-break:break-all}.mute{color:var(--mute)}ul{margin:4px 0}
.alert{border:1px solid var(--bad);background:#fff5f5;padding:8px 12px;border-radius:6px}
.warn{border:1px solid var(--blk);background:#fffbeb;padding:8px 12px;border-radius:6px}
svg text{font:12px system-ui,sans-serif;fill:var(--ink)}
`;

const CSS_HASH = createHash('sha256').update(CSS).digest('base64');
export const CSP = `default-src 'none'; style-src 'sha256-${CSS_HASH}'; img-src 'none'; base-uri 'none'; form-action 'none'`;

export function page(title, body, nav = []) {
  const links = nav.map(([href, label]) => `<a href="${h(href)}">${h(label)}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(title)}</title>
<style>${CSS}</style>
</head>
<body>
<header><h1>${h(title)}</h1><nav>${links}</nav></header>
<main>
${body}
</main>
</body>
</html>
`;
}

const NAV = [['execution-report.html', 'Execution report'], ['dashboard.html', 'Dashboard'], ['trends.html', 'Trends']];

const badge = (s) => `<span class="badge ${h(s)}">${h(String(s).replace('_', ' '))}</span>`;
const tile = (label, value, cls = '') => `<div class="tile ${cls}" data-metric="${h(label)}"><b>${h(value)}</b><span>${h(label)}</span></div>`;
const rateText = (r) => (r.value === null ? `N/A (denominator ${r.denominator})` : `${r.display} (${r.numerator}/${r.denominator})`);

function totalsTiles(m) {
  const t = m.totals;
  return `<div class="tiles" id="totals">
${tile('Total', t.total)}${tile('Passed', t.passed, 'passed')}${tile('Failed', t.failed, 'failed')}${tile('Skipped', t.skipped, 'skipped')}${tile('Blocked', t.blocked, 'blocked')}${tile('Flaky', t.flaky)}${tile('Executed', t.executed)}
</div>
<p>Pass rate = passed / (passed + failed): <strong id="pass-rate">${h(rateText(m.rates.passRate))}</strong>.
Critical failure rate = critical failed / (critical passed + critical failed): <strong id="critical-failure-rate">${h(rateText(m.rates.criticalFailureRate))}</strong>.
${m.coverage ? `Coverage (implemented ${h(m.coverage.surface)} features with at least one executed case): <strong id="coverage-rate">${h(rateText(m.coverage.rate))}</strong>.` : ''}</p>`;
}

function problemsBlock(m) {
  let out = '';
  if (m.problems.length) out += `<div class="alert"><strong>Infrastructure failure.</strong> These results are incomplete or untrustworthy:<ul>${m.problems.map((p) => `<li>${h(p)}</li>`).join('')}</ul></div>`;
  if (m.warnings.length) out += `<div class="warn"><strong>Warnings</strong><ul>${m.warnings.map((p) => `<li>${h(p)}</li>`).join('')}</ul></div>`;
  return out;
}

function runBlock(m) {
  const r = m.run ?? {};
  const env = stripSensitive(m.environment ?? {});
  const services = env.services ? Object.entries(env.services).map(([k, v]) => `${k}: ${v ? 'up' : 'DOWN'}`).join(', ') : '';
  const url = typeof r.githubRunUrl === 'string' && /^https:\/\/github\.com\//.test(r.githubRunUrl) ? `<a href="${h(r.githubRunUrl)}" rel="noopener noreferrer">${h(r.runId ?? 'run')}</a>` : h(r.runId ?? 'local');
  return `<table class="kv"><tbody>
<tr><th>Status</th><td>${badge(m.status)} exit code ${h(m.exitCode)}</td></tr>
<tr><th>Commit</th><td><code>${h(r.commit ?? '')}</code> ${h(r.ref ?? '')}</td></tr>
<tr><th>Run</th><td>${url} attempt ${h(r.runAttempt ?? '-')} · ${h(r.runner ?? '')} · shards: ${h((r.shards ?? []).map((s) => s ?? 'unsharded').join(', '))}</td></tr>
<tr><th>Window (UTC)</th><td>${h(r.startedAt ?? '')} → ${h(r.finishedAt ?? '')} · total case duration ${h(m.durationMs)} ms</td></tr>
<tr><th>Environment</th><td>${h([env.os, env.node, env.browser, env.device, env.appVersion].filter(Boolean).join(' · '))}${services ? `<br><span class="mute">${h(services)}</span>` : ''}</td></tr>
</tbody></table>`;
}

function gatesBlock(m) {
  if (!m.gates.enabled) return '<p class="mute">Quality gates: not configured for this run.</p>';
  return `<table id="gates"><thead><tr><th>Gate</th><th>Rule</th><th>Actual</th><th>Result</th></tr></thead><tbody>
${m.gates.checks.map((g) => `<tr><td>${h(g.name)}</td><td>${h(g.rule)}</td><td>${h(g.actual)}${g.note ? ` <span class="mute">(${h(g.note)})</span>` : ''}</td><td>${g.ok ? badge('passed') : badge('failed')}</td></tr>`).join('\n')}
</tbody></table>`;
}

function coverageBlock(m) {
  const c = m.coverage;
  if (!c) return '<p class="mute">No coverage manifest supplied.</p>';
  const list = (arr) => (arr.length ? `<ul>${arr.map((x) => `<li><code>${h(typeof x === 'string' ? x : x.id)}</code>${x.name ? ` ${h(x.name)}` : ''}${x.status ? ` <span class="mute">${h(x.status)}${x.blocker ? `: ${h(x.blocker)}` : ''}</span>` : ''}</li>`).join('')}</ul>` : '<p class="mute">none</p>');
  return `<p>${h(c.coveredFeatures)} of ${h(c.implementedFeatures)} implemented features have at least one executed case (${h(rateText(c.rate))}). Coverage is independent of pass rate.</p>
<h3>Implemented features with no executed tests</h3>${list(c.uncoveredFeatures)}
<h3>Not automatable (implemented_blocked, static_ui, absent)</h3>${list(c.notAutomatable)}
<h3>Manifest test ids not in this run</h3>${list(c.manifestIdsMissingFromRun)}
<h3>Run test ids not listed in the manifest</h3>${list(c.runIdsMissingFromManifest)}
${c.unknownFeatureRefs.length ? `<h3>Tests referencing unknown feature ids</h3>${list(c.unknownFeatureRefs)}` : ''}`;
}

function testsTable(tests, isPublic) {
  const cols = isPublic
    ? ['ID', 'Module', 'Feature', 'Title', 'Priority', 'Tags', 'Status', 'Reason', 'Attempts', 'Flaky', 'Duration (ms)']
    : ['ID', 'Module', 'Feature', 'Title', 'Priority', 'Tags', 'Roles', 'Preconditions', 'Steps', 'Fixture Ref', 'Expected', 'Actual', 'Status', 'Reason', 'Attempts', 'Flaky', 'Duration (ms)', 'Evidence (relative refs)'];
  const row = (t) => {
    const cells = {
      ID: `<code>${h(t.id)}</code>${t.conflict ? ' <span class="badge failed">conflict</span>' : ''}`,
      Module: h(t.module),
      Feature: h(t.feature),
      Title: h(t.title),
      Priority: h(t.priority),
      Tags: h(t.tags.join(', ')),
      Roles: h(t.roles.join(', ')),
      Preconditions: h(t.preconditions ?? ''),
      Steps: (t.steps ?? []).length ? `<ol>${t.steps.map((s) => `<li>${h(s)}</li>`).join('')}</ol>` : '',
      'Fixture Ref': h(t.fixtureRef ?? ''),
      Expected: h(t.expected),
      Actual: h(t.actual ?? ''),
      Status: badge(t.status),
      Reason: h(t.reason ?? ''),
      Attempts: h(t.attempts),
      Flaky: t.flaky ? 'yes' : 'no',
      'Duration (ms)': h(t.durationMs),
      'Evidence (relative refs)': [...(t.evidence ?? []), ...(t.firstAttemptEvidence ?? []).map((e) => `${e} (first attempt)`)].map((e) => `<code>${h(evidenceRef(e))}</code>`).join('<br>'),
    };
    return `<tr data-status="${h(t.status)}">${cols.map((c) => `<td${c === 'Attempts' || c === 'Duration (ms)' ? ' class="num"' : ''}>${cells[c]}</td>`).join('')}</tr>`;
  };
  if (!tests.length) return '<p class="mute">No test cases.</p>';
  return `<table class="tests"><thead><tr>${cols.map((c) => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>
${tests.map(row).join('\n')}
</tbody></table>`;
}

function metricsTable(m) {
  if (!m.metrics.length) return '';
  return `<h2>Performance metrics</h2><table><thead><tr><th>Test</th><th>Scope</th><th>Metric</th><th>Value</th><th>Unit</th><th>Threshold</th><th>Provisional</th></tr></thead><tbody>
${m.metrics.map((x) => `<tr><td>${h(x.testId ?? '')}</td><td>${h(x.scope ?? '')}</td><td>${h(x.name)}</td><td class="num">${x.value === null ? 'N/A' : h(x.value)}</td><td>${h(x.unit)}</td><td>${h(x.threshold ?? '')}</td><td>${x.provisional ? 'yes' : 'no'}</td></tr>`).join('\n')}
</tbody></table>`;
}

export function executionReport(m, { isPublic = false } = {}) {
  const groups = ['failed', 'blocked', 'skipped', 'passed'];
  const sections = groups.map((s) => {
    const list = m.tests.filter((t) => t.status === s);
    return `<h2 id="${s}">${h(s[0].toUpperCase() + s.slice(1))} (${list.length})</h2>${testsTable(list, isPublic)}`;
  });
  const dup = m.duplicates.length
    ? `<h2>Duplicate ids merged across shards</h2><table><thead><tr><th>ID</th><th>Occurrences</th><th>Statuses</th><th>Final</th><th>Conflict</th></tr></thead><tbody>${m.duplicates.map((d) => `<tr><td><code>${h(d.id)}</code></td><td class="num">${h(d.occurrences)}</td><td>${h(d.statuses.join(' → '))}</td><td>${badge(d.finalStatus)}</td><td>${d.conflict ? h(d.conflicts.join('; ')) : 'no'}</td></tr>`).join('')}</tbody></table>`
    : '';
  const recon = m.reconciliation.length
    ? `<h2>Runner reconciliation</h2><table><thead><tr><th>Source</th><th>Result</th><th>Details</th></tr></thead><tbody>${m.reconciliation.map((r) => `<tr><td>${h(r.label)} ${h(r.source ?? '')}</td><td>${r.ok ? badge('passed') : badge('failed')}</td><td>${h(r.ok ? 'normalized totals match runner totals (blocked counted as skipped)' : r.diffs.join('; '))}</td></tr>`).join('')}</tbody></table>`
    : '';
  const body = `${problemsBlock(m)}
${runBlock(m)}
<h2>Totals</h2>${totalsTiles(m)}
<h2>Quality gates</h2>${gatesBlock(m)}
${recon}
<h2>Coverage</h2>${coverageBlock(m)}
${metricsTable(m)}
${dup}
${sections.join('\n')}`;
  return page(`${m.label}: execution report`, body, NAV);
}

function stackedBar(parts, width = 600) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (!total) return '<p class="mute">No test cases.</p>';
  let x = 0;
  const colors = { passed: '#1a7f37', failed: '#cf222e', skipped: '#6e7781', blocked: '#9a6700' };
  const rects = parts
    .filter((p) => p.value > 0)
    .map((p) => {
      const w = (p.value / total) * width;
      const r = `<rect x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="24" fill="${colors[p.key]}"><title>${h(p.key)}: ${p.value}</title></rect>`;
      x += w;
      return r;
    })
    .join('');
  const legend = parts.map((p, i) => `<text x="${i * 140}" y="44">${h(p.key)}: ${p.value}</text>`).join('');
  return `<svg role="img" aria-label="Status distribution" width="${width}" height="52" viewBox="0 0 ${width} 52">${rects}${legend}</svg>`;
}

export function dashboard(m) {
  const modules = new Map();
  for (const t of m.tests) {
    const g = modules.get(t.module) ?? { passed: 0, failed: 0, skipped: 0, blocked: 0 };
    g[t.status] += 1;
    modules.set(t.module, g);
  }
  const t = m.totals;
  const rows = [...modules]
    .sort()
    .map(([name, g]) => {
      const den = g.passed + g.failed;
      return `<tr><td>${h(name)}</td><td class="num">${g.passed}</td><td class="num">${g.failed}</td><td class="num">${g.skipped}</td><td class="num">${g.blocked}</td><td class="num">${den ? `${((g.passed / den) * 100).toFixed(2)}% (${g.passed}/${den})` : 'N/A'}</td></tr>`;
    })
    .join('\n');
  const body = `${problemsBlock(m)}
<p>${badge(m.status)} · commit <code>${h((m.run?.commit ?? '').slice(0, 12))}</code> · finished ${h(m.run?.finishedAt ?? 'n/a')}</p>
${totalsTiles(m)}
<h2>Status distribution</h2>
${stackedBar([{ key: 'passed', value: t.passed }, { key: 'failed', value: t.failed }, { key: 'skipped', value: t.skipped }, { key: 'blocked', value: t.blocked }])}
<h2>By module</h2>
<table><thead><tr><th>Module</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Blocked</th><th>Pass rate</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Quality gates</h2>${gatesBlock(m)}`;
  return page(`${m.label}: dashboard`, body, NAV);
}

/** history: array of summary entries (see summaryJson); filtered to suite when given. */
export function trends(suiteLabel, history, suite) {
  const entries = (history ?? []).filter((e) => !suite || e.suite === suite).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  if (!entries.length) return page(`${suiteLabel}: trends`, '<p id="no-history">No history yet. Trends appear after reports are published from main.</p>', NAV);
  const W = 640;
  const H = 160;
  const pts = entries.map((e, i) => ({ x: entries.length === 1 ? W / 2 : 30 + (i * (W - 60)) / (entries.length - 1), v: e.rates?.passRate?.value }));
  const poly = pts.filter((p) => typeof p.v === 'number').map((p) => `${p.x.toFixed(1)},${(H - 20 - p.v * (H - 40)).toFixed(1)}`).join(' ');
  const svg = `<svg role="img" aria-label="Pass rate per run" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<line x1="30" y1="${H - 20}" x2="${W - 30}" y2="${H - 20}" stroke="#d1d9e0"/><line x1="30" y1="20" x2="${W - 30}" y2="20" stroke="#d1d9e0"/>
<text x="0" y="24">100%</text><text x="0" y="${H - 16}">0%</text>
<polyline points="${poly}" fill="none" stroke="#0969da" stroke-width="2"/>
${pts.filter((p) => typeof p.v === 'number').map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${(H - 20 - p.v * (H - 40)).toFixed(1)}" r="3" fill="#0969da"/>`).join('')}
</svg>`;
  const rows = entries
    .slice()
    .reverse()
    .map((e) => `<tr><td>${h(e.createdAt)}</td>${suite ? '' : `<td>${h(e.suite)}</td>`}<td>${h(e.runId ?? '')}#${h(e.runAttempt ?? '')}</td><td><code>${h(String(e.commit ?? '').slice(0, 12))}</code></td><td>${badge(e.status)}</td><td class="num">${h(e.totals?.total)}</td><td class="num">${h(e.totals?.passed)}</td><td class="num">${h(e.totals?.failed)}</td><td class="num">${h(e.totals?.skipped)}</td><td class="num">${h(e.totals?.blocked)}</td><td class="num">${h(e.totals?.flaky)}</td><td class="num">${h(e.rates?.passRate?.display ?? 'N/A')}</td></tr>`)
    .join('\n');
  return page(
    `${suiteLabel}: trends`,
    `<h2>Pass rate per run (${entries.length} runs)</h2>${svg}
<table><thead><tr><th>Created (UTC)</th>${suite ? '' : '<th>Suite</th>'}<th>Run</th><th>Commit</th><th>Status</th><th>Total</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Blocked</th><th>Flaky</th><th>Pass rate</th></tr></thead><tbody>${rows}</tbody></table>`,
    NAV,
  );
}
