"""MuleGraph ML service.

Scores every account in PostgreSQL with the trained mule model (train.py) every
5 minutes, saves the probabilities to model_results and refreshes the app's
suspect scores (account_risk), which blend them with the rule score. That batch is the
reconciliation pass: live scoring is POST /score, called by the API's scoring worker.

  uvicorn main:app --port 8000
"""
import csv
import json
import math
import os
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pg8000.native
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

import shap

import drift
import registry
from features import FEATURES, build_features

HERE = Path(__file__).parent
load_dotenv(HERE.parent / 'api' / '.env')
RESCORE_SECONDS = 5 * 60

# How often to look in model_versions for a promotion or rollback. 0: serve the file train.py wrote.
REFRESH_SECONDS = float(os.getenv('MODEL_REFRESH_SECONDS', '10'))


@dataclass(frozen=True)
class Live:
    """One loaded model and everything that belongs to it, swapped as a whole on promotion."""
    model: object
    info: dict
    cutoff: float
    version: str
    explainer: object


def load(artifact: str = registry.DEFAULT_ARTIFACT, version: str | None = None) -> Live:
    model_path, info_path = registry.paths(artifact)
    model = joblib.load(model_path)
    info = json.loads(info_path.read_text())
    found = registry.version_of(info)
    if version and found != version:
        raise ValueError(f'{artifact} holds {found}, not {version}')
    # One account at a time: threads inside the forest cost more than they save, and /score
    # answers many requests at once.
    if hasattr(model, 'n_jobs'):
        model.n_jobs = 1
    # SHAP values come from the tree model itself, so they describe what it actually did.
    explainer = shap.TreeExplainer(model) if hasattr(model, 'estimators_') or hasattr(model, 'get_booster') else None
    return Live(model, info, info['cutoff'], found, explainer)


LIVE = load()
_checked = None  # when the registry was last read
registry_error = None

# Latest scoring run, kept for /analyze-account.
state = {'features': None, 'prob': None, 'scored_at': None, 'error': None, 'live': LIVE}
lock = threading.Lock()


def connect():
    return pg8000.native.Connection(
        user=os.getenv('PG_USER'), password=os.getenv('PG_PASSWORD'), host=os.getenv('PG_HOST', 'localhost'),
        port=int(os.getenv('PG_PORT', '5432')), database=os.getenv('PG_DATABASE'),
    )


def active_version():
    """(version, artifact_path) of the row an Admin made live, or None if nothing is registered."""
    con = connect()
    try:
        rows = con.run('SELECT version, artifact_path FROM model_versions WHERE is_active')
        return tuple(rows[0]) if rows else None
    finally:
        con.close()


def live(force: bool = False) -> Live:
    """The model to answer with. Every copy of the service finds a promotion itself; if the registry
    or the file cannot be read, the model already loaded stays."""
    global LIVE, _checked, registry_error
    if REFRESH_SECONDS and (force or _checked is None or time.monotonic() - _checked >= REFRESH_SECONDS):
        _checked = time.monotonic()
        try:
            row = active_version()
            if row and row[0] != LIVE.version:
                LIVE = load(row[1] or registry.DEFAULT_ARTIFACT, row[0])
                print('Now serving', LIVE.version)
            registry_error = None
        except Exception as e:
            registry_error = str(e)
            print('Model registry not applied:', e)
    return LIVE


