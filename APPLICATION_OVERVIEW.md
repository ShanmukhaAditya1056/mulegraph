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
  SIM["Simulator / ingest client<br/>api/src/services/simulator.ts"]
  RS[["Redis Streams<br/>txn.events, alerts.events"]]
  WK["Scoring worker + graph writer<br/>api/src/worker/"]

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
  SIM -- "POST /api/ingest/transactions" --> API
  API -- "save payment, publish" --> RS
  RS --> WK
  WK -- "/score, 300 ms timeout" --> ML
  WK -- "transaction_scores, alerts" --> PG
  WK -- "[:PAID] edges" --> N4J
  WK -- "scored payments, alerts" --> RS
  RS -- "relay to Socket.IO rooms" --> API
```

| Part | Folder | Entry point | Default port |
|---|---|---|---|
| Web app | `web/` | `web/src/App.tsx` (routes) | 5173 (Vite) |
| Android app | `mobile/` | `mobile/lib/main.dart` | none |
| API | `api/` | `api/src/index.ts`, `api/src/app.ts` | 5000 (`api/src/index.ts:10`) |
| ML service | `ml/` | `ml/main.py` (`uvicorn main:app --port 8000`) | 8000 |
| PostgreSQL | none | schema in `api/db/schema.sql` and `api/db/migrations/` | 5432 |
| Neo4j | none | written by `data_generator/generate_data.py` and the graph writer | 7687 |
| Redis | none | `docker compose up -d redis`; the payment stream (`api/src/lib/streams.ts`) | 6379 |
| Scoring worker | `api/src/worker/` | `api/src/worker/index.ts` (`npm run worker`) | none |
| Data generator | `data_generator/` | `generate_data.py` | none |

**Configuration.** Variable names only; the values live in local `.env` files that are not committed.

- **`api/.env`:** `PORT`, `PG_HOST`, `PG_PORT`, `PG_DATABASE`, `PG_USER`, `PG_PASSWORD`, `NEO4J_URI`,
  `NEO4J_USER`, `NEO4J_PASSWORD`, `FIREBASE_PROJECT_ID`, `FIREBASE_CREDENTIALS_PATH` or
  `FIREBASE_SERVICE_ACCOUNT_BASE64`.
  - Real-time scoring: `INGEST_API_KEY` (the key services send as `X-Ingest-Key`; ingest answers 503 without it),
    `REDIS_URL` (default `redis://localhost:6379`), `ML_URL` (the worker's ML service, default `http://localhost:8000`),
    `WORKER_ROLES` (`score`, `graph`, or both: the default).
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
     `[:PAID {txn_id, amount, ts}]` relationships (`load_neo4j`).
   - Names and UPI IDs are fake (Faker).
2. **Live payments.** A bank's payment switch (or the simulator) sends each payment to
   `POST /api/ingest/transactions` with the service key. The API (`api/src/services/ingest.ts`):
   - saves it in `transactions` once (`transaction_id` is unique, so a repeat is not stored twice);
   - puts it on the Redis stream `mg:txn.events`.

   The scoring worker and the graph writer take it from there (§3.2). On Start Live Simulation (web Dashboard
   or Dataset page) `POST /api/simulate/start` makes `simulator.ts` send one random payment every 3 seconds
   through the same endpoint code. `POST /api/simulate/start` with `{"scenario": "ring"}` injects one mule ring
   (10 payers, a hub, a cash-out account) for a demo.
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

**Two ways accounts get scored.** The path below is the 5-minute batch over all accounts. It now also serves as the
reconciliation pass. New payments are scored one by one, as they arrive:

```mermaid
flowchart LR
  I["POST /api/ingest/transactions"] --> TX[("transactions")]
  I --> S[["mg:txn.events"]]
  S --> W["scoring worker"]
  W --> RW["Redis: 7-day window per account"]
  W --> RULE["rule score (7 days)"]
  W --> ML["ML /score, 300 ms"]
  RULE --> B["blend + graph boost"]
  ML --> B
  B --> TS[("transaction_scores")]
  B --> AL[("alerts: one per account")]
  AL --> E[["mg:alerts.events"]] --> API["API relay to Socket.IO"]
  S --> G["graph writer"] --> N["Neo4j [:PAID]"]
```

1. **Worker** (`api/src/worker/scorer.ts`). For each payment, and for each of its two accounts: keep the account's
   last 7 days of payments in Redis (`state.ts`); compute the rule score over that window (`scoring.ts`, same
   formula as the SQL view); ask the ML service for the mule probability; blend; save a `transaction_scores` row.
