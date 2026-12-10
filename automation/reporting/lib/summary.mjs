// summary.md (also for $GITHUB_STEP_SUMMARY) and the sanitized public summary JSON.
import { escapeHtml, redact } from './sanitize.mjs';

const md = (v) => escapeHtml(v ?? '').replace(/\|/g, '\\|').replace(/[`*_[\]]/g, (c) => `\\${c}`).replace(/\r?\n/g, ' ');
const rateText = (r) => (r.value === null ? `N/A (denominator ${r.denominator})` : `${r.display} (${r.numerator}/${r.denominator})`);

export function summaryMarkdown(m) {
  const t = m.totals;
  const lines = [];
  lines.push(`## ${md(m.label)}: ${m.status === 'passed' ? 'PASSED' : m.status === 'failed' ? 'FAILED' : 'INFRASTRUCTURE FAILURE'} (exit ${m.exitCode})`);
  lines.push('');
  if (m.run) lines.push(`Commit ${md(m.run.commit ?? 'n/a')} · run ${md(m.run.runId ?? 'local')} attempt ${md(m.run.runAttempt ?? '-')} · ${md(m.run.startedAt)} to ${md(m.run.finishedAt)}`, '');
  if (m.problems.length) {
    lines.push('**Infrastructure problems**', '');
    for (const p of m.problems) lines.push(`- ${md(p)}`);
    lines.push('');
  }
  lines.push('| Total | Passed | Failed | Skipped | Blocked | Flaky | Executed |', '|---:|---:|---:|---:|---:|---:|---:|');
  lines.push(`| ${t.total} | ${t.passed} | ${t.failed} | ${t.skipped} | ${t.blocked} | ${t.flaky} | ${t.executed} |`, '');
  lines.push(`- Pass rate = passed / (passed + failed): **${rateText(m.rates.passRate)}**`);
  lines.push(`- Critical failure rate = critical failed / (critical passed + critical failed): **${rateText(m.rates.criticalFailureRate)}**`);
  if (m.coverage) lines.push(`- Coverage (implemented ${m.coverage.surface} features with >=1 executed case): **${rateText(m.coverage.rate)}**; ${m.coverage.uncoveredFeatures.length} implemented features without executed tests`);
  if (m.gates.enabled) {
    lines.push(`- Gates: **${m.gates.passed ? 'passed' : 'BREACHED'}**`);
    for (const g of m.gates.checks) lines.push(`  - ${md(g.name)} ${md(g.rule)}: ${md(g.actual)} ${g.ok ? 'ok' : 'BREACHED'}${g.note ? ` (${md(g.note)})` : ''}`);
  }
  for (const r of m.reconciliation.filter((x) => !x.ok)) lines.push(`- Reconciliation mismatch (${md(r.label)}): ${md(r.diffs.join('; '))}`);
  for (const w of m.warnings) lines.push(`- Warning: ${md(w)}`);
  const failed = m.tests.filter((x) => x.status === 'failed');
  if (failed.length) {
    lines.push('', '| Failed | Title | Reason |', '|---|---|---|');
    for (const f of failed.slice(0, 50)) lines.push(`| ${md(f.id)} | ${md(f.title)} | ${md(f.reason)} |`);
    if (failed.length > 50) lines.push(`| ... | ${failed.length - 50} more | see report |`);
  }
  lines.push('');
  return lines.join('\n');
}

/** Small, sanitized JSON for the public Pages bundle and history. No test bodies, evidence or environment. */
export function summaryJson(m, extra = {}) {
  const r = m.run ?? {};
  const s = (v) => (v === null || v === undefined ? null : redact(v));
  return {
    reportVersion: m.reportVersion,
    suite: m.suite,
    label: m.label,
    status: m.status,
    exitCode: m.exitCode,
    outcome: m.outcome,
    commit: s(r.commit),
    ref: s(r.ref),
    runId: s(r.runId),
    runAttempt: r.runAttempt ?? null,
    startedAt: r.startedAt ?? null,
    finishedAt: r.finishedAt ?? null,
    totals: m.totals,
    criticalTotals: m.criticalTotals,
    rates: m.rates,
    gates: m.gates,
    coverage: m.coverage ? { surface: m.coverage.surface, rate: m.coverage.rate, implementedFeatures: m.coverage.implementedFeatures, coveredFeatures: m.coverage.coveredFeatures, uncoveredFeatures: m.coverage.uncoveredFeatures.map((f) => f.id) } : null,
    problems: m.problems.map(s),
    warnings: m.warnings.map(s),
    failedTests: m.tests.filter((t) => t.status === 'failed').map((t) => ({ id: t.id, title: s(t.title), reason: s(t.reason) })),
    generatedAt: m.generatedAt,
    ...extra,
  };
}
