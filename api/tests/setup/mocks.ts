import { vi } from 'vitest';

/**
 * Fake Firebase: the token text decides who is signing in.
 *   "verified:<uid>"   -> a verified investigator
 *   "unverified:<uid>" -> an account whose email is not verified
 *   anything else      -> rejected like an expired or forged token
 */
vi.mock('../../src/config/firebase', () => ({
  adminAuth: {
    verifyIdToken: async (token: string) => {
      const [kind, uid] = String(token).split(':');
      if ((kind === 'verified' || kind === 'unverified') && uid) {
        return { uid, email: `${uid}@test.local`, email_verified: kind === 'verified', name: `Tester ${uid}` };
      }
      throw Object.assign(new Error('invalid token'), { code: 'auth/argument-error' });
    },
    setCustomUserClaims: vi.fn(async () => undefined),
    revokeRefreshTokens: vi.fn(async () => undefined),
  },
}));

// No graph database in tests: every Neo4j query fails, as when Neo4j is down.
vi.mock('../../src/db/neo4j', () => {
  const session = () => ({
    run: async () => {
      throw new Error('Neo4j is not available in tests');
    },
    close: async () => undefined,
  });
  return { default: { session }, getSession: session, testNeo4jConnection: async () => false };
});