2. **ML call** (`ml.ts`, `ml/main.py` `POST /score`). The worker sends the account's recent payments plus its
   counterparties' (up to 10 accounts, 15 payments each, and the account's own newest 100); the service builds the 19 features with the same
   `build_features` used for training and answers with a probability and the model version. 300 ms timeout; after 5
   failures in a row the worker stops asking for 5 s. A timeout gives `score_source = 'rules_only'`.
   An account with fewer than 3 payments in the window is not sent to the model (`little_history`): its features
   would say little, and it saves most of the model calls.
3. **Blend** (`scoring_config`, version 1): `(0.4 × rule + 0.6 × 100 × probability)`, or the rule score alone with
   no probability. Add up to 15 points when the account's counterparties already have live alerts (3 or more: full
   marks). **High ≥ 70, Medium ≥ 40.** These are the weights and thresholds of `scoring_config`, read every 30 s.
4. **Alert.** High or Medium makes one `alerts` row per account; the next hit updates it (hit count, highest score,
   tier up, amount received in 7 days, `priority = score × log10(1 + amount) `, without the plan's recency factor, which the
   queue will apply when it is built in Phase 3).
5. **Graph writer** (`graphWriter.ts`): its own consumer group, so it never slows scoring. If Neo4j is down it
   keeps retrying, with no limit; scoring goes on.
6. **Crashes.** A message is acknowledged only after handling. A message nobody acknowledged for 30 s is handed to a
   running worker; after 10 failed tries the scorer moves it to `mg:txn.dead`. Every 60 s the worker also puts
   payments older than 30 s that have no score back on the stream.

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
| `new_transaction` | `api/src/services/relay.ts`, from the worker's `txn.scored` event | masked payment row + `risk_level` (the worker's tier for the riskier account), sent only to the two accounts' organisations (and Admin, Auditor) | Web Dashboard: payment list, trend, alerts. Android: High/Critical payment notifications, grouped, at most one every 30 s (`mobile/lib/services/live_alerts.dart`) |
| `alert_created`, `alert_updated` | `api/src/services/relay.ts`, from the worker | `{alert_id, org_id, account_id, tier, score, priority, hit_count, status}`, to the same rooms as cases (case readers of that organisation, Admin, Auditor) | Nothing yet: the alert queue screens come in Phase 3 |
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
| Overview `/dashboard` | Totals, weekly payments, risk tiers, recent payments, live alerts, start/stop simulation | `/dashboard/*`, `/accounts/search` | Real. Payments that came through the ingest endpoint carry the worker's tier; older payments are labelled "by amount" on the Transactions page |
| Transactions `/transactions` | Paged and searchable payments | `/transactions` | Real. Download saves the listed payments as CSV |
| Cases `/cases` | All cases or "my cases", status and amount-band filters, create a case | `/incidents` | Real. The band comes from the reported amount, not the model |
| Investigation `/investigations/:id` | Account facts, first seen, score, history, network graph and the model explanation | `/accounts/:id`, `/network`, `/timeline`, `/analysis/:id` | Real. An unscored account shows no score |
| Networks `/networks` | Interactive Cytoscape payment graph for an account | `/accounts/:id/network` | Real |
| Timeline `/timeline` | Payments of an account over time | `/accounts/:id/timeline` | Real |
| AI explanation `/explanation` | Search an account; model name, probability and reasons, and its payment network | `/accounts/:id`, `/network`, `/analysis/:id` | Real. The reason weights are overall feature importance × how unusual the account is, not exact contributions |
| Evidence `/evidence` | Hash a file in the browser and check it against registered evidence: Match, No match or Could not check | `/evidence/verify` | Real. There is no screen to register evidence yet |
| Reports `/reports` | Printable account report: score, tier, reasons and network graph | `/accounts/:id`, `/network` | Real. Saved as PDF through the print dialog |
| Analytics `/analytics` | The live model, its test results and the models it was compared with | `/model/metrics` | Real. The results are on synthetic data, and the page says so |
| Dataset `/dataset` | Start/stop the live simulator, inject a mule ring | `/simulate/*` | Real |
| Settings `/settings` | Signed-in profile, recent sign-ins, your work (cases, reports, recently viewed accounts) | `/me`, `/me/summary` | Real |
| Check UPI `/check-upi` | Look up a UPI or account ID; recent checks come from the server's audit log | `/accounts/lookup`, `/me/recent-checks` | Real. Same as the Android tab |
| Alerts `/alerts` | Fast cash-out and fan-in signals with filters | `/dashboard/alerts` | Real |
| Your activity `/activity` | Your own audit trail, paged | `/me/activity` | Real |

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
| Check UPI | Look up a UPI or account ID and open the account; recent checks come from the server | `/accounts/lookup`, `/me/recent-checks` |
| Mule rings (`graph_screen.dart`) | Ranked suspects by tier, with search | `/accounts/search` |
| Alerts | Fast cash-out and fan-in signals | `/dashboard/alerts` |
| Payments | Paged payment list with search; share the list as CSV | `/transactions` |
| Account investigation | Score, reasons, money in and out, who paid it and who it paid, links to the screens below | `/accounts/:id`, `/network`, `/timeline` |
| Account network / Account timeline | Graph and payment history of one account | `/accounts/:id/network`, `/timeline` |
| AI explanation | Model probability and reasons; "not scored" when the model hasn't scored the account | `/analysis/:id` |
| Investigation report | Full report on screen, shared through the phone's share sheet | uses already loaded data |
| Cases / Case details | Case list with status and amount-band filters, and details | `/incidents` |
| Report incident | Open a case | `/incidents` (POST) |
| Evidence check | Pick a file, compute SHA-256 on the phone, check for a match | `/evidence/verify` |
| Profile & settings, Activity | Own case counts and activity history, app lock timing | `/me/summary`, `/me/activity` |
| Model analytics | The live model and its test results | `/model/metrics` |
| Simulator (simulator users only) | Start/stop the simulator, inject a mule ring | `/simulate/*` |
| Users and roles (admin only) | Change roles, organisation and active flag; create organisations | `/admin/users`, `/admin/organizations` |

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
| ingest | `POST /api/ingest/transactions` | Payment intake for services. Not a person's sign-in: the `X-Ingest-Key` header. One payment or `{transactions: [...]}` up to 200. Answers 202 with counts, 503 if the stream is down (retry is safe) |
| simulate | `POST /api/simulate/start` (optional `{"scenario": "ring"}`), `/stop` | Demo traffic through the ingest path |

