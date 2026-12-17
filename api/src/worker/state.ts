import Redis from 'ioredis';
import { PaymentEvent } from '../lib/streams';

/**
 * Rolling per-account state: each account's payments of the last 7 days, in a Redis sorted set
 * scored by payment time. The worker reads an account's window from here, so it never scans the
 * payments table to score one payment.
 */
export type Pay = { i: string; s: string; r: string; a: number; t: number };

export const WINDOW_MS = 7 * 24 * 3600 * 1000;
const PER_ACCOUNT_CAP = 300; // newest payments kept per account
const NEIGHBOURS = 10; // counterparties whose payments go to the model, for the network features
const PER_NEIGHBOUR = 15;
const OWN_FOR_MODEL = 100; // newest payments of the account itself that go to the model

const key = (id: string) => `mg:acct:${id}:tx`;
const parse = (members: string[]): Pay[] => members.map((m) => JSON.parse(m));

/** Adds the payment to both accounts and drops what fell out of the window. Calling it twice changes nothing. */
export const recordPayment = async (redis: Redis, e: PaymentEvent) => {
  const member = JSON.stringify({ i: e.txn_id, s: e.sender_id, r: e.receiver_id, a: e.amount, t: e.ts } satisfies Pay);
  const pipe = redis.pipeline();
  for (const id of new Set([e.sender_id, e.receiver_id])) {
    pipe.zadd(key(id), e.ts, member);
    pipe.zremrangebyscore(key(id), '-inf', e.ts - WINDOW_MS);
    pipe.zremrangebyrank(key(id), 0, -(PER_ACCOUNT_CAP + 1));
    pipe.pexpire(key(id), WINDOW_MS);
  }
  await pipe.exec();
};

/** The account's payments in the 7 days up to `asOf`, oldest first. */
export const windowOf = async (redis: Redis, id: string, asOf: number): Promise<Pay[]> =>
  parse(await redis.zrangebyscore(key(id), asOf - WINDOW_MS, asOf));

/** Recent payments of the accounts this one deals with (up to 10, newest first), with the account's own. */
export const neighbourhood = async (redis: Redis, id: string, own: Pay[], asOf: number): Promise<Pay[]> => {
  const others: string[] = [];
  for (const p of [...own].reverse()) {
    const other = p.s === id ? p.r : p.s;
    if (!others.includes(other)) others.push(other);
    if (others.length >= NEIGHBOURS) break;
  }
  const pipe = redis.pipeline();
  for (const o of others) pipe.zrevrangebyscore(key(o), asOf, asOf - WINDOW_MS, 'LIMIT', 0, PER_NEIGHBOUR);
  const results = (await pipe.exec()) ?? [];
  const byTxn = new Map<string, Pay>(own.slice(-OWN_FOR_MODEL).map((p) => [p.i, p]));
  for (const [err, members] of results) {
    if (err) throw err;
    for (const p of parse(members as string[])) byTxn.set(p.i, p);
  }
  return [...byTxn.values()];
};
