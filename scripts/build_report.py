"""Collect every test result into one Excel workbook and matching CSV files.

  python scripts/build_report.py [results-folder]

Reads from test-results/ (or the given folder):
  api-junit.xml, load-junit.xml, web-junit.xml, ml-junit.xml   JUnit reports
  mobile-tests.json                                           flutter test --machine output
  load_test.csv, ml_scores.csv, ml_confusion.csv, ml_by_role.csv, ml_features.csv
  audit-api.json, audit-web.json, audit-ml.json               dependency audits
  checks-*.csv                                                builds, linters, analyzers (scripts/run_check.py)
Writes MuleGraph_test_results.xlsx and csv/<sheet>.csv. Missing inputs show as
"NOT RUN" so a skipped suite is visible instead of silently absent.
Exit code: 0 only if every suite and check ran and passed, 1 otherwise.
"""
import csv
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

RESULTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'test-results'
GREEN, RED, GREY, AMBER = 'C6EFCE', 'FFC7CE', 'EDEDED', 'FFEB9C'

# Every check the full run performs. A missing one shows as NOT RUN and fails the
# overall result, so a crashed or skipped step can never look like a pass.
EXPECTED_CHECKS = [
    ('API', 'TypeScript typecheck'),
    ('Web', 'Production build (tsc + vite)'),
    ('Web', 'Lint (oxlint)'),
    ('Mobile', 'Static analysis (flutter analyze)'),
    ('ML', 'Model scores on held-out data (evaluate.py)'),
]

JUNIT_SUITES = [('API tests', 'api-junit.xml'), ('Load tests', 'load-junit.xml'),
                ('Web tests', 'web-junit.xml'), ('ML tests', 'ml-junit.xml')]


def read_csv(name):
    path = RESULTS / name
    if not path.exists():
        return []
    with open(path, encoding='utf-8') as f:
        return list(csv.DictReader(f))


def junit_tests(name):
    """One row per test case from a JUnit XML file, or None if the file is missing."""
    path = RESULTS / name
    if not path.exists():
        return None
    rows = []
    for case in ET.parse(path).getroot().iter('testcase'):
        failure = case.find('failure') if case.find('failure') is not None else case.find('error')
        skipped = case.find('skipped') is not None
        message = ''
        if failure is not None:
            message = (failure.get('message') or '') + '\n' + (failure.text or '')
        rows.append({
            'Group': case.get('classname', ''),
            'Test': case.get('name', ''),
            'Result': 'SKIPPED' if skipped else 'FAIL' if failure is not None else 'PASS',
            'Seconds': round(float(case.get('time') or 0), 3),
            'Failure message': message.strip()[:2000],
        })
    return rows


def flutter_tests(name='mobile-tests.json'):
    """One row per test from `flutter test --machine` (JSON lines), or None if missing."""
    path = RESULTS / name
    if not path.exists():
        return None
    suites, tests, errors, rows = {}, {}, {}, []
    for line in path.read_text(encoding='utf-8', errors='replace').splitlines():
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(e, dict):
            continue
        if e.get('type') == 'suite':
            suites[e['suite']['id']] = Path(e['suite']['path']).name
        elif e.get('type') == 'testStart':
            tests[e['test']['id']] = (e['test'], e['time'])
        elif e.get('type') == 'error':
            errors.setdefault(e['testID'], []).append(e.get('error', ''))
        elif e.get('type') == 'testDone' and not e.get('hidden'):
            test, started = tests.get(e['testID'], ({'name': '?', 'suiteID': None}, e['time']))
            result = 'SKIPPED' if e.get('skipped') else 'PASS' if e.get('result') == 'success' else 'FAIL'
            rows.append({
                'Group': suites.get(test.get('suiteID'), ''),
                'Test': test['name'],
                'Result': result,
                'Seconds': round((e['time'] - started) / 1000, 3),
                'Failure message': '\n'.join(errors.get(e['testID'], []))[:2000],
            })
    return rows


