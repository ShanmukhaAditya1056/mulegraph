import { adminAuth } from '../config/firebase';
import { Role } from './roles';

/**
 * Copies a user's role to their Firebase custom claims, and ends their sessions when access is removed.
 * The API itself always checks the database, so a failure here never leaves anyone with access.
 */
export const mirrorToFirebase = async (uid: string, role: Role | null, orgId: number | null, endSessions: boolean) => {
  try {
    await adminAuth.setCustomUserClaims(uid, { role, orgId });
    if (endSessions) await adminAuth.revokeRefreshTokens(uid);
  } catch (error) {
    console.error('Could not update Firebase claims:', error);
  }
};
