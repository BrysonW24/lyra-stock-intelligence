import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { history } = vi.hoisted(() => ({ history: vi.fn() }));
vi.mock('@/lib/live-signals', () => ({ buildScoreHistory: history }));

import { POST } from '../route';

const days = [{ day: '2026-12-22', score: 82 }, { day: '2026-12-23', score: 88 }];
const send = (body: string) => POST(new NextRequest('http://localhost/api/signals/history', { method: 'POST', body }));

beforeEach(() => {
  history.mockReset();
  history.mockResolvedValue(days);
});

describe("one name's score at each close", () => {
  it('answers for the ticker in the body over three months, and is kept by nobody on the way', async () => {
    const reply = await send(JSON.stringify({ symbols: ['nvda'] }));
    expect(await reply.json()).toEqual({ days });
    expect(history.mock.calls).toEqual([['NVDA', 92]]);
    expect(reply.headers.get('cache-control')).toBe('private, no-store');
  });

  it('answers for one name, however many are sent', async () => {
    await send(JSON.stringify({ symbols: ['NVDA', 'AMD', 'BHP.AX'] }));
    expect(history).toHaveBeenCalledTimes(1);
  });

  it.each([['no ticker', '{}'], ['something that is not one', JSON.stringify({ symbols: ['../etc'] })], ['a broken request', 'not json']])('reads nothing for %s', async (_what, body) => {
    expect(await (await send(body)).json()).toEqual({ days: [] });
    expect(history).not.toHaveBeenCalled();
  });

  it('refuses a request too long to be a ticker', async () => {
    expect((await send(JSON.stringify({ symbols: ['A'.repeat(20_000)] }))).status).toBe(413);
    expect(history).not.toHaveBeenCalled();
  });
});
