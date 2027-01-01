// @vitest-environment jsdom
/** A model that failed its test lists and orders nobody, and says so. The other model carries on. */
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stopped: Record<string, { on: string } | null> = {};
const from = vi.fn();
vi.mock('@/lib/models/standing', () => ({ stoppedModel: (model: string) => stopped[model] ?? null }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ from }) }));

import { NoRun } from '@/components/emerging-winner/NoRun';
import { rankedReply, rankingRefusal, RANKING_UNREAD } from '@/lib/ai/ranked-answer';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { loadEmergingWinnerName, loadEmergingWinnerQueue, loadLabQueue } from '@/lib/emerging-winner/load';
import { FACTORS, type CompanyFactors } from '@/lib/research/factors';

const NAMES = [{ symbol: 'MU', companyName: 'Micron Technology' }];
const MU: CompanyFactors = {
  symbol: 'MU',
  factors: FACTORS.map(() => 1),
  readings: FACTORS.map((factor) => ({ factor, value: 1, figures: {}, asOf: '2026-12-30', publicOn: null, readAt: null, source: 'test', missing: null })),
};
const ALL = { horizon: null, symbols: [], notScanned: [] };

beforeEach(() => {
  for (const model of Object.keys(stopped)) delete stopped[model];
  from.mockReset().mockImplementation(() => {
    throw new Error('read');
  });
});
afterEach(cleanup);

describe('the Emerging Winner model, stopped', () => {
  beforeEach(() => {
    stopped['emerging-winner'] = { on: '2027-12-07' };
  });

  it('lists nobody, and does not open the run', async () => {
    const empty = { reason: 'stopped', on: '2027-12-07' };
    expect(await loadEmergingWinnerQueue()).toMatchObject({ queue: [], demo: false, empty });
    expect(await loadEmergingWinnerName('MU')).toMatchObject({ queue: [], demo: false, empty });
    expect(await loadLabQueue()).toBe(DEMO_QUEUE);
    expect(from).not.toHaveBeenCalled();
  });

  it('says which model, what happened and when', async () => {
    const { container } = render(<NoRun queue={await loadEmergingWinnerQueue()} />);
    expect(container.textContent).toContain('Stopped');
    expect(container.textContent).toContain('The Emerging Winner model failed its test on live picks on 7 Dec 2027.');
    expect(container.textContent).not.toMatch(/No run yet|not switched on/);
  });

  it('leaves the company ranking alone', () => {
    expect(rankedReply(ALL, [MU], NAMES).text).toContain('Micron Technology (MU)');
  });
});

describe('the company ranking, stopped', () => {
  beforeEach(() => {
    stopped['company-ranking'] = { on: '2027-07-02' };
  });

  it.each([
    ['every company', ALL],
    ['one company', { ...ALL, symbols: ['MU'] }],
    ['a company Lyra does not scan', { ...ALL, notScanned: ['Tesla'] }],
  ])('puts nobody in order when asked about %s', (_, asked) => {
    const reply = rankedReply(asked, [MU], NAMES);
    expect(reply.text).toContain('failed its test against the market on 2 Jul 2027, so it puts no company in order.');
    expect(reply.text).not.toContain('Micron');
    expect(reply.suggestions).toEqual([]);
  });

  it('is said to be stopped even when the figures could not be read', () => {
    expect(rankedReply(ALL, 'unread', NAMES)).not.toEqual(RANKING_UNREAD);
  });

  it('is not offered by an answer that refuses something else', () => {
    expect(rankingRefusal('forecast', 'Which companies will return most?', false).suggestions).toEqual([]);
  });

  it('leaves the Emerging Winner list alone: its run is read', async () => {
    await loadEmergingWinnerQueue();
    expect(from).toHaveBeenCalled();
  });
});
