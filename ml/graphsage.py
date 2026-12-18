"""GraphSAGE on the payment graph, judged on the same time-based split as compare.py
(MULEGRAPH_2.0_PLAN.md, section 5.5: "kept only if it adds measurable value").

  python graphsage.py

Two mean-aggregator layers (Hamilton et al., 2017), written in numpy so the project needs no deep
learning library. Each account starts from the same 19 features the tree models use; a layer joins an
account's own vector with the mean of those who pay it and the mean of those it pays. Full
neighbourhoods are used (the worlds are small), so there is no sampling step.

Writes models/graphsage.json. It never changes the live model.
"""
import json
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.metrics import average_precision_score, roc_auc_score

from compare import EARLY, measure, tuned_cut
from features import FEATURES, build_features
from train import GENERATOR, OLD_GENERATOR, PRACTICE, generator, old_generator, practice

HERE = Path(__file__).parent
HIDDEN = 32
EPOCHS = 300
SEEDS = (0, 1, 2)
MIN_GAIN = 0.01


def world(source, seed, part):
    """One world's features, labels and its two neighbour-mean matrices (who pays me, whom I pay)."""
    tx, y, _ = source(seed)
    ts = pd.to_datetime(tx['timestamp'])
    cut = ts.min() + (ts.max() - ts.min()) * EARLY
    tx = tx[ts <= cut] if part == 'early' else tx[ts > cut]
    X = build_features(tx)
    y = y.reindex(X.index).fillna(0).astype(int)
    s, r = X.index.get_indexer(tx['sender_id']), X.index.get_indexer(tx['receiver_id'])
    n = len(X)
    pays = sp.csr_matrix((np.ones(len(tx)), (s, r)), shape=(n, n))
    pays.data[:] = 1  # one edge per pair of accounts, however often they pay

    def mean(a):
        deg = np.asarray(a.sum(axis=1)).ravel()
        return sp.diags(1 / np.maximum(deg, 1)) @ a

    return X[FEATURES].to_numpy(float), y.to_numpy(), mean(pays.T.tocsr()), mean(pays)


def load(split, part):
    """All worlds of a split as one graph with no edges between worlds."""
    parts = []
    for source, seeds in [(practice, PRACTICE[split]), (generator, GENERATOR[split]), (old_generator, OLD_GENERATOR[split])]:
        parts += [world(source, s, part) for s in seeds]
    X, y, payers, payees = zip(*parts)
    out = np.vstack(X), np.concatenate(y), sp.block_diag(payers, format='csr'), sp.block_diag(payees, format='csr')
    print(f'  {split} ({part}): {len(out[1]):,} accounts, {int(out[1].sum())} mules')
    return out


def join(h, payers, payees):
    return np.hstack([h, payers @ h, payees @ h])


def forward(w, x, payers, payees):
    h0 = join(x, payers, payees)
    a1 = h0 @ w['W1'] + w['b1']
    h1 = join(np.maximum(a1, 0), payers, payees)
    z = h1 @ w['W2'] + w['b2']
    return h0, a1, h1, 1 / (1 + np.exp(-np.clip(z, -30, 30)))


def gradients(w, x, y, payers, payees, pos_weight):
    h0, a1, h1, p = forward(w, x, payers, payees)
    weight = np.where(y == 1, pos_weight, 1.0)
    dz = weight * (p - y) / weight.sum()
    dh1 = np.outer(dz, w['W2'])
    d = w['W1'].shape[1]
    # back through join(): own part, plus what each neighbour mean sent forward
    da1 = (dh1[:, :d] + payers.T @ dh1[:, d:2 * d] + payees.T @ dh1[:, 2 * d:]) * (a1 > 0)
    return {'W2': h1.T @ dz, 'b2': dz.sum(), 'W1': h0.T @ da1, 'b1': da1.sum(axis=0)}


def train(tr, va, seed):
    x, y, payers, payees = tr
    rng = np.random.default_rng(seed)
    w = {'W1': rng.normal(0, np.sqrt(2 / (3 * x.shape[1])), (3 * x.shape[1], HIDDEN)), 'b1': np.zeros(HIDDEN),
         'W2': rng.normal(0, np.sqrt(1 / (3 * HIDDEN)), 3 * HIDDEN), 'b2': np.float64(-2.0)}
    m = {k: 0 for k in w}
    v = {k: 0 for k in w}
    pos_weight = min((y == 0).sum() / max(y.sum(), 1), 20.0)
    best, best_w, best_epoch = -1.0, None, 0
    for epoch in range(1, EPOCHS + 1):
        for k, g in gradients(w, x, y, payers, payees, pos_weight).items():
            g = g + 5e-4 * w[k]
            m[k] = 0.9 * m[k] + 0.1 * g
            v[k] = 0.999 * v[k] + 0.001 * g * g
            w[k] = w[k] - 0.01 * (m[k] / (1 - 0.9 ** epoch)) / (np.sqrt(v[k] / (1 - 0.999 ** epoch)) + 1e-8)
        if epoch % 10 == 0:
            score = average_precision_score(va[1], forward(w, va[0], va[2], va[3])[3])
            if score > best:
                best, best_w, best_epoch = score, dict(w), epoch
    return best_w, best, best_epoch


def main():
    print('Building time-split graphs...')
    tr, va, te = load('train', 'early'), load('valid', 'later'), load('test', 'later')
    mean, std = np.nan_to_num(tr[0]).mean(axis=0), np.nan_to_num(tr[0]).std(axis=0) + 1e-9
    tr, va, te = [((np.nan_to_num(g[0]) - mean) / std, *g[1:]) for g in (tr, va, te)]

    runs = []
    for seed in SEEDS:
        w, valid_ap, epoch = train(tr, va, seed)
        cut, high = tuned_cut(va[1], forward(w, va[0], va[2], va[3])[3])
        prob = forward(w, te[0], te[2], te[3])[3]
        r = measure(te[1], prob, cut, high)
        r.update({'seed': seed, 'valid PR-AUC': valid_ap, 'epoch': epoch})
        runs.append(r)
        print(f"  seed {seed}: test PR-AUC {r['PR-AUC']:.3f}, ROC-AUC {roc_auc_score(te[1], prob):.3f} (epoch {epoch})")

    ap = float(np.mean([r['PR-AUC'] for r in runs]))
    forest = json.loads((HERE / 'models' / 'comparison.json').read_text())['pr_auc']['Random Forest']
    result = {
        'compared_at': datetime.now().isoformat(timespec='seconds'),
        'split': 'the same time-based split as compare.py',
        'test_accounts': int(len(te[1])), 'test_mules': int(te[1].sum()),
        'graphsage_pr_auc_mean': round(ap, 3),
        'graphsage_pr_auc_by_seed': [round(float(r['PR-AUC']), 3) for r in runs],
        'graphsage_roc_auc_mean': round(float(np.mean([r['ROC-AUC'] for r in runs])), 3),
        'random_forest_pr_auc': forest,
        'gain': round(ap - forest, 3),
        'rule': f'GraphSAGE is kept only if its mean PR-AUC is at least {MIN_GAIN} above the Random Forest',
        'kept': bool(ap - forest >= MIN_GAIN),
    }
    (HERE / 'models' / 'graphsage.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
