import { describe, expect, it, vi } from 'vitest';
import { cacheWarning, checkSharedCache } from '../shared-cache.mjs';

const down = { cache: 'upstash-unreachable-refused' };
const sleep = async () => {};

describe('the shared cache line of a release', () => {
  it('warns of nothing when the cache works, and does not ask twice', async () => {
    const again = vi.fn();
    expect(await checkSharedCache({ cache: 'upstash' }, again, { sleep })).toBeNull();
    expect(again).not.toHaveBeenCalled();
  });

  it('does not warn of one slow answer', async () => {
    expect(await checkSharedCache({ cache: 'upstash-unreachable-timed-out' }, async () => ({ cache: 'upstash' }), { sleep })).toBeNull();
  });

  it('warns when it is down twice in a row, and says why', async () => {
    expect(await checkSharedCache(down, async () => down, { sleep })).toBe("the shared cache can't be reached: it refused the key");
  });

  it('warns when the second answer never comes', async () => {
    expect(await checkSharedCache(down, async () => { throw new Error('no route'); }, { sleep })).toBe('health did not say whether the shared cache works');
  });

  it.each([[{}], [null], [{ cache: 'constructor' }], [{ cache: '::error::secret at 10.0.0.1' }]])('never repeats an answer it does not know: %j', (health) => {
    expect(cacheWarning(health)).toBe('health did not say whether the shared cache works');
  });

  it('warns once four fifths of the month\'s requests are used, and not before', () => {
    const at = (requests) => cacheWarning({ cache: 'upstash', cacheUse: { month: '2027-01', requests, limit: 500_000 } });
    expect(at(399_999)).toBeNull();
    expect(at(400_000)).toBe('the shared cache has used about 80% of the requests its plan allows this month');
    expect(at(510_000)).toMatch(/about 102%/);
  });

  it.each([[undefined], [null], [{ requests: '::error::', limit: 500_000 }], [{ requests: 450_000, limit: 0 }], [{ requests: -1, limit: 5 }]])('says nothing of a count it cannot read: %j', (cacheUse) => {
    expect(cacheWarning({ cache: 'upstash', cacheUse })).toBeNull();
  });

  it('warns when no shared cache is set up, and for a version that does not say why', () => {
    expect(cacheWarning({ cache: 'memory' })).toMatch(/not set up/);
    expect(cacheWarning({ cache: 'upstash-unreachable' })).toMatch(/does not say why/);
  });
});
