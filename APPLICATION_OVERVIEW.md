# MuleGraph AI: how the application works

*Written 2026-12-17 from the code in this repository. Every statement points to the file it comes from.*

MuleGraph AI helps fraud investigators find **money-mule accounts** in UPI payment data. A mule account receives
money from many people and quickly passes it on. The system:

1. scores every account;
2. shows the riskiest ones with plain-language reasons;
3. lets the investigator trace payment networks and timelines;
4. lets them open cases, check evidence files and share reports.

It has a **web app** and an **Android app**. Both share one API and one sign-in.

---

## 1. Architecture

```mermaid
flowchart LR
  subgraph Clients
    W["Web app<br/>React + Vite<br/>:5173"]
    A["Android app<br/>Flutter"]
  end
  FB["Firebase Auth<br/>(email + Google sign-in)"]
  API["API<br/>Node / Express / Socket.IO<br/>:5000"]
  PG[("PostgreSQL<br/>payments, cases, scores, audit")]
  N4J[("Neo4j<br/>payment graph")]
  ML["ML service<br/>FastAPI + scikit-learn<br/>:8000"]
  GEN["Data generator<br/>data_generator/generate_data.py"]
  SIM["Live simulator<br/>api/src/services/simulator.ts"]

  W -- "ID token" --> FB
  A -- "ID token" --> FB
  W -- "REST + Socket.IO" --> API
  A -- "REST + Socket.IO" --> API
  API -- "verify token" --> FB
  API --> PG
  API --> N4J
  API -- "/analyze-account" --> ML
  ML -- "every 5 min: read payments,<br/>write model_results" --> PG
  GEN --> PG
  GEN --> N4J
  SIM --> PG
  SIM --> N4J
```

| Part | Folder | Entry point | Default port |
|---|---|---|---|
| Web app | `web/` | `web/src/App.tsx` (routes) | 5173 (Vite) |
| Android app | `mobile/` | `mobile/lib/main.dart` | none |
| API | `api/` | `api/src/index.ts`, `api/src/app.ts` | 5000 (`api/src/index.ts:10`) |
| ML service | `ml/` | `ml/main.py` (`uvicorn main:app --port 8000`) | 8000 |
| PostgreSQL | none | schema in `api/db/schema.sql` and `api/db/migrations/` | 5432 |
| Neo4j | none | written by `data_generator/generate_data.py` and the simulator | 7687 |
| Data generator | `data_generator/` | `generate_data.py` | none |

**Configuration.** Variable names only; the values live in local `.env` files that are not committed.

- **`api/.env`:** `PORT`, `PG_HOST`, `PG_PORT`, `PG_DATABASE`, `PG_USER`, `PG_PASSWORD`, `NEO4J_URI`,
  `NEO4J_USER`, `NEO4J_PASSWORD`, `FIREBASE_PROJECT_ID`, `FIREBASE_CREDENTIALS_PATH` or
  `FIREBASE_SERVICE_ACCOUNT_BASE64`.
  - Optional: `WEB_ORIGIN` (default `http://localhost:5173`, `api/src/app.ts`), `ML_SERVICE_URL` (default
    `http://127.0.0.1:8000`, `api/src/routes/analysis.ts`), and `FIREBASE_AUTH_EMULATOR_HOST` for QA.
- **`ml/main.py`:** reads `api/.env` for the database (`ml/main.py`, `load_dotenv(HERE.parent / 'api' / '.env')`).
- **`web/.env`:** the `VITE_FIREBASE_*` keys (Firebase web config) and an optional `VITE_API_URL` (default
  `http://localhost:5000`, `web/src/lib/api.ts:6`).
- **Android build flags (`--dart-define`):**
  - `API_BASE_URL`. Default `http://10.0.2.2:5000/api` on the emulator (`mobile/lib/services/api_service.dart:21-31`).
  - `QA_FIREBASE_EMULATOR`, for QA builds only.
  - `MG_DEV_SCREENSHOTS`, which turns screen protection off in debug builds.

---

## 2. Tech stack (what the code actually uses)

