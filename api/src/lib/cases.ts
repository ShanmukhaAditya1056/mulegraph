import { query } from '../db/postgres';

/**
 * The case state machine (MULEGRAPH_2.0_PLAN.md, section 8). `action_pending` and `action_taken`
 * are reached only through the bank action requests, never by hand.
 */
export const STATUSES = ['new', 'triage', 'investigating', 'escalated', 'action_pending', 'action_taken', 'closed'] as const;
export type Status = (typeof STATUSES)[number];

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  new: ['triage'],
  triage: ['investigating', 'closed'],
  investigating: ['escalated', 'closed'],
  escalated: ['investigating', 'closed'],
  action_pending: ['investigating'], // an action was refused or withdrawn; the actions routes move it forward
  action_taken: ['closed'],
  closed: ['investigating'],
};
/** Moves only the actions routes make. */
export const SYSTEM_ONLY: readonly Status[] = ['action_pending', 'action_taken'];
/** Only a supervisor takes a case out of escalation or reopens a closed one. */
export const SUPERVISOR_ONLY = (from: Status) => from === 'escalated' || from === 'closed';

export const DISPOSITIONS = ['confirmed_mule', 'unwitting_mule', 'victim_account', 'false_positive', 'insufficient_evidence', 'commercial_dispute'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

/** What a closed case teaches the model. Dispositions that prove nothing (insufficient evidence, a dispute) teach nothing. */
export const LABEL_OF: Record<Disposition, 'mule' | 'victim' | 'legit' | null> = {
  confirmed_mule: 'mule', unwitting_mule: 'mule', victim_account: 'victim', false_positive: 'legit',
  insufficient_evidence: null, commercial_dispute: null,
};

/** Minutes to a first action by tier of the account the case is about. */
export const SLA_MINUTES = { High: 60, Medium: 240, Low: 24 * 60 } as const;

type Db = { query: typeof query };

/** Adds one line to a case's history. */
export const addEvent = (caseId: number, actor: number | null, type: string, payload: Record<string, unknown> = {}, db: Db = { query }) =>
  db.query('INSERT INTO case_events (case_id, actor, type, payload) VALUES ($1, $2, $3, $4)', [caseId, actor, type, JSON.stringify(payload)]);
