import { defineConfig } from 'vitest/config';

// Tests run against a separate database (mulegraph_test by default), rebuilt from
// db/schema.sql + db/migrations on every run. Firebase and Neo4j are replaced by fakes
// (tests/setup/mocks.ts), so no real accounts or graph database are needed.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,mts}'],
    exclude: ['tests/load.test.ts'],
    globalSetup: ['tests/setup/database.ts'],
    setupFiles: ['tests/setup/mocks.ts'],
    env: { PG_DATABASE: process.env.TEST_PG_DATABASE || 'mulegraph_test' },
    fileParallelism: false,
    testTimeout: 20000,
    onConsoleLog: () => false, // the API logs every query; keep test output readable
    reporters: ['default', ['junit', { outputFile: '../test-results/api-junit.xml', suiteName: 'API' }]],
  },
});
