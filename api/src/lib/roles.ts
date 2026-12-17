/** Roles, as in MULEGRAPH_2.0_PLAN.md section 2. A user with no role (null) can only see that they are waiting. */
export const ROLES = ['investigator', 'supervisor', 'bank_analyst', 'admin', 'auditor'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that see every organisation, with names and UPI IDs masked. The others see only their own. */
export const SEES_ALL: readonly Role[] = ['admin', 'auditor'];
export const CASE_READERS: readonly Role[] = ['investigator', 'supervisor', 'admin', 'auditor'];
export const CASE_WORKERS: readonly Role[] = ['investigator', 'supervisor'];
export const SIMULATOR_USERS: readonly Role[] = ['investigator', 'supervisor', 'admin'];
/** Checkers of a bank action request (never the person who asked for it). */
export const APPROVERS: readonly Role[] = ['supervisor'];
/** The bank's own desk: accepts or rejects action requests for accounts the bank holds. */
export const BANK_DESK: readonly Role[] = ['bank_analyst'];