---

### Customer module (report a scam and leave, branch `customer-c1-c2`)

A customer's only job is to report a scam payment. They sign in, verify their email and their mobile number, file one report, and leave; their bank takes charge. The customer has no bank accounts, balances or payments here. They use `customer-portal/` (React, port 5174) or the customer mode of the Android app.

- **Identity.** `customers` table, `customer` role claim set by the server (`POST /api/auth/customer/register-complete`). A customer token is refused by every staff route (403 `customer_account`, and no `users` row is made), and a staff token is refused by `/api/customer/*` (403 `staff_account`). "Sign out everywhere" and deactivation take effect on the next request.
- **Phone.** The person verifies a mobile number with a simulated SMS code (logged in the server console, never in a response). Reports need a verified email and a verified phone.
- **Report.** `POST /api/customer/reports` with an `Idempotency-Key`: bank (from `GET /api/customer/banks`, plus "Other / not sure"), UTR, amount, payment time, own UPI ID or account, the scammer's UPI ID, phone or account, scam type, optional NCRP number and description, a truth declaration and a Cloudflare Turnstile token. Up to 3 screenshots or PDFs (5 MB each) go to `POST /reports/:ref/evidence` as raw bytes: the type is decided from the file's bytes, the file is stored AES-256-GCM encrypted (key `EVIDENCE_KEY`), and staff can only download it as an attachment, with each view logged. Files are not virus-scanned.
- **A report is a tip.** It is a complaint at trust level L0 (`source = 'customer'`, `review_status = 'submitted'`): it raises no alert, freezes nothing and is never a training label. The customer sees one of four statuses (Received, Verified, Not accepted, Withdrawn) and never the trust level, match badge or reviewer note. A report can be withdrawn within 24 hours.
- **Fake-report defences.** Verified email and phone, captcha, a declaration, 3 reports a day per customer and 10 a day per network (hashed IP), the same UTR from one customer is one report, an automatic `match_status` against the payments table (a hint for the reviewer only), human verification by the bank, and 3 rejected reports pause a customer until a supervisor clears them.
- **The bank takes charge.** `/api/customer-reports` (bank analyst, supervisor, investigator; own organisation only; admin and auditor are not readers because customers' phone numbers are shown): list, detail with the match hint and files, `POST /:ref/review` (bank analyst or supervisor) with `verify` or `reject` (a reason is required). Verify sets L1, fills the payee and amount from the payment record, and runs the normal alert path on the payee. The payment must have left an account of this bank (`wrong_bank` otherwise), and a payment already in another verified complaint is a duplicate (409). Web page: Customer reports.
- **Tests.** API `customer.test.ts` and `customerReports.test.ts`; `customer-portal/tests`; web `customerReports.test.tsx`; Flutter `test/customer_test.dart`.
- **Migrations.** `011_customers.sql`, `012_customer_reports.sql`. `013_drop_customer_banking.sql` drops three tables the removed bank-linking feature used; it is irreversible, and `scripts/initDB.ts` runs it with the other migrations.
- **Not built yet:** complaint-status notifications, appeals, support, privacy requests, reassigning a report to another bank, a virus scanner.

## 5. Data model

**PostgreSQL** (`api/db/schema.sql`, then migrations 002–008 in `api/db/migrations/`):

| Table | Holds |
|---|---|
| `organizations` | Banks and agencies: name, type, UPI handles; one default (migration 007) |
| `accounts` | Account to organisation, matched by UPI handle, otherwise the default organisation (migration 007) |
| `users` | People (Firebase UID, name, email, role, organisation, active). No role until an Admin gives one |
| `transactions` | Payments: sender, receiver, amount, time, UPI ID; `ingested_at` and `channel` for payments from the ingest endpoint (migration 008) |
| `transaction_scores` | One row per payment and account: rule score, model probability, graph boost, blended score, tier, reasons, model version, `score_source` (`blend`, `rules_only`, `little_history`), `latency_ms` (migration 008) |
| `scoring_config` | Blend weights, tier thresholds, graph boost; one active row (migration 008) |
| `alerts` | One live alert per account: tier, score, amount at risk, priority, status, assignee, hit count. Filled by the worker; the queue, assign and dismiss routes come in Phase 3 (migration 008) |
| `incidents` | Cases: `case_id`, suspect account (`user_id`), type, description, amount, status, `created_by`, `org_id` (migration 002, 006, 007) |
| `evidence` | Registered evidence files by SHA-256, linked to a case |
| `model_results` | ML probability per account and scoring run (migration 004) |
| `account_risk` | Materialized view: rule score, ML probability, blended score, tier, reasons, money facts (migrations 003, 004) |
| `audit_logs` | Every investigator action (migration 005) |
| `ml_results`, `investigations`, `reports` | Defined but not used. Their API routes were removed because they ignored organisations; the tables stay until Phase 3 |

**Neo4j:** `(:Account {id, name, upi_id, is_mule, role})` nodes, connected by `[:PAID {txn_id, amount, ts}]`, written
by the graph writer and the generator. A graph made before Phase 2 has `[:TRANSFERRED_TO]` and `[:SENT]` edges: run
`cd api && npm run unify-graph` once to turn them into `[:PAID]`. `is_mule` and `role` are the generator's answer key
and are still on the generated nodes.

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

### 9.1b Phase 2 load test (`test-results/phase2-load-test.txt`)

20 payments per second for 5 minutes (6,001 payments, 12,002 scores) through `POST /api/ingest/transactions`, on one
laptop with API, worker, 8 ML copies, Redis, PostgreSQL, Neo4j and k6 all running (`scripts/loadtest/`, run `final20c`):

| Measure | Result |
|---|---|
| Payments lost (saved but never scored) | 0 of 6,001 |
| HTTP answers other than 202 | 0 |
| Payment accepted to score saved, p50 / p95 / p99 | 118 ms / 467 ms / 682 ms |
| Payment accepted to alert event published (1,989 scores raised or updated an alert), p50 / p95 / p99 | 122 ms / 534 ms / 799 ms |
| Scores that used the model | 6,715 of 8,101 that were eligible (83%) |
| Scores that fell back to rules because the ML service took over 300 ms | 1,386 (17%) |
| Scores with under 3 payments of history (rules only by design) | 3,901 |

The target was p95 payment-to-alert under 2 s. **That is met, but the measurement stops before the Socket.IO hop**:
the time to reach a browser or phone was not measured. Earlier runs on the same machine, before the fixes in
the next paragraph, had the model answering in time for as little as 10% of eligible scores.

What the run needed: several ML copies (`uvicorn --workers 8`, one thread each: `OMP_NUM_THREADS=1`, and only one
copy listening on the port: a second copy left over from a test shared it and halved the throughput), a 5-second
memo of the model's answer for busy accounts, and sending the model only the newest 100 payments of the account and
the 10 latest of each of 10 counterparties. The model costs about 90 ms of CPU per call, mostly feature building (about
50 ms) and the forest (about 27 ms), so it limits throughput. Stopping the ML service gave rules-only scores and
alerts without errors (checked live and in `api/tests/worker.test.ts`). Stopping Neo4j was **not** tried live (the
Neo4j here is the developer's own); the graph writer has its own consumer group and is tested to fail without
touching scoring.

Not measured: 50 payments per second, and a run with the web app connected.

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

### Phase 5 and the stretch work (18 December 2026)

- **PDF case reports.** `POST /api/reports/case/:id` builds the PDF on the server, stores it encrypted (`case_reports`) and registers its SHA-256 as evidence, so a copy verifies on the Evidence page. Button on the web and Android case pages.
- **Appeals.** A bank desk records an objection to an accepted hold or freeze (`/api/appeals`); an investigator upholds it or asks for release, which still needs a supervisor and the bank. A release tags the account `whitelisted` and writes a `legit` label. A hold under a police notice or court order can only be upheld. Undecided appeals past `APPEAL_DAYS` (7) are flagged. There is no account-holder sign-in for this: customers have no linked accounts.
- **Account tags.** `merchant`, `legit_collection`, `whitelisted` (`/api/accounts/:id/tags`). The live worker does not rate a tagged account High unless it also passes money on. The 5-minute batch score ignores tags.
- **Payer warning.** `GET /api/partner/payee-check` (header `x-partner-key` = `PARTNER_API_KEY`) and, for signed-in customers, `GET /api/customer/recipient-check` (20 a day): `none`, `caution` or `high-risk` with advice. Alerts and complaints count after `PAYEE_CHECK_DELAY_MINUTES` (15). Portal page "Check before you pay" and an Android tab.
- **Push.** `POST /api/me/devices` registers a phone; new High alerts and assignments are sent with Firebase Cloud Messaging, carrying IDs only. Sign-out deletes the token.
- **Unusual access report.** `GET /api/access-report` (supervisor, auditor, admin): views of accounts with no alert, case or complaint. On the Activity page.
- **Metrics.** `GET /metrics` (Prometheus; `METRICS_TOKEN`, or this machine only). `docker compose` adds Prometheus and Grafana with a "MuleGraph pipeline" dashboard.
- **Shared mule indicator list.** Closing a case as confirmed or unwitting mule stores keyed hashes of the account's UPI IDs (`INDICATOR_SALT`); other organisations see a warning on the account, and the payee check answers `high-risk`. Reopening removes them.
- **GraphSAGE.** `ml/graphsage.py`, same time-based split: mean PR-AUC 0.332 (3 seeds) against the Random Forest's 0.436, so it is not used (`ml/models/graphsage.json`).
- **Production settings.** `INDICATOR_SALT` and `EVIDENCE_KEY` are required when `NODE_ENV=production` (the Docker image), as is `PARTNER_API_KEY` for the partner route.
- **Promotion and rollback.** `ml/compare.py` saves its Random Forest and XGBoost models and `ml/register.py` keeps a copy of the model `train.py` wrote, all under `ml/models/registry/` (not committed). On Analytics an Admin makes a registered model live or rolls back; the ML service checks it can load the file first, and every copy of the service picks the change up within about 10 seconds. After retraining, run `python drift.py --build` and `python register.py`; the new model waits there until it is promoted.
- **Weekly drift check.** The API stores PSI for the ten most important features once a week in `drift_checks`, with the precision on flagged accounts labelled in the last 90 days, and warns Admins when a PSI is above 0.2. Analytics shows the live report and the last check.
- **Not run:** the IBM AMLworld and SAML-D datasets (their terms must be accepted on Kaggle before download).
- **Existing databases** need migrations `010_model_versions.sql`, `014_delivery.sql` and `016_model_promotion.sql` applied, then `python register.py` in `ml/`.

## 10. Known gaps

1. **No victim or complainant details.** Victims exist in the data only as accounts that paid into a mule. A case
   has no field for the person who reported it. Android shows the top payers of an account; web doesn't.
2. **Neo4j down.** The API builds account networks from PostgreSQL instead. Account names are then not shown.
3. **Payments from before Phase 2 have no score.** They show an amount band marked "by amount". Only payments that came through the ingest endpoint are scored one by one.
4. **Android has not been run against the Phase 1 API.** The unit tests pass (65), but the Appium suite was not re-run after the role gate and the redesign. Docker, Postgres and the emulator stack were not available when the changes were made.
5. **No evidence upload.** Evidence can be checked, but only the API can register it.
6. **An old database password is in the git history** of `data_generator/generate_data.py`. The code now reads
   `PG_PASSWORD`, but the password itself must be changed.
7. **Push has not been tried on a phone.** The server side is tested with a fake Firebase; background delivery needs a
   real project with Cloud Messaging on, and a device.
8. **ML caveats** (§6).
9. **Graph cases are untested here.** 32 browser and 4 API cases need Neo4j in Docker and are reported as blocked.
10. **Phase 2 differs from the plan in these ways:** `POST /score` takes an account's recent payments and builds the
    features itself (the plan said a feature vector), so there is one feature definition and no copy in Node;
    `POST /explain` and SHAP came with Phase 4; the alert has no 24-hour window or SLA yet (one live alert per account;
    the queue, assign, snooze and dismiss routes are Phase 3); alert priority has no recency factor yet; the plan's
    `rebuild-graph` script is replaced by `npm run unify-graph`, which converts the old edges and keeps the node
    properties (the generator's `is_mule` and `role` are still on generated nodes); the web app has no Dockerfile
    (it runs with `npm run dev`); the k6 latency check is not in GitHub Actions yet; the worker's Redis
    tests run in CI against a Redis service but the load test does not.
11. **Docker images and `docker compose up --build` were not run as a whole.** Only Redis was started from the compose file.

---

## 11. Running it locally

Start the pieces in this order:

1. **PostgreSQL and Neo4j** (Neo4j Desktop). For a new, empty database run `cd api && npx ts-node scripts/initDB.ts`: it
   applies `api/db/schema.sql` and every migration. Never run it on a database with data.
2. **Seed data (optional):** `cd data_generator && python generate_data.py`.
3. **Redis:** `docker compose up -d redis`.
4. **API:** `cd api && npm install && npm run dev` (port 5000). Set `INGEST_API_KEY` in `api/.env` to turn on ingest.
5. **Scoring worker:** `cd api && npm run worker`. Without it payments are saved but not scored.
6. **ML service:** `cd ml && pip install -r requirements.txt && uvicorn main:app --port 8000`. It loads
   `ml/models/mule_model.joblib` and scores accounts every 5 minutes. For live load run extra copies for the worker:
   `RESCORE=0 OMP_NUM_THREADS=1 uvicorn main:app --port 8001 --workers 8` (one copy on that port only) and point `ML_URL` at it.
7. **Web:** `cd web && npm install && npm run dev`, then open http://localhost:5173.
8. **Android, USB phone:**
   1. `adb reverse tcp:5000 tcp:5000`
   2. `cd mobile && flutter run --dart-define=API_BASE_URL=http://localhost:5000/api`
9. **Live data:** press **Start Live Simulation** on the web Overview page, or `python scripts/send_ring.py --key <INGEST_API_KEY>` to send a mule ring.

`docker compose up --build` starts PostgreSQL, Neo4j, Redis, the API, the worker and the ML service together (it does not run the migrations: run `initDB.ts` against it once).

For tests in an isolated environment, which never touches your own databases, use `automation/env/qa-env.mjs`
(see `automation/README.md`).

### Customer module C6 and C7 (19 December 2026)

- **Notifications:** received, verified, not accepted and bank replies. One per event, live over a per-customer Socket.IO room in the portal, with an optional simulated email (off by default, tried at most three times).
- **Messages:** a thread per report between the customer and that bank's desk. Customers do not see which staff member wrote.
- **Privacy:** consent for email updates, a JSON copy of the customer's own data, and a request to erase personal details. An Admin decides it on the Users and roles page. It is on hold while a report is waiting for the bank; reports and files are kept.
- **API description:** `api/openapi.json` covers the customer and report-review routes; a test fails when it and the code differ.
- **Not built:** restriction notices and customer appeals (they need linked bank accounts, which were removed), support that is not about a report, a virus scanner and real email.
- **Existing databases** need migration `015_customer_notify_privacy.sql` applied.
