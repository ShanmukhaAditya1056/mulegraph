# MuleGraph QA automation

GitHub Actions runs these suites against disposable Postgres 16 and Neo4j 5 services. The shared QA harness starts the Firebase Auth emulator, creates a suite-specific database, loads seed data, starts ML and the API, and tears down its services after the run.

| Workflow | Command from repository root | Artifacts |
| --- | --- | --- |
| Web E2E | `npm --prefix automation/selenium run test:full` | `selenium-results-<attempt>` |
| Android E2E | From `automation/appium`, run `npm run appium:setup`, `npm run build:apk`, and `npm run test:full`. CI runs shards 1/3, 2/3 and 3/3 on Android 14. | `appium-results-<attempt>`, shard reports and shard contracts |
| API Baseline | `npm --prefix automation/performance run baseline` | `performance-results-<attempt>` |
| Security Review | From `automation/security`, run `node ../env/qa-env.mjs run --suite security --slot 2 --results ../../qa-results/security -- node node_modules/vitest/vitest.mjs run tests/00-auth-matrix.test.mjs`, followed by `npm run scan`, `npm run report`, and `npm run gate`. | `security-results-<attempt>`, `security-defensive-review-<attempt>` |
| Deploy QA Reports | GitHub Actions collects the latest available trusted bundles and builds the site with `node automation/reporting/bin/report.mjs site --data qa-results/pages-data --out qa-results/pages`. | `github-pages` |

## Run locally

Use Node 24, Docker, Postgres, and the Python dependencies in `ml/requirements.txt`. Run `npm ci` in `api`, `web`, `automation/env`, `automation/reporting`, and each suite directory you use. Run `npm run build` in `api` before starting a suite. For local Postgres, use the `QA_PG_*` settings or the existing development connection. The harness creates a separate test database. It starts disposable Neo4j with Docker unless `QA_NEO4J_URI` points to a separate QA graph. Keep the QA API scoped to the local test environment.

Selenium uses Chrome and ChromeDriver. Appium needs Java 21, Flutter, and Android SDK platform tools. Use `node scripts/emulator.mjs create` and `node scripts/emulator.mjs start` from `automation/appium` for the local API 34 emulator. If multiple devices are attached, set `ANDROID_SERIAL` to the QA emulator. Install native k6 or use the Docker mode for performance runs.

## Reports

Each suite emits a version 1.0 result contract. Run `node automation/reporting/bin/report.mjs build --suite appium --in qa-results/appium --out qa-results/appium/report --manifest automation/coverage-manifest.json` to build the reports locally. Replace `appium` with the suite name as needed. Reports show passed, failed, skipped, blocked and flaky counts. Pass and critical failure rates use executed cases as the denominator. Setup failures and zero execution fail required jobs.

Actions retains report artifacts for 30 days. The Pages deployment consumes sanitized bundles from pushes or manual runs on the same repository's default branch. Its history is limited to the retained artifacts. It publishes report summaries and excludes raw logs and evidence. Dependency-Check requires an NVD API key to run locally, and the CI security report records its status when that key is absent.
