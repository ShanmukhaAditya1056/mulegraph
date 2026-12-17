import { Pay } from './state';

const ML_URL = () => process.env.ML_URL || 'http://localhost:8000';
const TIMEOUT_MS = 300;
const FAILURES_BEFORE_PAUSE = 5;
const MAX_IN_FLIGHT = 6; // more at once only makes every call slower; the rest wait their turn
const PAUSE_MS = 5000;

export type MlAnswer = { probability: number; model_version: string };
export type MlScorer = (accountId: string, payments: Pay[], asOf: number) => Promise<MlAnswer | null>;

let failures = 0;
let pausedUntil = 0;
let inFlight = 0;
const waiting: (() => void)[] = [];
const acquire = async () => {
  if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve));
  else inFlight++;
};
const release = () => {
  const next = waiting.shift();
  if (next) next(); // hands its place on
  else inFlight--;
};

/**
 * Asks the ML service for the account's mule probability. Returns null on a timeout or any error;
 * the worker then scores from the rules alone. After 5 failures in a row it stops asking for 5 s,
 * so a dead service does not add 300 ms to every payment.
 */
export const scoreWithMl: MlScorer = async (accountId, payments, asOf) => {
  if (Date.now() < pausedUntil) return null;
  await acquire(); // the 300 ms clock starts when the call is sent, not while it waits
  try {
    const res = await fetch(`${ML_URL()}/score`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        account_id: accountId,
        as_of: new Date(asOf).toISOString(),
        payments: payments.map((p) => ({ sender_id: p.s, receiver_id: p.r, amount: p.a, timestamp: new Date(p.t).toISOString() })),
      }),
    });
    if (!res.ok) throw new Error(`ML /score answered ${res.status}`);
    const body = (await res.json()) as MlAnswer;
    failures = 0;
    return body;
  } catch {
    if (++failures >= FAILURES_BEFORE_PAUSE) {
      pausedUntil = Date.now() + PAUSE_MS;
      failures = 0;
    }
    return null;
  } finally {
    release();
  }
};

/** For tests. */
export const resetMlBreaker = () => {
  failures = 0;
  pausedUntil = 0;
  inFlight = 0;
  waiting.length = 0;
};
