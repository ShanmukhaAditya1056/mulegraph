# ML Training Summary — MuleGraph AI

**Audit date:** 2026-12-15 (re-verified 2026-12-16: model and metadata SHA-256, 172 data files / 16,133,114 bytes, and no ML file modified since 2026-12-10 — all unchanged) · **Scope:** `ml/`, `data_generator/`, `scripts/`, `test-results/`, `.github/workflows/`, the API/web/mobile code that consumes or advertises the models, and git history.

**How this was done.** Read-only. I read code, result files and git history; I did not train, retrain, run any project script or notebook, install anything, download anything, or modify any other file. The model binary was **not deserialized**: I only scanned its raw bytes for library/class names and took its SHA-256. Row, column and class counts come from an ad-hoc standard-library Python script that I wrote outside the repository (it printed aggregates only, never rows). No raw data rows, credentials or personal information are copied here.

**Status labels used:** *Verified trained* · *Training started but completion unverified* · *Code only* · *Not found*. "Not verified" means I looked and the evidence is missing.

---

## 1. Executive summary

**What was prepared.** A synthetic-data pipeline and a feature builder. Three kinds of labelled "worlds" were made: 6 large practice worlds from `ml/simulate.py`, 20 small sets from the project's current generator (`orig_*`), and 60 tiny sets that re-create the project's first generator (`old_*`). That is 172 CSV files, 16,133,114 bytes, all present in `ml/data/` and all consumed by the split in `ml/train.py`. Each account is described by 19 numbers computed from its payments (`ml/features.py:14-21`).

