# RBIH Kaggle audit export

Source: RBIH NFPC Phase 2 (https://www.kaggle.com/datasets/abhyudayrbih/rbih-nfpc-phase-2). Kaggle's dataset description identifies it as a **labeled synthetic dataset based on real-world mule patterns**, not real customer transaction data. Kaggle displays CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/): attribution, noncommercial use and share-alike for shared adaptations, with changes indicated. No raw dataset is included here.
Pinned Kaggle dataset-version record: 15028634 (embedded in Step 1 and Step 3 notebook metadata; this is the internal version ID, not the display version number).
Derived Step 1 feature table SHA-256 recorded by Step 2: b03b2a351c9b49506310b958e2f31139d947cf1a4317be51e92e6d8d0a6aa8af. This is not a hash of the full raw dataset.

## Cohort and split
Step 1 scanned all 396 primary transaction partitions (397,875,323 rows), not a random transaction sample. It kept positive-amount UPI credit/debit records from before 2025-01-01 for account aggregates and joined publisher training labels. Later behavioral/graph features used the pre-cutoff November–December 2024 window.
From 96,091 labeled accounts, Step 2 kept accounts with at least one eligible pre-cutoff UPI transaction. Positive = publisher is_mule=1 plus mule_flag_date in [2025-01-01, 2025-07-01) UTC. Negative = publisher is_mule=0 plus no flag date. Unlabeled accounts and positive labels outside the outcome window (or without valid dates) were not treated as negative.
92,247 retained unique accounts, sorted by account ID and stratified by label into 70%/15%/15% with seed 42. Train: 64,572 (857 mules); validation: 13,837 (184); test: 13,838 (184). These are account-ID splits using the same outcome dates, not chronological folds, and not grouped by customer or graph component.

## Metrics
CSV blanks are not recorded by the original run. XGBoost top 100 was not logged for the six-feature test run (26/100 for a later XGBoost experiment is a validation result). V9 did not compute either ROC-AUC. RelGNN was not trained. AP means sklearn average precision, not trapezoidal PR area.
Threshold metrics are separate from top 100. The nine-feature Random Forest finds 26/100 (precision 26%, recall 26/184=14.13%) at the fixed review budget. At its validation-selected threshold 0.5381835857 it alerts on 216 accounts and finds 46 mules: precision 21.30%, recall 25%, F1 23.00%. Neither precision reaches the plan's 90% High-tier target. This split was reused across experiments; it is not independent external validation. Graph evaluations are transductive.

## Originals with saved cell outputs
Each ipynb is a separate Kaggle export, not a stitched notebook. Step 1 is preprocessing; Step 2 creates the split; Step 3 versions 2, 3, 4, 5, 7 and 9 contain the eight trained model types (V9 includes the MLP control). Notebook version IDs: V2 383395116, V3 383402570, V4 383403680, V5 383403855, V7 383408309, V9 383556180. No credentials, raw parquet, or model binaries are included.

