import { defineConfig } from 'vitest/config';

// Unit tests run in Node; no DOM is needed because the logic modules are environment-agnostic.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    restoreMocks: true,
  },
});