**What was trained.** One training run on 2026-12-10 (data files written 13:58, results 13:59:46, model saved 13:59:56) fitted three scikit-learn classifiers on 12,400 accounts (717 mules): Logistic Regression, Random Forest and Gradient Boosting (scikit-learn's histogram version). The Random Forest was chosen and saved. It is the only model the app uses.

**What was evaluated.** The three models and the app's hand-written rule score were scored on a held-out test set of 7,000 accounts (374 mules) that was never used for training or for choosing the model or cut-off. The saved Random Forest was scored again independently by `ml/evaluate.py` at 17:06 the same day, with identical results. Headline for the Random Forest on that test set: precision 0.937, recall 0.840, F1 0.886, PR-AUC 0.897, ROC-AUC 0.964. All of this data is synthetic.

**What is still missing.**
- **XGBoost, Isolation Forest and GraphSAGE were not trained in this repository.** There is no code, no artifact, no installed library, no log and no commit that ever contained them. They appear only in planning documents, in the README, and in hard-coded numbers in the web UI.
- The Kaggle RBIH NFPC Phase 2 runs are now in the repo as a separate audit export (`ml/external/rbih_kaggle/`, see the Kaggle RBIH section at the end). They are not connected to the local model: different data, features and split.
- No training log, no validation metrics, and no saved Logistic Regression or Gradient Boosting model exist.
- There is no evaluation on real or live data, and no time-based hold-out.

| Model | Status | Evidence |
|---|---|---|
| **Random Forest** (scikit-learn) | **Verified trained** | Saved `ml/models/mule_model.joblib` (13,886,697 bytes); byte scan shows `sklearn.ensemble._forest` / `RandomForestClassifier`, scikit-learn 1.9.1, and no other library. `ml/models/model_info.json:2` names it. Test metrics recorded twice (`ml/evaluation_metrics.csv:4`, `test-results/ml_scores.csv:2`) with identical values. Loaded by the service at `ml/main.py:31`. |
| **Logistic Regression** | **Verified trained** — one evidence source, not saved | Candidate at `ml/train.py:103`; test row at `ml/evaluation_metrics.csv:2`. The fitted model is not on disk (only the winner is saved, `ml/train.py:142`). |
| **Gradient Boosting** (`HistGradientBoostingClassifier`) | **Verified trained** — one evidence source, not saved | Candidate at `ml/train.py:105`; test row at `ml/evaluation_metrics.csv:6`. Not on disk; iteration count not recorded. |
| **Rule score** (the app's formula) | Not a trained model | A formula (`ml/features.py:87-95`, mirrors `api/db/migrations/003_account_risk.sql`), scored as a baseline. |
| **XGBoost** | **Not found** | Zero code or artifacts. Mentions only in `gemini.md:68,104,864`, `readme.md`, `web/src/pages/Analytics.tsx:15`, `AIExplanation.tsx:103,105`, and a *comment* in the original mock service (`git show f549432:ml/main.py`, line 21: "In production, this would load a pre-trained scikit-learn or XGBoost model."). |
| **Isolation Forest** | **Not found** | Only `gemini.md:68,106,866`. Not in `ml/requirements.txt`, any `.py` file, git history or the model binary. |
| **GraphSAGE** | **Not found** | Only docs, UI text and `mobile/archive/` screens. No torch / torch-geometric in `ml/requirements.txt` or in `ml/venv`. |
| LightGBM, hybrid "fusion" model | **Not found** | Same pattern as above (`gemini.md:104,865`; `Analytics.tsx:16,18`). |
| Original mock scorer (random + heuristics) | Replaced | `git show f549432:ml/main.py` (lines 20-39). Superseded by commit `266ae85`. |

---

## 2. ML file inventory

Excluded: `ml/venv/`, `data_generator/venv/`, `__pycache__/`, `node_modules/`, `.git/`, `ml/.pytest_cache/` (its `lastfailed` is empty `{}` and it lists the same 33 tests, `ml/.pytest_cache/v/cache/lastfailed`), and unrelated app files.

### Scripts
| Path | Role | Type |
|---|---|---|
| `ml/train.py` | Loads all splits, fits 3 candidates, picks by validation PR-AUC, writes model + metrics | script (training) |
| `ml/features.py` | The 19 per-account features; also the rule-score baseline | script (shared library) |
| `ml/simulate.py` | Generates the practice worlds (`world_*`); deterministic by seed | script (data) |
| `ml/export_original_worlds.py` | Writes `orig_*` (current generator) and `old_*` (first generator) CSVs | script (data) |
| `ml/evaluate.py` | Re-scores the *saved* model on the held-out test split, writes `test-results/ml_*.csv`; fails if F1 < 0.85 or ROC-AUC < 0.95 (`:31-34,124-126`) | script (evaluation) |
| `ml/main.py` | FastAPI service: loads the model, scores every account in PostgreSQL every 5 minutes | script (serving) |
| `data_generator/generate_data.py` | The project's synthetic UPI generator and database loader | script (data) |
| `scripts/run_check.py`, `scripts/run_all_tests.py`, `scripts/build_report.py` | Wrap `evaluate.py` and tests, build the combined test report (`run_all_tests.py:60`, `build_report.py:182-210`) | script (test plumbing, not training) |

### Config
| Path | Role | Type |
|---|---|---|
| `ml/requirements.txt` | Pins scikit-learn 1.9.1, pandas 3.0.6, numpy 2.5.3, joblib 1.6.0, fastapi, pg8000 — **no xgboost, torch, lightgbm** | config |
| `ml/requirements-dev.txt` | pytest, httpx, pip-audit, openpyxl | config |
| `data_generator/requirements.txt` | faker, pg8000, neo4j, python-dotenv | config |
| `.gitignore:38-46` | Ignores `ml/data/*` except the held-out test sets (`orig_17-20`, `old_49-60`) | config |
| `.github/workflows/ci.yml:127-148` | CI job `ml`: pytest, then `evaluate.py` as a gate | config |
| `api/db/migrations/004_account_risk_ml.sql` | Reads `model_results`; suspect score = 0.5 × rule score + 50 × ML probability (`:3-5`, `:92-93`) | consumer |

### Tests
`ml/tests/conftest.py`, `ml/tests/test_features.py`, `ml/tests/test_model.py`, `ml/tests/test_service.py` — 33 tests, 0 failures/errors/skipped at 2026-12-10T17:05:51+05:30 (`test-results/ml-junit.xml`). `test_service.py:17-35` uses a fake DB connection, so the service is tested without a live database.

### Trained artifacts
| Path | Bytes | Notes |
|---|---:|---|
| `ml/models/mule_model.joblib` | 13,886,697 | SHA-256 `e8479e214bab755fce2c192b3ebe21a62e817d0fc22476f36e49c1fc0d698af7`. Tracked in git. Random Forest only. |
| `ml/models/model_info.json` | 2,077 | SHA-256 `f904f93b3d2b6daf27b5c33806557e423e2bb78fe12c2db2a12608442a98d287`. Model name, cut-off, features, `trained_at`, counts, test metrics, importance. |

No scaler, encoder, prediction file, checkpoint, notebook, `.pt`/`.pkl`/`.onnx` or `.parquet` file exists anywhere in the repo (searched excluding venvs).

### Evaluation outputs
`ml/evaluation_metrics.csv`; `test-results/ml_scores.csv`, `ml_confusion.csv`, `ml_by_role.csv`, `ml_features.csv`, `checks-ml.csv`, `ml-junit.xml`; `test-results/audit-ml.json` (dependency vulnerability audit, not model quality). Details in Appendix B.

### Logs
**None for training.** There are no `.log` files and `train.py`'s printed output was not captured. The only captured evaluation log is the last lines of `evaluate.py` output in `test-results/checks-ml.csv` (PASS, 44.8 s, 2026-12-10 11:36:54 UTC).

### Inputs
`ml/data/*.csv`: 172 files. See section 3 and Appendix A.

### Duplicate, stale or misleading items (flagged, not assumed)
- `test-results/csv/ml_scores.csv`, `ml_confusion.csv`, `ml_features.csv`, `ml_by_account_kind.csv` are copies of the `test-results/ml_*.csv` files (each exactly 3 bytes larger: a UTF-8 BOM). `test-results/MuleGraph_test_results.xlsx` also bundles ML sheets (not opened). These are not independent evidence.
- `ml/data/world_11_*.csv` and `world_12_*.csv` were **rewritten at 17:06** by `evaluate.py` (it regenerates practice worlds and writes them out: `train.py:41-46`), after the model was saved at 13:59. The content is deterministic by seed, so this is not a data change, but their timestamps are not the training-run timestamps.
- `ml/evaluation_metrics.csv` and `test-results/ml_scores.csv` overlap by design (same model, same test split). The second is the independent re-score.
- `api/src/services/simulator.ts:49` still calls `/api/analyze`, a route that existed only in the original mock service and no longer exists in `ml/main.py`.
- `web/src/pages/Analytics.tsx:13-18` hard-codes a model comparison table (Logistic Regression 0.65/0.58/0.61; XGBoost; LightGBM; GraphSAGE; Hybrid Fusion 0.96/0.94/0.95). **None of these numbers match any recorded result**; even Logistic Regression differs from the real run (0.632 / 0.487 / 0.55). `AIExplanation.tsx:103-145` and `Settings.tsx:48` describe XGBoost, GraphSAGE and hybrid fusion as if running.
- `readme.md:12-13,27` claims GraphSAGE, "Hybrid Fusion … 95%+ precision", and PyTorch/PyG for `/ml`. Nothing supports this. `gemini.md` is a plan: its checklist (`:864-867`) has "XGBoost / LightGBM / Isolation Forest / GraphSAGE works" **unchecked**.
- Side finding: `data_generator/generate_data.py:20` contains a hard-coded default database password (value not reproduced here). If that is a real password, change it and remove the default.

---

## 3. CSV and dataset inventory

All 172 data CSVs are in `ml/data/`. Every one parsed cleanly: 0 ragged rows, 0 duplicate payment rows, 0 self-payments, 0 empty cells, 0 duplicate account IDs, 0 label values other than 0/1. **The full per-file table (exact path, bytes, rows, columns) is Appendix A.**

**Schemas** (identical across all files of a kind):
- `*_payments.csv` — 4 columns: `sender_id, receiver_id, amount, timestamp`.
- `*_labels.csv` — 3 columns: `account_id, is_mule, role`. **Label column: `is_mule`** (0/1). `role` is used only for reporting (`train.py:133`), not as a feature.

**Source and version.** All three sources are **repo-generated synthetic data**. No RBIH NFPC Phase 2, Kaggle or other external data appears anywhere: the keywords `rbih`, `nfpc` and `kaggle` have zero hits in the repo (excluding venvs/`node_modules`/`.git`), there are no notebooks, and the schema has no RBIH-specific fields. *Not searched: anything outside this repository.*

| Source | Files (payments + labels) | Generated by | Version evidence | Demonstrably used? |
|---|---|---|---|---|
| **Practice worlds** `world_*` | 6 + 6 (seeds 1, 2, 3, 4, 11, 12) | `ml/simulate.py` (`train.py:41-46`) | Deterministic by seed (`simulate.py:20`; `test_model.py::test_simulator_is_deterministic`). Fixed start 2026-01-01 (`simulate.py:21`). 3,000 accounts, 60 days. | Yes — see reproduction below |
| **Current generator** `orig_*` | 20 + 20 (seeds 1-20) | `data_generator/generate_data.py` via `ml/export_original_worlds.py:25-38` (100 accounts, 800 normal payments, 2 task scams, 1 investment scam) | Generator introduced in commit `266ae85`. Timestamps relative to generation time (`generate_data.py:54,74,116`), so not regenerable identically (`.gitignore:41`). | Yes |
| **Old generator** `old_*` | 60 + 60 (seeds 1-60) | Re-implemented inline in `ml/export_original_worlds.py:41-62` | Matches the first commit's generator (`git show f549432:data_generator/generate_data.py` lines 31-64: 50 accounts, 500 payments, 5% mules, mule amounts 50k-200k). | Yes |

**How I know a specific run used them.** `train.py:36-38` fixes which worlds go to which split. Summing the accounts that appear in payments for exactly those worlds gives **train = 12,400 accounts / 717 mules** and **test = 7,000 / 374**, matching `ml/models/model_info.json:26-29` exactly. Validation is 3,600 / 195 (not recorded in `model_info.json`). File times are consistent with the run: all `orig_*`/`old_*` files 13:58:04-13:58:06, `world_1..4` 13:58:22-13:59:06, `evaluation_metrics.csv` 13:59:46, model 13:59:56. This shows the folder reproduces the saved counts and ordering; it cannot prove byte-identity with what training read. The 32 tracked files (`orig_17-20`, `old_49-60`) are unchanged versus git HEAD.

**Git status:** 32 of 172 data files are tracked (the held-out test sets); 140 are local-only and gitignored (`.gitignore:39`): 96 `old_*`, 32 `orig_*`, 12 `world_*`.

### Dataset summary (by source and split)

| Source | Split | Worlds | Payment rows | Accounts | Mules | Mule share |
|---|---|---:|---:|---:|---:|---:|
| Practice | train (1-3) | 3 | 122,268 | 9,000 | 450 | 5.00% |
| Practice | valid (4) | 1 | 40,815 | 3,000 | 150 | 5.00% |
| Practice | **test (11, 12)** | 2 | 81,959 | 6,000 | 300 | 5.00% |
| Current generator | train (1-14) | 14 | 11,688 | 1,400 | 136 | 9.71% |
| Current generator | valid (15-16) | 2 | 1,667 | 200 | 20 | 10.00% |
| Current generator | **test (17-20)** | 4 | 3,340 | 400 | 38 | 9.50% |
| Old generator | train (1-40) | 40 | 20,000 | 2,000 | 131 | 6.55% |
| Old generator | valid (41-48) | 8 | 4,000 | 400 | 25 | 6.25% |
| Old generator | **test (49-60)** | 12 | 6,000 | 600 | 36 | 6.00% |
| **All** | train | 57 | 153,956 | **12,400** | **717** | 5.78% |
| **All** | valid | 11 | 46,482 | **3,600** | **195** | 5.42% |
| **All** | test | 18 | 91,299 | **7,000** | **374** | 5.34% |

Group row totals check against the files: practice payments 245,042 / labels 18,000; current generator 16,695 / 2,000; old generator 30,000 / 3,000. Every labelled account appears in payments and vice versa (0 of each missing).

### Roles (class composition)
- **Practice** (e.g. test): 5,160 user, 300 merchant, 180 family_hub, 60 payroll are non-mules (these are the deliberate hard negatives); mules are mule_task 90, mule_chain 60, mule_investment 60, mule_smurf 60, mule_collection 18, mule_investment_collection 12.
- **Current generator** (test): 362 legitimate; mules: layering 22, collection 8, cash_out 4, investment_collection 4.
- **Old generator** (test): 564 legitimate, 36 mule.

### Time coverage (no time-based split)
Practice worlds all span 2025-12-31 → 2026-03-05 in every split. Current and old generator sets all span 2026-11-10 → 2026-12-10/11 in every split. Train, validation and test cover the **same** calendar windows; splits are by world, not by time.

### Other CSVs
Evaluation outputs, not model inputs: see Appendix B (`ml/evaluation_metrics.csv`, `test-results/ml_*.csv`, etc.). `automation/env/seed/data.mjs` (QA seed data) is unrelated to ML training.

---

## 4. Training evidence by model

### 4.1 Common to all three trained models
- **Run:** one run of `ml/train.py`; Python 3.14.7 venv; scikit-learn 1.9.1. Date 2026-12-10, started ≈13:58 (first practice world written 13:58:22), model saved 13:59:56 (`model_info.json:25`). Duration ≈1.5 minutes.
- **Command:** *Documented:* `python train.py` (`ml/train.py:3`), preceded by `..\data_generator\venv\Scripts\python.exe export_original_worlds.py` (`ml/export_original_worlds.py:9`). *The exact command line actually used is Not verified* (no shell history or log). The `evaluate.py` command is recorded in `test-results/checks-ml.csv` (`ml\venv\Scripts\python.exe evaluate.py --out test-results`).
- **Dataset paths:** `ml/data/world_{1,2,3}_*.csv` + `orig_{1..14}_*` + `old_{1..40}_*` for training; `world_4`, `orig_{15,16}`, `old_{41..48}` for validation; `world_{11,12}`, `orig_{17..20}`, `old_{49..60}` for test (`train.py:36-38`).
- **Preprocessing / features:** 19 numeric features per account from payments only (`features.py:14-21`): counts of senders/receivers and payments in/out, log amounts received/sent, pay-out ratio (capped at 3), quick cash-out count and ratio (money sent on within 60 minutes), median hold time, busiest-hour payments, active days, lifetime hours, spread of incoming amounts, average incoming amount, night share, fan ratio, and two neighbour features (how quickly an account's payers/payees send money on). Features are built **per world** (`train.py:65`), so network features stay within one world. Labels and roles never enter the features (`features.py:25` takes only four payment columns). Missing values are filled (`features.py:72-73`). Only Logistic Regression is scaled (`StandardScaler`, `train.py:103`).
- **Split:** by world, three sources, no account overlap (0 shared IDs between train/valid/test; IDs are prefixed per world and source). Sizes in the table above.
- **Class balance:** train 717 / 12,400 mules (5.78%). Handled with `class_weight='balanced'` in all three models; no resampling.
- **Selection:** cut-off chosen on validation by maximising F1 (`train.py:90-92,111`); model chosen by validation PR-AUC (`train.py:125-127`); test was not used for either. Validation scores were **not saved**, so the choice cannot be re-checked from files.

### 4.2 Random Forest — Verified trained (saved)
- **Hyperparameters** (`train.py:104`): `n_estimators=300`, `min_samples_leaf=2`, `class_weight='balanced'`, `n_jobs=-1`, `random_state=0`. The binary contains these parameter names.
- **Iterations:** 300 trees planned. Trees actually in the file: not independently counted (would need deserialization). The file is written only after `fit()` returns (`train.py:110,142`), and the saved model scored 7,000 accounts in `evaluate.py`.
- **Cut-off:** 0.501 (`model_info.json:3`).
- **Artifacts:** `ml/models/mule_model.joblib`, `ml/models/model_info.json`. No separate scaler or encoder (none used). Results: `ml/evaluation_metrics.csv`.
- **Used by the app:** yes, by code. `ml/main.py:31-33` loads both files at import; `main.py:47-72` scores every PostgreSQL account every 5 minutes and writes `model_results`; `api/db/migrations/004_account_risk_ml.sql:92-93` blends it into the suspect score; `api/src/routes/analysis.ts:13,30,92` calls `/analyze-account`. Runtime: observed earlier in this same working session (not re-run for this audit) on a throw-away QA database: the service returned `"model":"Random Forest"`, probability 0.6891 for a seeded synthetic account, with four reasons. `ml/main.py` was *not* executed for this audit.

### 4.3 Logistic Regression — Verified trained (not saved)
- `make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight='balanced'))` (`train.py:103`). Cut-off 0.868. Convergence is not recorded.
- Evidence: test row `ml/evaluation_metrics.csv:2` (also copied into `test-results/ml_scores.csv:10`, labelled "from training run"). No fitted object on disk.

### 4.4 Gradient Boosting — Verified trained (not saved)
- `HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, class_weight='balanced', random_state=0)` (`train.py:105`). Cut-off 0.851.
- **Iterations planned: up to 300. Completed: Not verified.** scikit-learn's default early stopping is on whenever training rows exceed 10,000 (`ml/venv/Lib/site-packages/sklearn/ensemble/_hist_gradient_boosting/gradient_boosting.py:534`), and training had 12,400 rows, so it probably stopped early; the actual count (`n_iter_`) was not saved.
- Evidence: test row `ml/evaluation_metrics.csv:6`. No fitted object on disk.

### 4.5 XGBoost — Not found
No `xgboost` import, estimator, parameter, artifact or log anywhere. `ml/requirements.txt` and `ml/venv` have no xgboost. A search of all commits outside `web/`, `mobile/` and `gemini.md` (`git log -S`) found it only in the comment of the original mock service (removed in commit `266ae85`); the web/mobile UI text was found by a separate current-tree search. The model binary contains no xgboost strings. The only "XGBoost results" in the repo are the hard-coded UI numbers at `web/src/pages/Analytics.tsx:15`.

### 4.6 Isolation Forest — Not found
No `IsolationForest` anywhere in code, installed packages or the model binary, and no commit ever contained it (`git log -S`). Only `gemini.md:68,106,787,866` (plan and unchecked checklist).

### 4.7 GraphSAGE — Not found
No `torch`, `torch_geometric`, `SAGEConv`, checkpoint (`.pt/.pth/.ckpt`), graph dataset or training loop. Not in `ml/requirements.txt` or `ml/venv`; no commit ever contained `SAGEConv` (`git log -S`). The README claim at `readme.md:12,27` and UI/archive text are the only mentions. The only graph-aware signal in the trained pipeline is the two neighbour features in `features.py:77-82`.

### 4.8 Other models found
None beyond the three above and the rule-score baseline.

---

## 5. Evaluation and next step

**Split for every number below: held-out test, 7,000 accounts / 374 mules** (practice 11-12, current generator 17-20, old generator 49-60), unless stated. Cut-offs were fixed on validation, not test. No training-set metrics and no validation metrics are recorded anywhere (Not verified), so none are shown.

### 5.1 Headline results (source: `ml/evaluation_metrics.csv`)
| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Cut-off |
|---|---:|---:|---:|---:|---:|---:|
| **Random Forest (saved, used by app)** | 0.937 | 0.840 | 0.886 | 0.897 | 0.964 | 0.501 |
| Gradient Boosting (not saved) | 0.955 | 0.799 | 0.870 | 0.898 | 0.973 | 0.851 |
| Logistic Regression (not saved) | 0.632 | 0.487 | 0.550 | 0.592 | 0.905 | 0.868 |
| Rule score, High ≥ 70 (baseline) | 0.710 | 0.059 | 0.109 | 0.172 | 0.678 | 0.700 |

The Random Forest's numbers are confirmed by the independent `evaluate.py` re-score (`test-results/ml_scores.csv:2`, identical to three decimals), and also in `ml/models/model_info.json:30-38`.

### 5.2 Random Forest detail (source: `test-results/ml_scores.csv`, `ml_confusion.csv`)
| Test subset | Accounts | Mules | Precision | Recall | F1 | Accuracy | PR-AUC | ROC-AUC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| All test | 7,000 | 374 | 0.9373 | 0.8396 | 0.8858 | 0.9884 | 0.8973 | 0.9636 |
| Practice worlds | 6,000 | 300 | 0.9237 | 0.8067 | 0.8612 | 0.9870 | 0.8695 | 0.9536 |
| Current generator | 400 | 38 | 0.9730 | 0.9474 | 0.9600 | 0.9925 | 0.9974 | 0.9997 |
| Old generator | 600 | 36 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 |

**Confusion matrix, all test (cut-off 0.501):** TP 314 · FP 21 · FN 60 · TN 6,605 (sums to 7,000; 314+60 = 374 mules). False-alarm rate 0.32%. By subset — practice: TP 242 / FP 20 / FN 58 / TN 5,680; current generator: 36 / 1 / 2 / 361; old generator: 36 / 0 / 0 / 564. I re-derived precision, recall and accuracy from these counts and they match.

`ml/evaluation_metrics.csv:5` also lists "generator data only" (current + old, 1,000 accounts, 74 mules): precision 0.986, recall 0.973, F1 0.980, PR-AUC 0.997, ROC-AUC 1.0.

### 5.3 Where the Random Forest misses (share of each kind flagged; `test-results/ml_by_role.csv`)
Mules: collection and cash-out accounts 100%; task 92.2%; layering (current generator) 90.9%; smurf 88.3%; chain 81.7%; **investment mules only 45.0%** (60 accounts). Non-mules wrongly flagged: family_hub 1.7%, ordinary users 0.3%, generator legitimate 0.3%; merchants and payroll 0%.

### 5.4 Evaluation issues
1. **Synthetic, self-labelled data only.** Labels come from the same generators that create the patterns the features measure (`simulate.py:109-114`, `generate_data.py:60-142`), so the test measures how well the model re-learns its simulator, not real-world fraud. The current-generator result (ROC-AUC 0.9997) and old-generator result (perfect) show those sets are nearly trivial.
2. **Old-generator leakage by construction.** Its mules are the only accounts sending 50,000-200,000 per payment; everyone else is capped at 50,000 (`export_original_worlds.py:50-56`). Amount-based features separate them directly, so the 100% there says nothing about real mules.
3. **No time hold-out.** Train, validation and test cover identical calendar windows (section 3); only separate *worlds* are held out. Account IDs do not overlap across splits (verified: 0), so account-level duplication across splits is **not** an issue.
4. **Headline dominated by the simulator.** 6,000 of 7,000 test accounts (and 3,000 of 3,600 validation accounts, which set the cut-off and model choice) are practice worlds. The recall of 0.84 is mostly practice-world recall (0.807).
5. **Small slices.** Current-generator test: 38 mules, 2 missed. Old: 36 mules. "Generator only" metrics rest on 74 mules; a handful of accounts moves them a lot. No confidence intervals.
6. **Train/serve mismatch.** Training builds features per world (`train.py:65`); the service builds them over the **entire** `transactions` table at once (`ml/main.py:51-56`), which mixes sources and sizes. World size differs a lot (3,000 / 100 / 50 accounts), so scale-sensitive features (counts, amounts) may behave differently live. No live-data evaluation exists; the DB has labels only in Neo4j (`generate_data.py:176-184` vs the PostgreSQL insert at `:152`).
7. **Accuracy is uninformative** (98.8%) at 5.3% prevalence; use precision/recall/PR-AUC.
8. **Not recoverable from files:** validation metrics, which candidate won on validation and by how much (RF and Gradient Boosting are within 0.001 PR-AUC on test), Gradient Boosting's iteration count, training stdout.
9. **Checked and fine:** no label or role column enters the features; the cut-off and model were chosen on validation, not test; the saved model and the training-run table agree; the held-out split is rebuilt identically by `evaluate.py` (`:5-14,73`).

### 5.5 Next steps (for the existing local work)
1. **Make the existing run auditable.** Extend `ml/train.py` to save a run log, validation metrics, each candidate's iteration count, and data-file checksums next to the model, then re-run once when you are ready (this audit did not). This fixes the "Not verified" items in 5.4(8) without changing the modelling.
2. **Test beyond the simulator.** Score the saved Random Forest on live PostgreSQL accounts using the Neo4j `is_mule` labels (the only place real-shaped labels exist) and add a time-ordered hold-out, so section 5.4 items 1, 3 and 6 get real evidence.

**Kaggle RBIH work, kept separate.** The Kaggle runs used different data, features and a different split from the local synthetic run, so their numbers must not be compared with the local ones. Their notebooks, metrics and dataset version are in `ml/external/rbih_kaggle/`; see the Kaggle RBIH section at the end for status per model.

---

## Appendix A — every CSV in `ml/data/` (verified counts)
Rows exclude the header. "Split in train.py" is from `ml/train.py:36-38`. Payments schema: `sender_id, receiver_id, amount, timestamp`. Labels schema: `account_id, is_mule, role`.


| Path | Bytes | Rows (excl. header) | Cols | Kind | Split in train.py | Accounts / mules | Git |
|---|---:|---:|---:|---|---|---|---|
| `ml/data/old_1_labels.csv` | 1,333 | 50 | 3 | labels | train | 7 mules | local only (gitignored) |
| `ml/data/old_1_payments.csv` | 27,946 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_2_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_2_payments.csv` | 27,930 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_3_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_3_payments.csv` | 27,896 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_4_labels.csv` | 1,333 | 50 | 3 | labels | train | 7 mules | local only (gitignored) |
| `ml/data/old_4_payments.csv` | 27,932 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_5_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_5_payments.csv` | 27,897 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_6_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_6_payments.csv` | 27,944 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_7_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_7_payments.csv` | 27,925 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_8_labels.csv` | 1,369 | 50 | 3 | labels | train | 1 mules | local only (gitignored) |
| `ml/data/old_8_payments.csv` | 27,951 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_9_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_9_payments.csv` | 27,925 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_10_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_10_payments.csv` | 27,921 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_11_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_11_payments.csv` | 27,926 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_12_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_12_payments.csv` | 27,946 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_13_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_13_payments.csv` | 27,919 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_14_labels.csv` | 1,369 | 50 | 3 | labels | train | 1 mules | local only (gitignored) |
| `ml/data/old_14_payments.csv` | 27,920 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_15_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_15_payments.csv` | 27,953 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_16_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_16_payments.csv` | 27,913 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_17_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_17_payments.csv` | 27,929 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_18_labels.csv` | 1,369 | 50 | 3 | labels | train | 1 mules | local only (gitignored) |
| `ml/data/old_18_payments.csv` | 27,909 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_19_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_19_payments.csv` | 27,933 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_20_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_20_payments.csv` | 27,924 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_21_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_21_payments.csv` | 27,916 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_22_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_22_payments.csv` | 27,930 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_23_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_23_payments.csv` | 27,912 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_24_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_24_payments.csv` | 27,941 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_25_labels.csv` | 1,369 | 50 | 3 | labels | train | 1 mules | local only (gitignored) |
| `ml/data/old_25_payments.csv` | 27,919 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_26_labels.csv` | 1,333 | 50 | 3 | labels | train | 7 mules | local only (gitignored) |
| `ml/data/old_26_payments.csv` | 27,956 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_27_labels.csv` | 1,363 | 50 | 3 | labels | train | 2 mules | local only (gitignored) |
| `ml/data/old_27_payments.csv` | 27,932 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_28_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_28_payments.csv` | 27,931 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_29_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_29_payments.csv` | 27,931 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_30_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_30_payments.csv` | 27,933 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_31_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_31_payments.csv` | 27,927 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_32_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_32_payments.csv` | 27,920 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_33_labels.csv` | 1,351 | 50 | 3 | labels | train | 4 mules | local only (gitignored) |
| `ml/data/old_33_payments.csv` | 27,932 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_34_labels.csv` | 1,375 | 50 | 3 | labels | train | 0 mules | local only (gitignored) |
| `ml/data/old_34_payments.csv` | 27,869 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_35_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_35_payments.csv` | 27,886 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_36_labels.csv` | 1,369 | 50 | 3 | labels | train | 1 mules | local only (gitignored) |
| `ml/data/old_36_payments.csv` | 27,943 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_37_labels.csv` | 1,345 | 50 | 3 | labels | train | 5 mules | local only (gitignored) |
| `ml/data/old_37_payments.csv` | 27,931 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_38_labels.csv` | 1,339 | 50 | 3 | labels | train | 6 mules | local only (gitignored) |
| `ml/data/old_38_payments.csv` | 27,916 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_39_labels.csv` | 1,357 | 50 | 3 | labels | train | 3 mules | local only (gitignored) |
| `ml/data/old_39_payments.csv` | 27,893 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_40_labels.csv` | 1,345 | 50 | 3 | labels | train | 5 mules | local only (gitignored) |
| `ml/data/old_40_payments.csv` | 27,926 | 500 | 4 | payments | train | 50 accounts | local only (gitignored) |
| `ml/data/old_41_labels.csv` | 1,369 | 50 | 3 | labels | valid | 1 mules | local only (gitignored) |
| `ml/data/old_41_payments.csv` | 27,940 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_42_labels.csv` | 1,363 | 50 | 3 | labels | valid | 2 mules | local only (gitignored) |
| `ml/data/old_42_payments.csv` | 27,943 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_43_labels.csv` | 1,357 | 50 | 3 | labels | valid | 3 mules | local only (gitignored) |
| `ml/data/old_43_payments.csv` | 27,962 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_44_labels.csv` | 1,339 | 50 | 3 | labels | valid | 6 mules | local only (gitignored) |
| `ml/data/old_44_payments.csv` | 27,928 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_45_labels.csv` | 1,351 | 50 | 3 | labels | valid | 4 mules | local only (gitignored) |
| `ml/data/old_45_payments.csv` | 27,906 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_46_labels.csv` | 1,357 | 50 | 3 | labels | valid | 3 mules | local only (gitignored) |
| `ml/data/old_46_payments.csv` | 27,914 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_47_labels.csv` | 1,351 | 50 | 3 | labels | valid | 4 mules | local only (gitignored) |
| `ml/data/old_47_payments.csv` | 27,938 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_48_labels.csv` | 1,363 | 50 | 3 | labels | valid | 2 mules | local only (gitignored) |
| `ml/data/old_48_payments.csv` | 27,928 | 500 | 4 | payments | valid | 50 accounts | local only (gitignored) |
| `ml/data/old_49_labels.csv` | 1,369 | 50 | 3 | labels | test | 1 mules | tracked |
| `ml/data/old_49_payments.csv` | 27,929 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_50_labels.csv` | 1,357 | 50 | 3 | labels | test | 3 mules | tracked |
| `ml/data/old_50_payments.csv` | 27,939 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_51_labels.csv` | 1,363 | 50 | 3 | labels | test | 2 mules | tracked |
| `ml/data/old_51_payments.csv` | 27,918 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_52_labels.csv` | 1,357 | 50 | 3 | labels | test | 3 mules | tracked |
| `ml/data/old_52_payments.csv` | 27,922 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_53_labels.csv` | 1,357 | 50 | 3 | labels | test | 3 mules | tracked |
| `ml/data/old_53_payments.csv` | 27,944 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_54_labels.csv` | 1,363 | 50 | 3 | labels | test | 2 mules | tracked |
| `ml/data/old_54_payments.csv` | 27,941 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_55_labels.csv` | 1,369 | 50 | 3 | labels | test | 1 mules | tracked |
| `ml/data/old_55_payments.csv` | 27,931 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_56_labels.csv` | 1,339 | 50 | 3 | labels | test | 6 mules | tracked |
| `ml/data/old_56_payments.csv` | 27,943 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_57_labels.csv` | 1,351 | 50 | 3 | labels | test | 4 mules | tracked |
| `ml/data/old_57_payments.csv` | 27,934 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_58_labels.csv` | 1,351 | 50 | 3 | labels | test | 4 mules | tracked |
| `ml/data/old_58_payments.csv` | 27,951 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_59_labels.csv` | 1,357 | 50 | 3 | labels | test | 3 mules | tracked |
| `ml/data/old_59_payments.csv` | 27,915 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/old_60_labels.csv` | 1,351 | 50 | 3 | labels | test | 4 mules | tracked |
| `ml/data/old_60_payments.csv` | 27,918 | 500 | 4 | payments | test | 50 accounts | tracked |
| `ml/data/orig_1_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_1_payments.csv` | 45,784 | 834 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_2_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_2_payments.csv` | 45,903 | 836 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_3_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_3_payments.csv` | 45,878 | 836 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_4_labels.csv` | 2,724 | 100 | 3 | labels | train | 9 mules | local only (gitignored) |
| `ml/data/orig_4_payments.csv` | 45,739 | 833 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_5_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_5_payments.csv` | 45,835 | 835 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_6_labels.csv` | 2,724 | 100 | 3 | labels | train | 9 mules | local only (gitignored) |
| `ml/data/orig_6_payments.csv` | 45,772 | 834 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_7_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_7_payments.csv` | 45,775 | 834 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_8_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_8_payments.csv` | 45,852 | 835 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_9_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_9_payments.csv` | 45,893 | 836 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_10_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_10_payments.csv` | 45,774 | 834 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_11_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_11_payments.csv` | 45,903 | 836 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_12_labels.csv` | 2,724 | 100 | 3 | labels | train | 9 mules | local only (gitignored) |
| `ml/data/orig_12_payments.csv` | 45,798 | 834 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_13_labels.csv` | 2,722 | 100 | 3 | labels | train | 10 mules | local only (gitignored) |
| `ml/data/orig_13_payments.csv` | 45,902 | 836 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_14_labels.csv` | 2,724 | 100 | 3 | labels | train | 9 mules | local only (gitignored) |
| `ml/data/orig_14_payments.csv` | 45,848 | 835 | 4 | payments | train | 100 accounts | local only (gitignored) |
| `ml/data/orig_15_labels.csv` | 2,722 | 100 | 3 | labels | valid | 10 mules | local only (gitignored) |
| `ml/data/orig_15_payments.csv` | 45,719 | 833 | 4 | payments | valid | 100 accounts | local only (gitignored) |
| `ml/data/orig_16_labels.csv` | 2,722 | 100 | 3 | labels | valid | 10 mules | local only (gitignored) |
| `ml/data/orig_16_payments.csv` | 45,777 | 834 | 4 | payments | valid | 100 accounts | local only (gitignored) |
| `ml/data/orig_17_labels.csv` | 2,722 | 100 | 3 | labels | test | 10 mules | tracked |
| `ml/data/orig_17_payments.csv` | 45,840 | 835 | 4 | payments | test | 100 accounts | tracked |
| `ml/data/orig_18_labels.csv` | 2,724 | 100 | 3 | labels | test | 9 mules | tracked |
| `ml/data/orig_18_payments.csv` | 45,896 | 836 | 4 | payments | test | 100 accounts | tracked |
| `ml/data/orig_19_labels.csv` | 2,724 | 100 | 3 | labels | test | 9 mules | tracked |
| `ml/data/orig_19_payments.csv` | 45,849 | 835 | 4 | payments | test | 100 accounts | tracked |
| `ml/data/orig_20_labels.csv` | 2,722 | 100 | 3 | labels | test | 10 mules | tracked |
| `ml/data/orig_20_payments.csv` | 45,760 | 834 | 4 | payments | test | 100 accounts | tracked |
| `ml/data/world_1_labels.csv` | 53,401 | 3,000 | 3 | labels | train | 150 mules | local only (gitignored) |
| `ml/data/world_1_payments.csv` | 2,170,906 | 40,654 | 4 | payments | train | 3000 accounts | local only (gitignored) |
| `ml/data/world_2_labels.csv` | 53,278 | 3,000 | 3 | labels | train | 150 mules | local only (gitignored) |
| `ml/data/world_2_payments.csv` | 2,184,953 | 40,917 | 4 | payments | train | 3000 accounts | local only (gitignored) |
| `ml/data/world_3_labels.csv` | 53,524 | 3,000 | 3 | labels | train | 150 mules | local only (gitignored) |
| `ml/data/world_3_payments.csv` | 2,172,857 | 40,697 | 4 | payments | train | 3000 accounts | local only (gitignored) |
| `ml/data/world_4_labels.csv` | 53,442 | 3,000 | 3 | labels | valid | 150 mules | local only (gitignored) |
| `ml/data/world_4_payments.csv` | 2,179,491 | 40,815 | 4 | payments | valid | 3000 accounts | local only (gitignored) |
| `ml/data/world_11_labels.csv` | 53,442 | 3,000 | 3 | labels | test | 150 mules | local only (gitignored) |
| `ml/data/world_11_payments.csv` | 2,199,611 | 41,189 | 4 | payments | test | 3000 accounts | local only (gitignored) |
| `ml/data/world_12_labels.csv` | 53,360 | 3,000 | 3 | labels | test | 150 mules | local only (gitignored) |
| `ml/data/world_12_payments.csv` | 2,176,925 | 40,770 | 4 | payments | test | 3000 accounts | local only (gitignored) |

## Appendix B — result and evaluation CSVs (verified counts)
Rows exclude the header. The `test-results/csv/` files are byte-different copies (BOM) of the `test-results/ml_*.csv` originals; `ml_by_account_kind.csv` is the copy of `ml_by_role.csv`.

| Path | Bytes | Rows (excl. header) | Cols | Header |
|---|---:|---:|---:|---|
| `ml/evaluation_metrics.csv` | 607 | 8 | 8 | Model, Precision, Recall, F1, PR-AUC, ROC-AUC, Cut-off, ms per 1,000 accounts |
| `test-results/ml_scores.csv` | 973 | 9 | 13 | Model, Data, Accounts, Mules, Precision, Recall, F1, Accuracy, PR-AUC, ROC-AUC, False alarm rate, Cut-off, ms per 1,000 accounts |
| `test-results/ml_confusion.csv` | 475 | 8 | 6 | Model, Data, Mules caught (TP), False alarms (FP), Mules missed (FN), Correctly cleared (TN) |
| `test-results/ml_by_role.csv` | 492 | 17 | 4 | Kind of account, Is mule, Accounts, Flagged % |
| `test-results/ml_features.csv` | 455 | 19 | 2 | Feature, Importance (drop in PR-AUC when shuffled) |
| `test-results/checks-ml.csv` | 605 | 1 | 8 | Suite, Check, Command, Result, Exit code, Seconds, Finished (UTC), Output (last lines) |
| `test-results/csv/ml_scores.csv` | 976 | 9 | 13 | Model, Data, Accounts, Mules, Precision, Recall, F1, Accuracy, PR-AUC, ROC-AUC, False alarm rate, Cut-off, ms per 1,000 accounts |
| `test-results/csv/ml_confusion.csv` | 478 | 8 | 6 | Model, Data, Mules caught (TP), False alarms (FP), Mules missed (FN), Correctly cleared (TN) |
| `test-results/csv/ml_by_account_kind.csv` | 495 | 17 | 4 | Kind of account, Is mule, Accounts, Flagged % |
| `test-results/csv/ml_features.csv` | 458 | 19 | 2 | Feature, Importance (drop in PR-AUC when shuffled) |
| `test-results/csv/ml_tests.csv` | 2,229 | 33 | 5 | Group, Test, Result, Seconds, Failure message |

## Appendix C — how this audit was done, and its limits
- Read-only. Files were read as text; CSVs were counted with a stdlib-only script that wrote only to a scratch folder outside the repo. No data rows are reproduced here.
- `ml/models/mule_model.joblib` was **not deserialized** (pickle files can run code). It was inspected only by file size, SHA-256 and a byte scan for library names.
- Nothing was retrained, re-run, downloaded or installed. Metrics come from files already saved (`ml/evaluation_metrics.csv`, `ml/models/model_info.json`, `test-results/ml_*.csv`). Split sizes were recomputed from the label files.
- Not searched: anything outside this repo (cloud drives, other machines). Kaggle notebooks were exported into `ml/external/rbih_kaggle/` on 2026-12-17. "Not found" means not found in the repo, its git history and the local `ml/` virtual environment.
- Not verified: the exact command used for the 2026-12-10 run (reconstructed from timestamps and `ml/train.py`), completed Gradient Boosting iterations, validation-split metrics, and the Kaggle runs beyond what the exported notebook outputs show.

## Time-based comparison (17 Dec 2026, `ml/compare.py`)

The numbers above split by *world*: the test accounts come from worlds the model never saw, but their whole history is visible. This run also cuts every world in *time*. Models learn from the first 60% of each training world's payments and are scored on accounts built from only the later payments of unseen worlds. That is the stricter test, and the one to quote.

| Model (time split, 6,984 test accounts, 374 mules) | Precision | Recall | F1 | PR-AUC | ROC-AUC | Recall at the High cut-off (precision >= 0.90 on validation) |
|---|---|---|---|---|---|---|
| Random Forest (the live model's recipe) | 0.722 | 0.361 | 0.481 | 0.436 | 0.735 | 0.246 |
| XGBoost | 0.724 | 0.329 | 0.452 | 0.420 | 0.709 | 0.283 |
| Isolation Forest (no labels) | 0.126 | 0.112 | 0.119 | 0.110 | 0.579 | 0.021 |

- **PR-AUC falls from 0.897 (by world) to 0.436 (by time).** The by-world number overstates how well the model would do on later payments. Quote the time-split figure.
- **XGBoost does not replace the Random Forest.** The plan's rule needs PR-AUC at least 0.01 higher; it is 0.016 lower. It is faster (2.9 ms per account), and a little better at the High cut-off, but that does not meet the rule.
- **Isolation Forest is weak here.** On accounts active for 7 days or less it flagged none of the 21 mules the Random Forest missed. It is not added to the score.
- Caveat: a later-period account is described only by its later payments, which is a harder task than the live app's, where the window keeps recent history. The gap between the two numbers is partly that, so treat it as a lower bound for the live setup, not a measurement of it.
- All data is synthetic and self-labelled; none of this is real-bank performance. The RBIH run was done on Kaggle (see the Kaggle RBIH section at the end); the IBM AMLworld and SAML-D runs of plan section 16 are not done (they need Kaggle downloads and terms accepted by a person).

Other Phase 4 additions: `/explain` and `contributions` on `/analyze-account` (SHAP from the live tree model, which add about 10 ms), `drift.py` (PSI against `models/reference.json`, served at `/drift`), `register.py` (fills `model_versions`).

## Kaggle RBIH NFPC Phase 2 runs (17 Dec 2026)

Audit export in `ml/external/rbih_kaggle/`: 8 original Kaggle notebooks with saved cell outputs, `metrics.csv`, `README.md`. No raw data, model binaries or credentials. These runs are separate from the local synthetic pipeline; do not compare the numbers.

**Dataset card.**
- Source: RBIH NFPC Phase 2, https://www.kaggle.com/datasets/abhyudayrbih/rbih-nfpc-phase-2. Kaggle describes it as a labelled **synthetic** dataset based on real-world mule patterns, not real customer data.
- Terms: CC BY-NC-SA 4.0 (attribution, non-commercial, share-alike).
- Version: Kaggle dataset-version ID 15028634. SHA-256 of the derived Step 1 feature table: `b03b2a351c9b49506310b958e2f31139d947cf1a4317be51e92e6d8d0a6aa8af` (not a hash of the raw data).
- Scan: all 396 transaction partitions, 397,875,323 rows. Kept positive-amount UPI credit and debit rows dated before 2025-01-01.
- Labels: positive = `is_mule=1` with `mule_flag_date` in [2025-01-01, 2025-07-01) UTC. Negative = `is_mule=0` with no flag date. Other labelled accounts were dropped, not treated as negative.
- Cohort: 92,247 accounts. Split by account ID, stratified, seed 42: train 64,572 (857 mules), validation 13,837 (184), test 13,838 (184).

**Results on the shared test split (13,838 accounts, 184 mules; base rate 1.33%).**

| Model | Status | PR-AUC | ROC-AUC | Precision | Recall | F1 | Mules in top 100 |
|---|---|---|---|---|---|---|---|
| Random Forest (9 features) | Verified trained | 0.107 | 0.632 | 0.213 | 0.250 | 0.230 | 26 |
| LightGBM | Verified trained | 0.109 | 0.671 | 0.183 | 0.234 | 0.205 | 24 |
| CatBoost | Verified trained | 0.103 | 0.672 | 0.197 | 0.217 | 0.207 | 23 |
| XGBoost (6 features) | Verified trained | 0.097 | 0.644 | 0.182 | 0.212 | 0.196 | not logged |
| MLP, no graph | Verified trained | 0.062 | not computed | 0.080 | 0.283 | 0.125 | 9 |
| GraphSAGE | Verified trained | 0.052 | 0.644 | 0.081 | 0.266 | 0.125 | 8 |
| HeteroGraphSAGE | Verified trained | 0.047 | not computed | 0.080 | 0.250 | 0.121 | 9 |
| Isolation Forest | Verified trained | 0.017 | 0.594 | 0.022 | 0.359 | 0.041 | 1 |
| RelGNN | Not trained | | | | | | |

**What the numbers say.**
- Random Forest at its validation-chosen threshold (0.538) alerts on 216 accounts and finds 46 mules: precision 21.3%, recall 25%. In the top 100 it finds 26 (precision 26%, recall 14.1%).
- No model gets near the plan's High-tier target of precision 0.90. Best PR-AUC is about 0.11, roughly 8 times the base rate. Ranking is weak.
- LightGBM ranks slightly better overall (PR-AUC 0.109 vs 0.107, ROC-AUC 0.671 vs 0.632); Random Forest wins only on top-100 and F1. With 184 test mules, a 2-mule gap is within noise.
- Graph models (GraphSAGE, HeteroGraphSAGE) did not beat tabular models or the no-graph MLP in this run.

**Limits.**
- One split reused across all experiments, and the best model was picked by looking at the test cohort. This is not independent validation.
- Folds separate account IDs, not dates, customers or graph components. Graph evaluations are transductive.
- Features come from before the cutoff and labels from after it, so no label leakage was found in the Step 1 and Step 2 code. The other notebooks were not re-run by me.
- Metrics are as recorded in the notebook outputs; I did not re-run any notebook.
- The demo still serves the separately trained local Random Forest, which is not any of these models.