def audit_rows():
    rows = []
    for part in ('api', 'web'):
        path = RESULTS / f'audit-{part}.json'
        if not path.exists():
            rows.append({'Part': part.upper(), 'Package': '', 'Severity': '', 'Direct dependency': '',
                         'Issue': 'Not run', 'Fix': ''})
            continue
        data = json.loads(path.read_text(encoding='utf-8'))
        vulns = data.get('vulnerabilities', {})
        if not vulns:
            rows.append({'Part': part.upper(), 'Package': '(all packages)', 'Severity': 'none', 'Direct dependency': '',
                         'Issue': 'No known vulnerabilities', 'Fix': ''})
        for pkg, v in sorted(vulns.items()):
            titles = [x['title'] for x in v.get('via', []) if isinstance(x, dict)]
            via = [x for x in v.get('via', []) if isinstance(x, str)]
            fix = v.get('fixAvailable')
            rows.append({
                'Part': part.upper(), 'Package': pkg, 'Severity': v.get('severity', ''),
                'Direct dependency': 'yes' if v.get('isDirect') else 'no',
                'Issue': ' | '.join(titles) if titles else 'Through ' + ', '.join(via),
                'Fix': (f"{fix['name']} {fix['version']}" + (' (major upgrade)' if fix.get('isSemVerMajor') else ''))
                       if isinstance(fix, dict) else ('available' if fix else 'none yet'),
            })
    path = RESULTS / 'audit-ml.json'
    if path.exists():
        deps = json.loads(path.read_text(encoding='utf-8')).get('dependencies', [])
        found = [d for d in deps if d.get('vulns')]
        if not found:
            rows.append({'Part': 'ML', 'Package': f'(all {len(deps)} packages)', 'Severity': 'none',
                         'Direct dependency': '', 'Issue': 'No known vulnerabilities', 'Fix': ''})
        for d in found:
            for v in d['vulns']:
                rows.append({'Part': 'ML', 'Package': f"{d['name']} {d['version']}", 'Severity': 'see advisory',
                             'Direct dependency': '', 'Issue': v['id'] + ' ' + v.get('description', '')[:300],
                             'Fix': ', '.join(v.get('fix_versions', [])) or 'none yet'})
    else:
        rows.append({'Part': 'ML', 'Package': '', 'Severity': '', 'Direct dependency': '', 'Issue': 'Not run', 'Fix': ''})
    return rows


def summarise(suite, tests):
    if tests is None:
        return {'Suite': suite, 'Tests': 0, 'Passed': 0, 'Failed': 0, 'Skipped': 0, 'Seconds': 0, 'Result': 'NOT RUN'}
    failed = sum(t['Result'] == 'FAIL' for t in tests)
    return {
        'Suite': suite, 'Tests': len(tests),
        'Passed': sum(t['Result'] == 'PASS' for t in tests), 'Failed': failed,
        'Skipped': sum(t['Result'] == 'SKIPPED' for t in tests),
        'Seconds': round(sum(t['Seconds'] for t in tests), 1),
        'Result': 'FAIL' if failed or not tests else 'PASS',
    }


def check_counts(result):
    """A pass/fail check counts as one case; one that did not run counts as failed, not passed."""
    return {'Tests': 1, 'Passed': int(result == 'PASS'), 'Failed': int(result != 'PASS'), 'Skipped': 0}


def main():
    sheets = {}
    summary = []
    for suite, file in JUNIT_SUITES[:1] + [('Mobile tests', None)] + JUNIT_SUITES[1:]:
        tests = flutter_tests() if file is None else junit_tests(file)
        summary.append(summarise(suite, tests))
        sheets[suite] = tests or []

    checks = [row for path in sorted(RESULTS.glob('checks-*.csv')) for row in read_csv(path.name)]
    recorded = {(c['Suite'], c['Check']): c for c in checks}
    for key in EXPECTED_CHECKS + [k for k in recorded if k not in EXPECTED_CHECKS]:
        c = recorded.get(key)
        result = c['Result'] if c else 'NOT RUN'
        summary.append({'Suite': f'{key[0]}: {key[1]}', **check_counts(result),
                        'Seconds': float(c['Seconds']) if c else 0, 'Result': result})

    ml = read_csv('ml_scores.csv')
    if ml:
        top = ml[0]
        ok = float(top['F1']) >= 0.85 and float(top['ROC-AUC']) >= 0.95
        summary.append({'Suite': f"ML model quality ({top['Model']}: F1 {float(top['F1']):.3f}, ROC-AUC {float(top['ROC-AUC']):.3f}; "
                                 'needs F1 >= 0.85 and ROC-AUC >= 0.95)',
                        **check_counts('PASS' if ok else 'FAIL'), 'Seconds': 0, 'Result': 'PASS' if ok else 'FAIL'})
    else:
        summary.append({'Suite': 'ML model quality', **check_counts('NOT RUN'), 'Seconds': 0, 'Result': 'NOT RUN'})

    audits = audit_rows()
    serious = [a for a in audits if a['Severity'] in ('high', 'critical')]
    moderate = [a for a in audits if a['Severity'] in ('moderate', 'low')]
    not_run = [a for a in audits if a['Issue'] == 'Not run']
    audit_result = 'FAIL' if serious else 'NOT RUN' if not_run else 'PASS'
    summary.append({'Suite': f'Security audit ({len(serious)} high/critical, {len(moderate)} moderate/low)',
                    **check_counts(audit_result), 'Seconds': 0, 'Result': audit_result})

    overall = 'PASS' if all(s['Result'] == 'PASS' for s in summary) else 'FAIL'
    totals = {k: sum(s[k] for s in summary if isinstance(s[k], int)) for k in ('Tests', 'Passed', 'Failed', 'Skipped')}
    summary.append({'Suite': 'OVERALL', **totals, 'Seconds': '', 'Result': overall})

    ordered = {'Summary': summary}
    ordered.update(sheets)
    ordered['Load test results'] = read_csv('load_test.csv')
    ordered['ML scores'] = read_csv('ml_scores.csv')
    ordered['ML confusion'] = read_csv('ml_confusion.csv')
    ordered['ML by account kind'] = read_csv('ml_by_role.csv')
    ordered['ML features'] = read_csv('ml_features.csv')
    ordered['Security audit'] = audits
    ordered['Checks'] = checks

    write_workbook(ordered, overall)
    write_csvs(ordered)
    write_step_summary(summary)
    print(f'Overall: {overall}. Tests {totals["Tests"]}, passed {totals["Passed"]}, failed {totals["Failed"]}.')
    print(f'Wrote {RESULTS / "MuleGraph_test_results.xlsx"} and {RESULTS / "csv"}')
    return 0 if overall == 'PASS' else 1