| Part | Language / runtime | Libraries (from the manifest) |
|---|---|---|
| API (`api/package.json`) | TypeScript on Node | express, socket.io, pg, neo4j-driver, firebase-admin, zod (input checks), helmet, express-rate-limit, cookie-parser, cors, dotenv. Tests: vitest, supertest, autocannon |
| Web (`web/package.json`) | TypeScript, React, Vite | @mui/material, recharts (charts), cytoscape + react-cytoscapejs (graphs), three (3D hero), motion and lenis (scroll effects), socket.io-client, firebase, axios, react-router-dom, lucide-react. Tests: vitest, Testing Library; lint: oxlint |
| Android (`mobile/pubspec.yaml`) | Dart / Flutter | firebase_core, firebase_auth, http, socket_io_client, fl_chart, google_fonts, provider, shared_preferences, local_auth (app lock), share_plus, url_launcher, file_picker, crypto (SHA-256), flutter_local_notifications |
| ML (`ml/requirements.txt`) | Python 3 | scikit-learn 1.9.1, pandas, numpy, scipy, joblib, fastapi, uvicorn, pydantic, pg8000, python-dotenv |
| Data generator (`data_generator/requirements.txt`) | Python | Faker, pg8000, neo4j, python-dotenv |

The Reports page has no PDF generator: "Print / save as PDF" opens the browser's print dialog (`web/src/pages/Reports.tsx`).

---

## 3. End-to-end workflow

### 3.1 Data gets in

1. **Bulk synthetic data.** `data_generator/generate_data.py` creates 100 accounts and 800 normal payments. It then
   injects two "task scam" rings and one "investment scam" ring (`generate_data.py`).
   - Payments go to PostgreSQL `transactions` (`load_postgres`).
   - Accounts and payments go to Neo4j as `(:Account {id, name, upi_id, is_mule, role})` nodes and
     `[:TRANSFERRED_TO]` relationships (`load_neo4j`).
   - Names and UPI IDs are fake (Faker).
2. **Live payments.** On Start Live Simulation (web Dashboard or Dataset page), `POST /api/simulate/start` runs
   `api/src/services/simulator.ts` every 3 seconds. Each run:
   - inserts one payment into PostgreSQL;
   - adds it to Neo4j as `[:SENT]`;
   - gives it a risk level from the amount (above ₹80,000 High, above ₹40,000 Medium);
   - broadcasts it as the Socket.IO event `new_transaction`.
3. **Training data for the ML model.** These are separate CSV "worlds" in `ml/data/`, made by `ml/simulate.py`
   and `ml/export_original_worlds.py`. They are used only for training and evaluation, not by the running app
   (`ML_TRAINING_SUMMARY.md` §3).

### 3.2 Accounts get scored

```mermaid
flowchart LR
  T[("transactions")] --> R["Rule score 0-100<br/>api/db/migrations/003, 004"]
  T --> F["19 features<br/>ml/features.py"] --> M["Random Forest<br/>ml/models/mule_model.joblib"] --> MR[("model_results")]
  R --> AR[("account_risk<br/>materialized view")]
  MR --> AR
  AR --> UI["Score, tier and reasons<br/>shown on web + Android"]
```

- **Rule score** (`api/db/migrations/003_account_risk.sql:4-11`), out of 100:
  - many senders: up to 35;
  - pays out most of what it receives: up to 25;
  - fast cash-outs within 60 minutes: up to 25;
  - bursts of 5 or more payments in one hour: up to 15.
- **ML probability.** `ml/main.py` loads the trained Random Forest. Every 5 minutes (`RESCORE_SECONDS`)
  it rebuilds the features from all payments and writes each account's mule probability to `model_results`.
- **Blended suspect score** (`api/db/migrations/004_account_risk_ml.sql:5`): `0.5 × rule score + 50 × ML
  probability`, or the rule score alone if the model hasn't scored the account. Tiers: **High ≥ 70**,
  **Medium 40–69**, **Low < 40** (line 99).
  - Reasons are plain sentences. One reads "ML model: N% likely a mule" when the probability is 50% or more
    (line 101).
- **Rings** (`api/src/lib/rings.ts`): groups of three or more High or Medium accounts linked by payments in the 7 days up
  to the newest payment. The dashboard counts them as suspicious networks.
- **Refresh.** The API refreshes the `account_risk` view every 5 minutes (`api/src/index.ts:24-33`).

### 3.3 The investigator's journey