def score_all():
    with lock:
        con = connect()
        try:
            rows = con.run('SELECT sender_id, receiver_id, amount, timestamp FROM transactions')
            tx = pd.DataFrame(rows, columns=['sender_id', 'receiver_id', 'amount', 'timestamp'])
            if tx.empty:
                return 0
            served = live()
            feats = build_features(tx)
            prob = pd.Series(served.model.predict_proba(feats[FEATURES])[:, 1], index=feats.index)
            now = datetime.now()
            con.run('START TRANSACTION')
            con.run('DELETE FROM model_results')
            con.run(
                'INSERT INTO model_results (account_id, fusion_score, is_anomaly, evaluated_at) '
                'SELECT * FROM unnest(CAST(:ids AS varchar[]), CAST(:scores AS numeric[]), CAST(:flags AS boolean[]), CAST(:times AS timestamp[]))',
                ids=list(prob.index), scores=[round(float(p), 4) for p in prob],
                flags=[bool(p >= served.cutoff) for p in prob], times=[now] * len(prob),
            )
            con.run('COMMIT')
            try:
                con.run('REFRESH MATERIALIZED VIEW CONCURRENTLY account_risk')
            except Exception as e:  # the API refreshes it too
                print('account_risk refresh skipped:', e)
            state.update(features=feats, prob=prob, scored_at=now, error=None, live=served)
            print(f'Scored {len(prob):,} accounts, {int((prob >= served.cutoff).sum())} above the cut-off')
            return len(prob)
        finally:
            con.close()


def rescore_forever():
    """Every RESCORE_SECONDS, and at once after a promotion."""
    due = 0.0
    while True:
        if time.monotonic() >= due or live().version != state['live'].version:
            due = time.monotonic() + RESCORE_SECONDS
            try:
                score_all()
            except Exception as e:
                state['error'] = str(e)
                print('Scoring failed:', e)
        time.sleep(10)


@asynccontextmanager
async def lifespan(_app):
    # RESCORE=0 for extra copies that only answer /score (uvicorn --workers N): one copy does the batch.
    if os.getenv('RESCORE', '1') != '0':
        threading.Thread(target=rescore_forever, daemon=True).start()
    yield


app = FastAPI(title='MuleGraph ML', lifespan=lifespan)


class AccountInput(BaseModel):
    account_id: str


# Plain-language description of a feature value. Lower is riskier for the ones in LOWER_IS_RISKIER.
def rupees(log_value: float) -> str:
    return f'₹{round(math.expm1(log_value)):,}'


DESCRIBE = {
    'senders': lambda v, f: f'Paid by {int(v)} different accounts',
    'log_avg_in': lambda v, f: f'Average payment in is {rupees(v)}',
    'log_sent': lambda v, f: f'Sent {rupees(v)} in total',
    'log_received': lambda v, f: f'Received {rupees(v)} in total',
    'payers_mean_quick': lambda v, f: f'Its payers send money on within an hour {round(v * 100)}% of the time',
    'payees_mean_quick': lambda v, f: f'Accounts it pays send money on within an hour {round(v * 100)}% of the time',
    'paid_out_ratio': lambda v, f: 'Pays out more than 3 times what it receives' if v >= 3 else f'Pays out {round(v * 100)}% of what it receives',
    'in_amount_cv': lambda v, f: 'Payments in are all similar amounts' if v < 0.3 else 'Payments in vary a lot in size',
    'quick_ratio': lambda v, f: f'Sends money on within an hour after {round(v * 100)}% of payments in',
    'quick_count': lambda v, f: f'Sent money on within an hour {int(v)} times',
    'peak_hour_payments': lambda v, f: f'{int(v)} payments in its busiest hour',
    'median_hold_minutes': lambda v, f: f'Money usually leaves after {round(v)} minutes',
    'fan_ratio': lambda v, f: f'{f["senders"]:.0f} senders for {f["receivers"]:.0f} receivers',
    'payments_in': lambda v, f: f'{int(v)} payments in',
    'payments_out': lambda v, f: f'{int(v)} payments out',
    'receivers': lambda v, f: f'Paid {int(v)} different accounts',
    'active_days': lambda v, f: f'Active on {int(v)} days',
    'lifetime_hours': lambda v, f: f'All its activity spans {round(v / 24, 1)} days',
    'night_share': lambda v, f: f'{round(v * 100)}% of its payments are between midnight and 5 am',
}
LOWER_IS_RISKIER = {'median_hold_minutes', 'lifetime_hours', 'in_amount_cv'}


