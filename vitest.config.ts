import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'apps/api/tests/**/*.test.ts',
      'apps/web/tests/**/*.test.{ts,tsx}',
      'packages/agent-client/tests/**/*.test.ts',
    ],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
