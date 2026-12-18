/** Simulated email. No message leaves this machine: only the subject is logged. */
export const sendSimulatedEmail = async (to: string, subject: string): Promise<void> => {
  if (process.env.NODE_ENV !== 'test') console.log(`[simulated email to ${to}] ${subject}`);
};