def explain(account_id: str):
    """Top reasons: important features where this account is more unusual than most accounts."""
    feats = state['features']
    row = feats.loc[account_id]
    reasons = []
    for name, weight in list(state['live'].info['feature_importance'].items())[:8]:
        if weight <= 0:
            continue
        col = feats[name]
        pct = (col > row[name]).mean() if name in LOWER_IS_RISKIER else (col < row[name]).mean()
        reasons.append({'feature': DESCRIBE[name](row[name], row), 'importance': round(float(weight * pct), 3), 'percentile': round(float(pct) * 100)})
    total = sum(r['importance'] for r in reasons) or 1
    for r in reasons:
        r['importance'] = round(r['importance'] / total, 3)
    return sorted([r for r in reasons if r['percentile'] >= 75], key=lambda r: -r['importance'])[:4]


def contributions(m: Live, feats: pd.DataFrame, account_id: str, top: int = 5):
    """The `top` features that moved this account's probability most, as plain sentences.
    `shap` is the change in probability (positive: toward mule). Empty if the model is not a tree model."""
    if m.explainer is None:
        return None
    row = feats.loc[account_id]
    values = m.explainer.shap_values(feats.loc[[account_id], FEATURES])
    values = values[1] if isinstance(values, list) else values
    values = np.asarray(values)
    values = values[0, :, 1] if values.ndim == 3 else values[0]  # the mule class
    if hasattr(m.model, 'get_booster'):  # XGBoost explains log-odds: share out the change in probability the same way
        base = float(np.atleast_1d(m.explainer.expected_value)[-1])
        total = float(values.sum())
        change = 1 / (1 + math.exp(-(base + total))) - 1 / (1 + math.exp(-base))
        values = values * (change / total) if abs(total) > 1e-9 else values * 0
    order = np.argsort(-np.abs(values))[:top]
    return [{'feature': FEATURES[i], 'sentence': DESCRIBE[FEATURES[i]](row[FEATURES[i]], row),
             'shap': round(float(values[i]), 4), 'direction': 'raises' if values[i] > 0 else 'lowers'} for i in order]


def risk_level(p: float, cutoff: float | None = None) -> str:
    return 'Critical' if p >= 0.9 else 'High' if p >= (LIVE.cutoff if cutoff is None else cutoff) else 'Medium' if p >= 0.4 else 'Low'


class Payment(BaseModel):
    sender_id: str
    receiver_id: str
    amount: float
    timestamp: datetime


class ScoreInput(BaseModel):
    account_id: str
    # The recent payments of the account and of the accounts it deals with. The features are
    # computed here, with the same code as training, so the worker has no copy of them.
    payments: list[Payment] = Field(max_length=5000)
    as_of: datetime | None = None
    window_days: float = 7


def naive_utc(times: pd.Series) -> pd.Series:
    """Times with or without a zone -> UTC without one, the form the payments table uses."""
    t = pd.to_datetime(times)
    return t.dt.tz_convert('UTC').dt.tz_localize(None) if t.dt.tz is not None else t


def features_of(req: ScoreInput) -> pd.DataFrame:
    tx = pd.DataFrame([p.model_dump() for p in req.payments], columns=['sender_id', 'receiver_id', 'amount', 'timestamp'])
    if tx.empty:
        raise HTTPException(status_code=422, detail='No payments given')
    tx['timestamp'] = naive_utc(tx['timestamp'])
    as_of = None if req.as_of is None else naive_utc(pd.Series([req.as_of]))[0]
    feats = build_features(tx, as_of=as_of, window=pd.Timedelta(days=req.window_days))
    if req.account_id not in feats.index:
        raise HTTPException(status_code=404, detail='Account is not in the payments given')
    return feats


def probability(m: Live, feats: pd.DataFrame, account_id: str) -> float:
    return float(m.model.predict_proba(feats.loc[[account_id], FEATURES])[:, 1][0])


@app.post('/score')
def score(req: ScoreInput):
    """Mule probability of one account from its recent payments. Used by the scoring worker."""
    m = live()
    p = probability(m, features_of(req), req.account_id)
    return {
        'account_id': req.account_id,
        'probability': round(p, 4),
        'risk_level': risk_level(p, m.cutoff),
        'flagged': p >= m.cutoff,
        'model_version': m.version,
        'cutoff': m.cutoff,
    }


