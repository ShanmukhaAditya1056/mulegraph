"""The committed model and the practice-data simulator."""
import json
from pathlib import Path

import joblib
import numpy as np
import pytest

from features import FEATURES, build_features
from simulate import make_world

HERE = Path(__file__).resolve().parents[1]


@pytest.fixture(scope='module')
def model():
    return joblib.load(HERE / 'models' / 'mule_model.joblib')


@pytest.fixture(scope='module')
def info():
    return json.loads((HERE / 'models' / 'model_info.json').read_text())


@pytest.fixture(scope='module')
def world():
    return make_world(7, n_accounts=600)


def test_model_expects_the_feature_list(model):
    assert model.n_features_in_ == len(FEATURES)
    assert list(model.feature_names_in_) == FEATURES


def test_model_info_is_complete(info):
    for key in ('model', 'cutoff', 'features', 'trained_at', 'test_metrics', 'feature_importance'):
        assert key in info
    assert 0 < info['cutoff'] < 1
    assert set(info['feature_importance']) == set(FEATURES)


def test_probabilities_are_between_0_and_1(model, world):
    tx, _, _ = world
    prob = model.predict_proba(build_features(tx)[FEATURES])[:, 1]
    assert prob.min() >= 0 and prob.max() <= 1


def test_predictions_are_repeatable(model, world, info):
    # The 300 trees are averaged in parallel, so the last bit of a float can differ
    # between runs (about 1e-16); the flag decision must never change.
    tx, _, _ = world
    f = build_features(tx)[FEATURES]
    a, b = model.predict_proba(f)[:, 1], model.predict_proba(f)[:, 1]
    assert np.allclose(a, b, rtol=0, atol=1e-12)
    assert np.array_equal(a >= info['cutoff'], b >= info['cutoff'])


def test_mules_score_higher_than_ordinary_accounts(model, world):
    tx, y, _ = world
    f = build_features(tx)
    prob = model.predict_proba(f[FEATURES])[:, 1]
    labels = y.reindex(f.index).fillna(0).values
    assert prob[labels == 1].mean() > 0.5 > prob[labels == 0].mean()


def test_simulator_is_deterministic():
    a, ya, _ = make_world(3, n_accounts=300)
    b, yb, _ = make_world(3, n_accounts=300)
    assert a.equals(b) and ya.equals(yb)


def test_simulator_contains_mules_and_ordinary_accounts(world):
    _, y, role = world
    assert 0 < y.mean() < 0.5
    assert role[y == 1].str.startswith('mule').all()
