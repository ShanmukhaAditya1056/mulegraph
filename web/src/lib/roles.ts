// Roles, as in the API (api/src/lib/roles.ts). The API enforces them; here they only decide what to show.
export const ROLE_NAMES = {
  investigator: 'Investigator',
  supervisor: 'Supervisor',
  bank_analyst: 'Bank analyst',
  admin: 'Admin',
  auditor: 'Auditor',
} as const;
export type Role = keyof typeof ROLE_NAMES;

export const CASE_READERS: readonly Role[] = ['investigator', 'supervisor', 'admin', 'auditor'];
export const CASE_WORKERS: readonly Role[] = ['investigator', 'supervisor'];
export const SIMULATOR_USERS: readonly Role[] = ['investigator', 'supervisor', 'admin'];
export const ADMINS: readonly Role[] = ['admin'];

/** The signed-in person as the API knows them (GET /api/me). */
export type Profile = {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: Role | null; // null: waiting for an Admin
  orgId: number | null;
  orgName: string | null;
  active: boolean;
  createdAt: string;
};

export const hasRole = (profile: Profile | null, roles: readonly Role[]) => !!profile?.role && roles.includes(profile.role);

export const APPROVERS: readonly Role[] = ['supervisor'];
export const BANK_DESK: readonly Role[] = ['bank_analyst'];
export const ALL_ROLES: readonly Role[] = ['investigator', 'supervisor', 'bank_analyst', 'admin', 'auditor'];
export const REPORT_READERS: readonly Role[] = ['bank_analyst', 'supervisor', 'investigator'];
export const REPORT_REVIEWERS: readonly Role[] = ['bank_analyst', 'supervisor'];
