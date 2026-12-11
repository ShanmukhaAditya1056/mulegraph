// In-process state shared by tc(), the evidence hooks and the results writer (scripts/run.mjs).

/** id -> case metadata declared with tc() */
export const meta = new Map();
/** id -> what the test observed (set through ctx.actual) */
export const actuals = new Map();
/** id -> reason the case is blocked */
export const blocked = new Map();
/** id -> reason the case is skipped as a known issue (config/quarantine.json) */
export const quarantined = new Map();
/** id -> [{ attempt, status, files }] evidence captured after each attempt */
export const evidence = new Map();
/** id -> { status, error, attempts, durationMs, firstAttemptStatus, firstError } */
export const outcomes = new Map();
/** setup hook failures: [{ suite, title, message }] */
export const hookFailures = [];

export function addEvidence(id, attempt, status, files) {
  const list = evidence.get(id) ?? [];
  list.push({ attempt, status, files });
  evidence.set(id, list);
}
