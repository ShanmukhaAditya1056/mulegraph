# Security findings: triage

This page records what was decided for each Critical and High finding in the security review of 2026-12-10
(3 Critical, 31 High). It was last updated on 2026-12-17.

**Result:** 24 High findings are fixed, 3 are accepted and 3 are false positives. The other High finding and the 3
Critical ones concern the same Firebase keys and need one manual step, described below.

| Findings | What was found | Decision | Why, and what was done |
|---|---|---|---|
| FND-001 to FND-003 (Critical), FND-028 (High) | Firebase API keys in `mobile/android/app/google-services.json` and `mobile/lib/firebase_options.dart` | **Needs a manual step** | These keys ship inside every copy of the app, so they cannot be secret. They identify the project and do not grant access to data. They should still be restricted; see below. |
| FND-004 (High) | `pg8000` 1.31.2 allows SQL injection through a crafted list value (`data_generator/requirements.txt`) | **Fixed** | Upgraded to 1.31.8, the version the scoring service already uses. |
| FND-005 (High) | `ws` 8.21.3 can be made to use too much memory or CPU (`automation/security`) | **Fixed** | Upgraded to 8.23.3. Used by tests only. |
| FND-006 to FND-026 (High) | 21 reports against `tar` 7.5.24 (`automation/env`) | **Fixed** | Replaced by 8.1.9 with an npm override, because `firebase-tools` 15 asks for version 7. `firebase-tools` uses `tar` only to deploy to App Hosting, which this project does not do. |
| FND-027 (High) | `unzipper` 0.10.14 (`automation/performance`, `reporting`, `security`) | **Fixed** | Replaced by 0.12.5 with an npm override. `exceljs` uses it only to read workbooks as a stream, which this project never does. |
| FND-029 to FND-031 (High) | Commands started through a shell on Windows (`automation/env/qa-env.mjs`, `automation/performance/run.mjs`) | **Accepted** | Windows needs a shell to start `npx` and `npm`. The commands come from this repository and the person running the tests, never from app users, and these scripts are not deployed. |
| FND-032, FND-033 (High) | `errors` and `encoding` arguments of `Popen` need Python 3.6 (`scripts/run_check.py`) | **False positive** | The project needs a much newer Python, so the arguments always exist. |
| FND-034 (High) | Python's built-in XML parser can be attacked with crafted files (`scripts/build_report.py`) | **False positive** | It reads only the test result files that the same script run has just written. No outside file reaches it. |

## Manual step: restrict the Firebase keys

This needs the owner of the Google Cloud project.

1. Open Google Cloud Console, then **APIs & Services → Credentials**.
2. For the Android key, set **Application restrictions** to *Android apps* and add the app's package name and the
   SHA-1 fingerprint of the release signing key. Add the debug fingerprint too if debug builds must keep working.
3. For the browser key, set **Application restrictions** to *Websites* and add the addresses the web app runs on,
   including `http://localhost:5173` for development.
4. For both, set **API restrictions** to the Firebase APIs the apps use (Identity Toolkit and Token Service).
5. Sign in once on web and once on Android to confirm that both still work.

## Also fixed while triaging

- The data generator had a database password written in its code. It now reads `PG_PASSWORD` and stops if it is
  missing. **The old password is still in the git history, so it must be changed in PostgreSQL.**
- `POST /api/transactions/analyze` let any signed-in user add payments without any checks. No app used it. It was
  removed.

## Still open

- `npm audit` reports Moderate findings in packages that `exceljs` and `firebase-tools` depend on. Both are used only
  by the test tooling.
- The 53 Medium and 16 Low findings of the review have not been triaged here.
