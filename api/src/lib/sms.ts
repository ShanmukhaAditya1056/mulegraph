/**
 * Simulated SMS. No message leaves this machine: the text is logged and kept in a short in-memory outbox
 * so a developer (or a test) can read the code. It is never put in an API response.
 * Only the development outbox endpoint of bank-sim and this module hold codes; production has neither.
 */
export interface SimulatedSms { to: string; text: string; at: number }
const outbox: SimulatedSms[] = [];

export const sendSimulatedSms = (to: string, text: string) => {
  outbox.push({ to, text, at: Date.now() });
  if (outbox.length > 50) outbox.shift();
  if (process.env.NODE_ENV !== 'test') console.log(`[simulated SMS to ${to}] ${text}`);
};

/** For tests and local development only. */
export const lastSimulatedSms = (to: string) => [...outbox].reverse().find((m) => m.to === to);
