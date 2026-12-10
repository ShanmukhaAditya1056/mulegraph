"""Run every test suite and check locally, then build the Excel/CSV report.

  ml/venv/Scripts/python.exe scripts/run_all_tests.py [--quick]      (Windows)
  ml/venv/bin/python scripts/run_all_tests.py [--quick]              (macOS/Linux)

Needs: Node, Flutter, PostgreSQL running with the settings in api/.env (a separate
database, mulegraph_test, is created and dropped by the API tests), and the ML venv
with ml/requirements-dev.txt installed. --quick runs each load test for 10 s
instead of 30 s. Results land in test-results/ (MuleGraph_test_results.xlsx + csv/).
GitHub Actions runs the same steps (.github/workflows/ci.yml).
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]  # resolve() also fixes the drive-letter case Vitest needs on Windows
OUT = ROOT / 'test-results'
PY = sys.executable
WIN = sys.platform == 'win32'


def run(cwd, *command, env=None, stdout=None):
    """Runs a command; failures are reported in the workbook, so keep going."""
    print(f'\n=== {cwd.name}: {" ".join(command)}', flush=True)
    code = subprocess.call(list(command), cwd=cwd, shell=WIN, env={**os.environ, **(env or {})}, stdout=stdout)
    print(f'=== exit {code}', flush=True)
    return code


def check(suite, name, cwd, *command):
    return run(cwd, PY, str(ROOT / 'scripts' / 'run_check.py'), suite, name, '--allow-fail', '--', *command)


def main():
    quick = '--quick' in sys.argv
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    api, web, mobile, ml = ROOT / 'api', ROOT / 'web', ROOT / 'mobile', ROOT / 'ml'

    # API
    check('API', 'TypeScript typecheck', api, 'npx', 'tsc', '--noEmit', '-p', '.')
    run(api, 'npx', 'vitest', 'run')
    run(api, 'npx', 'vitest', 'run', '-c', 'vitest.load.config.mts', env={'LOAD_SECONDS': '10' if quick else '30'})

    # Web
    check('Web', 'Production build (tsc + vite)', web, 'npm', 'run', 'build')
    check('Web', 'Lint (oxlint)', web, 'npm', 'run', 'lint')
    run(web, 'npx', 'vitest', 'run')

    # Mobile
    check('Mobile', 'Static analysis (flutter analyze)', mobile, 'flutter', 'analyze', '--no-fatal-infos')
    with open(OUT / 'mobile-tests.json', 'w', encoding='utf-8') as f:
        run(mobile, 'flutter', 'test', '--machine', stdout=f)

    # ML
    run(ml, PY, '-m', 'pytest', 'tests', '-q', f'--junitxml={OUT / "ml-junit.xml"}')
    check('ML', 'Model scores on held-out data (evaluate.py)', ml, PY, 'evaluate.py', '--out', str(OUT))

    # Security audits (findings are listed in the workbook)
    for part in (api, web):
        with open(OUT / f'audit-{part.name}.json', 'w', encoding='utf-8') as f:
            run(part, 'npm', 'audit', '--json', stdout=f)
    run(ml, PY, '-m', 'pip_audit', '-r', 'requirements.txt', '-f', 'json', '-o', str(OUT / 'audit-ml.json'))

    return run(ROOT, PY, str(ROOT / 'scripts' / 'build_report.py'), str(OUT))


if __name__ == '__main__':
    sys.exit(main())
