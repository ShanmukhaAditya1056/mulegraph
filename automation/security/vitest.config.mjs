import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

// Files run one at a time in name order: 00-* auth matrix, 10-* platform, 20-* read-only
// checks against the seed, 30-* writes (which change the counts the 20-* files assert).
class NameOrderSequencer extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

export default defineConfig({
  test: {
    include: ['tests/**/*.test.mjs'],
    fileParallelism: false,
    sequence: { sequencer: NameOrderSequencer, shuffle: false },
    retry: 1,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    reporters: ['default', './lib/contract-reporter.mjs'],
  },
});
