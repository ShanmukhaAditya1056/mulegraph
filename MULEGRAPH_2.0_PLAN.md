# MuleGraph AI 2.0 — Final Application Plan

*Real-time money-mule detection for investigators, banks and payment users, built on the application that already exists.*

This plan takes the MuleGraph AI application as it is today and says, item by item, what to **keep**, **fix**, **change**, **remove** and **add** so that it handles the real-time problems that investigators, bank fraud teams and ordinary UPI users face. Every statement about the current application comes from `APPLICATION_OVERVIEW.md` (17 Dec 2026), which itself was written from the code.

| **Prepared** | 17 December 2026 |
|---|---|
| **Prepared for** | M. Ragava Adithya, SIMATS Engineering, MuleGraph AI project |
| **Source of truth (current state)** | `APPLICATION_OVERVIEW.md`, written from the repository |
| **Source of the target design** | The original MuleGraph AI design from the research paper (GraphSAGE, XGBoost, Isolation Forest, SHAP), plus how India's fraud response actually works (1930 helpline, NCRP and CFCFRMS, RBI's MuleHunter.AI, the DPDP Act) |
| **Not used** | `MuleGraph_AI_2.0_Complete_Project_Plan.pdf`: the uploaded file is 0 bytes (an unfinished download), so it could not be read. Re-upload it to have it cross-checked against this plan. |

> **Tags.** Priority: `P0` must have before any demo · `P1` core of 2.0 · `P2` strong extra · `P3` stretch. Action: `KEEP` `FIX` `CHANGE` `REMOVE` `ADD`.

## Contents

1. Executive summary: the 13 decisions that matter
2. Who uses MuleGraph, and what each of them needs
3. The target end-to-end flow (2.0)
4. Real-time challenges and how 2.0 handles each one
5. Cross-check: existing application vs the 2.0 target (keep / fix / change / remove / add)
6. Target architecture and the real-time pipeline
7. Data model changes (PostgreSQL and Neo4j)
8. API changes
9. Machine learning plan
10. Web and Android screen plan
11. Security, privacy and legal guard-rails
12. Phased roadmap with acceptance criteria
13. Testing, QA and reports
14. Demo script, what not to claim, and open questions
15. Practical challenges in the field: misuse, mistakes and false flags
16. Datasets and training pipeline
17. Customer module and Customer Portal
- Appendix A. File-by-file change checklist
- Appendix B. Working with Claude Code

## 1. Executive summary

The current application is a solid base. The sign-in, the audit trail, the evidence hashing on the device, the Android security features, the tests and the CI pipelines all work, and they stay. What stops it from being a *real-time*, multi-stakeholder system is this:

- **Accounts are scored only every 5 minutes, in a batch.** Live payments get a risk level from the amount alone, because the simulator's call to the ML service goes to an endpoint that doesn't exist (`simulator.ts:49`). A mule can receive and cash out inside that 5-minute gap.
- **Anyone with a verified email is an investigator.** There are no roles, no bank or organisation boundary, and the Socket.IO events go to every connected client.
- **Cases have no lifecycle.** There is no assignment, no SLA clock, no victim or complaint record, no bank action (hold or lien) and no way to close a case as "confirmed mule" or "false positive". Because of that, the model never learns from investigators.
- **Several screens show hard-coded content** (Analytics, AI explanation, the Reports score, Account age, Settings), and the README claims models that were never built. In a review or a viva, this is the biggest credibility risk.

### The 13 decisions

