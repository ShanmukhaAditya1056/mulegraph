"""Sends one mule ring through the ingest endpoint, as a bank's payment switch would:
10 payers each pay a hub, and the hub passes 95% on within a minute. Prints the hub's name.

  python scripts/send_ring.py [--url http://localhost:5000] [--key KEY]   (key: INGEST_API_KEY)
"""
import argparse
import json
import os
import time
import urllib.request
from datetime import datetime, timezone


def post(url, key, body):
    req = urllib.request.Request(f'{url}/api/ingest/transactions', json.dumps(body).encode(), {'content-type': 'application/json', 'x-ingest-key': key})
    return json.load(urllib.request.urlopen(req))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='http://localhost:5000')
    ap.add_argument('--key', default=os.getenv('INGEST_API_KEY', ''))
    ap.add_argument('--payers', type=int, default=10)
    a = ap.parse_args()
    run = format(int(time.time()), 'x')
    hub, exit_ = f'ring_hub_{run}', f'ring_exit_{run}'
    now = lambda: datetime.now(timezone.utc).isoformat()
    for i in range(a.payers):
        victim = f'ring_payer_{run}_{i}'
        amount = 4000 + 550 * i
        post(a.url, a.key, {'txn_id': f'RING-{run}-{i}-in', 'sender_id': victim, 'receiver_id': hub, 'amount': amount, 'event_time': now(), 'upi_id': f'{victim}@okaxis', 'channel': 'ring-demo'})
        time.sleep(0.2)
        post(a.url, a.key, {'txn_id': f'RING-{run}-{i}-out', 'sender_id': hub, 'receiver_id': exit_, 'amount': round(amount * 0.95), 'event_time': now(), 'upi_id': f'{hub}@okaxis', 'channel': 'ring-demo'})
    print(hub)