```mermaid
sequenceDiagram
  actor I as Investigator
  participant C as Web / Android
  participant FB as Firebase Auth
  participant API
  participant DB as PostgreSQL / Neo4j
  participant ML

  I->>C: Sign in (email or Google), verify email
  C->>FB: sign in
  FB-->>C: ID token
  C->>API: every request carries the token
  API->>FB: verify token, email must be verified
  I->>C: Open Dashboard
  C->>API: GET /dashboard/stats, /weekly-volume, /recent-transactions
  I->>C: Pick a high-risk account
  C->>API: GET /accounts/:id, /:id/network, /:id/timeline
  C->>API: GET /analysis/:id (AI explanation)
  API->>ML: POST /analyze-account
  I->>C: Open a case
  C->>API: POST /incidents
  API-->>C: Socket.IO case_created to every client
  I->>C: Check an evidence file
  C->>C: SHA-256 computed on the device (file not uploaded)
  C->>API: GET /evidence/verify?sha256=...
  I->>C: Share or print the account report
  API->>DB: every action written to audit_logs
```

1. **Sign in.** Firebase email/password or Google, and the email must be verified (`web/src/pages/Login.tsx`,
   `mobile/lib/screens/login_screen.dart`).
   - Every `/api` route except `/api/health` requires a signed-in, email-verified user (`api/src/app.ts`).
   - A new user has **no role** and sees only "Waiting for an Admin" until an Admin gives one (§7.1).
   - The same Firebase account works on web and Android.
2. **Dashboard.** Totals (payments, volume, accounts, High accounts, rings), the weekly payment trend, recent
   payments, the highest-risk accounts and live alerts (`api/src/routes/dashboard.ts`).
3. **Find a suspect** in any of these ways:
   - the ranked list (`GET /api/accounts/search?tier=high`);
   - Check UPI (`GET /api/accounts/lookup?q=`);
   - Mule rings, fan-in and fast cash-out signals (`/api/dashboard/fan-in`, `/api/dashboard/alerts`);
   - a live alert.
4. **Investigate the account** (`GET /api/accounts/:id`):
   - score, tier and reasons;
   - money in and out, and who paid it and who it paid;
   - the 1-hop payment network (`/:id/network`). It comes from Neo4j, and from PostgreSQL if Neo4j is down
     (`api/src/routes/accounts.ts`);
   - the payment timeline (`/:id/timeline`).
5. **AI explanation** (`GET /api/analysis/:id`, which proxies `ml/main.py` `/analyze-account`):
   - the model probability, risk level and the top reasons with percentiles;
   - unscored accounts get "not scored".
6. **Open a case** (`POST /api/incidents`, validated with zod, `api/src/routes/incidents.ts`): suspect
   account, type, description and amount.
   - The server sends `case_created` to every connected client, and their case lists refresh.
   - Android shows a private notification.
7. **Check evidence.** The file's SHA-256 is computed on the device and looked up
   (`GET /api/evidence/verify?sha256=`, `api/src/routes/evidence.ts:21`). The result is a match, no match, or (web)
   could not check.
8. **Report.** Web: the Reports page plus browser print. Android: the Investigation report screen, shared through
   the phone's share sheet.
9. **Audit trail.** Views, searches, UPI checks and opened cases are logged to `audit_logs`
   (`api/src/middleware/activity.ts`). The Profile and Activity screens show them (`/api/me/summary`,
   `/api/me/activity`).

### 3.4 Real-time events

| Event | Sent by | Payload | Who reacts |
|---|---|---|---|
| `new_transaction` | `api/src/services/simulator.ts` | masked payment row + `risk_level`, sent only to the two accounts' organisations (and Admin, Auditor) | Web Dashboard: payment list, trend, alerts. Android: High/Critical payment notifications, grouped, at most one every 30 s (`mobile/lib/services/live_alerts.dart`) |
| `case_created` | `api/src/routes/incidents.ts` | `{ case_id }` only | Sent only to the case's organisation (and Admin, Auditor). Web and Android case lists refresh. Android notifies about cases opened by others |

The Socket.IO handshake requires a verified Firebase ID token, and a sender's role and organisation decide which rooms the socket joins (`api/src/realtime.ts`).

---

## 4. Features

Status key:
- **Real:** reads real data from the API.
- **Static:** no data.

### 4.1 Web app (`web/src/pages/`)

