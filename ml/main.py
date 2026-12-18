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
from features import FEATURES, build_features

HERE = Path(__file__).parent
load_dotenv(HERE.parent / 'api' / '.env')
RESCORE_SECONDS = 5 * 60

MODEL = joblib.load(HERE / 'models' / 'mule_model.joblib')
INFO = json.loads((HERE / 'models' / 'model_info.json').read_text())
CUTOFF = INFO['cutoff']
MODEL_VERSION = f"{INFO['model']}@{INFO['trained_at']}"
# One account at a time: threads inside the forest cost more than they save, and /score
# answers many requests at once.
if hasattr(MODEL, 'n_jobs'):
    MODEL.n_jobs = 1

# SHAP values come from the tree model itself, so they describe what it actually did.
EXPLAINER = shap.TreeExplainer(MODEL) if hasattr(MODEL, 'estimators_') or hasattr(MODEL, 'get_booster') else None

# Latest scoring run, kept for /analyze-account.
state = {'features': None, 'prob': None, 'scored_at': None, 'error': None}
lock = threading.Lock()


def connect():
    return pg8000.native.Connection(
        user=os.getenv('PG_USER'), password=os.getenv('PG_PASSWORD'), host=os.getenv('PG_HOST', 'localhost'),
        port=int(os.getenv('PG_PORT', '5432')), database=os.getenv('PG_DATABASE'),
    )


def score_all():
    with lock:
        con = connect()
        try:
            rows = con.run('SELECT sender_id, receiver_id, amount, timestamp FROM transactions')
            tx = pd.DataFrame(rows, columns=['sender_id', 'receiver_id', 'amount', 'timestamp'])
            if tx.empty:
                return 0
            feats = build_features(tx)
            prob = pd.Series(MODEL.predict_proba(feats[FEATURES])[:, 1], index=feats.index)
            now = datetime.now()
            con.run('START TRANSACTION')
            con.run('DELETE FROM model_results')
            con.run(
                'INSERT INTO model_results (account_id, fusion_score, is_anomaly, evaluated_at) '
                'SELECT * FROM unnest(CAST(:ids AS varchar[]), CAST(:scores AS numeric[]), CAST(:flags AS boolean[]), CAST(:times AS timestamp[]))',
                ids=list(prob.index), scores=[round(float(p), 4) for p in prob],
                flags=[bool(p >= CUTOFF) for p in prob], times=[now] * len(prob),
            )
            con.run('COMMIT')
            try:
                con.run('REFRESH MATERIALIZED VIEW CONCURRENTLY account_risk')
            except Exception as e:  # the API refreshes it too
                print('account_risk refresh skipped:', e)
            state.update(features=feats, prob=prob, scored_at=now, error=None)
            print(f'Scored {len(prob):,} accounts, {int((prob >= CUTOFF).sum())} above the cut-off')
            return len(prob)
        finally:
            con.close()


def rescore_forever():
    while True:
        try:
            score_all()
        except Exception as e:
            state['error'] = str(e)
            print('Scoring failed:', e)
        time.sleep(RESCORE_SECONDS)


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
    for name, weight in list(INFO['feature_importance'].items())[:8]:
        if weight <= 0:
            continue
        col = feats[name]
        pct = (col > row[name]).mean() if name in LOWER_IS_RISKIER else (col < row[name]).mean()
        reasons.append({'feature': DESCRIBE[name](row[name], row), 'importance': round(float(weight * pct), 3), 'percentile': round(float(pct) * 100)})
    total = sum(r['importance'] for r in reasons) or 1
    for r in reasons:
        r['importance'] = round(r['importance'] / total, 3)
    return sorted([r for r in reasons if r['percentile'] >= 75], key=lambda r: -r['importance'])[:4]


def contributions(feats: pd.DataFrame, account_id: str, top: int = 5):
    """The `top` features that moved this account's probability most, as plain sentences.
    `shap` is the change in probability (positive: toward mule). Empty if the model is not a tree model."""
    if EXPLAINER is None:
        return None
    row = feats.loc[account_id]
    values = EXPLAINER.shap_values(feats.loc[[account_id], FEATURES])
    values = values[1] if isinstance(values, list) else values
    values = np.asarray(values)
    values = values[0, :, 1] if values.ndim == 3 else values[0]  # the mule class
    order = np.argsort(-np.abs(values))[:top]
    return [{'feature': FEATURES[i], 'sentence': DESCRIBE[FEATURES[i]](row[FEATURES[i]], row),
             'shap': round(float(values[i]), 4), 'direction': 'raises' if values[i] > 0 else 'lowers'} for i in order]


