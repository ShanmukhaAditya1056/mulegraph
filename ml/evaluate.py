"""Score the committed model on the held-out test set and write the results.

  python evaluate.py [--out ../test-results]

Rebuilds exactly the test split train.py reported on (practice worlds 11-12,
generator sets 17-20, old generator sets 49-60; never used for training or for
choosing the model) and measures the committed model and the app's rule score.

Writes to --out:
  ml_scores.csv       precision, recall, F1, accuracy, PR-AUC, ROC-AUC and more, per model and data source
  ml_confusion.csv    true/false positives and negatives
  ml_by_role.csv      share of each kind of account the model flags
  ml_features.csv     how much each feature matters
Exits with code 1 if F1 < 0.85 or ROC-AUC < 0.95 on the full test set.
"""
import argparse
import csv
import json
import sys
import time
from pathlib import Path

import joblib
import numpy as np
from sklearn.metrics import (accuracy_score, average_precision_score, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score)

from features import FEATURES, rule_score
from train import both

HERE = Path(__file__).parent
MIN_F1 = 0.85
MIN_ROC_AUC = 0.95
RULE_CUT = 0.70  # the app's High tier


def measure(y, prob, cut):
    pred = prob >= cut
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {
        'Accounts': len(y), 'Mules': int(y.sum()),
        'Precision': precision_score(y, pred, zero_division=0),
        'Recall': recall_score(y, pred, zero_division=0),
        'F1': f1_score(y, pred, zero_division=0),
        'Accuracy': accuracy_score(y, pred),
        'PR-AUC': average_precision_score(y, prob),
        'ROC-AUC': roc_auc_score(y, prob),
        'False alarm rate': fp / (fp + tn) if fp + tn else 0.0,
        'Cut-off': cut,
        'TP': int(tp), 'FP': int(fp), 'FN': int(fn), 'TN': int(tn),
    }


def write_csv(path, rows):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        for r in rows:
            w.writerow({k: round(v, 4) if isinstance(v, float) else v for k, v in r.items()})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', default=str(HERE.parent / 'test-results'))
    out = Path(parser.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)

    info = json.loads((HERE / 'models' / 'model_info.json').read_text())
    model = joblib.load(HERE / 'models' / 'mule_model.joblib')
    cut = info['cutoff']

    print('Rebuilding the held-out test set...')
    X, y, role = both('test')
    y = y.values
    source = np.select(
        [role.str.startswith('gen_').values, role.str.startswith('old_').values],
        ['Current generator', 'Old generator'], default='Practice worlds')

    t0 = time.perf_counter()
    prob = model.predict_proba(X[FEATURES])[:, 1]
    ms_per_1000 = (time.perf_counter() - t0) * 1000 / len(X) * 1000
    rule = (rule_score(X) / 100).values

    scores, confusion = [], []
    for name, p, c in [(info['model'], prob, cut), ('Rule score (High = 70+)', rule, RULE_CUT)]:
        for subset in ['All test data', 'Practice worlds', 'Current generator', 'Old generator']:
            mask = np.ones(len(y), bool) if subset == 'All test data' else source == subset
            m = measure(y[mask], p[mask], c)
            row = {'Model': name, 'Data': subset, **{k: v for k, v in m.items() if k not in ('TP', 'FP', 'FN', 'TN')}}
            if name == info['model'] and subset == 'All test data':
                row['ms per 1,000 accounts'] = ms_per_1000
            scores.append(row)
            confusion.append({'Model': name, 'Data': subset, 'Mules caught (TP)': m['TP'],
                              'False alarms (FP)': m['FP'], 'Mules missed (FN)': m['FN'],
                              'Correctly cleared (TN)': m['TN']})

    # Baseline from the training run (it needs the training data, which is not in git).
    baseline_file = HERE / 'evaluation_metrics.csv'
    if baseline_file.exists():
        with open(baseline_file, encoding='utf-8') as f:
            for r in csv.DictReader(f):
                if r['Model'] == 'Logistic Regression':
                    scores.append({'Model': 'Logistic Regression (baseline, from training run)', 'Data': 'All test data',
                                   **{k: float(r[k]) for k in ('Precision', 'Recall', 'F1', 'PR-AUC', 'ROC-AUC', 'Cut-off')}})

    columns = list(scores[0].keys()) + ['ms per 1,000 accounts']
    scores = [{c: r.get(c, '') for c in dict.fromkeys(columns)} for r in scores]
    write_csv(out / 'ml_scores.csv', scores)
    write_csv(out / 'ml_confusion.csv', confusion)

    flagged = prob >= cut
    by_role = []
    for r in sorted(set(role)):
        mask = (role == r).values
        by_role.append({'Kind of account': r, 'Is mule': 'yes' if y[mask].mean() >= 0.5 else 'no',
                        'Accounts': int(mask.sum()), 'Flagged %': round(100 * flagged[mask].mean(), 1)})
    write_csv(out / 'ml_by_role.csv', by_role)
    write_csv(out / 'ml_features.csv', [{'Feature': k, 'Importance (drop in PR-AUC when shuffled)': v}
                                        for k, v in info['feature_importance'].items()])

    overall = scores[0]
    print(f"{info['model']}: F1 {overall['F1']:.3f}, ROC-AUC {overall['ROC-AUC']:.3f}, "
          f"precision {overall['Precision']:.3f}, recall {overall['Recall']:.3f} on {overall['Accounts']:,} accounts")
    ok = overall['F1'] >= MIN_F1 and overall['ROC-AUC'] >= MIN_ROC_AUC
    print('PASS' if ok else f'FAIL: needs F1 >= {MIN_F1} and ROC-AUC >= {MIN_ROC_AUC}')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