| Page (route) | What it does | Data | Status |
|---|---|---|---|
| Landing `/` | Public intro page with a Three.js 3D hero and scroll effects | none | Static |
| Login `/login`, Verify email | Email/password and Google sign-in, sign-up, email verification | Firebase | Real |
| Overview `/dashboard` | Totals, weekly payments, risk tiers, recent payments, live alerts, start/stop simulation | `/dashboard/*`, `/accounts/search` | Real. Payment labels are amount bands, not model scores |
| Transactions `/transactions` | Paged and searchable payments | `/transactions` | Real. Download saves the listed payments as CSV |
| Cases `/cases` | All cases or "my cases", status and amount-band filters, create a case | `/incidents` | Real. The band comes from the reported amount, not the model |
| Investigation `/investigations/:id` | Account facts, first seen, score, history, network graph and the model explanation | `/accounts/:id`, `/network`, `/timeline`, `/analysis/:id` | Real. An unscored account shows no score |
| Networks `/networks` | Interactive Cytoscape payment graph for an account | `/accounts/:id/network` | Real |
| Timeline `/timeline` | Payments of an account over time | `/accounts/:id/timeline` | Real |
| AI explanation `/explanation` | Search an account; model name, probability and reasons, and its payment network | `/accounts/:id`, `/network`, `/analysis/:id` | Real. The reason weights are overall feature importance × how unusual the account is, not exact contributions |
| Evidence `/evidence` | Hash a file in the browser and check it against registered evidence: Match, No match or Could not check | `/evidence/verify` | Real. There is no screen to register evidence yet |
| Reports `/reports` | Printable account report: score, tier, reasons and network graph | `/accounts/:id`, `/network` | Real. Saved as PDF through the print dialog |
| Analytics `/analytics` | The live model, its test results and the models it was compared with | `/model/metrics` | Real. The results are on synthetic data, and the page says so |
| Dataset `/dataset` | Start/stop the live simulator | `/simulate/*` | Real |
| Settings `/settings` | Signed-in profile and recent sign-ins | `/me`, `/me/summary` | Real |

### 4.2 Android app (`mobile/lib/screens/`)

The bottom tabs are **Home**, **Check UPI**, **Mule rings** and **Alerts** (`main_screen.dart`), plus an
"Open a case" button. After sign-in the app asks `GET /api/me` for the role (`services/access.dart`). With no role,
a disabled account, or no answer, it shows the waiting page (`access_pending_screen.dart`) instead of the tabs.
"Open a case" is shown only to investigators and supervisors; a bank analyst sees no cases or evidence, and no
case notifications. Home shows the role and organisation. The look follows the web app's "security print" tokens
(`theme.dart`): ink, security paper, ultramarine for actions, red only for the High tier.

| Screen | What it does | API |
|---|---|---|
| Splash, Onboarding, Login, Create account, Forgot password, Verify email | Firebase sign-in and sign-up | Firebase |
| Lock screen | Face, fingerprint or PIN check when the app opens or returns from the background | none (`local_auth`) |
| Home (`dashboard_screen.dart`) | Volume, payment and account totals, weekly bars, high-risk accounts, recent payments, open cases | `/dashboard/*`, `/accounts/search`, `/incidents` |
| Check UPI | Look up a UPI or account ID and open the account | `/accounts/lookup` |
| Mule rings (`graph_screen.dart`) | Ranked suspects by tier, with search | `/accounts/search` |
| Alerts | Fast cash-out and fan-in signals | `/dashboard/alerts` |
| Payments | Paged payment list with search | `/transactions` |
| Account investigation | Score, reasons, money in and out, who paid it and who it paid, links to the screens below | `/accounts/:id`, `/network`, `/timeline` |
| Account network / Account timeline | Graph and payment history of one account | `/accounts/:id/network`, `/timeline` |
| AI explanation | Model probability and reasons; "not scored" when the model hasn't scored the account | `/analysis/:id` |
| Investigation report | Full report on screen, shared through the phone's share sheet | uses already loaded data |
| Cases / Case details | Case list and details | `/incidents` |
| Report incident | Open a case | `/incidents` (POST) |
| Evidence check | Pick a file, compute SHA-256 on the phone, check for a match | `/evidence/verify` |
| Profile & settings, Activity | Own case counts and activity history, app lock timing | `/me/summary`, `/me/activity` |

