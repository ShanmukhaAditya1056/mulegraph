// Sends payments to the ingest endpoint at a fixed rate, mostly ordinary ones plus a few mule hubs
// that many accounts pay and that pass the money straight on, so alerts are raised during the run.
//
//   k6 run -e URL=http://localhost:5000 -e KEY=<INGEST_API_KEY> -e RATE=20 -e DURATION=5m scripts/loadtest/ingest.k6.js
//   (or through Docker: see scripts/loadtest/README.md)
//
// k6 only sees the HTTP answer. Payment-to-alert time is read afterwards from the database and the
// stream: cd api && npx ts-node scripts/latencyReport.ts <RUN>   (RUN is printed at the end).
import http from 'k6/http';
import { check } from 'k6';

const RATE = Number(__ENV.RATE || 20);
const RUN = __ENV.RUN || Date.now().toString(36);
const HUBS = 10;

export const options = {
  scenarios: {
    payments: {
      executor: 'constant-arrival-rate', rate: RATE, timeUnit: '1s', duration: __ENV.DURATION || '5m',
      preAllocatedVUs: 50, maxVUs: 200,
    },
  },
  thresholds: { http_req_failed: ['rate<0.001'], http_req_duration: ['p(95)<500'] },
};

const pick = (n) => Math.floor(Math.random() * n);

export default function () {
  const n = __ITER;
  const roll = Math.random();
  let sender, receiver, amount;
  if (roll < 0.15) { // someone pays a mule hub
    receiver = `lt_${RUN}_hub${pick(HUBS)}`;
    sender = `lt_${RUN}_victim${pick(5000)}`;
    amount = 3000 + pick(7000);
  } else if (roll < 0.3) { // a mule hub passes money on
    sender = `lt_${RUN}_hub${pick(HUBS)}`;
    receiver = `lt_${RUN}_exit${pick(HUBS)}`;
    amount = 2800 + pick(6500);
  } else { // ordinary payment
    sender = `lt_${RUN}_user${pick(1500)}`;
    receiver = `lt_${RUN}_user${pick(1500)}`;
    if (sender === receiver) receiver += 'b';
    amount = 50 + pick(5000);
  }
  const res = http.post(`${__ENV.URL || 'http://localhost:5000'}/api/ingest/transactions`, JSON.stringify({
    txn_id: `LT-${RUN}-${__VU}-${n}`, sender_id: sender, receiver_id: receiver, amount,
    event_time: new Date().toISOString(), upi_id: `${sender}@okaxis`, channel: 'loadtest',
  }), { headers: { 'content-type': 'application/json', 'x-ingest-key': __ENV.KEY } });
  check(res, { accepted: (r) => r.status === 202 });
}

export function teardown() {
  console.log(`RUN=${RUN}`);
}
