"""SHAP explanations and drift checks (MULEGRAPH_2.0_PLAN.md, section 9)."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import drift
import main
from features import FEATURES
from simulate import make_world
from tests.test_service import PAYMENTS, scored  # noqa: F401  (the fixture)


@pytest.fixture()
def client():
    main.state.update(features=None, prob=None, scored_at=None, error=None)
    return TestClient(main.app)


def test_explain_gives_the_probability_and_five_contributions(client):
    r = client.post('/explain', json={'account_id': 'M', 'payments': PAYMENTS})
    assert r.status_code == 200
    body = r.json()
    plain = client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS}).json()
    assert body['probability'] == plain['probability']  # the explanation is of the same number
    assert len(body['contributions']) == 5
    for c in body['contributions']:
        assert c['feature'] in FEATURES and c['sentence'] and c['direction'] in ('raises', 'lowers')
    sizes = [abs(c['shap']) for c in body['contributions']]
    assert sizes == sorted(sizes, reverse=True)


def test_contributions_add_up_to_the_probability():
    """SHAP is exact for trees: base value plus every feature's share is the model's probability."""
    tx, _, _ = make_world(7, n_accounts=300)
    from features import build_features
    feats = build_features(tx)
    account = feats.index[0]
    values = main.EXPLAINER.shap_values(feats.loc[[account], FEATURES])
    values = values[1] if isinstance(values, list) else np.asarray(values)
    mule = values[0, :, 1] if np.asarray(values).ndim == 3 else values[0]
    base = np.atleast_1d(main.EXPLAINER.expected_value)[-1]
    p = main.MODEL.predict_proba(feats.loc[[account], FEATURES])[0, 1]
    assert base + mule.sum() == pytest.approx(p, abs=1e-3)


def test_analyze_account_carries_contributions(client, scored):  # noqa: F811
    _, _, y = scored
    mule = next(a for a in main.state['prob'].index if y.get(a, 0) == 1)
    body = client.post('/analyze-account', json={'account_id': mule}).json()
    assert len(body['contributions']) == 5
    assert body['model_version'] == main.MODEL_VERSION


def test_psi_is_zero_for_the_same_data_and_large_for_a_shifted_one():
    rng = np.random.default_rng(0)
    train = pd.DataFrame({'a': rng.normal(0, 1, 5000)})
    ref = drift.reference_of(train, ['a'])
    assert drift.psi(ref['a'], pd.Series(rng.normal(0, 1, 5000))) < 0.05
    assert drift.psi(ref['a'], pd.Series(rng.normal(2, 1, 5000))) > drift.PSI_WARN


def test_report_orders_by_shift_and_names_the_shifted_features():
    rng = np.random.default_rng(1)
    train = pd.DataFrame({'a': rng.normal(0, 1, 4000), 'b': rng.normal(0, 1, 4000)})
    live = pd.DataFrame({'a': rng.normal(0, 1, 4000), 'b': rng.normal(3, 1, 4000)})
    rows = drift.report(drift.reference_of(train, ['a', 'b']), live, {'a': 0.2, 'b': 0.1})
    assert [r['feature'] for r in rows] == ['b', 'a']
    assert [r['status'] for r in rows] == ['shifted', 'stable']


def test_drift_endpoint_compares_the_last_scoring_run_with_training(client, scored):  # noqa: F811
    body = client.get('/drift').json()
    assert body['accounts'] == main.state['features'].shape[0]
    assert len(body['features']) == 10
    assert all(r['psi'] >= 0 for r in body['features'])


def test_drift_endpoint_says_so_before_the_first_scoring_run(client):
    assert client.get('/drift').status_code == 503


def test_register_builds_the_live_row_and_the_candidate_rows():
    import register
    rows = register.rows()
    live = [r for r in rows if r['is_active']]
    assert len(live) == 1 and live[0]['version'] == main.MODEL_VERSION
    assert {r['algorithm'] for r in rows if not r['is_active']} == {'Random Forest', 'XGBoost', 'Isolation Forest'}
    assert all('by_time' in r['metrics'] for r in rows if not r['is_active'])