**Device features:**
- private live notifications (`mobile/lib/services/live_alerts.dart`);
- app lock with biometrics or PIN;
- automatic sign-out after 30 minutes without a touch;
- FLAG_SECURE, which blocks screenshots, screen recording and the recent-apps preview
  (`mobile/lib/services/security.dart:15-30`, `mobile/android/app/src/main/kotlin/com/example/mobile/MainActivity.kt:12-21`).

### 4.3 API (`api/src/routes/`, mounted in `api/src/app.ts`)

| Group | Endpoints | Notes |
|---|---|---|
| health | `GET /api/health` | The only open route |
| auth | `POST /sessionLogin`, `POST /sessionLogout` | Web session cookie |
| me | `GET /`, `GET /summary`, `GET /activity`, `POST /activity` | Own profile, case counts, audit history |
| dashboard | `GET /stats`, `/recent-transactions`, `/weekly-volume`, `/fan-in`, `/alerts` | All from PostgreSQL. Flagged accounts are the High tier; suspicious networks are rings (§3.2) |
| transactions | `GET /` | Paged list |
| accounts | `GET /search`, `/lookup`, `/:id`, `/:id/network`, `/:id/timeline` | The network falls back to PostgreSQL. Each network account carries its tier. The generator's `is_mule` label is never returned |
| incidents | `GET /`, `GET /:id`, `POST /` | Cases |
| analysis | `GET /:id` | Proxies the ML service. An account it has not scored returns `scored: false` and no score |
| model | `GET /metrics` | The live model's stored test results, from the ML service's `GET /model` |
| evidence | `POST /`, `GET /verify`, `GET /:id` | SHA-256 registry |
| networks | `GET /:id` | Neo4j |
| admin | `GET /users`, `PATCH /users/:id`, `GET /organizations`, `POST /organizations` | Admin only. Gives roles and organisations, enables or disables users, audited |
| simulate | `POST /api/simulate/start`, `/stop` | Live simulator |

---

## 5. Data model

**PostgreSQL** (`api/db/schema.sql`, then migrations 002–007 in `api/db/migrations/`):

| Table | Holds |
|---|---|
| `organizations` | Banks and agencies: name, type, UPI handles; one default (migration 007) |
| `accounts` | Account to organisation, matched by UPI handle, otherwise the default organisation (migration 007) |
| `users` | People (Firebase UID, name, email, role, organisation, active). No role until an Admin gives one |
| `transactions` | Payments: sender, receiver, amount, time, UPI ID |
| `incidents` | Cases: `case_id`, suspect account (`user_id`), type, description, amount, status, `created_by`, `org_id` (migration 002, 006, 007) |
| `evidence` | Registered evidence files by SHA-256, linked to a case |
| `model_results` | ML probability per account and scoring run (migration 004) |
| `account_risk` | Materialized view: rule score, ML probability, blended score, tier, reasons, money facts (migrations 003, 004) |
| `audit_logs` | Every investigator action (migration 005) |
| `ml_results`, `investigations`, `reports`, `alerts` | Defined but not used. Their API routes were removed because they ignored organisations; the tables stay until Phase 3 |

**Neo4j:** `(:Account {id, name, upi_id, is_mule, role})` nodes, connected by `[:TRANSFERRED_TO]` from the
generator and `[:SENT]` from the simulator.

**ML features** (19, `ml/features.py:14`, listed in `ml/models/model_info.json`): `senders`, `receivers`,
`payments_in`, `payments_out`, `log_received`, `log_sent`, `paid_out_ratio`, `quick_count`, `quick_ratio`,
`median_hold_minutes`, `peak_hour_payments`, `active_days`, `lifetime_hours`, `in_amount_cv`, `log_avg_in`,
`night_share`, `fan_ratio`, `payees_mean_quick`, `payers_mean_quick`.

---

## 6. Machine learning (summary)

See **`ML_TRAINING_SUMMARY.md`** for the full audit.

- **Trained:** one run on 2026-12-10 compared Logistic Regression, Random Forest and Gradient Boosting on
  synthetic data. The **Random Forest** is saved (`ml/models/mule_model.joblib`) and used by the app. Cut-off:
  0.501.
