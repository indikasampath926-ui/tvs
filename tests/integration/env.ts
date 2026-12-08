// Database settings for integration tests: your .env.local connection, but ALWAYS a separate database.
import fs from 'node:fs';
import path from 'node:path';

export const TEST_DB = process.env.TEST_DB_NAME ?? 'motocare_test';

/** Loads .env.local (host / user / password) and points DB_NAME at the test database. */
export function useTestDatabase() {
  const file = path.resolve(import.meta.dirname, '../../.env.local');
  if (fs.existsSync(file)) process.loadEnvFile(file);
  // Safety: never run the tests against the real data.
  if (!/_test$/.test(TEST_DB)) throw new Error(`Test database name must end with "_test" (got "${TEST_DB}").`);
  process.env.DB_NAME = TEST_DB;
  // Tests use the local MySQL only, not a cloud database.
  delete process.env.DB_SSL;
}
