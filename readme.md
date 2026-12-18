# MuleGraph AI

MuleGraph AI helps fraud investigators find **money-mule accounts** in UPI payment data: accounts that receive
money from many people and quickly pass it on. It scores every account, explains the score in plain language, draws
the payment network around an account, and keeps cases and evidence hashes in one place.

There is a web app and an Android app. Both use the same API and the same sign-in.

> **All data in this project is synthetic.** The payments come from a generator and a simulator, and the model is
> trained and tested on self-labelled synthetic accounts. Its test scores show that the pipeline works. They do not
> show how it would do on real bank payments.

## What it does today

- **Suspect score for every account.** Half comes from rules (many senders, quick pass-through, fast cash-outs,
  bursts of payments), half from a Random Forest model. High is 70 and above, Medium 40 to 69.
- **Reasons.** Each score lists what drove it, such as "9 senders" or "Pays out 96% of what it gets". The AI
  explanation page also shows which features stand out compared with other accounts.
- **Scoring as payments arrive.** A payment sent to `POST /api/ingest/transactions` is saved, put on a Redis
  stream and scored for both of its accounts by a worker: the rule score over the account's last 7 days, the model's
  probability if the ML service answers within 300 ms (rules alone if not), and a small boost when the accounts it
  deals with already have alerts. A High or Medium score raises one alert per account.
- **Payment network.** An interactive graph of who paid an account and who it paid, with High and Medium accounts marked.
- **Timeline.** Every payment of an account in order, with average holding time and bursts.
- **Dashboard.** Totals, weekly volume, High accounts, rings of three or more linked suspects, and live payments.
- **Cases.** Open a case on a suspect account, then search and filter cases.
- **Evidence check.** The file's SHA-256 hash is computed on your device and compared with registered evidence. The
  file is never uploaded.
- **Reports.** A printable report for one account, and a server-made PDF for a case whose hash is registered as evidence.
- **Alerts, cases, complaints and bank actions** with maker-checker, appeals against holds and account tags.
- **Payer warning.** A coarse none, caution or high-risk answer before a payment, for a bank app or a customer.
- **Push messages and metrics.** Firebase Cloud Messaging for High alerts; Prometheus and Grafana for the pipeline.
- **Model analytics.** The live model's stored test results, next to the models it was compared with.

## How it is built

| Folder | Part | Main technology |
|---|---|---|
| `web/` | Web app | React, Vite, TypeScript, MUI, Recharts, Cytoscape.js |
| `mobile/` | Android app | Flutter |
| `api/` | API, live events, and the scoring worker (`api/src/worker/`) | Node.js, Express, TypeScript, Socket.IO, Redis Streams |
| `ml/` | Scoring service | Python, FastAPI, scikit-learn |
| `data_generator/` | Synthetic accounts and payments | Python |
| `automation/` | Browser, Android, security and performance tests | Selenium, Appium, Vitest, k6 |

PostgreSQL stores payments, cases and scores. Redis Streams carry each payment from the API to the scoring worker and
the graph writer. Neo4j stores the payment graph; if it is down, the API builds the same
one-step network from PostgreSQL. Firebase Authentication handles sign-in.

[APPLICATION_OVERVIEW.md](APPLICATION_OVERVIEW.md) explains every part in detail, and
[ML_TRAINING_SUMMARY.md](ML_TRAINING_SUMMARY.md) covers the model.

## Run it locally

You need Node.js 24 or later, Python 3.12 or later, PostgreSQL, Neo4j, Redis (`docker compose up -d redis`) and a Firebase project with email and Google
sign-in turned on.

### 1. API

Create an empty PostgreSQL database, then create `api/.env`:

```env
PORT=5000
PG_HOST=localhost
PG_PORT=5432
PG_DATABASE=muleai
PG_USER=postgres
PG_PASSWORD=your_password
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_password
FIREBASE_PROJECT_ID=your_project_id
FIREBASE_SERVICE_ACCOUNT_BASE64=your_service_account_json_in_base64
INGEST_API_KEY=a_long_random_string     # the key a bank's payment switch sends as X-Ingest-Key
REDIS_URL=redis://localhost:6379
ML_URL=http://localhost:8000
```

```bash
cd api
npm install
npx ts-node scripts/initDB.ts   # a new, empty database only: creates the tables and runs every migration
npm run dev
```

Do not run `initDB.ts` on a database that already has data. One of the migrations recreates the audit log. To move an
existing database to real-time scoring, run `api/db/migrations/008_realtime_scoring.sql` (it only adds tables and
columns) and, for an existing Neo4j graph, `npm run unify-graph` once.

In a second terminal start the scoring worker, which scores payments and writes them to Neo4j:

```bash
cd api
npm run worker
```

`docker compose up --build` starts PostgreSQL, Neo4j, Redis, the API, the worker and the ML service together. The web
app still runs with `npm run dev`. To see a mule ring become an alert, run
`python scripts/send_ring.py --key <INGEST_API_KEY>`.

### 2. Synthetic data

```bash
cd data_generator
pip install -r requirements.txt
python generate_data.py
```

It reads the same `api/.env`.

### 3. Scoring service

```bash
cd ml
python -m venv venv
venv\Scripts\activate          # macOS and Linux: source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 8000
```

It scores every account when it starts, then every 5 minutes.

### 4. Web app

Create `web/.env` with your Firebase web config (the `VITE_FIREBASE_*` keys), then:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. To add live payments, press **Start Live Simulation** on the Overview page.

### 5. Android app

```bash
cd mobile
flutter run                     # emulator; for a USB phone, see section 11 of APPLICATION_OVERVIEW.md
```

## Tests

```bash
python scripts/run_all_tests.py   # run with the Python in ml/venv; builds test-results/MuleGraph_test_results.xlsx
```

[automation/README.md](automation/README.md) covers the browser, Android, security and performance suites. They use
their own database and sign-in emulator, never yours.

## Security

- Secrets belong in `.env` files, which are not committed.
- Every API route except the health check needs a signed-in user with a verified email **and a role**. A new user waits until an Admin gives one.
- Roles (Investigator, Supervisor, Bank analyst, Admin, Auditor) and organisations: each bank sees only its own accounts and cases; Admin and Auditor see all, with names and UPI IDs masked. Admins manage users on the `/admin` page. The first Admin: `cd api && npx ts-node scripts/setRole.ts <email> admin`.
- Account views, searches and opened cases are written to an audit log.
- [docs/security-triage.md](docs/security-triage.md) lists the scanner findings and what was decided for each.

## Roadmap

Planned, **not built yet**. See [MULEGRAPH_2.0_PLAN.md](MULEGRAPH_2.0_PLAN.md).

- A tamper-evident (hash-chained) audit log
- Customer notifications, support messages and privacy requests
- A graph model that beats the Random Forest (GraphSAGE was tried and did not)

## License

This project is licensed under the MIT License.
