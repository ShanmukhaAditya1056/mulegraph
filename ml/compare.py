"""Compare Random Forest, XGBoost and Isolation Forest on a time-based split (MULEGRAPH_2.0_PLAN.md, section 9).

  python compare.py

train.py splits by world. Here every world is also cut in time: models learn from each world's early
payments (60%) and are judged on accounts seen in the later payments of worlds they never saw. That
is the number to quote: later period AND new accounts.

  train   early payments of the training worlds
  valid   later payments of the validation worlds (picks the cut-offs)
  test    later payments of the test worlds, never used for anything else

Writes evaluation_time_split.csv and models/comparison.json (which model wins, by the plan's rule:
XGBoost replaces the Random Forest only if PR-AUC is at least 0.01 higher and one account scores in 50 ms or less).
The two candidates are saved under models/registry/ so an Admin can promote one (register.py lists them).
Nothing here changes the live model; promotion is a separate, deliberate step.
"""
import json
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, f1_score, precision_recall_curve, precision_score, recall_score, roc_auc_score
from xgboost import XGBClassifier

import registry
from features import FEATURES, build_features
from train import GENERATOR, OLD_GENERATOR, PRACTICE, generator, old_generator, practice

HERE = Path(__file__).parent
EARLY = 0.6              # share of each world's time span that counts as "earlier"
HIGH_PRECISION = 0.90    # the High tier's precision target
YOUNG_HOURS = 24 * 7     # "new account": all its activity within a week
XGB_MIN_GAIN = 0.01
MAX_MS_PER_ACCOUNT = 50


def world_features(source, seed, part):
    """Features of one world from its early payments (as_of the cut) or its later payments only."""
    tx, y, _ = source(seed)
    ts = pd.to_datetime(tx['timestamp'])
    cut = ts.min() + (ts.max() - ts.min()) * EARLY
    feats = build_features(tx, as_of=cut) if part == 'early' else build_features(tx[ts > cut])
    return feats, y.reindex(feats.index).fillna(0).astype(int)


def load(split, part):
    pieces = []
    for source, seeds in [(practice, PRACTICE[split]), (generator, GENERATOR[split]), (old_generator, OLD_GENERATOR[split])]:
        pieces += [world_features(source, s, part) for s in seeds]
    X, y = pd.concat([p[0] for p in pieces]), pd.concat([p[1] for p in pieces])
    print(f'  {split} ({part}): {len(X):,} accounts, {int(y.sum())} mules')
    return X, y


def tuned_cut(y, prob):
    """The cut-off that maximises F1 on validation, and the lowest one that keeps precision at the High-tier target."""
    p, r, t = precision_recall_curve(y, prob)
    f1 = 2 * p[:-1] * r[:-1] / np.maximum(p[:-1] + r[:-1], 1e-9)
    best = float(t[int(np.argmax(f1))])
    ok = np.where(p[:-1] >= HIGH_PRECISION)[0]
    return best, float(t[ok[0]]) if len(ok) else 1.0


def measure(y, prob, cut, high_cut):
    pred = prob >= cut
    high = prob >= high_cut
    return {
        'Accounts': len(y), 'Mules': int(y.sum()),
        'Precision': precision_score(y, pred, zero_division=0), 'Recall': recall_score(y, pred), 'F1': f1_score(y, pred),
        'PR-AUC': average_precision_score(y, prob), 'ROC-AUC': roc_auc_score(y, prob),
        'Cut-off': cut, 'High cut-off (precision >= 0.90 on validation)': high_cut,
        'Recall at High cut-off': recall_score(y, high), 'Precision at High cut-off': precision_score(y, high, zero_division=0),
    }


def ms_per_account(model, X):
    one = X[FEATURES].iloc[[0]]
    model.predict_proba(one)
    t0 = time.perf_counter()
    for _ in range(20):
        model.predict_proba(one)
    return (time.perf_counter() - t0) * 1000 / 20


