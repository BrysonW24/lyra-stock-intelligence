/**
 * One page asks who is signed in once, however many of its parts need to know. A route, an action or a script may sign
 * someone in or out part way, so there every ask is its own. A read kept for everyone can never use a reader's sign-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** React keeps one answer per page while it draws, and keeps nothing anywhere else. */
const page = vi.hoisted(() => ({ kept: null as Map<unknown, unknown> | null }));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  cache: (work: (...args: unknown[]) => unknown) => (...args: unknown[]) => {
    if (!page.kept) return work(...args);
    if (!page.kept.has(work)) page.kept.set(work, work(...args));
    return page.kept.get(work);
  },
}));
const request = vi.hoisted(() => ({ insideKeptRead: false }));
vi.mock('next/headers', () => ({
  cookies: async () => {
    if (request.insideKeptRead) throw new Error('used `cookies()` inside a function cached with `unstable_cache()`');
    return { getAll: () => [], set: () => undefined };
  },
}));
const auth = vi.hoisted(() => ({ asked: [] as (string | undefined)[], user: { id: 'u1' } as { id: string } | null, down: false }));
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getUser: async (jwt?: string) => {
        auth.asked.push(jwt);
        return auth.down ? { data: { user: null }, error: new Error('no answer') } : { data: { user: auth.user }, error: null };
      },
    },
  }),
}));

import { createSupabaseServerClient, getSessionUser } from '@/lib/supabase/server';

beforeEach(() => {
  page.kept = null;
  request.insideKeptRead = false;
  auth.asked.length = 0;
  auth.user = { id: 'u1' };
  auth.down = false;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
});

describe('who is signed in', () => {
  it('is asked once for a whole page, and every part is told the same', async () => {
    page.kept = new Map();
    const parts = await Promise.all([getSessionUser(), getSessionUser(), createSupabaseServerClient().then((client) => client!.auth.getUser()).then(({ data }) => data.user)]);
    expect(parts.map((user) => user?.id)).toEqual(['u1', 'u1', 'u1']);
    expect(auth.asked).toHaveLength(1);
  });

  it('is asked again for the next page, so nobody is given the reader before them', async () => {
    page.kept = new Map();
    expect((await getSessionUser())?.id).toBe('u1');
    page.kept = new Map();
    auth.user = { id: 'u2' };
    expect((await getSessionUser())?.id).toBe('u2');
    page.kept = new Map();
    auth.user = null;
    expect(await getSessionUser()).toBeNull();
  });

  it('is asked every time outside a page, where someone may sign in or out part way', async () => {
    const client = (await createSupabaseServerClient())!;
    expect((await client.auth.getUser()).data.user?.id).toBe('u1');
    auth.user = null;
    expect((await client.auth.getUser()).data.user).toBeNull();
    expect(await getSessionUser()).toBeNull();
    expect(auth.asked).toHaveLength(3);
  });

  it('is asked again on the same page after no answer came, so one slip does not sign the whole page out', async () => {
    page.kept = new Map();
    auth.down = true;
    expect(await getSessionUser()).toBeNull();
    auth.down = false;
    expect((await getSessionUser())?.id).toBe('u1');
    expect((await getSessionUser())?.id).toBe('u1');
    expect(auth.asked).toHaveLength(2);
  });

  it('is all that is shared: each part of the page still has a client of its own', async () => {
    page.kept = new Map();
    expect(await createSupabaseServerClient()).not.toBe(await createSupabaseServerClient());
  });

  it('asked about one sign-in by its own token, always asks', async () => {
    page.kept = new Map();
    const client = (await createSupabaseServerClient())!;
    await client.auth.getUser();
    await client.auth.getUser('another token');
    expect(auth.asked).toEqual([undefined, 'another token']);
  });

  it('is refused inside a read kept for everyone, even when the page has already asked', async () => {
    page.kept = new Map();
    await getSessionUser();
    request.insideKeptRead = true;
    await expect(createSupabaseServerClient()).rejects.toThrow('cookies()');
    await expect(getSessionUser()).rejects.toThrow('cookies()');
  });
});