# Terminal colour codes and other control characters can't go into an Excel cell.
ANSI = re.compile(r'\x1b\[[0-9;]*[A-Za-z]')
CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')


def clean(v):
    return CONTROL.sub('', ANSI.sub('', v)) if isinstance(v, str) else v


def as_number(v):
    if isinstance(v, str):
        v = clean(v)
        try:
            return int(v) if v.lstrip('-').isdigit() else float(v)
        except ValueError:
            return v
    return v


def write_workbook(sheets, overall):
    wb = Workbook()
    wb.remove(wb.active)
    for title, rows in sheets.items():
        ws = wb.create_sheet(title[:31])
        if title == 'Summary':
            ws.append(['MuleGraph test results'])
            ws['A1'].font = Font(bold=True, size=14)
            ws.append([f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"
                       + (f" | commit {os.environ['GITHUB_SHA'][:7]}" if os.environ.get('GITHUB_SHA') else '')])
            ws.append([])
        if not rows:
            ws.append(['No results: this suite did not run.'])
            continue
        header_row = ws.max_row + 1 if title == 'Summary' else 1
        cols = list(rows[0].keys())
        ws.append(cols)
        for c in ws[header_row]:
            c.font = Font(bold=True, color='FFFFFF')
            c.fill = PatternFill('solid', fgColor='0F1E36')
            c.alignment = Alignment(vertical='center', wrap_text=True)
        for r in rows:
            ws.append([as_number(r.get(c, '')) for c in cols])
        ws.freeze_panes = ws.cell(row=header_row + 1, column=1)
        ws.auto_filter.ref = f'A{header_row}:{get_column_letter(len(cols))}{ws.max_row}'
        for i, col in enumerate(cols, 1):
            values = [str(col)] + [str(r.get(col, ''))[:80] for r in rows]
            ws.column_dimensions[get_column_letter(i)].width = min(max(len(v.split('\n')[0]) for v in values) + 2, 70)
            for cell in ws.iter_rows(min_row=header_row + 1, min_col=i, max_col=i):
                cell[0].alignment = Alignment(vertical='top', wrap_text=col in ('Failure message', 'Issue', 'Output (last lines)', 'Suite'))
        if 'Result' in cols:
            ci = cols.index('Result') + 1
            for row in ws.iter_rows(min_row=header_row + 1, min_col=ci, max_col=ci):
                v = str(row[0].value)
                row[0].fill = PatternFill('solid', fgColor=GREEN if v.startswith('PASS') else RED if v.startswith('FAIL') else GREY)
                row[0].font = Font(bold=True)
        if 'Severity' in cols:
            ci = cols.index('Severity') + 1
            for row in ws.iter_rows(min_row=header_row + 1, min_col=ci, max_col=ci):
                v = row[0].value
                if v in ('high', 'critical'):
                    row[0].fill = PatternFill('solid', fgColor=RED)
                elif v in ('moderate', 'low'):
                    row[0].fill = PatternFill('solid', fgColor=AMBER)
                elif v == 'none':
                    row[0].fill = PatternFill('solid', fgColor=GREEN)
        if title == 'Summary':
            last = ws.max_row
            for c in ws[last]:
                c.font = Font(bold=True)
    wb.save(RESULTS / 'MuleGraph_test_results.xlsx')


def write_csvs(sheets):
    folder = RESULTS / 'csv'
    folder.mkdir(exist_ok=True)
    for title, rows in sheets.items():
        name = title.lower().replace(' ', '_') + '.csv'
        with open(folder / name, 'w', newline='', encoding='utf-8-sig') as f:  # BOM so Excel shows ₹ correctly
            if not rows:
                f.write('No results: this suite did not run.\n')
                continue
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows({k: clean(v) for k, v in r.items()} for r in rows)


def write_step_summary(summary):
    target = os.environ.get('GITHUB_STEP_SUMMARY')
    if not target:
        return
    icon = {'PASS': '✅', 'FAIL': '❌', 'NOT RUN': '⚪'}
    lines = ['## MuleGraph test results', '', '| Suite | Tests | Passed | Failed | Result |', '|---|---:|---:|---:|---|']
    for s in summary:
        lines.append(f"| {s['Suite']} | {s['Tests']} | {s['Passed']} | {s['Failed']} | {icon.get(s['Result'], '')} {s['Result']} |")
    lines += ['', 'Download **MuleGraph-test-results** below for the Excel workbook and CSV files.']
    with open(target, 'a', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    sys.exit(main())
