import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheWarning } from '../../../scripts/lib/shared-cache.mjs';
import { cached, cacheGet, cacheGetOrThrow, cacheSet, cacheBackendName, cacheBackendStatus, isStoreOverLimit, resetCacheForTests, storePrefix, upstashCommand, upstashPipeline } from '@/lib/cache';

/**
 * The cache contract: Redis (Upstash REST) when configured, in-process fallback otherwise,
 * and EVERY backend failure degrades to a miss - caching may never break a request.
 */
describe('cache', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    // Hermetic: a developer/CI shell may export REAL Upstash creds (they are in
    // .env.example) - blank all four selection vars so the memory suite can never
    // pick the upstash backend and write to a live Redis from a unit test.
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.unstubAllGlobals();
    resetCacheForTests();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    resetCacheForTests();
  });

  describe('memory backend (no Redis env)', () => {
    it('is selected when no Upstash/KV env vars are set', () => {
      expect(cacheBackendName()).toBe('memory');
    });

    it('stores and returns a JSON value within TTL', async () => {
      await cacheSet('k1', { a: 1 }, 60);
      expect(await cacheGet('k1')).toEqual({ a: 1 });
    });

    it('expires entries after their TTL', async () => {
      vi.useFakeTimers();
      await cacheSet('k2', 'value', 10);
      vi.advanceTimersByTime(9_000);
      expect(await cacheGet('k2')).toBe('value');
      vi.advanceTimersByTime(1_500);
      expect(await cacheGet('k2')).toBeNull();
    });

    it('cached() computes on miss, returns cached on hit, and only calls fn once', async () => {
      const fn = vi.fn(async () => ({ n: 42 }));
      expect(await cached('k3', 60, fn)).toEqual({ n: 42 });
      expect(await cached('k3', 60, fn)).toEqual({ n: 42 });
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('caps entries at 500 with insertion-order eviction (no unbounded growth)', async () => {
      for (let i = 0; i < 501; i++) await cacheSet(`ev:${i}`, i, 600);
      expect(await cacheGet('ev:0')).toBeNull(); // evicted as the oldest
      expect(await cacheGet('ev:1')).toBe(1);
      expect(await cacheGet('ev:500')).toBe(500);
    });

    it('reports memory status without any network probe', async () => {
      expect(await cacheBackendStatus()).toBe('memory');
    });
  });

  describe('upstash backend (REST env set)', () => {
    const stubUpstash = (impl: typeof fetch) => {
      vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example-redis.upstash.io');
      vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
      resetCacheForTests();
      vi.stubGlobal('fetch', impl);
    };

    it('is selected when the Upstash REST env pair is present', () => {
      stubUpstash(vi.fn() as unknown as typeof fetch);
      expect(cacheBackendName()).toBe('upstash');
    });

    it('gives every Upstash call a deadline, so a slow Redis cannot hold a request open', async () => {
      // "A broken Redis must never break a request" was only true for a Redis that FAILS. One that
      // hangs would hang the page (cache read) or the AI route (rate-limit increment) with it.
      const deadlines: boolean[] = [];
      stubUpstash((async (_url: string, init: RequestInit) => {
        deadlines.push(init.signal instanceof AbortSignal && !init.signal.aborted);
        return new Response(JSON.stringify({ result: null }));
      }) as unknown as typeof fetch);

      await cacheGet('k');
      await cacheSet('k', { v: 1 }, 30);
      const { upstashCommand } = await import('@/lib/cache');
      await upstashCommand(['INCR', 'rl:test']);

      expect(deadlines).toEqual([true, true, true]);
    });

    it('treats a call that times out as a miss, never an error', async () => {
      stubUpstash((async () => {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      }) as unknown as typeof fetch);

      await expect(cacheGet('k')).resolves.toBeNull();
      await expect(cacheSet('k', 1, 30)).resolves.toBe(false);
    });

    it('accepts the legacy Vercel KV env names too', () => {
      vi.stubEnv('KV_REST_API_URL', 'https://example-kv.upstash.io');
      vi.stubEnv('KV_REST_API_TOKEN', 'kv-token');
      resetCacheForTests();
      expect(cacheBackendName()).toBe('upstash');
    });

    it('SETs with EX ttl and GETs the value back through the REST protocol (URL + auth asserted)', async () => {
      const calls: unknown[][] = [];
      const urls: string[] = [];
      const auths: (string | undefined)[] = [];
      stubUpstash((async (url: string, init: RequestInit) => {
        const cmd = JSON.parse(String(init.body)) as unknown[];
        calls.push(cmd);
        urls.push(String(url));
        auths.push((init.headers as Record<string, string>)?.Authorization);
        if (cmd[0] === 'GET') return new Response(JSON.stringify({ result: JSON.stringify({ hit: true }) }));
        return new Response(JSON.stringify({ result: 'OK' }));
      }) as unknown as typeof fetch);

      await cacheSet('quote:AAPL', { hit: true }, 60);
      expect(calls[0]).toEqual(['SET', `${storePrefix()}quote:AAPL`, JSON.stringify({ hit: true }), 'EX', 60]);

      expect(await cacheGet('quote:AAPL')).toEqual({ hit: true });
      expect(calls[1]).toEqual(['GET', `${storePrefix()}quote:AAPL`]);
      // A regression that posts to the wrong endpoint or drops the bearer must fail here.
      expect(urls.every((u) => u === 'https://example-redis.upstash.io')).toBe(true);
      expect(auths.every((a) => a === 'Bearer test-token')).toBe(true);
    });

    describe('reads asked for at the same moment', () => {
      /** A store that keeps `held` and writes down what reached it. */
      const keeps = (held: Record<string, unknown>, answer?: (keys: string[]) => unknown) => {
        const sent: string[][] = [];
        stubUpstash((async (_url: string, init: RequestInit) => {
          const [verb, ...keys] = JSON.parse(String(init.body)) as string[];
          const names = keys.map((key) => key.slice(storePrefix().length));
          sent.push([verb!, ...names]);
          const values = names.map((name) => (name in held ? JSON.stringify(held[name]) : null));
          return Response.json({ result: answer ? answer(names) : verb === 'MGET' ? values : values[0] });
        }) as unknown as typeof fetch);
        return sent;
      };

      it('go as one request, and each gets its own answer', async () => {
        const sent = keeps({ a: 1, c: { n: 3 } });
        expect(await Promise.all([cacheGet('a'), cacheGet('b'), cacheGetOrThrow('c')])).toEqual([1, null, { n: 3 }]);
        expect(sent).toEqual([['MGET', 'a', 'b', 'c']]);
      });

      it('ask for a key once, and give each reader a copy of their own', async () => {
        const sent = keeps({ a: { n: 1 } });
        const [one, two] = await Promise.all([cacheGet<{ n: number }>('a'), cacheGet<{ n: number }>('a')]);
        one!.n = 9;
        expect(two).toEqual({ n: 1 });
        expect(sent).toEqual([['GET', 'a']]);
      });

      it('never answer a later read with an earlier one', async () => {
        const held: Record<string, unknown> = { a: 1 };
        const sent = keeps(held);
        expect(await cacheGet('a')).toBe(1);
        held.a = 2;
        expect(await cacheGet('a')).toBe(2);
        expect(sent).toHaveLength(2);
      });

      it('go forty to a request', async () => {
        const held = Object.fromEntries(Array.from({ length: 95 }, (_, i) => [`k${i}`, i]));
        const sent = keeps(held);
        expect(await Promise.all(Object.keys(held).map((key) => cacheGet(key)))).toEqual(Object.values(held));
        expect(sent.map((keys) => keys.length - 1)).toEqual([40, 40, 15]);
      });

      it.each([['one answer short', () => ['1']], ['not a list', () => 'OK']])('are not read from an answer that is %s', async (_name, answer) => {
        keeps({}, answer);
        expect(await Promise.all([cacheGet('a'), cacheGet('b')])).toEqual([null, null]);
        await expect(Promise.all([cacheGetOrThrow('a'), cacheGetOrThrow('b')])).rejects.toThrow();
      });

      it('each fail when the request does', async () => {
        stubUpstash((async () => new Response('no', { status: 503 })) as unknown as typeof fetch);
        const reads = await Promise.allSettled([cacheGetOrThrow('a'), cacheGetOrThrow('b')]);
        expect(reads.map((read) => read.status)).toEqual(['rejected', 'rejected']);
        expect(await Promise.all([cacheGet('a'), cacheGet('b')])).toEqual([null, null]);
      });
    });

    it('treats an Upstash { error } body as a miss, never a throw', async () => {
      stubUpstash((async () =>
        new Response(JSON.stringify({ error: 'WRONGPASS invalid token' }))) as unknown as typeof fetch);
      expect(await cacheGet('anything')).toBeNull();
      await expect(cacheSet('anything', 1, 60)).resolves.toBe(false);
    });

    it('cacheBackendStatus PINGs, and says upstash when it answers', async () => {
      stubUpstash((async (_url: string, init: RequestInit) => {
        const cmd = JSON.parse(String(init.body)) as unknown[];
        expect(cmd).toEqual(['PING']);
        return new Response(JSON.stringify({ result: 'PONG' }));
      }) as unknown as typeof fetch);
      expect(await cacheBackendStatus()).toBe('upstash');
    });

    const answers = (body: string, status: number) => async () => new Response(body, { status });
    const fails = (error: Error) => async () => {
      throw error;
    };
    it.each([
      ['timed-out', 'no answer in time', fails(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))],
      ['refused', 'a bad key', answers('{"error":"WRONGPASS invalid or missing auth token"}', 401)],
      ['refused', 'a bad key told in the answer', answers('{"error":"WRONGPASS invalid or missing auth token"}', 200)],
      ['over-limit', 'a used-up month', answers('{"error":"ERR max requests limit exceeded. Limit: 500000, Usage: 500001."}', 400)],
      ['over-limit', 'a used-up month told in the answer', answers('{"error":"ERR max requests limit exceeded."}', 200)],
      ['over-limit', 'too many at once', answers('slow down', 429)],
      ['other', 'a fault of theirs', answers('<html>bad gateway at 10.0.0.1</html>', 502)],
      ['other', 'an address that is gone', fails(new TypeError('fetch failed: getaddrinfo ENOTFOUND example-redis.upstash.io'))],
    ])('says %s for %s, and nothing the store said', async (why, _name, answer) => {
      stubUpstash(answer as unknown as typeof fetch);
      const status = await cacheBackendStatus();
      expect(status).toBe(`upstash-unreachable-${why}`);
      // The release check and the nightly walk have a sentence for every word health can say.
      expect(cacheWarning({ cache: status })).toMatch(/^the shared cache can't be reached: /);
    });

    it('classifies only a typed quota refusal for the limited sales path', async () => {
      stubUpstash(answers('slow down', 429) as unknown as typeof fetch);
      expect(isStoreOverLimit(await cacheGetOrThrow('sales').catch((error: unknown) => error))).toBe(true);
      resetCacheForTests();
      stubUpstash(answers('bad gateway', 502) as unknown as typeof fetch);
      expect(isStoreOverLimit(await cacheGetOrThrow('sales').catch((error: unknown) => error))).toBe(false);
      expect(isStoreOverLimit(new Error('upstash over-limit'))).toBe(false);
    });

    it('degrades to a miss (and computes) when Redis errors - never throws to the caller', async () => {
      stubUpstash((async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch);
      const fn = vi.fn(async () => 'computed');
      expect(await cached('k4', 60, fn)).toBe('computed');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('treats a non-OK HTTP response as a miss', async () => {
      stubUpstash((async () => new Response('nope', { status: 500 })) as unknown as typeof fetch);
      expect(await cacheGet('missing')).toBeNull();
    });

    describe('when the store is away', () => {
      const timedOut = () => Promise.reject(new DOMException('no answer in time', 'TimeoutError'));
      const usedUp = async () => new Response('{"error":"ERR max requests limit exceeded. Limit: 500000, Usage: 500001."}', { status: 400 });
      const well = async () => new Response('{"result":"1"}');
      /** The store answers with whatever `now` holds; `asked` counts what reached it. */
      const store = (first: () => Promise<Response>) => {
        const state = { now: first, asked: 0 };
        stubUpstash((() => {
          state.asked += 1;
          return state.now();
        }) as unknown as typeof fetch);
        return state;
      };
      beforeEach(() => {
        vi.useFakeTimers();
      });

      it('stops asking after three calls in a row with no answer, and every kind of call fails at once', async () => {
        const state = store(timedOut);
        for (let i = 0; i < 3; i++) await cacheGet('k');
        expect(state.asked).toBe(3);
        expect(await cacheGet('k')).toBeNull();
        await expect(cacheGetOrThrow('k')).rejects.toThrow();
        await expect(upstashCommand(['SET', 'claim', '1', 'NX', 'EX', 60])).rejects.toThrow();
        await expect(upstashPipeline([['HINCRBY', 'u', 'calls', 1]])).rejects.toThrow();
        expect(state.asked).toBe(3);
      });

      it('is not taken for away over one or two slow calls', async () => {
        const state = store(timedOut);
        await cacheGet('k');
        await cacheGet('k');
        state.now = well;
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
        state.now = timedOut;
        await cacheGet('k');
        await cacheGet('k');
        state.now = well;
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
        expect(state.asked).toBe(6);
      });

      it('counts calls that fail together as one, so the next call reaches a store that is back', async () => {
        const state = store(timedOut);
        await Promise.allSettled(['a', 'b', 'c'].map((key) => upstashCommand(['INCR', key])));
        expect(state.asked).toBe(3);
        state.now = well;
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
        expect(state.asked).toBe(4);
      });

      it('still stops asking when three moments in a row fail', async () => {
        const state = store(timedOut);
        for (let i = 0; i < 3; i++) await Promise.allSettled(['a', 'b'].map((key) => upstashCommand(['INCR', key])));
        expect(state.asked).toBe(6);
        await cacheGet('a');
        expect(state.asked).toBe(6);
      });

      it('is tried again at once after a good health check', async () => {
        const state = store(timedOut);
        for (let i = 0; i < 3; i++) await cacheGet('k');
        state.now = well;
        await expect(upstashCommand(['INCR', 'rl'])).rejects.toThrow();
        expect(await cacheBackendStatus()).toBe('upstash');
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
      });

      it('lets one call through after half a minute, and an answer brings everything back', async () => {
        const state = store(timedOut);
        for (let i = 0; i < 3; i++) await cacheGet('k');
        vi.advanceTimersByTime(30_000);
        await Promise.all([cacheGet('k'), cacheGet('k'), cacheGet('k')]);
        expect(state.asked).toBe(4);
        vi.advanceTimersByTime(30_000);
        state.now = well;
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
        expect(await upstashCommand(['INCR', 'rl'])).toBe('1');
        expect(state.asked).toBe(6);
      });

      it('leaves a used-up plan alone for five minutes after one answer', async () => {
        const state = store(usedUp);
        await cacheGet('k');
        vi.advanceTimersByTime(299_000);
        await cacheGet('k');
        expect(state.asked).toBe(1);
        vi.advanceTimersByTime(1_000);
        await cacheGet('k');
        expect(state.asked).toBe(2);
      });

      it('goes on reading when only one command, or only storage, is refused', async () => {
        const state = store(async () => new Response('{"error":"WRONGTYPE wrong kind of value"}', { status: 400 }));
        for (let i = 0; i < 4; i++) await cacheGet('k');
        state.now = async () => new Response('{"error":"ERR DB capacity quota exceeded."}', { status: 400 });
        for (let i = 0; i < 4; i++) await cacheSet('k', 1, 60);
        expect(state.asked).toBe(8);
      });

      it('keeps what a page worked out on this server until the store answers, and never as a shared copy', async () => {
        const state = store(usedUp);
        const work = vi.fn(async () => 'worked out');
        await cacheGet('first');
        expect(await cached('page', 3_600, work)).toBe('worked out');
        expect(await cached('page', 3_600, work)).toBe('worked out');
        expect(work).toHaveBeenCalledTimes(1);
        await expect(cacheSet('page', 'again', 3_600)).resolves.toBe(false);
        await expect(cacheGetOrThrow('page')).rejects.toThrow();
        state.now = async () => new Response('{"result":null}');
        vi.advanceTimersByTime(300_000);
        expect(await cacheGet('page')).toBeNull();
        state.now = usedUp;
        await cacheGet('page');
        expect(await cacheGet('page')).toBeNull();
      });

      it('reports throttling as over limit, but never treats a local fallback as shared while offline or after recovery', async () => {
        const state = store(async () => new Response('Too many requests', { status: 429 }));
        for (let i = 0; i < 3; i++) await cacheGet('page');
        expect(await cacheBackendStatus()).toBe('upstash-unreachable-over-limit');
        expect(await cacheSet('page', 7, 60)).toBe(false);
        expect(await cacheGet('page')).toBe(7);
        await expect(cacheGetOrThrow('page')).rejects.toThrow();
        await expect(upstashCommand(['INCR', 'rl'])).rejects.toThrow();
        expect(state.asked).toBe(4);
        state.now = well;
        expect(await cacheBackendStatus()).toBe('upstash');
        expect(await cacheGetOrThrow('page')).toBe(1);
        expect(await cacheGet('page')).toBe(1);
      });

      it('health asks the store itself, whatever was remembered', async () => {
        const state = store(usedUp);
        await cacheGet('k');
        expect(await cacheBackendStatus()).toBe('upstash-unreachable-over-limit');
        state.now = well;
        expect(await cacheBackendStatus()).toBe('upstash');
      });
    });
  });
});
