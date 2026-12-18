import { vi } from 'vitest';

/**
 * Fake Firebase: the token text decides who is signing in.
 *   "verified:<uid>"   -> a verified investigator (or customer)
 *   "unverified:<uid>" -> an account whose email is not verified
 *   anything else      -> rejected like an expired or forged token
 */
// Pushes are recorded, never sent.
const messaging = vi.hoisted(() => ({
  sendEachForMulticast: vi.fn(async (m: { tokens: string[] }) => ({ responses: m.tokens.map(() => ({ success: true })) })),
}));

vi.mock('../../src/config/firebase', () => ({
  adminAuth: {
    verifyIdToken: async (token: string) => {
      const [kind, uid, issuedAgo] = String(token).split(':');
      if ((kind === 'verified' || kind === 'unverified') && uid) {
        // "verified:<uid>:<seconds>" is a token issued that many seconds ago (default: now).
        const iat = Math.floor(Date.now() / 1000) - (Number(issuedAgo) || 0);
        return { uid, email: `${uid}@test.local`, email_verified: kind === 'verified', name: `Tester ${uid}`, iat };
      }
      throw Object.assign(new Error('invalid token'), { code: 'auth/argument-error' });
    },
    setCustomUserClaims: vi.fn(async () => undefined),
    revokeRefreshTokens: vi.fn(async () => undefined),
  },
  adminMessaging: () => messaging,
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
