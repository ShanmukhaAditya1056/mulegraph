"""Features computed from a small payments table whose answers are known by hand."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from features import FEATURES, build_features, rule_score


def payments(rows):
    return pd.DataFrame(rows, columns=['sender_id', 'receiver_id', 'amount', 'timestamp'])


@pytest.fixture(scope='module')
def mule_world():
    # A, B and C each pay M Rs 1,000 ten minutes apart; 10 minutes after the last one
    # M sends Rs 2,900 on to X. N pays O once at 2 am.
    return build_features(payments([
        ('A', 'M', 1000, '2026-11-30 10:00'),
        ('B', 'M', 1000, '2026-11-30 10:10'),
        ('C', 'M', 1000, '2026-11-30 10:20'),
        ('M', 'X', 2900, '2026-11-30 10:30'),
        ('N', 'O', 500, '2026-11-30 02:00'),
    ]))


def test_columns_are_the_model_features_in_order(mule_world):
    assert list(mule_world.columns) == FEATURES
    info = json.loads((Path(__file__).resolve().parents[1] / 'models' / 'model_info.json').read_text())
    assert info['features'] == FEATURES


def test_one_row_per_account(mule_world):
    assert sorted(mule_world.index) == ['A', 'B', 'C', 'M', 'N', 'O', 'X']


def test_counts_and_amounts(mule_world):
    m = mule_world.loc['M']
    assert m['senders'] == 3
    assert m['receivers'] == 1
    assert m['payments_in'] == 3
    assert m['payments_out'] == 1
    assert m['log_received'] == pytest.approx(np.log1p(3000))
    assert m['log_sent'] == pytest.approx(np.log1p(2900))
    assert m['paid_out_ratio'] == pytest.approx(2900 / 3000)
    assert m['log_avg_in'] == pytest.approx(np.log1p(1000))
    assert m['in_amount_cv'] == 0  # all payments in are the same size


def test_quick_cash_out(mule_world):
    m = mule_world.loc['M']
    assert m['quick_count'] == 3  # held 30, 20 and 10 minutes
    assert m['quick_ratio'] == 1
    assert m['median_hold_minutes'] == 20


def test_time_features(mule_world):
    m = mule_world.loc['M']
    assert m['peak_hour_payments'] == 4
    assert m['active_days'] == 1
    assert m['lifetime_hours'] == pytest.approx(0.5)
    assert m['night_share'] == 0
    assert mule_world.loc['N', 'night_share'] == 1  # 2 am


def test_network_features(mule_world):
    assert mule_world.loc['M', 'fan_ratio'] == pytest.approx(3 / 2)
    assert mule_world.loc['X', 'payers_mean_quick'] == 1  # its payer M cashes out quickly
    assert mule_world.loc['A', 'payees_mean_quick'] == 1  # it pays a quick cash-out account
    assert mule_world.loc['O', 'payers_mean_quick'] == 0


def test_account_that_never_pays_out_holds_for_a_week(mule_world):
    assert mule_world.loc['X', 'median_hold_minutes'] == 7 * 24 * 60
    assert mule_world.loc['X', 'quick_count'] == 0


def test_payment_after_an_hour_is_not_quick():
    f = build_features(payments([
        ('A', 'M', 1000, '2026-11-30 10:00'),
        ('M', 'X', 900, '2026-11-30 11:01'),
    ]))
    assert f.loc['M', 'quick_count'] == 0
    assert f.loc['M', 'median_hold_minutes'] == 61


def test_paid_out_ratio_is_capped_at_three():
    f = build_features(payments([
        ('A', 'M', 100, '2026-11-30 10:00'),
        ('M', 'X', 10000, '2026-11-30 10:05'),
    ]))
    assert f.loc['M', 'paid_out_ratio'] == 3


def test_input_order_does_not_matter(mule_world):
    shuffled = payments([
        ('M', 'X', 2900, '2026-11-30 10:30'),
        ('N', 'O', 500, '2026-11-30 02:00'),
        ('C', 'M', 1000, '2026-11-30 10:20'),
        ('A', 'M', 1000, '2026-11-30 10:00'),
        ('B', 'M', 1000, '2026-11-30 10:10'),
    ])
    pd.testing.assert_frame_equal(build_features(shuffled).sort_index(), mule_world.sort_index())


def test_amounts_and_times_as_text_are_accepted():
    f = build_features(payments([('A', 'M', '1000.50', '2026-11-30T10:00:00')]))
    assert f.loc['M', 'log_received'] == pytest.approx(np.log1p(1000.5))


def test_no_missing_values(mule_world):
    assert not mule_world.isna().any().any()


def test_rule_score_matches_the_app_formula(mule_world):
    # SQL (api/db/migrations/004): 35*3/20 + 25*(97-50)/50 + 25*3/10 + 0 = 5.25 + 23.5 + 7.5 = 36.25
    assert rule_score(mule_world).loc['M'] == 36
    assert rule_score(mule_world).loc['N'] == 0


def test_window_ignores_payments_outside_it():
    rows = [
        ('A', 'M', 1000, '2026-11-01 10:00'),   # 29 days before: outside a 7-day window
        ('B', 'M', 1000, '2026-11-30 10:00'),
        ('M', 'X', 900, '2026-11-30 10:10'),
        ('C', 'M', 1000, '2026-12-05 10:00'),   # after as_of
    ]
    f = build_features(payments(rows), as_of='2026-11-30 12:00', window='7D')
    assert f.loc['M', 'senders'] == 1 and f.loc['M', 'payments_in'] == 1
    assert 'C' not in f.index and 'A' not in f.index


def test_window_features_equal_batch_features_when_nothing_is_cut_off():
    # The scoring worker sees the window; the batch sees everything. Same payments, same numbers.
    rows = [
        ('A', 'M', 1000, '2026-11-30 10:00'), ('B', 'M', 1500, '2026-11-30 10:10'),
        ('M', 'X', 2300, '2026-11-30 10:30'), ('X', 'Y', 2000, '2026-11-30 11:00'),
    ]
    batch = build_features(payments(rows))
    live = build_features(payments(rows), as_of='2026-11-30 12:00', window='7D')
    pd.testing.assert_frame_equal(batch.sort_index(), live.sort_index(), rtol=1e-9)
