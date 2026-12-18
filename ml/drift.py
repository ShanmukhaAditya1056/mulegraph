"""Population stability index (PSI): has the live data moved away from what the model was trained on?

  python drift.py --build     write models/reference.json from the training worlds

PSI per feature compares the share of accounts in each bin now with the share at training time.
Below 0.1: no real change. 0.1 to 0.2: some. Above 0.2: the feature has shifted enough to check the model.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
REFERENCE = HERE / 'models' / 'reference.json'
PSI_WARN = 0.2
EPS = 1e-4  # an empty bin would make the logarithm blow up


def reference_of(X: pd.DataFrame, features: list[str], bins: int = 10) -> dict:
    """Bin edges (training quantiles) and the share of training accounts in each bin, per feature."""
    ref = {}
    for f in features:
        edges = np.unique(np.quantile(X[f].astype(float), np.linspace(0, 1, bins + 1)[1:-1]))
        counts = np.bincount(np.searchsorted(edges, X[f].astype(float), side='right'), minlength=len(edges) + 1)
        ref[f] = {'edges': [float(e) for e in edges], 'shares': [float(c) / len(X) for c in counts]}
    return ref


def psi(ref: dict, values: pd.Series) -> float:
    """PSI of one feature: sum((live - train) * ln(live / train)) over the bins."""
    live = np.bincount(np.searchsorted(ref['edges'], values.astype(float), side='right'), minlength=len(ref['shares'])) / max(len(values), 1)
    expected = np.maximum(np.array(ref['shares']), EPS)
    actual = np.maximum(live, EPS)
    return float(np.sum((actual - expected) * np.log(actual / expected)))


def report(ref: dict, live: pd.DataFrame, top: dict[str, float] | None = None, n: int = 10) -> list[dict]:
    """PSI of the `n` features that matter most to the model (by importance), biggest shift first."""
    names = list(top)[:n] if top else list(ref)[:n]
    rows = [{'feature': f, 'psi': round(psi(ref[f], live[f]), 4)} for f in names if f in ref and f in live]
    for r in rows:
        r['status'] = 'shifted' if r['psi'] > PSI_WARN else 'watch' if r['psi'] > 0.1 else 'stable'
    return sorted(rows, key=lambda r: -r['psi'])


def load_reference() -> dict | None:
    return json.loads(REFERENCE.read_text()) if REFERENCE.exists() else None


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--build', action='store_true')
    if parser.parse_args().build:
        from features import FEATURES
        from train import both
        X, _, _ = both('train')
        REFERENCE.write_text(json.dumps(reference_of(X, FEATURES)))
        print(f'Wrote {REFERENCE} from {len(X):,} training accounts')
