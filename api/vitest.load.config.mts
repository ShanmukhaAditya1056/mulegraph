import { defineConfig } from 'vitest/config';
import base from './vitest.config.mts';

// Load tests: same database and fakes as the API tests, run on their own (npm run test:load).
export default defineConfig({
  test: {
    ...base.test,
    include: ['tests/load.test.ts'],
    exclude: [],
    testTimeout: 600000,
    reporters: ['default', ['junit', { outputFile: '../test-results/load-junit.xml', suiteName: 'Load' }]],
  },
});
