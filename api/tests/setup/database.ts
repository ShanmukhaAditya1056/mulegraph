import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { seedSql } from './fixtures';

dotenv.config({ quiet: true });

const root = path.resolve(__dirname, '../..');

/**
 * Test database only: new users start as investigators of the default organisation, so a test can
 * sign anyone in. A uid beginning with "new-" starts without a role, as everyone does in the real app.
 */
const GIVE_ROLES = `
  CREATE FUNCTION test_give_role() RETURNS trigger AS $$ BEGIN
    IF NEW.firebase_uid NOT LIKE 'new-%' THEN
      NEW.role := 'investigator';
      NEW.org_id := (SELECT id FROM organizations WHERE is_default);
    END IF;
    RETURN NEW;
  END $$ LANGUAGE plpgsql;
  CREATE TRIGGER test_give_role BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION test_give_role();`;

/** Recreates the test database from the real schema and migrations, then loads the fixtures. */
export default async function setup() {
  const testDb = process.env.TEST_PG_DATABASE || 'mulegraph_test';
  if (testDb === (process.env.PG_DATABASE || 'mulegraph')) {
    throw new Error('TEST_PG_DATABASE must not be the real database');
  }
  const cfg = {
    user: process.env.PG_USER || 'postgres',
    host: process.env.PG_HOST || 'localhost',
    password: process.env.PG_PASSWORD || 'password',
    port: parseInt(process.env.PG_PORT || '5432', 10),
  };
  const admin = new Client({ ...cfg, database: 'postgres' });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${testDb}"`);
  await admin.end();

  const db = new Client({ ...cfg, database: testDb });
  await db.connect();
  const migrations = fs.readdirSync(path.join(root, 'db/migrations')).sort();
  for (const file of ['db/schema.sql', ...migrations.map((m) => `db/migrations/${m}`)]) {
    await db.query(fs.readFileSync(path.join(root, file), 'utf8'));
  }
  await db.query(GIVE_ROLES);
  await db.query(seedSql());
  await db.query('REFRESH MATERIALIZED VIEW account_risk');
  await db.end();
}
