import { defineConfig } from 'vitest/config';

// Integration tests run against a throwaway database `qcut_test` on the dev Postgres (port 5434),
// created and migrated by test/global-setup.ts. Start Postgres first: `npm run db:start`.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://qcut:qcut@localhost:5434/qcut_test?connection_limit=5',
      JOBS_ENABLED: 'false',
      OTP_DEV_ECHO: 'true',
    },
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
    pool: 'forks',
  },
});
