// @vitest-environment jsdom
/** The browser's half of practice on a site with no accounts: what it sends, what it keeps, and what it refuses to lose. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLocalCopy, clearAllLocalData } from '@/lib/account';
import { DEVICE_BOOK_HEADER, hasPracticeOnDevice, practiceFetch } from '@/lib/practice-on-device';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

const KEY = 'lyra.practice.book';
const kept = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as { fills: number; note?: string } | null;
const answers = (body: object, carries = true) => new Response(JSON.stringify(body), { headers: carries ? { [DEVICE_BOOK_HEADER]: '1' } : {} });
const ask = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  installMemoryStorage();
  ask.mockReset();
  vi.stubGlobal('fetch', ask);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a practice request', () => {
  it('goes as it was written while this device holds no trades, and comes back as it was', async () => {
    ask.mockResolvedValue(answers({ equity: 5000 }, false));
    const init = { signal: AbortSignal.timeout(1000) };
    expect(await (await practiceFetch('/a', init)).json()).toEqual({ equity: 5000 });
    expect(ask).toHaveBeenCalledWith('/a', init);
    expect(hasPracticeOnDevice()).toBe(false);
  });

  it('keeps the book an answer brings, leaves it out of the answer, and sends it with the next', async () => {
    ask.mockResolvedValueOnce(answers({ ok: true, book: { fills: 1 } }));
    expect(await (await practiceFetch('/buy', { method: 'POST', body: JSON.stringify({ action: 'buy' }) })).json()).toEqual({ ok: true });
    expect(kept()).toEqual({ fills: 1 });

    ask.mockResolvedValueOnce(answers({ equity: 1 }, false));
    await practiceFetch('/read');
    expect(ask.mock.lastCall![1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(ask.mock.lastCall![1]!.body as string)).toEqual({ book: { fills: 1 } });

    ask.mockResolvedValueOnce(answers({ ok: true, book: { fills: 2 } }));
    await practiceFetch('/sell', { method: 'POST', body: JSON.stringify({ line: 'close NWRB' }) });
    expect(JSON.parse(ask.mock.lastCall![1]!.body as string)).toEqual({ line: 'close NWRB', book: { fills: 1 } });
    expect(kept()).toEqual({ fills: 2 });
  });

  it('never writes over a trade made in another tab: a second trade fails, and a slow read is dropped', async () => {
    localStorage.setItem(KEY, JSON.stringify({ fills: 1 }));
    const otherTab = (answer: object) => ask.mockImplementationOnce(async () => {
      localStorage.setItem(KEY, JSON.stringify({ fills: 2, note: 'other tab' }));
      return answers(answer);
    });
    otherTab({ ok: true, book: { fills: 2, note: 'this tab' } });
    await expect(practiceFetch('/sell', { method: 'POST', body: '{}' })).rejects.toThrow();
    expect(kept()).toEqual({ fills: 2, note: 'other tab' });

    localStorage.setItem(KEY, JSON.stringify({ fills: 1 }));
    otherTab({ equity: 3, book: { fills: 1 } });
    expect(await (await practiceFetch('/read')).json()).toEqual({ equity: 3 });
    expect(kept()).toEqual({ fills: 2, note: 'other tab' });
  });

  it('fails when this device cannot keep the trade, so no screen says it was made', async () => {
    const full = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    ask.mockResolvedValue(answers({ ok: true, book: { fills: 1 } }));
    await expect(practiceFetch('/buy', { method: 'POST', body: '{}' })).rejects.toThrow();
    expect(full).toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it('asks nothing and keeps what is there when the book here cannot be read', async () => {
    localStorage.setItem(KEY, '{broken');
    await expect(practiceFetch('/read')).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBe('{broken');
  });
});

it('is in the copy of what this device holds, and goes when the device is cleared', () => {
  localStorage.setItem(KEY, JSON.stringify({ fills: 1 }));
  expect(buildLocalCopy(localStorage).data[KEY]).toEqual({ fills: 1 });
  clearAllLocalData();
  expect(hasPracticeOnDevice()).toBe(false);
});
