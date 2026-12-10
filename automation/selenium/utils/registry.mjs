// In-process state shared by the test helper (tc), the evidence hooks and the contract
// reporter. Mocha runs specs, hooks and reporter in one process (scripts/run.mjs).

/** id -> case metadata declared with tc() */
export const meta = new Map();
/** id -> what the test observed (set by tests through ctx.actual) */
export const actuals = new Map();
/** id -> reason the case is blocked (missing service or automation blocker) */
export const blocked = new Map();
/** id -> [{ attempt, status, files: [] }] evidence captured after each attempt */
export const evidence = new Map();
/** id -> { status, error, attempts, durationMs, firstAttemptStatus, firstError } */
export const outcomes = new Map();
/** hook failures: [{ suite: fullTitle, title, message }] */
export const hookFailures = [];

export function addEvidence(id, attempt, status, files) {
  const list = evidence.get(id) ?? [];
  list.push({ attempt, status, files });
  evidence.set(id, list);
}
