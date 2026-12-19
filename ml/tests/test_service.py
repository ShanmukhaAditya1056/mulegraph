"""The ML web service, with the database replaced by a fake."""
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import main
from features import FEATURES, build_features
from simulate import make_world


@pytest.fixture()
def client():
    main.state.update(features=None, prob=None, scored_at=None, error=None, live=main.LIVE)
    return TestClient(main.app)  # no "with": the background scorer does not start


class FakeConnection:
    """Stands in for PostgreSQL: serves payments and records what is written."""

    def __init__(self, rows):
        self.rows, self.calls = rows, []

    def run(self, sql, **params):
        self.calls.append((' '.join(sql.split()), params))
        return self.rows if sql.startswith('SELECT') else None

    def close(self):
        self.calls.append(('close', {}))


@pytest.fixture()
def scored(monkeypatch):
    tx, y, _ = make_world(7, n_accounts=600)
    con = FakeConnection(tx[['sender_id', 'receiver_id', 'amount', 'timestamp']].values.tolist())
    monkeypatch.setattr(main, 'connect', lambda: con)
    n = main.score_all()
    return n, con, y


def test_health_reports_the_model(client):
    body = client.get('/health').json()
    assert body['status'] == 'ok'
    assert body['model'] == main.LIVE.info['model']
    assert body['cutoff'] == main.LIVE.cutoff
    assert body['accounts_scored'] == 0


def test_analyze_before_scoring_is_503(client):
    assert client.post('/analyze-account', json={'account_id': 'X'}).status_code == 503


def test_score_all_replaces_results_in_one_transaction(scored):
    n, con, _ = scored
    sql = [c[0] for c in con.calls]
    assert sql[0].startswith('SELECT sender_id')
    assert sql.index('START TRANSACTION') < sql.index('DELETE FROM model_results') < sql.index('COMMIT')
    insert = next(p for s, p in con.calls if s.startswith('INSERT INTO model_results'))
    assert len(insert['ids']) == n == len(insert['scores']) == len(insert['flags'])
    assert all(0 <= s <= 1 for s in insert['scores'])
    assert sql[-1] == 'close'


def test_score_all_with_no_payments_writes_nothing(monkeypatch):
    con = FakeConnection([])
    monkeypatch.setattr(main, 'connect', lambda: con)
    assert main.score_all() == 0
    assert not any(s.startswith('DELETE') for s, _ in con.calls)


def test_analyze_a_mule(client, scored):
    _, _, y = scored
    prob = main.state['prob']
    mule = prob[y.reindex(prob.index).fillna(0) == 1].idxmax()
    body = client.post('/analyze-account', json={'account_id': mule}).json()
    assert body['id'] == mule
    assert body['flagged'] is True
    assert body['risk_level'] in ('High', 'Critical')
    assert 0 < len(body['explanations']) <= 4
    assert all(e['percentile'] >= 75 for e in body['explanations'])
    assert abs(sum(e['importance'] for e in body['explanations']) - 1) < 0.01 or len(body['explanations']) < 8


def test_analyze_unknown_account_is_404(client, scored):
    assert client.post('/analyze-account', json={'account_id': 'NOPE'}).status_code == 404


def test_analyze_needs_an_account_id(client, scored):
    assert client.post('/analyze-account', json={}).status_code == 422


@pytest.mark.parametrize('p, level', [(0.95, 'Critical'), (0.9, 'Critical'), (0.6, 'High'), (0.45, 'Medium'), (0.1, 'Low')])
def test_risk_levels(p, level):
    if level == 'High':
        p = max(p, main.LIVE.cutoff)
    assert main.risk_level(p) == level


def test_every_feature_has_a_plain_description():
    row = pd.Series({f: 1.0 for f in FEATURES})
    for name in FEATURES:
        assert isinstance(main.DESCRIBE[name](row[name], row), str)


def test_model_serves_the_stored_test_results(client):
    body = client.get('/model').json()
    assert body['model'] == main.LIVE.info['model']
    assert body['test_metrics'] == main.LIVE.info['test_metrics']
    assert any(r['model'] == main.LIVE.info['model'] for r in body['comparison'])
    assert all(r['F1'] is None or 0 <= r['F1'] <= 1 for r in body['comparison'])


PAYMENTS = [
    {'sender_id': f'S{i}', 'receiver_id': 'M', 'amount': 5000, 'timestamp': f'2026-11-30T10:{i * 3:02d}:00'} for i in range(12)
] + [
    {'sender_id': 'M', 'receiver_id': 'X', 'amount': 4800, 'timestamp': f'2026-11-30T10:{i * 3 + 1:02d}:00'} for i in range(12)
]


def test_score_gives_a_probability_and_the_model_version(client):
    r = client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS})
    assert r.status_code == 200
    body = r.json()
    assert 0 <= body['probability'] <= 1
    assert body['model_version'] == main.LIVE.version
    assert body['flagged'] == (body['probability'] >= main.LIVE.cutoff)


def test_score_ranks_a_mule_above_an_ordinary_account(client):
    ordinary = [{'sender_id': 'A', 'receiver_id': 'B', 'amount': 300, 'timestamp': '2026-11-30T09:00:00'}]
    mule = client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS}).json()['probability']
    plain = client.post('/score', json={'account_id': 'B', 'payments': ordinary}).json()['probability']
    assert mule > plain


def test_score_matches_the_batch_features_for_the_same_payments(client):
    df = pd.DataFrame(PAYMENTS)
    batch = main.LIVE.model.predict_proba(build_features(df)[FEATURES])[:, 1]
    expected = float(pd.Series(batch, index=build_features(df).index)['M'])
    assert client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS}).json()['probability'] == pytest.approx(expected, abs=1e-4)


def test_score_refuses_an_unknown_account_and_empty_input(client):
    assert client.post('/score', json={'account_id': 'ZZZ', 'payments': PAYMENTS}).status_code == 404
    assert client.post('/score', json={'account_id': 'M', 'payments': []}).status_code == 422
    assert client.post('/score', json={'account_id': 'M'}).status_code == 422


def test_score_accepts_times_with_a_zone(client):
    zoned = [{**p, 'timestamp': p['timestamp'] + 'Z'} for p in PAYMENTS]
    a = client.post('/score', json={'account_id': 'M', 'payments': zoned}).json()['probability']
    b = client.post('/score', json={'account_id': 'M', 'payments': PAYMENTS}).json()['probability']
    assert a == pytest.approx(b, abs=1e-4)
