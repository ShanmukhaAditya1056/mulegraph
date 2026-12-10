"""Labelled sets made with the project's own data_generator/generate_data.py.

The live database was filled by that generator, so the model is also trained and
tested on its output: both the current version (orig_*) and the earlier committed
version (old_*: 50 accounts, random 5% mules that send large amounts), since the
live data contains payments from both. Its functions are called in memory only; nothing is loaded
into PostgreSQL or Neo4j. Needs the generator's environment (Faker):

  ..\\data_generator\\venv\\Scripts\\python.exe export_original_worlds.py
"""
import csv
import random
import sys
import uuid
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'data_generator'))
import generate_data as g  # noqa: E402

SEEDS = range(1, 21)
OLD_SEEDS = range(1, 61)


def world(seed: int):
    random.seed(seed)
    g.Faker.seed(seed)
    g.fake.unique.clear()
    # Same recipe as generate_data.py's __main__
    accs = g.generate_accounts(100)
    txns = g.generate_transactions(accs, 800)
    g.inject_task_scam(accs, txns, num_victims=8, layers=4)
    g.inject_task_scam(accs, txns, num_victims=5, layers=2)
    g.inject_investment_scam(accs, txns, num_victims=12)
    prefix = f'G{seed:02d}_'
    tx = [(prefix + t['sender_id'], prefix + t['receiver_id'], t['amount'], t['timestamp'].isoformat()) for t in txns]
    labels = [(prefix + a['account_id'], int(a['is_mule']), a['role']) for a in accs]
    return tx, labels


def old_world(seed: int):
    """The generator as committed in git (HEAD), before the scam patterns were added."""
    random.seed(seed)
    g.Faker.seed(seed)
    g.fake.unique.clear()
    accs = [{'account_id': str(uuid.UUID(int=random.getrandbits(128)))[:8], 'is_mule': random.random() < 0.05}
            for _ in range(50)]
    mules = [a for a in accs if a['is_mule']]
    tx = []
    for _ in range(500):
        if random.random() < 0.9 or not mules:
            sender = random.choice(accs)
            amount = round(random.uniform(100.0, 50000.0), 2)
        else:
            sender = random.choice(mules)
            amount = round(random.uniform(50000.0, 200000.0), 2)
        receiver = random.choice([a for a in accs if a['account_id'] != sender['account_id']])
        tx.append((sender['account_id'], receiver['account_id'], amount, g.fake.date_time_between(start_date='-30d', end_date='now')))
    prefix = f'O{seed:02d}_'
    rows = [(prefix + s, prefix + r, a, t.isoformat()) for s, r, a, t in tx]
    labels = [(prefix + a['account_id'], int(a['is_mule']), 'mule' if a['is_mule'] else 'legitimate') for a in accs]
    return rows, labels


def write(path, header, rows):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


if __name__ == '__main__':
    (HERE / 'data').mkdir(exist_ok=True)
    for seed in SEEDS:
        tx, labels = world(seed)
        write(HERE / 'data' / f'orig_{seed}_payments.csv', ['sender_id', 'receiver_id', 'amount', 'timestamp'], tx)
        write(HERE / 'data' / f'orig_{seed}_labels.csv', ['account_id', 'is_mule', 'role'], labels)
        print(f'orig {seed}: {len(tx)} payments, {sum(l[1] for l in labels)} mules')
    for seed in OLD_SEEDS:
        tx, labels = old_world(seed)
        write(HERE / 'data' / f'old_{seed}_payments.csv', ['sender_id', 'receiver_id', 'amount', 'timestamp'], tx)
        write(HERE / 'data' / f'old_{seed}_labels.csv', ['account_id', 'is_mule', 'role'], labels)
    print(f'old version: {len(OLD_SEEDS)} sets written')
