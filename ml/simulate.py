"""Labelled practice data for training and testing the mule model.

Extends the patterns in data_generator/generate_data.py (task scam, investment
scam) with more scam shapes and, on purpose, honest accounts that look
suspicious (busy merchants, payroll, family "hub" accounts that forward money)
and quiet mules that look normal. Without those hard cases the test would be
too easy and the accuracy meaningless.

Nothing here touches the live database.
"""
from datetime import datetime, timedelta
import numpy as np
import pandas as pd

MINUTE = timedelta(minutes=1)


class World:
    def __init__(self, seed: int, n_accounts: int, days: int = 60):
        self.rng = np.random.default_rng(seed)
        self.start = datetime(2026, 1, 1)
        self.days = days
        self.rows: list[tuple] = []
        self.ids = [f'A{seed:02d}{i:05d}' for i in range(n_accounts)]
        self.role: dict[str, str] = {}

    # ── helpers ──
    def t(self, lo_day=0.0, hi_day=None):
        hi_day = self.days if hi_day is None else hi_day
        return self.start + timedelta(days=float(self.rng.uniform(lo_day, hi_day)))

    def pay(self, s, r, amount, when):
        if s != r:
            self.rows.append((s, r, round(float(amount), 2), when))

    def amount(self, median, spread=0.8):
        return max(10.0, self.rng.lognormal(np.log(median), spread))

    def take(self, pool, k):
        k = min(k, len(pool))
        picked = list(self.rng.choice(pool, size=k, replace=False))
        for p in picked:
            pool.remove(p)
        return picked

    # ── build ──
    def build(self):
        free = list(self.ids)
        self.rng.shuffle(free)
        n = len(self.ids)

        merchants = self.take(free, int(n * 0.05))
        payroll = self.take(free, int(n * 0.01))
        hubs = self.take(free, int(n * 0.03))
        n_mules = int(n * 0.05)
        mules = self.take(free, n_mules)
        users = free  # everyone else is an ordinary person
        for a in merchants: self.role[a] = 'merchant'
        for a in payroll: self.role[a] = 'payroll'
        for a in hubs: self.role[a] = 'family_hub'
        for a in users: self.role[a] = 'user'

        everyone = users + merchants + hubs + payroll + mules

        # Ordinary life: people pay people and shops. Mules live ordinary lives too (rented accounts).
        for a in users + hubs + mules:
            for _ in range(self.rng.poisson(12)):
                to = self.rng.choice(merchants) if self.rng.random() < 0.55 else self.rng.choice(everyone)
                self.pay(a, to, self.amount(700), self.t())

        # Merchants: many customers in; settle to a few suppliers every few days. Some pass most of it on.
        daily = {}
        merchant_set = set(merchants)
        for s, r, amt, when in self.rows:
            if r in merchant_set:
                key = (r, (when - self.start).days)
                daily[key] = daily.get(key, 0.0) + amt
        for m in merchants:
            suppliers = list(self.rng.choice(everyone, size=self.rng.integers(1, 4), replace=False))
            share = self.rng.uniform(0.4, 0.97)
            every = int(self.rng.integers(2, 8))
            for day in range(0, self.days, every):
                takings = sum(daily.get((m, d), 0.0) for d in range(day, day + every)) or 5000
                self.pay(m, self.rng.choice(suppliers), takings * share, self.start + timedelta(days=day + every, hours=float(self.rng.uniform(9, 20))))

        # Payroll: a few big deposits, then salaries to many people at month start.
        for p in payroll:
            staff = list(self.rng.choice(users, size=self.rng.integers(8, 40), replace=False))
            for month in range(0, self.days, 30):
                fund = self.rng.uniform(3e5, 2e6)
                self.pay(self.rng.choice(merchants), p, fund, self.start + timedelta(days=month + 0.5))
                for s in staff:
                    self.pay(p, s, fund / len(staff) * self.rng.uniform(0.7, 1.0), self.start + timedelta(days=month + 1, hours=float(self.rng.uniform(10, 12))))

        # Family hubs: relatives send in, the hub forwards to one person, sometimes within the hour.
        for h in hubs:
            family = list(self.rng.choice(users, size=self.rng.integers(3, 9), replace=False))
            target = self.rng.choice(users)
            for _ in range(self.rng.integers(2, 6)):
                when = self.t()
                total = 0.0
                for f in family:
                    amt = self.amount(3000)
                    total += amt
                    self.pay(f, h, amt, when - MINUTE * float(self.rng.uniform(0, 600)))
                self.pay(h, target, total * self.rng.uniform(0.6, 1.0), when + MINUTE * float(self.rng.uniform(10, 600)))

        # Scams. Victims are ordinary users; every account used to move the money is a mule.
        rings = [mules[i:i + 6] for i in range(0, len(mules), 6)]
        for ring in rings:
            kind = self.rng.choice(['task', 'investment', 'smurf', 'chain'], p=[0.35, 0.25, 0.2, 0.2])
            getattr(self, f'_{kind}_ring')(ring, users)
            for m in ring:
                self.role.setdefault(m, f'mule_{kind}')

        df = pd.DataFrame(self.rows, columns=['sender_id', 'receiver_id', 'amount', 'timestamp'])
        labels = pd.Series({a: int(r.startswith('mule')) for a, r in self.role.items()}, name='is_mule')
        roles = pd.Series(self.role, name='role')
        return df, labels, roles

    def _victims(self, users, k):
        return list(self.rng.choice(users, size=min(k, len(users)), replace=False))

    def _task_ring(self, ring, users):
        """Task scam (as in generate_data.py): victims pay a collector, who fans out within minutes."""
        collector, layers = ring[0], ring[1:] or ring[:1]
        self.role[collector] = 'mule_collection'
        for _ in range(self.rng.integers(1, 4)):
            base = self.t(1, self.days - 1)
            total = 0.0
            for v in self._victims(users, int(self.rng.integers(4, 25))):
                amt = self.amount(9000, 0.5)
                total += amt
                self.pay(v, collector, amt, base - MINUTE * float(self.rng.uniform(1, 90)))
            for l in layers:
                self.pay(collector, l, total * self.rng.uniform(0.85, 0.98) / len(layers), base + MINUTE * float(self.rng.uniform(2, 40)))
                self.pay(l, self.rng.choice(users), total * 0.9 / len(layers), base + MINUTE * float(self.rng.uniform(45, 180)))

    def _investment_ring(self, ring, users):
        """Investment scam (as in generate_data.py): big deposits over days, cashed out in chunks."""
        collector, cash_out = ring[0], ring[1:] or ring[:1]
        self.role[collector] = 'mule_investment_collection'
        base = self.t(0, self.days - 10)
        total = 0.0
        for v in self._victims(users, int(self.rng.integers(6, 30))):
            amt = self.amount(60000, 0.7)
            total += amt
            self.pay(v, collector, amt, base + timedelta(hours=float(self.rng.uniform(0, 96))))
        chunks = int(self.rng.integers(2, 6))
        for i in range(chunks):
            self.pay(collector, self.rng.choice(cash_out), total * 0.95 / chunks, base + timedelta(hours=96 + i * float(self.rng.uniform(8, 24))))

    def _smurf_ring(self, ring, users):
        """Low and slow: a few senders each, small amounts, money moves on hours later. Hard to spot."""
        for m in ring:
            for _ in range(self.rng.integers(2, 6)):
                when = self.t(0, self.days - 1)
                total = 0.0
                for v in self._victims(users, int(self.rng.integers(2, 5))):
                    amt = self.amount(2500, 0.4)
                    total += amt
                    self.pay(v, m, amt, when - timedelta(hours=float(self.rng.uniform(0, 6))))
                self.pay(m, self.rng.choice(ring), total * self.rng.uniform(0.7, 0.95), when + timedelta(hours=float(self.rng.uniform(1, 12))))

    def _chain_ring(self, ring, users):
        """Layering chain: money hops mule to mule within minutes, then to a cash-out account."""
        for _ in range(self.rng.integers(1, 4)):
            when = self.t(1, self.days - 1)
            amt = 0.0
            for v in self._victims(users, int(self.rng.integers(1, 6))):
                a = self.amount(20000, 0.5)
                amt += a
                self.pay(v, ring[0], a, when - MINUTE * float(self.rng.uniform(1, 30)))
            for i in range(len(ring) - 1):
                amt *= self.rng.uniform(0.9, 0.99)
                when += MINUTE * float(self.rng.uniform(3, 50))
                self.pay(ring[i], ring[i + 1], amt, when)


def make_world(seed: int, n_accounts: int = 3000):
    """Returns (payments, is_mule labels, roles) for one generated world."""
    return World(seed, n_accounts).build()
