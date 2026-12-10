"""Train the mule model on labelled practice data and measure it honestly.

  python train.py

- Two kinds of labelled data: practice worlds (simulate.py, 3,000 accounts each) and
  sets from the project's own generator (export_original_worlds.py, 100 accounts
  each, the generator that filled the live database; run that script first).
  The earlier committed generator version is included too (old_*), as the live data
  contains payments from both versions.
- Train on practice 1-3, generator 1-14, old 1-40; choose the model and cut-off on
  practice 4, generator 15-16, old 41-48; report on practice 11-12, generator 17-20
  and old 49-60, never seen before.
- The app's rule score is measured the same way, as a baseline.
- Writes models/mule_model.joblib, models/model_info.json, evaluation_metrics.csv
  and the practice data under data/.
"""
import json
import time
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from features import FEATURES, build_features, rule_score
from simulate import make_world

HERE = Path(__file__).parent
PRACTICE = {'train': [1, 2, 3], 'valid': [4], 'test': [11, 12]}
GENERATOR = {'train': range(1, 15), 'valid': [15, 16], 'test': range(17, 21)}
OLD_GENERATOR = {'train': range(1, 41), 'valid': range(41, 49), 'test': range(49, 61)}


def practice(seed):
    tx, y, role = make_world(seed)
    (HERE / 'data').mkdir(exist_ok=True)
    tx.to_csv(HERE / 'data' / f'world_{seed}_payments.csv', index=False)
    pd.DataFrame({'is_mule': y, 'role': role}).rename_axis('account_id').to_csv(HERE / 'data' / f'world_{seed}_labels.csv')
    return tx, y, role


def generator(seed):
    tx = pd.read_csv(HERE / 'data' / f'orig_{seed}_payments.csv')
    labels = pd.read_csv(HERE / 'data' / f'orig_{seed}_labels.csv', index_col='account_id')
    return tx, labels['is_mule'], 'gen_' + labels['role']


def old_generator(seed):
    tx = pd.read_csv(HERE / 'data' / f'old_{seed}_payments.csv')
    labels = pd.read_csv(HERE / 'data' / f'old_{seed}_labels.csv', index_col='account_id')
    return tx, labels['is_mule'], 'old_' + labels['role']


def load(source, seeds):
    feats, labels, roles = [], [], []
    for seed in seeds:
        tx, y, role = source(seed)
        f = build_features(tx)  # per world, so network features stay within it
        feats.append(f)
        labels.append(y.reindex(f.index).fillna(0).astype(int))
        roles.append(role.reindex(f.index).fillna('user'))
    X, y = pd.concat(feats), pd.concat(labels)
    print(f'  {source.__name__} {list(seeds)}: {len(X):,} accounts, {int(y.sum())} mules')
    return X, y, pd.concat(roles)


def both(split):
    parts = [load(practice, PRACTICE[split]), load(generator, GENERATOR[split]), load(old_generator, OLD_GENERATOR[split])]
    return tuple(pd.concat(p) for p in zip(*parts))


def scores(y, prob, cut):
    pred = prob >= cut
    return {
        'Precision': precision_score(y, pred, zero_division=0),
        'Recall': recall_score(y, pred),
        'F1': f1_score(y, pred),
        'PR-AUC': average_precision_score(y, prob),
        'ROC-AUC': roc_auc_score(y, prob),
    }


def best_cut(y, prob):
    cuts = np.unique(np.round(prob, 3))
    return float(max(cuts, key=lambda c: f1_score(y, prob >= c)))


def main():
    print('Loading labelled data...')
    Xtr, ytr, _ = both('train')
    Xva, yva, _ = both('valid')
    Xte, yte, rte = both('test')
    gen_test = rte.str.startswith(('gen_', 'old_')).values  # test accounts from the project's own generator (both versions)

    candidates = {
        'Logistic Regression': make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000, class_weight='balanced')),
        'Random Forest': RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight='balanced', n_jobs=-1, random_state=0),
        'Gradient Boosting': HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, class_weight='balanced', random_state=0),
    }

    rows, fitted = {}, {}
    for name, model in candidates.items():
        model.fit(Xtr[FEATURES], ytr)
        cut = best_cut(yva, model.predict_proba(Xva[FEATURES])[:, 1])
        t0 = time.perf_counter()
        prob = model.predict_proba(Xte[FEATURES])[:, 1]
        ms_per_1000 = (time.perf_counter() - t0) * 1000 / len(Xte) * 1000
        rows[name] = {**scores(yte, prob, cut), 'Cut-off': cut, 'ms per 1,000 accounts': ms_per_1000}
        rows[f'{name}, generator data only'] = {**scores(yte[gen_test], prob[gen_test], cut), 'Cut-off': cut}
        fitted[name] = (model, cut, prob)
        print(f'  {name}: PR-AUC {rows[name]["PR-AUC"]:.3f}, F1 {rows[name]["F1"]:.3f}')

    # The app's rule score, judged the same way (High = 70+).
    rs = (rule_score(Xte) / 100).values
    rows['Rule score (High = 70+)'] = {**scores(yte, rs, 0.70), 'Cut-off': 0.70}
    rows['Rule score, generator data only'] = {**scores(yte[gen_test], rs[gen_test], 0.70), 'Cut-off': 0.70}

    # Pick the model by validation PR-AUC, not test, so the test numbers stay honest.
    best = max(candidates, key=lambda n: average_precision_score(yva, fitted[n][0].predict_proba(Xva[FEATURES])[:, 1]))
    model, cut, prob = fitted[best]

    metrics = pd.DataFrame(rows).T.round(3)
    metrics.to_csv(HERE / 'evaluation_metrics.csv', index_label='Model')

    pred = prob >= cut
    by_role = pd.DataFrame({'role': rte.values, 'flagged': pred, 'mule': yte.values}).groupby('role').agg(
        accounts=('flagged', 'size'), flagged=('flagged', 'mean'))
    by_role['flagged'] = (by_role['flagged'] * 100).round(1)

    # How much each feature matters: drop in validation PR-AUC when it is shuffled.
    imp = permutation_importance(model, Xva[FEATURES], yva, scoring='average_precision', n_repeats=5, random_state=0)
    importance = dict(sorted(zip(FEATURES, np.maximum(imp.importances_mean, 0).round(4)), key=lambda kv: -kv[1]))

    (HERE / 'models').mkdir(exist_ok=True)
    joblib.dump(model, HERE / 'models' / 'mule_model.joblib')
    info = {
        'model': best,
        'cutoff': cut,
        'features': FEATURES,
        'trained_at': datetime.now().isoformat(timespec='seconds'),
        'train_accounts': int(len(Xtr)), 'train_mules': int(ytr.sum()),
        'test_accounts': int(len(Xte)), 'test_mules': int(yte.sum()),
        'test_metrics': {k: round(float(v), 3) for k, v in rows[best].items()},
        'test_metrics_generator_data': {k: round(float(v), 3) for k, v in rows[f'{best}, generator data only'].items()},
        'flagged_percent_by_role': by_role['flagged'].to_dict(),
        'feature_importance': {k: float(v) for k, v in importance.items()},
    }
    (HERE / 'models' / 'model_info.json').write_text(json.dumps(info, indent=2))

    print('\nResults on held-out worlds (never seen in training):')
    print(metrics.to_string())
    print(f'\nChosen: {best}, cut-off {cut:.3f}')
    print('\nMost important features:', ', '.join(f'{k} {v:.3f}' for k, v in list(importance.items())[:8]))
    print('\nShare of each kind of account the chosen model flags (test worlds):')
    print(by_role.to_string())


if __name__ == '__main__':
    main()
