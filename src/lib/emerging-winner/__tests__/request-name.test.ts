/** The browser's read of one opened company: kept once read, asked again after a failure, and never from another run. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';

const RUN_AT = '2026-12-22T20:00:00Z';
/** As an answer carries it: JSON has no -0, which the sample holds for an area that moved nothing. */
const company = JSON.parse(JSON.stringify(DEMO_QUEUE.queue[0]!)) as (typeof DEMO_QUEUE.queue)[number];
const fetched = vi.fn();
const answers = (body: unknown, status = 200) => fetched.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const run = (extra: object = {}) => ({ ok: true, ...DEMO_QUEUE, demo: false, generated_at: RUN_AT, queue: [company], ...extra });

/** What was read is kept for as long as the page is open, so each test starts with a page of its own. */
let ask: typeof import('@/lib/emerging-winner/request-name').requestEmergingName;
beforeEach(async () => {
  vi.resetModules();
  fetched.mockReset();
  vi.stubGlobal('fetch', fetched);
  ({ requestEmergingName: ask } = await import('@/lib/emerging-winner/request-name'));
});
afterEach(() => vi.unstubAllGlobals());

describe('requestEmergingName', () => {
  it('asks for the one company, once', async () => {
    answers(run());
    expect(await ask(company.symbol, RUN_AT)).toEqual({ status: 'read', result: company });
    expect(await ask(company.symbol, RUN_AT)).toEqual({ status: 'read', result: company });
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([`/api/emerging-winners?name=${company.symbol}`]);
  });

  it('hands on what the company does, as the answer has it', async () => {
    const about = { text: 'In-space services', listed: null, source: 'Example source' };
    answers(run({ about }));
    expect(await ask(company.symbol, RUN_AT)).toEqual({ status: 'read', result: company, about });
  });

  it.each([
    ['the run could not be read', () => answers({ ok: false, unavailable: true, queue: [] }, 503)],
    ['there is no finished run', () => answers(run({ queue: [], empty: { reason: 'no_run' }, generated_at: null }))],
    ['the run does not hold the name', () => answers(run({ queue: [] }))],
    ['the request did not get there', () => fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
  ])('fails when %s, and asks again the next time', async (_why, answer) => {
    answer();
    expect(await ask(company.symbol, RUN_AT)).toEqual({ status: 'failed' });
    answers(run());
    expect(await ask(company.symbol, RUN_AT)).toMatchObject({ status: 'read' });
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('says a newer run is in, and hands over none of its figures', async () => {
    answers(run({ generated_at: '2026-12-23T20:00:00Z' }));
    expect(await ask(company.symbol, RUN_AT)).toEqual({ status: 'newer-run' });
  });
});
