/**
 * Gives a user a role from the command line. Needed once, to create the first Admin; after that
 * Admins manage everyone on the /admin page.
 *
 *   npx ts-node scripts/setRole.ts <email> <role> [organisation name]
 *
 * The person must have signed in once. Without an organisation name they keep their own, or get the default one.
 */
import pool from '../src/db/postgres';
import { ROLES, Role } from '../src/lib/roles';
import { mirrorToFirebase } from '../src/lib/claims';

const main = async () => {
  const [email, role, org] = process.argv.slice(2);
  if (!email || !ROLES.includes(role as Role)) {
    throw new Error(`Usage: npx ts-node scripts/setRole.ts <email> <${ROLES.join('|')}> [organisation name]`);
  }
  const orgId = org
    ? (await pool.query('SELECT id FROM organizations WHERE name = $1', [org])).rows[0]?.id
    : (await pool.query('SELECT id FROM organizations WHERE is_default')).rows[0]?.id;
  if (!orgId) throw new Error(org ? `No organisation called "${org}".` : 'No default organisation. Has migration 007 been applied?');

  const result = await pool.query(
    `UPDATE users SET role = $2, org_id = ${org ? '$3' : 'COALESCE(org_id, $3)'}, active = true WHERE LOWER(email) = LOWER($1) RETURNING id, firebase_uid, org_id`,
    [email, role, orgId]
  );
  const user = result.rows[0];
  if (!user) throw new Error(`No user with the email ${email}. Sign in to the app once, then run this again.`);
  await pool.query(`INSERT INTO audit_logs (user_id, action, target, metadata, client) VALUES ($1, 'set_access', $2, $3, 'script')`, [
    user.id, email, { to: { role, orgId: user.org_id, active: true } },
  ]);
  await mirrorToFirebase(user.firebase_uid, role as Role, user.org_id, false);
  console.log(`${email} is now ${role}.`);
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
