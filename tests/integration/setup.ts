// Runs before every integration test file: test database + stand-ins for the Next.js request APIs.
import { afterAll, vi } from 'vitest';
import { useTestDatabase } from './env';

useTestDatabase();

// A tiny cookie jar standing in for the browser (sign-in cookie).
const jar = vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { __testCookies?: Map<string, string> }).__testCookies = m;
  return m;
});

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string | { name: string; value: string }, value?: string) => {
      if (typeof name === 'object') jar.set(name.name, name.value);
      else jar.set(name, value ?? '');
    },
    delete: (name: string) => jar.delete(name),
    has: (name: string) => jar.has(name),
  }),
}));

// Page refreshes and redirects don't apply outside Next.js.
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

afterAll(async () => {
  // Close the MySQL pool so the next test file starts clean.
  const g = globalThis as { mysqlPool?: { end: () => Promise<void> } };
  await g.mysqlPool?.end().catch(() => {});
  g.mysqlPool = undefined;
});