| # | Decision | Why | Priority |
|---|---|---|---|
| 1 | Remove every hard-coded number and every claim about models that weren't built, or replace it with real data | Honesty and credibility. The Analytics, AI explanation, Reports, Settings and README content isn't backed by the code | `P0` |
| 2 | Add roles (Investigator, Supervisor, Bank analyst, Admin, Auditor) and an organisation (bank) boundary through Firebase custom claims | Today any verified sign-up sees everything | `P0` |
| 3 | Score every payment as it arrives (event stream plus scoring worker), target **under 2 s p95** from payment to alert | Mules cash out within minutes; a 5-minute batch is too slow | `P1` |
| 4 | Keep the 5-minute batch only as a reconciliation job | Catches anything the stream missed, and keeps the existing view working | `P1` |
| 5 | Make alerts first-class: deduplicated, prioritised, assigned, with an SLA timer | Prevents alert fatigue; gives the "golden hour" response a clock | `P1` |
| 6 | Give cases a full lifecycle, from New to Closed, with a disposition label | Turns the app into an investigation tool and feeds labels back to the model | `P1` |
| 7 | Add victim complaints (verified against the reporter's own payments, with trust levels and an appeal path) and "follow the money" tracing over several hops | Victims report through 1930 or NCRP; fake and revenge complaints must not harm innocent people (§15) | `P1` |
| 8 | Add bank action requests (hold or lien, debit freeze) with maker-checker approval. **Never act automatically on a model score** | Banks act on legal notices and their own approvals, not on an AI score alone | `P1` |
| 9 | Fix the ML serving path: one shared feature window for training and serving, a real `/score` endpoint, and real SHAP explanations | Removes training/serving skew and makes the explanations true | `P1` |
| 10 | Build XGBoost and Isolation Forest now; leave GraphSAGE as a measured stretch goal | These match the research paper honestly; GraphSAGE only if time allows and it beats the baseline | `P2` |
| 11 | Generate real PDF reports (server-side, hashed) and deliver notifications in the background through FCM | "Download PDF" only prints today; Android alerts stop when the app is in the background | `P2` |
| 12 | Add a bank-side "payee risk warning" for UPI users, and never expose raw scores publicly | Protects payers before they send money, without labelling innocent people in public | `P2` |
| 13 | Add a **Customer** role and a separate `customer-portal/` (linked simulated bank accounts, fraud complaints with evidence, recipient check, notifications, appeals, privacy controls), built on a new `bank-sim/` service. Proactive detection stays primary; complaints are a secondary trigger (§17) | Gives victims a direct, safe route and gives the complaint flow in §15 a real front end | `P1` |

## 2. Who uses MuleGraph, and what each of them needs

Today the application has one kind of user: the "investigator". In real life, mule detection involves several parties with different rights. India's response chain is the backdrop: victims call **1930** or file on the **National Cyber Crime Reporting Portal (NCRP)**, and I4C's **CFCFRMS** sends hold requests to the banks involved. RBI's innovation hub offers banks **MuleHunter.AI** for mule detection. MuleGraph should fit around that chain, not pretend to replace it.

| Role (2.0) | Who in real life | What they need from MuleGraph | What they may do |
|---|---|---|---|
| **Investigator** (exists) | Bank fraud-monitoring analyst or police cyber-cell officer | A prioritised alert queue, account deep-dive, network and timeline, money tracing, evidence check, reports | Triage alerts, open and work cases, request bank actions (maker), add evidence |
| **Supervisor** (new) | Fraud team lead | Team workload, SLA breaches, case quality | Assign or reassign, approve escalations, close cases, approve bank actions (checker) |
| **Bank analyst / nodal officer** (new) | The bank's fraud or compliance desk | Only its own bank's accounts; incoming action requests; complaint references | Accept or reject action requests, record the action taken (hold placed, amount) |
| **Admin** (new) | System owner | User and role management, thresholds, model version switch | Invite users, set roles, change alert thresholds (audited) |
| **Auditor** (new) | Internal audit or compliance reviewer | Read-only access to cases, actions and the tamper-evident audit log | Read and export only |
| **Customer** (new, §17) | A bank customer (simulated) who signs in to the separate Customer Portal | Their own linked accounts and payments, a safe way to report fraud and track it, a coarse recipient check, notices and appeals | Link their own accounts, report fraud on their own payments, upload evidence, appeal a restriction. Never sees staff screens, scores or other people's data |
| **Law enforcement** (external) | State cyber cell, via CFCFRMS | Hold requests reach banks through CFCFRMS, not through MuleGraph | Not a MuleGraph user. MuleGraph records the reference number (NCRP acknowledgement) on a complaint or action |
| **ML engineer** (new) | Project team | Model metrics, drift, label counts, model versions | Train and register a model; Admin promotes it |

> **Rule for the whole design.** The model's score is a *signal for a human*. It never freezes an account, never contacts a customer, and is never shown to the public as a number. Every action that affects someone's money goes through an investigator (maker) and a different approver (checker), and it records its legal basis (for example an NCRP acknowledgement number or a police notice reference).

### Role → permission matrix

| Capability | Investigator | Supervisor | Bank analyst | Admin | Auditor |
|---|---|---|---|---|---|
| View alerts, accounts, network, timeline | Own org | Own org | Own bank's accounts only | All | All, read-only |
| See full names / UPI IDs | Yes (logged) | Yes (logged) | Own customers | Masked | Masked unless a case is opened for review |
| Open or work a case | Yes | Yes | No | No | No |
| Assign / close cases | Close own, with a disposition | Yes | No | No | No |
| Request a bank action (maker) | Yes | Yes | No | No | No |
| Approve a bank action (checker) | No | Yes, but not their own request | Accept / reject for own bank | No | No |
| Change thresholds, roles, model version | No | No | No | Yes (audited) | No |
| Read the audit log | Own actions | Team | Own bank | All | All |

**Customer** is not a column above because a customer has none of these capabilities. The customer role can use only `/api/customer/*` and its own Socket.IO room; the full rules are in §17.4 and §17.12. `NO_ROLE` is unchanged: it is an institutional sign-up waiting for an Admin.

## 3. The target end-to-end flow (2.0)

There are two ways into the system. A **detection-led** flow starts from the model noticing a pattern. A **complaint-led** flow starts from a victim reporting a fraud. Both end in the same case lifecycle, and every closed case becomes a training label.

```mermaid
flowchart LR
  subgraph D["Detection-led"]
    P1["1. Payment arrives<br/>UPI event / simulator"] --> S2["2. Score in under 2 s<br/>rules + ML + graph"] --> A3["3. Alert<br/>dedupe, prioritise"] --> T4["4. Triage<br/>dismiss or open case"]
    S2 -.-> W["Payer warning in bank app<br/>(coarse band, no score)"]
  end
  subgraph C["Complaint-led"]
    CA["A. Victim complaint<br/>+ NCRP ack no."] --> CB["B. Follow the money<br/>victim → hop 1 → hop n"] --> CC["C. Mark hops<br/>funds still there?"]
  end
  CC --> T4
  T4 --> L5["5. Case lifecycle<br/>New → Triage → Investigating →<br/>Escalated → Action → Closed"]
  L5 --> B6["6. Bank action request<br/>maker → checker → bank desk<br/>(simulated hold / lien / freeze)"]
  B6 --> E7["7. Evidence + report<br/>SHA-256 custody, signed PDF, STR draft"]
  E7 --> C8["8. Close with disposition<br/>mule / victim / false positive / insufficient"]
  C8 --> L9["9. Label store"] --> R10["10. Retrain + drift check<br/>Admin promotes"]
  R10 -. better model .-> S2
```

*Figure 1. Detection-led flow (steps 1–4) and complaint-led flow (A–C) both feed one case lifecycle. Closed cases become labels for the next model.*

### Step by step

1. **Payment arrives.** It comes through `POST /api/ingest/transactions` (service account, idempotent on `txn_id`), or from the simulator, which will use that same path. It is written to PostgreSQL and published to the event stream.
2. **Scored within 2 seconds.** The scoring worker updates the rolling features of both the sender and the receiver, computes the rule score, calls the ML `/score` endpoint and adds graph signals (for example, a receiver whose payers are already flagged). It writes a `transaction_scores` row.
3. **Alert.** When the blended score crosses the tier threshold, the worker creates an alert, or updates the open alert for that account, so there is one alert per account rather than one per payment. Its priority is *score × amount at risk × recency*. It is pushed only to the right organisation's room on Socket.IO, and through FCM to on-call phones.
4. **Triage.** The investigator sees the reasons (real SHAP top features), the 1–2 hop network and the last 24 h timeline. They either *dismiss with a reason* (which becomes a label) or *open a case*.
5. **Case lifecycle.** A case has an owner, a status, an SLA clock (for example 60 minutes to first action for High), comments and linked alerts, accounts, complaints and evidence.
6. **Bank action request.** The investigator (maker) requests "hold ₹X" or "debit freeze" with a legal basis. A supervisor (checker, a different person) approves it. The bank analyst of the bank that holds the account accepts it and records what was done. The core-banking side is a **simulated adapter**, clearly labelled.
7. **Evidence and report.** Files are hashed on the device (as today), registered to the case with who and when, and a signed PDF report is generated on the server. An "STR draft summary" can be exported for the bank's nodal officer. It is a draft, not an official FIU-IND filing.
8. **Close with a disposition:** confirmed mule, victim account, false positive or insufficient evidence.
9. **Label store.** Dispositions and dismissals become labels with a timestamp.
10. **Retrain and check drift.** A new model is trained on a time-based split, compared with the live one, and promoted only by an Admin.

**Complaint-led path (A–C).** A complaint holds the victim account, amount, time, channel and NCRP acknowledgement number. "Follow the money" walks *forward in time* from the victim's payment through the graph (Neo4j, max 4 hops, each hop only using payments made after the money arrived). It shows how much could still be sitting in each account, which tells the investigator where a hold is still useful.

## 4. Real-time challenges and how 2.0 handles each one

This section covers the technical challenges of real time. The human ones (fake and revenge complaints, mistakes, fraudsters gaming the system, innocent people who look like mules, insider misuse) are in **Section 15**.

| Challenge | What happens today | 2.0 solution | Prio |
|---|---|---|---|
| **Speed: money leaves in minutes** | ML rescoring every 5 min; live risk from amount only | Per-payment scoring through the event stream and worker; payment-to-alert under 2 s p95; the 5-min batch becomes reconciliation only | `P1` |
| **Structuring below the thresholds** | Live labels use fixed ₹40k / ₹80k cut-offs, which are easy to dodge | Velocity features (count and sum in 1 h / 24 h), many-small-credits pattern, pass-through ratio; the amount alone never decides | `P1` |
| **Alert fatigue** | Every High payment raises its own alert | One open alert per account (dedupe window of 24 h), priority ordering, snooze with reason, an alert budget per analyst shown to supervisors | `P1` |
| **False positives hurt innocent people** | No way to record "not a mule" | Dispositions and dismiss reasons become labels; tier thresholds tuned to a precision target; no automatic action on a score | `P1` |
| **New (cold-start) accounts** | The rule score needs history; the RF needs features | Isolation Forest anomaly score plus "new account receiving from many new payers" rules; synthetic KYC and device fields in the generator | `P2` |
| **Mule herding: many accounts, one controller** | Not modelled | Shared device or IP across accounts (added to the synthetic data); ring detection by weakly connected components and shared-device edges in Neo4j | `P2` |
| **Training vs serving skew** | Training features per world; live features over the whole table | One feature function and one window (for example the last 30 days) used by training, batch and stream; tests check that they give the same values | `P1` |
| **Graph DB outage** | PostgreSQL fallback exists for totals and networks | Keep the fallback; write to Neo4j through its own queue consumer so an outage never blocks scoring; replay on recovery | `P1` |
| **ML service down** | The simulator's call fails silently | Circuit breaker: fall back to the rule score, mark `score_source = rules_only`, show "ML unavailable" in the UI, raise a health alert | `P1` |
| **Late, duplicate or out-of-order events** | Not handled | Idempotency on `txn_id`; features use the event time, not the arrival time; the batch reconciliation fixes late events | `P1` |
| **Cross-bank blindness** | No organisation concept | Organisation (bank) scoping, plus a shared "confirmed mule indicator" list keyed by a *hashed* UPI ID that other banks can match without seeing the customer's details | `P2` |
| **Privacy of live events** | `new_transaction` and `case_created` go to every client | Socket.IO rooms by organisation and role; masked payloads; details fetched over REST with permission checks | `P0` |
| **Phone alerts when the app is closed** | Only while the app is open (Android 15 freezes background apps) | Firebase Cloud Messaging data messages for High alerts and case assignments, with no personal data in the push body | `P2` |
| **Evidence must stand up later** | Hash check exists; Approve/Reject do nothing | Chain of custody: who registered or verified what, and when; append-only; hash-chained audit log; signed report PDF with its own SHA-256 | `P1` |
| **Explainability for investigators** | Reasons are real for the rules, but the web text about XGBoost and GraphSAGE is hard-coded | Real SHAP TreeExplainer top-5 contributions per score, translated into plain sentences, plus the rule reasons | `P1` |
| **Model drift (fraudsters adapt)** | One training run (10 Dec 2026) | Weekly PSI drift check on the top features; precision on recent labelled cases; retraining with model versions; Admin promotion | `P2` |
| **Load spikes** | Baseline: 96.7 req/s, p95 70.9 ms at 100 users | Push instead of polling (less REST load); stream back-pressure; k6 test at 50 payments/s with the latency SLO checked | `P2` |
| **Rate limit vs live dashboards** | 300 req / 15 min per user | Live data over Socket.IO, so dashboards don't poll; keep the limit; separate limits for the ingest service account | `P1` |

## 5. Cross-check: existing application vs the 2.0 target

Each row below names the part of today's application (with the file from the overview), what to do, and why. Nothing marked KEEP needs changing except where a later row says so.

### 5.1 Keep as it is

| Item (file) | Action | Reason |
|---|---|---|
| Firebase sign-in with email verification, shared by web and Android (`Login.tsx`, `login_screen.dart`, `middleware/user.ts`) | `KEEP` | Works; roles are added on top through custom claims |
| Verified token on every `/api` route and on the Socket.IO handshake (`app.ts:37-44`, `realtime.ts:10-17`) | `KEEP` | Correct base layer |
| helmet, strict CORS, 100 KB body limit, rate limit, zod on cases | `KEEP` | Extend zod to every write route |
| Rule score and its plain-language reasons (migrations 003, 004) | `KEEP` | Explainable and fast; it becomes one input to the stream scorer |
| Random Forest model and its honest metrics (F1 0.886, PR-AUC 0.897 on synthetic test data) | `KEEP` | It is the baseline that every new model must beat |
| Neo4j network with the PostgreSQL fallback (`accounts.ts:129-190`) | `KEEP` | Good resilience design |
| On-device SHA-256 evidence hashing, so the file is never uploaded | `KEEP` | Good privacy design |
| Audit log middleware (`activity.ts`, migration 005) | `KEEP` | Made tamper-evident in §11 |
| Android app lock, 30-min auto sign-out, FLAG_SECURE, private notifications | `KEEP` | Correct for an investigator device |
| Check UPI, Mule rings, Alerts, Payments, Account investigation screens on Android | `KEEP` | Re-pointed to the new alert and case APIs (§10) |
| Test suites, the QA environment (`qa-env.mjs`), test-ID registry, all six CI workflows | `KEEP` | Extended in §13 |

### 5.2 Fix (broken or wrong today)

| Item (file) | Action | What to do | Prio |
|---|---|---|---|
| Simulator calls `http://localhost:8000/api/analyze`, which doesn't exist (`simulator.ts:49`) | `FIX` | Delete the direct call. The simulator posts to the ingest path; the worker calls the new ML `/score` | `P1` |
| Hard-coded fallback DB password (`generate_data.py:20`) | `FIX` | Read it from the environment and fail if it is missing; rotate the password if it was ever real | `P0` |
| Firebase client keys flagged Critical (`google-services.json`, `firebase_options.dart`) | `FIX` | Restrict the keys in Google Cloud (Android package and SHA-1, web referrer); record the finding as "accepted with restriction" | `P0` |
| 31 High security findings (`qa-results/security-review/`) | `FIX` | Triage every one into fix, accept or false positive. Their details aren't in the overview, so read `findings.xlsx` first | `P0` |
| Evidence page shows "Tampering Detected" on a request error (`EvidenceVerification.tsx:164-168`) | `FIX` | Three distinct results: Match, No match, Could not check (network or server error) | `P0` |
| Two relationship types in Neo4j (`TRANSFERRED_TO` from the generator, `SENT` from the simulator) | `FIX` | Use one type, `[:PAID {txn_id, amount, ts}]`, and migrate both; update every Cypher query | `P1` |
| Features over the whole table in serving vs per world in training | `FIX` | One shared `features.py` window (§9) | `P1` |
| Socket.IO events broadcast to every client | `FIX` | Rooms per organisation and role; minimal payloads | `P0` |
| Saved test reports are older than the latest work | `FIX` | Re-run `run_all_tests.py` after each phase and commit the new reports | `P1` |

### 5.3 Change (works, but must work differently)

| Item (file) | Action | Change to | Prio |
|---|---|---|---|
| 5-minute ML rescoring (`ml/main.py`, `RESCORE_SECONDS`) and view refresh (`index.ts:24-33`) | `CHANGE` | Keep as reconciliation; real-time scoring comes from the stream. Refresh the view with `REFRESH MATERIALIZED VIEW CONCURRENTLY` (needs a unique index) so reads never block | `P1` |
| Live risk level from the amount (`simulator.ts:68`) and the amount-based labels on the Dashboard | `CHANGE` | Show the per-payment score from `transaction_scores`; the amount stays only as one feature | `P1` |
| Cases (`incidents`): create and list only | `CHANGE` | Add status workflow, owner, SLA, priority, disposition, comments, links (§7) | `P1` |
| Blended score `0.5 × rule + 50 × ML` | `CHANGE` | Keep the formula, but move the weights and tier thresholds into a `scoring_config` table that Admin can edit (audited), and log the config version with every score | `P2` |
| "Suspicious networks" = `floor(flagged / 3)` (`dashboard.ts:42`) | `CHANGE` | Count real rings: connected groups of 3 or more High or Medium accounts linked by payments in the last 7 days (Cypher, or Neo4j GDS WCC if installed); PostgreSQL recursive-CTE fallback | `P1` |
| Investigation page "Account Age: 5 months" (`AccountInvestigation.tsx:164`) | `CHANGE` | Show "First seen" from the earliest payment; show the real account-open date once the generator adds it | `P0` |
| Reports page: fixed 92/100 or 15/100 (`Reports.tsx:178`), and "Download PDF" calls `window.print()` | `CHANGE` | Use the real score and tier; generate the PDF on the server (§8) with a hash and a "generated by / at" footer | `P0` score `P2` PDF |
| Analytics page: all numbers fixed (`Analytics.tsx:13-18`) | `CHANGE` | Serve the real comparison (LR, RF, GB from the 10 Dec run) from `evaluation_metrics.csv` / `model_info.json` through `GET /api/model/metrics`; add live label counts and precision | `P0` |
| AI explanation page: hard-coded XGBoost / GraphSAGE text and the example victim graph (`AIExplanation.tsx:66-68,103-145`) | `CHANGE` | Show the real model name and version, the probability, SHAP contributions and the real 1-hop graph | `P0` |
| Settings saved only in `localStorage` | `CHANGE` | Store user preferences on the server (notification channels, quiet hours, default filters); Admin-only scoring settings on a separate page | `P2` |
| Evidence registry (`POST /api/evidence`) | `CHANGE` | Require a `case_id`; add `registered_by`, `verified_by`, timestamps and status (registered, verified, disputed) | `P1` |
| Simulator: a random payment every 3 s | `CHANGE` | Scenario mode: normal traffic plus injected "task scam" and "investment scam" bursts (reusing the generator's ring builders), so the demo shows a ring forming live | `P1` |
| `readme.md` claims PyTorch, GraphSAGE, Hybrid Fusion, SHAP, XGBoost | `CHANGE` | Rewrite to list only what is built; put plans under "Roadmap" | `P0` |

### 5.4 Remove

| Item (file) | Action | Reason / replacement | Prio |
|---|---|---|---|
| "Hybrid Fusion" and other no-op toggles (`Settings.tsx:48`) | `REMOVE` | They change nothing; a reviewer who toggles one will notice | `P0` |
| Evidence Approve / Reject buttons that change nothing (`EvidenceVerification.tsx:129`) | `REMOVE` | Replaced by the real evidence status in 5.3 | `P0` |
| `POST /api/incidents/:id/evidence` mock (`incidents.ts:136-139`) | `REMOVE` | Use `POST /api/evidence` with `case_id` | `P0` |
| `POST /api/analysis/transaction` and `/network` returning `mock_risk` | `REMOVE` | They call ML endpoints that don't exist. Real-time scoring is done by the worker | `P0` |
| Unused routes `investigations`, `reports`, `alerts` and tables `ml_results`, `investigations`, `reports` | `REMOVE` | Not used by either app. Drop them in a migration after checking that no test references them. `alerts` is rebuilt with the new schema (§7) | `P1` |
| Direct simulator writes to Neo4j inside the request path | `REMOVE` | Neo4j is written by its own stream consumer | `P1` |
| Fixed example victim graph on the web AI explanation page | `REMOVE` | Replaced by the real network | `P0` |

> **Review before deciding:** `POST /api/transactions/analyze` is listed in the overview, but its behaviour isn't described. Read it; if it duplicates the new scoring path, remove it, otherwise route it through the worker.

### 5.5 Add (new in 2.0)

| New capability | What it contains | Prio |
|---|---|---|
| **Roles and organisations** | Firebase custom claims `{role, org_id}` set by an Admin endpoint; `requireRole()` middleware; every query filtered by `org_id`; invite-only sign-up (a new verified user has no role until an Admin assigns one) | `P0` |
| **Real-time pipeline** | Ingest endpoint, Redis Streams, scoring worker, Neo4j writer consumer, `transaction_scores` (§6) | `P1` |
| **Alert queue** | New `alerts` table, dedupe, priority, assignment, SLA, snooze, dismiss with reason; web and Android "My queue" | `P1` |
| **Case workflow** | Statuses, owner, supervisor, comments, timeline of case events, disposition, linked alerts, complaints and evidence | `P1` |
| **Complaints and victims** | Complaint intake (investigator-entered or from the simulated bank app), NCRP acknowledgement field, victim account linked; fixes "Known gap 1" | `P1` |
| **Follow the money** | Time-ordered forward trace up to 4 hops from a complaint payment, with an estimated remaining balance per hop | `P1` |
| **Bank action requests** | Maker-checker, legal basis field, bank desk accept/reject, simulated core-banking adapter, full audit | `P1` |
| **Real SHAP explanations** | `shap.TreeExplainer` on the live tree model; top 5 contributions mapped to plain sentences | `P1` |
| **Model registry and metrics API** | `model_versions` table, `GET /api/model/metrics`, Admin promote/rollback | `P2` |
| **XGBoost and Isolation Forest** | Trained and compared on the same time-based split; XGBoost replaces the RF only if it wins on PR-AUC | `P2` |
| **Ring detection** | Connected groups plus shared-device edges; a "Ring" view listing members, total inflow and the first-seen time | `P2` |
| **Payer warning (simulated bank app)** | A bank-authenticated `GET /api/partner/payee-check` returns only *none / caution / high-risk* plus advice text; no score, no reasons, rate-limited, audited | `P2` |
| **Server PDF reports** | Case and account reports with a SHA-256 of the PDF stored as evidence | `P2` |
| **FCM push** | Background delivery of High alerts and assignments; payload holds only IDs | `P2` |
| **Shared mule indicator list** | Hashed (salted SHA-256) UPI IDs of *confirmed* mules, shared across organisations | `P3` |
| **GraphSAGE** | Only if time allows; evaluated against the tree model, and kept only if it adds measurable value | `P3` |
| **Observability** | `/metrics` (Prometheus format): stream lag, scoring latency, alert counts, ML errors; a Grafana dashboard in `docker-compose` | `P2` |
| **docker-compose for the whole stack** | PostgreSQL, Neo4j, Redis, API, worker, ML, web; one command to run the demo | `P1` |

## 6. Target architecture and the real-time pipeline

```mermaid
flowchart LR
  W["Web (React)"] --> API
  AN["Android (Flutter)"] --> API
  CP["Customer Portal (React)"] --> API
  BS["bank-sim (3 fictional banks)"] --> API
  CP --> BS
  API --> OBJ[("MinIO + scanner<br/>encrypted evidence")]
  SIM["Simulator / ingest client"] --> API
  API["API (Express)<br/>auth + RBAC + org scope<br/>alerts, cases, complaints, actions,<br/>evidence, reports, Socket.IO rooms,<br/>/ingest, /partner/payee-check, /metrics"]
  API --> PG[("PostgreSQL<br/>source of truth")]
  API --> N4J[("Neo4j<br/>graph, rebuildable")]
  API --> FB["Firebase<br/>Auth + FCM"]
  API --> RS[["Redis Streams<br/>txn.events, alerts.events"]]
  RS --> WK["Scoring worker (NEW)<br/>rolling features in Redis<br/>rules + ML + graph → alert"]
  RS --> GW["Graph writer (NEW)<br/>consumer → Neo4j"]
  WK --> ML["ML service<br/>/score /explain, batch"]
  WK --> PG
  GW --> N4J
  WK -. "alert events → Socket.IO rooms + FCM" .-> API
```

*Figure 2. 2.0 architecture. Components marked NEW are added in 2.0. PostgreSQL stays the source of truth; Neo4j can always be rebuilt from it.*

### 6.1 Why Redis Streams

Redis Streams give consumer groups, acknowledgements and replay of unacknowledged messages, so a crashed worker doesn't lose payments. It is one extra container. A lighter fallback is a PostgreSQL `outbox` table plus `LISTEN/NOTIFY`. That fallback needs no new service, but it is harder to scale. Pick one and record the choice in the README; this plan assumes Redis.

### 6.2 Scoring worker: what happens for one payment

1. Read the event and skip it if `txn_id` is already in `transaction_scores` (idempotent).
2. Update the rolling state in Redis for the sender and the receiver: distinct payers and payees (sets with time-based expiry), counts and sums in 1 h / 24 h / 7 d, last credit time, and the minutes between credit and debit (for "quick cash-out").
3. Build the same 19 features the model was trained on, using the shared feature definitions, plus the new velocity and device features once the model is retrained with them.
4. Call `POST /score` on the ML service with a 300 ms timeout. On a timeout or error, use the rule score only and set `score_source = 'rules_only'`.
5. Blend the scores using the active `scoring_config`, pick the tier and save `transaction_scores` (score, tier, reasons, model and config version, latency in ms).
6. If the tier is High or Medium: upsert the alert for that account (one open alert per account per 24 h), recompute its priority, and publish `alert.created` or `alert.updated`.
7. The API relays the event to the Socket.IO room `org:{id}:investigators`; High alerts also go to FCM.

### 6.3 Latency budget (demo target, single laptop)

| Step | Budget |
|---|---|
| Ingest write + stream publish | ≤ 100 ms |
| Worker pick-up | ≤ 200 ms |
| Feature update (Redis) | ≤ 50 ms |
| ML `/score` (one account, tree model) | ≤ 300 ms (timeout) |
| Save + alert upsert + push to client | ≤ 250 ms |
| **Total, payment to alert on screen, p95** | **< 2 s**, measured and reported, not assumed |

## 7. Data model changes

### 7.1 PostgreSQL: new migrations (007 onward)

| Table | Key columns | Status |
|---|---|---|
| `organizations` | id, name, type (bank, agency), created_at | `ADD` |
| `users` | + org_id, role, active, invited_by (the role is mirrored in Firebase custom claims) | `CHANGE` |
| `accounts` | account_id, org_id (holding bank), upi_id, opened_at, kyc_type, device_id (synthetic). Today accounts exist only implicitly in payments | `ADD` |
| `transactions` | + txn_id unique (idempotency), event_time, ingested_at, channel | `CHANGE` |
| `transaction_scores` | txn_id, account_id, rule_score, ml_prob, blended, tier, reasons jsonb, model_version, config_version, score_source, latency_ms | `ADD` |
| `alerts` (rebuilt) | id, org_id, account_id, tier, priority, status (open, assigned, snoozed, dismissed, escalated), assignee, first_seen, last_seen, hit_count, sla_due_at, dismiss_reason | `CHANGE` |
| `incidents` (cases) | + org_id, status, priority, owner, supervisor, sla_due_at, disposition, closed_at, closed_by | `CHANGE` |
| `case_events` | case_id, actor, type (status change, comment, link, action), payload, at. Append-only | `ADD` |
| `case_links` | case_id, kind (alert, account, complaint, evidence), ref_id | `ADD` |
| `complaints` | id, org_id, victim_account, txn_id, amount, reported_at, channel (1930, NCRP, branch, app), ncrp_ack_no, status; plus the verification fields in §15.8 | `ADD` |
| `action_requests` | id, case_id, account_id, bank_org_id, type (hold, debit_freeze, monitor), amount, legal_basis, maker, checker, bank_decision, bank_actor, status, timestamps. A constraint enforces `checker ≠ maker` | `ADD` |
| `evidence` | + case_id NOT NULL, registered_by, verified_by, verified_at, status | `CHANGE` |
| `labels` | account_id, label (mule, victim, legit), source (case, dismiss), case_id, labelled_at | `ADD` |
| `model_versions` | version, algorithm, trained_at, data_window, metrics jsonb, artifact path, is_active | `ADD` |
| `scoring_config` | version, weights, tier thresholds, dedupe window, set_by, set_at | `ADD` |
| `audit_logs` | + prev_hash, hash (SHA-256 of row + prev_hash) to make it tamper-evident; UPDATE and DELETE revoked from the app role | `CHANGE` |
| `account_risk` (view) | + unique index on account_id for `REFRESH … CONCURRENTLY` | `CHANGE` |
| `ml_results`, `investigations`, `reports` | Unused | `REMOVE` |

The customer module adds its own tables (customers, bank links, drafts, evidence, notifications, restrictions, support, consent, privacy) in §17.5. They extend `complaints`, `appeals` and `report_limits` rather than duplicating them.

### 7.2 Neo4j

- Nodes: `(:Account {id, upi_id, org_id})`. Move `is_mule` and `role` out of the live graph: they are generator ground truth and must never be shown as if the system knew them. Keep them only in the training export.
- Relationships: one type, `[:PAID {txn_id, amount, ts}]`, replacing `TRANSFERRED_TO` and `SENT`.
- New: `(:Device {id})` and `[:USES]` for shared-device ring signals (synthetic).
- Indexes: unique on `Account.id`, index on `PAID.ts` for time-bounded traversals.
- A `rebuild-graph` script recreates Neo4j from PostgreSQL, which makes the graph disposable.

> **Important correctness point.** The generator stores `is_mule` and `role` on Neo4j nodes. If any screen or count (such as "accounts flagged as mules") reads those fields, it is showing the answer key, not the model's work. Check `dashboard.ts` and make every "flagged" count come from `account_risk` or the alerts table.

## 8. API changes

| Endpoint | Purpose | Who |
|---|---|---|
| `POST /api/ingest/transactions` | Idempotent payment intake → DB + stream | Service account |
| `GET /api/alerts?status=&tier=&mine=` | Alert queue | Investigator+ |
| `POST /api/alerts/:id/{assign,snooze,dismiss,escalate}` | Triage actions (dismiss needs a reason) | Investigator+ |
| `PATCH /api/incidents/:id` | Status, owner, priority, disposition (validated state machine) | Investigator / Supervisor |
| `GET /api/incidents/:id/events`, `POST /api/incidents/:id/events` | Case timeline and comments | Investigator+ |
| `POST /api/incidents/:id/links` | Link an alert, account, complaint or evidence | Investigator+ |
| `GET /api/complaints`, `POST /api/complaints` | Victim complaints (bank-app reporting and appeals: §15.8) | Investigator+, bank app |
| `GET /api/complaints/:id/trace?hops=4` | Follow-the-money trace, time-ordered | Investigator+ |
| `POST /api/actions`, `POST /api/actions/:id/approve`, `/bank-decision` | Maker → checker → bank desk | Role-specific |
| `GET /api/rings`, `GET /api/rings/:id` | Detected rings and their members | Investigator+ |
| `GET /api/model/metrics`, `POST /api/model/promote` | Real model metrics; Admin promotion | All read / Admin |
| `GET /api/analysis/:id` (kept) | Now returns SHAP contributions and the model version | Investigator+ |
| `POST /api/reports/case/:id` | Generate a PDF, store its hash as evidence, return a download link | Investigator+ |
| `GET /api/partner/payee-check?upi=` | Coarse band for the payer warning | Bank app key only |
| `POST /api/admin/users/:uid/role` | Set role and org (custom claims) | Admin |
| `GET /metrics` | Prometheus metrics (internal network only) | Ops |

The customer API (`/api/customer/*`) is listed in §17.6. It is separate from the staff routes above and uses its own guard.

### Socket.IO events (2.0)

| Event | Room | Payload |
|---|---|---|
| `alert_created`, `alert_updated` | `org:{id}:investigators` | alert_id, tier, priority, masked account |
| `case_created`, `case_updated` | `org:{id}`, plus `user:{uid}` for the assignee | case_id, status |
| `action_pending` | `org:{bank}:bank_desk`, supervisors | action_id |
| `new_transaction` (kept, scoped) | `org:{id}:dashboard` | amount, time, tier, masked IDs |
| `system_health` | `admins` | ML down, stream lag over the limit |
| `customer_notification`, `complaint_updated` | `customer:{id}` | generic title and reference, no case detail. A customer can join only their own room (§17.6) |

### Case state machine

`new → triage → investigating → escalated → action_pending → action_taken → closed`, with `investigating → closed` also allowed. Closing requires a disposition. Reopening (`closed → investigating`) is Supervisor-only and is logged as a case event.

## 9. Machine learning plan

> **Where it stands (from the overview):** one run on 10 Dec 2026 compared Logistic Regression, Random Forest and Gradient Boosting on synthetic data. The Random Forest is live: precision 0.937, recall 0.840, F1 0.886, PR-AUC 0.897, ROC-AUC 0.964, cut-off 0.501. XGBoost, Isolation Forest, GraphSAGE and fusion were **not built**, and no Kaggle / RBIH data was used. Section 16 now names the datasets to use.

Datasets and the full training pipeline are in **Section 16**.

### 9.1 Fix first

1. **One feature definition.** Move the 19 features into one module that takes `(payments, as_of_time, window)`. Training, the 5-min batch and the stream worker all use it. Add a parity test: the stream features for an account must equal the batch features within a tolerance.
2. **Time-based evaluation.** Train on earlier time, test on later time (inside each synthetic world), in addition to the current split. Report both. The time-based number is the one to quote.
3. **`/score` and `/explain` endpoints** in `ml/main.py`: they take a feature vector and return the probability, the model version and the top-5 SHAP values. Keep `/analyze-account` for the existing screens.
4. **Threshold by tier,** chosen on the validation set: High = precision ≥ 0.90, Medium = recall-oriented. Record the thresholds in `model_versions`.

### 9.2 Models to add

| Model | Role | Keep it if… | Prio |
|---|---|---|---|
| XGBoost (or LightGBM) | Candidate replacement for the RF | PR-AUC on the time split beats the RF by ≥ 0.01 and latency stays ≤ 50 ms per account | `P2` |
| Isolation Forest | Unsupervised anomaly score for new accounts with no labels | It raises recall on accounts younger than 7 days without dropping precision below target | `P2` |
| Graph features (no deep learning) | Share of flagged payers and payees, ring size, shared-device count, PageRank in the 7-day graph | The feature-importance and ablation tests show a gain | `P2` |
| GraphSAGE (PyTorch Geometric) | Research stretch goal; its embeddings become extra features for the tree model | It beats the graph-feature baseline on the same split. Otherwise report it as a negative result. That is still a valid finding for the paper | `P3` |

### 9.3 Feedback loop and drift

- Labels come from case dispositions and alert dismissals (`labels` table). Synthetic labels and investigator labels are kept apart and reported separately.
- Weekly job: PSI (population stability index) on the top 10 features, live vs training; PSI > 0.2 raises a `system_health` warning.
- Monthly (or on demand in the demo): retrain → evaluate → register → Admin promotes. Roll back in one click.

### 9.4 Synthetic data upgrades (generator)

- Add `opened_at`, `kyc_type`, `device_id` and `ip_block` per account. Mule rings share devices more often than normal users.
- Add evasion scenarios: structuring just below ₹40k and ₹80k, slow mules (hold 2–6 h), "layering" chains of 3–4 hops.
- Add complaints: for some victim payments, generate a complaint a few minutes to hours later, with a fake NCRP-style reference clearly marked as synthetic.
- Remove the hard-coded password (§5.2).

> **What to say about the data.** All results are on synthetic, self-labelled data, so they show that the pipeline works, not how it would perform on real banking data. Say this in the README, on the Analytics page and in the paper.

## 10. Web and Android screen plan

### 10.1 Web

| Screen | Action | 2.0 behaviour |
|---|---|---|
| Landing, Login, Verify email | `KEEP` | Add a "waiting for an Admin to assign your role" state |
| Overview `/dashboard` | `CHANGE` | Live alert counter by tier, SLA breaches, payment-to-alert latency tile, real ring count; payment labels from scores |
| **Alert queue** `/alerts` | `ADD` | Sorted by priority, assign to me, snooze, dismiss with reason, open a case; live updates |
| Cases `/cases` + case page | `CHANGE` | Status board, owner, SLA countdown, timeline of events, links, disposition dialog |
| **Complaints** + trace | `ADD` | Complaint form; trace view showing the hops, times and remaining amount |
| **Actions** | `ADD` | "Needs my approval" (supervisor) and "Bank desk" (bank analyst) inboxes |
| Investigation, Networks, Timeline | `KEEP` + `FIX` | Real "First seen"; 2-hop network option; device links |
| AI explanation | `CHANGE` | Real model and version, SHAP bars, rule reasons, "ML unavailable" state |
| Evidence | `CHANGE` | Pick a case → hash → register or verify; custody history; three clear results |
| Reports | `CHANGE` | Real score; server PDF with a hash |
| Analytics | `CHANGE` | Real metrics from the model registry; labels over time; drift status |
| Dataset | `CHANGE` | Start/stop plus scenario buttons ("inject task-scam ring") |
| Settings | `CHANGE` | No-op toggles removed; server-side notification preferences |
| **Admin** | `ADD` | Users and roles, scoring config, model promotion, health |
| **Bank app demo** (separate small page) | `ADD` | A mock "Pay to UPI ID" screen that shows the payee warning, plus "Report fraud" (pick from own payments) and "Appeal a restriction" (§15.1, §15.7); labelled as a simulation *Superseded by the Customer Portal (§17): its Pay, Report fraud and Appeal screens replace this demo page.* |

### 10.2 Android

| Screen | Action | 2.0 behaviour |
|---|---|---|
| Bottom tabs: Home, Check UPI, Mule rings, Alerts | `CHANGE` | Alerts tab becomes "My queue" (assigned alerts and cases); Mule rings shows real rings |
| Home | `CHANGE` | Queue count, SLA breaches, cases assigned to me |
| Alert detail | `ADD` | Reasons, mini network, assign, dismiss with reason, open a case |
| Case details | `CHANGE` | Status change, comment, request an action, approve (supervisor) |
| Evidence check | `KEEP` | Add "register to this case" |
| Notifications | `CHANGE` | FCM for High alerts and assignments; tapping opens the alert after the app lock |
| Lock screen, auto sign-out, FLAG_SECURE | `KEEP` | No change |

## 11. Security, privacy and legal guard-rails

### 11.1 Access and data protection

- **Least privilege:** the role and org come from verified custom claims; every SQL query is filtered by `org_id`; add tests that try to read another organisation's data and must get 403 or 404.
- **Masking:** UPI IDs show as `ab****@bank` in lists and push payloads; the full value appears only on the detail page and that view is audited.
- **Tamper-evident audit:** hash-chained `audit_logs`; a verification script reports the first broken link; the database role used by the app cannot UPDATE or DELETE audit rows.
- **Secrets:** no secret in the repo (gitleaks already runs in CI); Firebase client keys restricted; service-account and bank-app keys rotated and stored in `.env` or CI secrets.
- **Ingest and partner endpoints** use their own credentials and rate limits, separate from investigators.
- **Retention:** a configurable retention period for payments and closed cases, with a purge job that writes an audit entry. Evidence hashes and the audit log are kept longer.

### 11.2 Legal and policy context (India)

- **DPDP Act 2023.** The rules were notified in November 2025, with most obligations phased in by May 2027. Design for purpose limitation, data minimisation, retention limits and breach logging now. Using synthetic data in this project avoids handling real personal data.
- **Fraud response.** Real hold requests reach banks through I4C's CFCFRMS after a 1930 call or an NCRP complaint. MuleGraph records the reference and helps the bank prioritise. It doesn't send official requests.
- **Context, not competition.** RBI's innovation hub already offers banks MuleHunter.AI. Position MuleGraph as an investigator workbench and research prototype, not as a replacement for regulated systems.
- **No automatic adverse action.** No freeze or block on a score alone; maker-checker with a legal basis; every decision audited and explainable.
- **Public warnings** show a coarse band only and say "reported in fraud complaints", never "this person is a mule", to limit the harm of false positives.

> I'm not a lawyer. The legal points above are design guard-rails for a student project, not legal advice; a real deployment would need review by the bank's legal and compliance team.

### 11.3 Security test additions

| Test | Expected |
|---|---|
| A verified user with no role calls any data route | 403 |
| An investigator of org A reads org B's alert, case or account | 403 or 404 |
| A maker approves their own action request | 409 (blocked by the constraint) |
| A Socket.IO client joins another org's room | Refused |
| An audit row is edited directly in the database | The chain check reports it |
| The payee-check endpoint is called without the bank key, or over its rate limit | 401 / 429, and no score is ever in the response |
| The same `txn_id` is ingested twice | One payment, one score |
| A customer token calls any staff route, or a staff token calls `/api/customer/*` | 403 |
| A customer reads another customer's link, complaint, evidence or appeal | 404 (same body as a missing resource) |
| A customer socket joins an institutional room or another customer's room | Refused |

The full customer security, reliability and end-to-end tests are in §17.14.

## 12. Phased roadmap with acceptance criteria

Ten weeks for a small team for Phases 0 to 5; the customer module (§17.13) is a further 8 to 10 weeks. If your deadline is shorter, do Phases 0–2 fully and present Phases 3–5 as the roadmap. That gives an honest, working, real-time core.

| Phase | Work | Done when (acceptance criteria) |
|---|---|---|
| **0. Honesty and safety** Week 1 `P0` | Remove the no-op toggles, the mock endpoints and the fake numbers; real Account first-seen and Reports score; Analytics from real metrics; README rewrite; fix the hard-coded password; restrict Firebase keys; evidence error state; triage the 31 High findings; check that no screen reads `is_mule` | Search the repo: no hard-coded scores or model claims remain; every page's data can be traced to the API; security gate re-run with the Criticals resolved or accepted with justification |
| **1. Roles and scoping** Week 2 `P0` | Organizations, custom claims, `requireRole`, org filters, Admin user page, Socket.IO rooms, masking | All the new security tests in §11.3 pass; existing tests still pass |
| **2. Real-time scoring** Weeks 3–4 `P1` | docker-compose with Redis; ingest endpoint; worker; graph-writer consumer; `transaction_scores`; ML `/score`; shared features; simulator scenario mode; unify the Neo4j relationship type; the batch becomes reconciliation | k6 at 20 payments/s for 5 min: p95 payment-to-alert < 2 s, 0 lost events; stopping the ML service gives "rules only" scores without errors; stopping Neo4j doesn't stop scoring |
| **3. Alerts, cases, complaints, actions** Weeks 5–6 `P1` | Alerts table and queue; case state machine and events; complaints with payer verification and trust levels (§15.1–15.2), duplicates and rate limits; the trace; action requests with maker-checker; evidence custody; web and Android screens | A demo scenario runs end to end: ring injected → alert → case → trace → action approved by a second user → bank desk records the hold → case closed as a confirmed mule → label stored. A complaint about a payment that isn't the reporter's own stays L0 and raises nothing |
| **4. ML upgrade** Weeks 7–8 `P2` | Datasets from §16 (generator upgrade, RBIH / IBM / SAML-D conversion scripts); time-based split; SHAP; XGBoost and Isolation Forest comparison; graph features; model registry; drift job; generator upgrades | A comparison table on the time split is committed; the live model's SHAP shows in the app; promotion and rollback work; the stream/batch feature parity test passes |
| **5. Delivery and polish** Weeks 9–10 `P2` | Server PDF reports; FCM; payer-warning demo page; appeal flow, account tags and the unusual-access report (§15.5–15.7); Prometheus metrics and Grafana; re-run every suite; update the overview and README; demo rehearsal | All CI workflows green; new reports in `test-results/` and `qa-results/`; FCM alert arrives with the app in the background; the PDF hash verifies on the evidence page |
| **C1 to C7. Customer module** `P1` / `P2` | Customer role and portal, `bank-sim/`, account linking, complaints, evidence, recipient check, notifications, appeals, privacy. C1 and C2 can run in parallel with Phase 3; C3 onward need Phase 3 | See the table in §17.13 |
| **Stretch** `P3` | GraphSAGE; shared hashed indicator list across organisations | Reported with honest results, positive or negative |

### Dependencies

Phase 1 comes before 3 (cases and actions need roles). Phase 2 comes before 3 (alerts come from the worker). Phase 4 needs the labels from Phase 3 only for the feedback-loop part; the time split and SHAP can start in Week 5 in parallel.

## 13. Testing, QA and reports

| Suite | What to add |
|---|---|
| API (vitest + supertest) | RBAC matrix; org isolation; case state machine (every allowed and refused transition); maker-checker; idempotent ingest; complaint trace on a small fixture graph; alert dedupe |
| Worker | Feature updates; fallback when ML times out; alert upsert; replay of unacknowledged messages after a crash |
| ML (pytest) | Stream/batch feature parity; `/score` and `/explain` contracts; threshold selection; PSI calculation; the time-split evaluation script runs |
| Web (vitest + Testing Library) | Alert queue, case dialog, evidence's three results, no rendering of hard-coded scores |
| Android (flutter test) | Queue screen, case actions, FCM tap routing behind the lock screen |
| E2E (Selenium / Appium) | The full demo scenario from Phase 3 with two users (maker and checker); add the new `data-testid` values to the registry |
| Performance (k6) | Ingest at 20 and 50 payments/s; record the p95 payment-to-alert latency from `transaction_scores.latency_ms` plus the client receipt time |
| Security | The §11.3 cases; semgrep, trivy and gitleaks as today |
| Customer module | The §17.14 suites: customer functional, security (IDOR, escalation, OTP, uploads, sockets), reliability and the full end-to-end scenario |
| Misuse and complaints | The §15.9 cases: L0/L1/L2 levels, duplicates, report clusters, hold refusal, rate limits, appeals, merchant tags |

After each phase, run `python scripts/run_all_tests.py` and the report builder, and commit the outputs, so the saved reports always match the code. Also fix the Android E2E environment (the emulator start-up failures in `appium-*` runs) and download the GitHub Actions artifacts into `qa-results/` so they can be verified.

## 14. Demo script, what not to claim, and open questions

### 14.1 Ten-minute demo

1. Sign in as **Investigator A** (web) and **Supervisor B** (Android). Show that a new sign-up without a role sees nothing.
2. Start the simulator in normal mode; show the latency tile (payment → alert).
3. Click "Inject task-scam ring". Within seconds a High alert appears on the web and a push arrives on the phone.
4. Open the alert: show the SHAP reasons, the rule reasons and the 2-hop network with the ring highlighted.
5. Open a case; link the ring members; add a victim complaint and run "follow the money", which shows where money is still sitting.
6. Request a hold on hop 2 (maker A). Approve it on the phone (checker B). The bank desk records it.
7. Register an evidence file; generate the PDF report; verify its hash.
8. Close the case as a confirmed mule; show the label count rising on Analytics; show the audit chain check passing.
9. Stop the ML service: scoring continues as "rules only", with a health warning. Restart it.
10. Open the bank-app page and try to pay the mule's UPI ID: a "high-risk" warning appears with 1930 guidance. Then try to report a transaction that isn't yours: it is saved only as an unverified tip.

### 14.2 What not to claim

- Don't claim GraphSAGE, fusion or real-bank accuracy unless they are built and measured.
- Don't claim integration with NPCI, CFCFRMS, FIU-IND or any real bank. These are *simulated* adapters.
- Don't present metrics on synthetic data as real-world performance.
- Don't call the payer warning a mule label on a person.
- Don't claim any partnership with SBI, ICICI, PhonePe, NPCI or any government body. `bank-sim/` and its banks are fictional.
- Don't call a MuleGraph complaint an official cybercrime complaint, and never promise that money will be recovered.
- Don't present `NO_KNOWN_RISK` as proof that a recipient is safe, and don't treat a complaint count as proof of fraud.

### 14.3 Open questions for you

- What is the submission or demo date? It decides whether Phases 4–5 are built or presented as the roadmap.
- How many people are on the build team, and who owns which part (API, worker, ML, web, Android)?
- Will the 2.0 PDF from ChatGPT add requirements not covered here? Re-upload it and I'll cross-check it.
- Redis Streams or a PostgreSQL outbox (§6.1)?
- The customer module questions are in §17.15.

## 15. Practical challenges in the field: misuse, mistakes and false flags

Section 4 covers the technical side of real time: speed, outages, drift. This section covers the **human side**: people who report for fun or for revenge, honest users who make mistakes, fraudsters who game the system, innocent people who look like mules, and staff who misuse access. The core idea comes from the project team: **a complaint must name a real transaction**. It is strengthened here so that it can't be bypassed, and so that it never turns a real victim away.

> **Three rules that run through this whole section.**
> 1. A complaint is a *signal*, not proof. A valid transaction makes a complaint genuine-looking, not true.
> 2. Nothing that affects someone's money happens on one input alone: not one complaint, not one model score.
> 3. Every wrong decision must be reversible: an appeal path, a release path, and labels that can be corrected.

### 15.1 Complaint verification: the transaction-ID rule, made robust

**The original idea:** the user enters a transaction ID when reporting; if it exists in the bank's records the report is accepted, otherwise it is rejected. This blocks random fake complaints, so it stays. On its own it has six gaps, and 2.0 closes each one:

| Gap in "ID must exist" | 2.0 rule |
|---|---|
| Anyone who has seen the ID (a screenshot, a receipt, a forwarded message) can report someone else's payment | The reporter must be the **payer**: the payment must have left the signed-in user's own account |
| Typing a 12-digit UPI reference in a panic causes mistakes | No typing. The bank app shows the user's **own outgoing payments from the last 90 days** (configurable), and the user taps the scam payment(s) |
| Scams often take several payments | Several payments can be selected in one complaint |
| Some payments are outside the system (card, net banking, cash deposit, another bank) | Accepted as an **unverified report** (see 15.2), never rejected; the user is shown 1930 / cybercrime.gov.in guidance |
| A form that says "this ID doesn't exist" lets people test which IDs are real | Only a signed-in payer can check, and only against their own history; no public lookup |
| A valid ID is still not proof: you really paid your rival ₹500 last month | A verified complaint raises *priority*; it never creates a hold request on its own (15.2) |

#### Reporting flow (bank app, simulated)

1. The user signs in to the bank app (simulated in this project) and taps **Report fraud**.
2. The app lists their outgoing payments from the last 90 days with the payee name, UPI ID, amount and time.
3. The user selects the scam payment(s), picks a scam type (task scam, investment, fake customer care, loan app, other) and writes a short description. They may add an NCRP acknowledgement number.
4. The server checks that each selected payment belongs to this user, isn't already in another open complaint, and lies inside the reporting window.
5. The complaint is saved with a trust level (15.2). The user gets a reference number and the message: *"Also call 1930 or file at cybercrime.gov.in. That is how a hold is requested officially. We will never ask for your OTP or PIN."*

### 15.2 Trust levels for complaints

| Level | Conditions | What it can trigger |
|---|---|---|
| **L0 Unverified report** | No matching payment, payment outside the system, or reported by someone who isn't the payer | Saved as a tip; visible to investigators; adds a small weight to the payee's risk; **never** raises an alert on its own |
| **L1 Verified complaint** | Payment exists, the reporter is the payer, inside the reporting window, not a duplicate | Raises or updates an alert on the payee; can be linked to a case; counts as one independent victim |
| **L2 Corroborated** | L1 plus at least one of: the payee's model tier is High or Medium; two or more *independent* L1 complaints against the same payee; the reported money was moved on within 60 minutes | Allows an investigator to *request* a hold. The request still needs a supervisor's approval and a recorded legal basis (maker-checker, §3 step 6) |

**"Independent" complaints** are those whose reporters share no device or IP block, have not paid each other, and were not filed from the same network within a few minutes of each other. This stops a group of friends from turning one false story into "ten victims".

A hold that comes from an official notice (a CFCFRMS / police request with its reference number) is recorded with that notice as its legal basis and does not depend on the complaint level. Holds that MuleGraph itself proposes need L2.

An investigator can raise or lower a complaint's level by hand, but must write a reason. The change is audited.

### 15.3 Challenges from people who report

| Challenge | Example | Solution in MuleGraph 2.0 | Prio |
|---|---|---|---|
| **Prank or "for fun" reports** | A random UPI ID reported to see what happens | Only payments from the reporter's own history can be verified; anything else stays L0 and triggers nothing | `P1` |
| **Revenge or rivalry reports** | A real payment to a rival is reported as a scam | L1 alone never leads to a hold; corroboration (L2) is needed; investigators see the reporter's history with the payee (regular payments over months suggest a dispute, not a scam) | `P1` |
| **Coordinated group reports** | Ten friends report one person | The independence check groups related reporters into one; a "report cluster" flag is shown to the investigator | `P2` |
| **Honest mistakes** | Wrong payment selected, wrong scam type | The confirmation screen shows the payee name and amount; the user can edit or withdraw the complaint within 24 h (logged) | `P1` |
| **Commercial disputes called fraud** | A product never delivered, a bad deal, a regretted bet | Scam-type question includes "purchase or service dispute"; case result "commercial dispute, not mule activity"; these never become mule labels | `P1` |
| **Duplicates across channels** | The same loss reported via 1930, the app and a branch | Deduplicate on transaction ID and NCRP acknowledgement number; later reports link to the first one | `P1` |
| **Late reports** | The victim reports a week later, money long gone | Accepted inside the window; marked "late"; useful for tracing and labels even when no hold is possible | `P2` |
| **Reporting for someone else** | A son reports for his elderly father | Proxy reports are allowed as L0 with the relationship stated; they become L1 once the payer confirms in their own app, or a branch confirms it | `P2` |
| **Edited screenshots as evidence** | A forged "payment successful" image | SHA-256 proves a file is unchanged *since it was registered*, not that it was genuine. The UI says so; the bank's own payment record is the primary evidence | `P1` |
| **Bots and spam** | Scripted mass submissions | Signed-in users only; rate limit per user and device (for example 3 complaints a day); a short warning that false information can have legal consequences | `P1` |
| **Recovery scams** | After reporting, the victim gets a call from a fake "cyber cell officer" offering a refund for a fee | The confirmation screen and every message say MuleGraph and the bank never call asking for OTP, PIN or fees | `P2` |
| **Low literacy or language barriers** | A user who can't follow an English form | Short form, mostly taps; Tamil, Telugu and Hindi labels as a P3 extra; branch staff can file on the user's behalf (marked as assisted) | `P3` |
| **Third-party data in uploads** | A screenshot that shows other people's chats or numbers | Only needed fields are collected; uploads are visible only to the case team and are deleted after the retention period | `P2` |

### 15.4 Challenges from fraudsters and mules

| Challenge | Example | Solution in MuleGraph 2.0 | Prio |
|---|---|---|---|
| **Testing whether they are flagged** | A mule uses the payee warning to check his own UPI IDs | The check works only inside a real payment flow, is rate-limited per user, returns only none / caution / high-risk, and is refreshed with a delay rather than the instant an account is flagged | `P2` |
| **Counter-complaints** | A mule files a complaint against the victim to look like a victim himself | Complaints against an account that is itself High-risk or under a case are flagged for review; the trace shows who paid whom first | `P2` |
| **Poisoning the model** | Fake complaints teach the model to flag innocent people | Only **closed cases with a confirmed result** become labels; raw complaints never do | `P1` |
| **Account rotation** | New mule accounts every few days | Cold-start rules and Isolation Forest; shared-device links; confirmed-mule devices raise the risk of new accounts using them | `P2` |
| **Staying under the radar** | Amounts just below the thresholds; holding money for hours | Velocity features, structuring scenarios in the training data, "slow mule" features (§9.4) | `P1` |
| **Unwitting mules** | A student "rents" his account for ₹2,000 a month, not knowing it's a crime | Case result "unwitting mule"; the report recommends contact and awareness by the bank, not only a freeze; still a positive training label | `P2` |
| **Burst then go quiet** | A ring is active for one day, then stops | Alerts and rings stay open until reviewed, even if activity stops; dormant-then-active accounts get a rule signal | `P2` |

### 15.5 Challenges for innocent people who look like mules

| Challenge | Example | Solution in MuleGraph 2.0 | Prio |
|---|---|---|---|
| **Small merchants** | A tea shop or college canteen receives many small payments from many people, the same "many senders" pattern as a mule | An account tag "merchant" (from UPI merchant type or set by a bank analyst) lowers fan-in weight; mule features focus on *quick pass-through*, which normal shops don't do | `P1` |
| **Group collections** | A class representative collects fest money from 80 students, then pays the vendor | Investigators can mark an alert "legitimate collection" with a reason, which whitelists the account for a set period (for example 30 days) and becomes a "legit" label | `P2` |
| **Long holds harm livelihoods** | A wrongly held account can't pay rent or salaries | Hold requests name an *amount*, not the whole account; every hold has a review date; an overdue review alerts the supervisor | `P1` |
| **No way to object** | The account holder doesn't know why they were flagged or held | **Appeal flow** (15.7) | `P2` |
| **Victims mistaken for mules** | A victim's account forwards money because the scammer told them to | Case result "victim account"; the trace shows money flowing *out* of the victim under instructions; label "victim", not "mule" | `P2` |

### 15.6 Challenges inside the bank or the investigating team

| Challenge | Example | Solution in MuleGraph 2.0 | Prio |
|---|---|---|---|
| **Curiosity snooping** | An investigator looks up a neighbour's account | UPI IDs masked by default; every full view logged; a weekly "unusual access" report for supervisors (views of accounts with no alert or case) | `P1` |
| **Tipping off a mule** | An insider warns a mule before a hold | Maker-checker; access logs on the case; actions on an account shortly after an unrelated staff view are flagged for review | `P2` |
| **Inconsistent decisions** | Two investigators close similar cases differently | Written definitions for each case result shown in the close dialog; supervisors review a sample of closed cases each week | `P2` |
| **Shift changes and absence** | An assigned High alert sits while the owner is off duty | SLA timers; automatic return to the queue when the SLA is about to be missed; supervisor reassign | `P1` |
| **Alert overload** | Hundreds of alerts after a big scam wave | One alert per account; priority sorting; rings grouped into one work item; a supervisor view of the queue size per person | `P1` |
| **A hold placed by mistake** | Wrong account or amount | Release request with the same maker-checker; the release is recorded on the case and in the audit log | `P1` |
| **Lost or stolen investigator phone** | The device is lost while signed in | App lock and FLAG_SECURE (already built); Admin can revoke the user's sessions (Firebase token revocation) and disable the account | `P1` |

### 15.7 Appeal flow for wrongly flagged account holders

1. The account holder opens **"Appeal a restriction"** in the bank app (simulated). They see only that a restriction exists on an amount and the reference number. Model scores and reasons are not shown.
2. They state why they think it is wrong (for example "I run a shop", "college fest collection") and can attach supporting files (hashed on the device, as for evidence).
3. The appeal goes to the bank desk of that bank, which forwards it to the case owner with a deadline (for example 7 days, configurable).
4. The investigator reviews it. Outcomes: **upheld** (restriction stays, reason recorded) or **released** (release request through maker-checker, account tagged, "legit" label).
5. The account holder sees the outcome and a reference. Every step is in the case timeline and the audit log.

> Where a hold comes from an official CFCFRMS / police notice, the appeal in MuleGraph only records and forwards the objection. Releasing such a hold is the police's or a court's decision, not the bank's or the model's.

### 15.8 Data, API and screen additions for this section

| Item | Contents | Status |
|---|---|---|
| `complaints` (extends §7.1) | + reporter_uid, reporter_account, trust_level (L0, L1, L2), verification_result, scam_type, is_proxy, proxy_relationship, assisted_by, is_late, withdrawn_at, cluster_id | `CHANGE` |
| `complaint_transactions` | complaint_id, txn_id; a unique index on txn_id among open complaints stops duplicates | `ADD` |
| `appeals` | id, account_id, case_id, action_id, reason, files (hashes), status, deadline, decided_by, decision, decided_at | `ADD` |
| `account_tags` | account_id, tag (merchant, legit_collection, whitelisted), reason, set_by, expires_at | `ADD` |
| `report_limits` | uid, device_id, day, count (rate limiting and abuse review) | `ADD` |
| `GET /api/partner/me/payments?days=90` | The signed-in bank-app user's own outgoing payments | `ADD` |
| `POST /api/partner/complaints` | Selected txn_ids + scam type; the server checks payer, window and duplicates, and sets the trust level | `ADD` |
| `POST /api/partner/appeals`, `GET /api/appeals`, `POST /api/appeals/:id/decision` | Appeal flow | `ADD` |
| `POST /api/complaints/:id/trust` | Manual level change with a required reason (audited) | `ADD` |
| `POST /api/accounts/:id/tags` | Merchant / legit-collection tags with expiry | `ADD` |
| Bank app demo: **Report fraud**, **Appeal a restriction** | Pick from own payments; confirmation screen with 1930 guidance and the "we never ask for OTP" warning | `ADD` |
| Web: **Complaints** page | Trust badge (L0/L1/L2), corroboration panel (model tier, independent victims, cash-out speed), report-cluster flag | `CHANGE` |
| Web and Android: **Appeals** inbox, account tags, "unusual access" report | As described in 15.5 to 15.7 | `ADD` |

### 15.9 Tests for this section

| Test | Expected |
|---|---|
| A user reports a transaction that is not in their own outgoing payments | Saved as L0; no alert |
| A user reports their own real payment | Saved as L1; payee alert raised or updated |
| The same transaction is reported twice | The second is linked to the first, not counted again |
| Three L1 complaints from reporters sharing one device | One report cluster; counted as one victim; not L2 on that basis |
| An investigator requests a hold based on an L1 complaint only (no model signal, no second victim, no legal basis) | Refused, with the reason shown |
| A user submits a fourth complaint in a day | 429, logged in `report_limits` |
| A complaint closed as "commercial dispute" | No mule label created |
| An appeal passes its deadline without a decision | Supervisor alerted |
| A merchant-tagged account receives 200 small payments and keeps the money (no quick pass-through) | No High alert from fan-in alone |

## 16. Datasets and training pipeline

The model in this plan gives one score per **account**: how likely it is that the account is a mule. The score is built from features on the account's payments and its links to other accounts. Training data therefore needs account-level mule labels, or labels that can be turned into account-level ones. Four datasets are used, each for a different job.

### 16.1 The four datasets

| Dataset | Use in MuleGraph | Why | Cautions |
|---|---|---|---|
| **Own generator** (`data_generator/`, `ml/simulate.py`) | Live app model and the demo | Only source with the app's own format: UPI IDs, devices, complaints, ring scenarios. The live model must use features the app can compute | Synthetic and self-labelled: proves the pipeline works, not real-world accuracy. Upgrade it as in §9.4 |
| **RBIH dataset on Kaggle** (`kaggle.com/datasets/abhyudayrbih/rbih-nfpc-phase-2`) | Main realistic evaluation for the paper | Released by the Reserve Bank Innovation Hub: about five years (July 2020 – July 2025) of Indian retail banking, with account-level mule labels (a published study reports about 96,000 labelled accounts, roughly 2,700 confirmed mules). Tables for transactions, counterparties, accounts with opening dates, customers, addresses, branches and PIN codes | Very large (about 400 million transactions): use all mules plus a random sample of normal accounts and only their transactions. **Read the Kaggle page's terms before use**, since no licence was found in the paper. Compute features only from data before each account's cutoff date |
| **IBM AML dataset (AMLworld)** (`kaggle.com/datasets/ealtman2019/ibm-transactions-for-anti-money-laundering-aml`) | Graph features and GraphSAGE (stretch) | Agent-based synthetic data with a laundering tag on every transaction; multi-bank, so it tests cross-bank detection. HI-Small (about 5 million transactions, about 518,000 accounts) fits on a laptop | Labels are per transaction: define and document an account-label rule, for example "mule = received and forwarded laundering money" |
| **SAML-D** (Oztas et al., IEEE ICEBE 2023) | Recall per scam pattern | About 9.5 million transactions with 11 normal and 17 suspicious typologies (fan-in, fan-out, cycles and others), about 0.1% suspicious | Non-commercial research use only, which suits a college project |

### 16.2 Training pipeline

1. **Common format.** Convert every dataset to: sender, receiver, amount, timestamp, channel, and an account-level label. Never use label columns (such as the generator's `is_mule` or `role`) as features.
2. **Shared features.** Compute features with the shared `features.py` from §9.1: the 19 current features plus velocity and graph features, each calculated "as of" a cutoff time.
3. **Time-based split.** Train on earlier months, validate on the middle period, test on the latest period. Report this split as the headline result.
4. **Models.** Random Forest (current baseline), XGBoost, Isolation Forest (no labels needed, for new accounts), graph features, and GraphSAGE as a stretch goal on IBM AMLworld.
5. **Imbalance.** Mules are about 0.1–3% of accounts. Use class weights and tune thresholds on the validation set. Report PR-AUC and recall at the High-tier precision target (≥ 0.90), not accuracy.
6. **Cross-dataset check.** Train on one dataset and test on another (for example generator → RBIH) to show whether the model generalises. Report the result even if the numbers drop.
7. **Register.** Save each model in `model_versions` with the dataset, the data window and the metrics. The app serves the model whose features its live data can provide. Confirmed case results become new labels later (§9.3).

### 16.3 Which model is trained on what

| Model in the plan | Train on | Test on |
|---|---|---|
| Live app model (RF / XGBoost) | Own generator | Generator + RBIH (cross-check) |
| Realistic accuracy for the paper | RBIH | RBIH, later time period |
| Isolation Forest (new accounts) | RBIH + generator (no labels needed) | Mules younger than 7 days |
| Graph features / GraphSAGE | IBM HI-Small | IBM HI-Small, later time period |
| Per-pattern recall | SAML-D | SAML-D, later time period |

### 16.4 Practical notes

- Downloads need a Kaggle account and API key; set this up yourself and keep the key out of the repository.
- Store raw datasets outside the repo (for example `ml/data/external/`, listed in `.gitignore`); commit only the conversion scripts.
- Use DuckDB or Polars for the large files; pandas alone will be slow on the RBIH data.
- Add a dataset card to `ML_TRAINING_SUMMARY.md` for each dataset: source, version, licence or terms, sampling, label rule, split dates.

**Sources for this section:** RBIH dataset as described in arXiv:2610.21314 ("Money-Mule Detection as a Relational Learning Problem: A Study on the RBIH NFPC Dataset"); IBM AML data at github.com/IBM/AML-Data and Altman et al., arXiv:2306.16424; SAML-D, Oztas et al., IEEE ICEBE 2023 (eprints.bournemouth.ac.uk/40982).

## 17. Customer module and Customer Portal

*Added 17 December 2026 from the "Complete Customer Module" requirements. This section extends §2, §7, §8, §10, §11, §12, §13, §14 and §15 and is written to fit with them. Where it differs from an earlier section, §17.2 says which one wins.*

### 17.1 What the module is, and what it is not

Today the people who *use* MuleGraph are institutional staff. A person who was robbed is reached only "indirectly, through the bank's app (simulated)" (§2). The customer module gives that person their own signed-in space: a separate web application, `customer-portal/`, with its own registration, linked (simulated) bank accounts, transaction history, a fraud-complaint wizard, evidence upload, complaint tracking, a recipient check, notifications, restriction notices, appeals, support messages, and privacy controls.

Three rules hold for the whole module:

1. **Proactive detection stays the primary function.** The real-time pipeline (Phase 2) scores every payment whether or not any customer complains. Nothing in this module may become a dependency of detection. A complaint is a *secondary trigger* that lands in the same alert, case and action system as a detected account (§15.2).
2. **The portal never exposes investigation.** No score, threshold, feature, internal note, staff identity, other victim or other account's data reaches a customer, over the API or Socket.IO.
3. **Everything banking-related is simulated and says so.** No real money, no real bank credentials, no claim of partnership with SBI, ICICI, PhonePe, NPCI or any authority, and a MuleGraph complaint is never described as an official cybercrime complaint (1930 / cybercrime.gov.in remain the official route, as in §15.1).

### 17.2 Where this section changes an earlier one

| Topic | Earlier plan | Decision for the customer module |
|---|---|---|
| Who the victim is (§2) | "Payer / victim (new, indirect)", reached through a simulated bank app | Becomes the **Customer** role with a real sign-in and the separate `customer-portal/`. The old "bank app demo" page (§10.1) is replaced by the portal's *Pay* and *Report fraud* screens |
| Roles (§2, Phase 1) | Five institutional roles, plus `NO_ROLE` as the waiting state | Add a sixth, `customer`. `NO_ROLE` stays exactly as it is: an institutional sign-up waiting for an Admin. A customer is **not** `NO_ROLE` and never sees the staff waiting page |
| Complaint reporting (§15.1) | Report from the bank app, from the user's own outgoing payments, trust levels L0 to L2 | Kept in full. The portal is the front end for it. Trust levels stay; this section adds the *lifecycle* the customer sees (§17.8) on top |
| Payee warning (§8, `/api/partner/payee-check`) | A coarse band for the bank app, bank key only | Kept. The customer's recipient check calls the same logic **through the bank**, and returns four coarse values (§17.10) |
| Case state machine (§8) | `new → triage → investigating → … → closed` for staff | Unchanged. A complaint has its **own** 10-status lifecycle for the customer. A mapping (§17.8) ties the two together; customers can never change the staff states |
| Bank app | Simulated, unspecified | A small standalone service, `bank-sim/` (§17.7). It does not exist in the repository today, so it is built as part of this module |
| Evidence (§7.1 `evidence`) | Staff register evidence against a case | Customer evidence is a separate, encrypted store (`customer_evidence`, §17.9). Staff view it only after scanning, through short-lived links. It becomes case evidence only when a staff member accepts it |

### 17.3 Where the repository stands (checked on 17 December 2026)

| Need | State today | Work |
|---|---|---|
| Firebase email/password, Google sign-in, email verification, forgot password | Working for staff in web and Android | Reuse. Add a separate customer registration path and screens |
| Roles, org scoping, role re-check on every request | Working (Phase 1): `requireRole`, `ROLES`, claims mirrored from the database | Add `customer` without letting it pass any staff `requireRole` |
| Real-time payments, scoring, alerts, Socket.IO relay | Working (Phase 2). Payments arrive at `POST /api/ingest/transactions` | Bank-sim posts payments to this same ingest endpoint |
| Cases, alert queue, complaints, actions with maker-checker | **Not built yet** (Phase 3) | The customer complaint, restriction and appeal flows depend on Phase 3 |
| `bank-sim/` | **Does not exist** | Build (§17.7) |
| Customer tables, drafts, support messages, consent, privacy requests | **None** | Migrations 009 onward (§17.5) |
| Private evidence storage, encryption, malware scan | **None** (no MinIO, no scanner). Evidence hashing exists on the investigator side only | Build (§17.9) |
| CAPTCHA, mobile OTP, outbound email | **None** | Build or pick a provider (§17.15) |
| OpenAPI | **None** | Add for the customer API (§17.6) |
| Customer web app | **None** | `customer-portal/` (§17.4) |

### 17.4 Identity, roles and the separate portal

- **Customer registration is separate.** The portal calls Firebase to create the account, then calls `POST /api/auth/customer/register-complete`. The server creates the `customers` row and sets the `customer` role and claim. A client can never send a role; the server decides.
- **Staff routes refuse customers.** `ROLES` (the staff list) does not include `customer`, so every existing `requireRole` rejects them. `loadInvestigator` must also stop creating a `users` row (and so a `NO_ROLE` waiting page) for a token that belongs to a customer. A customer who opens the staff web app sees a plain "this is the staff application" message, not the waiting page.
- **Customer routes refuse staff.** `/api/customer/*` uses a `requireCustomer` guard that checks the database on every request: the customer exists, is active, and the email is verified (and the phone, where a route needs it).
- **Claims refresh.** After role assignment or deactivation the server mirrors the state to the Firebase claims and revokes refresh tokens; the portal fetches a fresh token (the same mechanism Phase 1 added for staff).
- **Mobile OTP.** Two different OTPs exist and must not be confused: (a) *phone verification of the person* (Firebase phone authentication, which needs a billing plan and test numbers for development) and (b) *the bank's ownership OTP* (bank-sim sends and checks it, §17.7). Email verification alone never proves account ownership.
- **Sessions.** "Sign out from all devices" revokes the user's Firebase refresh tokens and bumps a `session_epoch` on `customers`; the guard rejects tokens issued before it.
- **Deactivation** sets `customers.active = false`, revokes sessions, and keeps complaints, evidence and the audit trail (§17.11).
- **Separate origin.** The portal is its own Vite app and origin. CORS allows that origin only on `/api/customer/*`. It uses the same design tokens as `web/` so both apps look related.

### 17.5 Data model (migrations 009 onward)

Reuse first: `users` is untouched (staff only). `audit_logs`, `transactions`, `accounts`, `organizations`, and the Phase 3 `complaints`, `complaint_transactions`, `appeals`, `report_limits` and `action_requests` from §7.1 and §15.8 are **extended**, not duplicated.

| Table | Key columns and rules | Status |
|---|---|---|
| `customers` | id, firebase_uid UNIQUE, email, phone (verified), phone_verified_at, display_name, active, session_epoch, created_at | `ADD` |
| `customer_bank_links` | id, customer_id, bank_org_id, account_ref, upi_id, status (pending, active, expired, revoked), verified_at, expires_at, revoked_at, revoked_reason, phone_at_link. A **partial unique index** on (bank_org_id, account_ref) where status is pending or active, so one account has one active owner | `ADD` |
| `link_challenges` | id, link_id, otp_hash, attempts, expires_at, consumed_at. The code is never stored in clear and never returned by the API | `ADD` |
| `complaint_drafts` | id, customer_id, payload jsonb, step, expires_at, updated_at | `ADD` |
| `complaints` (extends §15.8) | + ref (unique, e.g. `MG-C-2026-7F3K9Q`), customer_id, link_id, bank_org_id, customer_status (10 values, §17.8), idempotency_key (unique per customer), declared_at, consent_id, is_manual, withdrawn_at, withdrawn_reason | `CHANGE` |
| `complaint_transactions` | + the bank-sim ledger reference and the verification result per payment | `CHANGE` |
| `complaint_status_history` | complaint_id, from_status, to_status, reason_code, customer_message, actor_kind (system, staff, customer), at. Append-only | `ADD` |
| `customer_evidence` | id, complaint_id or appeal_id, sha256_client, sha256_server, detected_mime, size, storage_key, wrapped_key, iv, scan_status (pending, clean, quarantined), uploaded_at, retention_until, legal_hold | `ADD` |
| `evidence_custody` | evidence_id, event (uploaded, scanned, viewed, downloaded, released, purged), actor, at | `ADD` |
| `notifications` | id, customer_id, kind, ref, body (generic text only), dedupe_key UNIQUE, read_at, delivered_at, email_status, attempts | `ADD` |
| `notification_preferences` | customer_id, kind, in_app, email | `ADD` |
| `recipient_checks` | id, customer_id, recipient_hash, result (4 values), checked_at. No score is stored here | `ADD` |
| `restrictions` | id, ref, bank_org_id, account_ref, link_id, amount, restricted_at, customer_text (approved wording), action_id (links to `action_requests`), released_at, release_type (full, partial) | `ADD` |
| `appeals` (extends §15.8) | + customer_id, restriction_id, ref, deadline, status; a **partial unique index** allows one active appeal per restriction | `CHANGE` |
| `customer_support_messages` | id, customer_id, complaint_id (nullable), direction (customer, bank), body, created_at, read_at. Separate from status updates and from private staff notes | `ADD` |
| `report_limits` (§15.8) | Also used for OTP, upload, recipient-check, payment and support limits | `CHANGE` |
| `consent_records` | customer_id, purpose, version, granted, at, ip_hash | `ADD` |
| `privacy_requests` | id, customer_id, kind (export, deletion), status, requested_at, completed_at, hold_reason | `ADD` |
| `payment_intents` | id, customer_id, link_id, recipient, amount, advisory (coarse), idempotency_key, expires_at, status | `ADD` |

All new tables carry created and updated timestamps, foreign keys, and an index on every `customer_id`. Updates that must not race (linking, complaint submission, payment confirmation, appeals) run in one transaction with a unique constraint as the final guard.

### 17.6 API (existing conventions: JSON, zod validation, `{error}` bodies)

Every endpoint in the requirements is built as written. Additions are marked *new*.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/customer/register-complete` |
| Profile | `GET`, `PATCH /api/customer/me`; *new* `POST /api/customer/me/email-change`, `/phone-change` (re-verify), `/sessions/revoke`, `/deactivate` |
| Links | `GET /api/customer/links`; `POST /links/start`; `POST /links/confirm`; `DELETE /links/:id` |
| Transactions | `GET /api/customer/accounts/:linkId/transactions` (search, date, amount, direction, page, `format=csv` for the customer's own history); *new* `GET .../transactions/:ref` |
| Payments | `POST /api/customer/payments` with an `Idempotency-Key`; *new* `POST /api/customer/payments/quote` (reviewed recipient, amount, advisory, expiry) |
| Complaints | `POST`, `GET /api/customer/complaints`; `GET /:ref`; `POST /:ref/withdraw`; *new* `GET`, `PUT`, `DELETE /api/customer/complaint-drafts`; `GET /:ref/acknowledgement` (PDF) |
| Evidence | `POST`, `GET /api/customer/complaints/:ref/evidence`; *new* `GET /evidence/:id/download-link` (short-lived) |
| Recipient check | `GET /api/customer/recipient-check` |
| Notifications | `GET /api/customer/notifications`; `POST /:id/read`; *new* `POST /read-all`; `GET`, `PUT /api/customer/notification-preferences` |
| Restrictions, appeals | `GET /api/customer/restrictions`; `POST /api/customer/appeals`; `GET /api/customer/appeals/:ref`; *new* `POST /appeals/:ref/evidence` |
| Support | *new* `GET`, `POST /api/customer/support/messages` |
| Privacy | *new* `GET`, `PUT /api/customer/consents`; `POST /api/customer/privacy/export`, `/deletion` |
| Staff side | *new* routes for staff to verify, request evidence, post customer-facing messages and move a complaint through the state machine, all behind existing roles |
| Realtime | *new* Socket.IO rooms `customer:{id}`; a customer can join only their own room and never an institutional room |

An OpenAPI 3 file (`api/openapi/customer.yaml`) documents every customer endpoint with request and response schemas and error codes. A CI check fails if a customer route has no entry.

### 17.7 `bank-sim/`: the simulated bank service

A small standalone service (in `docker-compose.yml`) that plays three fictional banks, **SimBank Alpha, Beta and Gamma**. Each has its own `organizations` row, so org isolation already works.

- **Ledger:** accounts, balances, UPI IDs, registered mobile numbers, statuses (active, restricted) and transactions. It is the **source of truth for transaction history**. The API never invents transactions; if bank-sim is down the customer sees an "unavailable, try again" state.
- **Ownership OTP:** `start` checks that the account exists and that its registered mobile matches the one the customer entered, then sends a code through a *simulated SMS* (visible only in the bank-sim log and a developer inbox, never in any API response). Codes expire after 5 minutes, allow 3 attempts, then lock for a cool-down.
- **Payments:** checks balance and account status, applies the bank's configurable policies, and returns settled, pending or failed. It is idempotent on the payment key. When a payment settles it posts to `POST /api/ingest/transactions`, so the **same real-time pipeline** scores it.
- **Recipient check mediation:** before a payment the bank calls MuleGraph's partner check (§17.10) and shows the customer the advisory.
- **Restrictions:** a bank analyst's recorded hold (a Phase 3 action) appears in the ledger as a restriction on the account.
- Every screen and response is labelled **Simulated**. It uses its own service key, separate from the staff and ingest keys.

### 17.8 Complaint lifecycle (customer-facing)

Statuses: `SUBMITTED`, `UNDER_VERIFICATION`, `ADDITIONAL_EVIDENCE_REQUIRED`, `VERIFIED_TRANSACTION`, `ASSIGNED`, `UNDER_INVESTIGATION`, `ESCALATED`, `RESOLVED`, `UNSUBSTANTIATED`, `REJECTED`.

| From | Allowed next | Who moves it |
|---|---|---|
| SUBMITTED | UNDER_VERIFICATION, REJECTED | System, bank analyst |
| UNDER_VERIFICATION | VERIFIED_TRANSACTION, ADDITIONAL_EVIDENCE_REQUIRED, REJECTED | System checks, bank analyst |
| ADDITIONAL_EVIDENCE_REQUIRED | UNDER_VERIFICATION (evidence received), or REJECTED / UNSUBSTANTIATED (deadline passed) | Customer upload, system on the deadline |
| VERIFIED_TRANSACTION | ASSIGNED | Supervisor |
| ASSIGNED | UNDER_INVESTIGATION | Investigator |
| UNDER_INVESTIGATION | ESCALATED, RESOLVED, UNSUBSTANTIATED, ADDITIONAL_EVIDENCE_REQUIRED | Investigator |
| ESCALATED | UNDER_INVESTIGATION, RESOLVED, UNSUBSTANTIATED | Supervisor |
| RESOLVED, UNSUBSTANTIATED, REJECTED | Reopen to UNDER_VERIFICATION or UNDER_INVESTIGATION | **Supervisor only**, with a reason |

- **Withdrawal** is tracked separately (`withdrawn_at`, reason). It is allowed only before ASSIGNED and does not add an eleventh status. A withdrawn complaint leaves the staff queues and stops notifications, but is kept.
- **Relation to existing concepts.** `VERIFIED_TRANSACTION` is trust level **L1** of §15.2. Moving to `ASSIGNED` and beyond is driven by the case state machine of §8: a verified complaint raises or updates an alert, and a supervisor assigns it to a case. The customer sees a fixed plain-language message for each status, never the case's internal text, and each change records a reason code.
- **What a complaint never does:** it never freezes an account, never becomes an ML training label until a staff disposition confirms it (§9.3), and never counts toward a blacklist. Complaint counts alone trigger nothing.
- Customer-facing text never promises recovery of money and never names staff.

### 17.9 Evidence pipeline

1. In the browser: check type and size (PNG, JPG, PDF; 10 MB; 5 files per complaint, configurable), compute SHA-256, upload with progress and retry.
2. On the server: detect the real type from the file's bytes (not the name or header), replace the filename with a safe generated one, recompute SHA-256 and compare, and refuse a mismatch.
3. Encrypt with AES-256-GCM using a per-file data key, wrapped by a master key held in the environment or a secrets store (never in the repository). Store the ciphertext in a private MinIO bucket (or the approved private store).
4. Scan before staff can open it: ClamAV in `docker-compose.yml`. A file is `pending`, then `clean` or `quarantined`. Staff cannot download `pending` or `quarantined` files. If the scanner is down, files stay `pending` and the customer is told they are waiting for a check.
5. Detect duplicates by hash within a complaint and across the customer's complaints.
6. Download through short-lived signed links (minutes), each one audited in `evidence_custody`.
7. Retention: `retention_until` per policy, a purge job, and a `legal_hold` flag that blocks deletion, including for account-deletion requests.

SHA-256 proves a file was not changed after upload, not that its content is genuine. The upload screen tells customers never to upload passwords, UPI PINs, OTPs or unneeded ID documents.

### 17.10 Recipient check and pre-payment protection

- **Recipient check** returns only `NO_KNOWN_RISK`, `CAUTION`, `HIGH_RISK` or `INSUFFICIENT_DATA`, mapped from the stored score tier and from verified-complaint evidence. It never returns a score, threshold, feature, complaint detail, case status or another account's payments.
- **Abuse controls:** per-customer and per-device rate limits, short coarse caching, a minimum response time, generic errors, strict recipient-format validation, and an audit entry for every check. A customer must not be able to walk the list of accounts or learn whether an investigation exists. `NO_KNOWN_RISK` always appears with "this is not a guarantee of safety". When ML or data is unavailable it returns `INSUFFICIENT_DATA` or an explicit "unavailable"; it never guesses.
- **Simulated payment flow:** choose a linked account, enter recipient and amount, receive a quote (the server stores recipient, amount, advisory and an expiry), review and confirm with the quote id, bank-sim authorises by its own policy, and the payment enters the ingest pipeline. The confirmation is bound to the reviewed recipient and amount; a changed value or an expired quote forces a new check. Payments are idempotent. Nothing declines or restricts a payment because of a score alone.

### 17.11 Notifications, restrictions and appeals, support, privacy

- **Notifications.** In-app and email for the ten events in the requirements. Payloads carry a generic title, a reference and a link, never case detail. `dedupe_key` stops duplicates; failed email retries with back-off and a retry cap; real-time events go to `customer:{id}` only.
- **Restrictions.** The customer sees restrictions on their own linked accounts: reference, amount, date, approved wording, an appeal option and contact information. Releasing a restriction (full or partial) is a Phase 3 action that needs maker-checker approval. A customer can never remove one.
- **Appeals.** Select a restriction, explain, add evidence, submit. The appeal is routed to the bank analyst of the restricting bank. One active appeal per restriction; requests for more evidence; a deadline per appeal, with overdue notices to staff; the approved outcome is shown to the customer; every step is audited.
- **Support.** A case-linked message channel for questions and evidence replies. Messages are separate from status updates and from internal staff notes. Staff replies show as "MuleGraph support" or "Your bank", never with a name. Rate limits and abuse checks apply. This is not free chat with investigators.
- **Privacy.** Profile; email-change and phone-change re-verification; password reset; session revoke; deactivation; data-export and account-deletion requests; privacy notice; consent history; notification preferences. Deletion removes or anonymises the profile, but complaints, evidence under hold and audit records stay as required, and the customer is told which are kept and why. Data is minimised (account numbers masked in the UI) and retention is configurable, in line with §11.2.

### 17.12 Security and failure handling

- **Authorisation:** every customer query is filtered by `customer_id` and by the link's status. A revoked or expired link blocks transaction access on the next request. Another customer's complaint, link, evidence or appeal returns 404 with the same body as a missing one. Cross-bank access is blocked through the bank on the link.
- **Abuse:** configurable rate limits for registration, OTP start and confirm, complaints, uploads, recipient checks, payments and support messages; CAPTCHA on registration, OTP start and complaint submission after repeated failures; duplicate and coordinated-complaint detection (extends the independence checks in §15.2); a reused NCRP number is flagged; everything is audited. Complaint poisoning (many complaints against one account) can raise *priority for human review* at most.
- **Web:** input validation (zod), output encoding, a strict Content-Security-Policy on the portal, CORS limited to the portal origin, bearer tokens rather than cookies (so the API has no CSRF surface; if a cookie is ever added, add CSRF tokens), secrets only in the environment or a secrets store.
- **Failures:** bank-sim down gives a clear "unavailable, retry" state and never fake transactions; ML down gives `INSUFFICIENT_DATA`; a database failure gives a generic error and `/health` shows it; expired sessions return to sign-in without losing a draft (drafts are saved on the server); an evidence-storage failure keeps the complaint and lets the customer retry the upload; network drops are covered by idempotency keys on complaints and payments; failed notifications retry. `/health` reports the dependencies (database, Redis, bank-sim, ML, storage, scanner).

### 17.13 Phases for the customer module

These follow the build order in §12. **C1 and C2 can start while Phase 3 is built. C3 onward need Phase 3** (alerts, cases, complaints, actions). The customer work is large: roughly 8 to 10 more weeks for a small team. If time is short, build C1 to C4 and present the rest as the roadmap.

| Phase | Work | Done when |
|---|---|---|
| **C1. Identity and portal shell** `P1` | `customer` role; `customers` table; `register-complete`; `requireCustomer`; staff guards refuse customers and the reverse; claims refresh; session revoke; deactivation; `customer-portal/` shell with sign-in, registration, email and phone verification, forgot password, themes, error and empty states; OpenAPI skeleton | A customer signs up and signs in on the portal and sees only customer screens; every staff route returns 403 for them; a staff user cannot call `/api/customer/*`; existing staff suites still pass |
| **C2. Bank-sim, linking, transactions, payments** `P1` | `bank-sim/` (three banks, ledger, OTP, policies, ingest post); link start, confirm and revoke; history with filters and CSV; simulated payment with quote and idempotency; dashboard and accounts screens | Linking someone else's account fails; OTP expiry and attempt limits work; a revoked link stops history at once; a payment posts to ingest and is scored; with bank-sim stopped the screens say "unavailable" and invent no data |
| **C3. Complaints** `P1` | Wizard with drafts; manual reports; idempotent creation; reference generator; ledger validation; duplicate, NCRP-reuse and rate-limit checks; the 10-status lifecycle with history and customer messages; withdrawal; staff verification and transition endpoints; tracking and acknowledgement PDF | A double click creates one complaint; fabricated and foreign transaction references are refused or saved as L0; every transition is checked on the server; withdrawal leaves the 10 statuses unchanged |
| **C4. Evidence** `P1` | MinIO and ClamAV in compose; content-type detection; client and server SHA-256; AES-256-GCM; custody log; short-lived links; retention and legal hold; upload progress and retry | A renamed executable is rejected; a mismatched hash is rejected; staff cannot open an unscanned file; an interrupted upload resumes without duplicates; links expire |
| **C5. Recipient check and pre-payment protection** `P2` | The four-value check; limits, cache and enumeration controls; audit; payment advisory bound to the quote | No score or feature appears in any response; enumeration tests hit the limit; with ML stopped the check says `INSUFFICIENT_DATA` |
| **C6. Notifications, support, restrictions and appeals** `P2` | Notification centre, preferences, dedupe, email retry, customer Socket.IO rooms; support channel; restriction notices; appeal workflow with routing, deadlines and overdue alerts; release through maker-checker | A customer receives only their own events; a customer socket cannot join an institutional room; one active appeal per restriction; a release needs a different approver |
| **C7. Privacy, hardening and end-to-end** `P2` | Profile changes, consents, export and deletion requests (with holds); security and reliability suites; the full end-to-end scenario; OpenAPI check in CI; documentation updates | All §17.14 suites pass; `python scripts/run_all_tests.py` and the existing regression suites pass; `APPLICATION_OVERVIEW.md` and the readme describe the customer module |

**Status (18 December 2026).** The customer module was narrowed to "report a scam and leave", on branch `customer-c1-c2`. The customer signs in, verifies email and mobile, files one report (UTR, amount, parties, screenshots, Turnstile captcha) and leaves; the bank's desk verifies or rejects it (§15 trust levels: a customer report is an L0 tip until a person verifies it). The bank-sim service, account linking, balances and simulated payments described above were built and then removed, so §17.7 and the C2 row are not built and not planned. Migration `012_customer_reports.sql` adds the report columns, `report_evidence` and `report_evidence_views`; the customer API is `/api/customer/*` and the bank side is `/api/customer-reports`. The person's own phone check is a simulated SMS kept in `phone_challenges`. Not built: notifications, appeals, support, privacy requests, reassigning a report between banks, a virus scanner, the OpenAPI file, real email delivery and a customer Socket.IO room. A Google sign-in on Android lands in the staff app.

### 17.14 Tests for the customer module

- **Functional:** registration, sign-in, password recovery, email and phone verification, linking, history, the complaint wizard and drafts, evidence, tracking, recipient check, notifications, restrictions, appeals, support, privacy requests.
- **Security:** privilege escalation (a customer setting a role or calling staff routes); cross-customer and cross-bank reads (IDOR); linking an account that is not theirs; expired and revoked sessions; OTP abuse; malicious uploads (wrong type, oversized, polyglot, path tricks); duplicate complaints; fabricated references; complaint poisoning; a customer token on staff APIs; Socket.IO joins to institutional or another customer's room.
- **Reliability:** duplicate payment, duplicate complaint, bank-sim down, ML down, interrupted upload, failed notification retry, and concurrent link, complaint and payment requests.
- **End to end:** a customer registers, verifies, links a bank account, views a transaction, reports fraud and uploads evidence; staff verify it; the investigator receives the case; the status changes; the customer is notified; the complaint resolves or escalates. Add the new `data-testid` values to `automation/testids/`.
- Re-run every existing suite after each phase (§13).

### 17.15 Decisions needed before building

| # | Question | Why it matters |
|---|---|---|
| 1 | **Phone OTP.** Firebase phone authentication needs a billing plan; the alternative is a simulated SMS only. Which? | Decides whether "mobile verification" is real or simulated. This plan assumes simulated SMS plus Firebase test numbers unless you say otherwise |
| 2 | **Email delivery.** Which provider (SMTP, SendGrid, Firebase extension), or log-only for the demo? | Needed for notification and verification email |
| 3 | **CAPTCHA.** Google reCAPTCHA or Cloudflare Turnstile (both need a site key)? | Needed in C1 |
| 4 | **Evidence store and scanner.** MinIO and ClamAV in Docker for the demo. Docker has not been run end to end on this machine yet (open gap in `APPLICATION_OVERVIEW.md` §10). Acceptable? | Needed in C4 |
| 5 | **Firebase layout.** One project with claims (simplest), or a separate Identity Platform tenant for customers? | Decides how strongly customer and staff sign-ins are separated |
| 6 | **Android.** Earlier you asked for the app and web to match. Is the customer module web-only, or should the Android app also get a customer mode? | A customer mode roughly doubles the front-end work |
| 7 | **Order.** C3 and later depend on Phase 3. Build Phase 3 first, or C1 and C2 first in parallel? | Sets the order and the schedule |
| 8 | **Scope and demo date.** The customer module roughly doubles the plan. What is the submission date? | Decides how many phases are built and how many are presented as the roadmap |
| 9 | **Shared code.** The portal can share components with `web/` through a small shared package, or copy them | Shared is cleaner but needs more set-up |

## Appendix A. File-by-file change checklist

| File / folder | Change | Phase |
|---|---|---|
| `readme.md` | Rewrite the stack and ML sections to match the code; add the roadmap | 0 |
| `web/src/pages/Settings.tsx` | Remove the no-op toggles (line 48 and the like) | 0 |
| `web/src/pages/Analytics.tsx` | Replace the fixed data (13-18, 57, 72) with `/api/model/metrics` | 0 |
| `web/src/pages/AIExplanation.tsx` | Remove the hard-coded text and graph (66-68, 103-145); show SHAP | 0 / 4 |
| `web/src/pages/Reports.tsx` | Real score (178); server PDF instead of `window.print()` (96) | 0 / 5 |
| `web/src/pages/AccountInvestigation.tsx` | "First seen" instead of the fixed age (164) | 0 |
| `web/src/pages/EvidenceVerification.tsx` | Remove Approve/Reject (129); three-state result (164-168); case picker | 0 / 3 |
| `web/src/pages/Dashboard.tsx` | Payment labels from scores; latency, ring and SLA tiles | 2 / 3 |
| `api/src/routes/incidents.ts` | Remove the mock evidence route (136-139); add the state machine, events and links | 0 / 3 |
| `api/src/routes/analysis.ts` | Remove `/transaction` and `/network` mocks; return SHAP | 0 / 4 |
| `api/src/routes/dashboard.ts` | Replace `floor(flagged/3)` (42); make sure no count reads `is_mule` | 0 / 2 |
| `api/src/routes/investigations`, `reports`, `alerts` | Delete; rebuild `alerts` | 1 / 3 |
| `api/src/app.ts`, `middleware/user.ts` | Role and org from claims; `requireRole`; mount the new routes | 1 |
| `api/src/realtime.ts` | Join rooms by org and role from the token; scoped emits | 1 |
| `api/src/services/simulator.ts` | Remove the ML call (49), amount risk (68) and direct Neo4j writes; post to ingest; scenario mode | 2 |
| `api/src/index.ts` | Concurrent view refresh; start the stream relay | 2 |
| `api/src/worker/` (new) | Scoring worker and graph writer | 2 |
| `api/db/migrations/007+` (new) | Every table in §7.1; drop the unused tables; audit hash chain | 1–3 |
| `ml/features.py` | Windowed, shared feature function; new features | 2 / 4 |
| `ml/main.py` | `/score`, `/explain`, version info; registry-aware loading | 2 / 4 |
| `ml/train*.py`, `ml/requirements.txt` | Time split, XGBoost, Isolation Forest, SHAP (add `shap`, `xgboost` only when used) | 4 |
| `data_generator/generate_data.py` | Password from env (20); devices, KYC, evasion scenarios, complaints; `[:PAID]` relationship | 0 / 2 / 4 |
| `mobile/lib/screens/` | Queue, alert detail, case actions, approval | 3 |
| `mobile/lib/services/live_alerts.dart` | FCM handling; keep the private notifications | 5 |
| `docker-compose.yml` (new) | The whole stack, including Redis, Prometheus and Grafana | 2 / 5 |
| `automation/testids/*.json` | New screen IDs | 3 |
| `.github/workflows/` | Add the worker tests and the k6 latency check | 2 / 5 |
| `customer-portal/` (new) | The separate React and Vite customer application | C1 to C7 |
| `bank-sim/` (new) | Three fictional banks, ledger, OTP, policies, ingest client | C2 |
| `api/src/routes/customer/` (new), `middleware/customer.ts` | Customer routes and the `requireCustomer` guard | C1 to C7 |
| `api/openapi/customer.yaml` (new) | OpenAPI for the customer API | C1 to C7 |
| `api/db/migrations/009+` | The customer tables in §17.5 | C1 to C6 |
| `docker-compose.yml` | Add `bank-sim`, MinIO and the scanner | C2 / C4 |
| `APPLICATION_OVERVIEW.md` | Update at the end of each phase | each |

Line numbers come from `APPLICATION_OVERVIEW.md` as of 17 Dec 2026 and may move as the code changes. Background sources: PIB on CFCFRMS and the 1930 helpline; PIB on the DPDP Rules 2025; Business Standard and Inc42 on RBIH's MuleHunter.AI.

## Appendix B. Working with Claude Code

Put this file in the repository as `docs/MULEGRAPH_2.0_PLAN.md`, next to `APPLICATION_OVERVIEW.md`.

**Working rules**

1. Verify before changing: the plan was written from `APPLICATION_OVERVIEW.md`, so check every "current state" claim and line number against the code first.
2. One phase at a time (§12). A phase is done only when its acceptance criteria pass and all test suites are green. Commit after each phase.
3. Honesty rule: never add a model name, metric, dataset or integration to the UI, README or paper unless it is built and measured.
4. Steps that need the human: Kaggle downloads and API key, restricting Firebase keys in Google Cloud Console, setting Firebase custom claims for real users, anything in `.env`. Never put secrets in code or chat.
5. Update `APPLICATION_OVERVIEW.md` and re-run `python scripts/run_all_tests.py` at the end of every phase.

**Starter prompt (Phase 0)**

> Read `docs/MULEGRAPH_2.0_PLAN.md` and `APPLICATION_OVERVIEW.md`. First, check every "current state" claim in Section 5 and Appendix A against the actual code and list any that are wrong or have moved. Don't change code yet.
>
> Then implement **Phase 0 only** (Section 12): remove the no-op toggles and mock endpoints, replace hard-coded numbers with real data, fix the evidence error state, move the generator password to an env variable, check that no screen or count reads `is_mule`, and rewrite the README to match the code.
>
> Run all test suites after the changes, fix anything that breaks, and summarise what you changed file by file. Don't start Phase 1.

**Later phases:** use the same prompt with the phase number, and add: "Re-read the Phase N section and its acceptance criteria. The phase is done only when those criteria pass."