- **Data:** 12,400 training and 7,000 test accounts from repo-generated synthetic worlds (`ml/data/`).
- **Test results** (`ml/evaluation_metrics.csv`, `test-results/ml_scores.csv`):

  | Precision | Recall | F1 | PR-AUC | ROC-AUC |
  |---:|---:|---:|---:|---:|
  | 0.937 | 0.840 | 0.886 | 0.897 | 0.964 |

  Confusion matrix: 314 mules caught, 21 false alarms, 60 mules missed, 6,605 correctly cleared.
- **Not built:** XGBoost, Isolation Forest, GraphSAGE, fusion models. No link to Kaggle / RBIH data was found.
- **Main caveats:** the data is synthetic and self-labelled; there is no time-based test; features are computed
  per world in training but over the whole `transactions` table in the live service.

---

## 7. Security

### 7.1 Roles and organisations

Roles: Investigator, Supervisor, Bank analyst, Admin, Auditor (`api/src/lib/roles.ts`). The database is read on every request, so a change of role or a disabled user takes effect at once (Firebase custom claims are only a mirror).

| Role | Sees | Can do |
|---|---|---|
| No role | its own profile only | wait |
| Investigator, Supervisor | own organisation's accounts, payments, cases | cases, evidence, simulation |
| Bank analyst | own organisation's accounts and payments | read only; no cases or evidence |
| Auditor | every organisation, names and UPI IDs masked | read only |
| Admin | every organisation, masked | the above reads, simulation, and the `/admin` page (users, roles, organisations) |

A payment is visible if either side belongs to the organisation. Another organisation's account or case answers 404. UPI IDs show as `ab****@bank` in lists, graphs and live events; the full ID appears only on the account page, and not for Admin or Auditor. The first Admin is made with `cd api && npx ts-node scripts/setRole.ts <email> admin`.

### 7.2 Controls

| Control | Where |
|---|---|
| Firebase ID token required on every `/api` route except health; email must be verified | `api/src/app.ts`, `api/src/middleware/user.ts` |
| Socket.IO accepts verified tokens only | `api/src/realtime.ts:10-17` |
| Rate limit: 300 requests per 15 minutes per investigator | `api/src/app.ts` |
| HTTP security headers (helmet), strict CORS origin, 100 KB body limit | `api/src/app.ts` |
| Input validation with zod (cases) | `api/src/routes/incidents.ts` |
| Audit log of investigator actions | `api/src/middleware/activity.ts`, migration 005 |
| Evidence files are hashed on the device and never uploaded | `mobile/lib/screens/evidence_check_screen.dart`, `web/src/pages/EvidenceVerification.tsx` |
| Android app lock, 30-minute auto sign-out, FLAG_SECURE, private notifications | `mobile/lib/services/security.dart`, `mobile/lib/services/live_alerts.dart` |

---

## 8. Testing and QA automation

**Unit and integration tests**

