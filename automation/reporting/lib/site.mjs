// GitHub Pages site, rendered by trusted code from the validated data branch.
//   index.html                                 -> link/redirect to reports/latest/execution-report.html
//   reports/latest/execution-report.html       index: Web, Android, Performance, Backend sections
//   reports/<suite>/execution-report.html      that suite's latest report (+ dashboard.html, trends.html, summary.json)
//   reports/trends.html                        all suites
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUITES, SUITE_LABEL } from './compute.mjs';
import { dashboard, executionReport, page, trends } from './html.mjs';
import { readAllHistory } from './history.mjs';
import { escapeHtml as h, stripSensitive } from './sanitize.mjs';

export const SECTIONS = [
  ['Web', 'selenium'],
  ['Android', 'appium'],
  ['Performance', 'performance'],
  ['Backend', 'security'],
];

function loadLatest(dataDir, suite) {
  const dir = join(dataDir, 'latest', suite);
  const p = join(dir, 'public-results.json');
  if (!existsSync(p)) return null;
  try {
    const model = stripSensitive(JSON.parse(readFileSync(p, 'utf8')));
    const meta = existsSync(join(dir, 'meta.json')) ? JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) : {};
    if (model.suite !== suite || !Array.isArray(model.tests) || !model.totals || !model.rates) return null;
    return { model, meta };
  } catch {
    return null;
  }
}

export function buildSite({ dataDir, outDir }) {
  const history = readAllHistory(dataDir);
  const rows = [];
  const written = [];
  const put = (rel, html) => {
    const p = join(outDir, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, html);
    written.push(rel);
  };

  for (const [section, suite] of SECTIONS) {
    const latest = loadLatest(dataDir, suite);
    const suiteHistory = history.filter((e) => e.suite === suite);
    put(`reports/${suite}/trends.html`, trends(SUITE_LABEL[suite], suiteHistory, suite));
    if (!latest) {
      put(`reports/${suite}/execution-report.html`, page(`${SUITE_LABEL[suite]}: execution report`, '<p id="no-report">No report yet.</p>', [['../latest/execution-report.html', 'All suites']]));
      rows.push(`<section id="${suite}"><h2>${h(section)}</h2><p class="mute">No report yet.</p></section>`);
      continue;
    }
    let ok = true;
    try {
      put(`reports/${suite}/execution-report.html`, executionReport(latest.model, { isPublic: true }));
      put(`reports/${suite}/dashboard.html`, dashboard(latest.model));
    } catch {
      ok = false;
    }
    const m = latest.model;
    const t = m.totals;
    const r = m.rates.passRate;
    rows.push(`<section id="${suite}"><h2>${h(section)}</h2>
${ok ? `<p><a href="../${suite}/execution-report.html">${h(SUITE_LABEL[suite])}: latest report</a> · <a href="../${suite}/dashboard.html">dashboard</a> · <a href="../${suite}/trends.html">trends</a></p>` : '<p class="mute">Latest report could not be rendered.</p>'}
<p><span class="badge ${h(m.status)}">${h(String(m.status).replace('_', ' '))}</span> run ${h(latest.meta.runId ?? m.run?.runId ?? '')} attempt ${h(latest.meta.runAttempt ?? '')} · created ${h(latest.meta.createdAt ?? '')} · commit <code>${h(String(m.run?.commit ?? '').slice(0, 12))}</code></p>
<p>Total ${h(t.total)} · passed ${h(t.passed)} · failed ${h(t.failed)} · skipped ${h(t.skipped)} · blocked ${h(t.blocked)} · flaky ${h(t.flaky)} · pass rate ${h(r.value === null ? `N/A (denominator ${r.denominator})` : `${r.display} (${r.numerator}/${r.denominator})`)}</p></section>`);
  }

  put('reports/latest/execution-report.html', page('MuleGraph AI QA: latest reports', `${rows.join('\n')}\n<p><a href="../trends.html">Trends for all suites</a></p>`, [['../trends.html', 'Trends']]));
  put('reports/trends.html', trends('All suites', history, null));
  put('index.html', page('MuleGraph AI QA reports', '<p><a href="reports/latest/execution-report.html">Open the latest QA reports</a></p>', [['reports/latest/execution-report.html', 'Latest reports']]));
  return written;
}
