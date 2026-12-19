"""SHAP explanations and drift checks (MULEGRAPH_2.0_PLAN.md, section 9)."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import drift
import main
import registry
from features import FEATURES
from simulate import make_world
from tests.test_service import PAYMENTS, scored  # noqa: F401  (the fixture)


@pytest.fixture()
def client():
    main.state.update(features=None, prob=None, scored_at=None, error=None, live=main.LIVE)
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
    values = main.LIVE.explainer.shap_values(feats.loc[[account], FEATURES])
    values = values[1] if isinstance(values, list) else np.asarray(values)
    mule = values[0, :, 1] if np.asarray(values).ndim == 3 else values[0]
    base = np.atleast_1d(main.LIVE.explainer.expected_value)[-1]
    p = main.LIVE.model.predict_proba(feats.loc[[account], FEATURES])[0, 1]
    assert base + mule.sum() == pytest.approx(p, abs=1e-3)


def test_analyze_account_carries_contributions(client, scored):  # noqa: F811
    _, _, y = scored
    mule = next(a for a in main.state['prob'].index if y.get(a, 0) == 1)
    body = client.post('/analyze-account', json={'account_id': mule}).json()
    assert len(body['contributions']) == 5
    assert body['model_version'] == main.LIVE.version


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
    assert len(live) == 1 and live[0]['version'] == main.LIVE.version
    assert {r['algorithm'] for r in rows if not r['is_active']} == {'Random Forest', 'XGBoost', 'Isolation Forest'}
    assert all('by_time' in r['metrics'] for r in rows if not r['is_active'])


# --- Promotion and rollback ---------------------------------------------------

@pytest.fixture()
def candidate(monkeypatch, tmp_path):
    """A small XGBoost model saved where promotable models live (here: a temporary models/ folder)."""
    from xgboost import XGBClassifier
    from features import build_features
    tx, y, _ = make_world(7, n_accounts=300)
    feats = build_features(tx)
    model = XGBClassifier(n_estimators=20, max_depth=3, n_jobs=1).fit(feats[FEATURES], y.reindex(feats.index).fillna(0).astype(int))
    monkeypatch.setattr(registry, 'HERE', tmp_path)
    monkeypatch.setattr(registry, 'MODELS', tmp_path / 'models')
    info = {**main.LIVE.info, 'model': 'XGBoost', 'trained_at': '2026-12-18T10:00:00', 'cutoff': 0.42}
    return registry.version_of(info), registry.save(model, info)


def looking_at(monkeypatch, row):
    """Turns the registry look-up on, with `row` as the active model."""
    monkeypatch.setattr(main, 'LIVE', main.LIVE)  # put the real model back afterwards
    monkeypatch.setattr(main, 'REFRESH_SECONDS', 10)
    monkeypatch.setattr(main, '_checked', None)
    monkeypatch.setattr(main, 'registry_error', None)
    monkeypatch.setattr(main, 'active_version', lambda: row)


def test_a_promotion_is_served_and_so_is_the_rollback(client, candidate, monkeypatch):
    before = main.LIVE
    looking_at(monkeypatch, candidate)
    body = client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS}).json()
    assert body['model_version'] == candidate[0] and body['cutoff'] == 0.42
    # Rolling back: the registry names the earlier version again.
    monkeypatch.setattr(main, 'active_version', lambda: (before.version, None))
    monkeypatch.setattr(registry, 'HERE', main.HERE)
    monkeypatch.setattr(registry, 'MODELS', main.HERE / 'models')
    assert main.live(force=True).version == before.version


@pytest.mark.parametrize('row', [('Gone@2026-01-01T00:00:00', 'models/registry/gone.joblib'), ('Sneaky@2026-01-01T00:00:00', '../outside.joblib')])
def test_a_model_that_cannot_be_loaded_leaves_the_current_one(monkeypatch, row):
    before = main.LIVE
    looking_at(monkeypatch, row)
    assert main.live() is before
    assert main.registry_error


def test_check_accepts_a_saved_model_and_refuses_the_rest(client, candidate):
    version, artifact = candidate
    assert client.post('/model/check', json={'version': version, 'artifact_path': artifact}).status_code == 200
    assert client.post('/model/check', json={'version': 'Other@2026-01-01T00:00:00', 'artifact_path': artifact}).status_code == 409
    assert client.post('/model/check', json={'version': version, 'artifact_path': '../x.joblib'}).status_code == 409


def test_xgboost_contributions_are_changes_in_probability(candidate):
    from features import build_features
    m = main.load(candidate[1], candidate[0])
    tx, _, _ = make_world(7, n_accounts=300)
    feats = build_features(tx)
    account = feats.index[0]
    all_of_them = main.contributions(m, feats, account, top=len(FEATURES))
    base = 1 / (1 + np.exp(-float(np.atleast_1d(m.explainer.expected_value)[-1])))
    assert base + sum(c['shap'] for c in all_of_them) == pytest.approx(main.probability(m, feats, account), abs=2e-3)
