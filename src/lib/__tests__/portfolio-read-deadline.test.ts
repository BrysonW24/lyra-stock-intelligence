import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FRAME = { audPerUsd: 1.5, rateSession: '2026-12-29', indices: { USD: null, AUD: null } };
const CLOSES = { NVDA: { closes: [100], lastDayFinished: true } };
const ACTIONS = { NVDA: { splits: [], dividends: [] } };
const pending = () => new Promise<Response>(() => {});
const bodyPending = () => Promise.resolve({ ok: true, json: () => new Promise(() => {}) } as Response);

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-29T12:00:00Z')); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function helpers() {
  const closes = await import('@/lib/request-holding-closes');
  const actions = await import('@/lib/request-holding-actions');
  const frame = await import('@/lib/request-portfolio-frame');
  return { closes, actions, frame };
}

for (const stage of ['fetch', 'body'] as const) {
  it.each(['closes', 'actions', 'frame'] as const)(`${stage} pending %s aborts within 10s and retry recovers`, async (kind) => {
    const signals: AbortSignal[] = [];
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((_url: string, options?: RequestInit) => {
      calls++;
      if (options?.signal) signals.push(options.signal);
      if (calls === 1) return stage === 'fetch' ? pending() : bodyPending();
      return Promise.resolve({ ok: true, json: async () => kind === 'closes' ? { closes: CLOSES } : kind === 'actions' ? { actions: ACTIONS } : FRAME } as Response);
    }));
    const h = await helpers();
    const ask = () => kind === 'closes' ? h.closes.requestHoldingCloses('NVDA', '1y') : kind === 'actions' ? h.actions.requestHoldingActions('NVDA') : h.frame.requestPortfolioFrame();
    const first = ask();
    expect(ask()).toBe(first); // share one pending read
    await vi.advanceTimersByTimeAsync(10_001);
    expect(signals[0]?.aborted).toBe(true);
    expect(await first).toBeNull();
    expect(await ask()).not.toBeNull();
    expect(calls).toBe(2);
  });
}

describe('identity and stale completions', () => {
  it('keeps account actions separate and old failure cannot erase newer success after TTL', async () => {
    let rejectOld!: (reason: Error) => void;
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(() => {
      calls++;
      return calls === 1 ? new Promise<Response>((_resolve, reject) => { rejectOld = reject; }) :
        Promise.resolve({ ok: true, json: async () => ({ actions: ACTIONS }) } as Response);
    }));
    const { actions } = await helpers();
    const old = actions.requestHoldingActions('NVDA', true);
    vi.setSystemTime(Date.now() + 300_001);
    const fresh = actions.requestHoldingActions('NVDA', true);
    expect(await fresh).toEqual(ACTIONS);
    rejectOld(new Error('late old failure'));
    expect(await old).toBeNull();
    expect(actions.requestHoldingActions('NVDA', true)).toBe(fresh);
    expect(actions.requestHoldingActions('NVDA', false)).not.toBe(fresh);
  });
});

it.each(['closes', 'frame'] as const)('a late failed %s cannot evict a replacement', async (kind) => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValue({ ok: true, json: async () => kind === 'closes' ? { closes: CLOSES } : FRAME });
  vi.stubGlobal('fetch', fetcher);
  const h = await helpers();
  const ask = () => kind === 'closes' ? h.closes.requestHoldingCloses('NVDA', '1y') : h.frame.requestPortfolioFrame();
  const old = ask();
  // Jump wall time without firing timers, as with a suspended tab.
  vi.setSystemTime(Date.now() + 1_800_001);
  const fresh = ask();
  expect(await fresh).toEqual(kind === 'closes' ? CLOSES : FRAME);
  finish({ ok: false } as Response);
  expect(await old).toBeNull();
  expect(ask()).toBe(fresh);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