| Suite | Command | Count (latest saved run) |
|---|---|---|
| API | `cd api && npm test` (vitest + supertest on a separate `mulegraph_test` DB; Firebase and Neo4j faked, `api/vitest.config.mts`) | 122 |
| API load | `cd api && npm run test:load` (autocannon) | 6 |
| Web | `cd web && npm test` (vitest + Testing Library) | 46 |
| Android | `cd mobile && flutter test` | 65 |
| ML | `cd ml && pytest` | 34 |
| Whole set + Excel report | `ml/venv/Scripts/python.exe scripts/run_all_tests.py` → `scripts/build_report.py` (use the ML venv's Python: the system one lacks the ML and report packages) | 270, including 7 build, lint, model and audit checks |

**End-to-end and specialist suites** (`automation/`, described in `automation/README.md`):

| Suite | Tool | Specs |
|---|---|---|
| Web E2E | Selenium + ChromeDriver | `automation/selenium/tests/` (10 spec files: auth, navigation, dashboard, cases, transactions, investigation, timeline, networks, pages, realtime) |
| Android E2E | Appium on an emulator | `automation/appium/tests/` (12 spec files) |
| Performance | k6, JMeter, Artillery, autocannon | `automation/performance/` |
| Security | vitest auth matrix + semgrep, trivy, gitleaks | `automation/security/` |
| Isolated test environment | own Postgres DB, API, ML, Firebase Auth emulator, seed data per "slot" | `automation/env/qa-env.mjs` |
| Report builder | HTML dashboards and execution reports from a shared result format | `automation/reporting/` (`bin/report.mjs`, `schema/result.schema.json`) |
| Test-ID registry | every `data-testid` / Android semantics id | `automation/testids/web.json`, `android.json` |

**CI** (`.github/workflows/`):

| Workflow | Runs |
|---|---|
| `ci.yml` (Tests) | API, web, mobile and ML unit tests plus a combined report; on push and PR |
| `web-e2e.yml` | Selenium suite; on push and PR |
| `android-e2e.yml` | Builds the APK once, runs Appium in 3 shards on Android 14; on push and PR |
| `api-baseline.yml` | Performance baseline; on push |
| `security-review.yml` | Security suite and scanners; on push |
| `deploy-reports.yml` | Publishes the QA report site to GitHub Pages after the other workflows |

---

## 9. All reports

### 9.1 Main summaries

| Report | What it is | Date | Headline |
|---|---|---|---|
| `ML_TRAINING_SUMMARY.md` | Audit of all ML work | 2026-12-15 (re-checked 12-16) | Random Forest trained on synthetic data; F1 0.886. GraphSAGE / XGBoost / Isolation Forest not found |
| `test-results/MuleGraph_test_results.xlsx` | Excel workbook of all unit, load, ML and security results | 2026-12-17 | 270 / 270 passed |
| `test-results/csv/summary.csv` | The same summary as CSV | 2026-12-17 | API 122, mobile 55, load 6, web 46, ML 34: all pass. Typecheck, build, lint, analyze: pass |
| `qa-results/security-review/executive-summary.md` | Backend QA and security review (also `security-review.md`, `findings.xlsx`, `remediation-guide.md`, `endpoint-inventory.xlsx`, `test-cases.xlsx`, `dependency-report.md`) | 2026-12-10 | 194 of 210 API security cases pass, 15 fail, 1 blocked. Findings: 3 Critical, 31 High, 53 Medium, 16 Low. The gate fails on Critical |
| `qa-results/performance/performance-report.md` (+ `Performance_Analysis.xlsx`) | API performance baseline: 100 users for 60 s | 2026-12-10 | Pass. 5,790 requests, 96.7 req/s, p95 70.9 ms, 0% errors |
| `automation/HANDOFF.md` | QA status handoff | 2026-12-11 | Web E2E in CI: 132 cases, 122 passed, 9 known failures, 1 blocked. Android E2E: emulator start-up problem at that time |

The 3 Critical security findings are Firebase client API keys in `mobile/android/app/google-services.json` and
`mobile/lib/firebase_options.dart`. Firebase client keys are meant to ship inside apps. They are protected by
Firebase security rules and API-key restrictions, not by secrecy, so they should be restricted in Google Cloud
rather than treated as leaked passwords. Every Critical and High finding has a decision in
[docs/security-triage.md](docs/security-triage.md).

### 9.2 Unit-test and check files (`test-results/`, all from 2026-12-17)

| File | Contents | Result |
|---|---|---|
| `api-junit.xml` | API tests | 122 tests, 0 failures |
| `load-junit.xml`, `load_test.csv` | API load tests: 50 connections for 30 s per endpoint | 6 / 6 pass. 5,441 req/s (health), 482–756 req/s on data endpoints. The rate limit blocks the 301st request |
| `web-junit.xml` | Web tests | 46 tests, 0 failures |
| `mobile-tests.json` | Flutter test events | 55 pass |
| `ml-junit.xml` | ML tests | 34 tests, 0 failures |
| `checks-api.csv`, `checks-web.csv`, `checks-mobile.csv`, `checks-ml.csv` | Typecheck, build, lint, `flutter analyze`, model evaluation | All PASS |
| `ml_scores.csv`, `ml_confusion.csv`, `ml_by_role.csv`, `ml_features.csv` | Model scores by data slice, confusion matrices, flag rate by account type, feature importance | See §6 |
| `audit-api.json`, `audit-web.json`, `audit-ml.json` (+ `csv/security_audit.csv`) | Dependency vulnerability audits | API: 3 moderate (`minimatch`, `nodemon`, `semver`). Web: 0. ML: 0 |
| `test-results/csv/*.csv` | Copies of the above for Excel | same |

### 9.3 QA automation runs (`qa-results/`)

Each folder holds one run's `*.results.json`. Many also contain logs, screenshots or HTML reports. Counts were
read from the results files.

| Folder | Suite | Date | Result |
|---|---|---|---|
| `selenium/` | Web E2E, full | 2026-12-17 | Phase 1: 104 passed, 3 failed, 32 blocked (need Neo4j). Two failures were test mistakes and one was a real bug (stale token after reload); all fixed and passed on rechecks |
| `selenium-smoke/`, `selenium-recheck/` | Web E2E subsets | 2026-12-11 | 20 / 20 and 11 / 11 passed |
| `report-selenium/`, `report-security/` | HTML dashboards (`dashboard.html`, `execution-report.html`) | 2026-12-11 | Report views of the runs above |
| `security/` | Security API suite | 2026-12-17 | 182 passed, 0 failed, 4 blocked (need Neo4j) |
| `security-dev/`, `security-rl/`, `security-scan/` | Earlier and partial security runs | 2026-12-10 | 190 / 16 / 1; 3 / 3 rate-limit checks passed; scanner output |
| `performance/`, `performance-smoke/` | API baseline | 2026-12-10 | 24 passed, 1 skipped; smoke 23 passed, 1 failed, 1 skipped |
| `performance-local/` | Artillery and JMeter local runs | 2026-12-10 | Notes only (`artillery/summary.md`) |
| `appium-handoff-smoke/` | Android E2E smoke | 2026-12-11 | 6 passed, 19 failed (emulator start-up problems) |
| `appium-fix1/`, `appium-fix2/`, `appium-fix3/`, `appium-probe*/`, `appium-dev/` | Android E2E debugging runs | 2026-12-11 | All blocked by environment setup |
| `envcheck/`, `reporting-selftest/` | Harness and report-builder self-checks | 2026-12-10 | Self-test fixtures |

The later Android E2E runs from GitHub Actions (commits `10e2973` to `a4a6f10`) are stored as Actions artifacts,
not in this folder, so their results are **not verified here**.

---

## 10. Known gaps

1. **No victim or complainant details.** Victims exist in the data only as accounts that paid into a mule. A case
   has no field for the person who reported it. Android shows the top payers of an account; web doesn't.
2. **Neo4j down.** The API builds account networks from PostgreSQL instead. Account names are then not shown.
3. **Live payments are not scored one by one.** Their risk label comes from the amount alone.
4. **Android has not been run against the Phase 1 API.** The unit tests pass (65), but the Appium suite was not re-run after the role gate and the redesign. Docker, Postgres and the emulator stack were not available when the changes were made.
5. **No evidence upload.** Evidence can be checked, but only the API can register it.
6. **An old database password is in the git history** of `data_generator/generate_data.py`. The code now reads
   `PG_PASSWORD`, but the password itself must be changed.
7. **Notifications only while the app is open** (Android 15 freezes background apps). Background delivery would
   need Firebase Cloud Messaging.
8. **ML caveats** (§6).
9. **Graph cases are untested here.** 32 browser and 4 API cases need Neo4j in Docker and are reported as blocked.

---

## 11. Running it locally

Start the pieces in this order:

1. **PostgreSQL and Neo4j** (Neo4j Desktop). For a new, empty database run `cd api && npx ts-node scripts/initDB.ts`: it
   applies `api/db/schema.sql` and every migration. Never run it on a database with data.
2. **Seed data (optional):** `cd data_generator && python generate_data.py`.
3. **API:** `cd api && npm install && npm run dev` (port 5000).
4. **ML service:** `cd ml && pip install -r requirements.txt && uvicorn main:app --port 8000`. It loads
   `ml/models/mule_model.joblib` and scores accounts every 5 minutes.
5. **Web:** `cd web && npm install && npm run dev`, then open http://localhost:5173.
6. **Android, USB phone:**
   1. `adb reverse tcp:5000 tcp:5000`
   2. `cd mobile && flutter run --dart-define=API_BASE_URL=http://localhost:5000/api`
7. **Live data:** press **Start Live Simulation** on the web Overview page.

For tests in an isolated environment, which never touches your own databases, use `automation/env/qa-env.mjs`
(see `automation/README.md`).
