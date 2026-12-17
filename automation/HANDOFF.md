# MuleGraph QA handoff

Updated 2026-12-11 for Claude Code. The automation changes are on `origin/main` through `9b1571f`. The open issue is Android emulator startup. The web and security gates still report known failures, and the k6 baseline and unit CI have passed.

## Changes shipped

- `5d71d79` added and pushed `web-e2e.yml`, `android-e2e.yml`, `api-baseline.yml`, `security-review.yml`, and `deploy-reports.yml`, including the shared environment/report actions, [automation README](README.md), and QA output ignore entries. The existing `ci.yml` still runs unit CI.
- Appium now has `scripts/build-apk.mjs`, `scripts/setup-appium.mjs`, and profile, activity, and authentication specs. UiAutomator2 is pinned at 10.8.0. Mocha collects **483 Android cases**, split 180/123/180 across the three API 34 Google APIs x86_64 shards.
- `96e218e` installed the reporting dependency before k6 starts, updated the Vitest test registration signature, and fixed some Appium launcher, graph and payments waits. `9b1571f` added QA-only reduced motion and an onboarding diagnostic that records visible window packages and resource IDs.
- CI generates summaries and reports even when a suite fails. Cases prevented from running by Appium setup are reported as blocked. A required suite with zero executed cases fails. Report artifacts are retained for 30 days. Pages rebuilds from sanitized bundles from same-repository pushes or manual runs on the default branch.

## Verified workflow results

The artifact names below refer to the linked runs. The completed Android row uses `96e218e`; the other suite rows use `9b1571f`.

| Workflow | Command | Observed result and counts | Artifacts |
| --- | --- | --- | --- |
| [Web E2E](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908749) | `npm --prefix automation/selenium run test:full` | 132 cases, 122 passed, 9 known failures, 1 blocked, 0 flaky. Pass rate 93.13% (122/131 executed). | `selenium-results-1`, `qa-public-selenium-1` |
| [Android E2E, latest completed](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48712615837) | `node scripts/run.mjs --shard i/3` in the slot 4 QA harness | Infrastructure failure. 483 discovered, 238 executed, 225 passed, 13 failed, 245 blocked, 0 skipped, 19 flaky. The 400-case execution target remains open. | `appium-results-1`, `appium-results-1-shard-{1,2,3}`, `appium-contract-1-{1,2,3}`, `qa-public-appium-1` |
| [Android E2E, latest attempt](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908751) | Same three-shard command, on `9b1571f` | Shard 1 was still running at the handoff check. Shards 2 and 3 finished with all 303 cases blocked during setup and zero executed. See the startup evidence below. | Shard contracts and reports are available for shards 2 and 3. Check the run for the merged report. |
| [API Baseline](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908766) | `npm --prefix automation/performance run baseline` | Passed. 24 checks passed, 1 skipped, 0 failed, 0 blocked, 0 flaky of 25 checks. k6 measured 6,024 requests at 100 VUs for 60 seconds, 7.53 ms p95, 0% errors (0/6,024). The throughput gate was disabled in configuration. | `performance-results-1`, `qa-public-performance-1` |
| [Security Review](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908752) | Vitest `tests/00-auth-matrix.test.mjs` via slot 2, then `npm run scan`, `npm run report`, `npm run gate` from `automation/security` | All 80 route-authentication checks passed. Semgrep, Trivy and Gitleaks ran. The findings gate failed with 3 Critical out of 111 findings. Dependency-Check was skipped because no NVD API key was configured. The broader behavioral security suite still has no fresh result. | `security-results-1`, `security-defensive-review-1`, `qa-public-security-1` |
| [Deploy QA Reports](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48717344432) | `collect-pages-history.sh`, then `report.mjs site` | Deployment succeeded. The [published overview](https://shanmukhaaditya1056.github.io/mulegraph/reports/latest/execution-report.html) and all four individual report sections returned HTTP 200. Android on Pages came from a completed run at the time of verification. | `github-pages` |
| [Tests](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908685) | Existing unit workflow | All jobs passed. Separately, all 33 local reporting tests passed. A blocked-only fixture confirmed that the required-execution report exits 3 and still writes a summary. | Existing CI report artifacts |

## Where to resume

1. Check [Android run 48714908751](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48714908751) for shard 1 and the merged artifact. Compare it with [run 48712615837](https://github.com/ShanmukhaAditya1056/mulegraph/actions/runs/48712615837).
2. Investigate the emulator startup failure before running the whole suite again. The latest diagnostics found **Android system dialog controls `android:id/aerr_close` and `android:id/aerr_wait`** where onboarding was expected. Those IDs are consistent with an app-not-responding dialog. Some hooks instead timed out in `adb shell am start -W`. Capture ActivityManager/logcat startup diagnostics and identify the affected process. Reproduce with one smoke case before retrying all shards. Increasing the Appium launch timeout and reducing Flutter motion did not eliminate the setup failures.
3. Once startup is stable, rerun all three shards, record executed vs. blocked cases against the 400-case target, and check that Pages has picked up that run. Product issues are tracked as failures. Keep any app changes limited to QA hooks.

The local `emulator-5560` was stopped and the smoke harness released its services. That earlier Windows run executed 11 of 25 selected cases, with 6 passing, 5 failing, and 14 prevented from running by setup. Local artifacts are under `qa-results/appium-handoff-smoke/`. For reproducible commands and prerequisites, use [automation/README.md](README.md).

## Product issues carried forward

- The API can return a 500 when concurrent first requests for a new user race on the unique email constraint. QA fixtures warm the user record with a single request before signing in. The existing concurrency regression still needs a fresh result.
- The API stores transaction timestamps without a time zone, which can shift displayed times on servers outside UTC.
- On mobile, repeated payments can show duplicate counterparties with per-payment amounts. Some subtitles have singular/plural or alert-account count issues. An earlier local run also observed the app returning to onboarding after leaving Home.
- The Selenium artifact lists the nine known web failures. The security review artifact records the findings that tripped the gate.
