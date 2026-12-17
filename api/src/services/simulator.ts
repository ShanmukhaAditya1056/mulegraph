import { ingestPayment, PaymentInput } from './ingest';

/**
 * Demo traffic. It does not score, save to Neo4j or push anything itself: it sends payments to the
 * same ingest path a bank would use, and the worker does the rest.
 */
let simulationInterval: NodeJS.Timeout | null = null;
let counter = 0;

const MOCK_ACCOUNTS = ['acc_user123', 'acc_user456', 'mule_account_01', 'mule_account_02', 'merchant_88', 'acc_user999', 'suspect_acc_03'];
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const txnId = () => `TXN-SIM-${Date.now()}-${counter++}`;
const upiOf = (account: string) => `${account}@ybl`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const send = async (p: Omit<PaymentInput, 'txn_id' | 'channel'>) => {
  try {
    await ingestPayment({ txn_id: txnId(), channel: 'simulator', ...p });
  } catch (err) {
    console.error('[Simulator] Ingest failed:', (err as Error).message);
  }
};

const randomPayment = () => {
  const sender_id = pick(MOCK_ACCOUNTS);
  let receiver_id = pick(MOCK_ACCOUNTS);
  while (receiver_id === sender_id) receiver_id = pick(MOCK_ACCOUNTS);
  return send({ sender_id, receiver_id, amount: Math.round(Math.random() * 100000 * 100) / 100, upi_id: upiOf(sender_id) });
};

/**
 * One mule ring: `payers` victims each pay a hub account about Rs 4,000 to 9,500, and the hub passes
 * 95% of each payment on to a cash-out account within seconds. Fresh account names every time, so
 * it can be run repeatedly.
 */
export const runRingScenario = async ({ payers = 10, pauseMs = 300 } = {}) => {
  const run = Date.now().toString(36);
  const hub = `ring_hub_${run}`;
  const exit = `ring_exit_${run}`;
  for (let i = 1; i <= payers; i++) {
    const victim = `ring_payer_${run}_${i}`;
    const amount = Math.round(4000 + Math.random() * 5500);
    await send({ sender_id: victim, receiver_id: hub, amount, upi_id: upiOf(victim) });
    await wait(pauseMs);
    await send({ sender_id: hub, receiver_id: exit, amount: Math.round(amount * 0.95), upi_id: upiOf(hub) });
  }
  return { hub, exit, payers };
};

export const startSimulation = (scenario: 'normal' | 'ring' = 'normal') => {
  if (scenario === 'ring') {
    void runRingScenario();
    return;
  }
  if (simulationInterval) return;
  console.log('[Simulator] Starting live simulation...');
  simulationInterval = setInterval(randomPayment, 3000); // every 3 seconds
};

export const stopSimulation = () => {
  if (simulationInterval) {
    clearInterval(simulationInterval);
    simulationInterval = null;
    console.log('[Simulator] Stopped live simulation.');
  }
};
