# Handoff: GitHub Actions and QA automation for MuleGraph

Status as of 2026-12-11. Everything under `automation/` and `.github/actions/` is uncommitted.

## What exists in GitHub Actions now

**Committed earlier (commit `df03be4`):** `.github/workflows/ci.yml`, the "Tests" workflow.
- Runs on push, pull_request and workflow_dispatch, with a top-level `permissions` block.
- Jobs: `api`, `web`, `mobile` (Flutter), `ml` (Python), and `report`. The `report` job downloads the other jobs' artifacts and publishes an Excel/CSV report.
- This is unit-test CI. It does not run any of the end-to-end, performance or security suites below.

**Not committed (in the working tree only):** `.github/actions/qa-env/action.yml`, a composite action.
- It installs what `automation/env/qa-env.mjs` needs: Node 24, the built API, the ML service's Python packages and firebase-tools.
- The calling job must provide Postgres 16 and Neo4j 5 as service containers and set the `QA_PG_*` and `QA_NEO4J_*` variables.
- Its description points to `automation/README.md`, which hasn't been written yet.

**Not written yet:** none of the five workflows the spec asks for exist.
- `web-e2e.yml` (Selenium)
- `android-e2e.yml` (Appium)
- `api-baseline.yml` (k6)
- `security-review.yml`
- `deploy-reports.yml` (GitHub Pages)

Nothing has been pushed and nothing has been deployed to Pages, so there is no Pages URL to report.

## Requirements the workflows must meet (from the spec)

- Use disposable services and deterministic seed data.
- A required suite that runs zero tests must fail the job.
- Every case ends as passed, failed, skipped or blocked, and every non-passed case has a reason.
- Track flaky tests.
- Every percentage shows its denominator.
- Reports and the job summary are produced even when the run fails (`if: always()`).
- Artifacts are kept for 30 days.
- No secrets in logs or reports.
- Least-privilege `permissions`.
- Pages is deployed only from trusted runs on the default branch, one deployment at a time (a `concurrency` group).
- Android: shard the run, using an emulator runner on API 34, google_apis, x86_64.
- The final handoff is a table with each workflow's command, observed result, counts and artifact paths. Give the Pages URL only after the deployment has been checked.

## Building blocks already in `automation/`

**`automation/env/qa-env.mjs`**
- Usage: `run --suite X --slot N --results DIR [--require neo4j,ml] [--perf-users N] -- <cmd>`.
- It starts the Firebase Auth emulator, a throwaway Postgres database (`mulegraph_qa_<suite>_<slot>`), Neo4j, the ML service and the API, loads the seed, and exports the `QA_*` variables.
- It exits with code 3 if the suite writes no `*.results.json`.
- Ports: API 5100+10·slot, auth 9099+10·slot, web 5200+10·slot. Slots in use: Selenium 3, Appium 4, k6 5, local perf 6.

**`automation/reporting/`**
- The result schema (contract v1.0) is `schema/result.schema.json`.
- Build a report with `node automation/reporting/bin/report.mjs build --suite X --in DIR --out DIR [--manifest automation/coverage-manifest.json] [--thresholds pass=95,critical-fail=5] [--history] [--public]`. It writes Excel and HTML and merges shards.
- The same CLI also has the `history-upsert` and `site` subcommands.

**`automation/selenium/`**
- Complete. Run it with `npm run test:full` or `npm run test:smoke` (slot 3).
- Last full run: 132 cases, 122 passed, 9 failed (all known web defects), 1 blocked, 0 flaky.
- Pass rate 93.13% (122/131); critical failure rate 4.55% (1/22).

**`automation/security/`**
- Contains the scanners (Semgrep, Trivy and Gitleaks via Docker) and the security test suite.
- Dependency-Check has not run, because there is no NVD API key.
- Security review: 103 findings, of which 3 are Critical. Those 3 are the Firebase client keys in `google-services.json` and `firebase_options.dart`. The gate exits 1.
- Suite: 210 cases, 194 passed, 15 failed (known defects), 1 blocked.
- A new case, `API-AUTH-USER-FIRST-CONCURRENT-001`, was added after that run. The suite has not been rerun since.

**`automation/performance/`**
- k6 baseline (100 virtual users for 60 s): 5,790 requests, p95 70.9 ms, 0% errors.
- There are also Artillery and JMeter plans, run through Docker with `local/run-local.mjs`.

**`automation/appium/`**
- Unfinished, and no Appium case has completed yet.
- Done:
  - `config`, `fixtures`, `utils` (driver, session, `tc` with `--shard i/n`, the formatter port) and `pages/App.mjs`;
  - `scripts/run.mjs`, `scripts/validate-results.mjs` and `scripts/emulator.mjs`;
  - nine spec files (`10-navigation` through `70-cases`).
- Missing:
  - `scripts/build-apk.mjs` and `scripts/setup-appium.mjs` (`package.json` already references both);
  - the profile, activity and auth specs;
  - a full run against the emulator.
- The last fix was to the screen-reading parser: attribute names with digits, such as `a11y-important`, weren't matched. After that fix, sign-in works.
- QA APK for slot 4: `flutter build apk --debug --dart-define=QA_FIREBASE_EMULATOR=10.0.2.2:9139 --dart-define=API_BASE_URL=http://10.0.2.2:5140/api --dart-define=MG_DEV_SCREENSHOTS=true`.
- On this stack a full screen read (~0.3–0.7 s) costs about the same as one element query, so `pages/App.mjs` reads the screen once and taps by coordinates. Typing still uses a real element (click, then set value).

## Defects found (report them; don't fix them)

The only production-code changes allowed are the flag-gated QA hooks.

**API**
- When a new user's first requests arrive at the same time, they can fail with a 500 error on `users_email_key`. The cause is in `api/src/middleware/user.ts` (the upsert conflicts only on `firebase_uid`). Test fixtures work around it with one API call before UI sign-in.
- `transactions.timestamp` is stored without a time zone, so displayed times shift when the server doesn't run in UTC.

**Mobile**
- On an account's screen and its money network, a counterparty paid several times is listed once per payment, each with that payment's amount instead of the total. For example, CASH01 shows ₹9.8 K instead of ₹98 K.
- Section subtitles say "1 accounts".
- The Alerts subtitle counts alerts, not accounts.
- After pressing Back on Home and reopening the app, it showed onboarding (signed out). Not yet reproduced a second time.

**Web**
- 9 known defects are listed in the Selenium results.

## Still running on the original machine

- The held QA environment and the development Appium server have both stopped. `qa-env.mjs` and `scripts/run.mjs` start their own. If a Neo4j container from the held environment is still listed by `docker ps`, remove it.
- Emulator `emulator-5560` (AVD `mg-qa-34`). Stop it with `node automation/appium/scripts/emulator.mjs stop`.
- An interrupted Appium test run may also still be running.

Stop all of these before starting a fresh run.

## Next steps, in order

1. Finish the Appium suite: write the two missing scripts and the remaining specs, run it, and report the honest case count against the 400-case target.
2. Rerun the security suite.
3. Write the five workflows.
4. Write `automation/README.md`.
5. Add `.gitignore` entries for `automation/appium/.appium` and `qa-results/`.
6. Commit, push, run the workflows, verify the Pages deployment, then fill in the handoff table.
