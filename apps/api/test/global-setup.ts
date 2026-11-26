/**
 * Creates and migrates the throwaway database `qcut_test` on the dev Postgres (port 5434).
 * Start Postgres first: `npm run db:start`. The dev database `qcut` is never touched.
 */
import { PrismaClient } from '@prisma/client';
import { execSync } from 'node:child_process';
import path from 'node:path';

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://qcut:qcut@localhost:5434/qcut_test';

export default async function setup() {
  const adminUrl = TEST_DB_URL.replace(/\/[^/?]+(\?.*)?$/, '/qcut$1');
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  try {
    const rows = await admin.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = 'qcut_test'`;
    if (!rows.length) await admin.$executeRawUnsafe('CREATE DATABASE qcut_test');
  } finally {
    await admin.$disconnect();
  }
  execSync('npx prisma migrate deploy', { cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATABASE_URL: TEST_DB_URL }, stdio: 'pipe' });
}