def main():
    print('Building time-split features...')
    Xtr, ytr = load('train', 'early')
    Xva, yva = load('valid', 'later')
    Xte, yte = load('test', 'later')
    young = (Xte['lifetime_hours'] <= YOUNG_HOURS).values

    rf = RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight='balanced', n_jobs=-1, random_state=0)
    xgb = XGBClassifier(n_estimators=300, learning_rate=0.05, max_depth=5, subsample=0.8, colsample_bytree=0.8,
                        scale_pos_weight=float((ytr == 0).sum() / max(ytr.sum(), 1)), eval_metric='aucpr', n_jobs=1, random_state=0)
    iso = IsolationForest(n_estimators=300, contamination='auto', random_state=0, n_jobs=-1)

    rows, probs = {}, {}
    for name, model in [('Random Forest', rf), ('XGBoost', xgb)]:
        model.fit(Xtr[FEATURES], ytr)
        pv, pt = model.predict_proba(Xva[FEATURES])[:, 1], model.predict_proba(Xte[FEATURES])[:, 1]
        cut, high = tuned_cut(yva, pv)
        rows[name] = {**measure(yte, pt, cut, high), 'ms per account': ms_per_account(model, Xte)}
        rows[f'{name}, new accounts (active <= 7 days)'] = measure(yte[young], pt[young], cut, high)
        probs[name] = pt

    # Isolation Forest needs no labels: it scores how unusual an account is. Scores are mapped to 0..1 by the validation range.
    iso.fit(Xtr[FEATURES])
    sv, st = -iso.score_samples(Xva[FEATURES]), -iso.score_samples(Xte[FEATURES])
    lo, hi = float(sv.min()), float(sv.max())
    sv, st = (sv - lo) / (hi - lo), np.clip((st - lo) / (hi - lo), 0, 1)
    cut, high = tuned_cut(yva, sv)
    rows['Isolation Forest (no labels)'] = measure(yte, st, cut, high)
    rows['Isolation Forest, new accounts (active <= 7 days)'] = measure(yte[young], st[young], cut, high)

    # Isolation Forest as a second opinion for new accounts: a mule the forest misses but that looks very unusual.
    rf_cut = rows['Random Forest']['Cut-off']
    missed = (probs['Random Forest'] < rf_cut) & young & (yte.values == 1)
    rescued = missed & (st >= high)
    rows['Isolation Forest adds, new accounts'] = {'Mules the Random Forest missed': int(missed.sum()), 'of them the Isolation Forest flags High': int(rescued.sum())}

    table = pd.DataFrame(rows).T
    table.round(3).to_csv(HERE / 'evaluation_time_split.csv', index_label='Model')

    gain = rows['XGBoost']['PR-AUC'] - rows['Random Forest']['PR-AUC']
    xgb_wins = bool(gain >= XGB_MIN_GAIN and rows['XGBoost']['ms per account'] <= MAX_MS_PER_ACCOUNT)
    decision = {
        'compared_at': datetime.now().isoformat(timespec='seconds'),
        'split': f'time-based: first {int(EARLY * 100)}% of each world to train, the rest to test, on worlds never seen',
        'test_accounts': int(len(Xte)), 'test_mules': int(yte.sum()),
        'pr_auc': {k: round(rows[k]['PR-AUC'], 3) for k in ('Random Forest', 'XGBoost', 'Isolation Forest (no labels)')},
        'xgboost_gain_over_random_forest': round(gain, 3),
        'xgboost_ms_per_account': round(rows['XGBoost']['ms per account'], 1),
        'rule': f'XGBoost replaces the Random Forest only if PR-AUC is at least {XGB_MIN_GAIN} higher and one account scores in {MAX_MS_PER_ACCOUNT} ms or less',
        'xgboost_wins': xgb_wins,
        'recommended': 'XGBoost' if xgb_wins else 'Random Forest',
    }
    (HERE / 'models').mkdir(exist_ok=True)
    (HERE / 'models' / 'comparison.json').write_text(json.dumps(decision, indent=2))

    for name, model in [('Random Forest', rf), ('XGBoost', xgb)]:
        imp = permutation_importance(model, Xva[FEATURES], yva, scoring='average_precision', n_repeats=5, random_state=0)
        importance = sorted(zip(FEATURES, np.maximum(imp.importances_mean, 0).round(4)), key=lambda kv: -kv[1])
        r = rows[name]
        saved = registry.save(model, {
            'model': name, 'cutoff': round(r['Cut-off'], 3), 'features': FEATURES, 'trained_at': decision['compared_at'],
            'split': decision['split'], 'train_accounts': int(len(Xtr)), 'train_mules': int(ytr.sum()),
            'test_accounts': int(len(Xte)), 'test_mules': int(yte.sum()),
            'test_metrics': {**{k: round(float(r[k]), 3) for k in ('Precision', 'Recall', 'F1', 'PR-AUC', 'ROC-AUC', 'Cut-off')},
                             'ms per 1,000 accounts': round(float(r['ms per account']) * 1000, 3)},
            'feature_importance': {k: float(v) for k, v in importance},
        })
        print('Saved', saved)
    print('\n' + table.drop(columns=['Mules the Random Forest missed', 'of them the Isolation Forest flags High'], errors='ignore')
          .loc[lambda t: t['PR-AUC'].notna()][['Precision', 'Recall', 'F1', 'PR-AUC', 'ROC-AUC', 'Recall at High cut-off', 'Precision at High cut-off']].round(3).to_string())
    print('\n', rows['Isolation Forest adds, new accounts'])
    print('\nDecision:', json.dumps(decision, indent=2))


if __name__ == '__main__':
    main()
