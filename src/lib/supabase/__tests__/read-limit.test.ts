/** The real database library against a database that never answers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));

import { nobodySignedIn } from '@/lib/auth/sign-in-check';
import { getDashboardData } from '@/lib/data';
import { READ_LIMIT_MS } from '@/lib/supabase/read-limit';
import { createSupabasePublicClient, createSupabaseServerClient } from '@/lib/supabase/server';

const SIGNED_IN = `base64-${Buffer.from(JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'u1' } })).toString('base64url')}`;
const never = () => new Promise<Response>(() => {});
const asks = (answer: (url: string) => Promise<Response>) => {
  const ask = vi.fn(async (url: string | URL | Request) => answer(String(url)));
  vi.stubGlobal('fetch', ask);
  return ask;
};
/** What a promise has come to so far, without waiting for it. */
const soFar = <T>(work: PromiseLike<T>) => {
  const seen: { value?: T } = {};
  void Promise.resolve(work).then((value) => { seen.value = value; });
  return seen;
};

beforeEach(() => {
  vi.useFakeTimers();
  jar.clear();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a database that never answers', () => {
  it.each([
    ["the reader's client", createSupabaseServerClient],
    ['the public client', async () => createSupabasePublicClient()],
  ])('ends a read from %s at the limit, having asked once', async (_name, make) => {
    const ask = asks(never);
    const read = soFar((await make())!.from('stock_tickers').select('symbol'));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS - 1);
    expect(read.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(read.value).toMatchObject({ data: null, error: { message: expect.stringContaining('No answer in time') } });
    // The library asks three more times after most errors, which would make the wait four times as long.
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS * 4);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('never cuts off a save, which may have been made', async () => {
    asks(never);
    const save = soFar((await createSupabaseServerClient())!.from('watchlist_items').insert({ symbol: 'QRSB' }));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS * 3);
    expect(save.value).toBeUndefined();
  });

  it('is not read as nobody signed in', async () => {
    jar.set('sb-x-auth-token', SIGNED_IN);
    asks(never);
    const asked = soFar((await createSupabaseServerClient())!.auth.getUser());
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
    expect(asked.value?.data.user).toBeNull();
    expect(nobodySignedIn(asked.value?.error)).toBe(false);
    expect(jar.get('sb-x-auth-token')).toBe(SIGNED_IN);
  });

  it('leaves the pages saying the data could not be read', async () => {
    const ask = asks(never);
    const page = soFar(getDashboardData());
    // The list of companies is asked for a second, plainer way when the first fails: two waits, and no more.
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS * 2);
    expect(ask).toHaveBeenCalled();
    expect(page.value).toMatchObject({ unavailable: true, signals: [], portfolio: [] });
  });
});

it('leaves an answer that comes in time as it was', async () => {
  asks(async () => {
    await new Promise((resolve) => setTimeout(resolve, READ_LIMIT_MS - 1_000));
    return Response.json([{ symbol: 'QRSB' }]);
  });
  const read = soFar((await createSupabaseServerClient())!.from('stock_tickers').select('symbol'));
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS - 1_000);
  expect(read.value).toMatchObject({ data: [{ symbol: 'QRSB' }], error: null });
  expect(vi.getTimerCount()).toBe(0);
});
