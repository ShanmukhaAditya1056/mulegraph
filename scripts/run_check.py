"""Run one check (a build, linter, analyzer or audit), time it and record the result.

  python scripts/run_check.py "<Suite>" "<Check name>" [--allow-fail] -- <command> [args...]

Appends a row to test-results/checks-<suite>.csv (one file per suite, so CI jobs
can be merged without overwriting each other) and exits with the command's exit code
(or 0 with --allow-fail, for checks that are reported but must not stop the run).
Output of the command is shown as it runs and the last 40 lines are kept for the report.
"""
import csv
import subprocess
import sys
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'test-results'


def main():
    # Tools print symbols like ✓; never let the console's encoding crash the check.
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if '--' not in sys.argv:
        sys.exit(__doc__)
    split = sys.argv.index('--')
    suite, name, *flags = sys.argv[1:split]
    command = sys.argv[split + 1:]
    tail = deque(maxlen=40)
    start = time.perf_counter()
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding='utf-8', errors='replace', shell=sys.platform == 'win32')
    for line in proc.stdout:
        print(line, end='')
        tail.append(line.rstrip())
    code = proc.wait()
    seconds = round(time.perf_counter() - start, 1)
    OUT.mkdir(exist_ok=True)
    path = OUT / f'checks-{suite.lower()}.csv'
    new = not path.exists()
    with open(path, 'a', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        if new:
            w.writerow(['Suite', 'Check', 'Command', 'Result', 'Exit code', 'Seconds', 'Finished (UTC)', 'Output (last lines)'])
        w.writerow([suite, name, ' '.join(command), 'PASS' if code == 0 else 'FAIL', code, seconds,
                    datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S'), '\n'.join(tail)[-3000:]])
    sys.exit(0 if '--allow-fail' in flags else code)


if __name__ == '__main__':
    main()