@app.post('/explain')
def explain_score(req: ScoreInput):
    """Like /score, plus the five features that moved the probability most (SHAP). Slower, so the worker does not call it."""
    m = live()
    feats = features_of(req)
    p = probability(m, feats, req.account_id)
    return {
        'account_id': req.account_id, 'probability': round(p, 4), 'risk_level': risk_level(p, m.cutoff), 'flagged': p >= m.cutoff,
        'model_version': m.version, 'cutoff': m.cutoff, 'contributions': contributions(m, feats, req.account_id),
    }


@app.get('/drift')
def drift_report():
    """PSI of the ten features the model leans on most: the last scoring run against the training data. Above 0.2 means check the model."""
    ref = drift.load_reference()
    if ref is None:
        raise HTTPException(status_code=503, detail='No training reference yet: run `python drift.py --build`')
    if state['features'] is None:
        raise HTTPException(status_code=503, detail='Model has not scored the accounts yet')
    rows = drift.report(ref, state['features'], state['live'].info['feature_importance'])
    return {'features': rows, 'shifted': [r['feature'] for r in rows if r['status'] == 'shifted'], 'warn_above': drift.PSI_WARN,
            'accounts': len(state['features']), 'scored_at': state['scored_at'].isoformat(timespec='seconds'),
            'model_version': state['live'].version}


@app.get('/health')
def health():
    m = live()
    return {
        'status': 'ok' if state['error'] is None else 'error',
        'model': m.info['model'],
        'model_version': m.version,
        'trained_at': m.info['trained_at'],
        'cutoff': m.cutoff,
        'test_metrics': m.info['test_metrics'],
        'scored_at': state['scored_at'].isoformat(timespec='seconds') if state['scored_at'] else None,
        'accounts_scored': 0 if state['prob'] is None else len(state['prob']),
        'error': state['error'],
        'registry_error': registry_error,
    }


@app.get('/model')
def model():
    """The live model and how it compared with the others on held-out data (evaluation_metrics.csv)."""
    m = live(force=True)
    with open(HERE / 'evaluation_metrics.csv', newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    return {
        **m.info,
        'scored_at': state['scored_at'].isoformat(timespec='seconds') if state['scored_at'] else None,
        'accounts_scored': 0 if state['prob'] is None else len(state['prob']),
        'comparison': [
            {'model': r.pop('Model'), **{k: float(v) if v else None for k, v in r.items()}} for r in rows
        ],
    }


class Candidate(BaseModel):
    version: str
    artifact_path: str


@app.post('/model/check')
def check_model(req: Candidate):
    """Can this registered model be loaded and used here? The API asks before an Admin's promotion."""
    try:
        m = load(req.artifact_path, req.version)
        m.model.predict_proba(pd.DataFrame([[0.0] * len(FEATURES)], columns=FEATURES))
    except Exception as e:
        raise HTTPException(status_code=409, detail=f'This model cannot be loaded: {e}')
    return {'version': m.version}


@app.post('/score-all')
def rescore():
    return {'accounts_scored': score_all()}


@app.post('/analyze-account')
def analyze_account(req: AccountInput):
    if state['prob'] is None:
        raise HTTPException(status_code=503, detail='Model has not scored the accounts yet')
    if req.account_id not in state['prob'].index:
        raise HTTPException(status_code=404, detail='Account not found in the payments data')
    m = state['live']  # the model that produced these probabilities
    p = float(state['prob'][req.account_id])
    return {
        'id': req.account_id,
        'overall_score': round(p, 4),
        'risk_level': risk_level(p, m.cutoff),
        'flagged': p >= m.cutoff,
        'explanations': explain(req.account_id),
        'contributions': contributions(m, state['features'], req.account_id),
        'model': m.info['model'],
        'model_version': m.version,
        'scored_at': state['scored_at'].isoformat(timespec='seconds'),
    }
