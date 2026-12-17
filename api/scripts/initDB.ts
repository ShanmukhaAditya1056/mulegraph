import fs from 'fs';
import path from 'path';
import pool from '../src/db/postgres';

const initDB = async () => {
  try {
    console.log('Connecting to PostgreSQL...');
    const schemaPath = path.join(__dirname, '../db/schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    // Fresh databases only: schema.sql fails on one that already has the tables, so the
    // migrations (005 recreates audit_logs) never run over existing data.
    console.log('Executing schema.sql...');
    await pool.query(schemaSql);

    const migrationsPath = path.join(__dirname, '../db/migrations');
    for (const file of fs.readdirSync(migrationsPath).sort()) {
      console.log(`Executing ${file}...`);
      await pool.query(fs.readFileSync(path.join(migrationsPath, file), 'utf8'));
    }

    console.log('Successfully created all tables in the mulegraph database!');
  } catch (error) {
    console.error('Failed to initialize database:', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
};

initDB();