def risk_level(p: float) -> str:
    return 'Critical' if p >= 0.9 else 'High' if p >= CUTOFF else 'Medium' if p >= 0.4 else 'Low'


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


@app.post('/score')
def score(req: ScoreInput):
    """Mule probability of one account from its recent payments. Used by the scoring worker."""
    feats = features_of(req)
    p = float(MODEL.predict_proba(feats.loc[[req.account_id], FEATURES])[:, 1][0])
    return {
        'account_id': req.account_id,
        'probability': round(p, 4),
        'risk_level': risk_level(p),
        'flagged': p >= CUTOFF,
        'model_version': MODEL_VERSION,
        'cutoff': CUTOFF,
    }


@app.post('/explain')
def explain_score(req: ScoreInput):
    """Like /score, plus the five features that moved the probability most (SHAP). Slower, so the worker does not call it."""
    feats = features_of(req)
    p = float(MODEL.predict_proba(feats.loc[[req.account_id], FEATURES])[:, 1][0])
    return {
        'account_id': req.account_id, 'probability': round(p, 4), 'risk_level': risk_level(p), 'flagged': p >= CUTOFF,
        'model_version': MODEL_VERSION, 'cutoff': CUTOFF, 'contributions': contributions(feats, req.account_id),
    }


@app.get('/drift')
def drift_report():
    """PSI of the ten features the model leans on most: the last scoring run against the training data. Above 0.2 means check the model."""
    ref = drift.load_reference()
    if ref is None:
        raise HTTPException(status_code=503, detail='No training reference yet: run `python drift.py --build`')
    if state['features'] is None:
        raise HTTPException(status_code=503, detail='Model has not scored the accounts yet')
    rows = drift.report(ref, state['features'], INFO['feature_importance'])
    return {'features': rows, 'shifted': [r['feature'] for r in rows if r['status'] == 'shifted'], 'warn_above': drift.PSI_WARN,
            'accounts': len(state['features']), 'scored_at': state['scored_at'].isoformat(timespec='seconds')}


@app.get('/health')
def health():
    return {
        'status': 'ok' if state['error'] is None else 'error',
        'model': INFO['model'],
        'model_version': MODEL_VERSION,
        'trained_at': INFO['trained_at'],
        'cutoff': CUTOFF,
        'test_metrics': INFO['test_metrics'],
        'scored_at': state['scored_at'].isoformat(timespec='seconds') if state['scored_at'] else None,
        'accounts_scored': 0 if state['prob'] is None else len(state['prob']),
        'error': state['error'],
    }


@app.get('/model')
def model():
    """The live model and how it compared with the others on held-out data (evaluation_metrics.csv)."""
    with open(HERE / 'evaluation_metrics.csv', newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    return {
        **INFO,
        'scored_at': state['scored_at'].isoformat(timespec='seconds') if state['scored_at'] else None,
        'accounts_scored': 0 if state['prob'] is None else len(state['prob']),
        'comparison': [
            {'model': r.pop('Model'), **{k: float(v) if v else None for k, v in r.items()}} for r in rows
        ],
    }


@app.post('/score-all')
def rescore():
    return {'accounts_scored': score_all()}


@app.post('/analyze-account')
def analyze_account(req: AccountInput):
    if state['prob'] is None:
        raise HTTPException(status_code=503, detail='Model has not scored the accounts yet')
    if req.account_id not in state['prob'].index:
        raise HTTPException(status_code=404, detail='Account not found in the payments data')
    p = float(state['prob'][req.account_id])
    return {
        'id': req.account_id,
        'overall_score': round(p, 4),
        'risk_level': risk_level(p),
        'flagged': p >= CUTOFF,
        'explanations': explain(req.account_id),
        'contributions': contributions(state['features'], req.account_id),
        'model': INFO['model'],
        'model_version': MODEL_VERSION,
        'scored_at': state['scored_at'].isoformat(timespec='seconds'),
    }
