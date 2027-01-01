/** The shared store's requests are counted before they run out, without costing many more of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheGet, resetCacheForTests, upstashCommand, upstashPipeline } from '@/lib/cache';
import { readStoreUse, STORE_REQUESTS_A_MONTH } from '@/lib/store-use';

type Sent = { url: string; body: unknown };
const NEW_YEAR_IN_SYDNEY = new Date('2026-12-31T14:00:00Z');

/** A store that answers every call, or as told. */
function store(answer: (sent: Sent) => Response = ({ url }) => Response.json(url.endsWith('/pipeline') ? [{ result: 1 }, { result: 1 }, { result: 1 }] : { result: '1' })) {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = { url, body: JSON.parse(String(init.body)) as unknown };
    sent.push(call);
    return answer(call);
  });
  return sent;
}
const isCount = ({ body }: Sent) => Array.isArray(body) && Array.isArray(body[0]) && body[0][0] === 'INCRBY';

beforeEach(() => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example-redis.upstash.io');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.useFakeTimers({ toFake: ['Date'], now: NEW_YEAR_IN_SYDNEY });
  resetCacheForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetCacheForTests();
});

describe('counting the store\'s requests', () => {
  it('adds for the whole 500 when a call is the one that counts, its own two requests with it', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const sent = store();
    await upstashCommand(['INCR', 'x']);
    await upstashPipeline([['GET', 'a'], ['GET', 'b'], ['GET', 'c']]);
    // The month is UTC's: it is still December there on New Year's morning in Sydney.
    expect(sent.filter(isCount).map(({ body }) => (body as unknown[][])[0])).toEqual([['INCRBY', 'lyra:store-use:2026-12', 502], ['INCRBY', 'lyra:store-use:2026-12', 1502]]);
    expect(sent.filter(isCount).every(({ body }) => (body as unknown[][])[1]![0] === 'EXPIRE')).toBe(true);
  });

  it('comes to about the requests made, and adds under one in a hundred', async () => {
    // Every value a fair draw would give, once each.
    let draw = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => (draw++ % 1000) / 1000);
    const sent = store();
    for (let i = 0; i < 2000; i++) await upstashCommand(['GET', 'x']);
    const counted = sent.filter(isCount).reduce((sum, { body }) => sum + Number((body as unknown[][])[0]![2]), 0);
    expect(counted).toBe(2000 + 2 * sent.filter(isCount).length);
    expect(sent.length - 2000).toBeLessThan(20);
  });

  it('counts Solo, which Vercel runs as a preview, in the same total', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubEnv('VERCEL_ENV', 'preview');
    const sent = store();
    await upstashCommand(['GET', 'x']);
    expect(sent.filter(isCount).map(({ body }) => (body as unknown[][])[0])).toEqual([['INCRBY', 'lyra:store-use:2026-12', 502]]);
  });

  it.each(['development', ''])('counts nothing on a developer\'s machine (%s)', async (where) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubEnv('VERCEL_ENV', where);
    const sent = store();
    await upstashCommand(['GET', 'x']);
    expect(sent).toHaveLength(1);
  });

  it('counts nothing the store turned away', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubEnv('VERCEL_ENV', 'production');
    const refused = store(() => new Response('{"error":"ERR max requests limit exceeded."}', { status: 400 }));
    await expect(upstashCommand(['GET', 'x'])).rejects.toThrow();
    expect(refused).toHaveLength(1);
  });

  it('gives the reader their answer when the count cannot be saved', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    store((call) => {
      if (isCount(call)) throw new TypeError('fetch failed');
      return Response.json({ result: '7' });
    });
    for (let i = 0; i < 5; i++) expect(await cacheGet('k')).toBe(7);
  });
});

describe('reading the count', () => {
  it('gives the month, the count and what the plan allows', async () => {
    store(() => Response.json({ result: '412000' }));
    expect(await readStoreUse(NEW_YEAR_IN_SYDNEY)).toEqual({ month: '2026-12', requests: 412_000, limit: STORE_REQUESTS_A_MONTH });
  });

  it.each([
    ['nothing counted yet', () => Response.json({ result: null })],
    ['something that is not a count', () => Response.json({ result: 'many' })],
    ['a store that is over its limit', () => new Response('{"error":"ERR max requests limit exceeded."}', { status: 400 })],
  ])('says it is not known for %s, never none', async (_name, answer) => {
    store(answer);
    expect(await readStoreUse(NEW_YEAR_IN_SYDNEY)).toBeNull();
  });

  it('says it is not known where there is no shared store', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    expect(await readStoreUse(NEW_YEAR_IN_SYDNEY)).toBeNull();
  });
});
