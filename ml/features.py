"""Per-account features computed from a payments table.

Used for training (generated practice data) and for live scoring (PostgreSQL),
so the model always sees accounts described the same way.

Input: DataFrame with sender_id, receiver_id, amount, timestamp.
Output: DataFrame indexed by account_id, one column per name in FEATURES.

The batch rescoring, the training script and the live scoring worker (api/src/worker) all call
build_features, so there is one definition of every feature. The worker passes the recent
payments around one account and, optionally, the time window to look at (as_of, window).
"""
import numpy as np
import pandas as pd

QUICK_MINUTES = 60  # "sent on within an hour", same rule as the app's suspect score

FEATURES = [
    'senders', 'receivers', 'payments_in', 'payments_out',
    'log_received', 'log_sent', 'paid_out_ratio',
    'quick_count', 'quick_ratio', 'median_hold_minutes',
    'peak_hour_payments', 'active_days', 'lifetime_hours',
    'in_amount_cv', 'log_avg_in', 'night_share', 'fan_ratio',
    'payees_mean_quick', 'payers_mean_quick',
]


def build_features(tx: pd.DataFrame, as_of=None, window=None) -> pd.DataFrame:
    """Features of every account in `tx`. With `as_of`, payments after that time are ignored; with
    `window` (a timedelta or pandas offset string such as '7D') too, so are payments older than as_of - window."""
    tx = tx[['sender_id', 'receiver_id', 'amount', 'timestamp']].copy()
    tx['amount'] = tx['amount'].astype(float)
    tx['timestamp'] = pd.to_datetime(tx['timestamp'])
    if as_of is not None:
        as_of = pd.Timestamp(as_of)
        tx = tx[tx['timestamp'] <= as_of]
        if window is not None:
            tx = tx[tx['timestamp'] >= as_of - pd.Timedelta(window)]
    tx = tx.sort_values('timestamp', kind='stable').reset_index(drop=True)

    accounts = pd.Index(pd.unique(pd.concat([tx['sender_id'], tx['receiver_id']])), name='account_id')
    f = pd.DataFrame(index=accounts)

    inbound = tx.groupby('receiver_id')
    outbound = tx.groupby('sender_id')
    f['senders'] = inbound['sender_id'].nunique()
    f['receivers'] = outbound['receiver_id'].nunique()
    f['payments_in'] = inbound.size()
    f['payments_out'] = outbound.size()
    received = inbound['amount'].sum().reindex(accounts).fillna(0)
    sent = outbound['amount'].sum().reindex(accounts).fillna(0)
    f['log_received'] = np.log1p(received)
    f['log_sent'] = np.log1p(sent)
    f['paid_out_ratio'] = np.where(received > 0, np.minimum(sent / received.where(received > 0, 1), 3.0), 0.0)

    # Fast cash-out: for each payment in, the account's next payment out (if any).
    ins = tx[['receiver_id', 'timestamp']].rename(columns={'receiver_id': 'account_id'})
    outs = tx[['sender_id', 'timestamp']].rename(columns={'sender_id': 'account_id', 'timestamp': 'out_time'})
    hops = pd.merge_asof(
        ins.sort_values('timestamp'), outs.sort_values('out_time'),
        left_on='timestamp', right_on='out_time', by='account_id', direction='forward',
    )
    hops['hold'] = (hops['out_time'] - hops['timestamp']).dt.total_seconds() / 60
    quick = hops[hops['hold'] <= QUICK_MINUTES]
    f['quick_count'] = quick.groupby('account_id').size()
    f['median_hold_minutes'] = hops.groupby('account_id')['hold'].median()

    both = pd.concat([
        tx[['sender_id', 'timestamp']].rename(columns={'sender_id': 'account_id'}),
        tx[['receiver_id', 'timestamp']].rename(columns={'receiver_id': 'account_id'}),
    ])
    both['hour'] = both['timestamp'].dt.floor('h')
    f['peak_hour_payments'] = both.groupby(['account_id', 'hour']).size().groupby('account_id').max()
    f['active_days'] = both.assign(day=both['timestamp'].dt.normalize()).groupby('account_id')['day'].nunique()
    span = both.groupby('account_id')['timestamp'].agg(['min', 'max'])
    f['lifetime_hours'] = (span['max'] - span['min']).dt.total_seconds() / 3600
    f['night_share'] = both.assign(night=both['timestamp'].dt.hour < 5).groupby('account_id')['night'].mean()

    in_stats = inbound['amount'].agg(['mean', 'std'])
    f['in_amount_cv'] = (in_stats['std'] / in_stats['mean']).fillna(0)
    f['log_avg_in'] = np.log1p(in_stats['mean'])

    f = f.fillna({c: 0 for c in f.columns if c != 'median_hold_minutes'})
    f['median_hold_minutes'] = f['median_hold_minutes'].fillna(7 * 24 * 60).clip(upper=7 * 24 * 60)
    f['quick_ratio'] = np.where(f['payments_in'] > 0, f['quick_count'] / f['payments_in'].where(f['payments_in'] > 0, 1), 0.0)
    f['fan_ratio'] = f['senders'] / (f['receivers'] + 1)

    # Network: do the accounts it pays (or is paid by) also send money on quickly?
    quick_ratio = f['quick_ratio']
    edges = tx[['sender_id', 'receiver_id']].drop_duplicates()
    f['payees_mean_quick'] = edges.assign(q=edges['receiver_id'].map(quick_ratio)).groupby('sender_id')['q'].mean()
    f['payers_mean_quick'] = edges.assign(q=edges['sender_id'].map(quick_ratio)).groupby('receiver_id')['q'].mean()
    f[['payees_mean_quick', 'payers_mean_quick']] = f[['payees_mean_quick', 'payers_mean_quick']].fillna(0)

    return f[FEATURES].astype(float)


def rule_score(f: pd.DataFrame) -> pd.Series:
    """The app's explainable suspect score (api/db/migrations/003_account_risk.sql), for comparison."""
    pct = np.round(100 * np.expm1(f['log_sent']) / np.expm1(f['log_received']).where(f['log_received'] > 0, np.inf))
    return np.round(
        35 * np.minimum(f['senders'], 20) / 20
        + np.where(f['senders'] >= 2, 25 * np.clip(np.minimum(pct, 100) - 50, 0, 50) / 50, 0)
        + 25 * np.minimum(f['quick_count'], 10) / 10
        + np.where(f['peak_hour_payments'] >= 5, 15 * np.minimum(f['peak_hour_payments'], 20) / 20, 0)
    )
