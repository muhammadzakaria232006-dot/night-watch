import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
    exclude: ['src/tests/**/*.pg.test.ts'],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
